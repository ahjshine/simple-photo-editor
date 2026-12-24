const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

export type ParseResult<T> = { ok: true; value: T } | { ok: false; error: string };

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function isFiniteNumber(value: unknown, min = -Infinity, max = Infinity): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= min && value <= max;
}

export function hasControlCharacters(value: string): boolean {
  for (let i = 0; i < value.length; i++) {
    const code = value.charCodeAt(i);
    if (code <= 0x1f || code === 0x7f) return true;
  }
  return false;
}

export function isSafeString(value: unknown, maxLength = 4096): value is string {
  return typeof value === 'string' && value.length <= maxLength && !hasControlCharacters(value);
}

export function isForbiddenKey(key: string): boolean {
  return FORBIDDEN_KEYS.has(key);
}

export function isSafeId(value: unknown, maxLength = 128): value is string {
  if (!isSafeString(value, maxLength)) return false;
  if (!value.trim()) return false;
  if (FORBIDDEN_KEYS.has(value)) return false;
  if (value.includes('..') || value.includes('/') || value.includes('\\')) return false;
  return true;
}

export function hasForbiddenKey(obj: Record<string, unknown>): boolean {
  for (const key of Object.keys(obj)) {
    if (FORBIDDEN_KEYS.has(key)) return true;
  }
  return false;
}

export function parseJsonSafely<T = unknown>(
  raw: string,
  maxBytes = 5 * 1024 * 1024,
): ParseResult<T> {
  if (typeof raw !== 'string') {
    return { ok: false, error: 'Expected JSON string input.' };
  }
  if (raw.length > maxBytes) {
    return { ok: false, error: `JSON payload exceeds maximum size (${maxBytes} bytes).` };
  }
  try {
    const parsed = JSON.parse(raw) as T;
    return { ok: true, value: parsed };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Invalid JSON syntax.',
    };
  }
}

export function validateEnum<T extends string>(value: unknown, allowed: readonly T[]): value is T {
  return typeof value === 'string' && (allowed as readonly string[]).includes(value);
}

/**
 * Generates an RFC 4122 v4 UUID that also works on non-secure HTTP origins (e.g. LAN dev URLs)
 * where `crypto.randomUUID` is unavailable.
 */
export function randomUuid(): string {
  const c = globalThis.crypto;
  if (typeof c?.randomUUID === 'function') {
    return c.randomUUID();
  }
  const bytes = new Uint8Array(16);
  if (typeof c?.getRandomValues === 'function') {
    c.getRandomValues(bytes);
  } else {
    for (let i = 0; i < 16; i++) bytes[i] = Math.floor(Math.random() * 256);
  }
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}
