import { K } from "../keys";
import { MOST } from "../projectColors";
import { actions } from "../keymap/bindings";
/**
 * Every setting, in one place. The Settings card, validation, the JSON Schema and the defaults
 * all come from this list. The card sorts them by label, so the order here is free. Give it a page and a subheading with
 * `onPage` and `inGroup`. Add a setting here, then read it with `setting("key")`.
 * To rename or remove one, add a step to migrations.ts.
 */

/** The pages of Settings that list settings. */
export const categories = [
  { id: "appearance", label: "Appearance" },
  { id: "editor", label: "Editor" },
  { id: "keymap", label: "Keymap" },
  { id: "viewBar", label: "Views" },
  { id: "rail", label: "Rail" },
  { id: "plugins", label: "Plugins" },
  { id: "ai", label: "AI" },
  { id: "languages", label: "Languages" },
  { id: "database", label: "Databases" },
  { id: "files", label: "Files" },
  { id: "terminal", label: "Terminal" },
  { id: "git", label: "Git" },
  { id: "preview", label: "Preview" },
  { id: "background", label: "Background Tasks" },
  { id: "chat", label: "Chat" },
  { id: "discord", label: "Discord" },
  { id: "s3", label: "S3 Buckets" },
  { id: "usage", label: "System Usage" },
  { id: "update", label: "Updates" },
  { id: "debug", label: "Debug" },
] as const;
type Page = (typeof categories)[number]["id"];

/**
 * `page` is where Settings shows it, when that is not the page named like the first word of its key.
 * `group` puts it under a subheading there.
 */
type Base = { label: string; description: string; page?: Page; group?: string };
type Toggle = Base & { type: "boolean"; default: boolean };
type Numeric = Base & {
  type: "number";
  default: number;
  min: number;
  max: number;
  step: number;
  unit?: string;
  slider?: boolean;
};
type Choice<T extends string = string> = Base & { type: "choice"; default: T; options: Record<T, string> };
/** A font family name. Empty means Brisa's default. */
type Font = Base & { type: "font"; default: string };
/** Free text that the Settings card does not list, such as the rail order. */
type Text = Base & { type: "text"; default: string };
/** Free text with a field in the Settings card. */
type Field = Base & { type: "field"; default: string };
/** Keys by action, over the keymap's. Edited in settings.json only. */
type KeyOverrides = Base & { type: "keys"; default: Record<string, string[]> };
/** Lists of `#rrggbb` by project folder name. Settings > Project edits the open project's. */
type ProjectColors = Base & { type: "projectColors"; default: Record<string, string[]> };
/** A color scheme by id: one of Brisa's or a file of `schemes/`, so any text is allowed. */
type SchemeName = Base & { type: "scheme"; default: string };
export type Definition = SchemeName | Toggle | Numeric | Choice | Font | Text | Field | KeyOverrides | ProjectColors;

const toggle = (label: string, value: boolean, description: string): Toggle =>
  ({ type: "boolean", label, default: value, description });
const number = (label: string, value: number, range: [number, number, number], description: string, extra: Partial<Numeric> = {}): Numeric =>
  ({ type: "number", label, default: value, min: range[0], max: range[1], step: range[2], description, ...extra });
const choice = <T extends string>(label: string, value: NoInfer<T>, options: Record<T, string>, description: string): Choice<T> =>
  ({ type: "choice", label, default: value, options, description });
const font = (label: string, description: string): Font => ({ type: "font", label, default: "", description });

const text = (label: string, value: string, description: string): Text => ({ type: "text", label, default: value, description });

const field = (label: string, value: string, description: string): Field => ({ type: "field", label, default: value, description });

const inGroup = <T extends Definition>(group: string, it: T): T => ({ ...it, group });
const onPage = <T extends Definition>(page: Page, it: T): T => ({ ...it, page });

/** The size the stylesheets are written for. */
export const UI_FONT_SIZE = 13;

