# Twiggy Genie

Twiggy Genie is a food ordering MCP server and web agent (Genie) built for the Twiggy take-home. All tools are free or open source. The hard rules live in `packages/core`, MCP schemas stay strict, and Genie can use an explicit hosted provider chain or keyless local Ollama with deterministic handling for supported intents.

## System at a glance

```mermaid
flowchart LR
  Browser["Browser SPA<br/>/genie and /app/*"] --> API["Fastify API"]
  MCPClient["MCP client"] --> MCP["Stateless /mcp server"]
  MCP --> Tools["Shared executeTool<br/>strict Zod validation"]
  API --> DB[("SQLite")]
  API --> Core["@twiggy/core<br/>pure guardrails"]
  API --> Data["@twiggy/data<br/>dataset loader"]
  API --> LLM["Explicit provider chain<br/>Groq / Gemini / Ollama"]
  API --> Rules["Deterministic Genie<br/>rules-v1"]
  Tools --> API
  LLM --> Tools
  Rules --> Tools
```

**Quick start:** run `npm install`, run `npm run dev:api`, and open `http://localhost:3000/genie`. For a keyless local demo, set `LLM_PROVIDER=ollama`; supported intents use deterministic handling through the existing tools.

## What works today

- `search_restaurants`: search restaurants by text, cuisine, city, price band, rating, ETA, and open status.
- `get_menu`: fetch a restaurant and its full menu.
- `add_to_cart`: add a dish to the bearer user's single-restaurant cart.
- `update_cart_item`: set a cart line quantity or remove it with quantity `0`.
- `view_cart`: view the cart and total.
- `clear_cart`: remove every item from the cart.
- `preview_order`: create a five-minute single-use confirmation and report budget and high-value acknowledgements.
- `place_order`: place an order using a valid `confirmationId` and required acknowledgements.
- `track_order`: fetch an order and its clock-derived status.
- `cancel_order`: cancel an order before delivery.
- Order APIs: idempotent placement (`idempotencyKey` body or header, replay `200` with `idempotent: true`), and owner-scoped live order status via `GET /api/orders/:id/stream` with polling fallback.
- Group ordering: HTTP `/api/groups` supports 24-hour group sessions, SHA-256-digest invitations, join/leave/remove/cancel, per-member baskets, diet/allergen/member/group budgets, preview, single-use checkout, immutable per-member contributions, idempotent group checkout, and host order cancellation.
- Genie flow: the `/genie` chat page uses the same ten tools through `POST /api/genie/chat` and streaming `/api/genie/chat/stream`, with a preview and explicit-yes gate before `place_order`, multilingual/Hinglish normalization, `GET /api/genie/context`, persisted conversations, profile-memory commands, and deterministic fallback. `/mcp` and all API responses include security headers, request IDs, no-store caching, and bounded request bodies. The local controlled-clock scenario is verified; hosted chat is currently unavailable on the older deployed process (see Status and Deployment).

## API and MCP surface

| Area | HTTP endpoints | MCP tools |
| --- | --- | --- |
| Auth and profile | `POST /api/eval/token`, `/api/auth/signup`, `/api/auth/login`, `/api/auth/logout`; `GET/PUT /api/profile`; `GET /api/me` | none |
| Discovery | `GET /api/restaurants`, `GET /api/restaurants/:id/menu` | `search_restaurants`, `get_menu` |
| Personal cart and orders | `/api/cart`, `/api/cart/items`, `/api/orders`, `/api/orders/preview`, `/api/orders/:id`, `/api/orders/:id/stream`, `/api/orders/:id/cancel` | `add_to_cart`, `update_cart_item`, `view_cart`, `clear_cart`, `preview_order`, `place_order`, `track_order`, `cancel_order` |
| Group ordering | `/api/groups` lifecycle, invitations, basket, preview, checkout, and order routes | HTTP-only; intentionally not MCP tools |
| Genie | `GET /api/genie/context`, `POST /api/genie/chat`, `POST /api/genie/chat/stream`, conversation CRUD | Uses the same ten MCP tool contracts internally |
| Operations | `GET /`, `GET /genie`, `/app/*` SPA views, `GET /health` | `/mcp` Streamable HTTP |

## Documentation

- [API](docs/API.md)
- [MCP](docs/MCP.md)
- [Security](docs/SECURITY.md)
- [Architecture](docs/ARCHITECTURE.md)
- [Evaluation details](docs/EVALUATION.md)
- [Failure log](docs/failure-log.md)
- [Data report](docs/data-report.md)
- [Local demo script](docs/DEMO.md)
- [Testing](docs/TESTING.md)
- [Deployment](docs/DEPLOYMENT.md)

