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

export function checkReply(
  reply: string,
  cart: ReplyGuardCart | null | undefined,
  profileBudget: number,
  logWarn: ReplyGuardLog = defaultLog,
  extraAllowedAmounts: Iterable<number> = [],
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
