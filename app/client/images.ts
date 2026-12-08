/** The image types the app can show, by extension. */
export const IMAGES: Record<string, string> = {
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  gif: "image/gif",
  webp: "image/webp",
  svg: "image/svg+xml",
};

export const imageType = (path: string): string | undefined => IMAGES[path.split(".").pop()!.toLowerCase()];
