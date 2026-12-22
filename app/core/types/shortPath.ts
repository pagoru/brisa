/** How a file is named in the hover card: its package path for a library, its project path otherwise. */
export const shortPath = (root: string, file: string) =>
  file
    .replace(/^.*\/\.brisa\/types\/remote\//, "")
    .replace(/^.*\/node_modules\//, "")
    // Deno's global cache: <DENO_DIR>/npm/<registry host>/<package>/<version>/...
    .replace(/^.*\/npm\/[^/]+\.[^/]+\/(?=(?:@[^/]+\/)?[^/]+\/\d+\.\d+\.\d+[^/]*\/)/, "")
    .replace(`${root}/`, "")
    .replace(/^\/(Users|home)\/[^/]+/, "~");
