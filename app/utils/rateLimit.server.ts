import { prisma } from "~/db.server";

interface RateLimitConfig {
  max: number;
  windowMs: number;
}

// Track last cleanup timestamp (at most once per 10 minutes)
let lastCleanup = Date.now();
const CLEANUP_INTERVAL_MS = 10 * 60 * 1000;

/**
 * Cleans up expired rate limit rows at most once per 10 minutes.
 */
function triggerCleanupIfDue(): void {
  const now = Date.now();
  if (now - lastCleanup >= CLEANUP_INTERVAL_MS) {
    lastCleanup = now;
    prisma.rateLimit
      .deleteMany({
        where: { resetAt: { lt: new Date() } },
      })
      .catch((err) => {
        console.error("[rateLimit] Cleanup error:", err);
      });
  }
}

/**
 * Extracts the client's IP address from request headers.
 */
export function getClientIp(request: Request): string {
  const forwardedFor = request.headers.get("x-forwarded-for");
  if (forwardedFor) {
    const ip = forwardedFor.split(",")[0]?.trim();
    if (ip) return ip;
  }

  const realIp = request.headers.get("x-real-ip");
  if (realIp) return realIp.trim();

  return "127.0.0.1";
}

/**
 * Core limiter logic using PostgreSQL RateLimit model (one upsert per check).
 */
async function isRateLimited(
  key: string,
  config: RateLimitConfig
): Promise<boolean> {
  try {
    triggerCleanupIfDue();
    const now = new Date();
    const resetAt = new Date(Date.now() + config.windowMs);

    // One upsert per check: creates with count=1 on new key, increments count by 1 on existing key
    const record = await prisma.rateLimit.upsert({
      where: { key },
      create: {
        key,
        count: 1,
        resetAt,
      },
      update: {
        count: { increment: 1 },
      },
    });

    // If existing record had expired, reset window and start new counter
    if (record.resetAt <= now) {
      await prisma.rateLimit.update({
        where: { key },
        data: { count: 1, resetAt },
      });
      return false;
    }

    // Limit exceeded when count is greater than max allowed in window
    return record.count > config.max;
  } catch (err) {
    console.error("[rateLimit] Database error in rate limiter:", err);
    return false; // Fail open on database error to prevent locking out valid users
  }
}

/**
 * Login: max 5 failed attempts per 15 minutes per IP+email.
 */
const LOGIN_CONFIG: RateLimitConfig = {
  max: 5,
  windowMs: 15 * 60 * 1000, // 15 minutes
};

/**
 * Checks whether login is currently blocked for this IP+email without consuming an attempt.
 */
export async function checkLoginRateLimit(ip: string, email: string): Promise<boolean> {
  try {
    triggerCleanupIfDue();
    const key = `login:${ip}:${email.toLowerCase().trim()}`;
    const now = new Date();

    const record = await prisma.rateLimit.findUnique({ where: { key } });
    if (!record || record.resetAt <= now) {
      return false;
    }

    return record.count >= LOGIN_CONFIG.max;
  } catch (err) {
    console.error("[rateLimit] checkLoginRateLimit error:", err);
    return false;
  }
}

/**
 * Records a failed login attempt for this IP+email (one upsert).
 */
export async function recordFailedLogin(ip: string, email: string): Promise<void> {
  try {
    const key = `login:${ip}:${email.toLowerCase().trim()}`;
    const now = new Date();
    const resetAt = new Date(Date.now() + LOGIN_CONFIG.windowMs);

    const record = await prisma.rateLimit.upsert({
      where: { key },
      create: { key, count: 1, resetAt },
      update: { count: { increment: 1 } },
    });

    if (record.resetAt <= now) {
      await prisma.rateLimit.update({
        where: { key },
        data: { count: 1, resetAt },
      });
    }
  } catch (err) {
    console.error("[rateLimit] recordFailedLogin error:", err);
  }
}

/**
 * Clears failed login counter on successful authentication.
 */
export async function clearLoginRateLimit(ip: string, email: string): Promise<void> {
  try {
    const key = `login:${ip}:${email.toLowerCase().trim()}`;
    await prisma.rateLimit.deleteMany({ where: { key } });
  } catch (err) {
    console.error("[rateLimit] clearLoginRateLimit error:", err);
  }
}

/**
 * Register: max 5 per hour per IP.
 */
const REGISTER_CONFIG: RateLimitConfig = {
  max: 5,
  windowMs: 60 * 60 * 1000, // 1 hour
};

export async function checkRegisterRateLimit(ip: string): Promise<boolean> {
  const key = `register:${ip}`;
  return isRateLimited(key, REGISTER_CONFIG);
}

/**
 * Submit: max 10 per hour per user.
 */
const SUBMIT_CONFIG: RateLimitConfig = {
  max: 10,
  windowMs: 60 * 60 * 1000, // 1 hour
};

export async function checkSubmitRateLimit(userId: string): Promise<boolean> {
  const key = `submit:${userId}`;
  return isRateLimited(key, SUBMIT_CONFIG);
}

/**
 * Report: max 5 per hour per IP.
 */
const REPORT_CONFIG: RateLimitConfig = {
  max: 5,
  windowMs: 60 * 60 * 1000, // 1 hour
};

export async function checkReportRateLimit(ip: string): Promise<boolean> {
  const key = `report:${ip}`;
  return isRateLimited(key, REPORT_CONFIG);
}

/**
 * Bookmark: max 60 per hour per user.
 */
const BOOKMARK_CONFIG: RateLimitConfig = {
  max: 60,
  windowMs: 60 * 60 * 1000, // 1 hour
};

export async function checkBookmarkRateLimit(userId: string): Promise<boolean> {
  const key = `bookmark:${userId}`;
  return isRateLimited(key, BOOKMARK_CONFIG);
}

/**
 * Search Suggest: max 60 per minute per IP.
 */
const SUGGEST_CONFIG: RateLimitConfig = {
  max: 60,
  windowMs: 60 * 1000, // 1 minute
};

export async function checkSuggestRateLimit(ip: string): Promise<boolean> {
  const key = `suggest:${ip}`;
  return isRateLimited(key, SUGGEST_CONFIG);
}

/**
 * Creates a standard friendly 429 Too Many Requests response.
 */
export function createRateLimitResponse(
  message: string = "Too many requests. Please slow down and try again later."
): Response {
  return new Response(message, {
    status: 429,
    headers: {
      "Content-Type": "text/plain; charset=utf-8",
      "Retry-After": "900",
    },
  });
}
