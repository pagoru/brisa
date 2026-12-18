/** SQL written inside a string of another language: telling it from prose, and its tokens. No editor here. */

/** Stands for code put into the string, such as `${id}`: part of a name, whatever it is. */
export const HOLE = "\u00a4";

export type SqlKind = "keyword" | "function" | "number" | "comment" | "placeholder" | "text";
export type SqlToken = { from: number; to: number; kind: SqlKind | "string" };

const words = (text: string) => text.trim().split(/\s+/);

/** Only words that are seldom a column's name: `name`, `status` or `date` would be colored as keywords. */
export const KEYWORDS = words(`
  ADD AFTER ALL ALTER ANALYZE AND ANY AS ASC AUTO_INCREMENT BEFORE BEGIN BETWEEN BY CASCADE CASE CAST CHECK COLLATE
  COLUMN COMMIT CONFLICT CONSTRAINT CREATE CROSS CURRENT_DATE CURRENT_TIME CURRENT_TIMESTAMP DATABASE DECLARE DEFAULT
  DELETE DESC DESCRIBE DISTINCT DO DROP DUPLICATE ELSE END EXCEPT EXISTS EXPLAIN FALSE FETCH FOR FOREIGN FROM FULL
  FUNCTION GRANT GROUP HAVING IF IGNORE ILIKE IN INDEX INNER INSERT INTERSECT INTERVAL INTO IS JOIN KEY LATERAL LEFT
  LIKE LIMIT NATURAL NOT NULL OFFSET ON OR ORDER OUTER OVER PARTITION PRIMARY PROCEDURE RECURSIVE REFERENCES REGEXP
  RENAME REPLACE RESTRICT RETURNING REVOKE RIGHT ROLLBACK SCHEMA SELECT SET TABLE TEMPORARY THEN TO TRANSACTION
  TRIGGER TRUE TRUNCATE UNION UNIQUE UNSIGNED UPDATE USING VALUES VIEW WHEN WHERE WINDOW WITH`);
export const TYPES = words(`
  BIGINT BLOB BOOLEAN CHAR DATETIME DECIMAL DOUBLE FLOAT INT INTEGER JSONB LONGTEXT MEDIUMTEXT NUMERIC SERIAL SMALLINT
  TIMESTAMP TIMESTAMPTZ TINYINT UUID VARBINARY VARCHAR`);
const KNOWN = new Set([...KEYWORDS, ...TYPES]);
const isKeyword = (word: string) => KNOWN.has(word.toUpperCase());

