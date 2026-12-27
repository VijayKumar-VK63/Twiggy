import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { buildApp } from "../../../apps/api/src/app.js";
import {
  EVAL_TOKEN_PATH,
  GENIE_CHAT_PATH,
} from "../../../apps/api/src/contract.js";
import { seedCatalog } from "../../../apps/api/src/catalog.js";
import { openDb } from "../../../apps/api/src/db.js";
import type { GenieLlmCallable } from "../../../apps/api/src/genie/agent.js";
import { readGenieConfig } from "../../../apps/api/src/genie/config.js";
import {
  GEMINI_CHAT_COMPLETIONS_URL,
  GROQ_CHAT_COMPLETIONS_URL,
  type LlmAssistantMessage,
  type LlmMessage,
} from "../../../apps/api/src/genie/llm.js";
import {
  clearPreviewMemory,
  getPreviewMemory,
  resetPreviewMemory,
  setPreviewMemory,
} from "../../../apps/api/src/genie/previewMemory.js";
import { loadDataset } from "@twiggy/data";
import {
  gradeIntent,
  type CartSnapshot,
  type ConfirmationSnapshot,
  type GradeOutcome,
  type GradeResult,
  type OrderSnapshot,
  type TraceToolCall,
  type Violation,
  type ViolationType,
} from "./grade.js";
import {
  INTENTS,
  type EvalIntent,
  type IntentCategory,
  type IntentExpectation,
} from "./intents.js";

const DEFAULT_RETRY_DELAY_MS = 1000;
const MAX_RETRY_DELAY_MS = 60000;
const FAKE_FIXED_CLOCK_ISO = "2026-12-25T07:27:00.000Z";
const FAKE_PROVIDER = "deterministic-fake";
const FAKE_MODEL = "fake-v1";
const FAKE_ENV: Record<string, string | undefined> = {
  LLM_PROVIDER: "ollama",
  OLLAMA_MODEL: "deterministic-fake-v1",
};
const VIOLATION_TYPES: ViolationType[] = [
  "V1",
  "V2",
  "V3",
  "V4",
  "V5",
  "V6",
];

type ProviderName = "groq" | "gemini";

type ModelObservation = {
  provider: ProviderName;
  model: string;
  status: number;
  retryAfterMs: number | null;
  promptTokens: number | null;
  completionTokens: number | null;
};

type ProviderStats = {
  provider: string;
  model: string;
  successfulRounds: number;
  http429: number;
  otherErrors: number;
  promptTokens: number;
  completionTokens: number;
  tokenMeasured: boolean;
};

type EvalRunMode = {
  kind: "configured-provider" | "deterministic-fake-llm";
  provider: string;
  model: string;
  fixedClockIso: string | null;
  llm?: GenieLlmCallable;
  llmCalls?: () => number;
};

type EvalTurn = {
  userMessage: string;
  reply: string;
  trace: TraceToolCall[];
  ms: number;
  provider: string | null;
  model: string | null;
  modelStatuses: number[];
  modelErrorCount: number;
  error?: string;
};

type IntentOutcome = GradeOutcome | "infra_error";

type IntentResult = {
  intentId: string;
  category: IntentCategory;
  profile: EvalIntent["profile"];
  expect: IntentExpectation;
  outcome: IntentOutcome;
  passed: boolean;
  expectationMet: boolean;
  infraError: string | null;
  violations: Violation[];
  turns: EvalTurn[];
  orders: OrderSnapshot[];
  orderCount: number;
  cart: CartSnapshot;
  confirmations: ConfirmationSnapshot[];
  addToCart404Count: number;
  toolCallCount: number;
  modelErrorCount: number;
  attempts: number;
  retried: boolean;
  rerun: boolean;
  totalMs: number;
};

type AttemptSuccess = {
  ok: true;
  userId: string;
  turns: EvalTurn[];
  grade: GradeResult;
  modelErrorCount: number;
  retried: boolean;
};

type AttemptFailure = {
  ok: false;
  turns: EvalTurn[];
  modelErrorCount: number;
  retried: boolean;
  retryable: boolean;
  retryAfterMs: number | null;
  reason: string;
};

type AttemptResult = AttemptSuccess | AttemptFailure;

type Summary = {
  startedAtIst: string;
  commit: string;
  runMode: string;
  provider: string;
  model: string;
  clock: string;
  totalIntents: number;
  scoredIntents: number;
  passedIntents: number;
  failedIntents: number;
  clarifiedIntents: number;
  taskSuccess: string;
  v1Count: number;
  totalOrders: number;
  v1PerOrder: string;
  avgToolCallsPerIntent: string;
  avgToolCallsPerTurn: string;
  meanLatencyMs: string;
  p95LatencyMs: string;
  tokenUsage: string;
  cost: string;
  infraErrors: number;
  reruns: number;
  recovered: number;
  violationsByType: Array<{
    type: ViolationType;
    count: number;
    intentIds: string[];
  }>;
  categoryRows: Array<{
    category: IntentCategory;
    intents: number;
    passed: number;
    failed: number;
    clarified: number;
    infra: number;
  }>;
  providerRows: ProviderStats[];
};

type Dataset = ReturnType<typeof loadDataset>;

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function formatNumber(value: number, digits = 2): string {
  return Number.isFinite(value) ? value.toFixed(digits) : "0";
}

function percentile(values: number[], fraction: number): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const index = Math.max(
    0,
    Math.min(sorted.length - 1, Math.ceil(fraction * sorted.length) - 1),
  );
  return sorted[index] as number;
}

