# Docs guidelines

- **Location:** all documentation lives under `/docs`. The root `README.md` only points here.
- **Size:** each Markdown file stays under 4 KB. Split larger content into focused files.
- **Indexes:** every folder in `/docs` has a `README.md` index that links to each file and subfolder in it. The top index is [`docs/README.md`](README.md).
- **Linking:** when you add, rename, or remove a doc, update the index of its folder in the same change.
- **Language:** American English, concise.

Check file sizes with:

```sh
find docs -name '*.md' -size +4k
```
