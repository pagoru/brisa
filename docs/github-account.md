# GitHub account

Settings > GitHub (under Brisa, above Sync) shows who is signed in to GitHub, through the GitHub CLI (`gh`). The same sign-in appears in **New Project > From GitHub** when nobody is signed in.

- **Signed in**: the account name and the `gh` version, and **Sign out** (`gh auth logout --hostname github.com`).
- **Not signed in**: **Sign in with GitHub** runs `gh auth login --web --git-protocol https`. The browser opens, Brisa shows the one-time code to type there, and the page updates when you approve. **Cancel** stops it.
- **No `gh`**: the page says to install it (`brew install gh`, or cli.github.com) and has **check again**.

Brisa stores no tokens: they stay in `gh` and the system keychain. A password is never typed in Brisa. Repository lists, cloning and creating private repositories ([Git origin](git-origin.md), [New project](new-project.md)) use this account.

Code: `app/core/src/github.rs` (status, login, logout; the `github-login` event says how a login ended), `app/client/GithubAccount.tsx`.
