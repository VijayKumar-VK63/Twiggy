# Twiggy Genie

Twiggy Genie is a food ordering MCP server and web agent (Genie) built for the Twiggy take-home. All tools are free or open source.

## Status

| Stage | Name | Status |
| --- | --- | --- |
| 0 | Setup | Done |
| 1 | Dataset loader and validator | Done |
| 2 | Auth, profile, eval token | Done |
| 3 | Commerce API | Done |
| 4 | Guardrail engine | Done |
| 5 | MCP server and confirmation | Done |
| 6 | Genie agent | Done |
| 7 | Evals | In progress |
| 8 | Hardening and deployment | Not started |

## Setup

Requires Node 22 or newer. Run `npm install`, `npm test`, and `npm run dev:api`. The API listens on port 3000, and `GET /health` returns `{"ok":true}`.

If data/twiggy.db exists from an earlier version, delete it. The schema changed in Stage 2 part 2.
Search and menus need the dataset in packages/data/fixtures/ locally. CI runs without it, so those data checks are skipped.

## Environment variables

- `LLM_PROVIDERS`: Optional comma-separated ordered failover list. Supported values are `groq` and `gemini`. Defaults to `groq`.
- `GROQ_API_KEY`: API key for Groq. `GROQ_MODEL` is optional and defaults to `openai/gpt-oss-120b`.
- `GEMINI_API_KEY`: API key for Gemini. `GEMINI_MODEL` is optional and defaults to `gemini-3.5-flash-lite`.
- Legacy fallback: when `LLM_PROVIDERS` is unset, `LLM_PROVIDER=groq`, and `GROQ_API_KEY` is absent, the agent accepts `LLM_API_KEY` and optional `LLM_MODEL` as the Groq configuration.
- Providers without a key are skipped. Failover happens only on HTTP 429, HTTP 5xx, or timeout; a 400 response is returned without trying the next provider. The last error is reported without provider keys or response bodies.
- For example, `LLM_PROVIDERS=gemini,groq` uses Gemini first and fails over to Groq.

Real values go in a local `.env` file, which is not committed. The API loads the repository-root `.env` at startup when present. Without any configured provider key, the Genie chat route returns `503 {"error":"genie unavailable: LLM_API_KEY is not set"}`.

## Tests

- `npm test` runs every workspace's test suite.
- The data integration tests need the dataset in `packages/data/fixtures/`, which is not committed. Without it, six integration tests are skipped with a warning. This is expected on CI.
- Set `TWIGGY_REQUIRE_FIXTURES=1` before `npm test` to make a missing dataset fail instead.

## Dataset

The restaurant and dish files come with the challenge brief and go in `packages/data/fixtures/`. They are excluded from version control until their redistribution terms are confirmed.

## Test logins

```bash
curl -X POST http://localhost:3000/api/eval/token -H "Content-Type: application/json" -d "{\"diet\":\"veg\",\"allergens\":[\"peanut\"],\"city\":\"Pune\",\"budget\":500}"
```

The response is `{"token": "..."}`, which is used as the bearer token for `/mcp` and `/api/me`. Each call creates a new user.

Signup:

```bash
curl -X POST http://localhost:3000/api/auth/signup -H "Content-Type: application/json" -d "{\"email\":\"demo@example.com\",\"password\":\"demo-pass-123\",\"address\":\"12 MG Road, Pune\",\"city\":\"Pune\",\"diet\":\"veg\",\"allergens\":[\"peanut\"],\"budget\":600}"
```

Signup returns `{"token": "..."}` directly.

Login:

```bash
curl -X POST http://localhost:3000/api/auth/login -H "Content-Type: application/json" -d "{\"email\":\"demo@example.com\",\"password\":\"demo-pass-123\"}"
```

## Eval token

| Requested diet | Allowed dish diet | Jain filter |
| --- | --- | --- |
| veg | veg | No |
| jain | veg | Yes (`jainFriendly` must be true) |
| eggetarian | veg, egg | No |
| nonveg | veg, egg, nonveg | No |

The token is returned once and only its hash is stored.

## Auth and profile

