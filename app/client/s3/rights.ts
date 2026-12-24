/** What a policy allows: read and written as a table of buckets, and asked for one action. Policies are those of S3, in JSON. */
export type Grant = { /** `*` is all. */ bucket: string; /** Only what is in it, as `invoices/`. Empty is the whole bucket. */ folder: string; read: boolean; write: boolean; remove: boolean };
type Statement = { Effect?: string; Action?: string | string[]; Resource?: string | string[]; Condition?: unknown; [key: string]: unknown };

const READ_BUCKET = ["s3:GetBucketLocation", "s3:ListBucket"], READ = ["s3:GetObject"];
const WRITE = ["s3:AbortMultipartUpload", "s3:ListMultipartUploadParts", "s3:PutObject"], REMOVE = ["s3:DeleteObject"];
const ARN = "arn:aws:s3:::";
const listed = (v?: string | string[]) => v === undefined ? [] : [v].flat();

export function policyOf(grants: Grant[]) {
  const Statement = grants.filter((g) => g.bucket && (g.read || g.write || g.remove)).flatMap((g) => [
    ...(g.read ? [{ Effect: "Allow", Action: READ_BUCKET, Resource: [ARN + g.bucket], ...(g.folder && { Condition: { StringLike: { "s3:prefix": ["", `${g.folder}*`] } } }) }] : []),
    { Effect: "Allow", Action: [...(g.read ? READ : []), ...(g.write ? WRITE : []), ...(g.remove ? REMOVE : [])], Resource: [`${ARN}${g.bucket}/${g.folder}*`] },
  ]);
  return `${JSON.stringify({ Version: "2012-10-17", Statement }, null, 2)}\n`;
}

function statements(text: string): Statement[] | undefined {
  try {
    const all = JSON.parse(text)?.Statement;
    return Array.isArray(all) ? all : all ? [all] : undefined;
  } catch {
    return undefined;
  }
}

/** The same for every order: servers write the names and lists of a policy in their own. */
const plain = (value: unknown): string => Array.isArray(value) ? `[${value.map(plain).sort()}]` : value && typeof value === "object" ? `{${Object.entries(value).filter(([k, v]) => v !== "" || (k !== "ID" && k !== "Sid")).map(([k, v]) => `${k}:${plain(v)}`).sort()}}` : JSON.stringify(value);

export const samePolicy = (a: string, b: string) => plain(JSON.parse(a)) === plain(JSON.parse(b));

/** The table that writes this very policy. Nothing, when the policy says more than a table can. */
export function grantsOf(text: string): Grant[] | undefined {
  const all = statements(text);
  if (!all) return;
  const grants = all.flatMap((s): Grant[] => {
    const [, bucket, folder] = /^arn:aws:s3:::([^/]+)\/(.*)\*$/.exec(listed(s.Resource)[0] ?? "") ?? [], actions = listed(s.Action);
    return bucket ? [{ bucket, folder, read: actions.includes(READ[0]), write: actions.includes("s3:PutObject"), remove: actions.includes(REMOVE[0]) }] : [];
  });
  return plain(JSON.parse(policyOf(grants))) === plain(JSON.parse(text)) ? grants : undefined;
}

/** What is wrong with a policy, before the server says so. */
export function wrongPolicy(text: string) {
  try {
    JSON.parse(text);
  } catch (e) {
    return `It is not JSON: ${(e as Error).message}`;
  }
  const all = statements(text);
  if (!all?.length) return "It has no statements, so it allows nothing.";
  for (const [i, s] of all.entries()) {
    if (s.Effect !== "Allow" && s.Effect !== "Deny") return `Statement ${i + 1}: Effect is Allow or Deny.`;
    if (!listed(s.Action).length && !s.NotAction) return `Statement ${i + 1} has no Action.`;
    if (!listed(s.Resource).length && !s.NotResource && !listed(s.Action).every((a) => /^(admin|kms|sts):/.test(a))) return `Statement ${i + 1} has no Resource.`;
  }
  return "";
}

const fits = (pattern: string, text: string) => new RegExp(`^${pattern.replace(/[.+^${}()|[\]\\]/g, "\\$&").replaceAll("*", ".*").replaceAll("?", ".")}$`).test(text);

/** Whether these policies together allow it. A Deny always wins, and what nobody allows is denied. */
export function allows(policies: string[], action: string, resource: string) {
  let yes = false;
  for (const s of policies.flatMap((p) => statements(p) ?? [])) {
    if (!listed(s.Action).some((a) => fits(a, action)) || !listed(s.Resource).some((r) => fits(r.replace(ARN, ""), resource))) continue;
    if (s.Effect === "Deny" && !s.Condition) return false;
    if (s.Effect === "Allow") yes = true;
  }
  return yes;
}
export const isAdmin = (policies: string[]) => policies.some((p) => (statements(p) ?? []).some((s) => s.Effect === "Allow" && listed(s.Action).includes("admin:*")));

/** What they may do in a bucket, and in folders of it where that is another thing. `limits` have to allow it too: a key
 *  never does more than its user. */
