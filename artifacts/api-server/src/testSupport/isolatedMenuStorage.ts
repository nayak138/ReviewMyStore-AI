// Replace the storage provider only. Real route signing requests, WebP processing,
// ACL handling, revision references and deletion logic still run in the test.
import { Readable } from "node:stream";
import { objectStorageClient } from "../lib/objectStorage.js";
import type { Bucket } from "@google-cloud/storage";

const files = new Map<
  string,
  { bytes: Buffer; metadata: Record<string, unknown> }
>();
const uploads = new Map<string, string>();
const passthrough = globalThis.fetch;
globalThis.fetch = async (input, init) => {
  const url = String(input);
  if (
    url === "http://127.0.0.1:1106/object-storage/signed-object-url" &&
    init?.method === "POST"
  ) {
    const { bucket_name, object_name, method } = JSON.parse(String(init.body));
    if (
      bucket_name !== "isolated-test" ||
      method !== "PUT" ||
      !/^private\/uploads\/[a-f0-9-]+$/.test(object_name)
    ) {
      throw new Error("Unexpected storage request");
    }
    const signed_url = `https://storage.googleapis.com/${bucket_name}/${object_name}`;
    uploads.set(signed_url, object_name);
    return Response.json({ signed_url });
  }
  const key = uploads.get(url);
  if (key && init?.method === "PUT") {
    const request = new Request(url, init);
    files.set(key, {
      bytes: Buffer.from(await request.arrayBuffer()),
      metadata: { contentType: request.headers.get("content-type") },
    });
    return new Response(null, { status: 200 });
  }
  return passthrough(input, init);
};
objectStorageClient.bucket = (name: string) => {
  if (name !== "isolated-test") throw new Error("Unexpected storage bucket");
  return {
    file(key: string) {
      function stored() {
        const item = files.get(key);
        if (!item) throw new Error("Missing test object");
        return item;
      }
      return {
        exists: async () => [files.has(key)],
        getMetadata: async () => [
          { ...stored().metadata, size: String(stored().bytes.length) },
        ],
        setMetadata: async (values: object) =>
          Object.assign(stored().metadata, values),
        download: async () => [Buffer.from(stored().bytes)],
        createReadStream: () => Readable.from([stored().bytes]),
        save: async (
          bytes: Buffer,
          options: { metadata: Record<string, unknown> },
        ) => {
          files.set(key, {
            bytes: Buffer.from(bytes),
            metadata: options.metadata,
          });
        },
        delete: async () => files.delete(key),
      };
    },
  } as unknown as Bucket;
};