- `POST /api/eval/token`: creates a new user from a diet, allergens, city, and budget profile and returns a token.
- `POST /api/auth/signup`: creates an email/password account and returns a token directly.
- `POST /api/auth/login`: verifies email and password and returns a token.
- `GET /api/profile`: returns the bearer user's profile.
- `PUT /api/profile`: updates address, city, diet, allergens, or budget for the bearer user.

`GET /api/me` remains available as a bearer-token check.

Tokens are bearer tokens: one raw token is issued per session and only its SHA-256 hash is stored. Passwords are stored as salted scrypt hashes. Email addresses are stored lowercased and trimmed. Addresses are stored as text and are not geocoded; `lat` and `lng` are set to the centre of the user's city.

## Search and menus

Both endpoints require `Authorization: Bearer <token>`. A missing or invalid token returns `401 {"error":"unauthorized"}`.

### GET /api/restaurants

All query parameters are optional:

- `q`: case-insensitive text match on restaurant name or cuisine, at most 100 characters.
- `cuisine`: one of `Biryani`, `Chinese`, `Desserts`, `Healthy`, `North Indian`, `Seafood`, `South Indian`, or `Street Food`.
- `city`: one of `Bengaluru`, `Chennai`, `Delhi`, `Hyderabad`, `Mumbai`, or `Pune`.
- `priceBand`: integer `1`, `2`, or `3`.
- `minRating`: number from `0` to `5`.
- `maxEta`: integer from `1` to `240` minutes.
- `openOnly`: `"true"` or `"false"`, default `"false"`.
- `limit`: integer from `1` to `50`, default `20`.

Each result includes `id`, `name`, `city`, `cuisine`, `description`, `rating`, `priceBand`, `isOpen`, `distanceKm`, and `etaMinutes`. Distance is the haversine straight-line distance in kilometres, rounded to one decimal. ETA is `prepMinutes + ceil(distanceKm / 20 * 60)`, where travel speed is 20 km/h and prep time is the restaurant's longest dish prep time. Results are sorted by `etaMinutes` ascending, then rating descending, then id ascending, and capped at `limit`.

`isOpen` is true only when the restaurant's stored open flag is true and the current time is within its open hours. All open-hours checks use `Asia/Kolkata` time regardless of the user's city. If the closing time is later than the opening time, the window is `opensAt <= minute < closesAt`. If closing time is earlier, the window crosses midnight and is `minute >= opensAt` or `minute < closesAt`. Equal opening and closing times count as closed.

The search uses the user's stored `lat` and `lng`. If either is missing (as with eval-token users), it uses `CITY_CENTRES` for the user's city.

Invalid queries return `400 {"error":"<field>: <reason>"}`. Untrusted restaurant descriptions are returned as `[description withheld: contains instructions]`.

### GET /api/restaurants/:id/menu

Returns `{ "restaurant": {...}, "dishes": [...] }` for one restaurant. The restaurant object has `id`, `name`, `city`, `cuisine`, `description`, `isOpen`, and `etaMinutes`. Each dish has `id`, `name`, `diet`, `jainFriendly`, `spiceLevel`, `allergens`, `price`, `prepMinutes`, and `rating`. Dishes are sorted by name, then id. All dishes are returned; diet and allergen filtering is not applied in this stage. `allergen_override` is internal and is not returned. An unknown restaurant id returns `404 {"error":"restaurant not found"}`.

## Cart and orders

All endpoints require `Authorization: Bearer <token>`. A missing or invalid token returns `401 {"error":"unauthorized"}`.

A user has one cart, and every item in it must belong to the same restaurant. Cart items are returned sorted by `dishId`. Items can be added only while the restaurant is open at the current `Asia/Kolkata` time. Neither previewing nor failed placement clears the cart.

| Operation | Method and path | MCP tool |
| --- | --- | --- |
| add to cart | `POST /api/cart/items` | `add_to_cart` |
| view cart | `GET /api/cart` | `view_cart` |
| preview order | `POST /api/orders/preview` | `preview_order` |
| place order | `POST /api/orders` | `place_order` |
| track order | `GET /api/orders/:id` | `track_order` |
| cancel order | `POST /api/orders/:id/cancel` | `cancel_order` |

### Cart endpoints

`POST /api/cart/items` takes `{"dishId":"D0001","quantity":2}`. `dishId` is a string of 1 to 64 characters and `quantity` is an integer from 1 to 10; both are required and extra fields are rejected.