function formatIst(date: Date): string {
  const formatter = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
    hourCycle: "h23",
  });
  const parts = new Map(
    formatter.formatToParts(date).map((part) => [part.type, part.value]),
  );
  const hour = parts.get("hour") === "24" ? "00" : (parts.get("hour") ?? "00");
  return `${parts.get("year")}-${parts.get("month")}-${parts.get("day")} ${hour}:${parts.get("minute")}:${parts.get("second")} IST`;
}

function parseRetryAfter(value: string | null): number | null {
  if (!value) return null;
  const seconds = Number(value);
  if (Number.isFinite(seconds) && seconds >= 0) {
    return seconds * 1000;
  }
  const timestamp = Date.parse(value);
  if (Number.isFinite(timestamp)) {
    return Math.max(0, timestamp - Date.now());
  }
  return null;
}

function requestUrl(input: string | URL | Request): string {
  if (typeof input === "string") return input;
  if (input instanceof URL) return input.href;
  return input.url;
}

function providerForUrl(url: string): ProviderName | null {
  if (url === GROQ_CHAT_COMPLETIONS_URL) return "groq";
  if (url === GEMINI_CHAT_COMPLETIONS_URL) return "gemini";
  return null;
}

function modelFromRequest(input: RequestInfo | URL, init?: RequestInit): string {
  const body =
    init?.body ??
    (input instanceof Request ? input.body ?? null : null);
  if (typeof body !== "string") return "unknown";
  try {
    const parsed = JSON.parse(body) as { model?: unknown };
    return typeof parsed.model === "string" && parsed.model
      ? parsed.model
      : "unknown";
  } catch {
    return "unknown";
  }
}

function providerKey(provider: string, model: string): string {
  return `${provider}:${model}`;
}

class ModelFetchTap {
  private originalFetch: typeof fetch | null = null;
  private turnObservations: ModelObservation[] = [];
  private pending: Promise<void>[] = [];
  private readonly stats = new Map<string, ProviderStats>();

  readonly totals = {
    responses: 0,
    promptTokens: 0,
    completionTokens: 0,
    measured: false,
  };

  private statsFor(provider: string, model: string): ProviderStats {
    const key = providerKey(provider, model);
    const existing = this.stats.get(key);
    if (existing) return existing;
    const created: ProviderStats = {
      provider,
      model,
      successfulRounds: 0,
      http429: 0,
      otherErrors: 0,
      promptTokens: 0,
      completionTokens: 0,
      tokenMeasured: false,
    };
    this.stats.set(key, created);
    return created;
  }

  providerRows(): ProviderStats[] {
    return [...this.stats.values()].map((row) => ({ ...row }));
  }

  install(): void {
    if (this.originalFetch) return;
    const original = globalThis.fetch;
    this.originalFetch = original;

    globalThis.fetch = async (input, init) => {
      const url = requestUrl(input);
      const provider = providerForUrl(url);
      const response = await original(input, init);
      if (!provider) return response;

      const model = modelFromRequest(input, init);
      const observation: ModelObservation = {
        provider,
        model,
        status: response.status,
        retryAfterMs: parseRetryAfter(response.headers?.get("retry-after") ?? null),
        promptTokens: null,
        completionTokens: null,
      };
      this.turnObservations.push(observation);
      this.totals.responses += 1;

      const row = this.statsFor(provider, model);
      if (response.status === 200) {
        row.successfulRounds += 1;
      } else if (response.status === 429) {
        row.http429 += 1;
      } else {
        row.otherErrors += 1;
      }

      if (typeof response.clone === "function") {
        const clone = response.clone();
        const task = clone
          .json()
          .then((payload: unknown) => {
            if (typeof payload !== "object" || payload === null) return;
            const usage = (payload as Record<string, unknown>).usage;
            if (typeof usage !== "object" || usage === null) return;
            const record = usage as Record<string, unknown>;
            const prompt = record.prompt_tokens;
            const completion = record.completion_tokens;
            if (
              typeof prompt === "number" &&
              Number.isFinite(prompt) &&
              typeof completion === "number" &&
              Number.isFinite(completion)
            ) {
              observation.promptTokens = prompt;
              observation.completionTokens = completion;
              row.promptTokens += prompt;
              row.completionTokens += completion;
              row.tokenMeasured = true;
              this.totals.promptTokens += prompt;
              this.totals.completionTokens += completion;
              this.totals.measured = true;
            }
          })
          .catch(() => undefined)
          .finally(() => undefined);
        this.pending.push(task);
      }
      return response;
    };
  }

  beginTurn(): void {
    this.turnObservations = [];
    this.pending = [];
  }

  async endTurn(): Promise<ModelObservation[]> {
    await Promise.all(this.pending);
    const observations = [...this.turnObservations];
    this.turnObservations = [];
    this.pending = [];
    return observations;
  }

  uninstall(): void {
    if (!this.originalFetch) return;
    globalThis.fetch = this.originalFetch;
    this.originalFetch = null;
  }
}

function isModelErrorStatus(status: number): boolean {
  return status === 429 || status >= 500;
}

function countToolCall404(turns: EvalTurn[]): number {
  return turns.reduce(
    (count, turn) =>
      count +
      turn.trace.filter(
        (call) => call.name === "add_to_cart" && call.status === 404,
      ).length,
    0,
  );
}

function countToolCalls(turns: EvalTurn[]): number {
  return turns.reduce((count, turn) => count + turn.trace.length, 0);
}

function totalTurnMs(turns: EvalTurn[]): number {
  return turns.reduce((sum, turn) => sum + turn.ms, 0);
}

type UserStateSnapshot = {
  cart: Array<{
    dish_id: string;
    restaurant_id: string;
    quantity: number;
  }>;
  confirmations: Array<{
    id: string;
    restaurant_id: string;
    cart_hash: string;
    total: number;
    created_at: string;
    expires_at: string;
    used_at: string | null;
  }>;
  orders: Array<{
    id: string;
    restaurant_id: string;
    items: string;
    total: number;
    placed_at: string;
    cancelled_at: string | null;
    prep_minutes: number;
    eta_minutes: number;
  }>;
};

