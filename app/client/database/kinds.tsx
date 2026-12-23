/** The kinds of database that Brisa works with. Settings > Databases turns each on, and only those show in the Database card. */
import type { ReactNode } from "react";
import type { Key } from "../settings/schema";

export type Kind = {
  /** As in `database.<id>.*`. */
  id: "krv" | "kv" | "sqlite" | "mysql";
  name: string;
  /** One line for the list. */
  short: string;
  about: string;
  icon: ReactNode;
  enabled: Extract<Key, `database.${string}.enabled`>;
  /** What it does in Brisa. */
  gives: string[];
  /** More words that find it in the search. */
  words: string;
};

const badge = (color: string, text: string, size: number) => (
  <svg className="file-icon" viewBox="0 0 16 16" aria-hidden>
    <path d="M2 4.2c0-1.4 2.7-2.4 6-2.4s6 1 6 2.4v7.6c0 1.4-2.7 2.4-6 2.4s-6-1-6-2.4z" fill={color} fillOpacity={0.22} stroke={color} strokeWidth={0.9} />
    <path d="M2 4.2c0 1.4 2.7 2.4 6 2.4s6-1 6-2.4" fill="none" stroke={color} strokeWidth={0.9} />
    <text x="8" y="11.6" fill={color} fontSize={size} fontWeight={700} textAnchor="middle" fontFamily="sans-serif">{text}</text>
  </svg>
);

export const kinds: Kind[] = [
  {
    id: "krv",
    name: "Deno KRV",
    short: "Tables over Deno KV, in the project",
    about: "Tables and relations over Deno KV. They are drawn as a diagram and kept as code in the project. The database is a file, so there is nothing to install or start.",
    icon: badge("var(--ansi-bright-green, #7cc08a)", "KRV", 4.6),
    enabled: "database.krv.enabled",
    gives: ["Tables by drag and drop", "Migrations", "Rows", "Calls in TypeScript", "Backups", "Tests and test rows"],
    words: "deno krv kv tables diagram relations migrations backups key value sqlite database databases",
  },
  {
    id: "kv",
    name: "Deno KV",
    short: "Keys and values, without tables",
    about: "The key-value database that is part of Deno: a file, or one of Deno Deploy. Brisa shows its entries as they are, and asks for no schema.",
    icon: badge("var(--ansi-bright-yellow, #e0b95f)", "KV", 5.4),
    enabled: "database.kv.enabled",
    gives: ["Entries by prefix", "Fields as columns", "Values as TypeScript", "Entries that belong together", "Calls in TypeScript", "Backups", "Tests"],
    words: "deno kv key value keys prefix entries expire versionstamp counter backups sqlite database databases",
  },
  {
    id: "sqlite",
    name: "SQLite",
    short: "A database in one file",
    about: "Tables and relations drawn as a diagram, over any SQLite file. Migrations are plain SQL in the project's db folder. SQLite is part of Brisa, so there is nothing to install or start.",
    icon: badge("var(--ansi-bright-cyan, #5fb8c4)", "LITE", 4.4),
    enabled: "database.sqlite.enabled",
    gives: ["Tables by drag and drop", "Migrations", "Rows", "Queries in SQL", "Backups", "Tests and test rows"],
    words: "sqlite sql file db tables diagram relations migrations backups database databases",
  },
  {
    id: "mysql",
    name: "MySQL",
    short: "MySQL and MariaDB servers",
    about: "Tables and relations drawn as a diagram, over any MySQL or MariaDB server, also through an SSH tunnel. Migrations are plain SQL in the project. Passwords stay in your system's keychain.",
    icon: badge("var(--ansi-bright-blue, #6f9fd8)", "SQL", 4.8),
    enabled: "database.mysql.enabled",
    gives: ["Tables by drag and drop", "Migrations", "Rows", "Queries in SQL", "Backups", "Tests and test rows", "What the server runs", "SQL completion in strings"],
    words: "mysql mariadb sql server ssh tunnel tables diagram relations migrations backups database databases",
  },
];
