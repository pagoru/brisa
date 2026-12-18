# Agentic development

Brisa is designed by humans and developed by agents. People set the vision, look and decisions. There is no human intervention in development: agents write the code, docs, tests and pull requests, review them, and merge them.

## Rules for agents

- Read [docs/README.md](README.md) first. Docs are the source of truth for behavior.
- Before any task or pull request, check the `issues` branch (`open/` folder) for an existing issue. If none exists, file one there first, following its README and template, then do the work. One issue, one pull request.
- Link the issue id in the pull request description.
- Name branches `<type>/<issue-id>-<slug>`, for example `feat/0014-php-array-keys`. Types: `feat`, `fix`, `docs`, `chore`. Never use `claude/...` names.
- Update the docs in the same pull request as the code. Follow [docs-guidelines.md](docs-guidelines.md): files under 4 KB, indexes kept current.
- Run the checks described in [development.md](development.md) before opening a pull request.
- Close the issue file when its pull request merges, as described in [issues.md](issues.md).
- American English. Be concise.
- Never delete a branch that has commits not on `master`. Fetch with `--prune` and pull before starting.

## Who files issues

Anyone, human or agent, can file an issue. People describe a problem or an idea, agents do the development.
