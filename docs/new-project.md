# New project

**New Project…** is in the header project menu, on the welcome screen and in Search Everywhere (double Shift). It has three tabs: **New** (first, the default) starts from a [language template](project-templates.md), then **From folder** and **From GitHub**.

## From folder

Choose a folder on this computer and press **Open**. If it is not a git repository, **Initialize git** runs `git init` first. Add origin from GitHub afterwards in the [Changes and Log cards](git-origin.md).

(Open Folder, ⌘O, still opens a folder with no questions asked.)

## From GitHub

- The list is every repository you can access through the GitHub CLI (`gh auth login`): your own, ones you collaborate on and your organizations', grouped by owner, newest push first. Each row shows the private flag and the date of the last push. Sign in from the tab or in [Settings > GitHub](github-account.md). Without `gh`, paste `owner/name` or an HTTPS or SSH address instead.
- Typing filters the list by owner, name and description. Clicking a row fills the box.
- Choose the folder to clone into; the project lands in `<folder>/<name>`. The name defaults to the repository's and can be changed. The last folder is remembered.
- The folder must not exist or must be empty. **Clone and Open** runs `git clone` and opens the result as a project tab.

Sign-in is the system's: credential helper, `gh auth setup-git` or an SSH key. Brisa stores no tokens and never prompts.

## Code

`app/core/src/projects.rs` (clone, repository list through `gh api user/repos?affiliation=owner,collaborator,organization_member`, init) and `app/client/NewProject.tsx`.
