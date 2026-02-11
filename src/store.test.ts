import { test, expect, afterEach } from "bun:test";
import { ensureDatabase } from "./database.ts";
import { add, get, search, list, listTags, update, remove, exportImage } from "./store.ts";
import type { Database } from "bun:sqlite";
import { rmSync } from "node:fs";
import { join } from "node:path";
import { randomUUID } from "node:crypto";

const cleanup: Array<() => void> = [];

function createNewDatabase(): Database {
  const dir = join("/tmp", `mem-test-${randomUUID()}`);
  const db = ensureDatabase(join(dir, "mem.db"));
  cleanup.push(() => {
    db.close();
    rmSync(dir, { recursive: true, force: true });
  });
  return db;
}

afterEach(() => {
  cleanup.forEach((fn) => fn());
  cleanup.length = 0;
});

test("add and get", () => {
  const db = createNewDatabase();

  const id = add(db, { content: "hello world", title: "greeting", type: "note", tags: ["test", "greeting"] });
  expect(id).toBeString();
  expect(id).toHaveLength(12);

  const mem = get(db, id)!;
  expect(mem.content).toBe("hello world");
  expect(mem.title).toBe("greeting");
  expect(mem.type).toBe("note");
  expect(mem.tags).toEqual(["greeting", "test"]);
  expect(mem.image_count).toBe(0);
});

test("add with image attachment", () => {
  const db = createNewDatabase();

  const id = add(db, {
    content: "a screenshot",
    tags: ["ui"],
    images: [{ data: Buffer.from("fake png data"), mimeType: "image/png", filename: "shot.png" }],
  });
  expect(get(db, id)!.image_count).toBe(1);

  const img = exportImage(db, id)!;
  expect(img.filename).toBe("shot.png");
  expect(img.mimeType).toBe("image/png");
  expect(Buffer.from(img.data).toString()).toBe("fake png data");
});

test("full-text search", () => {
  const db = createNewDatabase();
  add(db, { content: "deploy with bun build", type: "snippet", tags: ["deploy"] });
  add(db, { content: "user prefers dark mode", tags: ["prefs"] });
  add(db, { content: "database schema v2", tags: ["db"] });

  expect(search(db, { query: "deploy" })).toHaveLength(1);
  expect(search(db, { query: "deploy" })[0]!.content).toBe("deploy with bun build");
  expect(search(db, { query: "dark mode" })[0]!.content).toBe("user prefers dark mode");
});

test("search filtered by tags", () => {
  const db = createNewDatabase();
  add(db, { content: "note one", tags: ["a", "b"] });
  add(db, { content: "note two", tags: ["b", "c"] });
  add(db, { content: "note three", tags: ["c"] });

  expect(search(db, { query: "note", tags: ["a"] })).toHaveLength(1);
  expect(search(db, { query: "note", tags: ["c"] })).toHaveLength(2);
});

test("search filtered by type", () => {
  const db = createNewDatabase();
  add(db, { content: "a fact about APIs", type: "fact" });
  add(db, { content: "a note about APIs", type: "note" });

  const results = search(db, { query: "APIs", type: "fact" });
  expect(results).toHaveLength(1);
  expect(results[0]!.type).toBe("fact");
});

test("list returns all entries", () => {
  const db = createNewDatabase();
  add(db, { content: "first" });
  add(db, { content: "second" });
  add(db, { content: "third" });

  const results = list(db, {});
  expect(results).toHaveLength(3);
  expect(results.map((r) => r.content).sort()).toEqual(["first", "second", "third"]);
});

test("update content, title, and tags", () => {
  const db = createNewDatabase();
  const id = add(db, { content: "original", title: "old title", tags: ["a"] });

  update(db, { id, content: "updated", title: "new title", tags: ["b", "c"] });

  const mem = get(db, id)!;
  expect(mem.content).toBe("updated");
  expect(mem.title).toBe("new title");
  expect(mem.tags).toEqual(["b", "c"]);

  expect(search(db, { query: "updated" })).toHaveLength(1);
  expect(search(db, { query: "original" })).toHaveLength(0);
});

test("remove deletes memory, tags, and fts", () => {
  const db = createNewDatabase();
  const id = add(db, { content: "to delete", tags: ["temp"] });

  expect(remove(db, id)).toBe(true);
  expect(get(db, id)).toBeNull();
  expect(search(db, { query: "delete" })).toHaveLength(0);
  expect(listTags(db)).toHaveLength(0);
});

test("list tags with counts", () => {
  const db = createNewDatabase();
  add(db, { content: "a", tags: ["x", "y"] });
  add(db, { content: "b", tags: ["x", "z"] });
  add(db, { content: "c", tags: ["x"] });

  const tags = listTags(db);
  expect(tags[0]!.tag).toBe("x");
  expect(tags[0]!.count).toBe(3);
});

test("not found returns null or false", () => {
  const db = createNewDatabase();

  expect(get(db, "nonexistent")).toBeNull();
  expect(remove(db, "nonexistent")).toBe(false);
  expect(update(db, { id: "nonexistent", content: "x" })).toBe(false);
  expect(exportImage(db, "nonexistent")).toBeNull();
});
