import assert from 'node:assert/strict';
import { Readable } from 'node:stream';
import { test } from 'node:test';
import type { File } from '@google-cloud/storage';
import { ObjectStorageService } from './objectStorage';

function objectWithMetadata(contentType: string): File {
  return {
    getMetadata: async () => [
      {
        contentType,
        size: '32',
        metadata: {
          'custom:aclPolicy': JSON.stringify({
            owner: 'owner-1',
            visibility: 'public',
          }),
        },
      },
    ],
    createReadStream: () =>
      Readable.from([Buffer.from('<script>alert(1)</script>')]),
  } as unknown as File;
}

test('downloaded HTML is inert, not cached, and served as an attachment', async () => {
  const response = await new ObjectStorageService().downloadObject(
    objectWithMetadata('text/html'),
  );

  assert.equal(response.headers.get('content-type'), 'application/octet-stream');
  assert.equal(response.headers.get('content-disposition'), 'attachment');
  assert.equal(response.headers.get('x-content-type-options'), 'nosniff');
  assert.equal(
    response.headers.get('content-security-policy'),
    "default-src 'none'; sandbox",
  );
  assert.equal(response.headers.get('cache-control'), 'no-store');
  assert.equal(await response.text(), '<script>alert(1)</script>');
});

test('downloaded supported media retains its content type with safe headers', async () => {
  const response = await new ObjectStorageService().downloadObject(
    objectWithMetadata('video/mp4; charset=binary'),
  );

  assert.equal(response.headers.get('content-type'), 'video/mp4');
  assert.equal(response.headers.get('content-disposition'), 'attachment');
  assert.equal(response.headers.get('x-content-type-options'), 'nosniff');
  assert.equal(response.headers.get('cache-control'), 'no-store');
});
