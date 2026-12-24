# Versions

## Of the API

`"brisa": "1"` in `plugin.json` is the version of the API, not of the app. Within one version things are added, never removed or changed. What will go is marked as deprecated, with what to use instead, and completion strikes it through. With version 2, version 1 keeps working for a year. A Brisa does not offer plugins for a version that it does not have.

Not part of the API, so free to change: names of CSS classes, the DOM of the panels, the components that `wrap` gets, and the exact CodeMirror and React versions. React and CodeMirror only go up to a new main version with a new version of the API.

## Of a plugin

Three numbers: the first when something that others use changes, the second for more, the third for fixes. `"requires": { "bookmarks": "1" }` says which one was meant. Brisa does not compare it yet.

## Updates

- Brisa looks once a day, and Browse > Look Again does at once. Update shows beside the plugin, with what is new, and `plugins.autoUpdate` installs them without asking.
- One that asks for a new permission, changes another panel or comes from an address always waits for you.
- Running projects change to the new one at once, without a restart. If it fails to start, the one before comes back.
- Official plugins that Brisa ships are updated with Brisa.

## Settings and data of a plugin

A plugin that renames something it kept brings it over itself, with the version that ran last:

```tsx
import { plugin } from "@brisa/api";

export default plugin((brisa) => {
  const { everywhere } = brisa.storage;
  if ((everywhere.get<number>("format") ?? 1) < 2) {
    everywhere.set("marks", everywhere.get("bookmarks") ?? []);
    everywhere.remove("bookmarks");
    everywhere.set("format", 2);
  }
});
```
