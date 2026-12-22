/** Byte, hash and address helpers shared by the server, game and explorer. */
const K = new Uint32Array(64);
const H0 = new Uint32Array(8);
{
  // First 32 fractional bits of the cube/square roots of the first primes.
  let n = 2;
  for (let i = 0; i < 64; n++) {
    let prime = true;
    for (let d = 2; d * d <= n; d++) if (n % d === 0) prime = false;
    if (!prime) continue;
    if (i < 8) H0[i] = (Math.sqrt(n) % 1) * 2 ** 32;
    K[i++] = (Math.cbrt(n) % 1) * 2 ** 32;
  }
}
const encoder = new TextEncoder();
export const utf8 = (text: string): Uint8Array<ArrayBuffer> =>
  encoder.encode(text) as Uint8Array<ArrayBuffer>;

/** Synchronous, so a ledger write can hash without yielding mid-transaction. */
export function sha256(input: string | Uint8Array): Uint8Array {
  const data = typeof input === "string" ? utf8(input) : input;
  const size = ((data.length + 8) >> 6) * 64 + 64;
  const padded = new Uint8Array(size);
  padded.set(data);
  padded[data.length] = 0x80;
  const view = new DataView(padded.buffer);
  view.setUint32(size - 8, Math.floor(data.length / 0x20000000));
  view.setUint32(size - 4, data.length << 3);
  const h = H0.slice(),
    w = new Uint32Array(64);
  const rot = (x: number, n: number) => (x >>> n) | (x << (32 - n));
  for (let at = 0; at < size; at += 64) {
    for (let i = 0; i < 16; i++) w[i] = view.getUint32(at + i * 4);
    for (let i = 16; i < 64; i++) {
      const a = w[i - 15],
        b = w[i - 2];
      w[i] =
        w[i - 16] +
        (rot(a, 7) ^ rot(a, 18) ^ (a >>> 3)) +
        w[i - 7] +
        (rot(b, 17) ^ rot(b, 19) ^ (b >>> 10));
    }
    let [a, b, c, d, e, f, g, z] = h;
    for (let i = 0; i < 64; i++) {
      const t1 =
        (z +
          (rot(e, 6) ^ rot(e, 11) ^ rot(e, 25)) +
          ((e & f) ^ (~e & g)) +
          K[i] +
          w[i]) |
        0;
      const t2 =
        ((rot(a, 2) ^ rot(a, 13) ^ rot(a, 22)) +
          ((a & b) ^ (a & c) ^ (b & c))) |
        0;
      z = g;
      g = f;
      f = e;
      e = (d + t1) | 0;
      d = c;
      c = b;
      b = a;
      a = (t1 + t2) | 0;
    }
    h[0] += a;
    h[1] += b;
    h[2] += c;
    h[3] += d;
    h[4] += e;
    h[5] += f;
    h[6] += g;
    h[7] += z;
  }
  const out = new Uint8Array(32);
  const result = new DataView(out.buffer);
  h.forEach((v, i) => result.setUint32(i * 4, v));
  return out;
}
export const hex = (bytes: Uint8Array) =>
  Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
export const hashHex = (input: string | Uint8Array) => hex(sha256(input));

/** JSON with sorted keys, so equal values always hash the same. */
export function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
  if (value && typeof value === "object")
    return `{${Object.entries(value)
      .filter(([, v]) => v !== undefined)
      .sort(([a], [b]) => (a < b ? -1 : 1))
      .map(([k, v]) => `${JSON.stringify(k)}:${canonical(v)}`)
      .join(",")}}`;
  return JSON.stringify(value ?? null);
}

export function toBase64(bytes: Uint8Array): string {
  let text = "";
  for (let i = 0; i < bytes.length; i += 0x8000)
    text += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(text);
}
export function fromBase64(text: string): Uint8Array<ArrayBuffer> {
  const raw = atob(text);
  const out = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}

const ALPHABET = "abcdefghijklmnopqrstuvwxyz234567";
const PREFIX = "sppc1";
function base32(bytes: Uint8Array) {
  let out = "",
    bits = 0,
    value = 0;
  for (const b of bytes) {
    value = ((value << 8) | b) & 0xffff;
    bits += 8;
    while (bits >= 5) out += ALPHABET[(value >>> (bits -= 5)) & 31];
  }
  if (bits) out += ALPHABET[(value << (5 - bits)) & 31];
  return out;
}
/** Public key plus a two-byte checksum, so a mistyped address is refused. */
export function addressOf(publicKey: Uint8Array): string {
  const bytes = new Uint8Array(34);
  bytes.set(publicKey);
  bytes.set(sha256(publicKey).subarray(0, 2), 32);
  return PREFIX + base32(bytes);
}
/** The address's public key, or undefined when it is not a valid address. */
export function keyOf(address: unknown): Uint8Array<ArrayBuffer> | undefined {
  if (typeof address !== "string" || !/^sppc1[a-z2-7]{55}$/.test(address))
    return undefined;
  const out = new Uint8Array(32);
  let bits = 0,
    value = 0,
    at = 0;
  for (const c of address.slice(PREFIX.length)) {
    value = ((value << 5) | ALPHABET.indexOf(c)) & 0xffff;
    bits += 5;
    if (bits >= 8 && at < 32) out[at++] = (value >>> (bits -= 8)) & 255;
    else if (bits >= 8) bits -= 8;
  }
  return addressOf(out) === address ? out : undefined;
}
export const shortAddress = (address: string) =>
  `${address.slice(0, 9)}…${address.slice(-4)}`;
