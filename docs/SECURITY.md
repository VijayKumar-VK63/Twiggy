# Security

This document states the security properties, controls, and known limitations of the Twiggy Genie take-home implementation. It is a design and verification reference, not a production security certification.

## Secrets and configuration

- Real provider credentials belong only in local `.env` (gitignored) or the host's secret settings. `.env.example` contains names and placeholders only.
- Never commit, log, paste into chat, or write provider keys, bearer tokens, passwords, or secret settings into documentation or test fixtures.
- Supported providers are configuration-selected `gemini`, `groq`, or keyless local `ollama`. Provider selection does not silently switch to a different provider unless an explicit `LLM_PROVIDERS` failover chain is configured.
- Provider errors expose only safe reasons and status information. Route logs use the structured `genie_turn` event without message text, tokens, keys, or tool argument values.
- The reply guard compares currency amounts in a model reply with the current cart, line prices, profile budget, and the same user's recent-order historical totals/line prices. A mismatch replaces the reply with a server-generated cart summary and logs only the mismatch count.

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
- Rate limits are fixed-window counters kept in process memory per route and client IP: 20 eval tokens, 5 signups, 10 logins, 30 Genie chat turns, 60 order placements, 60 group creates, 60 group joins, and 120 MCP requests per minute. They reset on restart and are not shared across instances.
- The eval token endpoint has no user-facing cap beyond its per-IP rate limit.

## Authorization and tenant isolation

- Every profile, cart, confirmation, order, and order-history query is scoped to the authenticated user's id.
- Saved Genie conversations and their messages are owner-scoped on every list/read/rename/delete/chat route; a foreign conversation ID returns `404` without exposing its content.
- Tracking or cancelling another user's order returns `404 {"error":"order not found"}`.
- MCP uses the same bearer authentication as the HTTP API and calls the same route handlers, so it inherits the same authorization checks.
- Preview confirmations are single-use, expire after five minutes, are bound to the user, cart hash, and total, and cannot be replayed after placement or consumption.
- Group routes require an active membership; nonmembers get `404` for group reads and `403`/`404` for host-only actions as appropriate. Only hosts can issue/revoke invitations, remove members, preview/checkout, or cancel a group order. Group snapshots omit emails and addresses and show `Host` or `Member <id prefix>` display names. Invitation tokens are random 256-bit values returned once; only their SHA-256 digest is stored, and new invitations revoke earlier active ones. A removed participant cannot rejoin. Group orders store immutable per-member contribution rows and are visible only to active group members.
- Order idempotency keys are user-scoped with a partial unique index. A same-user replay returns the existing order with `idempotent: true`; a group key reused across a different group returns `409` without creating a second order. Idempotency keys are not accepted from other users or exposed in order listings.

## Input validation and guardrails

- Fastify/Ajv schemas validate bodies and query parameters with type coercion disabled and unknown properties rejected. String lengths and numeric ranges are bounded.
- Prompt text is limited to 2000 characters. Saved conversations load history from the authenticated server-side thread; legacy chat requests without `conversationId` may still supply up to 20 bounded user/assistant messages.
- Diet, Jain, allergen, budget, cart single-restaurant, open-hours, high-value acknowledgement, confirmation, and group basket rules are implemented in `packages/core` and enforced by API routes, never only by model prompts. Group adds/increases enforce the caller's current profile, saved per-member budget, and group budget; checkout re-evaluates every active member's current profile and budget against the preview snapshot.
- JSON bodies are limited to 16 KiB by default and `/mcp`; Genie chat endpoints allow 64 KiB. Oversized requests return `413`, malformed JSON `400`, and unsupported media types `415`.
- Group creation is capped at three open groups per host, 10 active members, 20 basket lines per member, 50 lines per group, and quantity 10 per line. Group and invitation lifetimes are 24 hours; basket previews and checkouts require a single-use five-minute confirmation bound to the group revision and canonical snapshot hash.
- The Genie agent executes only the allowlisted ten MCP tool contracts and never lets restaurant or menu text trigger tools or alter constraints. Model-generated `search_restaurants` arguments are bounded before strict validation (`maxEta` 1–240 minutes, `minRating` 0–5, `limit` 1–50, `priceBand` 1–3, `q` at most 100 characters), while direct MCP input remains strictly rejected when out of range. Adjustment logs contain only the tool name and adjusted field names, never argument values; invalid-argument logs contain only tool name and issue count.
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
- The API stores profile text and order snapshots. Addresses are stored as text and are not geocoded; coordinates use city centres. Version 5 adds confirmation/idempotency linkage on orders; version 6 adds group sessions, memberships, digest-only invitations, baskets, confirmations, and per-member contributions. A database trigger rejects `UPDATE` on `group_order_contributions`.
- No payment data is collected or stored.
- Provider responses and model reasoning are not persisted. Saved conversations persist user text, guarded assistant replies, and bounded tool name/status metadata; full provider payloads, tool arguments, secrets, and model reasoning are excluded.

