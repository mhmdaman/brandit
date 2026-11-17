/**
 * Startup environment validation.
 * In production, ensures all required environment variables are present and valid.
 * Import this file early (entry.server.tsx or root.tsx loader) so it runs at startup.
 */

function validateEnv(): void {
  if (process.env.NODE_ENV !== "production") return;

  const missing: string[] = [];

  if (!process.env.DATABASE_URL) missing.push("DATABASE_URL");
  if (!process.env.DIRECT_URL) missing.push("DIRECT_URL");

  if (!process.env.SESSION_SECRET || process.env.SESSION_SECRET.length < 32) {
    missing.push("SESSION_SECRET (must be at least 32 characters)");
  }

  if (!process.env.SITE_URL) missing.push("SITE_URL");

  if (missing.length > 0) {
    throw new Error(
      `Missing or invalid required environment variables:\n  - ${missing.join("\n  - ")}`
    );
  }
}

// Run validation at module load time
validateEnv();

/**
 * Returns a safe snapshot of public env vars for use in loaders/actions.
 */
export function getEnv() {
  return {
    NODE_ENV: process.env.NODE_ENV,
    SITE_URL: process.env.SITE_URL ?? "http://localhost:5173",
  };
}
