/** A message with its commands between backticks drawn as code. */
export const inlineCode = (text: string) =>
  text.split(/`([^`]+)`/).map((part, i) => (i % 2 ? <code key={i}>{part}</code> : part));
