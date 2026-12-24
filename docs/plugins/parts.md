# Parts of Brisa

The [panels of Brisa](moving.md) import two kinds of things:

| Import | What | Changes |
| --- | --- | --- |
| `@brisa/api` | The [API](api/README.md) | By its [versions](versions.md) |
| `@brisa/parts/…`, `@brisa/core/…` | Modules of `app/client` and `app/core`, by their path | With any version of Brisa |

```tsx
import { plugin } from "@brisa/api";
import { baseName } from "@brisa/parts/project";
```

The parts are there so that **Edit** works on a panel of Brisa: the copy imports the same modules, and shares what they hold, such as open requests. Their types come to the plugins folder too.

Do not use them in a plugin of your own. They have no docs and no promise. The check of the [official repository](publish.md) refuses them. If the API lacks something, it gets added there.

## When a copy stops working

After an update of Brisa, a copy can miss a module or a function. Its panel then says what is wrong, with **Use Brisa’s**, which goes back to the one that comes with Brisa. The copy stays in the plugins folder.

## For working on Brisa

- `vite.config.ts` and `tsconfig.json` lead `@brisa/parts/` to `app/client/` and `@brisa/core/` to `app/core/`. For the tests, `app/imports.json` does.
- `node app/plugin-api.mjs` finds what the panels import and writes `host/parts.ts`, which gives it to copies, and `api/parts.json`, its types. A test fails when one is missing.
- A copy loads `host/parts.ts` only when it runs, so it costs nothing before.
