import { repoKey } from "../sync/projects";

/** `owner/name` of a GitHub address; empty for another host. */
export const githubRepo = (origin?: string | null) => {
  const [host, ...path] = (repoKey(origin ?? "") ?? "").split("/");
  return host === "github.com" ? path.join("/") : "";
};
