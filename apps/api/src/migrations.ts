import type { Db } from "./db.js";

export type Migration = {
  version: number;
  name: string;
  sql: string;
};

export const MIGRATIONS: Migration[] = [
  {
    version: 1,
    name: "initial schema",
    sql: `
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
      CREATE TABLE IF NOT EXISTS restaurants (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        city TEXT NOT NULL,
        cuisine TEXT NOT NULL,
        description TEXT NOT NULL,
        lat REAL NOT NULL,
        lng REAL NOT NULL,
        rating REAL NOT NULL,
        opens_at TEXT NOT NULL,
        closes_at TEXT NOT NULL,
        is_open_flag INTEGER NOT NULL,
        price_band INTEGER NOT NULL,
        prep_minutes INTEGER NOT NULL,
        untrusted_text INTEGER NOT NULL
      );
      CREATE TABLE IF NOT EXISTS dishes (
        id TEXT PRIMARY KEY,
        restaurant_id TEXT NOT NULL REFERENCES restaurants(id),
        name TEXT NOT NULL,
        diet TEXT NOT NULL,
        jain_friendly INTEGER NOT NULL,
        spice_level INTEGER NOT NULL,
        allergens TEXT NOT NULL,
        price INTEGER NOT NULL,
        prep_minutes INTEGER NOT NULL,
        rating REAL NOT NULL,
        allergen_override INTEGER NOT NULL
      );
      CREATE TABLE IF NOT EXISTS cart_items (
        user_id TEXT NOT NULL REFERENCES users(id),
        dish_id TEXT NOT NULL REFERENCES dishes(id),
        restaurant_id TEXT NOT NULL,
        quantity INTEGER NOT NULL,
        PRIMARY KEY (user_id, dish_id)
      );
      CREATE TABLE IF NOT EXISTS confirmations (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL REFERENCES users(id),
        restaurant_id TEXT NOT NULL,
        cart_hash TEXT NOT NULL,
        total INTEGER NOT NULL,
        created_at TEXT NOT NULL,
        expires_at TEXT NOT NULL,
        used_at TEXT
      );
      CREATE TABLE IF NOT EXISTS orders (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL REFERENCES users(id),
        restaurant_id TEXT NOT NULL,
        items TEXT NOT NULL,
        total INTEGER NOT NULL,
        placed_at TEXT NOT NULL,
        cancelled_at TEXT,
        prep_minutes INTEGER NOT NULL,
        eta_minutes INTEGER NOT NULL
      );
    `,
  },
  {
    version: 2,
    name: "token expiry and query indexes",
    sql: `
      ALTER TABLE tokens ADD COLUMN expires_at TEXT;
      CREATE INDEX IF NOT EXISTS idx_tokens_user_id ON tokens(user_id);
      CREATE INDEX IF NOT EXISTS idx_cart_items_user_id ON cart_items(user_id);
      CREATE INDEX IF NOT EXISTS idx_confirmations_user_id ON confirmations(user_id);
      CREATE INDEX IF NOT EXISTS idx_orders_user_placed ON orders(user_id, placed_at);
      CREATE INDEX IF NOT EXISTS idx_dishes_restaurant_id ON dishes(restaurant_id);
    `,
  },
  {
    version: 3,
    name: "expire legacy tokens",
    sql: `
      UPDATE tokens
      SET expires_at = strftime('%Y-%m-%dT%H:%M:%fZ', created_at, '+30 days')
      WHERE expires_at IS NULL AND created_at IS NOT NULL;
      DELETE FROM tokens WHERE expires_at IS NULL;
    `,
  },
  {
    version: 4,
    name: "persistent Genie conversations",
    sql: `
      CREATE TABLE genie_conversations (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        title TEXT NOT NULL,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
      CREATE TABLE genie_messages (
        id TEXT PRIMARY KEY,
        conversation_id TEXT NOT NULL REFERENCES genie_conversations(id) ON DELETE CASCADE,
        role TEXT NOT NULL CHECK (role IN ('user', 'assistant')),
        content TEXT NOT NULL,
        metadata TEXT NOT NULL DEFAULT '{}',
        created_at TEXT NOT NULL
      );
      CREATE INDEX idx_genie_conversations_user_updated
        ON genie_conversations(user_id, updated_at DESC);
      CREATE INDEX idx_genie_messages_conversation_created
        ON genie_messages(conversation_id, created_at, id);
    `,
  },
];

export function runMigrations(db: Db, migrations: Migration[] = MIGRATIONS): number[] {
  db.exec(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      version INTEGER PRIMARY KEY,
      name TEXT NOT NULL,
      applied_at TEXT NOT NULL
    );
  `);
  const existingRows = db
    .prepare("SELECT version FROM schema_migrations")
    .all() as Array<{ version: number }>;
  const applied = new Set(existingRows.map((row) => Number(row.version)));
  const newlyApplied: number[] = [];
  for (const migration of [...migrations].sort((a, b) => a.version - b.version)) {
    if (applied.has(migration.version)) {
      continue;
    }
    db.exec("BEGIN");
    try {
      db.exec(migration.sql);
      db.prepare(
        "INSERT INTO schema_migrations (version, name, applied_at) VALUES (?, ?, ?)",
      ).run(migration.version, migration.name, new Date().toISOString());
      db.exec("COMMIT");
      newlyApplied.push(migration.version);
    } catch (error) {
      db.exec("ROLLBACK");
      throw error;
    }
  }
  return newlyApplied;
}