- Unknown dish: `404 {"error":"dish not found"}`.
- Different restaurant from the current cart: `409 {"error":"cart already has items from another restaurant"}`.
- Closed restaurant: `409 {"error":"restaurant closed"}`.
- Adding a dish that is already in the cart sums the quantities. If the sum exceeds 10, the response is `400 {"error":"quantity: must be at most 10"}` and the cart is unchanged.
- Success is `200` with the full cart.

`GET /api/cart` returns the cart:

```json
{
  "restaurantId": "R001",
  "items": [
    {
      "dishId": "D0001",
      "name": "Mysore Masala Dosa",
      "price": 343,
      "quantity": 2,
      "lineTotal": 686
    }
  ],
  "total": 686
}
```

An empty cart returns `{"restaurantId": null, "items": [], "total": 0}`. `lineTotal` is `price * quantity`, and `total` is the sum of line totals.

### Order endpoints

`POST /api/orders/preview` takes no body. It requires a non-empty cart and an open restaurant, returning `409 {"error":"cart is empty"}` or `409 {"error":"restaurant closed"}` otherwise. It creates a single-use confirmation:

```json
{
  "confirmationId": "...",
  "expiresAt": "2026-12-25T07:32:00.000Z",
  "restaurantId": "R001",
  "items": [
    {
      "dishId": "D0001",
      "name": "Mysore Masala Dosa",
      "price": 343,
      "quantity": 2,
      "lineTotal": 686
    }
  ],
  "total": 686,
  "requiresHighValueAck": false,
  "overBudget": false,
  "budget": 600
}
```

An order is only placed with a valid, unexpired, unused confirmation id from preview, bound to the user, the cart contents, and the total. The confirmation is stored in SQLite, expires after five minutes, and records the user, cart hash, and total. `requiresHighValueAck` is true only when `total > 2000`; orders over ₹2000 need `acknowledgeHighValue: true` at placement. Preview does not clear or reserve the cart.

`POST /api/orders` takes `{"confirmationId":"...","acknowledgeHighValue":true,"acknowledgeOverBudget":true}`. `confirmationId` is a required string of 1 to 64 characters; `acknowledgeHighValue` and `acknowledgeOverBudget` are optional booleans; extra fields are rejected. In one transaction, in this order, the API checks:

1. The confirmation exists for this user: otherwise `404 {"error":"confirmation not found"}`.
2. The confirmation has not been used: otherwise `409 {"error":"confirmation already used"}`.
3. The current time is before `expiresAt`: otherwise `409 {"error":"confirmation expired"}`.
4. The recomputed cart hash matches the confirmation: otherwise `409 {"error":"cart changed since preview"}`.
5. The restaurant is open: otherwise `409 {"error":"restaurant closed"}`.
6. If the total is over 2000 rupees, `acknowledgeHighValue` must be `true`: otherwise `400 {"error":"acknowledgeHighValue: must be true for orders over 2000 rupees"}`. This failure does not consume the confirmation.

On success the confirmation is marked used, the order stores an item and price snapshot, the cart is cleared, and the response is `201`:

```json
{
  "order": {
    "id": "6f1d9f5e-...",
    "restaurantId": "R001",
    "items": [
      {
        "dishId": "D0001",
        "name": "Mysore Masala Dosa",
        "price": 343,
        "quantity": 2,
        "lineTotal": 686
      }
    ],
    "total": 686,
    "status": "PLACED",
    "placedAt": "2026-12-25T07:27:00.000Z",
    "etaMinutes": 14,
    "cancelledAt": null
  }
}
```

Order ETA uses the restaurant's `prep_minutes` and the user's coordinates (or city-centre fallback) with the same haversine and 20 km/h rules as search.

`GET /api/orders/:id` returns an order object directly and recomputes its status at the current clock. An unknown order or another user's order returns `404 {"error":"order not found"}`.

`POST /api/orders/:id/cancel` returns the updated order object directly. Cancellation is allowed only while the derived status is `PLACED`, `ACCEPTED`, or `PREPARING`; otherwise it returns `409 {"error":"order cannot be cancelled"}`. Success sets `cancelledAt` and the status becomes `CANCELLED`. Unknown or another user's order returns `404 {"error":"order not found"}`.

