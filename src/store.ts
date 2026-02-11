import type { Database } from "bun:sqlite";
import { nanoid } from "nanoid";

// --- Types ---

export interface ImageAttachment {
  data: Buffer;
  mimeType: string;
  filename?: string;
}

export interface ExportedImage {
  data: Buffer;
  mimeType: string;
  filename: string | null;
}

export interface Memory {
  id: string;
  title: string | null;
  content: string;
  type: string;
  source: string | null;
  created_at: number;
  updated_at: number;
  tags: string[];
  image_count: number;
}

export interface AddOptions {
  title?: string;
  content: string;
  type?: string;
  source?: string;
  tags?: string[];
  images?: ImageAttachment[];
}

export interface SearchOptions {
  query?: string;
  tags?: string[];
  type?: string;
  since?: number;
  limit?: number;
}

export interface UpdateOptions {
  id: string;
  content?: string;
  title?: string;
  tags?: string[];
  type?: string;
}

export interface TagCount {
  tag: string;
  count: number;
}

// --- Helpers ---

function normalizeTag(tag: string): string {
  return tag.toLowerCase().trim();
}

function transaction(db: Database, fn: () => void): void {
  db.run("BEGIN");
  try {
    fn();
    db.run("COMMIT");
  } catch (error) {
    db.run("ROLLBACK");
    throw error;
  }
}

function attachTags(db: Database, memories: Array<Record<string, unknown>>): Memory[] {
  if (memories.length === 0) return [];

  const ids = memories.map((r) => r.id as string);
  const placeholders = ids.map(() => "?").join(",");

  const allTags = db
    .prepare(`SELECT memory_id, tag FROM tags WHERE memory_id IN (${placeholders})`)
    .all(...ids) as Array<{ memory_id: string; tag: string }>;

  const tagsByMemory = new Map<string, string[]>();
  for (const { memory_id, tag } of allTags) {
    const existing = tagsByMemory.get(memory_id) ?? [];
    existing.push(tag);
    tagsByMemory.set(memory_id, existing);
  }

  return memories.map((row) => ({
    ...(row as Record<string, unknown>),
    tags: tagsByMemory.get(row.id as string) ?? [],
  })) as Memory[];
}

function indexFts(db: Database, id: string, title: string, content: string, tags: string[]): void {
  db.prepare(
    `INSERT INTO memories_fts (memory_id, title, content, tags) VALUES (?, ?, ?, ?)`
  ).run(id, title, content, tags.join(" "));
}

function removeFts(db: Database, id: string): void {
  db.prepare("DELETE FROM memories_fts WHERE memory_id = ?").run(id);
}

// --- Public API ---

export function add(db: Database, options: AddOptions): string {
  const id = nanoid(12);
  const now = Date.now();

  transaction(db, () => {
    db.prepare(
      `INSERT INTO memories (id, title, content, type, source, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`
    ).run(id, options.title ?? null, options.content, options.type ?? "note", options.source ?? null, now, now);

    if (options.tags?.length) {
      const stmt = db.prepare("INSERT OR IGNORE INTO tags (memory_id, tag) VALUES (?, ?)");
      for (const tag of options.tags) stmt.run(id, normalizeTag(tag));
    }

    if (options.images?.length) {
      const stmt = db.prepare(
        "INSERT INTO images (memory_id, data, mime_type, filename) VALUES (?, ?, ?, ?)"
      );
      for (const img of options.images) stmt.run(id, img.data, img.mimeType, img.filename ?? null);
    }

    indexFts(db, id, options.title ?? "", options.content, options.tags ?? []);
  });

  return id;
}

export function get(db: Database, id: string): Memory | null {
  const row = db
    .prepare(
      `SELECT m.*, COUNT(i.id) as image_count
       FROM memories m
       LEFT JOIN images i ON i.memory_id = m.id
       WHERE m.id = ?
       GROUP BY m.id`
    )
    .get(id) as Record<string, unknown> | null;

  if (!row) return null;

  const tags = db
    .prepare("SELECT tag FROM tags WHERE memory_id = ?")
    .all(id) as Array<{ tag: string }>;

  return { ...row, tags: tags.map((t) => t.tag) } as Memory;
}

