# Security

This document states the security properties, controls, and known limitations of the Twiggy Genie take-home implementation. It is a design and verification reference, not a production security certification.

## Secrets and configuration

- Real provider credentials belong only in local `.env` (gitignored) or the host's secret settings. `.env.example` contains names and placeholders only.
- Never commit, log, paste into chat, or write provider keys, bearer tokens, passwords, or secret settings into documentation or test fixtures.
- Supported providers are configuration-selected `gemini`, `groq`, or keyless local `ollama`. Provider selection does not silently switch to a different provider unless an explicit `LLM_PROVIDERS` failover chain is configured.
- Provider errors expose only safe reasons and status information. Route logs use the structured `genie_turn` event without message text, tokens, keys, or tool argument values.
- The reply guard compares currency amounts in a model reply with the current cart, line prices, and profile budget. A mismatch replaces the reply with a server-generated cart summary and logs only the mismatch count.

## Authentication and sessions

- Bearer tokens are random values; only their SHA-256 hashes are stored in SQLite.
- Each token carries a 30-day expiry (`tokens.expires_at`). Expired tokens are rejected with `401 {"error":"unauthorized"}`.
- Passwords are stored as salted `scrypt` hashes. Login uses a constant dummy hash path for unknown accounts to reduce timing differences.
- `POST /api/auth/logout` requires a valid bearer token and deletes that token's hash, revoking only the current session; other sessions for the same user remain valid until they expire or are revoked.
- The browser stores the token in `sessionStorage` only, clears it on `401`, and sends it only in the `Authorization` header to same-origin API routes. The frontend supports signup/login forms and Disconnect calls logout before clearing local state.
- The eval-token endpoint is intentionally public for automated tests and creates a fresh user per call; it is rate limited.

Known authentication limitations:

- Tokens remain valid until their 30-day expiry or explicit logout; a stolen token can be used during that window. There is no server-side token rotation or session list UI.
- There is no password reset, email verification, account lockout, or multi-factor authentication.
- Signup returns `409` for an existing email, which reveals account existence; this is an accepted take-home trade-off.
- Rate limits are fixed-window counters kept in process memory per route and client IP. They reset on restart and are not shared across instances.
- The eval token endpoint has no user-facing cap beyond its per-IP rate limit.

## Authorization and tenant isolation

- Every profile, cart, confirmation, order, and order-history query is scoped to the authenticated user's id.
- Saved Genie conversations and their messages are owner-scoped on every list/read/rename/delete/chat route; a foreign conversation ID returns `404` without exposing its content.
- Tracking or cancelling another user's order returns `404 {"error":"order not found"}`.
- MCP uses the same bearer authentication as the HTTP API and calls the same route handlers, so it inherits the same authorization checks.
- Preview confirmations are single-use, expire after five minutes, are bound to the user, cart hash, and total, and cannot be replayed after placement or consumption.

## Input validation and guardrails

- Fastify/Ajv schemas validate bodies and query parameters with type coercion disabled and unknown properties rejected. String lengths and numeric ranges are bounded.
- Prompt text is limited to 2000 characters. Saved conversations load history from the authenticated server-side thread; legacy chat requests without `conversationId` may still supply up to 20 bounded user/assistant messages.
- Diet, Jain, allergen, budget, cart single-restaurant, open-hours, high-value acknowledgement, and confirmation rules are implemented in `packages/core` and enforced by API routes, never only by model prompts.
- The Genie agent executes only the allowlisted ten MCP tool contracts and never lets restaurant or menu text trigger tools or alter constraints.
- Restaurant descriptions containing instruction-like content, including directions to deceive users about availability, are withheld from search and menu responses; all server-derived text is rendered in the browser with `textContent`.
- Orders above 2000 rupees require `acknowledgeHighValue: true`. The deterministic Genie flow requires a preview, an explicit plain `yes`, and a second `yes` after a high-value warning before placement.
- Confirmation failures such as acknowledgement errors do not consume the confirmation.
- Genie loads only the authenticated user's last five orders and profile for context. Explicit profile-memory commands update only `city`, `diet`, `allergens`, and `budget`; the server-side guardrails still re-check every cart, preview, and place call after a preference change.
- The reply guard allows historical `₹` amounts only from the same user's recent orders, preventing last-order replies from being overwritten while still rejecting fabricated cart amounts.

Known validation limitations:

- Allergen and Jain checks depend on dataset fields; ingredient-level verification is unavailable.
- The model provider can still return imperfect or unsafe text. Server-side guardrails, the preview gate, and the reply guard are the hard controls; in deterministic/Ollama mode, recognised commerce intents bypass the model entirely.

## Data and storage

- SQLite is local, single-process storage intended for the demo. It is not suitable for multi-instance production use.
- The database file and `.env` are gitignored. Dataset fixtures are not committed until redistribution terms are confirmed.
- The API stores profile text and order snapshots. Addresses are stored as text and are not geocoded; coordinates use city centres.
- No payment data is collected or stored.
- Provider responses and model reasoning are not persisted. Saved conversations persist user text, guarded assistant replies, and bounded tool name/status metadata; full provider payloads, tool arguments, secrets, and model reasoning are excluded.

## Browser and transport

- The frontend is vanilla HTML, CSS, and JavaScript with no framework, CDN, or external runtime dependency.
- Frontend source avoids `innerHTML`, `localStorage`, and `https://` URLs; server-derived text is assigned with `textContent`.
- The UI supports direct SPA routes, browser back/forward navigation, protected `/app/*` views, reduced motion, keyboard focus, a skip link, and session-ended redirects. Backend bearer checks remain authoritative.
- Local development uses HTTP. Deployed traffic should be served over HTTPS by the hosting platform.
- The API does not configure custom security headers or a CORS allowlist; the frontend and API are intended to be served same-origin.

## Dependency and deployment hygiene

- Dependencies are installed from the committed lockfile; `npm test` is the primary regression check.
- CI runs `npm ci` and `npm test` on Node 22 for pushes and pull requests.
- Production configuration is environment-driven. Render secret files provide dataset JSON; host secrets provide provider credentials. Do not put secrets in committed files or logs.
- If hosted Genie returns `502 {"error":"genie model unavailable"}`, inspect host logs for safe reason fields and confirm provider quota/configuration through the provider console. Do not add secret logging or weaken confirmation/guardrail logic as a workaround.

## Verification checklist

Run before release:

1. `npm test` — all workspace unit/integration/UI tests.
2. `node apps/api/scripts/mcp-conformance.mjs http://localhost:3000` — MCP auth, schema, guardrail, and order checks against a fixture-backed API.
3. `node apps/api/scripts/phase0-scenario.mjs http://localhost:3000` — controlled-clock three-turn order scenario.
4. A secret scan that excludes `.env`, generated databases, `node_modules`, and reference repositories. Confirm no real keys or tokens are tracked.
5. `git status` and `git diff --cached` review before any commit; never stage `.env` or fixture data.

## Residual risks

- No independent penetration test or hosted-provider security review has been performed.
- In-memory preview state and rate limits disappear on restart and are not shared across processes.
- Live model behavior depends on provider availability and quota; deterministic local evaluation is not evidence of hosted model quality.
- The official 40-intent archive has no authoritative checksum or expected-outcome mapping; related evidence is limited to honest local harness validation.