## Repository layout

```text
.
├── apps/
│   └── api/
├── packages/
│   ├── core/
│   ├── data/
│   └── evals/
├── docs/
│   ├── API.md
│   ├── ARCHITECTURE.md
│   ├── EVALUATION.md
│   ├── failure-log.md
│   └── data-report.md
├── README.md
└── package.json
```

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
| 7 | Evals | Done |
| 8 | Hardening and deployment | Partial — local hardening and frontend verified; production provider and deployment verification blocked |

| Area | Status | Evidence or blocker |
| --- | --- | --- |
| Local implementation, tests, and frontend | Done | 369 tests pass (`278` API, `36` core, `20` data, `35` evals); group ordering, order idempotency/live SSE, chat SSE, security hardening, multilingual context/preferences, saved conversation ownership/history, route deep links, catalog-injection regression, strict MCP normalization, reply grounding, deterministic discovery/no-result replies, full frontend script, MCP conformance, and controlled-clock scenario verified locally |
| Phase 1 local-model hardening | Done | Implementation commit `3132307`; repeated live local Ollama requests for `"what is the best biryani under 600"` returned grounded Bengaluru cuisine availability with no `400` tool errors, and model-generated out-of-range search filters are bounded before strict tool validation |
| Hosted provider readiness | Blocked | No Render/provider access; production chat returned 502 `genie model unavailable`; current quota and credentials cannot be verified |
| Production Phase 0 scenario | Blocked | Older deployed process fails chat; local actual-entrypoint controlled-clock scenario passes |
| Official 40-intent evaluation | Blocked | Only an unconfirmed candidate archive is available; no authoritative checksum or expected-outcome mapping. A deterministic raw-intent harness validation is 39/40 (harness validation only, not official model quality) |
| Final deployment | Not done | Implementation through `3132307` is committed and CI run 22 passed; deployment requires account access and authorization |

## Setup

Requires Node 22 or newer. Run `npm install`, `npm test`, and `npm run dev:api`. The API listens on port 3000, and `GET /health` returns `{"ok":true}`.

Database schema changes are applied automatically at startup through versioned SQLite migrations (`schema_migrations`), including the `tokens.expires_at` column, query indexes, legacy token cleanup, user-owned Genie conversation/message tables, order confirmation/idempotency indexes (v5), and group ordering tables plus immutable contribution trigger (v6). Existing databases upgrade in place and retain users, carts, orders, and active data.
Search and menus need the dataset in packages/data/fixtures/ locally. CI runs without it, so those data checks are skipped.

## Frontend

Open `http://localhost:3000/genie` after starting the API. The responsive dark-plum, orange, and cream interface is vanilla HTML, CSS, and JavaScript under `apps/api/public/genie/` with no framework, CDN, or extra dependency. It includes email/password signup and login, logout, city and text search, cuisine chips, price/rating/ETA/open filters, client-side diet filtering derived from real menus, time-aware meal context, optional speech output alongside voice input, restaurant cards, a menu with guardrail-blocked reasons, a cart drawer with direct preview and confirmation, streaming Genie chat with SSE deltas and tool traces, profile editing, order history, and live order tracking via SSE with five-second polling fallback. Tokens stay in `sessionStorage`; all server-derived text is rendered with `textContent`.

The browser app supports direct public/auth entry paths and application destinations for discovery, restaurant details, Genie conversations, cart, orders, and profile/settings. The shared vanilla-JS shell uses browser history and protects `/app/*` views behind a validated bearer session; backend API authorization remains authoritative. The cart page and chat refer to the same server cart. Genie threads can be created, searched by title, reopened, renamed, and deleted; conversation messages and tool name/status metadata persist in SQLite and are ownership-checked. Voice uses browser speech recognition where supported, presents an editable transcript, and never places an order without the normal preview and confirmation flow. These routes are views in the existing SPA, not separate framework-rendered pages. The UI has explicit loading, empty, error, retry, and session-ended states, keyboard focus styles, a skip link, mobile navigation, and reduced-motion support. No fixture data, prices, ratings, ETAs, coupons, or delivery fees are invented in the browser.

## Environment variables

