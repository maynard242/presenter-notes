export const MAX_MARKDOWN_BYTES = 256 * 1024;

export function utf8ByteLength(value: string): number {
  return new TextEncoder().encode(value).length;
}

export function markdownExceedsLimit(value: string): boolean {
  return utf8ByteLength(value) > MAX_MARKDOWN_BYTES;
}
