export type ReplyGuardCartItem = {
  name?: unknown;
  quantity?: unknown;
  price?: unknown;
  lineTotal?: unknown;
};

export type ReplyGuardCart = {
  total?: unknown;
  items?: unknown;
};

export type ReplyGuardLog = (
  details: { mismatchCount: number },
  message: string,
) => void;

const defaultLog: ReplyGuardLog = (details, message) => {
  console.warn(message, details);
};

export type ReplyGrounding = {
  successfulReadCount: number;
  successfulWriteResultCount?: number;
  verifiedGuardrailRefusalCount?: number;
  returnedNames: string[];
};

const CATALOG_CLAIM =
  /(?:\b(?:biryani|dosa|paneer|idli|curry|noodles|pizza|burger|thali|available|open now|closed now|rating|rated|delivery|arrives?|eta)\b|\b(?:under|costs?|priced? at)\s+(?:₹|rs\.?\s*)?\d)/i;

export const NO_GROUNDED_RESULTS_REPLY =
  "I couldn't verify a matching restaurant or dish from successful catalog results, so I can't recommend one yet. Please try another search.";

export function checkReply(
  reply: string,
  cart: ReplyGuardCart | null | undefined,
  profileBudget: number,
  logWarn: ReplyGuardLog = defaultLog,
  extraAllowedAmounts: Iterable<number> = [],
  grounding?: ReplyGrounding,
  knownCatalogNames: Iterable<string> = [],
): string {
  const items = Array.isArray(cart?.items)
    ? (cart.items as ReplyGuardCartItem[])
    : [];
  const allowed = new Set<number>();
  const allow = (value: unknown) => {
    if (typeof value === "number" && Number.isFinite(value)) {
      allowed.add(value);
    }
  };
  allow(cart?.total);
  allow(profileBudget);
  for (const item of items) {
    allow(item?.price);
    allow(item?.lineTotal);
  }
  for (const amount of extraAllowedAmounts) {
    allow(amount);
  }

  const amounts = [
    ...reply.replace(/\babove ₹2000\b/g, "").matchAll(/₹(\d+)/g),
  ].map((match) => Number(match[1]));
  const mismatchCount = amounts.filter((amount) => !allowed.has(amount)).length;
  if (grounding && mismatchCount === 0) {
    const claimText = reply.replace(/\babove ₹2000\b/gi, "");
    if (
      grounding.successfulReadCount === 0 &&
      (grounding.successfulWriteResultCount ?? 0) === 0 &&
      (grounding.verifiedGuardrailRefusalCount ?? 0) === 0 &&
      CATALOG_CLAIM.test(claimText)
    ) {
      logWarn({ mismatchCount: 0 }, "genie factual claim without successful read results");
      return NO_GROUNDED_RESULTS_REPLY;
    }
    const returned = new Set(grounding.returnedNames.map((name) => name.toLocaleLowerCase()));
    const unsupported = [...knownCatalogNames].filter((name) => {
      const normalized = name.trim().toLocaleLowerCase();
      if (normalized.length < 4 || returned.has(normalized)) return false;
      const escaped = normalized.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      return new RegExp(`(?:^|[^\\p{L}\\p{N}])${escaped}(?:$|[^\\p{L}\\p{N}])`, "iu").test(reply);
    });
    if (unsupported.length > 0) {
      logWarn({ mismatchCount: unsupported.length }, "genie reply contains ungrounded catalog names");
      return NO_GROUNDED_RESULTS_REPLY;
    }
  }
  if (mismatchCount === 0) {
    return reply;
  }

  logWarn({ mismatchCount }, "genie reply amount mismatch");
  const total =
    typeof cart?.total === "number" && Number.isFinite(cart.total)
      ? cart.total
      : 0;
  const lines = [`Your cart has ${items.length} item(s), total ₹${total}.`];
  for (const item of items.slice(0, 10)) {
    const name = typeof item?.name === "string" ? item.name : "Item";
    const quantity =
      typeof item?.quantity === "number" ? item.quantity : 0;
    lines.push(`${name} × ${quantity}`);
  }
  return lines.join("\n");
}
