import { mkdirSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname } from "node:path";

export type Db = {
  exec(sql: string): void;
  prepare(sql: string): {
    run(...params: unknown[]): unknown;
    get(...params: unknown[]): unknown;
    all(...params: unknown[]): unknown;
  };
  close(): void;
};

type DatabaseSyncConstructor = new (path: string) => Db;

const require = createRequire(import.meta.url);
const { DatabaseSync } = require("node:sqlite") as {
  DatabaseSync: DatabaseSyncConstructor;
};

export function openDb(
  path: string = process.env.SQLITE_PATH ?? "data/twiggy.db",
): Db {
  if (path !== ":memory:") {
    mkdirSync(dirname(path), { recursive: true });
  }
  const db = new DatabaseSync(path);
  db.exec("PRAGMA foreign_keys = ON;");
  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      created_at TEXT NOT NULL,
      diet TEXT NOT NULL,
      allergens TEXT NOT NULL,
      city TEXT NOT NULL,
      budget INTEGER NOT NULL,
      email TEXT UNIQUE,
      password_hash TEXT,
      address TEXT,
      lat REAL,
      lng REAL
    );
    CREATE TABLE IF NOT EXISTS tokens (
      token_hash TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id),
      created_at TEXT
    );
  `);
  return db;
}
