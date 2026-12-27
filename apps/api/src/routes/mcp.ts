import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { authenticate } from "../auth.js";
import { MCP_PATH } from "../contract.js";
import type { Db } from "../db.js";
import { registerMcpTools } from "../mcp/tools.js";

export function registerMcpRoutes(app: FastifyInstance, db: Db): void {
  async function requireAuth(
    request: FastifyRequest,
    reply: FastifyReply,
  ): Promise<void> {
    if (!authenticate(db, request.headers.authorization)) {
      await reply.code(401).send({ error: "unauthorized" });
    }
  }

  async function handleMcpRequest(
    request: FastifyRequest,
    reply: FastifyReply,
  ): Promise<void> {
    const authorization = request.headers.authorization;
    if (!authorization || !authenticate(db, authorization)) {
      await reply.code(401).send({ error: "unauthorized" });
      return;
    }

    const server = new McpServer({
      name: "twiggy-genie",
      version: "0.1.0",
    });
    registerMcpTools(server, app, authorization);

    const transport = new StreamableHTTPServerTransport({
      sessionIdGenerator: undefined,
    });

    let closed = false;
    const close = (): void => {
      if (closed) return;
      closed = true;
      void transport.close().catch(() => undefined);
      void server.close().catch(() => undefined);
    };
    reply.raw.on("close", close);

    const raw = reply.raw;
    const originalWriteHead = raw.writeHead.bind(raw);
    raw.writeHead = ((
      statusCode: number,
      statusMessageOrHeaders?:
        | string
        | Record<string, string | number | string[]>,
      maybeHeaders?: Record<string, string | number | string[]>,
    ) => {
      const withCacheHeaders = (
        headers: Record<string, string | number | string[]> | undefined,
      ) => ({
        ...headers,
        "cache-control": "no-store, no-transform",
      });
      if (typeof statusMessageOrHeaders === "string") {
        return originalWriteHead(
          statusCode,
          statusMessageOrHeaders,
          withCacheHeaders(maybeHeaders),
        );
      }
      return originalWriteHead(
        statusCode,
        withCacheHeaders(statusMessageOrHeaders),
      );
    }) as typeof raw.writeHead;

    reply.hijack();
    try {
      await server.connect(transport);
      await transport.handleRequest(request.raw, reply.raw, request.body);
    } catch (error) {
      close();
      app.log.error(error);
      if (!reply.raw.headersSent) {
        reply.raw.writeHead(500, { "content-type": "application/json" });
        reply.raw.end(JSON.stringify({ error: "internal server error" }));
      } else if (!reply.raw.writableEnded) {
        reply.raw.end();
      }
    }
  }

  const routeOptions = { onRequest: requireAuth, bodyLimit: 16 * 1024 };

  app.post(MCP_PATH, routeOptions, handleMcpRequest);
  app.get(MCP_PATH, routeOptions, handleMcpRequest);
  app.delete(MCP_PATH, routeOptions, handleMcpRequest);
}
