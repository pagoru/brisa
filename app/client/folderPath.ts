/**
 * A folder as the rest of Brisa expects it: without a slash at the end. The folder picker of the Linux desktop
 * portal adds one, and then `${root}/` is not the start of any file of the project.
 */
export function folderPath(path: string) {
  const windows = /^([A-Za-z]:|\\\\)/.test(path);
  const short = path.replace(windows ? /[\\/]+$/ : /\/+$/, "");
  // `/` and `C:\` are folders too.
  return !short || short.endsWith(":") ? path : short;
}

/** The same for a list, each folder once. */
export const folderPaths = (paths: string[]) => [...new Set(paths.map(folderPath))];
