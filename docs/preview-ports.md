# Preview: listening ports

The preview offers the servers of a project's terminals and tasks. Two sources:

1. **Listening ports** (first choice). Every second, with the terminal job poll (`app/client/jobs.ts`), the `pty_ports` command (`app/core/src/ports.rs`) walks the process tree under each terminal's shell (`ps -A -o pid=,ppid=`) and looks up listening TCP sockets (`lsof -nP -iTCP -sTCP:LISTEN`, or `ss -ltnp` if `lsof` is missing). macOS and Linux; on Windows it returns nothing.
2. **Terminal output** (fallback, and for paths and restarts). Addresses printed by the terminal are still parsed (`app/client/preview/servers.ts`).

Settings > Preview > Detect listening ports (`preview.detectPorts`, on by default) turns source 1 off everywhere: ports are not read and the ones found are removed. `preview.detect` in `brisa.json` turns off detection and rendering for one project.

A port that nothing printed is offered as `http://localhost:PORT`, after printed addresses. A port already printed keeps its printed URL. A port that stops listening, or whose terminal closes, is removed. Background jobs (`&`) are included, since they are in the process tree.
