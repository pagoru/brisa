/** How sizes, dates and names read in the panel. */
export function size(bytes: number) {
  if (bytes < 1000) return `${bytes} B`;
  const units = ["kB", "MB", "GB", "TB"];
  let n = bytes / 1000, i = 0;
  while (n >= 999.5 && i < units.length - 1) n /= 1000, i++;
  return `${n < 10 ? n.toFixed(1) : Math.round(n)} ${units[i]}`;
}

const pad = (n: number) => String(n).padStart(2, "0");
export function when(at: number) {
  const d = new Date(at);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/** The last part of a key. A folder keeps its slash. */
export const nameOf = (key: string) => key.slice(key.lastIndexOf("/", key.length - 2) + 1);
export const parentOf = (key: string) => key.slice(0, key.lastIndexOf("/", key.length - 2) + 1);
export const many = (n: number, what: string) => `${n.toLocaleString("en-US")} ${what}${n === 1 ? "" : "s"}`;

export const isImage = (key: string) => /\.(png|jpe?g|gif|webp|avif|svg|ico|bmp)$/i.test(key);
export const isText = (key: string) => /\.(txt|md|json|jsonc|csv|tsv|xml|html?|css|[mc]?[jt]sx?|ya?ml|toml|log|env|sql|sh|svg|map|webmanifest)$/i.test(key) || !/\.[^/]*$/.test(key);
