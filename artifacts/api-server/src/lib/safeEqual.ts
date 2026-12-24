import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";

// Per-process key so comparisons always run on fixed-length digests and do not
// leak the configured secret length through an early mismatch return.
const compareKey = randomBytes(32);

function digest(value: string): Buffer {
  return createHmac("sha256", compareKey).update(value, "utf8").digest();
}

/** Constant-time string compare that does not return early on length mismatch. */
export function safeEqual(a: string, b: string): boolean {
  return timingSafeEqual(digest(a), digest(b));
}
