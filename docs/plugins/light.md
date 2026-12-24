# A light Brisa

## Sets

The first start asks what to begin with. Later, plugins are added and taken out one by one in Settings > Plugins. The essentials can be turned off too: with nothing on, the window has the project switcher, Settings and a button to Plugins.

| Set | Plugins |
| --- | --- |
| Essentials | Project, Editor, Terminal and Git, with its Changes and Log panels, and Rail, Appearance and Keymap |
| Web | Those, and Storage, Views, Search Everywhere, Background Tasks, Tasks, Web Preview, Problems, TypeScript, Prettier, CSS Classes, Packages, Markdown |
| Everything | All the official ones: Brisa as it is today |

People who update from a Brisa without plugins see the same screen once, with Everything picked: pressing Continue leaves Brisa as it was. Closing the window without an answer keeps everything too, and asks again the next time.

## What a plugin that is out costs

Nothing runs: no code, no watcher, no language server, no button, no page in Settings. Its settings and data stay on the disk, for when it comes back, until Settings > Plugins or Settings > Storage clears them.

How much less there is to download is a different matter, and was measured on 2026-12-24:

| | Size |
| --- | --- |
| The program for Linux | 35.6 MB |
| Of which the interface, all panels | 4.3 MB |
| Largest panel in it, Database with its kinds | 0.5 MB |

Most of the program is Tauri, Rust's libraries and the parts that every panel shares. So being light is about the window, the memory and what runs, more than about the download.

## What a project asks for

`brisa.json` can name the plugins that a project is worked on with:

```json
{
  "plugins": {
    "mysql": "1",
    "http": "1",
    "docker": { "version": "1", "compose": "infra/compose.yaml" },
    "our-tools": { "from": "https://github.com/acme/brisa-tools", "version": "2" }
  }
}
```

When the project opens and some are missing, Brisa asks once whether to install them, for all projects or for this one only. An object holds the version, and what `brisa.project.config()` gives the plugin.

A plugin can also be off in one project only: Settings > Plugins > the plugin > Off in this project.

## Offers

Opening a file that an official plugin is for shows one line over it: "TypeScript finds errors and completes code in this file", with Install and Not for These Files. It comes once per plugin, and Settings > Plugins has a switch for all of it.

## The same on every computer

Settings sync also carries which plugins are installed, not their files.
