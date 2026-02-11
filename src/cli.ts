#!/usr/bin/env bun

import { basename, extname, resolve } from "node:path";
import { ensureDatabase } from "./database.ts";
import * as store from "./store.ts";
import { formatShort, formatFull, formatJson, formatTagList } from "./format.ts";

// --- Config ---

const ID_PATTERN = /^[A-Za-z0-9_-]{12}$/;

const MIME_TYPES: Record<string, string> = {
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".gif": "image/gif",
  ".webp": "image/webp",
  ".svg": "image/svg+xml",
};

const HELP = `mem — agent memory store

usage:
  mem [query]                     search (or list recent if no query)
  mem <id>                        get memory by ID
  mem + "content" [--tag a,b]     remember
  mem - <id>                      forget
  echo "content" | mem + [opts]   remember from stdin

options:
  --tag a,b       filter (on read) or apply (on write)
  --json          structured JSON output
  --full          show full content
  --limit n       max results (default 20)
  --image path    attach image when adding
  --title text    set title when adding
  --export dir    export image when getting by ID

examples:
  mem                             list recent memories
  mem "deploy"                    search for "deploy"
  mem 7sjtNVyZrNIa                get full content by ID
  mem + "chose Bun" --tag deploy  remember with tags
  mem - 7sjtNVyZrNIa              forget a memory
  mem "deploy" --json | jq .      pipe to jq

storage:
  ~/.mem/mem.db`;

// --- Helpers ---

function die(msg: string): never {
  console.error(`error: ${msg}`);
  process.exit(1);
}

function parseTags(raw: string | undefined): string[] | undefined {
  if (!raw) return undefined;
  return raw.split(",").map((t) => t.trim().toLowerCase()).filter(Boolean);
}

function mimeFromPath(path: string): string {
  return MIME_TYPES[extname(path).toLowerCase()] ?? "image/png";
}

async function readStdin(): Promise<string> {
  const chunks: Buffer[] = [];
  for await (const chunk of Bun.stdin.stream()) {
    chunks.push(Buffer.from(chunk));
  }
  return Buffer.concat(chunks).toString("utf-8").trim();
}

function isId(s: string): boolean {
  return ID_PATTERN.test(s);
}

function printMemories(memories: store.Memory[], options: { json?: boolean; full?: boolean }): void {
  if (options.json) {
    console.log(formatJson(memories));
  } else if (options.full) {
    console.log(memories.map(formatFull).join("\n\n"));
  } else {
    memories.forEach((mem) => console.log(formatShort(mem)));
  }
}

// --- Parse argv manually (simple, no library) ---

interface ParsedArgs {
  operator: "+" | "-" | null;
  positionals: string[];
  tag?: string;
  json: boolean;
  full: boolean;
  limit?: number;
  image?: string;
  title?: string;
  export?: string;
}

function parseArgv(argv: string[]): ParsedArgs {
  const result: ParsedArgs = {
    operator: null,
    positionals: [],
    json: false,
    full: false,
  };

  let i = 0;
  // Check for operator as first arg
  if (argv.length > 0 && (argv[0] === "+" || argv[0] === "-")) {
    result.operator = argv[0] as "+" | "-";
    i = 1;
  }

  while (i < argv.length) {
    const arg = argv[i]!;
    if (arg === "--tag" && i + 1 < argv.length) {
      result.tag = argv[++i];
    } else if (arg === "--json") {
      result.json = true;
    } else if (arg === "--full") {
      result.full = true;
    } else if (arg === "--limit" && i + 1 < argv.length) {
      result.limit = parseInt(argv[++i]!);
    } else if (arg === "--image" && i + 1 < argv.length) {
      result.image = argv[++i];
    } else if (arg === "--title" && i + 1 < argv.length) {
      result.title = argv[++i];
    } else if (arg === "--export" && i + 1 < argv.length) {
      result.export = argv[++i];
    } else if (arg === "--help" || arg === "-h") {
      console.log(HELP);
      process.exit(0);
    } else if (arg.startsWith("--")) {
      die(`unknown flag: ${arg}`);
    } else {
      result.positionals.push(arg);
    }
    i++;
  }

  return result;
}

// --- Commands ---

async function remember(args: ParsedArgs): Promise<void> {
  let content = args.positionals[0];

  if (!content && !process.stdin.isTTY) {
    content = await readStdin();
  }

  if (!content && !args.image) {
    die("provide content: mem + \"content\" or echo \"content\" | mem +");
  }

  let images: store.ImageAttachment[] | undefined;
  if (args.image) {
    const file = Bun.file(resolve(args.image));
    if (!(await file.exists())) die(`file not found: ${args.image}`);
    images = [{
      data: Buffer.from(await file.arrayBuffer()),
      mimeType: mimeFromPath(args.image),
      filename: basename(args.image),
    }];
  }

  const db = ensureDatabase();
  const id = store.add(db, {
    title: args.title,
    content: content ?? `[image: ${basename(args.image!)}]`,
    type: args.image && !content ? "image" : "note",
    tags: parseTags(args.tag),
    images,
  });

  console.log(id);
  db.close();
}

function recall(args: ParsedArgs): void {
  const query = args.positionals[0];
  const db = ensureDatabase();

  // If it looks like an ID, get that specific memory
  if (query && isId(query)) {
    const mem = store.get(db, query);
    if (!mem) die(`not found: ${query}`);

    if (args.json) {
      console.log(formatJson(mem));
    } else {
      console.log(formatFull(mem));
    }

    if (args.export) {
      const img = store.exportImage(db, query);
      if (img) {
        const outPath = resolve(args.export, img.filename ?? `${query}.png`);
        Bun.write(outPath, img.data);
        console.log(`\nimage exported: ${outPath}`);
      }
    }

    db.close();
    return;
  }

  // Otherwise search (or list if no query)
  const results = store.search(db, {
    query: query || undefined,
    tags: parseTags(args.tag),
    limit: args.limit,
  });

  if (results.length === 0) {
    console.log(query ? "No results." : "No memories.");
  } else {
    printMemories(results, args);
  }

  db.close();
}

function forget(args: ParsedArgs): void {
  // Support reading IDs from stdin for bulk delete
  const ids = args.positionals;

  if (ids.length === 0 && !process.stdin.isTTY) {
    // Read IDs from stdin (one per line)
    const input = Buffer.from(Bun.stdin.stream() as any).toString("utf-8").trim();
    if (input) ids.push(...input.split("\n").map((s) => s.trim()).filter(Boolean));
  }

  if (ids.length === 0) die("usage: mem - <id> [id2 ...]");

  const db = ensureDatabase();
  let deleted = 0;

  for (const id of ids) {
    if (store.remove(db, id)) {
      deleted++;
    } else {
      console.error(`not found: ${id}`);
    }
  }

  console.log(`deleted ${deleted}`);
  db.close();
}

// --- Main ---

async function main(): Promise<void> {
  const args = parseArgv(process.argv.slice(2));

  switch (args.operator) {
    case "+":  return remember(args);
    case "-":  return forget(args);
    default:   return recall(args);
  }
}

main().catch((e) => {
  console.error(e.message);
  process.exit(1);
});
