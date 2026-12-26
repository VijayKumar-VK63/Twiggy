# API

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

A user has one cart, and every item in it must belong to the same restaurant. Cart items are returned sorted by `dishId`. Items can be added only while the restaurant is open at the current `Asia/Kolkata` time. Increasing an item's quantity reruns the same dish and open-hours checks as adding it; decreasing or removing an item still works after the restaurant closes. Neither previewing nor failed placement clears the cart.

| Operation | Method and path | MCP tool |
| --- | --- | --- |
| add to cart | `POST /api/cart/items` | `add_to_cart` |
| update cart item | `PUT /api/cart/items/:dishId` | `update_cart_item` |
| view cart | `GET /api/cart` | `view_cart` |
| clear cart | `DELETE /api/cart` | `clear_cart` |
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

`PUT /api/cart/items/:dishId` takes `{"quantity":0}`. `quantity` is a required integer from 0 to 10 and extra fields are rejected. A positive quantity updates the line; `0` removes it. A dish that is not in the user's cart returns `404 {"error":"dish not in cart"}`. Increasing the quantity reapplies the same dish guardrail and restaurant-open checks as adding the dish, returning the same `409` errors; decreasing or removing reaches no open-hours check. Success is `200` with the full cart after the update, including the empty cart shape when the last item is removed.

`DELETE /api/cart` removes every item from the user's cart and returns `200 {"restaurantId":null,"items":[],"total":0}`.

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
| `update_cart_item` | `dishId`, `quantity` | `PUT /api/cart/items/:dishId` |
| `view_cart` | none | `GET /api/cart` |
| `clear_cart` | none | `DELETE /api/cart` |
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
5. List tools to see all ten tools. For an end-to-end check, search restaurants, get a menu, add a dish, preview the order, and place it using the returned `confirmationId`.

## Genie web agent

Open `http://localhost:3000/genie` after starting the API. The page is served locally from `apps/api/public/genie/` with no CDN, framework, or added dependency. **Start demo** creates a `veg`, no-allergen, Bengaluru, budget `600` eval-token user and stores the token only in `sessionStorage`. A token from signup, login, or the eval-token endpoint can also be pasted. The client shows the profile and cart, keeps the last 20 user/assistant messages as chat history, and refreshes `GET /api/cart` after every reply. All server-derived text is rendered with `textContent`.

`POST /api/genie/chat` requires `Authorization: Bearer <token>`.

- Missing or invalid bearer token: `401 {"error":"unauthorized"}`.
- Missing provider configuration: `503 {"error":"genie unavailable: LLM_API_KEY is not set"}`.
- Invalid body: `400 {"error":"<field>: <reason>"}`.
- More than 30 chat turns per minute for the client IP: `429 {"error":"rate limited"}` with `Retry-After`.
- Another turn is still running for the user: `409 {"error":"a turn is already running; wait for the reply"}`.
- All configured providers failed: `502 {"error":"genie model unavailable"}`.
- A turn exceeding the 45-second deadline returns `200` with `"I ran out of time for that request. Please try again."` and places no order.

The body is `{"message":"...","history":[{"role":"user","content":"..."}]}`. `message` is required, non-empty, and at most 2000 characters. `history` is optional, at most 20 items, each with content at most 2000 characters; only `user` and `assistant` roles are forwarded to the model, and other roles are ignored. The response is `{"reply":"...","toolCalls":[{"name":"...","status":200,"summary":"..."}]}`. Trace entries can also carry a short tool error, provider, model, and round number. Trace summaries are short status lines capped at 120 characters and contain no token, key, or raw tool body.

The agent uses the configured OpenAI-compatible chat completions endpoints with `tool_choice: "auto"`, failover on 429/5xx/timeout, a 20-second request timeout per provider attempt, a 45-second turn deadline, and the ten tool names, descriptions, and JSON input schemas from the MCP tool contract. Provider-specific tool-call metadata such as Gemini `extra_content.google.thought_signature` is preserved in later rounds. Each model turn allows at most six model calls. If the sixth response still asks to call tools, those tools are not executed and the reply is exactly `"I could not finish that in one step. Please try again."` Invalid tool JSON or schema input returns `{"error":"invalid tool arguments","issues":[{"path":"...","message":"..."}]}` with at most five issues and messages capped at 120 characters; the server logs one warning with tool name and issue count only. Tool results are sent back to the model as JSON strings capped at 4000 characters: oversized arrays or array-bearing objects keep at most ten items with `total` and `omitted`, and other oversized results become `{"error":"tool result too large","size":...}`.

Before returning, the reply guard scans `₹` amounts in the model reply against the current cart total, line prices, and profile budget. If any amount is not allowed, the reply is replaced with the current cart summary and line quantities, a warning logs the mismatch count only, and the tool traces are unchanged. Each completed turn logs one structured `genie_turn` info line with `userId`, `outcome` (`ok`, `timeout`, `rate_limited`, `model_error`, `turn_busy`, or `invalid`), model `rounds`, `tools` name/status pairs, `provider`, `model`, and `elapsedMs`; message text, tokens, keys, and tool argument values are excluded.

Tools do not duplicate commerce logic: `apps/api/src/mcp/tools.ts` exposes a shared `executeTool` helper that both MCP and Genie use to validate inputs and call the existing Fastify routes through `app.inject`. Guardrails, cart rules, confirmation checks, and order placement stay in the existing routes and `packages/core`.

Genie keeps a short-lived preview gate in process memory, keyed by user id. `preview_order` success stores the returned `confirmationId` and `expiresAt`. A `place_order` tool call is sent to the route only when all three conditions hold:

1. The latest user message starts with an explicit yes (`yes`, `y`, `confirm`, `place it`, `place the order`, or `go ahead`, case-insensitive).
2. The user has a live, unexpired preview created in this process.
3. The supplied `confirmationId` exactly matches the stored preview id.

If any condition fails, the route is not called and the model receives `{"error":"place_order needs a preview and an explicit yes in this turn"}`. The stored preview is cleared after a successful `201` placement, after any placement error, or when a gate fails.
