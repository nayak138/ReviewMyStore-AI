const UUID_UPLOAD_PATH =
  /^\/objects\/uploads\/[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

/**
 * Resolve only object paths produced by this app's private upload flow.
 * Unknown URL hosts, other buckets, and non-upload paths are never candidates
 * for deletion.
 */
export function resolveLegacyBusinessImageObjectPath(
  value: string,
  privateObjectDir: string,
): string | null {
  const trimmed = value.trim();
  if (!trimmed) return null;

  let objectPath = trimmed;
  if (trimmed.startsWith("https://storage.googleapis.com/")) {
    let url: URL;
    try {
      url = new URL(trimmed);
    } catch {
      return null;
    }

    if (url.search || url.hash || url.username || url.password || url.port) {
      return null;
    }

    const privatePrefix = `/${privateObjectDir.replace(/^\/+|\/+$/g, "")}/`;
    if (!privateObjectDir || !url.pathname.startsWith(privatePrefix)) {
      return null;
    }

    objectPath = `/objects/${url.pathname.slice(privatePrefix.length)}`;
  } else if (!trimmed.startsWith("/objects/")) {
    const storageRoute = trimmed.match(
      /^\/(?:api\/)?storage\/(?:objects|public-assets)\/(.+)$/,
    );
    if (!storageRoute) return null;
    objectPath = `/objects/${storageRoute[1]}`;
  }

  return UUID_UPLOAD_PATH.test(objectPath) ? objectPath : null;
}