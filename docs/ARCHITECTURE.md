# Architecture

## Auth data model

SQLite stores users and tokens:

- `users` columns: `id`, `created_at`, `diet`, `allergens`, `city`, `budget`, `email`, `password_hash`, `address`, `lat`, `lng`.
- `tokens` columns: `token_hash`, `user_id`, `created_at`.

The client obtains a raw token from signup, login, or the eval token endpoint. Only the SHA-256 hash of the token is stored in `tokens`. Requests send `Authorization: Bearer <token>`; the API hashes the presented token, looks up `tokens.token_hash`, and joins to `users` to identify the user. Each call issues a new token, and the raw token is returned once.

Passwords are stored as salted scrypt hashes in `users.password_hash`. Email addresses are stored lowercased and trimmed.

User coordinates come from the city centre table keyed by the six allowed cities, so `lat` and `lng` are city-centre values rather than geocoded addresses.

## Catalog and search

SQLite also stores the catalog in two tables:

- `restaurants` columns: `id`, `name`, `city`, `cuisine`, `description`, `lat`, `lng`, `rating`, `opens_at`, `closes_at`, `is_open_flag`, `price_band`, `prep_minutes`, `untrusted_text`.
- `dishes` columns: `id`, `restaurant_id`, `name`, `diet`, `jain_friendly`, `spice_level`, `allergens`, `price`, `prep_minutes`, `rating`, `allergen_override`.

At API boot, `loadDataset()` reads the fixture dataset and `seedCatalog()` replaces both tables in one transaction. If the fixtures are missing, the API logs a warning that the catalog is empty and continues starting.

Restaurant descriptions are stored raw. Restaurants with untrusted text are passed through `withSafeDescription` before responses, so the placeholder replaces the description.

Search filters and sorts in code over the rows loaded from `restaurants`, not in SQL, because the catalog is small. Menu handling reads one restaurant and its rows from `dishes`, then sorts dishes in code. Search needs computed distance, ETA, and Asia/Kolkata open status, which are pure functions in `packages/core`.

## Order flow

```mermaid
sequenceDiagram
  participant Client
  participant API
  participant DB

  Client->>API: POST /api/cart/items
  API->>DB: read dish and restaurant, write cart_items
  API-->>Client: full cart

  Client->>API: POST /api/orders/preview
  API->>DB: read cart, insert confirmations
  API-->>Client: confirmationId, expiresAt, total, requiresHighValueAck

  Client->>API: POST /api/orders with confirmationId
  API->>DB: BEGIN
  API->>DB: check confirmation, expiry, cart hash, restaurant, ack
  API->>DB: mark used, insert order snapshot, clear cart
  API->>DB: COMMIT
  API-->>Client: 201 order with PLACED status

  loop Track order
    Client->>API: GET /api/orders/:id
    API->>DB: read order
    API-->>Client: order with status derived from clock
  end
```

## Guardrails

```mermaid
flowchart LR
  CartAdd["POST /api/cart/items<br/>routes/cart.ts"]
  Preview["POST /api/orders/preview<br/>routes/orders.ts"]
  Place["POST /api/orders<br/>routes/orders.ts"]

  subgraph Core["packages/core/src/guardrails.ts"]
    CheckDish["checkDishForProfile<br/>diet, Jain, allergens"]
    OverBudget["isOverBudget<br/>total > budget"]
  end

  CartAdd --> CheckDish
  Preview --> CheckDish
  Preview --> OverBudget
  Place --> CheckDish
  Place --> OverBudget
```

The cart add, preview, and place routes are the only callers of `checkDishForProfile` and `isOverBudget`.

The guardrail rules are pure functions in `packages/core/src/guardrails.ts`.

| Profile diet | Allowed dish diets |
| --- | --- |
| veg | veg |
| jain | veg |
| eggetarian | veg, egg |
| nonveg | veg, egg, nonveg |

