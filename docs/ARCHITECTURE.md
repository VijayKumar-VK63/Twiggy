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
