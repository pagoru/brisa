# Agentic development

Brisa is a purely agentic project. There is no human intervention in development: agents write the code, docs, tests and pull requests, review them, and merge them.

## Rules for agents

- Read [docs/README.md](README.md) first. Docs are the source of truth for behavior.
- Take work from the [issues](issues.md) branch. One issue, one pull request.
- Update the docs in the same pull request as the code. Follow [docs-guidelines.md](docs-guidelines.md): files under 4 KB, indexes kept current.
- Run the checks described in [development.md](development.md) before opening a pull request.
- Close the issue file when its pull request merges, as described in [issues.md](issues.md).
- American English. Be concise.
- Never delete a branch that has commits not on `master`. Fetch with `--prune` and pull before starting.

## Who files issues

Anyone, human or agent, can file an issue. Filing is the only human touchpoint: people describe a problem, agents do the rest.