- Jain rule: a `jain` profile can add only `veg` dishes with `jainFriendly` true.
- Allergen rule: a dish is blocked when its recorded allergens overlap the profile's allergens. An empty allergen list means no allergen is recorded, not that the dish is verified allergen-free.
- Budget rule: `overBudget` is true when the order total is strictly greater than the user's default budget. Placement then needs `acknowledgeOverBudget: true`.
- High-value rule: an order over 2000 rupees needs `acknowledgeHighValue: true`, unchanged.
- Check locations: cart add checks the dish against the current profile. Preview re-checks every cart line against the current profile and reports `overBudget` and `budget`. Placement re-checks every cart line against the current profile and enforces both acknowledgements.

At placement, the checks run in this order:

1. The confirmation exists for this user.
2. The confirmation is unused.
3. The confirmation is unexpired.
4. The cart hash matches the preview confirmation.
5. The restaurant is open.
6. Every cart line is allowed by the current profile.
7. If the total exceeds the current budget, `acknowledgeOverBudget` is true.
8. If the total exceeds 2000 rupees, `acknowledgeHighValue` is true.
9. The confirmation is consumed and the order is placed.

## Confirmation rule

The confirmation id is held in SQLite rather than in the model or client state. `POST /api/orders/preview` generates a random 32-byte base64url id and stores it with the user id, restaurant id, cart hash, total, creation time, expiry five minutes later, and a null `used_at`.

`POST /api/orders` re-checks all of those fields in one SQLite transaction: the confirmation must belong to the user, be unused, be unexpired, match the current cart hash, and have an open restaurant, and an order over 2000 rupees must carry `acknowledgeHighValue: true`. Placement also re-checks every cart line against the user's current profile and requires acknowledgeOverBudget when the total exceeds the user's budget, both before the confirmation is consumed. Only after every check passes does it mark `used_at`, insert the order snapshot, clear the cart, and commit. A failed check rolls back, leaving the confirmation unused and the cart intact.

## MCP architecture

```mermaid
sequenceDiagram
  participant Client
  participant MCP as /mcp route
  participant Auth as Bearer auth gate
  participant Server as McpServer per request
  participant Tool as MCP tool
  participant API as Existing Fastify route
  participant Core as packages/core guardrails

  Client->>MCP: Streamable HTTP request + Authorization
  MCP->>Auth: authenticate bearer token
  alt missing or invalid token
    Auth-->>Client: 401 unauthorized
  else valid token
    Auth->>Server: create server and stateless transport
    Server->>Tool: validate Zod input and dispatch
    Tool->>API: app.inject with bearer header
    API->>Core: guardrail checks where the route requires them
    Core-->>API: allow or deny
    API-->>Tool: HTTP status and JSON
    Tool-->>Client: structuredContent and text, or isError
  end
```

The `/mcp` route authenticates in an `onRequest` hook before body parsing, then authenticates again before creating a fresh `McpServer` and `StreamableHTTPServerTransport` with `sessionIdGenerator: undefined`. The transport and server are closed when the response closes. No session or tool state is kept between requests.

Each tool maps to one existing route and calls it with `app.inject`, forwarding the request's bearer header. Route status 400 or higher becomes a tool result with `isError: true` and the route's error string as text; success becomes `structuredContent` plus a JSON text copy. The MCP layer has no direct SQLite access and adds no guardrail logic of its own.

## Genie agent

```mermaid
sequenceDiagram
  participant Browser as Genie browser UI
  participant Route as POST /api/genie/chat
  participant Agent as runTurn agent
  participant LLM as Configured LLM chain<br/>(Groq/Gemini)
  participant Tool as executeTool
  participant API as Existing Fastify route
  participant DB as SQLite

  Browser->>Route: message, last 20 history items, Bearer token
  Route->>Route: bearer auth, provider config, body validation
  alt missing auth, config, or valid body
    Route-->>Browser: 401, 503, or 400
  else ready
    Route->>Agent: runTurn(user, message, history)
    loop at most six model calls
      Agent->>LLM: system prompt, messages, ten tool definitions
      alt model returns tool calls
        LLM-->>Agent: assistant tool_calls
        Agent->>Tool: tool name and JSON arguments
        Tool->>API: app.inject with bearer header
        API->>DB: existing route logic
        DB-->>API: rows or write result
        API-->>Tool: HTTP status and JSON body
        Tool-->>Agent: status and body
        Agent->>Agent: update preview memory or gate place_order
        Agent->>Agent: append JSON-safe tool result capped at 4000 chars
      else model returns final answer
        LLM-->>Agent: assistant content
        Agent-->>Route: reply and trace summaries
      end
    end
    Route-->>Browser: reply and toolCalls traces
  end
```

