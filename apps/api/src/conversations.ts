import { randomUUID } from "node:crypto";
import type { Db } from "./db.js";

export type Conversation = {
  id: string;
  title: string;
  createdAt: string;
  updatedAt: string;
  messageCount: number;
};

export type ConversationMessage = {
  id: string;
  role: "user" | "assistant";
  content: string;
  metadata: Record<string, unknown>;
  createdAt: string;
};

type ConversationRow = {
  id: string;
  title: string;
  created_at: string;
  updated_at: string;
  message_count: number;
};

type MessageRow = {
  id: string;
  role: "user" | "assistant";
  content: string;
  metadata: string;
  created_at: string;
};

function parseMetadata(raw: string): Record<string, unknown> {
  try {
    const value: unknown = JSON.parse(raw);
    if (typeof value === "object" && value !== null && !Array.isArray(value)) {
      return value as Record<string, unknown>;
    }
  } catch {
    // Invalid historical metadata is ignored; message content remains intact.
  }
  return {};
}

function mapConversation(row: ConversationRow): Conversation {
  return {
    id: row.id,
    title: row.title,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    messageCount: row.message_count,
  };
}

function ownedConversation(db: Db, userId: string, id: string): boolean {
  return Boolean(
    db.prepare("SELECT 1 FROM genie_conversations WHERE id = ? AND user_id = ?")
      .get(id, userId),
  );
}

export function listConversations(
  db: Db,
  userId: string,
  search = "",
): Conversation[] {
  const term = search.trim();
  const rows = db
    .prepare(
      `SELECT c.id, c.title, c.created_at, c.updated_at,
              COUNT(m.id) AS message_count
       FROM genie_conversations c
       LEFT JOIN genie_messages m ON m.conversation_id = c.id
       WHERE c.user_id = ? AND (? = '' OR c.title LIKE ? ESCAPE '\\')
       GROUP BY c.id
       ORDER BY c.updated_at DESC, c.id DESC
       LIMIT 100`,
    )
    .all(userId, term, `%${term.replace(/[\\%_]/g, "\\$&")}%`) as ConversationRow[];
  return rows.map(mapConversation);
}

export function createConversation(
  db: Db,
  userId: string,
  now: Date = new Date(),
): Conversation {
  const id = randomUUID();
  const timestamp = now.toISOString();
  db.prepare(
    `INSERT INTO genie_conversations (id, user_id, title, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?)`,
  ).run(id, userId, "New conversation", timestamp, timestamp);
  return { id, title: "New conversation", createdAt: timestamp, updatedAt: timestamp, messageCount: 0 };
}

export function getConversation(
  db: Db,
  userId: string,
  id: string,
): { conversation: Conversation; messages: ConversationMessage[] } | null {
  const rows = db
    .prepare(
      `SELECT c.id, c.title, c.created_at, c.updated_at,
              COUNT(m.id) AS message_count
       FROM genie_conversations c
       LEFT JOIN genie_messages m ON m.conversation_id = c.id
       WHERE c.id = ? AND c.user_id = ?
       GROUP BY c.id`,
    )
    .all(id, userId) as ConversationRow[];
  const row = rows[0];
  if (!row) return null;
  const messages = db
    .prepare(
      `SELECT id, role, content, metadata, created_at
       FROM genie_messages WHERE conversation_id = ?
       ORDER BY created_at ASC, rowid ASC`,
    )
    .all(id) as MessageRow[];
  return {
    conversation: mapConversation(row),
    messages: messages.map((message) => ({
      id: message.id,
      role: message.role,
      content: message.content,
      metadata: parseMetadata(message.metadata),
      createdAt: message.created_at,
    })),
  };
}

export function updateConversationTitle(
  db: Db,
  userId: string,
  id: string,
  title: string,
  now: Date = new Date(),
): boolean {
  const result = db
    .prepare(
      `UPDATE genie_conversations SET title = ?, updated_at = ?
       WHERE id = ? AND user_id = ?`,
    )
    .run(title.trim(), now.toISOString(), id, userId) as { changes?: number };
  return (result.changes ?? 0) > 0;
}

export function deleteConversation(db: Db, userId: string, id: string): boolean {
  if (!ownedConversation(db, userId, id)) return false;
  db.exec("BEGIN");
  try {
    db.prepare("DELETE FROM genie_messages WHERE conversation_id = ?").run(id);
    db.prepare("DELETE FROM genie_conversations WHERE id = ? AND user_id = ?").run(
      id,
      userId,
    );
    db.exec("COMMIT");
    return true;
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
}

export function appendConversationMessage(
  db: Db,
  userId: string,
  conversationId: string,
  role: "user" | "assistant",
  content: string,
  metadata: Record<string, unknown> = {},
  now: Date = new Date(),
): boolean {
  if (!ownedConversation(db, userId, conversationId)) return false;
  const timestamp = now.toISOString();
  db.prepare(
    `INSERT INTO genie_messages (id, conversation_id, role, content, metadata, created_at)
     VALUES (?, ?, ?, ?, ?, ?)`,
  ).run(randomUUID(), conversationId, role, content, JSON.stringify(metadata), timestamp);
  db.prepare("UPDATE genie_conversations SET updated_at = ? WHERE id = ? AND user_id = ?")
    .run(timestamp, conversationId, userId);
  if (role === "user") {
    db.prepare(
      `UPDATE genie_conversations SET title = ?
       WHERE id = ? AND user_id = ? AND title = 'New conversation'
         AND (SELECT COUNT(*) FROM genie_messages WHERE conversation_id = ?) = 1`,
    ).run(titleFromMessage(content), conversationId, userId, conversationId);
  }
  return true;
}

export function conversationHistory(
  db: Db,
  userId: string,
  conversationId: string,
  limit = 20,
): Array<{ role: "user" | "assistant"; content: string }> {
  const rows = db
    .prepare(
      `SELECT m.role, m.content
       FROM genie_messages m
       JOIN genie_conversations c ON c.id = m.conversation_id
       WHERE c.id = ? AND c.user_id = ?
       ORDER BY m.created_at DESC, m.rowid DESC LIMIT ?`,
    )
    .all(conversationId, userId, limit) as Array<{
    role: "user" | "assistant";
    content: string;
  }>;
  return rows.reverse();
}

export function titleFromMessage(content: string): string {
  const compact = content.replace(/\s+/g, " ").trim();
  if (compact.length <= 56) return compact || "New conversation";
  return `${compact.slice(0, 53).trimEnd()}…`;
}
