# Turning the Web Preview off

## Everywhere

[Settings > Plugins](plugins/turning-off.md) > **Web Preview** (`preview.enabled`, on by default) turns it off everywhere: no rail button, menu entries, search actions, cards or [window](preview-window.md). Its browser stops and ports are not read. Local addresses open in the system browser. Turned on again, the rail button is back in its place; the cards are not reopened.

Off also hides the Preview page of Settings. Its values are kept.

## Per project

Settings > Project > Web Preview has "Detect servers and render", on by default. Off writes `"preview": { "detect": false }` to `brisa.json`. Then its terminals' ports are not read, and the Preview card renders nothing and shows a note.
