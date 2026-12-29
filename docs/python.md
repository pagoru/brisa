# Python

`.py` and `.pyi` files have syntax colors and an icon. In a project with a `pyproject.toml`, `requirements.txt`, `setup.py`, `Pipfile`, `pyrightconfig.json`, `main.py` or `manage.py`, Brisa starts a [language server](language-servers.md) for problems, hover, completion, definitions, usages and rename.

## Server

`pyright-langserver`, or else `basedpyright-langserver`, which also colors names by what they are. Settings > Languages [installs Pyright](language-install.md) with one click, from npm.

| Setting | Default |
| --- | --- |
| `languages.python.enabled` | `true` |
| `languages.python.path` | `""`: the one found |

## Virtual environment

When the project's folder has a `.venv`, the server runs with it activated, so completion finds its packages. An environment somewhere else is named in `pyrightconfig.json` (`venvPath` and `venv`). Restart the server after creating a `.venv`. The server runs the `.venv`'s `python`, so turn Python off for code you do not trust.

## Tasks

A folder lists in the Tasks card:

| Found | Task |
| --- | --- |
| `main.py` | `python3 main.py` |
| `manage.py` | `python3 manage.py runserver` |
| `pytest` named in `pyproject.toml` | `python3 -m pytest` |
| `[project.scripts]` or `[tool.poetry.scripts]` | the program |

With a `uv.lock` they run with `uv run`, with a `poetry.lock` with `poetry run`, and otherwise with the programs of `.venv` when there is one. A `.venv` is looked for up to the project's folder.

## Formatting

Ruff (`ruff format`), or Black when `pyproject.toml` has `[tool.black]` and nothing chooses Ruff. Saving formats only with a `ruff.toml`, `.ruff.toml`, `[tool.ruff]` or `[tool.black]`, and uses the installed program. Reformat Code (⌥⌘L) also uses the one in `.venv`. No selection.

## Gaps

No package search on PyPI and no debugger.

Code: `app/client/lsp/servers.ts`, `app/core/src/languages.rs`, `format/python.rs`, `findTasks.ts`.