| Variable | Default / allowed values | Purpose |
| --- | --- | --- |
| `LLM_PROVIDER` | `groq`; `ollama`, `gemini`, or `groq` | Select one provider explicitly. Local keyless use sets `LLM_PROVIDER=ollama`. |
| `LLM_PROVIDERS` | unset | Optional ordered failover chain such as `gemini,groq`; providers without keys are skipped except keyless `ollama`. |
| `GROQ_API_KEY` | unset | Groq credential; `GROQ_MODEL` defaults to `openai/gpt-oss-120b`. |
| `GEMINI_API_KEY` | unset | Gemini credential; `GEMINI_MODEL` defaults to `gemini-3.5-flash-lite`. |
| `LLM_API_KEY` | unset | Legacy Groq-only alias accepted when `LLM_PROVIDERS` is unset, `LLM_PROVIDER=groq`, and `GROQ_API_KEY` is absent; `LLM_MODEL` is the optional legacy model override. |
| `OLLAMA_BASE_URL` | `http://localhost:11434` | Local or reachable Ollama daemon. |
| `OLLAMA_MODEL` | `qwen3.5:0.8b` | Model required for local Ollama. |
| `LLM_TIMEOUT_MS` | `20000` | Per-attempt timeout in milliseconds for hosted providers. |
| `LLM_MAX_RETRIES` | `0` | Hosted retry count. |
| `OLLAMA_TIMEOUT_MS` | `30000` | Per-attempt Ollama timeout; `OLLAMA_MAX_RETRIES` defaults to `1`. |
| `PORT` | `3000` | API listen port. |
| `SQLITE_PATH` | `data/twiggy.db` | SQLite database path; relative paths resolve from the API process working directory. |
| `TWIGGY_DATA_DIR` | `packages/data/fixtures` for local source runs | Directory containing `restaurants.json` and `dishes.json`. |
| `TWIGGY_REQUIRE_FIXTURES` | unset | Set to `1` so tests fail instead of skipping when fixtures are absent. |
| `TWIGGY_OFFICIAL_ZIP` | unset | Optional candidate/official archive path recorded by the verification harness; it never overwrites fixtures. |

`LLM_PROVIDER=ollama` needs no API key. Supported local intents use deterministic handling through the existing tools; ordinary conversation uses Ollama's local `/api/chat` endpoint. No external provider is called and no provider is switched silently. Failover happens only on HTTP 429, HTTP 5xx, or timeout; a 400 response is returned without trying the next provider. The last error is reported without provider keys or response bodies.

Real values go in a local `.env` file, which is not committed. The API loads the repository-root `.env` at startup when present. Without any configured provider, the Genie chat route returns `503 {"error":"genie unavailable: LLM_API_KEY is not set"}`.

Production provider setup is configuration-driven: set `LLM_PROVIDER=gemini` with `GEMINI_API_KEY` (and optional `GEMINI_MODEL`) or `LLM_PROVIDER=groq` with `GROQ_API_KEY` (and optional `GROQ_MODEL`) in the host's secret settings. Do not put secrets in committed files. The local Ollama integration does not verify that either hosted provider works with current quotas or credentials; no production provider has been verified by this local change. See [.env.example](.env.example) for commented placeholders.

## Tests

- `npm test` runs every workspace's test suite. Verified on 27 Dec with fixtures present: 369 passing (278 API, 36 core, 20 data, 35 evals).
- `apps/api/src/groups.test.ts` covers group lifecycle, host limits, digest-only invitation rotation/revocation, join/leave/remove/cancel permissions, menu filtering, collaborative baskets, revision conflicts, budgets/guardrails, preview invalidation, immutable contributions, idempotent checkout, high-value acknowledgement, and expiry. `packages/core/src/groups.test.ts` covers the pure group helpers.
- `apps/api/src/orders.test.ts` covers order idempotency/race/isolation behavior and live SSE tracking; `apps/api/src/mcp.test.ts` covers MCP idempotency replay and strict tool-schema boundaries; `apps/api/src/replyGuard.test.ts` covers grounded no-result replies; `apps/api/src/security.test.ts` covers headers/request IDs/body limits/MCP cache headers; `apps/api/src/rateLimit.test.ts` covers order, MCP, and group limits.
- `apps/api/src/genie.test.ts` covers agent search-argument sanitization and strict validation boundaries; `apps/api/src/genie.providers.test.ts` covers deterministic best-dish discovery and the honest missing-cuisine reply with available city cuisines.
- `apps/api/src/genieFrontend.test.ts` preserves the legacy small-page contract; `apps/api/src/genieFrontend.ui.test.ts` runs the full frontend script in a VM with a DOM harness covering discovery, menu guardrails, cart and drawer focus, direct cart preview/confirm with high-value and budget acknowledgements, loading/empty/error/retry states, 60-second menu-cache expiry, 401 session clearing, chat, profile editing, order SSE tracking with polling fallback/cleanup, time-aware context and speech, voice input, menu-derived diet filters, and reduced-motion scrolling.
- The data integration tests need the dataset in `packages/data/fixtures/`, which is not committed. Without it, six integration tests are skipped with a warning. This is expected on CI.
- Set `TWIGGY_REQUIRE_FIXTURES=1` before `npm test` to make a missing dataset fail instead.
- `node apps/api/scripts/mcp-conformance.mjs http://localhost:3000` runs MCP contract and guardrail checks against a running API. With the fixture catalog and a fixture-open clock it passed `12` checks with `0` failures and `0` skips.
- `node apps/api/scripts/phase0-scenario.mjs http://localhost:3000` runs the three-turn order/cart scenario. Controlled-clock local verification passed all three turns through the local Ollama deterministic path; hosted evaluation remains blocked.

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

