import type ts from "typescript";

/** What auto-import completion asks the language service for. */
export const IMPORTS: ts.UserPreferences = {
  includeCompletionsForModuleExports: true,
  includeCompletionsWithInsertText: true,
  quotePreference: "auto",
  importModuleSpecifierPreference: "shortest",
  // Keep the file's extension: `./a.ts` for a .ts file, `./b.js` for a .js file.
  importModuleSpecifierEnding: "js",
};
