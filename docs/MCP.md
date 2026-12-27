# MCP server

Twiggy Genie exposes its ten commerce tools through a stateless Streamable HTTP MCP endpoint at `/mcp` (default `http://localhost:3000/mcp`).

## Authentication

Every MCP request requires the same `Authorization: Bearer <token>` header as the HTTP API. Missing, malformed, or revoked tokens return `401 {"error":"unauthorized"}` before the request body is parsed. Tokens come from `POST /api/eval/token`, `POST /api/auth/signup`, or `POST /api/auth/login`, and can be revoked with `POST /api/auth/logout`.

## Transport and lifecycle

- Transport: Streamable HTTP.
- The server is stateless: there is no MCP session, session id, server-initiated notification, or resumable stream.
- Each authenticated request creates a fresh `McpServer` and transport and closes both when the response finishes.
- There is no MCP OAuth flow; authentication uses the existing bearer token.
- Tool calls execute the existing Fastify routes in process through `app.inject`, so cart, guardrail, confirmation, idempotency, and order rules are not duplicated in the MCP layer.
- Request bodies are limited to 16 KiB; `/mcp` is rate limited to 120 requests per minute per IP. Normal MCP responses use `Cache-Control: no-store`; hijacked streamable-HTTP responses force `Cache-Control: no-store, no-transform`.
- Group ordering routes are intentionally HTTP-only and are not registered as MCP tools.

## Tools

| Tool | Input | Underlying route |
| --- | --- | --- |
| `search_restaurants` | `q?`, `cuisine?`, `city?`, `priceBand?`, `minRating?`, `maxEta?`, `openOnly?`, `limit?` | `GET /api/restaurants` |
| `get_menu` | `restaurantId` | `GET /api/restaurants/:id/menu` |
| `add_to_cart` | `dishId`, `quantity` | `POST /api/cart/items` |
| `update_cart_item` | `dishId`, `quantity` | `PUT /api/cart/items/:dishId` |
| `view_cart` | none | `GET /api/cart` |
| `clear_cart` | none | `DELETE /api/cart` |
| `preview_order` | none | `POST /api/orders/preview` |
| `place_order` | `confirmationId`, `acknowledgeHighValue?`, `acknowledgeOverBudget?`, `idempotencyKey?` | `POST /api/orders` |
| `track_order` | `orderId` | `GET /api/orders/:id` |
| `cancel_order` | `orderId` | `POST /api/orders/:id/cancel` |

Input schemas reject unknown fields and keep strict bounds. `search_restaurants` accepts `openOnly` as a boolean; the HTTP query uses `"true"` or `"false"`. `place_order` requires a `confirmationId` returned by `preview_order`; the server does not invent one. `idempotencyKey` is optional, trimmed, and limited to 200 characters; the body value takes precedence if `idempotency-key` is also present.

Direct MCP filter bounds are never widened or clamped: out-of-range `maxEta`, `minRating`, `limit`, or `priceBand` values fail the strict schema (shared execution returns `400 {"error":"invalid tool arguments",...}`; the MCP protocol may surface its own input-validation error). Existing narrow normalization of string-encoded numbers/booleans and dropped unknown fields is unchanged. The optional model-facing Genie loop separately applies range bounds before invoking the same strict tool executor; that agent-only normalization is documented in [API.md](API.md#genie-web-agent).

Successful calls return the route JSON as both `structuredContent` and JSON text. A route response with status `400` or higher returns `isError: true` with the route's error text. A `place_order` replay for the same user and idempotency key returns the existing order with `idempotent: true` as a successful result. Full request and response semantics are in [API.md](API.md).

## Confirmation and guardrails

- `add_to_cart` and quantity increases enforce diet, Jain, allergen, budget, and restaurant-open checks in `packages/core` and the API routes.
- `preview_order` creates a five-minute, single-use confirmation bound to the user, cart contents, and total. Preview does not clear or reserve the cart.
- `place_order` accepts only a valid, unexpired, unused confirmation for the same user and unchanged cart. Without an idempotency key, retrying a consumed confirmation returns `confirmation already used`; with the original key, retrying returns the existing order as an idempotent replay even though the confirmation is now consumed.
- Orders above 2000 rupees require `acknowledgeHighValue: true`; the deterministic Genie flow asks for a second confirmation before sending that acknowledgement.
- Over-budget orders require `acknowledgeOverBudget: true` when requested by the route contract.
- Cancellation is allowed only before delivery.
- Restaurant and menu text is untrusted data. Descriptions containing instruction-like text are withheld by the search and menu routes.

## Connect with MCP Inspector

1. Start the API with `npm run dev:api`. Search and menus need the dataset in `packages/data/fixtures/`.
2. Get a token:

   ```bash
   curl -X POST http://localhost:3000/api/eval/token \
     -H "Content-Type: application/json" \
     -d "{\"diet\":\"veg\",\"allergens\":[\"peanut\"],\"city\":\"Pune\",\"budget\":500}"
   ```

3. Run `npx @modelcontextprotocol/inspector`.
4. Choose the Streamable HTTP transport, set the URL to `http://localhost:3000/mcp`, and add `Authorization: Bearer <token>`.
5. List tools to confirm all ten tools, then exercise search, menu, cart, preview, and place with the returned `confirmationId`.

## Contract verification

With a fixture-backed API running on port 3000:

```bash
node apps/api/scripts/mcp-conformance.mjs http://localhost:3000
```

The script checks authentication, tool discovery, schemas, guardrails, confirmation handling, and order flows. The last recorded local fixture-open run passed `12` checks with `0` failures and `0` skips. Re-run it after API or tool-contract changes.

## Known limitations

- Stateless only; no MCP session or resumable stream.
- Bearer tokens expire 30 days after issue; `/api/auth/logout` revokes the current token immediately.
- Local SQLite and in-memory preview/rate-limit state are single-process.
- Group ordering, including invitations, baskets, and group checkout, is available only through the HTTP API, not MCP tools.
- The MCP layer inherits every API limitation documented in [API.md](API.md) and the repository [README](../README.md).
