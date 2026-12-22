/** What Settings > Languages says of each language. Its programs are the ones of app/core/src/languages.rs. */
export type Language = {
  /** As in `languages.<id>.*` and in app/core/src/languages.rs. */
  id: string;
  name: string;
  /** One line for the list in Settings > Languages. */
  short: string;
  about: string;
  /** Has a language server in lsp/servers.ts, rather than Brisa's own service. */
  server: boolean;
  /** Only one of these is needed. */
  servers: string[];
  /** `contained`: it can also be in a Docker container. */
  /** `auto`: Brisa can download it into its own cache (a list in app/core/src/language_install.rs). */
  programs: Record<string, { use: string; install?: string; contained?: boolean; auto?: boolean }>;
  /** More words that find it in the search. */
  words: string;
};

export const languages: Language[] = [
  {
    id: "typescript",
    name: "TypeScript",
    short: "TypeScript and JavaScript, run with Deno",
    about: "TypeScript and JavaScript use Brisa's own service. It needs Deno and no language server.",
    server: false,
    servers: [],
    programs: {
      deno: { use: "Runs the service", auto: true, install: "https://docs.deno.com/runtime/getting_started/installation" },
      typescript: { use: "Compiler behind problems and completion. Deno downloads it" },
      node: { use: "Runs the project's own scripts. Not needed by the editor", auto: true, install: "https://nodejs.org/en/download" },
    },
    words: "typescript javascript tsx jsx deno node language server lsp",
  },
  {
    id: "rust",
    name: "Rust",
    short: "Projects with a Cargo.toml",
    about: "Used in projects with a Cargo.toml.",
    server: true,
    servers: ["rust-analyzer"],
    programs: {
      "rust-analyzer": { auto: true, use: "Language server: problems, completion, hover, definitions, usages and renames", install: "rustup component add rust-analyzer" },
      cargo: { use: "Builds, runs and tests", install: "https://rustup.rs" },
      rustc: { use: "Compiler", install: "https://rustup.rs" },
      rustfmt: { use: "Formats the code", install: "rustup component add rustfmt" },
    },
    words: "rust cargo rustc rustup rustfmt rust-analyzer language server lsp",
  },
  {
    id: "php",
    name: "PHP",
    short: "Projects with a composer.json",
    about: "The server needs a composer.json. Syntax colors and array key suggestions work without it.",
    server: true,
    servers: ["intelephense", "phpactor"],
    programs: {
      intelephense: { auto: true, use: "Language server: problems, completion, hover, definitions and usages. It runs here with Node and needs no PHP. Renaming needs its paid license", install: "npm install -g intelephense" },
      phpactor: { use: "Another language server, free, used when Intelephense is missing. It needs PHP on this computer, not in a container", install: "https://phpactor.readthedocs.io/en/master/usage/standalone.html" },
      php: { use: "Says which version the code is for, and runs Composer", contained: true, install: "https://www.php.net/manual/en/install.php" },
      composer: { use: "Runs the scripts of composer.json, listed in Tasks", contained: true, install: "https://getcomposer.org/download/" },
    },
    words: "php docker container composer intelephense phpactor phtml inc module install drupal language server lsp array keys phpdoc",
  },
  {
    id: "lua",
    name: "Lua",
    short: "Projects with a .luarc.json or main.lua",
    about: "Used in projects with a .luarc.json, main.lua or conf.lua. Syntax colors work without it.",
    server: true,
    servers: ["lua-language-server"],
    programs: {
      "lua-language-server": { auto: true, use: "Language server: problems, completion, hover, definitions, usages and renames", install: "brew install lua-language-server, or https://luals.github.io" },
    },
    words: "lua luau love2d neovim lua-language-server luals language server lsp",
  },
];