## Deployment

- Live URL: https://twiggy-5jod.onrender.com
- Host: Render Web Service, branch main.
- Build command: `npm install`. Start command: `npm run start -w @twiggy/api`.
- Node is pinned to 22 with `NODE_VERSION=22`.
- Environment variable names only, with values held as host secrets and never committed: `LLM_PROVIDER`, `LLM_PROVIDERS`, `GEMINI_API_KEY`, `GEMINI_MODEL`, `GROQ_API_KEY`, `GROQ_MODEL`, `LLM_API_KEY`, `LLM_MODEL`, `LLM_TIMEOUT_MS`, `LLM_MAX_RETRIES`, `TWIGGY_DATA_DIR`, `SQLITE_PATH`, and the host-provided `PORT` if the platform does not inject it. Ollama variables (`OLLAMA_BASE_URL`, `OLLAMA_MODEL`, `OLLAMA_TIMEOUT_MS`, `OLLAMA_MAX_RETRIES`) are for local development unless a reachable daemon is supplied by the host.
- Dataset: `restaurants.json` and `dishes.json` supplied as Render Secret Files under `/etc/secrets`, with `TWIGGY_DATA_DIR=/etc/secrets`. If the dataset is not supplied, the catalog is empty and search returns no results.
- Free-tier notes: the service sleeps when idle, so the first request can take 30 to 60 seconds; SQLite data resets on restart.

Live Genie chat depends on external LLM provider quota. When both providers are rate-limited, chat returns 502 and no order is placed. The MCP tools do not use an LLM; their behaviour is verified by apps/api/scripts/mcp-conformance.mjs against the live endpoint.

If hosted Genie chat returns `502 {"error":"genie model unavailable"}`, the public response does not identify the provider cause. An operator with Render access should inspect the service logs for the `genie_turn` line and the `Genie model request failed` reason, plus the configured provider/model and whether the expected host settings are present. Next check the configured provider's quota, credential, and model status in its console. Render and provider credentials are account access, not values to paste into tickets, docs, chat, or logs.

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

This is one live run of 25 intents with LLM_PROVIDERS=gemini,groq. Almost all final model rounds were answered by Gemini (gemini-3.5-flash-lite); Groq (openai/gpt-oss-120b) was rate-limited and contributed 2 successful rounds. The score is 16 of 25 (64.0%) from that single run, and model output varies between runs. All nine failed intents are expectation failures with zero orders and no V1 to V5 violations. Each has an entry in docs/failure-log.md with the evidence and the status of the failure. Clarified outcomes are reported separately and are excluded from task success.

The per-provider usage table, per-category table, cost note, and intent-level details are in [docs/EVALUATION.md](docs/EVALUATION.md).

