import { Database } from "bun:sqlite";
import { existsSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { homedir } from "node:os";

const DEFAULT_PATH = join(homedir(), ".mem", "mem.db");

const SCHEMA = `
  CREATE TABLE IF NOT EXISTS memories (
    id         TEXT PRIMARY KEY,
    title      TEXT,
    content    TEXT NOT NULL,
    type       TEXT NOT NULL DEFAULT 'note',
    source     TEXT,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
  );

  CREATE TABLE IF NOT EXISTS images (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    memory_id  TEXT NOT NULL REFERENCES memories(id) ON DELETE CASCADE,
    data       BLOB NOT NULL,
    mime_type  TEXT NOT NULL,
    filename   TEXT
  );

  CREATE TABLE IF NOT EXISTS tags (
    memory_id  TEXT NOT NULL REFERENCES memories(id) ON DELETE CASCADE,
    tag        TEXT NOT NULL,
    UNIQUE(memory_id, tag)
  );

  CREATE INDEX IF NOT EXISTS idx_tags_tag ON tags(tag);
  CREATE INDEX IF NOT EXISTS idx_tags_memory_id ON tags(memory_id);
  CREATE INDEX IF NOT EXISTS idx_memories_type ON memories(type);
  CREATE INDEX IF NOT EXISTS idx_memories_created_at ON memories(created_at);
  CREATE INDEX IF NOT EXISTS idx_images_memory_id ON images(memory_id);
`;

const FTS_SCHEMA = `
  CREATE VIRTUAL TABLE IF NOT EXISTS memories_fts USING fts5(
    memory_id,
    title,
    content,
    tags,
    tokenize='porter unicode61'
  );
`;

export function ensureDatabase(path?: string): Database {
  const dbPath = path ?? DEFAULT_PATH;
  const dir = dirname(dbPath);

  if (!existsSync(dir)) {
    mkdirSync(dir, { recursive: true });
  }

  const db = new Database(dbPath);
  db.run("PRAGMA journal_mode = WAL");
  db.run("PRAGMA foreign_keys = ON");
  db.run(SCHEMA);
  db.run(FTS_SCHEMA);

  return db;
}
