/** Ids like the ones that an app makes. */
const LETTERS = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";
export const isUlid = (v: unknown) => typeof v === "string" && /^[0-7][0-9A-HJKMNP-TV-Z]{25}$/.test(v);
export const isUuid = (v: unknown) => typeof v === "string" && /^[\da-f]{8}(-[\da-f]{4}){3}-[\da-f]{12}$/.test(v);
export function ulid(at = Date.now()) {
  let time = "";
  for (let i = 0, t = at; i < 10; i++, t = Math.floor(t / 32)) time = LETTERS[t % 32] + time;
  return time + Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => LETTERS[b % 32]).join("");
}
export const tag = () => ulid().slice(-5).toLowerCase();