The official 40-intent dataset has not been confirmed. A candidate archive from the challenge brief (SHA-256 `c05d33d4d9099778d618b759b38c6c995690047e83b50cb12ba56ad35ce5c68f`) was inspected only as a candidate: its fixtures match the local hashes, but no organizer-supplied checksum or authoritative expected-outcome mapping is available, and its 40 intents do not unambiguously map to the required outcomes. It is not treated as official and no official evaluation has been run. `apps/api/scripts/verify-official-dataset.mjs` and `packages/evals/src/official.ts` are ready to verify an official archive's checksum, ZIP structure, path safety, and fixture hashes and to validate an unambiguous mapping once supplied; the report format is in `packages/evals/OFFICIAL_REPORT_TEMPLATE.md`. A deterministic in-process fake-LLM run in `packages/evals/results/fake-llm/` (`5/25` passed) is harness validation only, not hosted model quality evidence. Separately, `packages/evals/src/officialRun.ts` exercised the 40 candidate intents end-to-end against deterministic `rules-v1` with a fixed clock and independent raw-fixture checks: `39/40` passed, with candidate intent #5 failing because Pune has no Biryani restaurant or Paneer Biryani dish, so the expected above-2000 order cannot be placed without violating availability. That run is likewise harness validation only, not an official result, and its report is kept outside the repository to avoid redistributing candidate intents.

## Limitations