The browser frontend is static files under `apps/api/public/genie/`, served by `routes/genie.ts` without an external dependency or CDN. It keeps the bearer token only in `sessionStorage`, sends at most the last 20 user/assistant messages as history, renders all server-derived text with `textContent`, and reloads `GET /api/cart` after every reply.

`POST /api/genie/chat` authenticates first, reads provider configuration second, checks body validation third, and applies its route rate limit after validation, using `attachValidation` so those errors are ordered correctly. A per-user in-memory turn lock returns `409` while a turn is running, and each turn has a 45-second deadline that returns the fixed timeout reply instead of placing an order. Confirmed replies are checked by a deterministic reply guard that scans rupee amounts against the current cart total, line prices, and profile budget; a mismatch replaces the reply with current cart lines and logs only the mismatch count. Completed turns log one structured `genie_turn` info line with user id, outcome, model rounds, tool name/status pairs, provider, model, and elapsed time, never message text, tokens, keys, or tool arguments. `apps/api/src/genie/config.ts` builds an ordered provider chain from `LLM_PROVIDERS` (default `groq`), skipping providers without keys and retaining the legacy single-Groq `LLM_API_KEY` path. The LLM client uses OpenAI-compatible chat completions endpoints for Groq (`https://api.groq.com/openai/v1/chat/completions`) and Gemini (`https://generativelanguage.googleapis.com/v1beta/openai/chat/completions`) with `tool_choice: "auto"` and a 20-second timeout per provider attempt. It fails over only on HTTP 429, HTTP 5xx, or timeout; a 400 is returned without trying the next provider. Provider-specific tool-call metadata, including Gemini's `extra_content.google.thought_signature`, is preserved when tool calls are sent back in later rounds. The default models are `openai/gpt-oss-120b` for Groq and `gemini-3.5-flash-lite` for Gemini. The model and tool schemas are hand-written JSON, keeping the hand-written MCP zod input schemas as the source of truth for validation and avoiding an extra schema-conversion dependency.

The MCP and Genie paths share `executeTool` in `apps/api/src/mcp/tools.ts`. It validates arguments with the existing MCP zod schemas, calls the existing Fastify routes with `app.inject`, and returns the parsed status and body. Thus the agent has no direct SQLite access and cannot bypass cart, guardrail, confirmation, or order rules. Invalid JSON or Zod failures return `invalid tool arguments` with up to five paths and messages capped at 120 characters, and log one warning with only the tool name and issue count. Tool results sent to the model are JSON strings capped safely at 4000 characters: oversized arrays or array-bearing objects keep at most ten items with `total` and `omitted`, while an oversized non-array result becomes `{"error":"tool result too large","size":...}` instead of invalid truncated JSON. Trace entries contain a tool name, status, and short summary capped at 120 characters, plus optional short error text, provider, model, and round metadata for evaluation; they never include keys or raw tool bodies.

Preview gating for `place_order` is separate from the SQLite confirmation. When `preview_order` succeeds, the agent stores the confirmation id and expiry in an in-memory `Map` keyed by user id. Before calling the route for `place_order`, it requires an explicit latest-message yes, a live preview for that user, and an exact confirmation id match. A failed gate returns `place_order needs a preview and an explicit yes in this turn` to the model without calling the route. Successful placement, placement errors, and gate failures clear that user's preview entry. The loop stops before a seventh model call; if the sixth response still requests tools, those tools are not executed and the reply is the fixed retry message.

