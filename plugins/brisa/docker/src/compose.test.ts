import { byProject, containerLogsCommand, containers, isUp, logsCommand, mood, serviceNames, services } from "./compose.ts";

const equal = (actual: unknown, expected: unknown) => {
  if (JSON.stringify(actual) !== JSON.stringify(expected)) {
    throw new Error(`${JSON.stringify(actual)} is not ${JSON.stringify(expected)}`);
  }
};
const web = { Name: "p-web-1", Service: "web", State: "running", Health: "healthy", Status: "Up 2 minutes (healthy)" };
const job = { Name: "p-job-1", Service: "job", State: "exited", Health: "", Status: "Exited (0) 1 hour ago" };

Deno.test("reads both ways Compose writes its containers", () => {
  const lines = containers(`${JSON.stringify(web)}\n${JSON.stringify(job)}\n`);
  equal(lines, containers(JSON.stringify([web, job])));
  equal(lines.map((c) => [c.service, c.state]), [["web", "running"], ["job", "exited"]]);
  equal(containers(""), []);
  equal(containers('{"Names":"a","HealthStatus":"none"}\n{"Names":"b","HealthStatus":"unhealthy"}').map((c) => c.health), ["", "unhealthy"]);
  equal(containers('time="x" level=warning\n{"Names":"lone","State":"running"}').map((c) => c.name), ["lone"]);
});

Deno.test("every declared service shows, also one that never started", () => {
  const found = services(serviceNames("web\njob\ndb\n"), containers(JSON.stringify([web, job])));
  equal(found.map((s) => [s.name, s.state, mood(s)]), [["db", "not created", "off"], ["job", "exited", "off"], ["web", "running", "good"]]);
});

Deno.test("with several containers the worst one counts", () => {
  const sick = { ...web, Name: "p-web-2", Health: "unhealthy" };
  const [one] = services(["web"], containers(JSON.stringify([web, sick])));
  equal([one.health, one.detail, mood(one)], ["unhealthy", "2 containers", "bad"]);
  const [again] = services(["web"], containers(JSON.stringify([web, { ...web, State: "restarting", Health: "" }])));
  equal([again.state, mood(again)], ["restarting", "bad"]);
});

Deno.test("logs are followed in the file's folder, and no name types keys", () => {
  equal(logsCommand("/p/it's/compose.yaml", "web"), "docker compose -f 'compose.yaml' logs --follow --tail 200 'web'");
  equal(logsCommand("/p/compose.yaml"), "docker compose -f 'compose.yaml' logs --follow --tail 200");
  equal(logsCommand("/p/compose.yaml", "a\nrm"), undefined);
});

Deno.test("containers group by the Compose project in their labels", () => {
  const one = (Names: string, Labels: string) => JSON.stringify({ Names, Labels, State: "exited" });
  const list = containers([
    one("lone", "a=b"),
    one("z-web", "x=1,com.docker.compose.project=shop,y=2"),
    one("z-db", "com.docker.compose.project=shop"),
    one("api", "com.docker.compose.project=api,com.docker.compose.project.config_files=/x"),
  ].join("\n"));
  equal(byProject(list).map((g) => [g.name, g.list.map((c) => c.name)]), [["api", ["api"]], ["shop", ["z-db", "z-web"]], ["", ["lone"]]]);
});

Deno.test("what can be stopped, and one container's logs", () => {
  equal(["running", "paused", "restarting", "exited", "created", "not created"].map((state) => isUp({ state })), [true, true, true, false, false, false]);
  equal(containerLogsCommand("web-1"), "docker logs --follow --tail 200 'web-1'");
  equal(containerLogsCommand("a\nb"), undefined);
});
