# Twiggy Genie

Twiggy Genie is a food ordering MCP server and web agent (Genie) built for the Twiggy take-home. All tools are free or open source.

## Status

| Stage | Name | Status |
| --- | --- | --- |
| 0 | Setup | Done |
| 1 | Dataset loader and validator | Done |
| 2 | Auth, profile, eval token | In progress |
| 3 | Commerce API | Not started |
| 4 | Guardrail engine | Not started |
| 5 | MCP server and confirmation | Not started |
| 6 | Genie agent | Not started |
| 7 | Evals | Not started |
| 8 | Hardening and deployment | Not started |

## Setup

Requires Node 22 or newer. Run `npm install`, `npm test`, and `npm run dev:api`. The API listens on port 3000, and `GET /health` returns `{"ok":true}`.

If data/twiggy.db exists from an earlier version, delete it. The schema changed in Stage 2 part 2.

## Environment variables

- `LLM_PROVIDER`: Selects the LLM provider used by the agent.
- `LLM_API_KEY`: API key for the configured LLM provider.

Real values go in a local `.env` file, which is not committed. LLM_PROVIDER and LLM_API_KEY are used from Stage 6; the API does not read them yet.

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

## Evaluation results

To be added after the Stage 7 eval run.

## Limitations

- Bearer tokens do not expire.
- The eval token endpoint is public and creates a user on every call. This is intentional for the automated tests.
- Addresses are stored as text and are not geocoded. Every user's coordinates are the centre of their city.
- node:sqlite is experimental on Node 22 and prints a warning.
- There is no password reset, email verification, or rate limiting.
- SQLite runs in one process. It is suitable for the demo, not for production.
- Signup returns 409 for a registered email. This reveals which emails have accounts. It is required by the brief's duplicate handling and is accepted as a trade-off.
- Each login creates a new token, and old tokens are never removed. Acceptable for the demo.

## AI usage log

| Date | Tool and model | Task | Accepted | Rejected or changed |
| --- | --- | --- | --- | --- |
| 23 Dec | OpenCode, DeepSeek v4.1 Flash (free) | Stage 0 setup | Monorepo scaffold, CI workflow | Audit auto-fix (not run) |
| 23 Dec | OpenCode, same | Stage 1 loader | Loader, types, tests | Fixture edits (reverted) |
| 24 Dec | OpenCode, same | CI fix | Skip logic for missing fixtures | None |
| 24 Dec | OpenCode, DeepSeek v4.1 Flash (free) | Stage 2 part 1: eval token and bearer auth | Eval token route, auth helpers, tests, Ajv strict mode | None recorded |
| 24 Dec | OpenCode, same | Stage 2 part 2: signup, login, profile | Signup, login, profile routes, scrypt hashing, auth and profile tests | Curl bodies moved to temp JSON files because PowerShell mangled inline quotes (tooling only, no code change) |
