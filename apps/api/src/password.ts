import { randomBytes, scrypt, timingSafeEqual } from 'node:crypto';

export type PasswordVerifier = { version: number; salt: Buffer; verifier: Buffer };

const options = { N: 32768, r: 8, p: 3, maxmem: 64 * 1024 * 1024 };

function derive(password: string, salt: Buffer): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    scrypt(password, salt, 32, options, (error, key) => {
      if (error) reject(error);
      else resolve(key);
    });
  });
}

export async function hashPassword(password: string): Promise<PasswordVerifier> {
  const salt = randomBytes(16);
  return { version: 1, salt, verifier: await derive(password, salt) };
}

export function dummyVerifier(): PasswordVerifier {
  return { version: 1, salt: randomBytes(16), verifier: randomBytes(32) };
}

export function isPasswordVerifier(value: PasswordVerifier): boolean {
  return value.version === 1 && Buffer.isBuffer(value.salt) && value.salt.length >= 16 &&
    Buffer.isBuffer(value.verifier) && value.verifier.length === 32;
}

export async function verifyPassword(password: string, record: PasswordVerifier): Promise<boolean> {
  return timingSafeEqual(await derive(password, record.salt), record.verifier);
}
