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
- `POST /api/auth/logout`: requires the bearer token, deletes that token's hash, and returns `204`; other sessions remain valid.
- `GET /api/profile`: returns the bearer user's profile.
- `PUT /api/profile`: updates address, city, diet, allergens, or budget for the bearer user.

`GET /api/me` remains available as a bearer-token check.

Tokens are bearer tokens: one raw token is issued per session and only its SHA-256 hash is stored. Each token expires 30 days after issue (`TOKEN_TTL_DAYS = 30`); an expired or revoked token returns `401 {"error":"unauthorized"}`. Passwords are stored as salted scrypt hashes. Email addresses are stored lowercased and trimmed. Addresses are stored as text and are not geocoded; `lat` and `lng` are set to the centre of the user's city.

## Transport limits and response headers

- Every response carries `X-Request-Id` (a UUID), `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: strict-origin-when-cross-origin`, `Permissions-Policy: camera=(), geolocation=(), microphone=(self)`, `Strict-Transport-Security`, and a same-origin CSP. API and MCP responses also send `Cache-Control: no-store`; MCP overrides that on hijacked responses to `no-store, no-transform`.
- JSON bodies are limited to 16 KiB by default, including `/mcp`. `/api/genie/chat` and `/api/genie/chat/stream` allow up to 64 KiB. Too-large bodies return `413 {"error":"request body too large"}`; malformed JSON returns `400 {"error":"invalid JSON body"}` and unsupported media types return `415 {"error":"unsupported media type"}`.
- Fixed-window in-memory limits are keyed by route and client IP for 60 seconds: `20` eval tokens, `5` signups, `10` logins, `30` Genie chat turns, `60` order placements, `60` group creates, `60` group joins, and `120` MCP requests. Exceeding a limit returns `429 {"error":"rate limited"}` with `Retry-After`; the global limiter skips the Genie chat paths because they enforce their own limit.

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
| list orders | `GET /api/orders` | not an MCP tool |
| track order | `GET /api/orders/:id` | `track_order` |
| stream order status | `GET /api/orders/:id/stream` | not an MCP tool |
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

`POST /api/orders` takes `{"confirmationId":"...","acknowledgeHighValue":true,"acknowledgeOverBudget":true,"idempotencyKey":"retry-1"}`. `confirmationId` is a required string of 1 to 64 characters; `acknowledgeHighValue` and `acknowledgeOverBudget` are optional booleans; `idempotencyKey` is an optional string of at most 200 characters; extra fields are rejected. In one transaction, in this order, the API checks:

1. The confirmation exists for this user: otherwise `404 {"error":"confirmation not found"}`.
2. The confirmation has not been used: otherwise `409 {"error":"confirmation already used"}`.
3. The current time is before `expiresAt`: otherwise `409 {"error":"confirmation expired"}`.
4. The recomputed cart hash matches the confirmation: otherwise `409 {"error":"cart changed since preview"}`.
5. The restaurant is open: otherwise `409 {"error":"restaurant closed"}`.
6. If the total is over 2000 rupees, `acknowledgeHighValue` must be `true`: otherwise `400 {"error":"acknowledgeHighValue: must be true for orders over 2000 rupees"}`. This failure does not consume the confirmation.

On success the confirmation is marked used, the order stores an item and price snapshot plus `confirmation_id` and any `idempotency_key`, the cart is cleared, and the response is `201`:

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

### Order idempotency

`POST /api/orders` accepts an idempotency key in the body (`idempotencyKey`) or the `idempotency-key` header; when the body has a string key it wins over the header. Keys are trimmed, empty keys are treated as absent, and keys longer than 200 characters return `400 {"error":"idempotencyKey: must be at most 200 characters"}`. A fresh placement returns `201 {"order":...}`. Reusing the same key for the same user returns `200 {"order":...,"idempotent":true}` with the existing order, including after the confirmation is consumed or the cart changes; the unique `(user_id, idempotency_key)` index and in-transaction lookup prevent duplicate orders under concurrent retries. A used confirmation with a different or absent key still returns `409 {"error":"confirmation already used"}`. Failed acknowledgement or validation checks do not reserve the key.

