/** Reading what Docker says. Pure. */

export type Container = { name: string; project: string; service: string; state: string; health: string; status: string };
export type Service = { name: string; state: string; health: string; detail: string };

/** One JSON object per line, or a single list as older versions of Compose write. */
function objects(text: string): Record<string, any>[] {
  return text.split("\n").filter((line) => line.trim()).flatMap((line) => {
    try {
      return JSON.parse(line);
    } catch {
      // A warning among the lines.
      return [];
    }
  });
}

export const containers = (text: string): Container[] =>
  objects(text).map((c) => ({
    name: c.Name ?? c.Names ?? "",
    project: c.Project ?? /(?:^|,)com\.docker\.compose\.project=([^,]*)/.exec(c.Labels ?? "")?.[1] ?? "",
    service: c.Service ?? "",
    state: c.State ?? "",
    // `docker ps` has its own name for it, and says "none".
    health: (c.Health ?? c.HealthStatus ?? "").replace(/^none$/, ""),
    status: c.Status ?? "",
  }));

export const serviceNames = (text: string) => text.split("\n").map((line) => line.trim()).filter(Boolean).sort();

/** The most telling of several containers of one service first. */
const ORDER = ["restarting", "dead", "running", "paused", "created", "exited"];
const rank = (state: string) => (ORDER.indexOf(state) + ORDER.length + 1) % (ORDER.length + 1);

/** Every declared service with how it is, also the ones that never started. */
export function services(names: string[], found: Container[]): Service[] {
  return names.map((name) => {
    const own = found.filter((c) => c.service === name).sort((a, b) => rank(a.state) - rank(b.state));
    if (!own.length) return { name, state: "not created", health: "", detail: "" };
    const health = own.map((c) => c.health).find((h) => h && h !== "healthy") ?? own[0].health;
    return { name, state: own[0].state, health, detail: own.length > 1 ? `${own.length} containers` : own[0].status };
  });
}

/** By Compose project, in order; those of none last, under "". */
export function byProject(list: Container[]) {
  const names = [...new Set(list.map((c) => c.project))].sort((a, b) => (a && b ? a.localeCompare(b) : a ? -1 : 1));
  return names.map((name) => ({ name, list: list.filter((c) => c.project === name).sort((a, b) => a.name.localeCompare(b.name)) }));
}

/** Whether stopping it makes sense. */
export const isUp = ({ state }: Pick<Service, "state">) => ["running", "restarting", "paused"].includes(state);

/** Green, yellow, red or gray. */
export function mood({ state, health }: Pick<Service, "state" | "health">) {
  if (health === "unhealthy" || state === "dead" || state === "restarting") return "bad";
  if (health === "starting" || state === "paused") return "busy";
  return state === "running" ? "good" : "off";
}

const quote = (text: string) => `'${text.replaceAll("'", `'\\''`)}'`;

/** What to type into a terminal in the file's folder to follow the logs; nothing for a name that would press keys there. */
export function logsCommand(file: string, service?: string) {
  if (/[\x00-\x1f\x7f]/.test(file + (service ?? ""))) return;
  const name = file.slice(file.lastIndexOf("/") + 1);
  return `docker compose -f ${quote(name)} logs --follow --tail 200${service ? ` ${quote(service)}` : ""}`;
}

export const containerLogsCommand = (name: string) =>
  /[\x00-\x1f\x7f]/.test(name) ? undefined : `docker logs --follow --tail 200 ${quote(name)}`;
