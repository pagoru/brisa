/** The CSS of a class, as the detail box beside the completion list. */
export function cssInfo(text: string | null) {
  if (!text) return null;
  const pre = document.createElement("pre");
  pre.className = "cm-class-css";
  pre.textContent = text;
  return pre;
}
