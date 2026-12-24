/** What differs between the services that speak S3. */
import type { Connection, Kind, Stage } from "./api";

export type About = {
  name: string;
  /** `{}` is the account or the region. */
  endpoint: string;
  regions: string[];
  /** Keeps old versions of files. */
  versions: boolean;
  /** Whether its S3 side says if a bucket is public. */
  policy: boolean;
};
export const KINDS: Record<Kind, About> = {
  aws: { name: "Amazon S3", endpoint: "", regions: ["us-east-1", "us-east-2", "us-west-1", "us-west-2", "ca-central-1", "eu-west-1", "eu-west-2", "eu-west-3", "eu-central-1", "eu-central-2", "eu-north-1", "eu-south-1", "eu-south-2", "sa-east-1", "mx-central-1", "ap-south-1", "ap-southeast-1", "ap-southeast-2", "ap-northeast-1", "ap-northeast-2", "ap-northeast-3", "ap-east-1", "me-central-1", "me-south-1", "il-central-1", "af-south-1"], versions: true, policy: true },
  r2: { name: "Cloudflare R2", endpoint: "https://{}.r2.cloudflarestorage.com", regions: ["auto"], versions: false, policy: false },
  spaces: { name: "DigitalOcean Spaces", endpoint: "https://{}.digitaloceanspaces.com", regions: ["nyc3", "sfo3", "ams3", "fra1", "sgp1"], versions: true, policy: true },
  b2: { name: "Backblaze B2", endpoint: "https://s3.{}.backblazeb2.com", regions: ["us-west-004", "us-east-005", "eu-central-003"], versions: true, policy: true },
  other: { name: "Another server", endpoint: "", regions: ["us-east-1"], versions: true, policy: true },
};
export const STAGES: Record<Stage, string> = { local: "Local", staging: "Staging", production: "Production" };

export const isLocal = (endpoint: string) => /^https?:\/\/(localhost|127\.|\[::1\]|[^/]*\.localhost)/i.test(endpoint);

export const empty = (): Connection => ({
  id: "", name: "", kind: "aws", endpoint: "", region: "us-east-1", pathStyle: false, signIn: "typed", keyName: "S3_ACCESS_KEY_ID", secretName: "S3_SECRET_ACCESS_KEY",
  profile: "", keep: "synced", buckets: [], stage: "staging", readOnly: false, where: "all", refresh: null, sites: {},
});

/** In every project and on the user's other computers. Keys that are in the project's `.env` are copied when it is saved. */
export const everywhere = (c: Connection): Connection => ({ ...c, where: "all", keep: "synced" });

/** Those that only work here because their keys are in this project's `.env`. Storage on this computer belongs to it. */
export const hereOnly = (all: Connection[]) => all.filter((c) => c.where === "project" && c.signIn === "env" && !isLocal(c.endpoint));
/** `Backups, Releases and Static`. */
export const names = (some: Connection[]) => some.map((c) => c.name).join(", ").replace(/, ([^,]*)$/, " and $1");

/** Without the scheme, for the list. */
export const hostOf = (c: Connection) => c.kind === "aws" ? c.region : c.endpoint.replace(/^https?:\/\//, "").replace(/^([0-9a-f]{6})[0-9a-f]{26}/, "$1…");

/** Where a file is on the web. The address of the bucket's site, when it has one. */
export function urlOf(c: Connection, bucket: string, key: string) {
  const path = key.split("/").map(encodeURIComponent).join("/"), site = c.sites[bucket];
  if (site) return `${site.replace(/\/+$/, "")}/${path}`;
  const base = c.kind === "aws" ? `https://s3.${c.region}.amazonaws.com` : c.endpoint.replace(/\/+$/, "");
  return c.pathStyle ? `${base}/${bucket}/${path}` : `${base.replace("://", `://${bucket}.`)}/${path}`;
}
