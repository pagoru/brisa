# Archives

Opening an archive shows what is inside, without extracting it. A zip works like a small project: see [archives-editing.md](archives-editing.md). A tar is read-only.

| Format | Extensions |
| --- | --- |
| Zip | `.zip` `.jar` `.war` `.ear` `.apk` `.aar` `.ipa` `.whl` `.vsix` `.xpi` `.nupkg` `.docx` `.xlsx` `.pptx` `.odt` `.ods` `.odp` `.epub` |
| Tar | `.tar` `.tar.gz` `.tgz` `.crate` |

## The card of a tar

- Left: folders and files with their unpacked sizes. A lone top folder starts open.
- Right: the selected file. Text is highlighted and searchable (Cmd+F), images are shown.
- The list follows the archive when it changes on disk.

## Zips with any name

A file that is not known as an archive is checked by its first four bytes. If it starts like a zip (`PK`), it opens as one, whatever its name or lack of extension.

## Limits

- No preview for binary files, files over 10 MB or links in a tar.
- Archives inside an archive are not opened.
- The first 50,000 entries of a tar are listed, from its first 4 GB.
- A tar has no index, so a large `.tar.gz` takes a moment to list and to preview.

Code: `app/core/src/archive.rs`, `app/client/archive/`. Tests: `archive/tree.test.ts` and `cargo test`.
