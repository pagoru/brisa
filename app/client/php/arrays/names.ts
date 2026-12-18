/** Which names a PHP file declares and calls, read the same way as `php_index.rs` does for files on disk. */
export type Names = { declares: string[]; calls: string[] };

const found = (text: string, pattern: RegExp) => [...new Set([...text.matchAll(pattern)].map((it) => it[1].toLowerCase()))];

export const namesIn = (text: string): Names => ({
  declares: found(text, /\b(?:function\s+&?|class\s+|interface\s+|trait\s+|enum\s+)\s*([A-Za-z_]\w*)/gi),
  calls: found(text, /\b([A-Za-z_]\w*)\s*\(/g),
});