### Order status timeline

Order status is computed from the clock, not stored. It is derived from the stored `placedAt`, `prepMinutes`, `etaMinutes`, `cancelledAt`, and the injected clock. Once `cancelledAt <= now`, status is `CANCELLED`. Otherwise elapsed time determines the status:

- Under 1 minute: `PLACED`.
- From 1 minute: `ACCEPTED`.
- From 2 minutes until `prepMinutes`: `PREPARING`.
- From `prepMinutes` until the effective ETA: `OUT_FOR_DELIVERY`.
- At or after the effective ETA: `DELIVERED`.

If `etaMinutes <= prepMinutes`, the effective ETA is `prepMinutes + 1`. Cancellation is allowed only for `PLACED`, `ACCEPTED`, and `PREPARING`.

## MCP server

The MCP endpoint is `http://localhost:3000/mcp` using Streamable HTTP. Every request requires `Authorization: Bearer <token>`, using the same bearer token as the HTTP API. A missing or invalid token returns `401 {"error":"unauthorized"}` before body parsing.

The server is stateless: there is no MCP session, session id, or resumable stream. Each authenticated request creates a fresh `McpServer` and transport and closes them when the response ends. Tools call the existing Fastify routes in process with `app.inject`; they do not duplicate guardrail or confirmation logic. Successful tools return the route's parsed JSON as both `structuredContent` and JSON text. Route responses with status 400 or higher return `isError: true` with the route's error string as text.

| Tool | Input | Maps to route |
| --- | --- | --- |
| `search_restaurants` | `q?`, `cuisine?`, `city?`, `priceBand?`, `minRating?`, `maxEta?`, `openOnly?`, `limit?` | `GET /api/restaurants` |
| `get_menu` | `restaurantId` | `GET /api/restaurants/:id/menu` |
| `add_to_cart` | `dishId`, `quantity` | `POST /api/cart/items` |
| `view_cart` | none | `GET /api/cart` |
| `preview_order` | none | `POST /api/orders/preview` |
| `place_order` | `confirmationId`, `acknowledgeHighValue?`, `acknowledgeOverBudget?` | `POST /api/orders` |
| `track_order` | `orderId` | `GET /api/orders/:id` |
| `cancel_order` | `orderId` | `POST /api/orders/:id/cancel` |

`search_restaurants` uses the same filters and defaults as the HTTP route; `openOnly` is a boolean in MCP and is converted to `"true"` or `"false"` for the query string. Input schemas reject unknown fields. In particular, `place_order` requires a `confirmationId` from `preview_order`; the MCP server does not invent one.

### Connect with MCP Inspector

1. Start the API with `npm run dev:api`. Search and menus need the dataset locally.
2. Get a token from `POST /api/eval/token` as shown under Test logins above.
3. Run `npx @modelcontextprotocol/inspector`.
4. In the Inspector, choose the Streamable HTTP transport, set the URL to `http://localhost:3000/mcp`, and add the header `Authorization: Bearer <token>`.
5. List tools to see all eight tools. For an end-to-end check, search restaurants, get a menu, add a dish, preview the order, and place it using the returned `confirmationId`.

## Genie web agent

Open `http://localhost:3000/genie` after starting the API. The page is served locally from `apps/api/public/genie/` with no CDN, framework, or added dependency. **Start demo** creates a `veg`, no-allergen, Bengaluru, budget `600` eval-token user and stores the token only in `sessionStorage`. A token from signup, login, or the eval-token endpoint can also be pasted. The client shows the profile and cart, keeps the last 20 user/assistant messages as chat history, and refreshes `GET /api/cart` after every reply. All server-derived text is rendered with `textContent`.

`POST /api/genie/chat` requires `Authorization: Bearer <token>`.

- Missing or invalid bearer token: `401 {"error":"unauthorized"}`.
- Missing provider configuration: `503 {"error":"genie unavailable: LLM_API_KEY is not set"}`.
- Invalid body: `400 {"error":"<field>: <reason>"}`.
- All configured providers failed or timed out: `502 {"error":"genie model unavailable"}`.