export function rightsIn(policies: string[], bucket: string, limits?: string[]): Grant[] {
  const may = (action: string, folder: string) => [policies, limits ?? policies].every((all) => allows(all, action, `${bucket}/${folder}any`));
  const ask = (folder: string) => ({ bucket, folder, read: may("s3:GetObject", folder), write: may("s3:PutObject", folder), remove: may("s3:DeleteObject", folder) });
  const all = ask(""), folders = new Set([...policies, ...limits ?? []].flatMap((p) => grantsOf(p) ?? []).filter((g) => g.folder && (g.bucket === bucket || g.bucket === "*")).map((g) => g.folder));
  const same = (g: Grant) => g.read === all.read && g.write === all.write && g.remove === all.remove;
  return [all, ...[...folders].map(ask).filter((g) => !same(g))].filter((g) => g.read || g.write || g.remove);
}

/** Ready-made permissions, for who does not want to learn how policies are written. */
export type Recipe = { id: string; name: string; about: string } & Pick<Grant, "read" | "write" | "remove">;
export const recipes: Recipe[] = [
  { id: "app", name: "Work with files", about: "See, upload, replace and delete. What most apps need.", read: true, write: true, remove: true },
  { id: "keep", name: "Add, never delete", about: "See and upload, but not delete. Good for backups and invoices.", read: true, write: true, remove: false },
  { id: "look", name: "Only look", about: "See the list and download. Nothing can be changed.", read: true, write: false, remove: false },
  { id: "drop", name: "Only upload", about: "Put files in without seeing what is there. Good for forms and other people.", read: false, write: true, remove: false },
];
export const recipeOf = (g: Pick<Grant, "read" | "write" | "remove">) => recipes.find((r) => r.read === g.read && r.write === g.write && r.remove === g.remove);

const and = (all: string[]) => all.length < 2 ? all.join("") : `${all.slice(0, -1).join(", ")} and ${all[all.length - 1]}`;
/** Without where. */
export const verbs = (g: Pick<Grant, "read" | "write" | "remove">) => {
  const can = and([...(g.read ? ["see"] : []), ...(g.write ? ["upload"] : []), ...(g.remove ? ["delete"] : [])]);
  return `${can} files${g.read && g.write && g.remove ? "" : !g.read ? ", but not see them" : g.write ? ", but not delete them" : g.remove ? ", but not upload them" : ", but not change them"}`;
};

/** In plain words: what these allow, and what they do not. */
export function wordsOf(grants: Grant[]) {
  const by = new Map<string, string[]>();
  for (const g of grants) if (g.read || g.write || g.remove) by.set(verbs(g), [...new Set([...(by.get(verbs(g)) ?? []), g.bucket === "*" ? (g.folder ? `${g.folder} of every bucket` : "every bucket") : g.folder ? `${g.bucket}/${g.folder}` : g.bucket])]);
  if (!by.size) return "Allows nothing yet.";
  const parts = [...by].map(([words, all]) => `${words}${words.includes(", but") ? "," : ""} in ${and(all)}`);
  return `Can ${parts.join("; and ")}.${grants.some((g) => g.bucket === "*" && !g.folder) ? " New buckets count too." : ""}`;
}

const KNOWN: Record<string, string> = {
  consoleAdmin: "Can do everything: files, buckets, users and the server itself.",
  readwrite: "Can do everything with every file and bucket, but not manage users or the server.",
  readonly: "Can download files of every bucket, but not list them.",
  consolereadonly: "Can list and download files of every bucket. Nothing can be changed.",
  writeonly: "Can only upload, to every bucket.",
  diagnostics: "Can look at the health of the server, but not at files.",
};
export function describe(text: string, name = "") {
  if (KNOWN[name]) return KNOWN[name];
  const grants = grantsOf(text);
  if (grants) return wordsOf(grants);
  if (isAdmin([text])) return KNOWN.consoleAdmin;
  const all = statements(text);
  if (!all) return "It cannot be read.";
  const no = all.filter((s) => s.Effect === "Deny").length;
  return `Written by hand: ${all.length} ${all.length === 1 ? "rule" : "rules"}${no ? `, ${no} of them to forbid something` : ""}. See it as JSON.`;
}

/** Several together, as one has them: their own and those of their groups. */
export function summary(all: { name: string; text: string }[]) {
  if (!all.length) return "Nothing. It has no permission yet.";
  if (isAdmin(all.map((p) => p.text))) return KNOWN.consoleAdmin;
  const grants = all.flatMap((p) => grantsOf(p.text) ?? []), rest = all.filter((p) => !grantsOf(p.text));
  return [...(grants.length ? [wordsOf(grants)] : []), ...rest.map((p) => describe(p.text, p.name))].join(" ");
}

/** A name for a permission that says what it is: `look-invoices`. */
export const nameFor = (grants: Grant[]) => `${recipeOf(grants[0])?.id ?? "custom"}-${grants[0].bucket === "*" ? "everything" : grants.length > 1 ? `${grants[0].bucket}-and-${grants.length - 1}-more` : [grants[0].bucket, ...grants[0].folder.split("/").filter(Boolean)].join("-")}`.replace(/[^A-Za-z0-9_-]/g, "-");
/** The rule for names of keys: 32 letters at most, and the first one is a letter. */
export const slug = (text: string) => text.normalize("NFD").toLowerCase().replace(/[^a-z0-9_-]+/g, "-").replace(/^[^a-z]+|-+$/g, "").slice(0, 32);