export function search(db: Database, options: SearchOptions): Memory[] {
  const conditions: string[] = [];
  const params: (string | number)[] = [];
  let baseQuery: string;

  if (options.query) {
    baseQuery = `
      SELECT m.*, COUNT(i.id) as image_count, rank
      FROM memories_fts fts
      JOIN memories m ON m.id = fts.memory_id
      LEFT JOIN images i ON i.memory_id = m.id`;
    conditions.push("memories_fts MATCH ?");
    params.push(options.query);
  } else {
    baseQuery = `
      SELECT m.*, COUNT(i.id) as image_count, 0 as rank
      FROM memories m
      LEFT JOIN images i ON i.memory_id = m.id`;
  }

  if (options.tags?.length) {
    const placeholders = options.tags.map(() => "?").join(",");
    conditions.push(`m.id IN (SELECT memory_id FROM tags WHERE tag IN (${placeholders}))`);
    params.push(...options.tags.map(normalizeTag));
  }

  if (options.type) {
    conditions.push("m.type = ?");
    params.push(options.type);
  }

  if (options.since) {
    conditions.push("m.created_at >= ?");
    params.push(options.since);
  }

  const where = conditions.length ? ` WHERE ${conditions.join(" AND ")}` : "";
  const orderBy = options.query ? " ORDER BY rank" : " ORDER BY m.created_at DESC";
  const sql = `${baseQuery}${where} GROUP BY m.id${orderBy} LIMIT ${options.limit ?? 20}`;

  const rows = db.prepare(sql).all(...params) as Array<Record<string, unknown>>;
  return attachTags(db, rows);
}

export function list(db: Database, options: SearchOptions): Memory[] {
  return search(db, { ...options, query: undefined });
}

export function listTags(db: Database): TagCount[] {
  return db
    .prepare("SELECT tag, COUNT(*) as count FROM tags GROUP BY tag ORDER BY count DESC")
    .all() as TagCount[];
}

export function update(db: Database, options: UpdateOptions): boolean {
  const existing = get(db, options.id);
  if (!existing) return false;

  transaction(db, () => {
    const sets: string[] = ["updated_at = ?"];
    const params: (string | number)[] = [Date.now()];

    if (options.content !== undefined) {
      sets.push("content = ?");
      params.push(options.content);
    }
    if (options.title !== undefined) {
      sets.push("title = ?");
      params.push(options.title);
    }
    if (options.type !== undefined) {
      sets.push("type = ?");
      params.push(options.type);
    }

    params.push(options.id);
    db.prepare(`UPDATE memories SET ${sets.join(", ")} WHERE id = ?`).run(...params);

    if (options.tags !== undefined) {
      db.prepare("DELETE FROM tags WHERE memory_id = ?").run(options.id);
      const stmt = db.prepare("INSERT OR IGNORE INTO tags (memory_id, tag) VALUES (?, ?)");
      for (const tag of options.tags) stmt.run(options.id, normalizeTag(tag));
    }

    const mem = get(db, options.id)!;
    removeFts(db, options.id);
    indexFts(db, options.id, mem.title ?? "", mem.content, mem.tags);
  });

  return true;
}

export function remove(db: Database, id: string): boolean {
  removeFts(db, id);
  const result = db.prepare("DELETE FROM memories WHERE id = ?").run(id);
  return result.changes > 0;
}

export function exportImage(db: Database, memoryId: string): ExportedImage | null {
  const row = db
    .prepare("SELECT data, mime_type, filename FROM images WHERE memory_id = ? ORDER BY id LIMIT 1")
    .get(memoryId) as { data: Buffer; mime_type: string; filename: string | null } | null;

  if (!row) return null;
  return { data: row.data, mimeType: row.mime_type, filename: row.filename };
}