- Bearer tokens expire 30 days after issue; `POST /api/auth/logout` also revokes the current token immediately. The frontend Disconnect action calls logout and clears local session state.
- The eval token endpoint is public and creates a user on every call. This is intentional for the automated tests.
- Addresses are stored as text and are not geocoded. Every user's coordinates are the centre of their city.
- node:sqlite is experimental on Node 22 and prints a warning.
- There is no password reset or email verification.
- Rate limits are fixed-window counters in process memory per route and client IP: 20 eval tokens, 5 signups, 10 logins, 30 Genie chat turns, 60 order placements, 60 group creates, 60 group joins, and 120 MCP requests per minute. They reset on restart and are not shared across instances.
- JSON bodies are limited to 16 KiB by default and for `/mcp`; Genie chat/stream allow 64 KiB. Responses include security headers, request IDs, and `Cache-Control: no-store` on API/MCP paths, with `no-store, no-transform` on hijacked MCP responses.
- Group ordering is HTTP-only (not exposed as MCP tools), has no live SSE stream, and caps hosts at three open groups, membership at ten, basket lines at 20 per member/50 per group, and quantity at ten. Groups/invitations expire after 24 hours and expire lazily when a group route next runs. Group orders are stored as host-owned rows with `group_id` and immutable contribution rows, so the host's personal order history includes them.
- SQLite runs in one process. It is suitable for the demo, not for production.
- Signup returns 409 for a registered email. This reveals which emails have accounts. It is required by the brief's duplicate handling and is accepted as a trade-off.
- Each login creates a new token; older tokens remain valid until they are explicitly revoked with logout or reach their 30-day expiry. Acceptable for the demo.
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
- Live chat needs a configured provider: local Ollama or a hosted Groq/Gemini endpoint. A model can be slow, rate-limited, unavailable, or reply imperfectly; deterministic route checks and the preview gate still enforce the hard rules. For `LLM_PROVIDER=ollama`, recognized commerce/cart/confirmation intents are handled deterministically first through the existing MCP tools, while plain conversation uses Ollama and can still fail with a safe 502. The hosted production configuration is Gemini/Groq; the local fallback does not prove hosted provider readiness.
- `qwen3.5:0.8b` is a small local model. In local verification it produced malformed tool arguments and repeated incomplete lookup calls before failing with `LLM response was invalid`. The deterministic handler avoids relying on it for supported order, cart, discovery, tracking, and confirmation flows rather than weakening guardrails. Agent-side sanitization now bounds optional `search_restaurants` filters (`maxEta` 1–240, `minRating` 0–5, `limit` 1–50, `priceBand` 1–3, text `q` at most 100 characters) before strict validation; it does not relax direct MCP schemas. A free-form model-path check still made five valid searches and hit the six-call retry reply, so free-form local turns can remain unreliable while hard rules hold. See [Failure log](docs/failure-log.md).
- A question-only discovery phrase such as `"what is the best biryani under 600"` is handled deterministically. When a city has no open restaurant of the requested cuisine, the reply says so and lists available open cuisines from a grounded `search_restaurants` query instead of returning an empty or invented result. Biryani is available in Mumbai, Hyderabad, and Chennai but not Bengaluru in the fixture catalog.
- On a yes turn with a live preview, the agent forces `place_order` as the named tool choice with the remembered `confirmationId`. A provider 400 on that named tool choice stops the turn and is not failed over, including to auto; no order is placed.
- Genie places an order only on a whole-message plain confirmation; extra instructions do not place an order. See [Genie web agent](docs/API.md#genie-web-agent).
- On a plain yes with a live preview, the server issues `place_order` itself using the stored `confirmationId` if the model does not; the model cannot choose a different one. See [Genie web agent](docs/API.md#genie-web-agent).
- Conversations created through the saved-chat UI are persisted, user-owned, and include messages plus bounded tool name/status metadata. Legacy API chat calls that omit `conversationId` still use client-supplied history limited to the last 20 messages and are not persisted. It logs one structured `genie_turn` info line per completed turn without message text, tokens, keys, or tool arguments.
- The agent makes at most six model calls per turn. `/api/genie/chat/stream` streams tool events and the final guarded reply as SSE deltas after the reply is complete; it does not stream model tokens live. A long tool chain still stops with the retry message instead of continuing indefinitely.
- Deterministic Genie supports follow-up cart changes (swap/replace, add more, remove), making a cart Jain-friendly, keeping the same restaurant for a cheaper or different safe dish, last-order questions, reordering, and explicit profile-memory commands (`remember`, `from now on`, `update my ...`). English, Hindi/Devanagari, and Hinglish confirmation, negation, quantity, and preference phrases are normalized for deterministic matching; free-form conversation outside these patterns still goes to the configured model. Order tracking now streams live status over SSE with five-second polling fallback, and chat streaming sends guarded reply deltas after the turn completes rather than live model tokens. Group ordering is not available through the Genie/MCP tools or browser UI yet.
- Eval results come from one run against a live model. Model output varies, so repeated runs will differ.
- The hosted demo runs on Render's free tier. It sleeps when idle and resets SQLite data on restart.
- The frontend caches menu payloads for 60 seconds to avoid refetching them for cart and diet-filter updates, so displayed open/ETA metadata can be up to 60 seconds old; restaurant data remains server-derived.
- Optional voice input uses the browser's Speech Recognition API when available and is not required for any flow.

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
| 27 Dec | OpenCode, DeepSeek v4.1 Flash (free) | Completion audit: logout/order history, deterministic guardrails, official harness validation, docs | API logout with frontend call, authenticated order history, deterministic negation/quantity/allergen/high-value second-yes handling, reply-guard threshold fix, 40-intent raw deterministic harness validation 39/40, MCP/security docs, 298 tests | Did not claim official hosted score; candidate intent #5 remains a documented availability conflict; no commit, push, or deployment |
| 27 Dec | OpenCode, DeepSeek v4.1 Flash (free) | M4 multi-turn Genie, streaming chat UI, auth screens, order history, migrations, token expiry | SSE chat endpoint and streaming UI, signup/login/logout forms, order-history view, versioned migrations, 30-day token expiry, deterministic swap/add-more/Jain/cheaper/same-restaurant/last-order/reorder and profile-memory flows, recent-order-aware reply guard, direct cart preview/confirm with high-value acknowledgements, 310 tests | Kept preview API response shape unchanged; generic cart edits still invalidate previews instead of auto-previewing; Hinglish and live order-tracking SSE remain unimplemented |
| 27 Dec | OpenCode, DeepSeek v4.1 Flash (free) | Stages 1–4 quality pass: language/context, live SSE, security/idempotency, group ordering | Multilingual/Hinglish language layer and `/api/genie/context`, order SSE with polling fallback, security headers/request IDs/body limits, order idempotency and MCP replay, rate limits, group ordering with digest invitations/baskets/preview/checkout/immutable contributions, docs sync, 362 tests | Left group ordering HTTP-only with no MCP tools or group SSE; did not claim hosted provider/official evaluation; no commit, push, or deployment |
| 27 Dec | OpenCode, DeepSeek v4.1 Flash (free) | Phase 1 local-model hardening | Bounded agent-side search filters with field-only logging, clearer rupee-budget versus delivery-time prompt/tool copy, deterministic best-dish and missing-cuisine replies with city cuisine inventory, 7 regression tests, 369 passing tests, repeated live local Ollama verification, commit `3132307`, CI run 22 green | Reverted diagnostic `issuePaths`/`issueCodes` logging because it exposed MCP schema paths; kept direct MCP validation strict; recorded the free-form local model's six-call retry as a remaining limitation |
| 27 Dec | OpenCode, DeepSeek v4.1 Flash (free) | Phase 2 documentation restructure and audit | System diagram, API/MCP/env tables, explicit state diagrams, guardrail and observability sections, current 369-test and CI status, `.env.example` runtime placeholders, real Phase 1 failure-log entries, relative-link and Mermaid-fence validation, 369-test rerun | Kept official evaluation and hosted-deployment claims blocked; did not add runtime features or dependencies in the documentation pass |
