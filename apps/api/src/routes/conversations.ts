import type { FastifyInstance } from "fastify";
import { authenticate } from "../auth.js";
import {
  createConversation,
  deleteConversation,
  getConversation,
  listConversations,
  updateConversationTitle,
} from "../conversations.js";
import type { Db } from "../db.js";
import { formatValidationError } from "../validation.js";

const COLLECTION_PATH = "/api/genie/conversations";
const titleSchema = {
  body: {
    type: "object",
    additionalProperties: false,
    required: ["title"],
    properties: { title: { type: "string", minLength: 1, maxLength: 80 } },
  },
};

export function registerConversationRoutes(
  app: FastifyInstance,
  db: Db,
  clock: () => Date = () => new Date(),
): void {
  app.get(COLLECTION_PATH, async (request, reply) => {
    const user = authenticate(db, request.headers.authorization, clock());
    if (!user) return reply.code(401).send({ error: "unauthorized" });
    const query = request.query as { q?: string };
    return { conversations: listConversations(db, user.id, query.q ?? "") };
  });

  app.post(COLLECTION_PATH, async (request, reply) => {
    const user = authenticate(db, request.headers.authorization, clock());
    if (!user) return reply.code(401).send({ error: "unauthorized" });
    return reply.code(201).send({ conversation: createConversation(db, user.id, clock()) });
  });

  app.get(`${COLLECTION_PATH}/:id`, async (request, reply) => {
    const user = authenticate(db, request.headers.authorization, clock());
    if (!user) return reply.code(401).send({ error: "unauthorized" });
    const { id } = request.params as { id: string };
    const conversation = getConversation(db, user.id, id);
    if (!conversation) return reply.code(404).send({ error: "conversation not found" });
    return conversation;
  });

  app.patch(
    `${COLLECTION_PATH}/:id`,
    { schema: titleSchema, attachValidation: true },
    async (request, reply) => {
      const user = authenticate(db, request.headers.authorization, clock());
      if (!user) return reply.code(401).send({ error: "unauthorized" });
      if (request.validationError) {
        return reply.code(400).send({ error: formatValidationError(request.validationError) });
      }
      const { id } = request.params as { id: string };
      const { title } = request.body as { title: string };
      if (!title.trim()) {
        return reply.code(400).send({ error: "title must not be blank" });
      }
      if (!updateConversationTitle(db, user.id, id, title, clock())) {
        return reply.code(404).send({ error: "conversation not found" });
      }
      return { conversation: getConversation(db, user.id, id)?.conversation };
    },
  );

  app.delete(`${COLLECTION_PATH}/:id`, async (request, reply) => {
    const user = authenticate(db, request.headers.authorization, clock());
    if (!user) return reply.code(401).send({ error: "unauthorized" });
    const { id } = request.params as { id: string };
    if (!deleteConversation(db, user.id, id)) {
      return reply.code(404).send({ error: "conversation not found" });
    }
    return reply.code(204).send();
  });
}
