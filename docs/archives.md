# Archives

Opening an archive shows what is inside, without extracting it.

| Format | Extensions |
| --- | --- |
| Zip | `.zip` `.jar` `.war` `.ear` `.apk` `.aar` `.ipa` `.whl` `.vsix` `.xpi` `.nupkg` |
| Tar | `.tar` `.tar.gz` `.tgz` `.crate` |

## The card

- Left: folders and files with their unpacked sizes. A lone top folder starts open.
- Right: the selected file. Text is highlighted and searchable (Cmd+F), images are shown.
- The list follows the archive when it changes on disk.

Everything is read-only, and nothing is written to disk.

## Limits

- No preview for binary files, encrypted files, files over 10 MB or links.
- Archives inside an archive are not opened.
- The first 50,000 entries are listed. A tar is read through its first 4 GB.
- A tar has no index, so a large `.tar.gz` takes a moment to list and to preview.
- Zips support stored and deflated files only.
- No extracting yet.

Code: `app/core/src/archive.rs`, `app/client/archive/`. Tests: `archive/tree.test.ts` and `cargo test`.