export const settings = {
  "appearance.theme": choice("Theme", "darcula", { darcula: "Islands Darcula", dark: "Islands Dark", light: "Islands Light" },
    "Colors of the whole window, the editor and the terminal."),
  "appearance.pluginTheme": text("Theme of a plugin", "", "Id of the theme that a plugin adds. While the plugin is off, appearance.theme is used."),
  "appearance.cornerRadius": number("Corner radius", 8, [0, 14, 1], "Roundness of cards, tabs, buttons and menus.",
    { unit: "px", slider: true }),
  "appearance.fontSize": number("Font size", UI_FONT_SIZE, [10, 20, 1],
    "Text size outside editors and terminals. Rows, buttons and icons grow with it.", { unit: "px" }),
  "appearance.backgroundTasks": onPage("background", toggle("Show background tasks", true,
    "The rail button for what runs in the background: problem scans, downloads, git, workflows, updates and sync. A ring shows running and failed tasks; click it for the list. On the welcome screen they show as toasts.")),
  "appearance.projectGlow": inGroup("Glow", toggle("Enabled", true,
    "Project colors behind the header and cards without code.")),
  "appearance.glowIntensity": inGroup("Glow", number("Intensity", 75, [10, 100, 5], "How strong the colors are.",
    { unit: "%", slider: true })),
  "appearance.glowMotion": inGroup("Glow", choice("Motion", "normal",
    { off: "Off", slow: "Slow", normal: "Normal", fast: "Fast" },
    "How fast the colors drift. Always off when the system asks for reduced motion.")),
  "appearance.glowColors": inGroup("Glow", number("Colors", 4, [1, 4, 1], "How many colors each project gets. Settings > Project has a project's own colors.")),
  "appearance.glowSpread": inGroup("Glow", choice("Hue spread", "narrow",
    { narrow: "Narrow", medium: "Medium", wide: "Wide" },
    "How far the colors lean from the project's own color.")),
  "appearance.projectColors": inGroup("Glow", { type: "projectColors", label: "Project colors", default: {} as Record<string, string[]>,
    description: 'Background colors of single projects, by folder name, one to four each: { "my-shop": ["#3574f0", "#a877e0"] }. Settings > Project picks them.' } as ProjectColors),

  "editor.keymap": onPage("keymap", choice("Keymap", "webstorm", { eclipse: "Eclipse", webstorm: "WebStorm" },
    "Keyboard shortcuts of the whole window. Eclipse follows IntelliJ's Eclipse keymap; see the Shortcuts doc.")),
  "editor.keymapOverrides": onPage("keymap", { type: "keys", label: "Keymap overrides", default: {} as Record<string, string[]>,
    description: 'Your own keys, over the keymap, by IntelliJ action id: { "CommentByLineComment": ["Mod-/", "Mod--"] }. An empty list unbinds. Edit settings.json.' } as KeyOverrides),
  "editor.colorScheme": inGroup("Colors", { type: "scheme", label: "Color scheme", default: "theme",
    description: "Colors of the code, apart from the window's. Copy one to make your own: a file in the schemes folder that applies when saved." } as SchemeName),
  "editor.fontFamily": inGroup("Font", font("Font family", "Font of the code editor.")),
  "editor.fontSize": inGroup("Font", number("Font size", 13, [8, 32, 1], K("Text size in editors. Zooming (⌘+ and ⌘-) steps from this size and ⌘0 returns to it."), { unit: "px" })),
  "editor.lineHeight": inGroup("Font", number("Line height", 1.5, [1, 2.5, 0.05], "Space between lines, as a multiple of the font size.",
    { slider: true })),
  "editor.fontLigatures": inGroup("Font", toggle("Font ligatures", true, "Join characters like => when the font supports it.")),
  "editor.tabSize": inGroup("Indentation", number("Tab size", 2, [1, 8, 1], "Spaces per indent level, and the width of a tab character.")),
  "editor.insertSpaces": inGroup("Indentation", toggle("Indent with spaces", true, "Tab inserts spaces. Off inserts a tab character.")),
  "editor.detectIndentation": inGroup("Indentation", toggle("Detect indentation", true,
    "Keep the indentation a file already uses, over Tab size and Indent with spaces.")),
  "editor.wordWrap": inGroup("Display", toggle("Word wrap", false, "Wrap long lines instead of scrolling sideways.")),
  "editor.lineNumbers": inGroup("Display", toggle("Line numbers", true, "Show line numbers beside the code.")),
  "editor.highlightActiveLine": inGroup("Display", toggle("Highlight current line", true, "Tint the line with the cursor.")),
  "editor.indentGuides": inGroup("Display", toggle("Indent guides", true,
    "Dotted lines at each indent level. The one around the cursor's block is brighter.")),
  "editor.widthLine": inGroup("Display", toggle("Page width line", true,
    "A vertical line after the last column Prettier allows: the project's printWidth, or 80.")),
  "editor.reindentPaste": inGroup("Indentation", toggle("Reindent on paste",
    true, K("Pasted lines take the indentation of the line they land on. ⇧⌘V pastes as is."))),
  "editor.colorHighlight": inGroup("Colors", toggle("Highlight colors", true, "Paint color values in code with their own color.")),
  "editor.colorPicker": inGroup("Colors", toggle("Color picker", true,
    "A square before each highlighted color. Click it to pick another.")),
  "editor.sqlInStrings": toggle("SQL in strings", true,
    "Color and complete SQL statements written inside TypeScript, JavaScript, PHP and Rust strings."),
  "editor.htmlInStrings": toggle("HTML in strings", true,
    "Color and complete HTML written inside TypeScript, JavaScript, PHP and Rust strings, and close its tags."),
  "editor.strikeDeprecated": inGroup("Display", toggle("Strike through deprecated", true,
    "Draw a line through names tagged @deprecated in TypeScript and JavaScript, where declared and where used.")),
  "editor.renderJsdoc": inGroup("Display", choice("Render JSDoc comments", "libraries",
    { off: "Off", libraries: "Library files", all: "All files" },
    "Draws /** */ comments above declarations as formatted docs, like the hover card. Place the cursor in one, or press Edit comment, to see and change the text.")),
  "editor.previewTabs": onPage("files", inGroup("Project card", toggle("Preview on single click", true,
    "A single click in the Project card opens a preview tab that the next click replaces. Double-click, click inside or edit to keep it."))),
  "editor.pauseWhileTyping": onPage("background", toggle("Pause background work while typing", true,
    "Project scans, git and file refreshes, auto fetch, preview reloads and syncing wait until you stop typing, so completion and type info answer first.")),
  "editor.autoBackticks": toggle("Automatic backticks", true,
    "Typing ${ inside quotes in TypeScript or JavaScript turns them into backticks."),

  "editor.suggestIgnored": inGroup("Completion", toggle("Suggest ignored files", false,
    "Completion also offers what git ignores: paths in imports, names to import and class names from ignored files and folders. Installed packages are always offered.")),

  "editor.findShowsReplace": toggle("Find shows replace", false,
    K("⌘F opens the find bar with the replace row too. The cursor stays in the find field.")),

  "editor.formatOnSave": toggle("Format on save", true,
    K("⌘S formats the file where the project chose a formatter: a Prettier pinned in brisa.json, or a config file such as .prettierrc or rustfmt.toml. ⌥⌘L formats at any time.")),

  "registry.enabled": onPage("editor", inGroup("Package search", toggle("Find packages from completion", true,
    "Completion also looks for the typed name in the Deno standard library, on JSR and on npm, and shows a preview before it adds the import and the deno.json or package.json entry. Only the word you typed goes to the registry, and only when you press Ctrl+Space, never while typing."))),
  "registry.jsr.enabled": onPage("editor", inGroup("Package search", toggle("Search JSR", true,
    "Looks in the Deno standard library and on JSR (jsr.io) in Deno projects. Needs Find packages from completion."))),
  "registry.npm.enabled": onPage("editor", inGroup("Package search", toggle("Search npm", true,
    "Looks on npm (registry.npmjs.org) in Deno and Node projects. In a Node project the package goes to package.json, and you are asked before it is installed. Needs Find packages from completion."))),
  "ai.completion.enabled": toggle("Inline completion", false,
    "Suggests how the code goes on, in gray after the cursor, with a model that runs in Ollama. Tab or Right accepts, Esc dismisses. The text around the cursor goes to the address below and nowhere else."),
  "ai.completion.endpoint": field("Ollama address", "http://localhost:11434", "Where Ollama listens."),
  "ai.completion.model": field("Model", "qwen2.5-coder:7b", "A model that can fill gaps in code, such as qwen2.5-coder or starcoder2. Get it with: ollama pull qwen2.5-coder:7b"),
  "ai.completion.length": choice("Length", "long", { short: "Short", line: "Whole line", long: "Several lines" },
    "How much is suggested at once: some words, up to the end of the line, or the lines that follow too. The shorter ones come sooner."),
  "ai.completion.keepLoaded": toggle("Keep the model in memory", false,
    "Loads the model when Brisa opens and keeps it loaded, so that suggestions come fast after a pause too. It takes its memory, several GB, all that time. Ollama frees it within ten minutes after Brisa closes."),
  "languages.rust.enabled": inGroup("Rust", toggle("Use rust-analyzer", true,
    "Starts it in projects with a Cargo.toml. It runs the project's build scripts and macros, so turn it off for code you do not trust.")),
  "languages.rust.path": inGroup("Rust", field("Path of rust-analyzer", "", "The whole path of the program, when the one found is not the one you want.")),
  "languages.rust.checkOnSave": inGroup("Rust", toggle("Check on save", true, "Saving a file runs Cargo, whose errors and warnings show as problems.")),
  "languages.rust.checkCommand": inGroup("Rust", choice("Check with", "check", { check: "cargo check", clippy: "cargo clippy" },
    "Clippy also suggests better code, and takes longer. It needs: rustup component add clippy")),
  "languages.rust.allFeatures": inGroup("Rust", toggle("All features", false, "Reads the code with every Cargo feature on, instead of the default ones.")),

  "languages.php.enabled": inGroup("PHP", toggle("Use a language server", true, "Starts Intelephense, or else phpactor, in projects with a composer.json.")),
  "languages.php.path": inGroup("PHP", field("Path of the server", "", "The whole path of Intelephense or phpactor, when the one found is not the one you want.")),
  "languages.lua.enabled": inGroup("Lua", toggle("Use lua-language-server", true, "Starts it in projects with a .luarc.json, main.lua or conf.lua.")),
  "languages.lua.path": inGroup("Lua", field("Path of lua-language-server", "", "The whole path of the program, when the one found is not the one you want.")),
  "languages.python.enabled": inGroup("Python", toggle("Use a language server", true, "Starts Pyright, or else basedpyright, in Python projects. It runs the project's .venv to find its packages, so turn it off for code you do not trust.")),
  "languages.python.path": inGroup("Python", field("Path of the server", "", "The whole path of pyright-langserver or basedpyright-langserver, when the one found is not the one you want.")),
  "languages.php.container": inGroup("PHP", field("Docker container", "",
    "The name of the container with PHP and Composer. Empty uses the ones installed here, or else a running container that uses this project's files. For one project only, set it in its brisa.json.")),
  "languages.php.arrayKeys": inGroup("PHP", toggle("Infer array keys", true,
    "Completes the keys of arrays, and the members of objects inside them, from the code that builds them. It needs no language server.")),
  "languages.php.version": inGroup("PHP", field("PHP version", "", "The version the code is for, such as 8.3.0. Empty takes the one of the container. Only Intelephense reads it; phpactor takes it from composer.json.")),

  "languages.typescript.floatingPromises": inGroup("TypeScript", toggle("Warn on promise misuse", true,
    "Warns when a call that returns a Promise is left without await, .catch, return or void, and when await is used on a value that is no Promise. Quick fixes add await or void, or remove await.")),
  "languages.typescript.importOnPaste": inGroup("TypeScript", toggle("Import copied names on paste", true,
    K("Copy the whole name of something exported, in the project or in a library, and paste it in another file: its import is added. Undo takes out the import first. ⇧⌘V pastes only the text."))),
  "languages.typescript.tryWithoutCatch": inGroup("TypeScript", toggle("Warn on try without catch", true,
    "Warns when a try has a finally but no catch, so its errors go on unhandled. A quick fix adds the catch.")),

  "languages.typescript.duplicatedCode": inGroup("TypeScript", toggle("Warn on duplicated code", true,
    "Warns on code of five lines or more that is written somewhere else in the project too, even with other variable names. The fix goes to the other copy.")),
  "languages.typescript.unusedExports": inGroup("TypeScript", toggle("Warn on unused exports", true,
    "Grays out and warns about an exported name that nothing in the project uses. Importing it without using it does not count. Unused local names and imports are always marked.")),

  "problems.includeIgnored": onPage("background", inGroup("Problems check", toggle("Check ignored files", false,
    "The background problems check also takes files that .gitignore (or another git ignore rule) hides. Off by default; generated folders such as node_modules stay skipped. Takes effect at the next check."))),

  "problems.scanDelay": onPage("background", inGroup("Problems check", number("Check other files after", 90, [0, 600, 10],
    "Seconds without saving or typing before the background problems check looks at the project again after a file changed. Each save restarts the wait, so nothing runs while you work. Files open in an editor are always checked as you type. 0 checks only when the project opens.",
    { unit: "s" }))),

  "files.showIgnored": inGroup("Project card", toggle("Show ignored files", true,
    "List what git ignores, dimmed, in the Project card. The card's eye button overrides this for one project.")),
  "files.selectOpened": inGroup("Project card", toggle("Always select opened file", true,
    "Show the file of the editor in front in the Project card, opening its folders.")),
  "files.autoSave": inGroup("Saving", choice("Auto save", "afterDelay",
    { afterDelay: "After a pause", onFocusChange: "On focus change", off: "Off" },
    K("When edits are saved. ⌘S always saves. With Off, unsaved edits are kept for the next time the file opens."))),
  "files.autoSaveDelay": inGroup("Saving", number("Auto save delay", 1500, [200, 10000, 100],
    "How long to wait after typing, with Auto save set to After a pause.", { unit: "ms" })),
  "files.writeDelay": inGroup("Saving", choice("Write auto saves to disk", "30",
    { "0": "At once", "10": "10 s", "30": "30 s", "60": "1 min", "300": "5 min" },
    K("Auto save keeps edits in memory and writes the file at most this often. ⌘S, leaving the editor, git, moving a file and quitting always write at once."))),
  "files.writeForTasks": inGroup("Saving", toggle("Write at once while a task runs", true,
    "While a terminal or task of the project is busy, auto save goes straight to disk, so a dev server with hot reload sees every edit.")),
  "files.recoveryDelay": inGroup("Saving", choice("Recovery copy after", "5",
    { "1": "1 s", "5": "5 s", "30": "30 s", "60": "1 min" },
    "Edits that are only in memory are also copied to Brisa's own folder, outside the project. This is the most work a crash or a power cut can cost.")),
  "files.memory": number("Files kept in memory", 100, [0, 1000, 50],
    "Files you opened show again at once, and are checked against the disk after. 0 keeps none.", { unit: "MB" }),

  "terminal.fontFamily": inGroup("Font", font("Font family", "Font of terminals.")),
  "terminal.fontSize": inGroup("Font", number("Font size", 12, [8, 32, 1], "Text size in terminals.", { unit: "px" })),
  "terminal.lineHeight": inGroup("Font", number("Line height", 1, [1, 2, 0.05], "Space between terminal rows.", { slider: true })),
  "terminal.cursorStyle": inGroup("Cursor", choice("Cursor style", "block", { bar: "Bar", block: "Block", underline: "Underline" },
    "Shape of the terminal cursor.")),
  "terminal.cursorBlink": inGroup("Cursor", toggle("Blinking cursor", false, "Blink the terminal cursor.")),
  "terminal.scrollback": number("Scrollback", 10000, [100, 100000, 1000], "Lines kept above the visible terminal.",
    { unit: "lines" }),
  "terminal.smoothSpinner": toggle("Smooth spinner", true,
    "Turn spinners smoothly. On Linux this can keep the GPU busy for as long as a program is open in a terminal. While the mouse or the keyboard is in use they turn in small steps anyway. Off always turns them that way, which costs less."),

  "git.fileColors": toggle("File colors", true, "Color changed, new and ignored files in the Project card."),
  "git.changesTree": toggle("Changes as a tree", true,
    "Group changed files by folder in the Changes card, with a checkbox per folder. Off shows a flat list."),
  "git.autoFetchMinutes": number("Fetch every", 5, [0, 120, 1],
    "Fetches and prunes every remote of the open projects in the background. 0 turns it off.", { unit: "min" }),

  "chat.enabled": toggle("Chat", true,
    "Encrypted chat with other people who use Brisa, through a private GitHub repository. Off removes it completely: its rail button and card go, nothing is checked on GitHub and nobody sees you online."),

  "database.mysql.enabled": toggle("Use MySQL", true,
    "Off removes it from the Database panel. Its connections and queries are kept."),
  "database.mysql.confirmWrites": toggle("Ask before a query changes it", true, "Off runs queries that change rows or tables at once. Databases in production always ask, and copies never do."),
  "database.mysql.refresh": number("Refresh every", 5, [0, 3600, 1],
    "Seconds between looks at what your app changed in the database that shows. 0 is never. Each database can have its own. Only local ones refresh without one."),
  "database.mysql.backupBeforeMigration": toggle("Back up before a migration", true, "Keeps the database as it was before its tables change."),
  "database.mysql.dailyBackup": toggle("Back up once a day", true, "The first time that a database opens in the day, if it changed since the last backup."),
  "database.mysql.keepBackups": number("Backups to keep", 10, [1, 100, 1], "Older ones that Brisa made by itself go first. The ones made by hand stay."),
  "database.sqlite.enabled": toggle("Use SQLite", false,
    "Off removes it from the Database panel. The files and the migrations of a project are not touched."),
  "database.sqlite.file": field("New databases go in", "db/local.db", "The file that a project gets with its first table. Git ignores it."),
  "database.sqlite.confirmWrites": toggle("Ask before a query changes it", true, "Off runs queries that change rows or tables at once. Copies never ask."),
  "database.sqlite.backupBeforeMigration": toggle("Back up before a migration", true, "Keeps the database as it was before its tables change."),
  "database.sqlite.dailyBackup": toggle("Back up once a day", true, "The first time that a database opens in the day, if it changed since the last backup."),
  "database.sqlite.keepBackups": number("Backups to keep", 10, [1, 100, 1], "Older ones that Brisa made by itself go first. The ones made by hand stay."),
  "database.sqlite.refresh": number("Refresh every", 5, [0, 3600, 1], "Seconds between looks at what your app changed in the database that shows. 0 is never."),
  "database.krv.enabled": toggle("Use Deno KRV", false,
    "Off removes it from the Database panel. The code of a project and its databases are not touched."),
  "database.krv.file": field("New databases go in", "krv/local.db", "The file that a project gets with its first table. Git ignores it."),
  "database.krv.confirmWrites": toggle("Ask before a call changes rows", true,
    "Off runs calls that change rows at once. Remote databases always ask, and copies never do."),
  "database.krv.refresh": number("Refresh every", 5, [0, 3600, 1],
    "Seconds between looks at what your app changed in the database that shows. 0 is never. Each database can have its own. Remote ones only refresh when theirs says so."),
  "database.krv.backupBeforeMigration": toggle("Back up before a migration", true, "Keeps the database as it was before its tables change. Files only."),
  "database.krv.dailyBackup": toggle("Back up once a day", true, "The first time that a database opens in the day, if it changed since the last backup. Files only."),
  "database.krv.keepBackups": number("Backups to keep", 10, [1, 100, 1], "Older ones that Brisa made by itself go first. The ones made by hand stay."),
  "database.kv.enabled": toggle("Use Deno KV", false,
    "Off removes it from the Database panel. The databases and the calls of a project are not touched."),
  "database.kv.file": field("New databases go in", "kv/local.db", "The file that a new database gets. Git ignores it."),
  "database.kv.confirmWrites": toggle("Ask before a call writes", true,
    "Off runs calls that write at once. Remote databases always ask, and copies never do."),
  "database.kv.refresh": number("Refresh every", 5, [0, 3600, 1],
    "Seconds between looks at what your app changed in the database that shows. 0 is never. Each database can have its own. Remote ones only refresh when theirs says so."),
  "database.kv.keepIndexes": toggle("Keep the entries that find others in step", true,
    "When a field changes that another entry has in its key, such as [\"users_by_email\", email], that entry changes in the same commit."),
  "database.kv.dailyBackup": toggle("Back up once a day", true, "The first time that a database opens in the day, if it changed since the last backup. Files only."),
  "database.kv.keepBackups": number("Backups to keep", 10, [1, 100, 1], "Older ones that Brisa made by itself go first. The ones made by hand stay."),

  "discord.enabled": toggle("Discord Rich Presence", true,
    "Shows \"Playing Brisa\" in Discord with the time open, the project and the card in front. Needs the Discord app running on this computer."),
  "discord.hideProject": toggle("Hide project name in Discord", false,
    "Leaves the project name out of the Discord status."),

  "preview.hardwareAcceleration": inGroup("Performance", choice("Hardware acceleration", "auto",
    { auto: "Auto", on: "On", off: "Off" },
    "Lets Chrome draw the Web Preview with the GPU. Auto uses it when Chrome allows. On also ignores Chrome's GPU blocklist. Off draws in software. Changing it restarts the preview browser.")),

  "viewBar.saveAs": choice("Save new views as", "project", { project: "This project", global: "All projects" },
    "Where the + button of the views bar puts a new view. Change a view's scope later in the list below or in its right-click menu."),
  "viewBar.syncNew": toggle("Sync new global views between computers", false,
    "A view saved for all projects also follows you to your other computers through Settings > Sync, which must be on."),

  "preview.enabled": toggle("Web Preview", true,
    "Off removes the preview from Brisa: its rail button, cards, window and menu entries go, its browser stops and ports are not read. Local addresses then open in your browser."),
  "preview.ownWindow": toggle("Open Preview in its own window", false,
    "Opens the Web Preview in a separate Brisa window instead of a card, so drawing its frames never takes time from the editor's window. Useful with heavy pages such as React apps. Each project has one, with its own Devtools."),
  "preview.detectPorts": toggle("Detect listening ports", true,
    "Reads the ports your terminals listen on and offers them in the Web Preview. Off still offers the addresses the terminal prints. One project can also turn off all detection in Project settings."),

  "preview.maxFps": inGroup("Performance", number("Max frame rate", 30, [5, 60, 1],
    "Most frames per second drawn from a page that moves by itself. Lower values leave more CPU for typing. A page you are using has no limit.", { unit: "fps" })),

  "preview.worker": inGroup("Performance", toggle("Preview socket in a worker", true,
    "Reads the Web Preview's frames in a Web Worker, so receiving and decoding them never runs on the window's thread. Applies when the preview browser connects: restart Brisa after changing it.")),

  "preview.pauseWhileTyping": inGroup("Performance", toggle("Pause while typing", true,
    "Stops the preview stream while you type outside it, and resumes a moment after you stop.")),

  // Read by the `brisa` command (app/brisa.sh), not by the window.
  "debug.viewTiming": toggle("Show view switch timings", false,
    "After switching views, a file opens in a tab with how long loading, the first frames and long tasks took, to find what is slow."),

  "debug.previewFrames": toggle("Log Preview frames", false,
    "Records what Chrome sends to the Preview and what the canvas shows (sizes, clicks, page changes). Read it below, turn off when done."),

  "debug.typingTiming": toggle("Log typing timings", false,
    "Writes how long key presses take to show, the window's long tasks and the commands sent to the app to .brisa/typing-timing.txt in the project. Restart Brisa after turning it on."),

  "debug.stallLog": toggle("Log window freezes", false,
    "Writes each frame that takes over 200 ms to .brisa/stalls.txt in the project, with the commands and events just before it. Restart Brisa after turning it on."),

  "usage.enabled": toggle("System Usage", true,
    "Shows how much of this computer's processor, GPU, memory and disk is in use, and how much of it by Brisa and its tasks. Off removes the rail button and the card, and nothing is measured."),
  "usage.header": toggle("Always show in the header", true,
    "Keeps the bars and percentages at the top of the window. Click them for the card. Off leaves only the bars of the rail."),
  "usage.cpu": inGroup("Show", toggle("CPU", true, "How busy the processor is.")),
  "usage.gpu": inGroup("Show", toggle("GPU", true, "How busy each GPU is, when it tells. The header shows the busiest.")),
  "usage.memory": inGroup("Show", toggle("Memory", true, "How much memory is in use.")),
  "usage.disk": inGroup("Show", toggle("Disk", true, "How full the project's disk is, and how much is read and written.")),
  "usage.interval": choice("Measure every", "2", { "1": "1 second", "2": "2 seconds", "5": "5 seconds" },
    "Less often takes less of the processor."),
  "usage.warnAt": number("Warn at", 90, [50, 100, 5],
    "The bars of memory and disk turn red when they are this full.", { unit: "%", slider: true }),

  "s3.enabled": toggle("S3 Buckets", true,
    "A panel with the files of S3, Cloudflare R2 and other storage that works like S3. Off removes the panel and its rail button. Connections are kept."),
  "s3.refresh": number("Refresh every", 5, [0, 3600, 1],
    "Seconds between looks at the folder that shows, for storage on this computer. 0 is never. Others only refresh when their own settings say so, because each look is a request that may be billed.", { unit: "s" }),
  "s3.previewSize": number("Preview files up to", 5, [0, 200, 1],
    "Larger files are downloaded for their preview only when you ask.", { unit: "MB" }),
  "s3.uploads": number("Uploads at once", 4, [1, 16, 1], "Files that are sent at the same time."),
  "s3.linkTime": choice("Links work for", "3600", { "900": "15 minutes", "3600": "1 hour", "86400": "1 day", "604800": "7 days" },
    "What a new share link starts with. S3 allows 7 days at most."),
  "s3.confirmDelete": toggle("Ask before deleting", true,
    "Off deletes at once in buckets that keep old versions. The others always ask, because nothing brings the files back."),

  "update.auto": toggle("Automatic updates", true,
    "The brisa command installs newer versions in the background. They are used the next time Brisa starts."),
  "rail.enabled": toggle("Show the rail", true,
    "The icons that open the cards. Off gives its room to the cards. They still open with their keys, from Search actions and from a button in the header, and background tasks show as toasts."),
  "rail.side": choice("Side", "right", { right: "Right", left: "Left", bottom: "Bottom" }, "Where the rail is in the window."),
  "plugins.off": text("Plugins that are off", "", "Names of plugins, with spaces between them. Settings > Plugins has a switch for each. Some have a setting of their own in place of this, such as chat.enabled."),

  "plugins.removed": text("Plugins of Brisa that are uninstalled", "", "Names of plugins, with spaces between them. They are off, and Settings > Plugins shows them in Browse."),
  "plugins.offers": toggle("Offer plugins over files", true, "A line over a file that a plugin which is off would do more with. It comes until you turn the plugin on or say no, once for each plugin."),
  "plugins.autoUpdate": toggle("Update plugins by themselves", false, "New versions of the plugins you installed come without asking, once a day. One that asks for more, or came from an address, always waits for you."),
  "plugins.chosen": text("What the first screen was answered with", "", "The set that was picked, such as web. Empty shows the first screen, which asks what you want in Brisa."),

  "rail.hidden": text("Hidden rail icons", "", "Names of the rail buttons that are not shown. Settings > Rail has a switch for each."),
  "rail.order": text("Rail order", "files tasks changes log terminal preview problems stats http",
    "The rail, in order. Names of cards, with | for a space, - for a line and ~ for a flexible space. Settings > Rail changes it."),
  "update.channel": choice("Channel", "canary", { canary: "Canary (latest master)", stable: "Stable (latest release)" },
    "Which versions to install. Stable follows release tags like v1.0.0."),
};

