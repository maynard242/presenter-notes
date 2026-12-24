const DEFAULT_POOL_MAX = 10;
const SERVERLESS_POOL_MAX = 1;
const MAX_POOL_MAX = 50;

/** Resolve pg pool size: explicit PG_POOL_MAX, else 1 on Vercel and 10 otherwise. */
export function resolvePoolMax(env: NodeJS.ProcessEnv = process.env): number {
  const raw = env.PG_POOL_MAX;
  if (raw !== undefined && raw !== "") {
    const parsed = Number(raw);
    if (Number.isInteger(parsed) && parsed >= 1 && parsed <= MAX_POOL_MAX) return parsed;
  }
  return env.VERCEL ? SERVERLESS_POOL_MAX : DEFAULT_POOL_MAX;
}
