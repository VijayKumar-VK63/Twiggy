# Architecture

## Auth and profile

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

## Confirmation rule

The confirmation id is held in SQLite rather than in the model or client state. `POST /api/orders/preview` generates a random 32-byte base64url id and stores it with the user id, restaurant id, cart hash, total, creation time, expiry five minutes later, and a null `used_at`.

`POST /api/orders` re-checks all of those fields in one SQLite transaction: the confirmation must belong to the user, be unused, be unexpired, match the current cart hash, and have an open restaurant, and an order over 2000 rupees must carry `acknowledgeHighValue: true`. Placement also re-checks every cart line against the user's current profile and requires acknowledgeOverBudget when the total exceeds the user's budget, both before the confirmation is consumed. Only after every check passes does it mark `used_at`, insert the order snapshot, clear the cart, and commit. A failed check rolls back, leaving the confirmation unused and the cart intact.

## MCP server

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
  participant LLM as Groq chat completions
  participant Tool as executeTool
  participant API as Existing Fastify route
  participant DB as SQLite

  Browser->>Route: message, last 20 history items, Bearer token
  Route->>Route: bearer auth, Groq config, body validation
  alt missing auth, config, or valid body
    Route-->>Browser: 401, 503, or 400
  else ready
    Route->>Agent: runTurn(user, message, history)
    loop at most six model calls
      Agent->>LLM: system prompt, messages, eight tool definitions
      alt model returns tool calls
        LLM-->>Agent: assistant tool_calls
        Agent->>Tool: tool name and JSON arguments
        Tool->>API: app.inject with bearer header
        API->>DB: existing route logic
        DB-->>API: rows or write result
        API-->>Tool: HTTP status and JSON body
        Tool-->>Agent: status and body
        Agent->>Agent: update preview memory or gate place_order
        Agent->>Agent: append tool result JSON, capped at 4000 chars
      else model returns final answer
        LLM-->>Agent: assistant content
        Agent-->>Route: reply and trace summaries
      end
    end
    Route-->>Browser: reply and toolCalls traces
  end
```

The browser frontend is static files under `apps/api/public/genie/`, served by `routes/genie.ts` without an external dependency or CDN. It keeps the bearer token only in `sessionStorage`, sends at most the last 20 user/assistant messages as history, renders all server-derived text with `textContent`, and reloads `GET /api/cart` after every reply.

`POST /api/genie/chat` authenticates first, reads Groq configuration second, and checks body validation third, using `attachValidation` so those errors are ordered correctly. The LLM client uses Groq's OpenAI-compatible `/openai/v1/chat/completions` endpoint with `tool_choice: "auto"` and a 20-second timeout. The model and tool schemas are hand-written JSON, keeping the hand-written MCP zod input schemas as the source of truth for validation and avoiding an extra schema-conversion dependency.

The MCP and Genie paths share `executeTool` in `apps/api/src/mcp/tools.ts`. It validates arguments with the existing MCP zod schemas, calls the existing Fastify routes with `app.inject`, and returns the parsed status and body. Thus the agent has no direct SQLite access and cannot bypass cart, guardrail, confirmation, or order rules. Tool results sent to the model are JSON strings truncated to 4000 characters; trace entries contain only a tool name, status, and short summary capped at 120 characters.

Preview gating for `place_order` is separate from the SQLite confirmation. When `preview_order` succeeds, the agent stores the confirmation id and expiry in an in-memory `Map` keyed by user id. Before calling the route for `place_order`, it requires an explicit latest-message yes, a live preview for that user, and an exact confirmation id match. A failed gate returns `place_order needs a preview and an explicit yes in this turn` to the model without calling the route. Successful placement, placement errors, and gate failures clear that user's preview entry. The loop stops before a seventh model call; if the sixth response still requests tools, those tools are not executed and the reply is the fixed retry message.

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
- The yes gate is a full-message match, and the server may issue `place_order` on a plain yes, so the model cannot place an order with a different ID or with extra instructions attached.
