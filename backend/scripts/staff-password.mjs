import {randomInt} from 'node:crypto';

const UPPER = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
const LOWER = 'abcdefghijkmnopqrstuvwxyz';
const DIGITS = '23456789';
const SYMBOLS = '!@#$%^&*_+-';
const ALL_CHARS = UPPER + LOWER + DIGITS + SYMBOLS;

function pick(charset) {
  return charset[randomInt(charset.length)];
}

export function generateStrongPassword(used) {
  for (;;) {
    const chars = [
      pick(UPPER), pick(UPPER), pick(UPPER),
      pick(LOWER), pick(LOWER), pick(LOWER),
      pick(DIGITS), pick(DIGITS), pick(DIGITS),
      pick(SYMBOLS), pick(SYMBOLS), pick(SYMBOLS),
    ];
    while (chars.length < 20) chars.push(pick(ALL_CHARS));
    for (let i = chars.length - 1; i > 0; i--) {
      const j = randomInt(i + 1);
      [chars[i], chars[j]] = [chars[j], chars[i]];
    }
    const candidate = chars.join('');
    if (!used.has(candidate)) {
      used.add(candidate);
      return candidate;
    }
  }
}
