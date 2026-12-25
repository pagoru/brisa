/** What a picture in base64 is: Chrome sends lighter JPEG ones while the page is used. */
export const pictureType = (data: string) => (data.startsWith("/9j/") ? "jpeg" : "png");

/**
 * A picture from the screencast as a blob.
 * Not `fetch("data:…")`: the app's CSP has no `data:` in connect-src, so that fetch fails and the preview stays white.
 */
export function frameBlob(type: string, data: string): Blob {
  const raw = atob(data);
  const bytes = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
  return new Blob([bytes], { type: `image/${type}` });
}
