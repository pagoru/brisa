# The first screen

## What do you want in Brisa?

It comes when Brisa starts and `plugins.chosen` is empty, on a new computer or after updating from a version without plugins. The window can be moved and closed meanwhile, and it then comes again at the next start.

| | New | With Brisa from before |
| --- | --- | --- |
| Sets | Essentials, Web, Everything | Essentials, Web, As It Is |
| Picked | Web | As It Is, with the list open |

- What is in Essentials and Web is in [light.md](light.md#sets). **Everything** is all that is on when nothing is set: AI Completion and three kinds of databases are not.
- **As It Is** changes nothing, also for who had turned something off.
- **Pick One by One** lists all of them. Picking one brings what it needs; leaving one out takes what needs it.
- What waits for something that is left out keeps its own switch, and comes back with it.

Settings > Plugins > **Choose…** shows it again. The answer syncs with the settings, so a second computer with [settings sync](../sync/design.md) does not ask.

## Offers over files

Opening a file that a plugin which is off would do more with shows a line over it, such as "Markdown shows this file as a page", with **Turn On**. Its × never offers that plugin again on this computer, and neither does turning it off by hand. `plugins.offers`, below the list in Settings > Plugins, turns all of them off.

There is one for `.http`, Compose, workflow and Markdown files, TypeScript and JavaScript, Rust, PHP and Lua.

## What a project asks for

`brisa.json` can name the plugins that a project is worked on with:

```json
{ "plugins": { "mysql": "1", "docker": "1" } }
```

When the project opens and some are off, Brisa asks once whether to turn them on, for all projects. It asks again only when the file names others. For now only the names count, a list of them works too, and unknown ones are left out: versions and plugins by others come with [the store](publish.md).

## In the code

`app/client/plugins/`: `Start.tsx` is the screen, `Offer.tsx` the line and the question, and `asks.ts` which plugin a file or a project wants. The sets are `SETS` in `list.ts`, and `choose` there says what to set for one.
