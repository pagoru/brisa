# Syncing and merging

## When

- On startup, and when the window regains focus (at most every 5 minutes): pull.
- 10 seconds after the last change to `settings.json`: push.
- "Sync now": both.

It runs in the background and never delays startup or typing. Offline, changes are committed in the clone and pushed next time.

## Merge

Each change is committed with its time. Brisa compares three versions per setting, never lines of text: the last common one, this computer's and the repository's.

| Changed on | Result |
| --- | --- |
| One side (set or reset) | That side |
| Both, same value | That value |
| Both, different | The newer change wins, and a conflict note is kept |

A conflict note names the setting, both values and a button to use the other one. It stays in Settings > Sync until dismissed. Computer clocks decide "newer".

The [colors of each project](../project-colors.md) count as a setting of their own: two computers can change different projects.

Comments: if this computer's file did not change, the incoming file is taken as is. Otherwise this computer's comments are kept.

Files of [different versions](../settings-versions.md) are brought to the same names first. `version` keeps the higher number.

## First connection

- Empty repository: this computer's settings are uploaded.
- Repository with settings: they are combined. Where both set a value differently, the repository wins and each case gets a conflict note. The old file is copied to `settings.json.before-sync`.

## Validation

Incoming settings are checked before anything is written. If the file is not a valid JSON object, or a known setting has a value this Brisa rejects (unless a [newer version](../settings-versions.md) wrote the file), nothing is applied and nothing is pushed. The status lists the problems and offers "Keep this computer's settings".

Unknown names, and values of a newer version, are kept as they are, so an older Brisa does not delete a newer one's settings.

While the local `settings.json` is broken, sync waits.

## Status

Off, Syncing, Up to date (with the time), Waiting for network, Needs attention (sign-in, invalid file, possible secret). Attention also marks the settings button.
