# Docker

The Docker card lists the services of the project's Compose files with their state. Open it from the [rail](rail.md) or Search actions.

- Files: `compose.yaml`, `compose.yml`, `docker-compose.yml` or `docker-compose.yaml`, in the project and up to three folders down. The first one of a folder counts, as in Compose. Click its name to open it.
- Each service shows its state (running, exited, not created...) and health. Green runs, yellow is starting or paused, red is unhealthy, dead or restarting.
- **Up**, **Stop**, **Restart** and **Remove** act on one service. In the file's row they act on all of them, with **Down** (`docker compose down`) in place of Remove. Up runs `docker compose up -d`, which may download or build images first. They run as [background tasks](background-tasks.md), where a failure says what Docker said.
- **Logs** follows the last 200 lines in a terminal card.
- **Every container of this computer** also lists the other containers, by Compose project, with **Start**, **Stop**, **Restart**, **Remove** and **Logs**. It is on by itself when the project has no Compose file.
- Remove and Down ask first. They stop the containers in order and keep named volumes; anything written outside a volume is lost.

In a narrow card, long names shorten and only the buttons that apply show, below the name when they do not fit.

The state refreshes every 4 seconds while the card is in sight, and waits while you type.

## Requirements

Docker with Compose v2, running. If Docker or Compose is missing, stopped or not allowed for your user, the card says how to fix it.

## Limits

- Each file is used alone: overrides such as `compose.override.yaml` and projects made of several files are not combined.
- Services of a profile that is not active are not listed.

## Code

`app/core/src/docker.rs` (runs `docker`), `plugins/brisa/docker/src/compose.ts` (reads its answers), `DockerCard.tsx`. Tests: `plugins/brisa/docker/src/compose.test.ts`, and in `docker.rs`.
