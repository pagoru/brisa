/** Alphabetical order for the lists in Settings, by the name on screen. */
const { compare } = new Intl.Collator("en", { sensitivity: "base", numeric: true });

export const sorted = <T>(list: readonly T[], name: (it: T) => string): T[] =>
  [...list].sort((a, b) => compare(name(a), name(b)));
