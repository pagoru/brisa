/** For tests: the files of Brisa with an ending, in the program and in the plugins that come with it. */
export function* sources(ending = /\.css$/, folders = [new URL("./", import.meta.url), new URL("../../plugins/brisa/", import.meta.url)]): Generator<URL> {
  for (const folder of folders) {
    for (const entry of Deno.readDirSync(folder)) {
      if (entry.isDirectory) yield* sources(ending, [new URL(`${entry.name}/`, folder)]);
      else if (ending.test(entry.name) && !/\.test\.ts$/.test(entry.name)) yield new URL(entry.name, folder);
    }
  }
}