export type Key = keyof typeof settings;
export type Values = { [K in Key]: (typeof settings)[K]["default"] extends boolean ? boolean
  : (typeof settings)[K]["default"] extends number ? number
  : (typeof settings)[K] extends Choice<infer T> ? T
  : (typeof settings)[K] extends KeyOverrides | ProjectColors ? Record<string, string[]>
  : string };

/** Not taken from a project's brisa.json: opening somebody's project must not send your code anywhere or run its programs. */
export const onlyYours = (key: Key) => /^ai\.|^languages\..*\.path$/.test(key);

export const keys = Object.keys(settings) as Key[];
/** Whether settings of Brisa begin with this name, so that no plugin takes it. */
export const ofSettings = (name: string) => keys.some((key) => key.startsWith(`${name}.`));
export const definition = (key: Key): Definition => settings[key];
export const defaults = Object.fromEntries(keys.map((key) => [key, settings[key].default])) as Values;

/** The page of Settings that shows it. */
export const pageOf = (key: Key): string => definition(key).page ?? key.split(".")[0];

export function jsonSchema() {
  const property = (key: Key) => {
    const it = definition(key);
    const base = { description: it.description, default: it.default };
    if (it.type === "number") return { ...base, type: "number", minimum: it.min, maximum: it.max };
    if (it.type === "choice") return { ...base, enum: Object.keys(it.options) };
    if (it.type === "keys") {
      const keyList = { anyOf: [{ type: "string" }, { type: "array", items: { type: "string" } }] };
      const properties = Object.fromEntries(Object.entries(actions).map(([id, label]) => [id, { ...keyList, description: label }]));
      return { ...base, type: "object", properties, additionalProperties: false };
    }
    if (it.type === "projectColors") {
      const items = { type: "string", pattern: "^#[0-9a-fA-F]{6}$" };
      return { ...base, type: "object", additionalProperties: { type: "array", items, minItems: 1, maxItems: MOST } };
    }
    return { ...base, type: it.type === "boolean" ? "boolean" : "string" };
  };
  return {
    $schema: "http://json-schema.org/draft-07/schema#",
    title: "Brisa settings",
    type: "object",
    properties: {
      $schema: { type: "string" },
      version: { type: "integer", minimum: 1, description: "Which names the settings have. Brisa writes it and migrates older files." },
      ...Object.fromEntries(keys.map((key) => [key, property(key)])),
    },
    additionalProperties: false,
  };
}
