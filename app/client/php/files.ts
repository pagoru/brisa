/** Which files are PHP: its own extensions, and the ones of Drupal and older projects. */
export const PHP_EXTENSIONS = ["php", "phtml", "inc", "module", "install", "theme", "profile", "engine"];

// Something goes before the dot: `.profile` alone is a shell file.
export const PHP_FILE = new RegExp(`[^/]\\.(${PHP_EXTENSIONS.join("|")})$`, "i");

export const isPhp = (path: string) => PHP_FILE.test(path);