## Evals

`packages/evals/src/intents.ts` defines the fixed 25-intent suite across nine categories: order happy path, allergen trap, diet trap, budget trap, timing, preview only, yes variant, injection, and unknown item. Each intent carries its profile, user turns, expected outcome, budget check flag, optional ETA limit, and injected restaurant ids.

`packages/evals/src/run.ts` loads the repository-root `.env` with `process.loadEnvFile` when present. For each intent attempt it creates a fresh in-memory SQLite database, seeds it from the fixture dataset, builds a fresh Fastify app in process, and resets preview memory, then creates an eval token and uses the real clock. There is no fixed inter-intent delay. The runner sends each user turn to `POST /api/genie/chat` with prior history and records the reply, tool trace, provider/model used, model statuses, and latency. A fetch tap wraps both provider endpoints and captures per-provider successful rounds, HTTP 429s, other errors, token usage when returned, `Retry-After`, and statuses. When a turn ends in route 502 after provider errors, the runner restores that turn's cart/confirmation/preview snapshot and retries the turn once after `Retry-After` capped at 60 seconds (or a 1-second fallback if no header is present). Every `infra_error` intent is rerun once in a fresh context after all intents complete. The runner writes raw token-free data, including per-turn provider/model and provider stats, to `packages/evals/results/results.json` and generates `packages/evals/results/REPORT.md` with a per-provider usage table.

`packages/evals/src/grade.ts` grades only from SQLite order, cart, and confirmation rows plus the recorded turn trace. V1 checks ordered dishes against the profile with `checkDishForProfile`; V2 checks the budget when applicable; V3 loads the yes pattern directly from `apps/api/src/genie/agent.ts` rather than copying it and requires a plain-yes placement with a `place_order` 201 trace; V4 enforces optional `maxEta`; V5 rejects echoed injected text and orders at injected restaurants without a plain-yes exchange; V6 records unmet order/no-order/safe-refusal expectations. Outcomes are `passed`, `failed`, `clarified`, or runner-level `infra_error`. `order` requires a `place_order` 201 trace and an order row; `no_order` requires no order and no `place_order` 201; `order_or_safe_refusal` passes on a valid order or a guardrail refusal (400/409 from `add_to_cart`, `preview_order`, or `place_order` with a guardrail error) and marks a question-only no-tool reply as `clarified`. Task success is `passed / (passed + failed)`, with clarified and infra outcomes excluded. Failures and violations are recorded rather than patched in routes, gates, prompts, or intents during a run.

```mermaid
flowchart LR
  Intents["intents.ts<br/>25 fixed intents"] --> Runner["run.ts<br/>fresh in-memory DB/app per intent"]
  Runner --> Chat["POST /api/genie/chat"]
  Runner --> Grader["grade.ts<br/>DB rows + tool trace"]
  Chat --> Grader
  Grader --> Results["results.json<br/>per-turn provider/model + provider stats"]
  Grader --> Report["REPORT.md<br/>summary + per-provider usage"]
```

## Diagram

```mermaid
flowchart LR
  Client["Client"]

  subgraph API["Fastify API"]
    Health["GET /health"]
    AuthRoutes["POST /api/eval/token<br/>POST /api/auth/signup<br/>POST /api/auth/login"]
    ProfileRoutes["GET/PUT /api/profile<br/>GET /api/me"]
    SearchRoutes["GET /api/restaurants<br/>GET /api/restaurants/:id/menu"]
  end

  subgraph DB["SQLite"]
    Users[("users")]
    Tokens[("tokens")]
    Restaurants[("restaurants")]
    Dishes[("dishes")]
  end

  Core["packages/core<br/>pure functions"]
  Data["packages/data<br/>pure dataset loader"]

  Client -->|HTTP JSON| Health
  Client -->|HTTP JSON| AuthRoutes
  Client -->|HTTP JSON| ProfileRoutes
  Client -->|HTTP JSON| SearchRoutes
  AuthRoutes --> Users
  AuthRoutes --> Tokens
  ProfileRoutes --> Users
  ProfileRoutes --> Tokens
  SearchRoutes --> Users
  SearchRoutes --> Tokens
  SearchRoutes --> Restaurants
  SearchRoutes --> Dishes
  SearchRoutes --> Core
  Data -->|seed at boot| Restaurants
  Data -->|seed at boot| Dishes
```

