# Versions

## Of the API

`"brisa": "1"` in `plugin.json` is the version of the API, not of the app. Within one version:

- Things are added, never removed or changed. A plugin that needs a newer addition says `"1.4"`, and older Brisas do not offer it.
- What will go is marked as deprecated, with what to use instead. Completion strikes it through, and `brisa plugin check` warns.

With version 2, version 1 keeps working for a year. Plugins says which of yours still use the old one.

Not part of the API, so free to change: names of CSS classes, the DOM of the panels, the components that `wrap` gets, and the exact CodeMirror and React versions. React and CodeMirror only go up to a new main version with a new version of the API.

## Of a plugin

Three numbers: the first when something that others use changes, the second for more, the third for fixes. `"requires": { "database": "1" }` takes any version from 1.0 to below 2.

## Updates

- They come with a line of the changelog, and are installed when you press Update, or by themselves with the switch Update by themselves in Settings > Plugins.
- One that asks for a new permission or changes another panel always waits for you.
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