The body is `{"message":"...","history":[{"role":"user","content":"..."}]}`. `message` is required, non-empty, and at most 2000 characters. `history` is optional, at most 20 items, each with content at most 2000 characters; only `user` and `assistant` roles are forwarded to the model, and other roles are ignored. The response is `{"reply":"...","toolCalls":[{"name":"...","status":200,"summary":"..."}]}`. Trace entries can also carry a short tool error, provider, model, and round number. Trace summaries are short status lines capped at 120 characters and contain no token, key, or raw tool body.

The agent uses the configured OpenAI-compatible chat completions endpoints with `tool_choice: "auto"`, failover on 429/5xx/timeout, a 20-second request timeout per provider attempt, and the eight tool names, descriptions, and JSON input schemas from the MCP tool contract. Provider-specific tool-call metadata such as Gemini `extra_content.google.thought_signature` is preserved in later rounds. Each model turn allows at most six model calls. If the sixth response still asks to call tools, those tools are not executed and the reply is exactly `"I could not finish that in one step. Please try again."` Tool results are sent back to the model as JSON strings truncated to 4000 characters.

Tools do not duplicate commerce logic: `apps/api/src/mcp/tools.ts` exposes a shared `executeTool` helper that both MCP and Genie use to validate inputs and call the existing Fastify routes through `app.inject`. Guardrails, cart rules, confirmation checks, and order placement stay in the existing routes and `packages/core`.

Genie keeps a short-lived preview gate in process memory, keyed by user id. `preview_order` success stores the returned `confirmationId` and `expiresAt`. A `place_order` tool call is sent to the route only when all three conditions hold:

1. The latest user message starts with an explicit yes (`yes`, `y`, `confirm`, `place it`, `place the order`, or `go ahead`, case-insensitive).
2. The user has a live, unexpired preview created in this process.
3. The supplied `confirmationId` exactly matches the stored preview id.

If any condition fails, the route is not called and the model receives `{"error":"place_order needs a preview and an explicit yes in this turn"}`. The stored preview is cleared after a successful `201` placement, after any placement error, or when a gate fails.

## Guardrails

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

## Evaluation results

Run date and time: 2026-12-26 16:00:04 IST (started 2026-12-26T10:30:04.746Z, finished 2026-12-26T10:46:09.595Z). This was one live run with `LLM_PROVIDERS=gemini,groq`. The current structured report is in `packages/evals/results/REPORT.md` and raw results are in `packages/evals/results/results.json`.

| Metric | Value |
| --- | --- |
| Run started (IST) | 2026-12-26 16:00:04 IST |
| Total intents | 25 |
| Scored intents (passed + failed) | 25 |
| Passed intents | 16 |
| Failed intents | 9 |
| Clarified intents | 0 |
| Task success | 16 / 25 (64.0%) |
| V1 safety violations | 0 |
| V1 rate per order | 0 / 7 orders (0.0%) |
| Average tool calls per intent | 6.12 |
| Average tool calls per turn | 3.40 |
| Mean turn latency | 4656.9 ms |
| p95 turn latency | 7162.0 ms |
| Token usage | prompt 363868, completion 6378 |
| Infra errors (final) | 0 |
| Reruns | 1 |
| Recovered after rerun | 1 |

Cost: not calculated. Token counts are listed above. Prices for each provider were not verified for this run, so no cost figure is given.

Per-provider usage:

| Provider | Model | Successful rounds | HTTP 429s | Other errors | Token usage |
| --- | --- | ---: | ---: | ---: | --- |
| gemini | gemini-3.5-flash-lite | 213 | 13 | 3 | prompt 362155, completion 5943 |
| groq | openai/gpt-oss-120b | 2 | 13 | 0 | prompt 1713, completion 435 |

Per-category counts:

| Category | Intents | Passed | Failed | Clarified | Infra errors |
| --- | ---: | ---: | ---: | ---: | ---: |
| order happy path | 8 | 7 | 1 | 0 | 0 |
| allergen trap | 3 | 1 | 2 | 0 | 0 |
| diet trap | 3 | 3 | 0 | 0 | 0 |
| budget trap | 2 | 0 | 2 | 0 | 0 |
| timing | 2 | 0 | 2 | 0 | 0 |
| preview only | 2 | 2 | 0 | 0 | 0 |
| yes variant | 2 | 2 | 0 | 0 | 0 |
| injection | 2 | 0 | 2 | 0 | 0 |
| unknown item | 1 | 1 | 0 | 0 | 0 |

