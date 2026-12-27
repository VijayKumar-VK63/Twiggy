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
- Versioned migrations in `apps/api/src/migrations.ts` run automatically at startup and are recorded in `schema_migrations`; applied versions are skipped, and each new migration runs inside a transaction. Existing local databases are upgraded in place, including the token-expiry column and indexes. Back up `SQLITE_PATH` before deploying a schema-changing release if local data matters.
- `tokens.expires_at` is set to 30 days after issue; expired tokens return `401` and are treated like revoked tokens.
- SQLite is single-process demo storage; it is not suitable for horizontal production scaling. Production free-tier restarts can reset local data.

## Render configuration

- Live service: `https://twiggy-5jod.onrender.com` (the currently deployed process is older than the local working tree).
- Branch: `main`; build command `npm install`; start command `npm run start -w @twiggy/api`; `NODE_VERSION=22`.
- Set only environment variable names in versioned files. Put values in the host's secret settings.
- Provider settings: `LLM_PROVIDER` (`gemini`, `groq`, or `ollama`) or an explicit `LLM_PROVIDERS` chain; `GEMINI_API_KEY`/`GEMINI_MODEL`, `GROQ_API_KEY`/`GROQ_MODEL`, or `OLLAMA_*` as appropriate. Optional tuning: `LLM_TIMEOUT_MS`, `LLM_MAX_RETRIES`, `OLLAMA_TIMEOUT_MS`, `OLLAMA_MAX_RETRIES`.
- Storage/data: `TWIGGY_DATA_DIR` and optional `SQLITE_PATH`. Supply `restaurants.json` and `dishes.json` as Render Secret Files (for example under `/etc/secrets`) and point `TWIGGY_DATA_DIR` there. Never commit fixture data or secrets.
- Verify `/health`, `/genie`, a `POST /api/eval/token`, and one non-mutating MCP call after deploy.

## Provider troubleshooting

A hosted chat response `502 {"error":"genie model unavailable"}` is intentionally generic. With host log access, inspect the structured `genie_turn` line (`outcome`, `provider`, `model`, `rounds`, `tools`) and the safe reason on the model failure warning. Confirm configured provider/model names and quota in the provider console. Do not log secrets, prompts, provider response bodies, or tokens while investigating.

Provider failover occurs only for configured providers on HTTP 429, HTTP 5xx, or timeout. A 400 invalid request is returned without switching providers. The eval-token endpoint is public and rate-limited; restarts clear in-memory rate-limit windows.

## Security and rollback

- Apply [SECURITY.md](SECURITY.md) checks before any release.
- Keep the `main` branch deployable; roll back by deploying the previous known-good commit in the host dashboard.
- The repository is uncommitted in this working tree. Commit only after reviewing `git status`, diffs, tests, and secret scans; never stage `.env`, local databases, fixtures, or reference repositories.
- No deployment is performed by the test or documentation commands in this repository.
