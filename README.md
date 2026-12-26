# Twiggy Genie

Twiggy Genie is a food ordering MCP server and web agent (Genie) built for the Twiggy take-home. All tools are free or open source.

What works today:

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
- Genie flow: the `/genie` chat page uses the same ten tools through `POST /api/genie/chat`, with a preview and explicit-yes gate before `place_order`.

Quick start: run `npm install`, run `npm run dev:api`, and open `http://localhost:3000/genie`.

## Documentation

- [API](docs/API.md)
- [Architecture](docs/ARCHITECTURE.md)
- [Evaluation details](docs/EVALUATION.md)
- [Failure log](docs/failure-log.md)
- [Data report](docs/data-report.md)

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
| 8 | Hardening and deployment | In progress |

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

## Deployment

- Live URL: https://twiggy-5jod.onrender.com
- Host: Render Web Service, branch main.
- Build command: `npm install`. Start command: `npm run start -w @twiggy/api`.
- Node is pinned to 22 with `NODE_VERSION=22`.
- Environment variable names only, with values held as host secrets and never committed: `LLM_PROVIDERS`, `GEMINI_API_KEY`, `GEMINI_MODEL`, `GROQ_API_KEY`, `GROQ_MODEL`, `TWIGGY_DATA_DIR`, `SQLITE_PATH`.
- Dataset: `restaurants.json` and `dishes.json` supplied as Render Secret Files under `/etc/secrets`, with `TWIGGY_DATA_DIR=/etc/secrets`. If the dataset is not supplied, the catalog is empty and search returns no results.
- Free-tier notes: the service sleeps when idle, so the first request can take 30 to 60 seconds; SQLite data resets on restart.

Live Genie chat depends on external LLM provider quota. When both providers are rate-limited, chat returns 502 and no order is placed. The MCP tools do not use an LLM; their behaviour is verified by apps/api/scripts/mcp-conformance.mjs against the live endpoint.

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

## Limitations

- Bearer tokens do not expire.
- The eval token endpoint is public and creates a user on every call. This is intentional for the automated tests.
- Addresses are stored as text and are not geocoded. Every user's coordinates are the centre of their city.
- node:sqlite is experimental on Node 22 and prints a warning.
- There is no password reset or email verification.
- Rate limits are fixed-window counters in process memory per route and client IP: 20 eval tokens, 5 signups, 10 logins, and 30 Genie chat turns per minute. They reset on restart and are not shared across instances.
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
- Genie places an order only on a whole-message plain confirmation; extra instructions do not place an order. See [Genie web agent](docs/API.md#genie-web-agent).
- On a plain yes with a live preview, the server issues `place_order` itself using the stored `confirmationId` if the model does not; the model cannot choose a different one. See [Genie web agent](docs/API.md#genie-web-agent).
- Chat history is client-supplied and limited to the last 20 messages; the server does not persist conversations or traces. It logs one structured `genie_turn` info line per completed turn without message text, tokens, keys, or tool arguments.
- The agent makes at most six model calls per turn and does not stream responses, so a long tool chain stops with the retry message instead of continuing indefinitely.
- Eval results come from one run against a live model. Model output varies, so repeated runs will differ.
- The hosted demo runs on Render's free tier. It sleeps when idle and resets SQLite data on restart.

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
