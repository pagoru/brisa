/** Problems of a file, sorted into errors (the code is wrong) and warnings (types missing, setup not met). */
import ts from "typescript";
import { floating } from "./floating.ts";
import { withoutCatch } from "./tryCatch.ts";

export type Problem = { from: number; to: number; error: boolean; message: string; code?: number; canAwait?: boolean };

/** Unused names (6133, 6192, 6196, 6198, 6199, 6205) and deprecated uses (6385, 6387). */
const WARNED = new Set([6133, 6192, 6196, 6198, 6199, 6205, 6385, 6387]);

/** Strictness (7xxx: implicit any and the like) and setup checks count as warnings, never as errors. */
export const isWarning = (code: number, category: ts.DiagnosticCategory) =>
  category !== ts.DiagnosticCategory.Error || WARNED.has(code) || (code >= 7000 && code < 8000);

/** Quiet by default: only suggestions that say a name is unused, deprecated or has no type. */
const wanted = (d: ts.DiagnosticWithLocation) =>
  d.reportsUnnecessary || d.reportsDeprecated || (d.code >= 7043 && d.code <= 7051);

/** `syntaxOnly` skips the type check, which is what takes long. */
export function diagnose(service: ts.LanguageService, path: string, syntaxOnly = false, topLevelAwait = false): Problem[] {
  if (syntaxOnly) return service.getSyntacticDiagnostics(path).map(toProblem);
  const found = [...service.getSyntacticDiagnostics(path), ...service.getSemanticDiagnostics(path)];
  const seen = new Set(found.map((d) => `${d.start}:${d.code}`));
  const hints = service.getSuggestionDiagnostics(path).filter((d) => wanted(d) && !seen.has(`${d.start}:${d.code}`));
  const source = service.getProgram()?.getSourceFile(path);
  return [...found, ...hints].map(toProblem).concat(floating(service, path, topLevelAwait), source ? withoutCatch(source) : []);
}

const toProblem = (d: ts.Diagnostic): Problem => ({
  from: d.start ?? 0,
  to: (d.start ?? 0) + (d.length ?? 0),
  error: !isWarning(d.code, d.category),
  message: ts.flattenDiagnosticMessageText(d.messageText, "\n"),
  code: d.code,
});