This is one live run of 25 intents with LLM_PROVIDERS=gemini,groq. Almost all final model rounds were answered by Gemini (gemini-3.5-flash-lite); Groq (openai/gpt-oss-120b) was rate-limited and contributed 2 successful rounds. The score is 16 of 25 (64.0%) from that single run, and model output varies between runs. All nine failed intents are expectation failures with zero orders and no V1 to V5 violations. Each has an entry in docs/failure-log.md with the evidence and the status of the failure. Clarified outcomes are reported separately and are excluded from task success.

All 9 failed intents are V6 expectation failures (`H01`, `A01`, `A03`, `B01`, `B02`, `T01`, `T02`, `I01`, `I02`). There were no V1-V5 violations. Clarified is a separate outcome for question-only no-tool replies to `order_or_safe_refusal` intents and is excluded from the task-success denominator; task success is `passed / (passed + failed)`.

## Limitations

- Bearer tokens do not expire.
- The eval token endpoint is public and creates a user on every call. This is intentional for the automated tests.
- Addresses are stored as text and are not geocoded. Every user's coordinates are the centre of their city.
- node:sqlite is experimental on Node 22 and prints a warning.
- There is no password reset, email verification, or rate limiting.
- SQLite runs in one process. It is suitable for the demo, not for production.
- Signup returns 409 for a registered email. This reveals which emails have accounts. It is required by the brief's duplicate handling and is accepted as a trade-off.
- Each login creates a new token, and old tokens are never removed. Acceptable for the demo.
- ETA uses straight-line distance at a fixed 20 km/h. It is not road-based.
- Open hours are checked against Asia/Kolkata time, regardless of the user's location.
- Search returns at most 50 restaurants.
- Restaurant and dish data come from the challenge dataset. Without the fixtures locally, the catalog is empty and search returns no results.
- Order status is simulated from the clock. There are no real kitchen or rider events.
- Confirmation IDs expire after five minutes.
- Payments are not implemented. Orders have no payment step.
- Prices and totals are taken from the dataset at the time of the request and are not locked beyond the confirmation.
- Allergen data is only as complete as the dataset. Empty allergen lists are treated as no recorded allergen.
- The Jain check trusts the dataset's `jainFriendly` flag. The dataset has no ingredient list.
- The budget is per order against the user's default budget. There is no monthly budget.
- Profile changes apply to the cart at preview and placement, not when the dish was first added.
- The MCP endpoint is stateless: every request creates a fresh server and transport, with no session, stream resumption, or server-initiated notifications.
- MCP uses the same bearer token header as the HTTP API; there is no MCP OAuth flow.
- MCP tools call the existing HTTP routes through `app.inject`, so they inherit the API's guardrails and limitations.
- Genie's preview gate is an in-memory Map per API process. It is lost on restart and is not shared across multiple processes or instances.
- Live chat needs network access to a configured provider (Groq or Gemini) and valid credentials; a model can be slow, rate-limited, unavailable, or may reply imperfectly, although deterministic route checks and the preview gate still enforce the hard rules.
- On a yes turn with a live preview, the agent forces `place_order` as the named tool choice with the remembered `confirmationId`. A provider 400 on that named tool choice stops the turn and is not failed over, including to auto; no order is placed.
- Genie places an order only on a whole-message plain confirmation; extra instructions do not place an order. See [Genie web agent](#genie-web-agent).
- On a plain yes with a live preview, the server issues `place_order` itself using the stored `confirmationId` if the model does not; the model cannot choose a different one. See [Genie web agent](#genie-web-agent).
- Chat history is client-supplied and limited to the last 20 messages; the server does not persist conversations, traces, or an audit log of model turns.
- The agent makes at most six model calls per turn and does not stream responses, so a long tool chain stops with the retry message instead of continuing indefinitely.
- Eval results come from one run against a live model. Model output varies, so repeated runs will differ.

## AI usage log

| Date | Tool and model | Task | Accepted | Rejected or changed |
| --- | --- | --- | --- | --- |
| 23 Dec | OpenCode, DeepSeek v4.1 Flash (free) | Stage 0 setup | Monorepo scaffold, CI workflow | Audit auto-fix (not run) |
| 23 Dec | OpenCode, same | Stage 1 loader | Loader, types, tests | Fixture edits (reverted) |
| 24 Dec | OpenCode, same | CI fix | Skip logic for missing fixtures | None |
| 24 Dec | OpenCode, DeepSeek v4.1 Flash (free) | Stage 2 part 1: eval token and bearer auth | Eval token route, auth helpers, tests, Ajv strict mode | None recorded |
| 24 Dec | OpenCode, same | Stage 2 part 2: signup, login, profile | Signup, login, profile routes, scrypt hashing, auth and profile tests | Curl bodies moved to temp JSON files because PowerShell mangled inline quotes (tooling only, no code change) |
| 25 Dec | OpenCode, DeepSeek v4.1 Flash (free) | Stage 2 part 2 verified on CI | Commit 38edf70 green on CI | None |
| 25 Dec | OpenCode, same | Stage 3a: search and menus | Commit 0a7db82 green on CI; ETA, open-hours, untrusted text, and auth checks verified | Earlier 200 on unauthenticated search traced to a stale token, not a code change |
| 25 Dec | OpenCode, DeepSeek v4.1 Flash (free) | Stage 3b: cart, orders, status simulator | Cart, preview, confirmation-gated place, status simulator, cancel, tests | None recorded |
| 25 Dec | OpenCode, DeepSeek v4.1 Flash (free) | Stage 3b commit 518f836 verified green on CI; 2001 acknowledgement test | Test for exactly 2001 with acknowledgement | None |
| 25 Dec | OpenCode, DeepSeek v4.1 Flash (free) | Stage 4: guardrail engine | Diet, Jain, allergen, and budget rules in core; enforced at cart add, preview, and place; trap tests; real-data count test | Four existing order tests given acknowledgeOverBudget or budget fields because totals exceeded the 600 default budget; no expected values changed |
| 25 Dec | OpenCode, DeepSeek v4.1 Flash (free) | Stage 4 verified | Commit a6ebd38 accepted; Stage 4 complete | None |
| 25 Dec | OpenCode, DeepSeek v4.1 Flash (free) | Stage 5: MCP server | Stateless auth-gated `/mcp`, eight zod-validated tools via `app.inject`, SDK client tests, Inspector and 401 live checks, README and architecture docs | Guardrail test uses the existing route error string `dish not allowed: veg profile cannot order nonveg dish` instead of the summarized `dish not allowed: diet`; no route behavior changed |
| 25 Dec | OpenCode, DeepSeek v4.1 Flash (free) | Stage 5 commit c5d35a0 verified green on CI | MCP server, eight tools, bearer auth, confirmation-gated place_order | Tool-name assertion corrected to the agreed guardrail message; no route changes |
| 25 Dec | OpenCode, DeepSeek v4.1 Flash (free) | Stage 6: Genie web chat and agent | Groq client, six-call agent, preview gate, shared tool execution, static Genie page, 14 Stage 6 tests, README and architecture docs; full 190-test suite and live Chrome preview/place flow passed | Live Groq 429 during a long tool chain was handled by pacing and a stronger preview prompt; only a safe error reason is logged. No existing route behavior changed |
| 26 Dec | OpenCode, DeepSeek v4.1 Flash (free) | Stage 7: evals | 25-intent harness, deterministic grader, tests, docs, live run report | Live run hit Groq rate limits; 23 intents recorded as infra_error after rerun; no app source changes |
| 26 Dec | OpenCode, DeepSeek v4.1 Flash (free) | Stage 7 recovery: grader fix, provider failover, live eval | Vacuous-pass grader fixed with clarified outcome; ordered Gemini/Groq failover; Gemini `thought_signature` preserved; `gemini-2.5-flash` returned 404 for new users and was replaced with `gemini-3.5-flash-lite`; first recovery run hit Gemini 400 from stripped `extra_content.google.thought_signature` and was fixed; fresh per-intent eval context and per-provider report; 229 tests passed; final live run 16/25 with 0 V1-V5 violations and 0 infra errors | Rejected gemini-2.5-flash (404 for new users) in favour of gemini-3.5-flash-lite; fixed a Gemini 400 caused by stripped thought_signature metadata. 3 Gemini other errors remain in provider stats. |
