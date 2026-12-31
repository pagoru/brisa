# Index

Next id: 0215

| Id | Type | Status | Priority | Area | Summary |
| --- | --- | --- | --- | --- | --- |
| 0001 | bug | done | p1 | other | Minimizing a card freezes the project |
| 0002 | bug | done | p2 | other | Double Shift ignores the selected text |
| 0003 | bug | done | p2 | editor | Selection is invisible on Markdown headings |
| 0004 | feature | done | p2 | settings | Choose and edit the keymap, with an Eclipse keymap |
| 0005 | feature | done | p3 | editor | Support PHP projects |
| 0006 | feature | done | p2 | editor | Support Rust projects through rust-analyzer |
| 0007 | feature | done | p3 | settings | Setting to open the replace row with Cmd/Ctrl+F |
| 0008 | feature | done | p3 | editor | Inline AI completion with a local Ollama model |
| 0009 | feature | done | p3 | other | Show and control Docker and Compose containers |
| 0010 | feature | done | p2 | editor | Recent files popup (Ctrl+E in the Eclipse keymap) |
| 0011 | feature | done | p3 | editor | Ctrl+Shift+F formats the file in the Eclipse keymap |
| 0012 | feature | done | p2 | editor | Navigate back and forward between cursor places |
| 0013 | feature | done | p3 | editor | Color and complete SQL inside strings |
| 0014 | feature | done | p3 | editor | Infer PHP array keys and types like deep-assoc-completion |
| 0015 | feature | done | p3 | other | Database panel, starting with MySQL |
| 0016 | feature | done | p3 | editor | Go from an HTML class to its CSS and back |
| 0017 | feature | done | p3 | settings | Choose and define the color scheme of the code |
| 0018 | feature | done | p3 | preview | Open an HTML file in the Web Preview from its menu |
| 0019 | feature | done | p3 | settings | Setting for the font size outside the editor |
| 0020 | feature | done | p2 | other | Copy, cut, paste and drop files between the project tree and the OS |
| 0020 | feature | done | p2 | docs | Document that agents check the issues branch before any task or PR |
| 0021 | feature | done | p2 | editor | Edit files inside a zip in the editor, save to recreate it, and detect zips by content |
| 0022 | feature | done | p2 | docs | Document the branch naming rule <type>/<issue-id>-<slug> |
| 0023 | feature | done | p2 | editor | Open a zip like a project, with the project tree, real editor tabs and file operations |
| 0024 | bug | done | p2 | other | Selecting an open folder in the tree collapses it; only the chevron should toggle |
| 0025 | feature | done | p2 | other | Open a project from the project list in a new window |
| 0026 | feature | done | p2 | other | Navigate the files of the Project card with the keyboard |
| 0027 | feature | done | p2 | other | Open a minimized card by dragging its top edge |
| 0028 | feature | done | p2 | editor | Copy Path and Copy Relative Path in the menu of editor tabs |
| 0029 | bug | done | p1 | install | Opening a brisa://update link starts a new Brisa instance instead of using the running one |
| 0030 | feature | done | p3 | other | Round the corners of the app window itself |
| 0031 | bug | done | p0 | install | Master fails to build on macOS: ErrorText.tsx and errorText.ts collide on case-insensitive filesystems |
| 0032 | bug | done | p2 | other | Rounded window corners fail after switching between full screen and a normal window on Linux |
| 0033 | bug | done | p1 | other | Move to Trash (and every other confirmation) does nothing on Linux |
| 0034 | bug | done | p2 | other | Hovering and typing a new file name in the project tree lag while background processes change files |
| 0035 | feature | done | p3 | settings | Optional translucent window background (opacity setting) |
| 0036 | bug | done | p3 | settings | Range sliders in Settings show the text I-beam cursor |
| 0037 | bug | done | p2 | rail | An app update sometimes does not show as a background task |
| 0038 | bug | done | p2 | install | After restarting into an update on Linux the screen glitches and the rounded window is broken |
| 0039 | feature | done | p2 | editor | Support Lua with syntax colors and lua-language-server |
| 0040 | feature | done | p2 | other | New Project offers a starter template per language (or Empty), temporary or not |
| 0041 | feature | done | p2 | settings | One-click install of the programs each language needs, from Settings > Languages |
| 0042 | bug | done | p3 | other | The close (×) button in project lists is not centered |
| 0043 | feature | done | p2 | git | Three-column merge view to resolve conflicts (local, result, incoming) |
| 0044 | feature | done | p2 | settings | Settings > Languages shows a list of languages and the selected one's page, and Settings scrolls where it overflows |
| 0045 | bug | done | p3 | other | Dialogs such as New Project paint square corners over the rounded Linux window |
| 0046 | bug | done | p2 | other | A new project opens main.ts whatever its template; each template should declare its own entry file |
| 0047 | bug | done | p3 | other | Dialog and restarting-screen corners still exceed the window radius on Linux |
| 0048 | feature | done | p2 | editor | Ctrl+Space also finds @std, JSR and npm packages that export the typed name, previews them, and adds the import and the config entry |
| 0049 | feature | done | p2 | editor | Warn in JS/TS when a Promise-returning call is a statement that is not awaited, handled, returned or voided |
| 0050 | bug | done | p2 | rail | Clear in the Background Tasks list does nothing for minutes, and new tasks also show late |
| 0051 | feature | done | p2 | editor | Restyle hover docs, error/warning tooltips, signature help and completion rows to one Islands card design |
| 0052 | feature | done | p2 | editor | Ctrl+Space also finds npm packages, writes them to deno.json (npm:) or package.json, and offers npm install in Node projects |
| 0053 | feature | open | p2 | editor | Ctrl+Space also finds crates on crates.io in Rust files and adds them to Cargo.toml |
| 0054 | feature | open | p2 | editor | Ctrl+Space also finds Packagist packages in PHP files and adds them to composer.json |
| 0055 | feature | open | p2 | editor | Ctrl+Space also finds LuaRocks in Lua files, inserts a require line and adds them to the rockspec |
| 0056 | bug | done | p2 | editor | Package search must run only for a bare identifier, not after a dot, a declaration or an operator; add a delay setting |
| 0057 | feature | done | p2 | settings | Settings shows how much disk each Brisa cache uses and clears each one, or all, with a button |
| 0058 | feature | done | p2 | editor | Auto-import in TS/JS writes local file paths with their extension (./a.ts, ./b.js), not extensionless |
| 0059 | bug | done | p2 | editor | Ctrl+Backspace after a word on an indented line must keep the indentation to its left |
| 0060 | bug | done | p2 | editor | Hover, error/warning and completion popups must cap their height to the free space and scroll |
| 0061 | feature | done | p2 | editor | Render JSDoc blocks as formatted docs in library files, raw comment shown under the cursor |
| 0062 | feature | done | p2 | editor | Import specifiers complete deno.json aliases, prefix folders (also outside the root) and relative paths |
| 0063 | feature | done | p2 | git | Show changed files in the Changes card as a folder tree with folder checkboxes, so whole folders can be committed or restored |
| 0064 | bug | done | p2 | editor | The background problems check must skip files ignored by .gitignore (and other git excludes) and noise folders |
| 0065 | feature | done | p2 | other | Mark global views with an icon, keep them the same in every project, and sync them between computers |
| 0066 | bug | done | p1 | editor | Typing in the editor became slow; per-keystroke work must stay small and cancel stale work |
| 0067 | feature | done | p2 | rail | Empty space in the right rail drags the window like the header |
| 0067 | bug | done | p1 | other | The whole app is slow in full screen because the animated project glow covers too many pixels |
| 0068 | bug | done | p1 | editor | Package searches outside the project (JSR, npm, std) must run only on Ctrl+Space, never while typing |
| 0069 | bug | done | p1 | editor | "Checking problems" runs in a loop after every auto fetch and freezes typing; git-only changes must not rescan |
| 0070 | bug | done | p1 | editor | The background problems check starts seconds after each save while still working; it must wait for a longer rest |
| 0071 | bug | done | p1 | editor | Pasting text in an editor with the pointer over the file tree pastes the copied file instead |
| 0072 | bug | done | p1 | editor | A running file check holds up the completion of the next key in the type service |
| 0073 | feature | done | p2 | other | Database panel: SQL completion, row editing, saved queries, sorting, live refresh and hidden schemas |
| 0074 | feature | done | p2 | preview | Setting to open the Web Preview in its own window, so its frames never load the main window |
| 0075 | feature | done | p2 | editor | A Split item in the tab menu shows the same file in a second, editable editor beside the first |
| 0076 | feature | done | p2 | preview | Setting in Settings > Preview to allow or disallow listening port detection |
| 0077 | bug | done | p1 | terminal | A running task with a lot of output, and the work that waits for a typing pause, hold up the window while typing |
| 0078 | feature | done | p2 | settings | Every list in Settings is in alphabetical order: pages, languages, options, tools, fonts and schemes |
| 0079 | feature | done | p2 | other | The window header shows the open file's path from the project folder instead of its absolute path |
| 0080 | bug | done | p2 | settings | The package search settings (registry.enabled, registry.jsr.enabled, registry.npm.enabled) never show in Settings |
| 0081 | feature | done | p2 | editor | Go to Line follows Brisa's card design instead of CodeMirror's default bar |
| 0082 | bug | done | p2 | settings | The "Problems in settings.json" box fills the whole height of Settings > Languages |
| 0083 | feature | done | p1 | editor | Files open and save without waiting; edits stay in memory and reach the disk less often, with a recovery copy |
| 0084 | bug | done | p1 | other | Switching between views is still slow, above all with several projects open |
| 0085 | bug | done | p1 | editor | Typed text shows up to a second late with many files open |
| 0086 | feature | done | p2 | editor | Warn in JS/TS when a try has a finally but no catch, with a setting to turn it off |
| 0087 | feature | done | p2 | other | Issues card: see the issues of the `issues` branch by status, and file and update them inside Brisa |
| 0088 | feature | done | p2 | other | HTTP Requests panel like Insomnia, as an interface over the project's .http files |
| 0089 | feature | done | p2 | settings | Every setting shows on the page of Settings where it belongs, such as background tasks outside Appearance |
| 0090 | feature | done | p2 | settings | Settings files carry a version, and Brisa migrates older ones when a setting is renamed or removed |
| 0091 | feature | done | p2 | editor | Color and complete HTML inside strings like in an HTML file |
| 0092 | bug | done | p1 | editor | Commenting lines in React code adds // or broken markers between JSX children, and uncommenting leaves braces behind |
| 0093 | bug | done | p1 | preview | The Web Preview page sometimes stays at its old size, stretched, after a view switch changes the card's width |
| 0094 | feature | done | p3 | other | Encrypted chat between people who use Brisa: invited by GitHub account, messages sealed and carried by GitHub branches |
| 0095 | bug | done | p1 | preview | The Elements tree of the Web Preview's Devtools does not scroll and keeps going back to the top |
| 0096 | bug | in-progress | p1 | preview | Devtools is empty with Chrome 158 or newer |
| 0097 | feature | done | p2 | other | TODO panel: every TODO and FIXME comment of the project, found with each language's own comment syntax |
| 0098 | bug | done | p1 | editor | Clicking a row in Problems for a file that is already open selects the place but does not scroll to it |
| 0099 | feature | done | p3 | other | Chat profiles: name and picture, who is online, and the person's confirmed GitHub account |
| 0100 | feature | done | p3 | other | Chat messages disappear after a number of days, 3 by default, by deleting the keys that open them |
| 0101 | feature | done | p3 | other | The chat survives someone deleting branches or commits of its repository |
| 0102 | feature | done | p2 | other | A border around the outer edge of the whole window, so it stands out from what is behind it |
| 0103 | feature | in-progress | p2 | git | Create a branch from a GitHub issue in the Issues card, named as GitHub does, and check it out |
| 0104 | feature | done | p2 | settings | Choose the background colors of a single project in Settings, synced between computers |
| 0105 | feature | done | p2 | other | A button in the Project panel shows only the filtered folder, with its files starting at the left edge |
| 0106 | feature | done | p2 | other | With a folder filter on, the header shows the open file's path from the filtered folder |
| 0107 | feature | done | p2 | other | More icons to choose from when saving a view (layout) in the title bar |
| 0108 | feature | done | p2 | settings | Settings > Views shows a gray spinner while a view syncs, then a plain blue cloud |
| 0110 | bug | done | p1 | editor | The card of an error or warning closes before its text can be selected and copied |
| 0109 | feature | done | p2 | editor | A vertical line in the editor at the page width limit of the project's Prettier config, after column 80 by default |