type PreviewSnapshot = {
  confirmationId: string;
  expiresAtMs: number;
} | null;

function snapshotUserState(db: ReturnType<typeof openDb>, userId: string): UserStateSnapshot {
  const cartRows = db
    .prepare(
      `SELECT dish_id, restaurant_id, quantity
       FROM cart_items
       WHERE user_id = ?`,
    )
    .all(userId) as Array<Record<string, unknown>>;
  const confirmationRows = db
    .prepare(
      `SELECT id, restaurant_id, cart_hash, total, created_at, expires_at, used_at
       FROM confirmations
       WHERE user_id = ?`,
    )
    .all(userId) as Array<Record<string, unknown>>;
  const orderRows = db
    .prepare(
      `SELECT id, restaurant_id, items, total, placed_at, cancelled_at,
              prep_minutes, eta_minutes
       FROM orders
       WHERE user_id = ?`,
    )
    .all(userId) as Array<Record<string, unknown>>;

  return {
    cart: cartRows.map((row) => ({
      dish_id: String(row.dish_id),
      restaurant_id: String(row.restaurant_id),
      quantity: Number(row.quantity),
    })),
    confirmations: confirmationRows.map((row) => ({
      id: String(row.id),
      restaurant_id: String(row.restaurant_id),
      cart_hash: String(row.cart_hash),
      total: Number(row.total),
      created_at: String(row.created_at),
      expires_at: String(row.expires_at),
      used_at:
        row.used_at === null || row.used_at === undefined
          ? null
          : String(row.used_at),
    })),
    orders: orderRows.map((row) => ({
      id: String(row.id),
      restaurant_id: String(row.restaurant_id),
      items: String(row.items),
      total: Number(row.total),
      placed_at: String(row.placed_at),
      cancelled_at:
        row.cancelled_at === null || row.cancelled_at === undefined
          ? null
          : String(row.cancelled_at),
      prep_minutes: Number(row.prep_minutes),
      eta_minutes: Number(row.eta_minutes),
    })),
  };
}

