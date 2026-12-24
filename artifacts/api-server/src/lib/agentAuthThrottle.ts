import type { Request } from "express";

export const AGENT_AUTH_THROTTLE = Object.freeze({
  windowMs: 60_000,
  maxFailures: 10,
  maxClients: 1024,
});

type Bucket = { failures: number; resetAt: number };

const buckets = new Map<string, Bucket>();
let now = () => Date.now();

/** Test-only clock injection so recovery can be asserted without sleeping. */
export function setAgentAuthThrottleClock(clock: () => number): void {
  now = clock;
}

export function resetAgentAuthThrottle(): void {
  buckets.clear();
  now = () => Date.now();
}

export function agentAuthClientId(req: Request): string {
  // Do not trust forwarded client IPs; Vercel/socket address is the local peer.
  return req.socket?.remoteAddress || "unknown";
}

function prune(current: number): void {
  for (const [clientId, bucket] of buckets) {
    if (bucket.resetAt <= current) buckets.delete(clientId);
  }
  while (buckets.size > AGENT_AUTH_THROTTLE.maxClients) {
    const oldest = buckets.keys().next().value;
    if (oldest === undefined) break;
    buckets.delete(oldest);
  }
}

/** Remaining lockout seconds, or null when the client may attempt authentication. */
export function failedAgentAuthRetryAfter(clientId: string): number | null {
  const current = now();
  prune(current);
  const bucket = buckets.get(clientId);
  if (!bucket || bucket.resetAt <= current || bucket.failures < AGENT_AUTH_THROTTLE.maxFailures) {
    return null;
  }
  return Math.max(1, Math.ceil((bucket.resetAt - current) / 1000));
}

export function recordFailedAgentAuth(clientId: string): void {
  const current = now();
  prune(current);
  let bucket = buckets.get(clientId);
  if (!bucket || bucket.resetAt <= current) {
    if (!buckets.has(clientId) && buckets.size >= AGENT_AUTH_THROTTLE.maxClients) {
      const oldest = buckets.keys().next().value;
      if (oldest !== undefined) buckets.delete(oldest);
    }
    bucket = { failures: 0, resetAt: current + AGENT_AUTH_THROTTLE.windowMs };
    buckets.set(clientId, bucket);
  } else {
    // Refresh insertion order so the Map acts as a simple LRU under the cap.
    buckets.delete(clientId);
    buckets.set(clientId, bucket);
  }
  bucket.failures += 1;
}

export function clearFailedAgentAuth(clientId: string): void {
  buckets.delete(clientId);
}

export function agentAuthThrottleSize(): number {
  prune(now());
  return buckets.size;
}
