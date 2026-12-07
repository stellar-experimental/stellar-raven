/**
 * Shared low-level cookie and SHA-256 hex primitives. Zero-import leaf module
 * so auth, demo, observability, and artifact modules share one implementation
 * without creating cycles. HMAC callers keep their own secret-handling and
 * domain-separation contracts locally.
 */

export function readCookieValue(cookieHeader: string | null, name: string): string | null {
  for (const part of (cookieHeader ?? "").split(";")) {
    const trimmed = part.trim();
    if (trimmed.startsWith(`${name}=`)) return trimmed.slice(name.length + 1);
  }
  return null;
}

export function bytesToHex(bytes: ArrayBuffer | Uint8Array): string {
  const view = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  return [...view].map((b) => b.toString(16).padStart(2, "0")).join("");
}

export async function sha256Hex(value: string): Promise<string> {
  return bytesToHex(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value)));
}

export async function sha256HexPrefix(value: string, chars = 16): Promise<string> {
  return (await sha256Hex(value)).slice(0, chars);
}
