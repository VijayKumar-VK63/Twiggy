# Twiggy Genie

Twiggy Genie is a food ordering MCP server and web agent (Genie) built for the Twiggy take-home. All tools are free or open source.

## Status

| Stage | Name | Status |
| --- | --- | --- |
| 0 | Setup | Done |
| 1 | Dataset loader and validator | Done |
| 2 | Auth, profile, eval token | Not started |
| 3 | Commerce API | Not started |
| 4 | Guardrail engine | Not started |
| 5 | MCP server and confirmation | Not started |
| 6 | Genie agent | Not started |
| 7 | Evals | Not started |
| 8 | Hardening and deployment | Not started |

## Setup

Requires Node 22 or newer. Run `npm install`, `npm test`, and `npm run dev:api`. The API listens on port 3000, and `GET /health` returns `{"ok":true}`.

## Environment variables

- `LLM_PROVIDER`: Selects the LLM provider used by the agent.
- `LLM_API_KEY`: API key for the configured LLM provider.
- `SESSION_SECRET`: Secret used to sign sessions.

Real values go in a local `.env` file, which is not committed.

## Tests

- `npm test` runs every workspace's test suite.
- The data integration tests need the dataset in `packages/data/fixtures/`, which is not committed. Without it, six integration tests are skipped with a warning. This is expected on CI.
- Set `TWIGGY_REQUIRE_FIXTURES=1` before `npm test` to make a missing dataset fail instead.

## Dataset

The restaurant and dish files come with the challenge brief and go in `packages/data/fixtures/`. They are excluded from version control until their redistribution terms are confirmed.

## Test logins

Test tokens are created with POST /api/eval/token. Documented in Stage 2.

## Eval token

To be documented in Stage 2.

## Evaluation results

To be added after the Stage 7 eval run.

## Limitations

To be completed before submission.

## AI usage log

| Date | Tool and model | Task | Accepted | Rejected or changed |
| --- | --- | --- | --- | --- |
| 23 Dec | OpenCode, DeepSeek v4.1 Flash (free) | Stage 0 setup | Monorepo scaffold, CI workflow | Audit auto-fix (not run) |
| 23 Dec | OpenCode, same | Stage 1 loader | Loader, types, tests | Fixture edits (reverted) |
| 24 Dec | OpenCode, same | CI fix | Skip logic for missing fixtures | None |
