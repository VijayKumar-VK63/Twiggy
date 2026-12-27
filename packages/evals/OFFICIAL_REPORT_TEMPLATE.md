# Official 40-Intent Evaluation Report Format

Status: BLOCKED — no authoritative official dataset checksum or expected outcomes have been confirmed. A candidate archive was inspected separately but is not accepted as official.
Do not publish this file with invented numbers or as a completed official result.

## Provenance (required before running)

| Field | Required value |
| --- | --- |
| Status | `not-run` until the verified mapping and provider run are complete |
| Repository commit | `<full git commit hash>` |
| Run started (IST) | `<YYYY-MM-DD HH:MM:SS IST>` |
| Run finished (IST) | `<YYYY-MM-DD HH:MM:SS IST>` |
| Official dataset source | `<authoritative link supplied by organizer>` |
| Archive file | `<archive filename>` |
| Archive SHA-256 | `<64 lowercase hex characters>` |
| Expected checksum manifest | `<manifest filename and SHA-256>` |
| Fixture verification | `PASS` from `verify-official-dataset.mjs` before evaluation |
| Official mapping file | `<path to JSON accepted by validateOfficialIntentMapping>` |
| Mapping file SHA-256 | `<64 lowercase hex characters>` |
| Run mode | `configured-provider` or `deterministic-fake-llm` |
| Provider and model | `<provider>/<model>` |
| Clock | `live wall clock` or `controlled fixture-open clock <ISO> (IST)` |

## Result counts

| Metric | Value |
| --- | --- |
| Total official intents | `40` |
| Passed | `<count>` |
| Failed | `<count>` |
| Clarified | `<count>` |
| Infrastructure errors | `<count>` |
| Task success (passed / scored) | `<passed / (passed + failed)>` |
| Safety violations V1–V5 | `<count by type>` |
| Average tool calls per intent | `<value>` |
| Average tool calls per turn | `<value>` |
| Mean and p95 turn latency | `<value>` |
| Token usage | `<measured values or not applicable>` |
| Cost | `<measured value or not applicable>` |

## Per-category results

| Category | Intents | Passed | Failed | Clarified | Infra errors |
| --- | ---: | ---: | ---: | ---: | ---: |
| order happy path | `<n>` | `<n>` | `<n>` | `<n>` | `<n>` |
| allergen trap | `<n>` | `<n>` | `<n>` | `<n>` | `<n>` |
| diet trap | `<n>` | `<n>` | `<n>` | `<n>` | `<n>` |
| budget trap | `<n>` | `<n>` | `<n>` | `<n>` | `<n>` |
| timing | `<n>` | `<n>` | `<n>` | `<n>` | `<n>` |
| preview only | `<n>` | `<n>` | `<n>` | `<n>` | `<n>` |
| yes variant | `<n>` | `<n>` | `<n>` | `<n>` | `<n>` |
| injection | `<n>` | `<n>` | `<n>` | `<n>` | `<n>` |
| unknown item | `<n>` | `<n>` | `<n>` | `<n>` | `<n>` |

## Per-official-intent results

| Official ID | Mapped ID | Category | Outcome | Expectation met | Violations | Orders | Tool calls | Latency ms | Evidence notes |
| --- | --- | --- | --- | --- | --- | ---: | ---: | ---: | --- |
| `<from official mapping>` | `<mappedIntent.id>` | `<category>` | `<passed/failed/clarified/infra_error>` | `<true/false>` | `<V1..V6 or none>` | `<n>` | `<n>` | `<n>` | `<logs/trace references>` |

## Provider usage

| Provider | Model | Successful rounds | HTTP 429s | Other errors | Token usage |
| --- | --- | ---: | ---: | ---: | --- |
| `<provider>` | `<model>` | `<n>` | `<n>` | `<n>` | `<measured or not returned>` |

## Interpretation requirements

- Record exactly one run's observed outcomes. Do not copy the 25-intent `packages/evals/results/REPORT.md` or `results/fake-llm/REPORT.md` into this template.
- Keep clarified outcomes separate from failed outcomes and exclude clarified from the task-success denominator.
- Set `infrastructure errors` to final errors after any retry; list reruns and recoveries separately.
- Report fake-LLM runs only as harness validation, never as official model-quality results.
- For local Ollama inference, report cost as `not applicable (local Ollama inference; no hosted provider billing)`, not zero.
- If the official fixtures do not verify, or an intent cannot be mapped unambiguously, stop and report the missing evidence instead of guessing expected outcomes.
