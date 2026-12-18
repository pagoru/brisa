/** Copies the path of a file, from the Project card and the tabs. */

/** The path from the project folder. `undefined` for a file outside it. */
export const relativePath = (root: string, path: string) =>
  path.startsWith(`${root}/`) ? path.slice(root.length + 1) : undefined;

export const copyText = (text: string) => void navigator.clipboard.writeText(text).catch(() => {});

export function pathItems(root: string, path: string, copy = copyText) {
  const relative = relativePath(root, path);
  return [
    { label: "Copy Path", run: () => copy(path) },
    ...(relative === undefined ? [] : [{ label: "Copy Relative Path", run: () => copy(relative) }]),
  ];
}
