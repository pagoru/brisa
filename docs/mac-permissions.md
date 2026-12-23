# Permissions on macOS

macOS keeps what you allow in **System Settings > Privacy & Security** (folders, Full Disk Access, Accessibility, Screen Recording) for the apps that fit one rule, the "designated requirement" in the app's signature. An app signed without a certificate (ad hoc) gets a rule that names one exact build, so every update would be a new app that has to ask again.

Brisa has no Apple certificate, so its installers sign the app with a rule of their own, the same in every build:

```
designated => identifier "dev.pagoru.brisa"
```

Both scripts that replace the app do it: `app/release/install.sh` (stable and canary downloads) and `app/install-mac.sh` (a commit, a canary built here, `deno task install-app`). `release.yml` checks it. Never change the identifier or the rule: everyone would have to allow Brisa again.

## The first time

The version that brings this still counts as a new app, and so does the first update of an app installed from a `.dmg`, which is not signed this way. Allow Brisa once more after it. If a switch is already on but does nothing, remove Brisa from that list with **-** and add it again, or clear all its permissions so macOS asks again:

```sh
tccutil reset All dev.pagoru.brisa
```

## Limits

- Any program on the Mac that calls itself `dev.pagoru.brisa` fits the rule too, and would get the permissions given to Brisa. Only a paid Apple Developer ID prevents that. It also removes the warning on downloads.
- Look at the rule of an installed app with `codesign -d -r- /Applications/Brisa.app`.
