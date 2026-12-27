# Deployment

## Local

Requires Node 22 or newer.

```bash
npm install
npm test
npm run dev:api
```

The API listens on `http://localhost:3000`. `GET /health` returns `{"ok":true}` and `/` redirects to `/genie`.

For keyless deterministic Genie handling locally:

```powershell
$env:LLM_PROVIDER = "ollama"
npm run dev:api
```

Local fixtures are read from `packages/data/fixtures/`. Without them the catalog is empty and search returns no results. Set `TWIGGY_DATA_DIR` to another directory containing `restaurants.json` and `dishes.json` when needed.

## Database and schema changes

- SQLite opens at `SQLITE_PATH` when set, otherwise the default path under `data/`.
- `node:sqlite` is experimental on Node 22 and prints a warning.
- Versioned migrations in `apps/api/src/migrations.ts` run automatically at startup and are recorded in `schema_migrations`; applied versions are skipped, and each new migration runs inside a transaction. Existing local databases are upgraded in place, including token expiry/indexes (v2–v3), saved conversations (v4), order confirmation/idempotency linkage and unique indexes (v5), and group ordering tables plus immutable contribution trigger (v6). Back up `SQLITE_PATH` before deploying a schema-changing release if local data matters.
- `tokens.expires_at` is set to 30 days after issue; expired tokens return `401` and are treated like revoked tokens.
- SQLite is single-process demo storage; it is not suitable for horizontal production scaling. Production free-tier restarts can reset local data.

## Render configuration

- Live service: `https://twiggy-5jod.onrender.com` (the currently deployed process is older than implementation commit `3132307`).
- Branch: `main`; build command `npm install`; start command `npm run start -w @twiggy/api`; `NODE_VERSION=22`.
- Set only environment variable names in versioned files. Put values in the host's secret settings.
- Provider settings: `LLM_PROVIDER` (`gemini`, `groq`, or `ollama`) or an explicit `LLM_PROVIDERS` chain; `GEMINI_API_KEY`/`GEMINI_MODEL`, `GROQ_API_KEY`/`GROQ_MODEL`, or `OLLAMA_*` as appropriate. Optional tuning: `LLM_TIMEOUT_MS`, `LLM_MAX_RETRIES`, `OLLAMA_TIMEOUT_MS`, `OLLAMA_MAX_RETRIES`.
- Storage/data: `TWIGGY_DATA_DIR` and optional `SQLITE_PATH`. Supply `restaurants.json` and `dishes.json` as Render Secret Files (for example under `/etc/secrets`) and point `TWIGGY_DATA_DIR` there. Never commit fixture data or secrets.
- Verify `/health`, `/genie`, a `POST /api/eval/token`, one non-mutating MCP call, an order status route, and a group route after deploy. API/MCP responses should include security headers, a request ID, and `Cache-Control: no-store`; `/mcp` bodies over 16 KiB return `413`.

## Provider troubleshooting

A hosted chat response `502 {"error":"genie model unavailable"}` is intentionally generic. With host log access, inspect the structured `genie_turn` line (`outcome`, `provider`, `model`, `rounds`, `tools`) and the safe reason on the model failure warning. Confirm configured provider/model names and quota in the provider console. Do not log secrets, prompts, provider response bodies, or tokens while investigating.

Provider failover occurs only for configured providers on HTTP 429, HTTP 5xx, or timeout. A 400 invalid request is returned without switching providers. The eval-token endpoint is public and rate-limited; restarts clear in-memory rate-limit windows.

## Security and rollback

- Apply [SECURITY.md](SECURITY.md) checks before any release. In-memory rate limits, preview/group confirmation state, and order-stream capacity counters are per process and reset on restart; body limits are 16 KiB by default and for `/mcp`, 64 KiB for Genie chat/stream.
- Keep the `main` branch deployable; roll back by deploying the previous known-good commit in the host dashboard.
- Implementation commit `3132307` is pushed to `main` and passed GitHub Actions CI run 22; documentation updates are committed separately. Before any code commit, review `git status`, diffs, tests, and secret scans; never stage `.env`, local databases, fixtures, or reference repositories.
- No deployment is performed by the test or documentation commands in this repository.
