# Archives

Opening an archive shows what is inside, without extracting it. Text files inside a zip can be edited and saved.

| Format | Extensions |
| --- | --- |
| Zip | `.zip` `.jar` `.war` `.ear` `.apk` `.aar` `.ipa` `.whl` `.vsix` `.xpi` `.nupkg` `.docx` `.xlsx` `.pptx` `.odt` `.ods` `.odp` `.epub` |
| Tar | `.tar` `.tar.gz` `.tgz` `.crate` |

## The card

- Left: folders and files with their unpacked sizes. A lone top folder starts open.
- Right: the selected file. Text is highlighted and searchable (Cmd+F), images are shown.
- The list follows the archive when it changes on disk.

## Editing a zip

- Text files in a zip are editable on the right. Tar archives stay read-only.
- Edited files are kept in memory. The **Save** button at the top right (or Cmd/Ctrl+S) writes the zip again: edited files are replaced, every other entry is copied as it is, and the zip comment is kept.
- The new zip is written next to the original and then moved over it, so a failure leaves the original untouched.
- Saving fails when the zip changed on disk since it was listed.
- Edited files are stored deflated. Encrypted files cannot be edited.

## Zips with any name

A file that is not known as an archive is checked by its first four bytes. If it starts like a zip (`PK`), it opens as one, whatever its name or lack of extension.

## Limits

- No preview for binary files, encrypted files, files over 10 MB or links.
- Archives inside an archive are not opened.
- The first 50,000 entries are listed. A tar is read through its first 4 GB.
- A tar has no index, so a large `.tar.gz` takes a moment to list and to preview.
- Zips support stored and deflated files only.
- No extracting, adding, renaming or deleting entries yet.

Code: `app/core/src/archive.rs`, `app/client/archive/`. Tests: `archive/tree.test.ts` and `cargo test`.