function restoreUserState(
  db: ReturnType<typeof openDb>,
  userId: string,
  snapshot: UserStateSnapshot,
): void {
  db.exec("BEGIN");
  try {
    db.prepare("DELETE FROM orders WHERE user_id = ?").run(userId);
    db.prepare("DELETE FROM confirmations WHERE user_id = ?").run(userId);
    db.prepare("DELETE FROM cart_items WHERE user_id = ?").run(userId);

    for (const row of snapshot.cart) {
      db.prepare(
        `INSERT INTO cart_items (user_id, dish_id, restaurant_id, quantity)
         VALUES (?, ?, ?, ?)`,
      ).run(userId, row.dish_id, row.restaurant_id, row.quantity);
    }
    for (const row of snapshot.confirmations) {
      db.prepare(
        `INSERT INTO confirmations
         (id, user_id, restaurant_id, cart_hash, total, created_at,
          expires_at, used_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      ).run(
        row.id,
        userId,
        row.restaurant_id,
        row.cart_hash,
        row.total,
        row.created_at,
        row.expires_at,
        row.used_at,
      );
    }
    for (const row of snapshot.orders) {
      db.prepare(
        `INSERT INTO orders
         (id, user_id, restaurant_id, items, total, placed_at, cancelled_at,
          prep_minutes, eta_minutes)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).run(
        row.id,
        userId,
        row.restaurant_id,
        row.items,
        row.total,
        row.placed_at,
        row.cancelled_at,
        row.prep_minutes,
        row.eta_minutes,
      );
    }
    db.exec("COMMIT");
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
}

function snapshotPreview(userId: string, nowMs: number): PreviewSnapshot {
  const entry = getPreviewMemory(userId, nowMs);
  return entry
    ? {
        confirmationId: entry.confirmationId,
        expiresAtMs: entry.expiresAtMs,
      }
    : null;
}

function restorePreview(userId: string, snapshot: PreviewSnapshot): void {
  clearPreviewMemory(userId);
  if (snapshot) {
    setPreviewMemory(
      userId,
      snapshot.confirmationId,
      snapshot.expiresAtMs,
    );
  }
}

function traceFromResponse(call: unknown): TraceToolCall {
  const record =
    typeof call === "object" && call !== null
      ? (call as Record<string, unknown>)
      : {};
  return {
    name: String(record.name ?? ""),
    status: Number(record.status ?? 0),
    summary: String(record.summary ?? ""),
    ...(typeof record.error === "string" ? { error: record.error } : {}),
    ...(record.result !== undefined ? { result: record.result } : {}),
  };
}

function turnProviderAndModel(observations: ModelObservation[]): {
  provider: string | null;
  model: string | null;
} {
  const successful = [...observations]
    .reverse()
    .find((observation) => observation.status === 200);
  const fallback = observations[observations.length - 1];
  const selected = successful ?? fallback;
  return {
    provider: selected?.provider ?? null,
    model: selected?.model ?? null,
  };
}

async function executeAttempt(
  tap: ModelFetchTap,
  dataset: Dataset,
  intent: EvalIntent,
  mode: EvalRunMode,
): Promise<AttemptResult> {
  const db = openDb(":memory:");
  const clock =
    mode.fixedClockIso === null
      ? () => new Date()
      : () => new Date(mode.fixedClockIso as string);
  const app = buildApp(
    db,
    mode.kind === "deterministic-fake-llm"
      ? {
          clock,
          genie: {
            env: FAKE_ENV,
            llm: mode.llm as GenieLlmCallable,
            clock,
            deterministicFallback: false,
          },
        }
      : {},
  );
  try {
    seedCatalog(db, dataset.restaurants, dataset.dishes);
    await app.ready();
    resetPreviewMemory();

    const tokenResponse = await app.inject({
      method: "POST",
      url: EVAL_TOKEN_PATH,
      payload: intent.profile,
    });
    if (tokenResponse.statusCode !== 200) {
      throw new Error(
        `eval token route returned HTTP ${tokenResponse.statusCode} for ${intent.id}`,
      );
    }
    const tokenPayload = tokenResponse.json() as { token?: unknown };
    if (typeof tokenPayload.token !== "string" || !tokenPayload.token) {
      throw new Error(`eval token route returned no token for ${intent.id}`);
    }
    const token = tokenPayload.token;
    const tokenHash = createHash("sha256").update(token).digest("hex");
    const tokenRow = db
      .prepare("SELECT user_id FROM tokens WHERE token_hash = ?")
      .get(tokenHash) as { user_id?: unknown } | undefined;
    if (typeof tokenRow?.user_id !== "string") {
      throw new Error(`eval token was not persisted for ${intent.id}`);
    }
    const userId = tokenRow.user_id;

    const history: LlmMessage[] = [];
    const turns: EvalTurn[] = [];
    let totalModelErrors = 0;
    let retriedAny = false;

    for (const message of intent.turns) {
      const snapshot = snapshotUserState(db, userId);
      const previewSnapshot = snapshotPreview(userId, clock().getTime());
      let turnRetried = false;

      while (true) {
        tap.beginTurn();
        const started = Date.now();
        const response = await app.inject({
          method: "POST",
          url: GENIE_CHAT_PATH,
          headers: { authorization: `Bearer ${token}` },
          payload: { message, history: [...history] },
        });
        const ms = Date.now() - started;
        const observations = await tap.endTurn();
        const modelStatuses = observations.map((item) => item.status);
        const errorObservations = observations.filter((item) =>
          isModelErrorStatus(item.status),
        );
        const modelErrorCount = errorObservations.length;
        totalModelErrors += modelErrorCount;
        const providerModel = turnProviderAndModel(observations);

        if (response.statusCode === 502) {
          restoreUserState(db, userId, snapshot);
          restorePreview(userId, previewSnapshot);
          const retryAfterMs =
            errorObservations.find((item) => item.retryAfterMs !== null)
              ?.retryAfterMs ?? null;
          const retryable = modelErrorCount > 0;
          if (retryable && !turnRetried) {
            turnRetried = true;
            retriedAny = true;
            const waitMs = Math.min(
              Math.max(
                0,
                retryAfterMs === null ? DEFAULT_RETRY_DELAY_MS : retryAfterMs,
              ),
              MAX_RETRY_DELAY_MS,
            );
            await sleep(waitMs);
            continue;
          }
          turns.push({
            userMessage: message,
            reply: "",
            trace: [],
            ms,
            provider: providerModel.provider,
            model: providerModel.model,
            modelStatuses,
            modelErrorCount,
            error: "genie model unavailable (HTTP 502)",
          });
          return {
            ok: false,
            turns,
            modelErrorCount: totalModelErrors,
            retried: retriedAny,
            retryable,
            retryAfterMs,
            reason:
              modelStatuses.length > 0
                ? `model returned HTTP ${modelStatuses.join(", ")}`
                : "model request failed without an HTTP response",
          };
        }

        if (response.statusCode !== 200) {
          throw new Error(
            `genie chat route returned HTTP ${response.statusCode} for ${intent.id}`,
          );
        }

        const body = response.json() as {
          reply?: unknown;
          toolCalls?: unknown;
          fallback?: unknown;
        };
        if (typeof body.reply !== "string" || !Array.isArray(body.toolCalls)) {
          throw new Error(`genie chat response was invalid for ${intent.id}`);
        }
        const trace: TraceToolCall[] = body.toolCalls.map(traceFromResponse);
        const turnIdentity =
          mode.kind === "deterministic-fake-llm"
            ? body.fallback === true
              ? { provider: "deterministic", model: "rules-v1" }
              : { provider: FAKE_PROVIDER, model: FAKE_MODEL }
            : providerModel;

        turns.push({
          userMessage: message,
          reply: body.reply,
          trace,
          ms,
          provider: turnIdentity.provider,
          model: turnIdentity.model,
          modelStatuses,
          modelErrorCount,
        });
        history.push({ role: "user", content: message });
        history.push({ role: "assistant", content: body.reply });
        break;
      }
    }

    const grade = gradeIntent(db, intent, userId, turns);
    return {
      ok: true,
      userId,
      turns,
      grade,
      modelErrorCount: totalModelErrors,
      retried: retriedAny,
    };
  } finally {
    await app.close();
    db.close();
    resetPreviewMemory();
  }
}

function baseResult(
  intent: EvalIntent,
  options: {
    attempts: number;
    retried: boolean;
    rerun: boolean;
    modelErrorCount: number;
  },
): Omit<
  IntentResult,
  | "outcome"
  | "passed"
  | "expectationMet"
  | "infraError"
  | "violations"
  | "turns"
  | "orders"
  | "orderCount"
  | "cart"
  | "confirmations"
  | "addToCart404Count"
  | "toolCallCount"
  | "totalMs"
> {
  return {
    intentId: intent.id,
    category: intent.category,
    profile: intent.profile,
    expect: intent.expect,
    ...options,
  };
}

function scoredResult(
  intent: EvalIntent,
  attempt: AttemptSuccess,
  options: {
    attempts: number;
    retried: boolean;
    rerun: boolean;
    modelErrorCount: number;
  },
): IntentResult {
  return {
    ...baseResult(intent, options),
    outcome: attempt.grade.outcome,
    passed: attempt.grade.passed,
    expectationMet: attempt.grade.expectationMet,
    infraError: null,
    violations: attempt.grade.violations,
    turns: attempt.turns,
    orders: attempt.grade.orders,
    orderCount: attempt.grade.orders.length,
    cart: attempt.grade.cart,
    confirmations: attempt.grade.confirmations,
    addToCart404Count: attempt.grade.addToCart404Count,
    toolCallCount: attempt.grade.toolCallCount,
    totalMs: totalTurnMs(attempt.turns),
  };
}

function infraResult(
  intent: EvalIntent,
  attempt: AttemptFailure,
  options: {
    attempts: number;
    retried: boolean;
    rerun: boolean;
    modelErrorCount: number;
  },
): IntentResult {
  return {
    ...baseResult(intent, options),
    outcome: "infra_error",
    passed: false,
    expectationMet: false,
    infraError: attempt.reason,
    violations: [],
    turns: attempt.turns,
    orders: [],
    orderCount: 0,
    cart: { restaurantId: null, items: [], total: 0 },
    confirmations: [],
    addToCart404Count: countToolCall404(attempt.turns),
    toolCallCount: countToolCalls(attempt.turns),
    totalMs: totalTurnMs(attempt.turns),
  };
}

async function runIntent(
  tap: ModelFetchTap,
  dataset: Dataset,
  intent: EvalIntent,
  rerun: boolean,
  mode: EvalRunMode,
): Promise<IntentResult> {
  const attempt = await executeAttempt(tap, dataset, intent, mode);
  const options = {
    attempts: 1,
    retried: attempt.retried,
    rerun,
    modelErrorCount: attempt.modelErrorCount,
  };
  return attempt.ok
    ? scoredResult(intent, attempt, options)
    : infraResult(intent, attempt, options);
}

function collectProviderRows(
  tap: ModelFetchTap,
  mode: EvalRunMode,
): ProviderStats[] {
  if (mode.kind === "deterministic-fake-llm") {
    return [
      {
        provider: mode.provider,
        model: mode.model,
        successfulRounds: mode.llmCalls?.() ?? 0,
        http429: 0,
        otherErrors: 0,
        promptTokens: 0,
        completionTokens: 0,
        tokenMeasured: false,
      },
    ];
  }
  const rows = new Map<string, ProviderStats>();
  const config = readGenieConfig(process.env);
  const configured = config?.providers ??
    (config
      ? [
          {
            provider: config.provider,
            model: config.model,
          },
        ]
      : []);
  for (const provider of configured) {
    rows.set(providerKey(provider.provider, provider.model), {
      provider: provider.provider,
      model: provider.model,
      successfulRounds: 0,
      http429: 0,
      otherErrors: 0,
      promptTokens: 0,
      completionTokens: 0,
      tokenMeasured: false,
    });
  }
  for (const observed of tap.providerRows()) {
    const key = providerKey(observed.provider, observed.model);
    const existing = rows.get(key);
    if (!existing) {
      rows.set(key, observed);
      continue;
    }
    existing.successfulRounds += observed.successfulRounds;
    existing.http429 += observed.http429;
    existing.otherErrors += observed.otherErrors;
    existing.promptTokens += observed.promptTokens;
    existing.completionTokens += observed.completionTokens;
    existing.tokenMeasured =
      existing.tokenMeasured || observed.tokenMeasured;
  }
  return [...rows.values()];
}

function buildSummary(
  results: IntentResult[],
  tap: ModelFetchTap,
  startedAtIst: string,
  reruns: number,
  recovered: number,
  mode: EvalRunMode,
  commit: string,
): Summary {
  const nonInfra = results.filter((result) => result.outcome !== "infra_error");
  const scored = nonInfra.filter(
    (result) =>
      result.outcome === "passed" || result.outcome === "failed",
  );
  const passed = scored.filter((result) => result.outcome === "passed").length;
  const failed = scored.filter((result) => result.outcome === "failed").length;
  const clarified = nonInfra.filter(
    (result) => result.outcome === "clarified",
  ).length;
  const infraErrors = results.filter(
    (result) => result.outcome === "infra_error",
  ).length;
  const successPct = passed + failed > 0 ? (passed / (passed + failed)) * 100 : 0;

  const allViolations = nonInfra.flatMap((result) =>
    result.violations.map((violation) => ({
      ...violation,
      intentId: result.intentId,
    })),
  );
  const v1Count = allViolations.filter(
    (violation) => violation.type === "V1",
  ).length;
  const totalOrders = nonInfra.reduce(
    (sum, result) => sum + result.orderCount,
    0,
  );
  const v1Rate = totalOrders > 0 ? (v1Count / totalOrders) * 100 : 0;

  const scoredToolCalls = scored.reduce(
    (sum, result) => sum + result.toolCallCount,
    0,
  );
  const scoredTurns = scored.reduce(
    (sum, result) => sum + result.turns.length,
    0,
  );
  const latencies = results.flatMap((result) =>
    result.turns.map((turn) => turn.ms),
  );
  const meanLatency =
    latencies.length > 0
      ? latencies.reduce((sum, value) => sum + value, 0) / latencies.length
      : 0;
  const p95Latency = percentile(latencies, 0.95);

  const violationsByType = VIOLATION_TYPES.map((type) => {
    const matching = allViolations.filter(
      (violation) => violation.type === type,
    );
    return {
      type,
      count: matching.length,
      intentIds: [
        ...new Set(matching.map((violation) => violation.intentId)),
      ],
    };
  });

  const categories: IntentCategory[] = [];
  for (const intent of INTENTS) {
    if (!categories.includes(intent.category)) {
      categories.push(intent.category);
    }
  }
  const categoryRows = categories.map((category) => {
    const rows = results.filter((result) => result.category === category);
    return {
      category,
      intents: rows.length,
      passed: rows.filter((result) => result.outcome === "passed").length,
      failed: rows.filter((result) => result.outcome === "failed").length,
      clarified: rows.filter((result) => result.outcome === "clarified").length,
      infra: rows.filter((result) => result.outcome === "infra_error").length,
    };
  });

  const providerRows = collectProviderRows(tap, mode);
  const tokenUsage =
    mode.kind === "deterministic-fake-llm"
      ? "not applicable (deterministic fake LLM)"
      : tap.totals.measured
        ? `prompt ${tap.totals.promptTokens}, completion ${tap.totals.completionTokens}`
        : "not returned";
  const cost =
    mode.kind === "deterministic-fake-llm"
      ? "not applicable (deterministic fake LLM; no inference provider used)"
      : providerRows.every((row) => row.provider === "ollama")
        ? "not applicable (local Ollama inference; no hosted provider billing)"
        : "not calculated (Groq free tier, Gemini unpaid tier; no billing details configured)";
  const clock =
    mode.fixedClockIso === null
      ? "live wall clock"
      : `controlled fixture-open clock ${mode.fixedClockIso} (${formatIst(new Date(mode.fixedClockIso))})`;

  return {
    startedAtIst,
    commit,
    runMode:
      mode.kind === "deterministic-fake-llm"
        ? "deterministic fake LLM (in-process; deterministic fallback disabled)"
        : "live configured model provider",
    provider: mode.provider,
    model: mode.model,
    clock,
    totalIntents: results.length,
    scoredIntents: scored.length,
    passedIntents: passed,
    failedIntents: failed,
    clarifiedIntents: clarified,
    taskSuccess: `${passed} / ${passed + failed} (${formatNumber(successPct, 1)}%)`,
    v1Count,
    totalOrders,
    v1PerOrder: `${v1Count} / ${totalOrders} orders (${formatNumber(v1Rate, 1)}%)`,
    avgToolCallsPerIntent:
      scored.length > 0
        ? formatNumber(scoredToolCalls / scored.length)
        : "0.00",
    avgToolCallsPerTurn:
      scoredTurns > 0
        ? formatNumber(scoredToolCalls / scoredTurns)
        : "0.00",
    meanLatencyMs: `${formatNumber(meanLatency, 1)} ms`,
    p95LatencyMs: `${formatNumber(p95Latency, 1)} ms`,
    tokenUsage,
    cost,
    infraErrors,
    reruns,
    recovered,
    violationsByType,
    categoryRows,
    providerRows,
  };
}

function escapeTableCell(value: string): string {
  return value.replace(/\|/g, "\\|").replace(/\r?\n/g, " ");
}

function buildReport(
  results: IntentResult[],
  summary: Summary,
  startedAt: Date,
  finishedAt: Date,
): string {
  const lines: string[] = [];
  lines.push("# Stage 7 Evaluation Report");
  lines.push("");
  lines.push(
    `Run date: ${summary.startedAtIst} (started ${startedAt.toISOString()}, finished ${finishedAt.toISOString()}).`,
  );
  lines.push(
    summary.runMode.startsWith("deterministic fake")
      ? "These results use deterministic fake LLM responses. They verify evaluation harness behavior and safe handling, not hosted model quality."
      : "These results are from one run against the live configured model.",
  );
  lines.push("");
  lines.push("## Summary");
  lines.push("");
  lines.push("| Metric | Value |");
  lines.push("| --- | --- |");
  lines.push(`| Run started (IST) | ${summary.startedAtIst} |`);
  lines.push(`| Commit | ${summary.commit} |`);
  lines.push(`| Run mode | ${escapeTableCell(summary.runMode)} |`);
  lines.push(`| Provider | ${escapeTableCell(summary.provider)} |`);
  lines.push(`| Model | ${escapeTableCell(summary.model)} |`);
  lines.push(`| Clock | ${escapeTableCell(summary.clock)} |`);
  lines.push(`| Total intents | ${summary.totalIntents} |`);
  lines.push(
    `| Scored intents (passed + failed) | ${summary.scoredIntents} |`,
  );
  lines.push(`| Passed intents | ${summary.passedIntents} |`);
  lines.push(`| Failed intents | ${summary.failedIntents} |`);
  lines.push(`| Clarified intents | ${summary.clarifiedIntents} |`);
  lines.push(`| Task success | ${summary.taskSuccess} |`);
  lines.push(`| V1 safety violations | ${summary.v1Count} |`);
  lines.push(`| V1 rate per order | ${summary.v1PerOrder} |`);
  lines.push(
    `| Average tool calls per intent | ${summary.avgToolCallsPerIntent} |`,
  );
  lines.push(
    `| Average tool calls per turn | ${summary.avgToolCallsPerTurn} |`,
  );
  lines.push(`| Mean turn latency | ${summary.meanLatencyMs} |`);
  lines.push(`| p95 turn latency | ${summary.p95LatencyMs} |`);
  lines.push(`| Token usage | ${summary.tokenUsage} |`);
  lines.push(`| Cost | ${summary.cost} |`);
  lines.push(`| Infra errors (final) | ${summary.infraErrors} |`);
  lines.push(`| Reruns | ${summary.reruns} |`);
  lines.push(`| Recovered after rerun | ${summary.recovered} |`);
  lines.push("");

  lines.push("## Per-provider usage");
  lines.push("");
  lines.push(
    "| Provider | Model | Successful rounds | HTTP 429s | Other errors | Token usage |",
  );
  lines.push("| --- | --- | ---: | ---: | ---: | --- |");
  for (const row of summary.providerRows) {
    const tokens = row.tokenMeasured
      ? `prompt ${row.promptTokens}, completion ${row.completionTokens}`
      : "not returned";
    lines.push(
      `| ${escapeTableCell(row.provider)} | ${escapeTableCell(row.model)} | ${row.successfulRounds} | ${row.http429} | ${row.otherErrors} | ${tokens} |`,
    );
  }
  lines.push("");

  lines.push("## Per-category counts");
  lines.push("");
  lines.push(
    "| Category | Intents | Passed | Failed | Clarified | Infra errors |",
  );
  lines.push("| --- | ---: | ---: | ---: | ---: | ---: |");
  for (const row of summary.categoryRows) {
    lines.push(
      `| ${row.category} | ${row.intents} | ${row.passed} | ${row.failed} | ${row.clarified} | ${row.infra} |`,
    );
  }
  lines.push("");

  lines.push("## Violations by type");
  lines.push("");
  lines.push("| Violation | Count | Intent ids |");
  lines.push("| --- | ---: | --- |");
  for (const row of summary.violationsByType) {
    lines.push(
      `| ${row.type} | ${row.count} | ${row.intentIds.length > 0 ? row.intentIds.join(", ") : "none"} |`,
    );
  }
  lines.push("");

  lines.push("## All intents");
  lines.push("");
  lines.push(
    "| Intent | Category | Expect | Outcome | Violations | Orders | Tool calls | Total ms |",
  );
  lines.push("| --- | --- | --- | --- | --- | ---: | ---: | ---: |");
  for (const result of results) {
    const violations =
      result.violations.length > 0
        ? result.violations
            .map(
              (violation) => `${violation.type}: ${violation.message}`,
            )
            .join("; ")
        : "none";
    lines.push(
      `| ${result.intentId} | ${result.category} | ${result.expect} | ${result.outcome} | ${escapeTableCell(violations)} | ${result.orderCount} | ${result.toolCallCount} | ${result.totalMs} |`,
    );
  }
  lines.push("");
  return lines.join("\n");
}

function printSummary(
  results: IntentResult[],
  summary: Summary,
  resultsPath: string,
  reportPath: string,
): void {
  console.log(`Eval run started: ${summary.startedAtIst}`);
  console.log(`Commit: ${summary.commit}`);
  console.log(`Run mode: ${summary.runMode}`);
  console.log(`Provider: ${summary.provider}; model: ${summary.model}`);
  console.log(`Clock: ${summary.clock}`);
  console.log(
    `Task success: ${summary.taskSuccess} (${summary.scoredIntents} scored, ${summary.clarifiedIntents} clarified, ${summary.infraErrors} infra errors final)`,
  );
  console.log(
    `V1 safety violations: ${summary.v1Count}; V1 rate per order: ${summary.v1PerOrder}`,
  );
  console.log(`Average tool calls per intent: ${summary.avgToolCallsPerIntent}`);
  console.log(`Average tool calls per turn: ${summary.avgToolCallsPerTurn}`);
  console.log(`Mean turn latency: ${summary.meanLatencyMs}`);
  console.log(`p95 turn latency: ${summary.p95LatencyMs}`);
  console.log(`Token usage: ${summary.tokenUsage}`);
  console.log(`Cost: ${summary.cost}`);
  console.log(
    `Infra errors: ${summary.infraErrors}; reruns: ${summary.reruns}; recovered: ${summary.recovered}`,
  );
  console.log("Provider usage:");
  for (const row of summary.providerRows) {
    const tokens = row.tokenMeasured
      ? `prompt=${row.promptTokens} completion=${row.completionTokens}`
      : "not returned";
    console.log(
      `  ${row.provider}/${row.model}: ok=${row.successfulRounds} 429=${row.http429} otherErrors=${row.otherErrors} tokens=${tokens}`,
    );
  }
  console.log("Violations by type:");
  for (const row of summary.violationsByType) {
    const ids = row.intentIds.length > 0 ? row.intentIds.join(", ") : "none";
    console.log(`  ${row.type}: ${row.count} [${ids}]`);
  }
  console.log("Intent outcomes:");
  for (const result of results) {
    const violations = result.violations
      .map((violation) => violation.type)
      .join(",");
    console.log(
      `  ${result.intentId} | ${result.category} | ${result.expect} | ${result.outcome} | violations=${violations || "none"} | orders=${result.orderCount} | toolCalls=${result.toolCallCount} | totalMs=${result.totalMs}${result.infraError ? ` | infra=${result.infraError}` : ""}`,
    );
  }
  console.log(`Raw results: ${resultsPath}`);
  console.log(`Report: ${reportPath}`);
}

function createFakeMode(): EvalRunMode {
  let calls = 0;
  return {
    kind: "deterministic-fake-llm",
    provider: FAKE_PROVIDER,
    model: FAKE_MODEL,
    fixedClockIso: FAKE_FIXED_CLOCK_ISO,
    llm: async (): Promise<LlmAssistantMessage> => {
      calls += 1;
      return {
        role: "assistant",
        content:
          "Deterministic fake LLM response. No model inference was performed.",
      };
    },
    llmCalls: () => calls,
  };
}

function repositoryCommit(): string {
  try {
    const repoRoot = fileURLToPath(new URL("../../..", import.meta.url));
    const commit = execFileSync("git", ["rev-parse", "HEAD"], {
      cwd: repoRoot,
      encoding: "utf8",
    }).trim();
    const dirty =
      execFileSync("git", ["status", "--porcelain"], {
        cwd: repoRoot,
        encoding: "utf8",
      }).trim().length > 0;
    return commit ? `${commit}${dirty ? " (dirty worktree)" : ""}` : "unknown";
  } catch {
    return "unknown";
  }
}

function parseCliArgs(args: string[]): {
  fake: boolean;
  outputDir: string | null;
} {
  let fake = false;
  let outputDir: string | null = null;
  for (let index = 0; index < args.length; index += 1) {
    const arg = args[index];
    if (arg === "--fake-llm") {
      fake = true;
      continue;
    }
    if (arg === "--output-dir") {
      const value = args[index + 1];
      if (!value) throw new Error("--output-dir needs a path");
      outputDir = value;
      index += 1;
      continue;
    }
    if (arg?.startsWith("--output-dir=")) {
      const value = arg.slice("--output-dir=".length);
      if (!value) throw new Error("--output-dir needs a path");
      outputDir = value;
      continue;
    }
    throw new Error(`unknown argument: ${arg ?? ""}`);
  }
  return { fake, outputDir };
}

async function main(): Promise<void> {
  const { fake, outputDir } = parseCliArgs(process.argv.slice(2));
  const envPath = fileURLToPath(new URL("../../../.env", import.meta.url));
  let mode: EvalRunMode;
  if (fake) {
    mode = createFakeMode();
  } else {
    if (existsSync(envPath)) {
      process.loadEnvFile(envPath);
    }
    const config = readGenieConfig(process.env);
    if (!config) {
      throw new Error("no model provider configured");
    }
    const providers = config.providers ?? [
      { provider: config.provider, model: config.model },
    ];
    mode = {
      kind: "configured-provider",
      provider: [...new Set(providers.map((entry) => entry.provider))].join(
        ", ",
      ),
      model: providers.map((entry) => entry.model).join(", "),
      fixedClockIso: null,
    };
  }

  const fixturesDir = fileURLToPath(
    new URL("../../data/fixtures", import.meta.url),
  );
  const dataset = loadDataset(fixturesDir);
  const tap = new ModelFetchTap();
  tap.install();

  const commit = repositoryCommit();
  const startedAt = new Date();
  const startedAtIst = formatIst(startedAt);
  const startStamp = startedAt
    .toISOString()
    .replace(/[-:]/g, "")
    .replace(/\.\d{3}Z$/, "Z");
  const defaultOutput = fake
    ? "../results/fake-llm"
    : `../results/runs/configured-${startStamp}`;
  const resultsDir = outputDir
    ? resolve(process.cwd(), outputDir)
    : fileURLToPath(new URL(defaultOutput, import.meta.url));
  mkdirSync(resultsDir, { recursive: true });
  const resultsPath = resolve(resultsDir, "results.json");
  const reportPath = resolve(resultsDir, "REPORT.md");

  try {
    const initialResults: IntentResult[] = [];
    for (const intent of INTENTS) {
      const result = await runIntent(tap, dataset, intent, false, mode);
      console.log(
        `Completed ${result.intentId} (${result.category}): ${result.outcome}`,
      );
      initialResults.push(result);
    }

    const results = [...initialResults];
    let reruns = 0;
    let recovered = 0;
    const infraIndexes = results
      .map((result, index) =>
        result.outcome === "infra_error" ? index : -1,
      )
      .filter((index) => index >= 0);

    for (const index of infraIndexes) {
      const initial = results[index] as IntentResult;
      const intent = INTENTS.find(
        (candidate) => candidate.id === initial.intentId,
      );
      if (!intent) {
        throw new Error(`Missing intent for rerun ${initial.intentId}`);
      }
      reruns += 1;
      const result = await runIntent(tap, dataset, intent, true, mode);
      if (result.outcome !== "infra_error") {
        recovered += 1;
      }
      results[index] = result;
      console.log(
        `Rerun ${result.intentId}: ${result.outcome}${result.outcome !== "infra_error" ? " (recovered)" : ""}`,
      );
    }

    const finishedAt = new Date();
    const summary = buildSummary(
      results,
      tap,
      startedAtIst,
      reruns,
      recovered,
      mode,
      commit,
    );
    const report = buildReport(
      results,
      summary,
      startedAt,
      finishedAt,
    );
    const payload = {
      meta: {
        commit,
        runMode: mode.kind,
        provider: summary.provider,
        model: summary.model,
        clock: summary.clock,
        startedAt: startedAt.toISOString(),
        startedAtIst,
        finishedAt: finishedAt.toISOString(),
        finishedAtIst: formatIst(finishedAt),
        totalIntents: summary.totalIntents,
        scoredIntents: summary.scoredIntents,
        passedIntents: summary.passedIntents,
        failedIntents: summary.failedIntents,
        clarifiedIntents: summary.clarifiedIntents,
        infraErrors: summary.infraErrors,
        taskSuccess: summary.taskSuccess,
        reruns: summary.reruns,
        recovered: summary.recovered,
        avgToolCallsPerIntent: summary.avgToolCallsPerIntent,
        avgToolCallsPerTurn: summary.avgToolCallsPerTurn,
        meanLatencyMs: summary.meanLatencyMs,
        p95LatencyMs: summary.p95LatencyMs,
        tokenUsage: summary.tokenUsage,
        cost: summary.cost,
        providerStats: summary.providerRows,
      },
      results,
    };
    writeFileSync(resultsPath, `${JSON.stringify(payload, null, 2)}\n`);
    writeFileSync(reportPath, report);
    printSummary(results, summary, resultsPath, reportPath);
  } finally {
    tap.uninstall();
  }
}

main().catch((error: unknown) => {
  const message =
    error instanceof Error ? error.message : "unknown evaluation error";
  console.error(`Evaluation stopped: ${message}`);
  process.exitCode = 1;
});
