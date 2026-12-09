# New project

**New Project…** is in the header project menu, on the welcome screen and in Search Everywhere (double Shift). It has two tabs.

## From folder

Choose a folder on this computer and press **Open**. If it is not a git repository, **Initialize git** runs `git init` first. Add origin from GitHub afterwards in the [Git card](git-origin.md).

(Open Folder, ⌘O, still opens a folder with no questions asked.)

## From GitHub

- The list is your repositories from the GitHub CLI (`gh auth login`), newest push first. Without `gh`, paste `owner/name` or an HTTPS or SSH address instead.
- Typing filters the list. Clicking a row fills the box.
- Choose the folder to clone into; the project lands in `<folder>/<name>`. The name defaults to the repository's and can be changed. The last folder is remembered.
- The folder must not exist or must be empty. **Clone and Open** runs `git clone` and opens the result as a project tab.

Sign-in is the system's: credential helper, `gh auth setup-git` or an SSH key. Brisa stores no tokens and never prompts.

## Code

`app/core/src/projects.rs` (clone, repository list, init) and `app/client/NewProject.tsx`.
