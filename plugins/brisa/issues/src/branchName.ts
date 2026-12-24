/** The name GitHub would give: the number, then the title in lower case with dashes. Its cut of a long one is not known here. */
export function branchName(id: number, title: string) {
  const words = title.normalize("NFC").toLowerCase().replace(/['’`]/g, "").replace(/[^\p{L}\p{N}]+/gu, "-").replace(/^-+|-+$/g, "");
  return words ? `${id}-${words}` : String(id);
}

/** Made for this issue: its number, then a dash. `feat/12-…` counts too. */
export const isBranchOf = (branch: string, id: number) => (branch.split("/").pop() ?? "").startsWith(`${id}-`);

/** What `git check-ref-format --branch` allows. */
export const isValidBranch = (name: string) =>
  !!name && name !== "@" && !name.startsWith("-") && !/[\s\x00-\x1f\x7f~^:?*[\\]|\.\.|@\{|\/\/|^\/|\/$|\.$/.test(name) && name.split("/").every((part) => !part.startsWith(".") && !part.endsWith(".lock"));