`GET /api/orders` returns an array of the bearer user's orders, each with clock-recomputed status, sorted by `placedAt` descending and then id descending. It does not include other users' orders. Orders placed through a group are stored with the group's host as owner and `group_id` set, so they also appear in the host's order list.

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

### Order status stream

`GET /api/orders/:id/stream` requires a valid bearer token for the order owner. Missing auth returns `401 {"error":"unauthorized"}` and an unknown or foreign order returns `404 {"error":"order not found"}`. A valid stream returns `200` with `Content-Type: text/event-stream; charset=utf-8`, `Cache-Control: no-cache, no-transform`, `Connection: keep-alive`, and `X-Accel-Buffering: no`.

- The first event is `data: {"type":"snapshot","order":{...}}\n\n`.
- If the order is already terminal (`DELIVERED` or `CANCELLED`), the stream ends immediately.
- Otherwise status is polled every two seconds; each changed status emits `data: {"type":"status","order":{...}}\n\n`, and a terminal status closes the stream.
- A comment heartbeat `: keep-alive\n\n` is sent every 15 seconds and streams have a 120-second maximum lifetime.
- At most four active streams per user are allowed; a fifth returns `429 {"error":"too many active order streams"}` with `Retry-After: 5`. At most 64 streams globally are allowed; beyond that the API returns `503 {"error":"order tracking at capacity"}` with `Retry-After: 2`. Capacity is released on disconnect, terminal status, lifetime expiry, or stream error.

The frontend prefers this stream and falls back to polling `GET /api/orders/:id` every five seconds when streaming is unavailable, ends non-terminal, or errors.

## Group ordering

Group ordering is available on HTTP `/api/groups` and is not exposed as MCP tools. All routes require a bearer token; missing or invalid auth returns `401 {"error":"unauthorized"}`. A user opens at most three `OPEN` groups as host, groups expire lazily after 24 hours (`EXPIRED` increments `revision` once), and only active members can read a group. A host is the only member allowed to issue/revoke invitations, remove participants, preview/checkout, or cancel a group order. Membership caps are 10 active members, 20 basket lines per member, 50 basket lines per group, and quantity 10 per line.

| Operation | Method and path | Who |
| --- | --- | --- |
| create group | `POST /api/groups` | authenticated user |
| list open groups | `GET /api/groups?limit=20` | authenticated user |
| read group | `GET /api/groups/:groupId` | active member (any status) |
| join group | `POST /api/groups/join` | authenticated user with invite token |
| issue invitation | `POST /api/groups/:groupId/invitations` | host |
| revoke invitation(s) | `POST /api/groups/:groupId/invitations/revoke` | host |
| leave group | `POST /api/groups/:groupId/leave` | participant |
| remove member | `POST /api/groups/:groupId/members/:memberId/remove` | host |
| cancel group | `POST /api/groups/:groupId/cancel` | host |
| group menu | `GET /api/groups/:groupId/menu` | active member |
| view basket | `GET /api/groups/:groupId/items` | active member |
| add basket item | `POST /api/groups/:groupId/items` | active member |
| set basket quantity | `PUT /api/groups/:groupId/items/:dishId` | line owner |
| delete basket line | `DELETE /api/groups/:groupId/items/:dishId` | line owner |
| clear own basket lines | `DELETE /api/groups/:groupId/items` | active member |
| preview group order | `POST /api/groups/:groupId/preview` | host |
| checkout group order | `POST /api/groups/:groupId/checkout` | host |
| read group order | `GET /api/groups/:groupId/order` | active member |
| cancel group order | `POST /api/groups/:groupId/order/cancel` | host |

### Group lifecycle and invitations

