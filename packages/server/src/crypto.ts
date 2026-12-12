import { createHash, randomBytes, scrypt as scryptCb, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';

const scrypt = promisify(scryptCb) as (pw: string, salt: Buffer, len: number, opts: object) => Promise<Buffer>;
const PARAMS = { N: 16384, r: 8, p: 1, maxmem: 64 * 1024 * 1024 };

export async function hashPassword(pw: string): Promise<string> {
  const salt = randomBytes(16);
  const key = await scrypt(pw, salt, 32, PARAMS);
  return `scrypt$${salt.toString('base64url')}$${key.toString('base64url')}`;
}

export async function verifyPassword(pw: string, stored: string): Promise<boolean> {
  const [alg, s, k] = stored.split('$');
  if (alg !== 'scrypt' || !s || !k) return false;
  const want = Buffer.from(k, 'base64url');
  const got = await scrypt(pw, Buffer.from(s, 'base64url'), want.length, PARAMS);
  return got.length === want.length && timingSafeEqual(got, want);
}

export function sha256(s: string): string {
  return createHash('sha256').update(s).digest('base64url');
}

export function token(prefix: string, bytes = 24): string {
  return prefix + randomBytes(bytes).toString('base64url');
}

export function id(prefix: string): string {
  return prefix + randomBytes(10).toString('base64url').replace(/[-_]/g, 'x');
}

/** 6-digit numeric code. */
export function digits(n = 6): string {
  const b = randomBytes(n);
  return Array.from(b, (x) => String(x % 10)).join('');
}