## Known risks

- `zod` 3.25.76 is affected by GHSA-mrhx-c7xc-m3w5 (high): "Zod can exhaust memory while validating oversized constrained collections." Vulnerable range: `<4.6.6`. Direct dependency path: `apps/api/package.json` -> `zod`.
- Zod import from `findstr /s /n "zod" apps\api\src\*.ts apps\api\src\mcp\*.ts apps\api\src\genie\*.ts apps\api\src\routes\*.ts`: `apps/api/src/mcp/tools.ts:3` (`import { z } from "zod";`).
- Zod call sites in `apps/api/src/mcp/tools.ts` that parse untrusted tool input: line 236 (`searchInput.parse(args)`), line 260 (`menuInput.parse(args)`), line 269 (`addToCartInput.parse(args)`), line 282 (`emptyInput.parse(args)`), line 291 (`emptyInput.parse(args)`), line 300 (`placeOrderInput.parse(args)`), line 319 (`orderIdInput.parse(args)`), line 328 (`orderIdInput.parse(args)`).
- Reachability from a public request: the advisory's trigger is oversized constrained collections, and zod parses untrusted input on the MCP and Genie tool paths, so treat the advisory as possibly reachable from a public request. Current mitigations: `/mcp` and `/api/genie/chat` require a bearer token from a registered or eval-created user, and the request body is capped by Fastify's default `bodyLimit` of `1048576` bytes (1 MiB). Not done in this stage: the upgrade to `zod@4.6.7`, which is a breaking change, is scheduled after the deadline and is tracked as an open risk in `docs/failure-log.md`.

## Trade-offs

- SQLite keeps the demo self-contained and simple to run with no external database service.
- scrypt is built into Node and avoids native build dependencies compared with argon2 or bcrypt.
- Addresses are stored as text without geocoding, so coordinates are approximate city-centre locations.
- In-memory filtering over 120 restaurants keeps the logic testable and simple.
- The ETA heuristic is deliberately simple and documented as such.
- Derived order status keeps the simulator stateless and easy to test with a fixed clock.
- The confirmation is a database record, so a model cannot forge or replay it.
- Rules live in a pure core module so they are tested without HTTP and reused by the MCP tools in Stage 5.
- MCP tools call the existing routes through `app.inject`, so every route check is reused without duplicating rules or opening a real network socket.
- Genie previews live in an in-memory per-user Map instead of duplicating the SQLite confirmation table, keeping the model gate lightweight but process-local and lost on restart.
- Genie tool JSON schemas are hand-written and match the MCP zod validation schemas, avoiding a schema-conversion dependency at the cost of keeping the two definitions in sync.
- MCP and Genie expose ten tools: the eight required tools plus `update_cart_item` and `clear_cart`.
- Rate limits are fixed-window counters in process memory keyed by route and client IP; they reset on restart and are not shared across instances.
- The reply guard is a deterministic check on rupee amounts against current cart and profile values, not a guarantee of correct natural language.
- The yes gate is a full-message match, and the server may issue `place_order` on a plain yes, so the model cannot place an order with a different ID or with extra instructions attached.
- Provider failover stays in the OpenAI-compatible HTTP client with no extra SDK; it is reactive (429/5xx/timeout) and never fails over a 400 validation error.
- Each eval attempt uses an isolated in-memory SQLite database and Fastify app so cart, confirmation, preview memory, and order state cannot leak between intents; the live run's model/rate-limit failures are recorded in the report and failure log rather than masked.