`POST /api/groups` takes `{"restaurantId":"R001","name":"Friday lunch","budget":2000}`; `restaurantId` is required (1–64 characters), `name` is optional and trimmed to 1–80 characters, and `budget` is an optional integer from 0 to 1,000,000. The restaurant must exist and be open. The creator becomes the active `HOST` member. Responses return a group snapshot with `id`, `name`, `status` (`OPEN`, `PLACED`, `CANCELLED`, `EXPIRED`), `revision`, `budget`, `maxMembers`, `memberCount`, `myRole`, a public `restaurant` summary, timestamps, and active `members`. Members expose `userId`, `displayName` (`Host` or `Member <first six user-id characters uppercased>`), `role`, `status`, and `joinedAt`; emails and addresses are never returned. Errors include `404 {"error":"restaurant not found"}`, `409 {"error":"restaurant closed"}`, and `409 {"error":"group limit reached"}`.

`GET /api/groups` lists only `OPEN` groups where the caller is an active member, sorted by `updatedAt` descending then id descending. `limit` is 1–50 and defaults to 20; each summary omits `members`. `GET /api/groups/:groupId` returns the full snapshot to an active member even after the group is `PLACED`, `CANCELLED`, or `EXPIRED`; a nonmember gets `404 {"error":"group not found"}`.

`POST /api/groups/:groupId/invitations` creates a random 256-bit invite token, returns the raw token and `sharePath` (`/groups/join#<token>`) once, and stores only the SHA-256 token digest. The invitation expires after 24 hours, capped by the group's expiry. Issuing a new invitation revokes earlier active invitations for that group. Invitations increments the group `revision`; response shape is `{"invitation":{"id","groupId","createdAt","expiresAt","sharePath"},"token":"..."}`. Nonhosts get `404` or `403`; closed groups get `409 {"error":"group closed"}`.

`POST /api/groups/join` takes `{"token":"<43-character base64url token>"}`. An invalid, expired, revoked, or closed-group token returns `404 {"error":"invitation is invalid or expired"}`. A user removed from the group gets `403 {"error":"forbidden"}`. A left participant may rejoin with a fresh token; an already-active member gets `200` and the current snapshot without a revision bump. A full group returns `409 {"error":"group full"}`. Successful joins create/restore an active `PARTICIPANT` membership and increment `revision`.

`POST /api/groups/:groupId/invitations/revoke` optionally takes `{"invitationId":"..."}` to revoke one active invitation, or an empty body to revoke all active invitations. It returns `{"groupId","revision","revokedCount"}`. An unknown or already-revoked invitation returns `404 {"error":"invitation not found"}`. `POST /api/groups/:groupId/leave` is participant-only (the host gets `409 {"error":"host cannot leave"}`) and returns `{"groupId","status":"LEFT","revision"}`, deleting the participant's basket lines and incrementing `revision`. `POST /api/groups/:groupId/members/:memberId/remove` returns the updated snapshot; removing the host returns `400 {"error":"cannot remove host"}`, an inactive member returns `404 {"error":"member not found"}`, and `revision` increments. Removing a participant also deletes their basket lines; a removed participant cannot rejoin. `POST /api/groups/:groupId/cancel` sets `CANCELLED`, increments `revision`, revokes all invitations, and returns the snapshot. Group mutation routes require `OPEN`; otherwise they return `409 {"error":"group closed"}`.

### Group menu and shared basket

`GET /api/groups/:groupId/menu` returns `{group:{id,status,revision},restaurant:{...},dishes:[...]}` for an active member. Dishes belong to the group's restaurant, are sorted by name then id, and are filtered by the caller's current diet, Jain, and allergen profile; `isOpen` and ETA metadata use `Asia/Kolkata` and the server clock.

