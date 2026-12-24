# Publishing

Published plugins live in the official repository, [pagoru/brisa](https://github.com/pagoru/brisa), in `plugins/<id>/`: the source, not a built file. What people install is built from there by GitHub, never on someone's computer.

## The first time

1. Write a README with a picture, and pick a license that allows sharing it.
2. Plugin Tools > Publish, or `brisa plugin publish`. It runs the checks, then shows what will be sent.
3. Brisa makes a fork, copies the plugin into it and opens a pull request, with your GitHub account.
4. The checks run, someone reviews it, and it is merged.
5. Minutes later it is in Settings > Plugins > Browse for everyone, with your GitHub name.

An update is the same with a higher `version`. The entry in `CHANGELOG.md` is what people read.

## Checks

- `plugin.json` is right, and the `id` is free or yours.
- Both halves build, and the tests pass.
- It starts and stops in an empty project without errors.
- The permissions that the code uses are the ones it asks for, no more and no fewer.
- README, license, and at most 2 MB of source.
- Each package it brings is in its lock file.

## Review

The reviewer reads the source, above all of TypeScript, for the reason in [permissions.md](permissions.md):

- It does what it says, and nothing leaves the computer that people were not told about.
- The code can be read: nothing minified, nothing downloaded to be run.
- It does not copy a plugin that is there, unless it is better at something.

An update by the same person that asks for no new permission is reviewed for the same, in its diff only.

## Whose it is

`plugins/<id>/OWNERS` lists GitHub names. Changes by others need the yes of one of them. A plugin without anyone for six months can be taken over by asking in an issue.

## Where it ends up

Each merge builds the plugins that changed and adds them to the release `plugins`, with a checksum in `index.json`. Brisa reads that index, checks the checksum and keeps the files in its data folder. It works without a server, and asks once a day at most.

A plugin that turns out to be harmful is marked in the index: Brisa turns it off at its next look and says why.

## From other places

Settings > Plugins > Browse > Add from Address takes a Git address, for private plugins of a team. Nobody reviewed those, so Brisa says that first, and the project must be trusted. `brisa.json` can name one: see [light.md](light.md).
