import { randomUUID } from "node:crypto";
import { objectStorageClient } from "../../lib/objectStorage";
import { MENU_IMPORT_UPLOAD_URL_TTL_SECONDS } from "./config";

/**
 * Private storage for import sources and rendered pages. Keys are always
 * `<jobId>/<uuid>`; the dedicated `menu-imports/` prefix keeps them apart from
 * every other upload area. Tests inject the in-memory implementation and never
 * touch the real bucket.
 */
export interface MenuImportStorage {
  newKey(profileId: string, jobId: string): string;
  signUploadUrl(key: string): Promise<string>;
  put(key: string, data: Buffer, contentType: string): Promise<void>;
  get(key: string): Promise<Buffer | null>;
  size(key: string): Promise<number | null>;
  delete(key: string): Promise<void>;
}

const SIDECAR = "http://127.0.0.1:1106";

function splitPath(path: string): { bucketName: string; objectName: string } {
  const normalized = path.startsWith("/") ? path : `/${path}`;
  const parts = normalized.split("/");
  if (parts.length < 3) throw new Error("PRIVATE_OBJECT_DIR must include a bucket.");
  return { bucketName: parts[1], objectName: parts.slice(2).join("/") };
}

class GcsMenuImportStorage implements MenuImportStorage {
  private resolve(key: string) {
    const dir = process.env.PRIVATE_OBJECT_DIR;
    if (!dir) throw new Error("PRIVATE_OBJECT_DIR is not configured.");
    if (key.split("/").some((p) => !p || p === "." || p === "..")) {
      throw new Error("Invalid import storage key.");
    }
    const { bucketName, objectName } = splitPath(
      `${dir.replace(/\/$/, "")}/menu-imports/${key}`,
    );
    return objectStorageClient.bucket(bucketName).file(objectName);
  }

  newKey(profileId: string, jobId: string) {
    return `${profileId}/${jobId}/${randomUUID()}`;
  }

  async signUploadUrl(key: string) {
    const file = this.resolve(key);
    const response = await fetch(`${SIDECAR}/object-storage/signed-object-url`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        bucket_name: file.bucket.name,
        object_name: file.name,
        method: "PUT",
        expires_at: new Date(
          Date.now() + MENU_IMPORT_UPLOAD_URL_TTL_SECONDS * 1000,
        ).toISOString(),
      }),
      signal: AbortSignal.timeout(30_000),
    });
    if (!response.ok) throw new Error(`Could not sign import upload URL (${response.status}).`);
    return ((await response.json()) as { signed_url: string }).signed_url;
  }

  async put(key: string, data: Buffer, contentType: string) {
    await this.resolve(key).save(data, { contentType, resumable: false });
  }

  async get(key: string) {
    const file = this.resolve(key);
    const [exists] = await file.exists();
    if (!exists) return null;
    const [buffer] = await file.download();
    return buffer;
  }

  async size(key: string) {
    const file = this.resolve(key);
    const [exists] = await file.exists();
    if (!exists) return null;
    const [metadata] = await file.getMetadata();
    return Number(metadata.size ?? 0);
  }

  async delete(key: string) {
    await this.resolve(key).delete({ ignoreNotFound: true });
  }
}

export class InMemoryMenuImportStorage implements MenuImportStorage {
  readonly objects = new Map<string, Buffer>();
  newKey(profileId: string, jobId: string) {
    return `${profileId}/${jobId}/${randomUUID()}`;
  }
  async signUploadUrl(key: string) {
    return `memory://menu-imports/${key}`;
  }
  async put(key: string, data: Buffer) {
    this.objects.set(key, Buffer.from(data));
  }
  async get(key: string) {
    return this.objects.get(key) ?? null;
  }
  async size(key: string) {
    return this.objects.get(key)?.length ?? null;
  }
  async delete(key: string) {
    this.objects.delete(key);
  }
}

let current: MenuImportStorage | undefined;

export function getMenuImportStorage(): MenuImportStorage {
  current ??= new GcsMenuImportStorage();
  return current;
}

/** Tests replace the storage with an in-memory stand-in. */
export function setMenuImportStorageForTests(storage: MenuImportStorage | undefined) {
  current = storage;
}