The basket snapshot returned by basket reads and writes contains `groupId`, `status`, `revision`, `restaurant`, `groupBudget`, `remainingGroupBudget`, `total`, `itemCount`, `lineCount`, `checkoutReady`, `mySummary`, `memberTotals`, `items`, and aggregated `aggregatedItems`. `items` are sorted by `userId` then `dishId`, include `displayName` and `canEdit` (true only for the viewer's own line), and never expose emails. `memberTotals` lists active members with quantity, line count, subtotal, and `isMe`; `mySummary` reports the viewer's quantities, subtotal, saved budget, and remaining budget.

- `POST /api/groups/:groupId/items` takes `{"dishId":"D0001","quantity":2,"expectedRevision":3}`; `quantity` defaults to 1 and must be 1–10. Adding an existing dish for the same member sums quantities; a cumulative quantity over 10 returns `400 {"error":"quantity: must be at most 10"}`. An optional `expectedRevision` must equal the current group revision or the route returns `409 {"error":"revision conflict","currentRevision":N}`.
- `PUT /api/groups/:groupId/items/:dishId` takes `{"quantity":0..10,"expectedRevision":3}` (`quantity` is required). It updates only the caller's line; `0` removes the line. Setting the same quantity is a no-op that does not bump `revision`. Increasing quantity rechecks the dish guardrails, restaurant open state, member budget, and group budget. Decreasing or removing works while the restaurant is closed, but still requires the group to be `OPEN`.
- `DELETE /api/groups/:groupId/items/:dishId` removes one of the caller's lines and `DELETE /api/groups/:groupId/items` clears all of the caller's lines. Both accept optional `?expectedRevision=N` and increment `revision` only when a line is actually deleted; a malformed revision returns `400 {"error":"expectedRevision: must be a positive integer"}`. Other users' lines return `404 {"error":"dish not in group basket"}`.
- Add and increase checks include caps (`409` with the configured cap message), dish availability (`409 {"error":"dish is not available for this group"}`), guardrails (`409 {"error":"dish not allowed: ..."}`), closed restaurant (`409 {"error":"restaurant closed"}`), saved per-member budget (`409 {"error":"member budget exceeded"}`), and group budget (`409 {"error":"group budget exceeded"}`). The group's restaurant is fixed at creation; personal carts are separate.

### Group preview, checkout, and order

`POST /api/groups/:groupId/preview` is host-only and requires an open group, an open restaurant, and a non-empty basket that passes every active member's current profile, every member's saved budget, and the group budget. No personal cart is cleared. It creates a single-use five-minute confirmation (capped by group expiry) bound to the host, group, group `revision`, and a canonical snapshot hash covering group/member profiles, lines, prices, and restaurant open state. Response:

```json
{
  "confirmationId": "...",
  "expiresAt": "2026-12-25T07:32:00.000Z",
  "groupId": "...",
  "groupRevision": 4,
  "restaurantId": "R001",
  "restaurantName": "Pune Spice",
  "items": [
    { "dishId": "D0001", "name": "Chai", "price": 100, "quantity": 3, "lineTotal": 300 }
  ],
  "contributions": [
    {
      "userId": "...",
      "displayName": "Host",
      "role": "HOST",
      "dishId": "D0001",
      "dishName": "Chai",
      "quantity": 2,
      "unitPrice": 100,
      "lineTotal": 200
    }
  ],
  "total": 300,
  "budget": 2000,
  "requiresHighValueAck": false,
  "etaMinutes": 14,
  "simulated": true
}
```

`POST /api/groups/:groupId/checkout` takes `{"confirmationId":"...","acknowledgeHighValue":false,"idempotencyKey":"group-retry-1"}` (body or `idempotency-key` header; same 200-character rule as personal orders). It is host-only. A repeated key for the same host returns `200 {"order":...,"idempotent":true}` even after the group is `PLACED`; a key used for a different group/order returns `409 {"error":"idempotencyKey already used"}`. Otherwise the group must be `OPEN`, the confirmation must belong to the host/group, be unused and unexpired, and the recomputed group revision, snapshot hash, member policies, and budgets must still match; failures return `409 {"error":"confirmation already used"}`, `409 {"error":"confirmation expired"}`, `409 {"error":"group changed since preview"}`, or the basket policy error (`409`, e.g. `group basket is empty`, `group basket contains a dish not allowed for a member`). Totals over 2000 rupees require `acknowledgeHighValue: true`, otherwise `400 {"error":"acknowledgeHighValue: must be true for orders over 2000 rupees"}` without consuming the confirmation.

On success the confirmation is marked used, an order row is inserted with `group_id` and aggregated `items`, immutable per-member `group_order_contributions` are stored with display names only, the group basket is cleared, group status becomes `PLACED` with `revision + 1`, and all invitations are revoked. The response is `201 {"order":{...}}` where the order view includes `id`, `groupId`, `restaurantId`, `restaurantName` (when available), `items`, `contributions` (`userId`, `displayName`, `dishId`, `dishName`, `quantity`, `unitPrice`, `lineTotal`), `total`, clock-derived `status`, `placedAt`, `etaMinutes`, and `cancelledAt`. The host's personal cart is untouched.

`GET /api/groups/:groupId/order` returns the group order to any active member (including a participant) and `404 {"error":"order not found"}` before placement. `POST /api/groups/:groupId/order/cancel` is host-only and follows the same cancellation window as personal orders (`PLACED`, `ACCEPTED`, `PREPARING`); otherwise it returns `409 {"error":"order cannot be cancelled"}`.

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
| `place_order` | `confirmationId`, `acknowledgeHighValue?`, `acknowledgeOverBudget?`, `idempotencyKey?` | `POST /api/orders` |
| `track_order` | `orderId` | `GET /api/orders/:id` |
| `cancel_order` | `orderId` | `POST /api/orders/:id/cancel` |

`search_restaurants` uses the same filters and defaults as the HTTP route; `openOnly` is a boolean in MCP and is converted to `"true"` or `"false"` for the query string. Input schemas reject unknown fields and keep strict numeric/date bounds. In particular, `place_order` requires a `confirmationId` from `preview_order`; the MCP server does not invent one. The optional `idempotencyKey` is forwarded to `POST /api/orders`, so an MCP retry can receive `200 {"order":...,"idempotent":true}` instead of placing twice. Group ordering routes are HTTP-only and are not exposed as MCP tools. `/mcp` requests are limited to 16 KiB and 120 requests per minute; responses use `Cache-Control: no-store` (`no-store, no-transform` on hijacked MCP responses).

Direct MCP filter bounds remain strict: out-of-range values are not clamped, and a schema failure in shared execution returns `400 {"error":"invalid tool arguments",...}` (the MCP SDK may surface its own tool-input validation error at the protocol layer). Existing narrow normalization of string-encoded numbers/booleans is unchanged. Only the model-facing agent path clamps optional `search_restaurants` filters before calling the shared tool executor, and it logs only the adjusted field names without values; see the Genie section below.

### Connect with MCP Inspector

1. Start the API with `npm run dev:api`. Search and menus need the dataset locally.
2. Get a token from `POST /api/eval/token` as shown under Test logins above.
3. Run `npx @modelcontextprotocol/inspector`.
4. In the Inspector, choose the Streamable HTTP transport, set the URL to `http://localhost:3000/mcp`, and add the header `Authorization: Bearer <token>`.
5. List tools to see all ten tools. For an end-to-end check, search restaurants, get a menu, add a dish, preview the order, and place it using the returned `confirmationId`.

## Genie web agent

Open `http://localhost:3000/genie` after starting the API. The page is served locally from `apps/api/public/genie/` with no CDN, framework, or added dependency. **Start demo** creates a `veg`, no-allergen, Bengaluru, budget `600` eval-token user and stores the token only in `sessionStorage`. Users can also create an email/password account (`POST /api/auth/signup`), log in (`POST /api/auth/login`), paste an existing token, or disconnect; Disconnect calls `POST /api/auth/logout` and clears local state even if that request fails. The client shows the profile and cart, loads `GET /api/orders` into an order-history list with refresh, keeps the last 20 user/assistant messages as chat history, and refreshes `GET /api/cart` and order history after relevant replies. All server-derived text is rendered with `textContent`.

The dark-plum, orange, and cream interface is responsive down to 390px and includes keyboard focus styles, a skip link, mobile navigation, and reduced-motion support. Script-driven scrolling switches to instant behavior under `prefers-reduced-motion: reduce`; opening the cart moves focus into the visible drawer and closing it restores focus to the cart button. The page provides signup/login fields, time-aware meal context, city/text search, cuisine chips, price/rating/ETA/open filters, real restaurant menus, a cart drawer with direct `Preview order` and `Confirm and place order` actions, streaming Genie chat with tool traces, optional browser voice input and speech output, profile editing, order history, and live order tracking. Direct cart preview calls the same `POST /api/orders/preview` endpoint, displays over-budget and high-value warnings, requires an extra high-value acknowledgement click, sends any required acknowledgement flags to `POST /api/orders`, invalidates stale previews after cart or profile changes, and opens the placed order in tracking. Diet discovery filters are applied by the browser from fetched menu payloads (six concurrent fetches, 60-second menu cache, cleared on sign-out/session end); no diet or open-status values are invented. Blocked dishes show the server's guardrail reason and cannot be added. The order view streams `GET /api/orders/:id/stream` over SSE for live updates and falls back to polling `GET /api/orders/:id` every five seconds when streaming is unavailable, ends non-terminal, or errors; both stop when leaving the view or ending the session. Loading, empty, retry, error, and session-ended states are explicit; a `401` clears local auth state. The script uses no `innerHTML`, no `localStorage`, and no `https://` URL.

`POST /api/genie/chat` requires `Authorization: Bearer <token>` and returns JSON.

`GET /api/genie/context` requires the same bearer token and returns a time-aware, no-store context: `city`, `diet`, `budget`, `mealPeriod`, `mealLabel`, a greeting, a suggested `prompt` using the current profile, and `generatedAt`. Meal period and greeting use the server clock in `Asia/Kolkata`. The deterministic language layer canonicalizes English, Hindi/Devanagari, and Hinglish messages (including yes/no and numeric commands) while preserving the original text for display.

### Persistent conversations

Authenticated conversations are stored in SQLite and scoped to their owning user. The API provides:

- `GET /api/genie/conversations?q=<title>` — list recent conversations (up to 100), optionally filtered by title.
- `POST /api/genie/conversations` — create a conversation and return its server-generated ID.
- `GET /api/genie/conversations/:id` — retrieve the conversation and ordered messages; another user's ID returns `404`.
- `PATCH /api/genie/conversations/:id` with `{"title":"Dinner ideas"}` — rename an owned conversation.
- `DELETE /api/genie/conversations/:id` — delete the conversation and its messages.

Send `conversationId` with `message` to `/api/genie/chat` or `/api/genie/chat/stream` to continue that thread. For a conversation request, history is read from the server and client-supplied `history` is not trusted. User messages, guarded assistant replies, bounded tool name/status metadata, and safe provider-failure replies are persisted. Existing clients may omit `conversationId`; their legacy client-supplied history behavior remains available and is not persisted.

The frontend deep links are served by the existing SPA at `/login`, `/signup`, `/guest`, `/app/discover`, `/app/genie`, `/app/genie/:conversationId`, `/app/restaurants/:id`, `/app/cart`, `/app/orders`, and `/app/profile`. Browser routing and route guards are client-side navigation aids only; each data route still independently requires a valid bearer token. Guest mode uses a fresh, isolated evaluation profile and temporary browser-session token, not a shared account.

`POST /api/genie/chat/stream` accepts the same bearer token, body, validation rules, provider configuration, rate limit, turn lock, deadline, and error status codes (`401`, `503`, `400`, `429`, `409`) as `/api/genie/chat`. On a valid turn it returns `200` with `Content-Type: text/event-stream; charset=utf-8`, `Cache-Control: no-cache, no-transform`, `Connection: keep-alive`, and `X-Accel-Buffering: no`. Each `data:` line is a JSON event:

- `{"type":"start"}` is written first.
- `{"type":"tool","tool":{...}}` is emitted for each completed tool trace while the turn runs.
- After the turn and reply guard finish, `{"type":"delta","text":"..."}` events stream the final reply in chunks of at most 140 characters, split on word boundaries where possible. The chunks concatenate to the exact guarded reply.
- `{"type":"done","reply":"...","toolCalls":[...],"fallback"?:true}` carries the final payload.
- `data: [DONE]` terminates the stream. A runtime failure after headers are sent emits `{"type":"error","error":"genie model unavailable"}` and ends the stream.

- Missing or invalid bearer token: `401 {"error":"unauthorized"}`.
- Missing provider configuration: `503 {"error":"genie unavailable: LLM_API_KEY is not set"}`.
- Invalid body: `400 {"error":"<field>: <reason>"}`.
- More than 30 chat turns per minute for the client IP: `429 {"error":"rate limited"}` with `Retry-After`.
- Another turn is still running for the user: `409 {"error":"a turn is already running; wait for the reply"}`.
- All configured providers failed: `502 {"error":"genie model unavailable"}` on the JSON endpoint; the streaming endpoint emits an SSE `error` event after the `200` stream has started.
- A turn exceeding the 45-second deadline returns `200` with `"I ran out of time for that request. Please try again."` and places no order (as the guarded `done` payload on the streaming endpoint).

The body is `{"message":"...","history":[{"role":"user","content":"..."}]}`. `message` is required, non-empty, and at most 2000 characters. `history` is optional, at most 20 items, each with content at most 2000 characters; only `user` and `assistant` roles are forwarded to the model, and other roles are ignored. The response is `{"reply":"...","toolCalls":[{"name":"...","status":200,"summary":"..."}]}`, with `"fallback":true` added when local deterministic handling produced the turn. Trace entries can also carry a short tool error, provider, model, and round number; fallback traces use provider `deterministic` and model `rules-v1`. Trace summaries are short status lines capped at 120 characters and contain no token, key, or raw tool body.

The agent supports configuration-selected `gemini`, `groq`, and local keyless `ollama`. Groq/Gemini use OpenAI-compatible chat completions endpoints; Ollama uses `POST http://localhost:11434/api/chat` with `stream:false`, tool definitions, and optional structured JSON format. Local Ollama exposes a `/api/tags` model-availability check. Empty, whitespace-only, or null assistant content without tool calls is rejected as invalid provider output. Hosted requests omit `tools` and `tool_choice` when no tools are supplied; provider health checks require a non-empty model list containing the configured model. In local Ollama mode, supported commerce, cart, discovery, preview, confirmation, tracking, and cancellation intents are handled deterministically first through the existing MCP tool contracts; ordinary conversation is sent to Ollama. Model failures, timeouts, unavailable Ollama, missing models, and malformed responses return safe errors and never expose reasoning or keys. Groq/Gemini retain `tool_choice: "auto"` when tools are supplied, failover on 429/5xx/timeout, a 20-second request timeout per provider attempt, a 45-second turn deadline, and the ten tool names, descriptions, and JSON input schemas from the MCP tool contract. Ollama defaults are a 30-second timeout with one retry. Provider selection never silently switches to another configured provider. Provider-specific tool-call metadata such as Gemini `extra_content.google.thought_signature` is preserved in later rounds. Each model turn allows at most six model calls. If the sixth response still asks to call tools, those tools are not executed and the reply is exactly `"I could not finish that in one step. Please try again."` Invalid tool JSON or schema input returns `{"error":"invalid tool arguments","issues":[{"path":"...","message":"..."}]}` with at most five issues and messages capped at 120 characters; the server logs one warning with tool name and issue count only. Tool results are sent back to the model as JSON strings capped at 4000 characters: oversized arrays or array-bearing objects keep at most ten items with `total` and `omitted`, and other oversized results become `{"error":"tool result too large","size":...}`.

For the local deterministic path, discovery questions such as `"what is the best biryani under 600"` / `"which top ..."` are recognized before model use, with stopwords including `what`, `which`, `best`, `top`, `recommended`, `recommendation`, and `suggested` excluded from restaurant text matching. If the requested city has no open restaurant of that cuisine, the handler performs a second grounded `search_restaurants` call with `limit: 50` and replies `"I couldn't find an open <cuisine> restaurant in <city>. Available cuisines in <city>: ..."` using only cuisines returned for that city. The exact Bengaluru Biryani check makes two successful searches, no provider calls, and no invented availability. See [failure-log.md](failure-log.md) for the original failure and verification.

The model-facing agent also bounds optional `search_restaurants` arguments before strict tool validation: `maxEta` to integer `1..240` (delivery minutes), `minRating` to `0..5`, `limit` to integer `1..50`, valid `priceBand` to `1..3` with invalid values dropped, and `q` to at most 100 characters. The system prompt and tool description state that a rupee budget is never `maxEta`. Adjustments log only `{ tool, adjustedFields }` and never values. Direct MCP validation is not relaxed.

Before returning, the reply guard scans `₹` amounts in the reply against the current cart total, line prices, profile budget, and the user's recent-order historical totals and line prices. The policy phrase `above ₹2000` is ignored as a threshold, not a cart amount. If any other amount is not allowed, the reply is replaced with the current cart summary and line quantities, a warning logs the mismatch count only, and the tool traces are unchanged. In deterministic mode, a preview above 2000 rupees asks for a second explicit `yes`; the first `yes` does not place the order and the second does, using the stored preview confirmation. Each completed turn logs one structured `genie_turn` info line with `userId`, `outcome` (`ok`, `timeout`, `rate_limited`, `model_error`, `turn_busy`, or `invalid`), model `rounds`, `tools` name/status pairs, `provider`, `model`, and `elapsedMs`; message text, tokens, keys, and tool argument values are excluded. Fallback turns log `provider: "deterministic"`, `model: "rules-v1"`, and `fallback: true`.

The route loads the user's five most recent orders (`GET /api/orders`-equivalent query, newest first) and gives them to the agent as data-only prompt context (up to three in the model system message) and to the deterministic handler. It also supplies the current profile and a callback that persists profile changes. An explicit preference command (`remember`, `save`, `note`, `from now on`, `going forward`, `update/change/set my profile|diet|allergens|budget|city`, or `forget/remove my ... allergy`) is handled before any model call whenever preferences and the persistence callback are available. It can set diet, add/replace/remove allergens, set budget (1–100000), or set city, persists the result to `users`, and returns `fallback: true` with no tool calls. When the user has no previous orders, no recent-order system context is added.

Deterministic Genie also handles follow-up cart and history turns through the same MCP tool contracts: `swap/replace/exchange/change X for/to Y` (name match, menu-token match, or safe cheaper/different/Jain alternative, with an add-then-remove preview), `add N more [dish]`, `make it Jain`, `keep the same restaurant`/`same restaurant` for a cheaper or highest-rated safe dish, last-order/history questions via `track_order`, and `reorder` (optionally `from <restaurant>`), which rebuilds the cart and previews it. Preview replies add restaurant name/ETA when `get_menu` is available, distinguish over-budget and high-value warnings, and end with `Reply yes to place this order.` Generic cart edits still create no preview and invalidate any existing preview confirmation. These flows preserve the preview gate, confirmation, profile, and reply-guard rules.

Production provider setup uses `LLM_PROVIDER=gemini` with `GEMINI_API_KEY` (optional `GEMINI_MODEL`) or `LLM_PROVIDER=groq` with `GROQ_API_KEY` (optional `GROQ_MODEL`); an ordered `LLM_PROVIDERS` chain is optional and explicit. `LLM_TIMEOUT_MS`/`LLM_MAX_RETRIES` and `OLLAMA_TIMEOUT_MS`/`OLLAMA_MAX_RETRIES` tune runtime limits. Secrets belong only in the host's environment or local `.env`. Local Ollama configuration has no Gemini/Groq credentials, and this local change does not verify hosted provider quotas or credentials.

Tools do not duplicate commerce logic: `apps/api/src/mcp/tools.ts` exposes a shared `executeTool` helper that both MCP and Genie use to validate inputs and call the existing Fastify routes through `app.inject`. Guardrails, cart rules, confirmation checks, and order placement stay in the existing routes and `packages/core`.

Genie keeps a short-lived preview gate in process memory, keyed by user id. `preview_order` success stores the returned `confirmationId` and `expiresAt`. A `place_order` tool call is sent to the route only when all three conditions hold:

1. The latest user message starts with an explicit yes (`yes`, `y`, `confirm`, `place it`, `place the order`, or `go ahead`, case-insensitive).
2. The user has a live, unexpired preview created in this process.
3. The supplied `confirmationId` exactly matches the stored preview id.

If any condition fails, the route is not called and the model receives `{"error":"place_order needs a preview and an explicit yes in this turn"}`. The stored preview is cleared after a successful `201` placement, after any placement error, or when a gate fails.
