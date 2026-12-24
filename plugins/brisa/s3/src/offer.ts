import * as s3 from "./api";
import type { PluginApis, S3Place } from "@brisa/api";
import { ask } from "@brisa/parts/dialog";
import { problem } from "@brisa/parts/plugins/host/errors";
import { plainly } from "@brisa/parts/plugins/host/offering";

/** What this panel gives to other plugins: `brisa.plugins.use("s3")`. docs/plugins/panels has it. Each calls what the panel itself calls, so it works with the panel closed too. */
export const offerTo = (root: string) => (): PluginApis["s3"] => {
  const connection = async (id: string) => {
    const it = (await plainly(s3.connections(root))).find((it) => it.id === id || it.name === id);
    if (!it) throw problem("not-found", `There is no connection “${id}”`);
    return it;
  };
  /** The same limits as in the panel: read only is read only, and production is asked for. */
  const change = async (id: string, what: string) => {
    const it = await connection(id);
    if (it.readOnly) throw problem("not-allowed", `${it.name} is read only`);
    if (it.stage === "production" && !(await ask(what, { title: `Change ${it.name}?`, kind: "warning", okLabel: "Change" }))) throw problem("cancelled", "Nothing was changed");
    return it.id;
  };
  const at = ({ bucket, key }: S3Place, id: string) => ({ id, bucket, prefix: key });
  return {
    connections: async () => (await plainly(s3.connections(root))).map(({ id, name, stage, readOnly }) => ({ id, name, stage, readOnly })),
    buckets: async (id) => (await plainly(s3.buckets((await connection(id)).id))).map(({ name }) => name),
    list: async (place, next) => {
      const { folders, files, next: more } = await plainly(s3.list(at(place, (await connection(place.connection)).id), false, next));
      return { folders, files: files.map(({ key, size, modified }) => ({ key, size, modified })), next: more };
    },
    readText: async ({ connection: id, bucket, key }) => {
      const found = await plainly(s3.preview((await connection(id)).id, bucket, key));
      if (found.kind !== "text") throw problem("failed", `${key} is no text, or it is too long`);
      return found.text;
    },
    write: async ({ connection: id, bucket, key }, text) => plainly(s3.write(await change(id, `Write ${key} in ${bucket}`), bucket, key, text)),
    remove: async ({ connection: id, bucket, key }) => plainly(s3.removeKeys(await change(id, `Delete ${key} in ${bucket}`), bucket, [key])),
    share: async ({ connection: id, bucket, key }, seconds) => (await plainly(s3.share((await connection(id)).id, bucket, key, seconds, false, false))).url,
  };
};