## Browser and transport

- The frontend is vanilla HTML, CSS, and JavaScript with no framework, CDN, or external runtime dependency.
- Frontend source avoids `innerHTML`, `localStorage`, and `https://` URLs; server-derived text is assigned with `textContent`.
- The UI supports direct SPA routes, browser back/forward navigation, protected `/app/*` views, reduced motion, keyboard focus, a skip link, and session-ended redirects. Backend bearer checks remain authoritative.
- Local development uses HTTP. Deployed traffic should be served over HTTPS by the hosting platform.
- Every response carries `X-Request-Id`, `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: strict-origin-when-cross-origin`, `Permissions-Policy`, `Strict-Transport-Security`, and a same-origin CSP without external script sources or framing. API and MCP responses set `Cache-Control: no-store`; hijacked MCP responses explicitly force `no-store, no-transform`.
- No CORS allowlist is configured; the frontend and API are intended to be served same-origin. The CSP allows inline styles for the static frontend but no inline scripts or third-party origins.
- Order and Genie chat SSE streams set `Cache-Control: no-cache, no-transform` and `X-Accel-Buffering: no`; order streams authenticate before opening, cap concurrent connections, and release slots on disconnect or terminal status.

## Dependency and deployment hygiene

- Dependencies are installed from the committed lockfile; `npm test` is the primary regression check.
- CI runs `npm ci` and `npm test` on Node 22 for pushes and pull requests.
- Production configuration is environment-driven. Render secret files provide dataset JSON; host secrets provide provider credentials. Do not put secrets in committed files or logs.
- If hosted Genie returns `502 {"error":"genie model unavailable"}`, inspect host logs for safe reason fields and confirm provider quota/configuration through the provider console. Do not add secret logging or weaken confirmation/guardrail logic as a workaround.

## Verification checklist

Run before release:

1. `npm test` — all workspace unit/integration/UI tests, including `security.test.ts`, order idempotency/streaming tests, rate-limit tests, and group ordering tests.
2. `node apps/api/scripts/mcp-conformance.mjs http://localhost:3000` — MCP auth, schema, guardrail, and order checks against a fixture-backed API.
3. `node apps/api/scripts/phase0-scenario.mjs http://localhost:3000` — controlled-clock three-turn order scenario.
4. A secret scan that excludes `.env`, generated databases, `node_modules`, and reference repositories. Confirm no real keys or tokens are tracked.
5. `git status` and `git diff --cached` review before any commit; never stage `.env` or fixture data.

## Residual risks

- No independent penetration test or hosted-provider security review has been performed.
- In-memory preview state, order-stream capacity counters, and rate limits disappear on restart and are not shared across processes. Group ordering is HTTP-only; there are no group MCP tools, group SSE stream, or payment flow for group orders.
- Live model behavior depends on provider availability and quota; deterministic local evaluation is not evidence of hosted model quality.
- The official 40-intent archive has no authoritative checksum or expected-outcome mapping; related evidence is limited to honest local harness validation.
