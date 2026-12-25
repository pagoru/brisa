# Git: history, remotes and conflicts

Part of the [Changes and Log cards](git.md).

## Remotes

| Button | What it does |
| --- | --- |
| Fetch | Fetches every remote and prunes branches deleted there. Local branches stay |
| Pull | With rebase or with merge. Uncommitted changes are set aside and put back |
| Push | Lists the commits first. Goes to the branch of the same name and tracks it |
| ⋯ | Stash all changes, or bring back the latest stash |

Open projects also fetch and prune by themselves when opened and every 5 minutes (Settings > Git, 0 turns it off). A project without a repository is skipped. A failure opens no dialog: it is listed once in [Background Tasks](background-tasks.md).

If the remote branch has commits yours lacks, Push offers a force push. Git still refuses (`--force-with-lease --force-if-includes`) when those commits were never in your branch.

## Commits

Right-click in the log:

- **Cherry-Pick**, **Revert**: one or several commits; the question lists them in order.
- **Checkout**: leaves you on no branch.
- **Reset to Here**: soft, mixed, keep or hard, each explained, with how many commits leave the branch. Hard first puts uncommitted changes, new files included, in a stash.
- **Rebase Interactively from Here**.

## Rebase

Right-click a branch for **Rebase onto**, or a commit to rewrite from there. Both open the same list, oldest first:

- Per commit: pick, reword, squash (joins messages), fixup (keeps the earlier message) or drop.
- Drag rows or use the arrows to reorder.
- The preview shows the resulting commits, what is dropped, and warns about pushed commits (force push needed) and merges (flattened).
- Nothing runs until you press **Rebase**. If the branch moved meanwhile, it refuses.
- Uncommitted changes are set aside and put back. The old position stays in `git reflog`.

## Conflicts

When a merge, rebase, cherry-pick, revert or pull stops, Changes shows a bar with **Resolve Conflicts** (the first conflicted file; **Continue** once there are none), **Skip** and **Abort**. **Resolve** on a file, or a double-click, opens the [merge view](git-merge-view.md). Right-click it to settle it without:

- One entry for each side. In a rebase they read **Keep Base** and **Take Commit**; elsewhere **Keep Current** and **Take Incoming**.
- **Mark as Resolved**, after editing it by hand (**Open File**). It refuses while conflict markers remain.

After the last conflict, Brisa offers to continue.

Abort, Skip and taking a side ask first, since they discard edits.

## Workflow runs

Each commit shows the GitHub Actions runs made for it, one circle per workflow (its newest run), between the message and the author: gray for queued, green for passed, red for failed, yellow while running. Hover for the workflow name and status; click to open the run on GitHub. The runs come from the signed-in `gh` (`gh run list`, the recent runs of every branch), are cached per project, and are fetched when the history opens or the window comes back, every 20 seconds only while a run is going, and never while typing. Without `gh`, a sign-in or a GitHub remote, the column stays empty.

A commit's message always has room: names of branches and tags shorten first, and a narrow card shows two of them.