const LEADING = /^(?:\s+|--[^\n]*(?:\n|$)|\/\*[\s\S]*?\*\/|\()+/;
const STATEMENT = /^(?:select|insert|update|delete|replace|with|create|alter|drop|truncate)\b/i;
/** A table's or column's name, quoted or not, maybe with its schema. Drupal writes tables as `{users}`. */
const NAME = `(?:[\\w${HOLE}$?:%]|\\{[\\w${HOLE}.]+\\}|\`[^\`]*\`|"[^"]*"|\\[[^\\]]*\\]|\\.)+`;
const pattern = (text: string) => new RegExp(text.replaceAll("NAME", NAME).replace(/ /g, "\\s+").replace(/~/g, "\\s*"), "i");

const OBJECT = "(table|index|view|database|schema|trigger|function|procedure|user|role|sequence|type|extension)";
const INSERT = pattern(`^(insert|replace)(?: (?:ignore|low_priority|delayed|or \\w+))? (into) NAME~(\\(|;|$|(?:as|values?|select|set|default|with|partition)\\b)`);
const UPDATE = pattern(`^(update) (?:ignore )?NAME(?:[\\s\\S]*?)\\s(set) (?:NAME~(?:,[^=]*)?=|\\(|${HOLE})`);
const DELETE = pattern(`^(delete) (?:NAME )?(from) NAME~(;|$|,|(?:as|where|using|order|limit|returning|join|inner|left)\\b|\\w+ where\\b)`);
const WITH = pattern(`^(with) (?:recursive )?NAME~(?:\\([^)]*\\)~)?(as)~(?:(?:not )?materialized~)?\\(`);
const DEFINE = pattern(`^(create|alter|drop)(?: (?:or replace|temporary|temp|unique|fulltext|materialized|global|local))* ${OBJECT} (?:concurrently )?(?:if (?:not )?exists )?NAME~([\\s\\S]*)`);
const TRUNCATE = pattern(`^(truncate)(?: (table))? NAME~(?:;|,|$|restart\\b|cascade\\b)`);
const FOLLOWS = /^(?:$|[;,(]|(?:as|on|like|add|drop|modify|change|rename|alter|set|character|convert|engine|cascade|restrict|before|after|for|with|owner|using|partition|identified|returns|start|increment|enable|disable)\b)/i;

/** `SELECT … FROM`, `select … from` or `Select … From`. Prose has `Select … from`. */
function sameCase(...found: (string | undefined)[]) {
  const all = found.filter((word) => word !== undefined);
  return [/^[^a-z]+$/, /^[^A-Z]+$/, /^[A-Z][^A-Z]*$/].some((style) => all.every((word) => style.test(word)));
}

/** `an option` is prose; `count(*) total`, `u.name n` and `CASE x END` are not. */
function isProse(list: string) {
  if (/[*.,()=`"'\d_:?\u00a4]/.test(list)) return false;
  const plain = list.trim().split(/\s+/);
  return plain.some((word, i) => i > 0 && !isKeyword(word) && !isKeyword(plain[i - 1]));
}

/** `the list`, but not a table `a` followed by `JOIN`. */
function startsProse(target: string) {
  const found = /^(?:the|an?|your|this|that|these|those|our|my|their|its|each|all|any)\s+([a-z]+)/i.exec(target);
  return found !== null && !isKeyword(found[1]);
}

function isSelect(whole: string) {
  // A column may be called `from`, in quotes.
  const text = whole.replace(/`[^`]*`|"[^"]*"|'[^']*'/g, (quoted) => HOLE.repeat(quoted.length));
  const found = /^(select)\b([\s\S]+?)\b(from)\b\s*([\s\S]*)/i.exec(text);
  if (found) {
    const [, select, list, from, target] = found;
    if (!sameCase(select, from) || startsProse(target) || !/^(?:$|[\w\u00a4`"[(@:?$%]|\{[\w\u00a4.]+\})/.test(target)) return false;
    const shouted = select === "SELECT" && /[a-z]/.test(list + target);
    return shouted || !isProse(list);
  }
  return /^(?:select|SELECT)\s+(?:\d+\s*(?:$|[,;]|as\b|union\b|where\b)|[\w.]+\(|[*@?])/i.test(text) && !text.startsWith("Select");
}

/** Whether the text of a string is a SQL statement: its shape, not only its first word. */
export function isSql(text: string): boolean {
  const body = text.replace(LEADING, "");
  if (!STATEMENT.test(body)) return false;
  const matches = (shape: RegExp) => {
    const found = shape.exec(body);
    return found !== null && sameCase(found[1], found[2]);
  };
  switch (body[0].toLowerCase()) {
    case "s": return isSelect(body);
    case "i": case "r": return matches(INSERT);
    case "u": return matches(UPDATE);
    case "w": return matches(WITH);
    case "t": {
      const found = TRUNCATE.exec(body);
      return found !== null && (found[1] === "TRUNCATE" || found[2] !== undefined) && sameCase(found[1], found[2]);
    }
  }
  if (/^delete/i.test(body)) return matches(DELETE);
  const found = DEFINE.exec(body);
  return found !== null && sameCase(found[1], found[2]) && (/^[A-Z]+$/.test(found[1]) || FOLLOWS.test(found[3]));
}

/** A statement still being typed, for completion. In capitals, as `select` alone may start any sentence. */
export const startsSql = (text: string) => /^(?:SELECT|INSERT|UPDATE|DELETE|REPLACE|WITH|CREATE|ALTER|DROP|TRUNCATE)\s/.test(text.replace(LEADING, ""));

const TOKEN = new RegExp([
  "(?<comment>--[^\\n]*|/\\*[\\s\\S]*?(?:\\*/|$))",
  "(?<string>'(?:''|\\\\[\\s\\S]|[^'\\\\])*(?:'|$))",
  `(?<quoted>\`[^\`]*(?:\`|$)|"[^"]*(?:"|$)|\\{[\\w${HOLE}.]+\\})`,
  // Not the `::type` of PostgreSQL.
  "(?<placeholder>\\?|(?<![:\\w]):[a-z_]\\w*|\\$\\d+|%s|%\\(\\w+\\)s|@\\w+)",
  `(?<number>\\d+(?:\\.\\d+)?(?![\\w${HOLE}]))`,
  `(?<word>[\\w${HOLE}]+)`,
  `(?<other>[^\\s\\w${HOLE}])`,
].join("|"), "gi");

/** The tokens of a statement. Spaces have none. */
export function sqlTokens(text: string): SqlToken[] {
  const tokens: SqlToken[] = [];
  let previous = "";
  for (const found of text.matchAll(TOKEN)) {
    const [value] = found;
    const from = found.index;
    const to = from + value.length;
    const groups = found.groups!;
    let kind: SqlToken["kind"] = "text";
    if (groups.comment !== undefined) kind = "comment";
    else if (groups.string !== undefined) kind = "string";
    else if (groups.placeholder !== undefined) kind = "placeholder";
    else if (groups.number !== undefined) kind = "number";
    else if (groups.word !== undefined && previous !== ".") {
      if (isKeyword(value)) kind = "keyword";
      else if (text[to] === "(" && !/^(?:into|table|references|on|update|join|as|with)$/i.test(previous)) kind = "function";
    }
    tokens.push({ from, to, kind });
    if (kind !== "comment") previous = value;
  }
  return tokens;
}
