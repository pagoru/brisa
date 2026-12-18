/** Composer tasks of projects whose PHP is in a Docker container. */
import { phpPlace, type PhpPlace } from "../backend";
import { setting } from "../settings/store";

const quote = (text: string) => `'${text.replaceAll("'", `'\\''`)}'`;

/** `command` as typed in this computer's shell to run in the container. */
export const inContainer = (command: string, { container, dir }: PhpPlace) =>
  container ? `docker exec -it${dir ? ` -w ${quote(dir)}` : ""} ${quote(container)} ${command}` : command;

/** The version in what `php --version` says, such as 8.3.6. */
export const phpVersion = (said: string | null | undefined) => /\bPHP (\d+\.\d+\.\d+)/.exec(said ?? "")?.[1] ?? "";

/** What to type for a task: Composer's go to the container that has it, the other ones are as they are. */
export async function placed(root: string, cwd: string, command: string) {
  if (!command.startsWith("composer ")) return command;
  return inContainer(command, await phpPlace(root, cwd, "composer", setting("languages.php.container")));
}
