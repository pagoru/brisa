# Env files

In `.env`, `.env.local` and `.env.*` files, values are hidden by default and show as `••••••••`. Keys, comments and layout stay visible.

- Click a mask to show that value and edit it. The "hide" link after a shown value hides it again.
- The bar at the top of the file has Show all / Hide all.
- Every open starts hidden. What is shown is never saved.
- Copying a selection over a hidden value copies the mask, not the secret. Cutting over one is refused. The caret skips hidden values.
- Values are found per line (`KEY=value`, `export KEY=value`, quoted or not, trailing `# comment` kept visible). Multi-line quoted values only hide the first line.

Gap: project search results still show the line text.

Code: `app/client/editor/envValues.ts`. Test: `envValues.test.ts`.

