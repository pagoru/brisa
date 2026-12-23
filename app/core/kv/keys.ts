/** Keys as a Deno KV file has them, to read what Deno does not tell: when an entry expires, and how many there are without reading them. */
import type { Key, Part } from "./value.ts";

const BYTES = 1, TEXT = 2, INTEGER = 0x14, DOUBLE = 0x21, FALSE = 0x26, TRUE = 0x27, LONG = 8;

function part(p: Part): number[] {
  if (typeof p === "boolean") return [p ? TRUE : FALSE];
  if (typeof p === "number") {
    const bytes = new Uint8Array(8);
    new DataView(bytes.buffer).setFloat64(0, p);
    // So that they sort as numbers do.
    return [DOUBLE, ...(bytes[0] & 0x80 ? bytes.map((b) => ~b) : bytes.map((b, i) => (i ? b : b | 0x80)))];
  }
  if (typeof p === "bigint") {
    const digits = (p < 0n ? -p : p).toString(16), hex = digits.length % 2 ? `0${digits}` : digits, size = p ? hex.length / 2 : 0;
    const bytes = Array.from({ length: size }, (_, i) => parseInt(hex.slice(i * 2, i * 2 + 2), 16) ^ (p < 0n ? 0xff : 0)), side = p < 0n ? -1 : 1;
    if (size <= LONG) return [INTEGER + side * size, ...bytes];
    return [INTEGER + side * (LONG + 1), p < 0n ? size ^ 0xff : size, ...bytes];
  }
  const bytes = typeof p === "string" ? new TextEncoder().encode(p) : p;
  return [typeof p === "string" ? TEXT : BYTES, ...Array.from(bytes).flatMap((b) => (b ? [b] : [0, 0xff])), 0];
}
export const encode = (key: Key) => Uint8Array.from(key.flatMap(part));

/** Where the first part of some bytes ends. */
function end(bytes: Uint8Array, from: number): number {
  const kind = bytes[from];
  if (kind === FALSE || kind === TRUE) return from + 1;
  if (kind === DOUBLE) return from + 9;
  if (kind > 0x0a && kind < 0x1e) {
    const size = Math.abs(kind - INTEGER);
    return size <= LONG ? from + 1 + size : from + 2 + (kind < INTEGER ? bytes[from + 1] ^ 0xff : bytes[from + 1]);
  }
  let at = from + 1;
  while (at < bytes.length && !(bytes[at] === 0 && bytes[at + 1] !== 0xff)) at += bytes[at] ? 1 : 2;
  return at + 1;
}
function read(bytes: Uint8Array): Part {
  const kind = bytes[0];
  if (kind === FALSE || kind === TRUE) return kind === TRUE;
  if (kind === DOUBLE) {
    const copy = bytes[1] & 0x80 ? bytes.slice(1).map((b, i) => (i ? b : b & 0x7f)) : bytes.slice(1).map((b) => ~b);
    return new DataView(copy.buffer).getFloat64(0);
  }
  if (kind > 0x0a && kind < 0x1e) {
    const below = kind < INTEGER, body = bytes.subarray(Math.abs(kind - INTEGER) > LONG ? 2 : 1);
    const size = Array.from(body, (b) => (below ? b ^ 0xff : b).toString(16).padStart(2, "0")).join("");
    const n = size ? BigInt(`0x${size}`) : 0n;
    return below ? -n : n;
  }
  const out: number[] = [];
  for (let i = 1; i < bytes.length - 1; i++) { out.push(bytes[i]); if (!bytes[i]) i++; }
  return kind === TEXT ? new TextDecoder().decode(Uint8Array.from(out)) : Uint8Array.from(out);
}
export function decode(bytes: Uint8Array): Key {
  const key: Key = [];
  for (let at = 0; at < bytes.length;) {
    const to = end(bytes, at);
    key.push(read(bytes.slice(at, to)));
    at = to;
  }
  return key;
}
/** The bytes of a key up to its part `n`. */
export function cut(bytes: Uint8Array, n: number): Uint8Array {
  let at = 0;
  for (let i = 0; i < n && at < bytes.length; i++) at = end(bytes, at);
  return bytes.slice(0, at);
}
/** Comes after every key that starts with `prefix`, and before all others. */
export const after = (prefix: Uint8Array) => Uint8Array.from([...prefix, 0xff]);
