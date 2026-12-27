# Testing

## Workspace suite

```bash
npm install
npm test
```

Verified on 27 December 2026 with fixtures present: **320 passing** (`233` API, `32` core, `20` data, `35` evals).

Without `packages/data/fixtures/` the data integration tests are skipped with a warning. Set `TWIGGY_REQUIRE_FIXTURES=1` to make a missing fixture directory fail instead.

## Frontend

The frontend checks run as part of the API suite:

- `apps/api/src/genieFrontend.test.ts` preserves the minimal legacy page contract.
- `apps/api/src/genieFrontend.ui.test.ts` executes the full frontend script in a VM with a DOM harness. It covers discovery, menu guardrails, cart and drawer focus, direct cart preview and confirmation with high-value/over-budget acknowledgements and preview invalidation after cart changes, loading/empty/error/retry states, 60-second menu-cache expiry, 401 session clearing, signup/login/logout controls, streaming chat, order history, profile editing, tracking cleanup, voice input, menu-derived diet filters, reduced-motion scrolling, and logout revocation.
- `apps/api/src/genie.providers.test.ts` includes deterministic multi-turn coverage for swap/add-more/cheaper/Jain/non-veg flows, last-order and reorder, preference memory persistence (including replacement/removal of allergens), unsafe swaps, and SSE ordering.
- `apps/api/src/conversations.test.ts` covers authenticated conversation CRUD, user isolation, persistent messages/tool metadata, server-restored multi-turn history, and saved failures when providers are unavailable.
- `apps/api/src/db.migrations.test.ts` covers fresh schema creation, recorded migration versions, idempotent reruns, indexes, legacy token expiry, and rejection/deletion of expired tokens.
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

The normal `npm run dev:api` entrypoint uses the live wall clock. Fixture restaurants are open 10:00–02:00 Asia/Kolkata; outside that window use the controlled-clock harness described in [DEMO.md](DEMO.md) and [failure-log.md](failure-log.md).

## Harnesses

- 25-intent configured-provider run: results in `packages/evals/results/REPORT.md` and `results.json`. The recorded historical run was `16/25` with zero V1–V5 violations and zero final infrastructure errors; model output varies.
- 25-intent deterministic fake-LLM run: results in `packages/evals/results/fake-llm/`. Harness validation only (`5/25`).
- Candidate 40-intent raw deterministic harness: `packages/evals/src/officialRun.ts`. Latest local validation was `39/40`, with intent #5 failing due Pune/Paneer Biryani availability. This is harness validation only, not official model quality. See [EVALUATION.md](EVALUATION.md).

## Security checks

- Run a secret scan that excludes `.env`, local databases, generated files, `node_modules`, and reference repositories.
- Confirm no tracked secrets or fixture files: `git status --short` and review staged diffs before committing.
- Never call paid providers or inspect `.env` values unless explicitly authorized.

## Official dataset verification

When an authoritative archive and expected-outcome mapping are supplied:

```bash
node apps/api/scripts/verify-official-dataset.mjs <official-dataset.zip> [--expected <checksums.json>] [--fixtures <fixture-dir>] [--json]
```

The verifier checks checksums, ZIP structure/CRC, path safety, and fixture hashes without extracting into the repository. Mapping validation lives in `packages/evals/src/official.ts`; report format is in `packages/evals/OFFICIAL_REPORT_TEMPLATE.md`.
