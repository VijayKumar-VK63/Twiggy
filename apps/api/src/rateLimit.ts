export const RATE_LIMIT_WINDOW_MS = 60_000;

export const RATE_LIMITS: Record<string, number> = {
  "/api/eval/token": 20,
  "/api/auth/signup": 5,
  "/api/auth/login": 10,
  "/api/genie/chat": 30,
  "/api/orders": 60,
  "/api/groups": 60,
  "/api/groups/join": 60,
  "/mcp": 120,
};

export type RateLimitDecision =
  | { allowed: true; retryAfterSeconds: 0 }
  | { allowed: false; retryAfterSeconds: number };

export type RateLimiter = {
  check(route: string, ip: string): RateLimitDecision;
  size(): number;
};

type WindowEntry = {
  windowStart: number;
  count: number;
};

export function createRateLimiter(
  options: {
    clock?: () => Date;
    limits?: Record<string, number>;
    windowMs?: number;
  } = {},
): RateLimiter {
  const clock = options.clock ?? (() => new Date());
  const limits = options.limits ?? RATE_LIMITS;
  const windowMs = options.windowMs ?? RATE_LIMIT_WINDOW_MS;
  const windows = new Map<string, WindowEntry>();

  return {
    check(route, ip) {
      const now = clock().getTime();
      const windowStart = Math.floor(now / windowMs) * windowMs;
      for (const [key, entry] of windows) {
        if (entry.windowStart < windowStart - windowMs) {
          windows.delete(key);
        }
      }

      const limit = limits[route];
      if (limit === undefined) {
        return { allowed: true, retryAfterSeconds: 0 };
      }

      const key = `${route}:${ip}`;
      const entry = windows.get(key);
      if (entry === undefined || entry.windowStart !== windowStart) {
        windows.set(key, { windowStart, count: 1 });
        return { allowed: true, retryAfterSeconds: 0 };
      }

      if (entry.count >= limit) {
        const remainingMs = windowStart + windowMs - now;
        return {
          allowed: false,
          retryAfterSeconds: Math.max(1, Math.ceil(remainingMs / 1000)),
        };
      }

      entry.count += 1;
      return { allowed: true, retryAfterSeconds: 0 };
    },
    size() {
      return windows.size;
    },
  };
}
