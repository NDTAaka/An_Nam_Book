import { scrypt, randomBytes, timingSafeEqual, createHash } from 'node:crypto';
import { promisify } from 'node:util';
const derive = promisify(scrypt);
export const digest = token => createHash('sha256').update(token).digest('hex');
export async function hashPassword(password) {
  const salt = randomBytes(16).toString('hex');
  return salt + '.' + (await derive(password, salt, 64)).toString('hex');
}
export async function matches(password, saved) {
  const [salt, hex] = saved.split('.');
  if (!hex) return false;
  return timingSafeEqual(await derive(password, salt, 64), Buffer.from(hex, 'hex'));
}
export function fail(status, message) { throw Object.assign(new Error(message), { status }); }
export function string(value, label, max = 180) {
  if (typeof value !== 'string' || !value.trim() || value.trim().length > max) fail(400, 'Không hợp lệ: ' + label);
  return value.trim();
}
export function number(value, min, max, label) {
  if (!Number.isSafeInteger(value) || value < min || value > max) fail(400, 'Không hợp lệ: ' + label);
  return value;
}
export const publicUser = ({ id, name, email, emailVerified, role, phone, gender, birthDate }) =>
  ({ id, name, email, emailVerified, role, phone, gender, birthDate: birthDate?.toISOString().slice(0,10) ?? null });
