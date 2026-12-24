const ORIGIN_RE = /^(https?):\/\/(\[[0-9a-fA-F:]+\]|[A-Za-z0-9.-]+)(?::[0-9]{1,5})?$/;

/**
 * Parse CORS_ORIGIN into a credentialed allowlist.
 * Unset/blank keeps same-origin only. Wildcards, paths, and malformed entries
 * fail closed so a bad value cannot reflect arbitrary browser origins.
 */
export function parseCorsOrigins(raw: string | undefined): false | string[] {
  if (!raw) return false;
  const origins = raw.split(",").map((value) => value.trim()).filter(Boolean);
  if (origins.length === 0) return false;
  if (origins.some((origin) => origin === "*" || !ORIGIN_RE.test(origin))) return false;
  return origins;
}
