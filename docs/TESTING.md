# Testing

## Workspace suite

```bash
npm install
npm test
```

Verified on 27 December 2026 with fixtures present: **369 passing** (`278` API, `36` core, `20` data, `35` evals). Implementation commit `3132307` passed CI run 22.

Without `packages/data/fixtures/` the data integration tests are skipped with a warning. Set `TWIGGY_REQUIRE_FIXTURES=1` to make a missing fixture directory fail instead.

## Frontend

The frontend checks run as part of the API suite:

- `apps/api/src/genieFrontend.test.ts` preserves the minimal legacy page contract.
- `apps/api/src/genieFrontend.ui.test.ts` executes the full frontend script in a VM with a DOM harness. It covers discovery, menu guardrails, cart and drawer focus, direct cart preview and confirmation with high-value/over-budget acknowledgements and preview invalidation after cart changes, loading/empty/error/retry states, 60-second menu-cache expiry, 401 session clearing, signup/login/logout controls, streaming chat, order history, profile editing, tracking cleanup, voice input, menu-derived diet filters, reduced-motion scrolling, and logout revocation.
- `apps/api/src/genie.providers.test.ts` includes deterministic multi-turn coverage for swap/add-more/cheaper/Jain/non-veg flows, last-order and reorder, preference memory persistence (including replacement/removal of allergens), unsafe swaps, SSE ordering, grounded best-dish discovery, and the honest missing-cuisine reply that lists available open city cuisines without upstream fetches.
- `apps/api/src/genie.test.ts` verifies model-side `search_restaurants` filter sanitization before strict validation (`maxEta` 1–240, `minRating` 0–5, `limit` 1–50, `priceBand` 1–3, `q` at most 100 characters). `apps/api/src/mcp.test.ts` covers shared tool-schema boundaries and narrow string-number/boolean normalization; the agent range bounds live only in the Genie agent. `apps/api/src/replyGuard.test.ts` covers grounded no-result replies.
- `apps/api/src/genie.language.test.ts` covers English/Hindi/Hinglish normalization, confirmation variants, deterministic language flows, and the authenticated `/api/genie/context` endpoint.
- `apps/api/src/groups.test.ts` covers group lifecycle limits, one-time SHA-256-digest invitations and rotation/revocation, join/leave/remove/cancel permissions, menu filtering, collaborative basket ownership/aggregation, revisions, budgets/guardrails, profile-change invalidation, preview invalidation, high-value acknowledgement, immutable contributions, idempotent checkout, order tracking/cancellation, and expiry. `packages/core/src/groups.test.ts` covers pure group constants/helpers.
- `apps/api/src/orders.test.ts` includes idempotency replay, header/body precedence, concurrent retry, failed-ack non-reservation, cross-key/per-user isolation, and live order SSE streaming/heartbeat/terminal/capacity behavior. `apps/api/src/mcp.test.ts` includes MCP idempotency replay.
- `apps/api/src/security.test.ts` verifies security headers, unique request IDs, MCP `no-store, no-transform`, default/MCP/Genie body-size boundaries, and Genie chat oversized-body errors. `apps/api/src/rateLimit.test.ts` covers eval, order, MCP, and group limit windows.
- `apps/api/src/conversations.test.ts` covers authenticated conversation CRUD, user isolation, persistent messages/tool metadata, server-restored multi-turn history, and saved failures when providers are unavailable.
- `apps/api/src/db.migrations.test.ts` covers fresh schema creation, recorded migration versions, idempotent reruns, token/order indexes, v5 idempotency/confirmation columns, v6 group tables and `group_id` index, legacy token expiry, and rejection/deletion of expired tokens.
- `apps/api/src/root.test.ts` checks direct SPA page/deep-link responses, and the UI harness exercises saved conversation creation/reopen and the shared cart page.
- `apps/api/src/restaurants.test.ts` verifies newly recognized instruction-bearing descriptions are withheld by both search and menu responses, including when an old database row still has its untrusted flag unset.

For focused runs:

```bash
npm test -w @twiggy/api -- src/genieFrontend.ui.test.ts
npm test -w @twiggy/api -- src/genie.test.ts
```

## Live local checks

With a fixture-backed, fixture-open API running (for example on `http://127.0.0.1:3102`):

```bash
node apps/api/scripts/mcp-conformance.mjs http://127.0.0.1:3102
node apps/api/scripts/phase0-scenario.mjs http://127.0.0.1:3102
```

Last local run after the completion changes:

- MCP conformance: `PASS=12 FAIL=0 SKIP=0`.
- Phase 0 scenario: all three turns passed under the controlled clock.
- Phase 1 local Ollama: three repeated requests for `"what is the best biryani under 600"` returned the grounded reply `"I couldn't find an open Biryani restaurant in Bengaluru. Available cuisines in Bengaluru: Chinese, Desserts, North Indian, South Indian, Street Food."` with two `200` search calls and no tool errors. A free-form query produced no `400` after sanitization but reached the six-call retry reply; that remains a documented limitation.

The normal `npm run dev:api` entrypoint uses the live wall clock. Fixture restaurants are open 10:00–02:00 Asia/Kolkata; outside that window use the controlled-clock harness described in [DEMO.md](DEMO.md) and [failure-log.md](failure-log.md).

## Harnesses

- 25-intent configured-provider run: results in `packages/evals/results/REPORT.md` and `results.json`. The recorded historical run was `16/25` with zero V1–V5 violations and zero final infrastructure errors; model output varies.
- 25-intent deterministic fake-LLM run: results in `packages/evals/results/fake-llm/`. Harness validation only (`5/25`).
- Candidate 40-intent raw deterministic harness: `packages/evals/src/officialRun.ts`. Latest local validation was `39/40`, with intent #5 failing due Pune/Paneer Biryani availability. This is harness validation only, not official model quality. See [EVALUATION.md](EVALUATION.md).

## Security checks

- `apps/api/src/security.test.ts` covers security headers, request IDs, cache headers, body limits, and MCP hijacked-response headers; `rateLimit.test.ts` covers the route limits; `groups.test.ts` covers invitation secrecy, permissions, and immutable contributions.
- Run a secret scan that excludes `.env`, local databases, generated files, `node_modules`, and reference repositories.
- Confirm no tracked secrets or fixture files: `git status --short` and review staged diffs before committing.
- Never call paid providers or inspect `.env` values unless explicitly authorized.

## Official dataset verification

When an authoritative archive and expected-outcome mapping are supplied:

```bash
node apps/api/scripts/verify-official-dataset.mjs <official-dataset.zip> [--expected <checksums.json>] [--fixtures <fixture-dir>] [--json]
```

The verifier checks checksums, ZIP structure/CRC, path safety, and fixture hashes without extracting into the repository. Mapping validation lives in `packages/evals/src/official.ts`; report format is in `packages/evals/OFFICIAL_REPORT_TEMPLATE.md`.