| 0111 | bug | done | p2 | settings | The search box of Settings is squeezed small and does not look like the app's other fields |
| 0112 | feature | done | p2 | editor | Completion leaves out files and folders git ignores, with a setting to show them |
| 0113 | feature | done | p1 | terminal | Tasks keep running when their tab closes, with stop and rerun buttons, and their console opens again from anywhere |
| 0114 | feature | done | p2 | rail | Settings page for the right rail, to show, hide and order its icons, spaces, lines and Background Tasks |
| 0115 | feature | done | p2 | editor | Color schemes tell names apart by role (parameter, local, static, constant, class, interface, enum, trait, primitive...) and can underline |
| 0116 | feature | in-progress | p2 | editor | Format each file type with its own formatter (Rust, PHP, Lua, Markdown, JSON, YAML, TOML, shell), not only with a pinned Prettier |
| 0117 | feature | done | p2 | editor | Point at a change marker beside the line numbers to see what changed there since the last commit, with gray for removed lines |
| 0118 | bug | done | p1 | editor | Names in TypeScript files are sometimes drawn in two colors, after a file is opened again with other text |
| 0119 | bug | done | p2 | git | The Log card has no padding on the left, so branches and the selected row touch its edge |
| 0120 | feature | done | p2 | other | Chat: an invitation accepted on GitHub's page still works, and chats reach the account's other computers after confirming a number |
| 0121 | feature | in-progress | p1 | editor | Replace text in the whole project, with a preview of every change |
| 0122 | feature | in-progress | p1 | editor | Extract the selected expression to a variable, replacing its other uses if wanted |
| 0123 | feature | open | p2 | editor | Search everywhere also finds classes, functions and other symbols by name |
| 0124 | feature | open | p3 | git | Show who last changed each line, and in which commit (git blame) |
| 0125 | feature | open | p2 | editor | A menu of text tools (Alt+M) for the selection: increment, decrement and number sequences, sort, shuffle, reverse and deduplicate lines, swap quotes |
| 0126 | feature | done | p1 | install | Say what a commit is before installing it, and install only commits of the repository's own branches and releases |
| 0127 | feature | done | p1 | git | Brisa's git commands use their own options for background reads |
| 0128 | bug | done | p0 | editor | A save that fails halfway loses the file |
| 0129 | bug | done | p1 | editor | Files change on disk without being edited, when their line endings are unusual or change |
| 0130 | bug | done | p1 | other | Copying a folder copies what its links point to |
| 0131 | bug | done | p1 | other | Brisa closes when a copied file name has a bare % before a non-English letter |
| 0132 | bug | done | p1 | other | Stopping Brisa with a signal loses the last edits |
| 0133 | bug | done | p1 | editor | Unsaved changes in a zip are lost in a crash |
| 0134 | bug | done | p2 | preview | The preview's Chrome keeps running after a crash, also when the next Brisa quits |
| 0135 | bug | done | p1 | other | The last task cannot be run, files stay highlighted, tabs are cut, and five more broken parts of the interface |
| 0136 | bug | done | p2 | other | Problems, TODO, status bar, Preview, commit details, merge view and header are cut in narrow cards and windows |
| 0137 | bug | done | p2 | other | Faint text, uneven gaps, system checkboxes, misplaced shortcuts and other inconsistent parts of the interface |
| 0138 | feature | done | p1 | git | Ask before Git runs programs that a project's own settings name |
| 0139 | bug | done | p1 | other | The start with many tabs, big folders, Find in Files and the git log are slow |
| 0140 | bug | done | p1 | install | macOS asks for Brisa's permissions again after every update |
| 0141 | bug | done | p2 | editor | Closing the last file shows an empty Editor tab though its group has other cards |
| 0142 | feature | done | p1 | other | Deno KRV databases in the Database panel, with their tables drawn, migrations, calls, backups and settings |
| 0143 | feature | done | p2 | other | Show CPU, GPU, memory and disk usage, always in the header and in a card |
| 0144 | feature | done | p1 | other | SQLite databases in the Database panel, with their tables drawn, migrations in SQL, queries, backups and settings |
| 0145 | feature | done | p2 | other | Plain Deno KV databases in the Database panel, with their entries, calls, backups, test and settings |
| 0146 | feature | done | p1 | other | MySQL databases in the Database panel with their tables drawn, migrations in SQL, queries, backups, server and settings |
| 0147 | feature | done | p1 | other | S3 buckets in a panel of their own, with files, versions, share links, folder sync and connections that follow you between projects and computers |
| 0148 | bug | done | p1 | terminal | High GPU use for as long as a program such as Claude Code is open in the Terminal |
| 0149 | feature | done | p1 | other | Manage a whole MinIO server in the S3 Buckets panel, with users, groups, access keys and permissions told in plain words |
| 0150 | bug | done | p1 | other | With every card of a view closed, no card or file opens in it |
| 0151 | feature | done | p1 | other | S3 connections from a project's .env work in every project and on every computer, with their keys encrypted by a password |
| 0152 | bug | done | p1 | other | S3 connections from a project's .env do not show in other projects until a button is pressed |
| 0153 | bug | done | p2 | other | On Linux the scrollbar of a list shows through the project list, menus and Settings |
| 0154 | feature | done | p1 | other | A plugin API for the whole of Brisa in TypeScript and Rust, with every panel a plugin that can be left out |
| 0155 | bug | done | p1 | other | System Usage misses integrated GPUs, or names and measures them wrong |
| 0156 | feature | done | p2 | other | System Usage tells more about Brisa itself and what each of its programs is made of |
| 0157 | feature | done | p1 | settings | Settings > Plugins turns every part of Brisa on or off |
| 0158 | feature | done | p1 | rail | The rail at the right, the left or the bottom, and Appearance, Keymap and Storage as plugins |
| 0159 | feature | done | p1 | settings | TypeScript, Prettier, Markdown, GitHub and more can be turned off |
| 0160 | feature | done | p1 | settings | A first screen with sets of plugins, offers over files, and plugins in brisa.json |
| 0161 | feature | done | p1 | other | Plugins written in TypeScript run in Brisa while they are typed |
| 0162 | feature | done | p1 | other | Plugins written in Rust run in Brisa as WebAssembly |
| 0163 | feature | done | p1 | other | Browse, install, update and publish plugins from the official repository |
| 0164 | feature | done | p2 | other | Loading spinners turn smoothly, with a tail that fades out |
| 0165 | bug | done | p2 | git | The automatic fetch fails again and again in a project that is not a Git repository |
| 0166 | bug | done | p1 | other | With a program running, every mouse move and key in the whole window shows late |
| 0167 | bug | done | p1 | preview | Typing, clicking and moving the mouse in the Web Preview shows late |
| 0168 | bug | done | p2 | editor | Ctrl+Backspace deletes a whole dotted name instead of one word per press |
| 0169 | bug | done | p1 | other | Restoring a MySQL backup can leave out rows and still say that it worked |
| 0170 | bug | done | p2 | other | MySQL backups round FLOAT columns to six digits |
| 0171 | bug | done | p1 | other | Some calls of the plugin API do not check the permissions of plugin.json |
| 0172 | bug | done | p2 | settings | Installing, updating and removing plugins leaves gaps |
| 0173 | bug | done | p2 | other | Plugin requests, storage and logs have no limits |
| 0174 | bug | done | p2 | other | Visual problems in panels, dialogs, Settings and plugins |
| 0175 | bug | done | p1 | other | Database panels lose backups, change typed values and cannot run triggers in migrations |
| 0176 | bug | done | p1 | other | A file that cannot be read is taken for empty and written over |
| 0177 | bug | done | p1 | other | Files skipped while pasting cut files go to the Trash, and smaller errors |
| 0178 | bug | done | p1 | other | Opening a big folder in any tree holds the window because of a style rule of the Database panel |
| 0179 | bug | done | p2 | other | Find in Files reads line by line on one core and lists the files with git on every key |
| 0180 | bug | done | p2 | other | At the start the project tree waits for git before it shows |
| 0181 | bug | done | p2 | terminal | On Linux, Brisa starts ps and lsof every second and watches every folder of node_modules |
| 0182 | bug | done | p1 | preview | Typing in the Web Preview waits for a picture of the whole page |
| 0175 | bug | done | p3 | settings | Settings > Chat is an empty page |
| 0183 | feature | done | p2 | editor | Pasting a copied exported name in another TypeScript file adds its import |
| 0184 | bug | done | p1 | editor | Pasting a copied type, or pasting in a file with errors, often adds no import |
| 0185 | bug | done | p1 | other | Copy, cut and paste of files in the Project card do not work, and a copy cannot be named first |
| 0186 | feature | done | p2 | editor | Import paths complete through tsconfig paths, baseUrl and the subpaths of a library |
| 0187 | bug | done | p1 | other | The whole window moves up, with an empty strip at the bottom |
| 0188 | bug | done | p1 | other | Delete does nothing on a file that was just clicked in the Project card |
| 0189 | feature | done | p2 | editor | Ctrl+Space on an import whose library is not installed finds the library and installs it |
| 0190 | bug | done | p2 | other | The window's rounded corners look doubled on Linux when the corner radius is above the default |
| 0191 | feature | done | p1 | other | Manage a RustFS server in the S3 Buckets panel, and say why when a server cannot be managed or a bucket cannot be made |
| 0192 | feature | done | p2 | editor | Python support with a language server, formatting, tasks and a New Project template |
| 0193 | feature | done | p2 | editor | Gray out and warn about TypeScript exports that nothing uses, and unused local names |
| 0194 | feature | done | p2 | other | Add images to issues in the Issues card |
| 0195 | feature | done | p2 | editor | Warn on duplicated code, as JetBrains does |
| 0196 | bug | done | p2 | editor | Ctrl+Space on `React` adds no import when React has no types installed |
| 0197 | bug | done | p2 | editor | Generics in React files get tag colors and break the parse |
| 0198 | bug | done | p2 | editor | Color `@apply` classes and resolve custom Tailwind `@utility` classes to their file |
| 0199 | feature | done | p2 | settings | Glass look for Settings and every dialog, and remove the see-through window setting |
| 0200 | bug | in-progress | p1 | editor | Inline AI completion answers like a chat instead of continuing the line |
| 0201 | bug | in-progress | p1 | other | A card with the terminal and other tabs gets stuck at its minimum size and shows no content |
| 0202 | bug | in-progress | p2 | other | Dragging the edge between two cards sometimes does not move it |
| 0203 | bug | in-progress | p1 | editor | Line numbers and mouse selection drift from the text in files with many comments drawn as boxes |
| 0204 | feature | in-progress | p2 | other | Reload a file or folder from disk from the Project card |
| 0205 | feature | in-progress | p2 | git | Fetch, pull, push and New Branch in the branch menu of the header |
| 0206 | feature | open | p2 | git | Support several git repositories in different folders of a project |
| 0207 | feature | in-progress | p2 | terminal | Open Terminal Here in the context menu of a folder in the Project card |
| 0208 | feature | open | p2 | settings | Edit the colors of a color scheme in Settings, with a preview on sample code before applying |
| 0209 | feature | open | p2 | other | Open and edit a single file outside the project, listed apart in the Project card |
| 0210 | feature | in-progress | p3 | other | Collapse the project's root folder in the Project card like any other folder |
| 0211 | feature | in-progress | p3 | rail | Setting for the size of the rail's icons |
| 0212 | bug | in-progress | p1 | editor | Inline AI completion adds a closing bracket or lines that are already below the cursor |
| 0213 | feature | in-progress | p2 | editor | Toggle in the AI Completion card to keep the model in memory while Brisa is open |
| 0214 | feature | in-progress | p2 | editor | Choose in the AI Completion card how long the suggestions are |
