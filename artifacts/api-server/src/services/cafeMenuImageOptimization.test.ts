import assert from "node:assert/strict";
import { test } from "node:test";
import sharp from "sharp";
import {
  CAFE_MENU_IMAGE_MAX_BYTES,
  CAFE_MENU_IMAGE_PREFERRED_MAX_BYTES,
  CAFE_MENU_IMAGE_PREFERRED_MIN_BYTES,
  optimizeCafeMenuImage,
  CafeMenuImageValidationError,
} from "./cafeMenuImageOptimization.ts";

test("menu image optimization writes a metadata-free WebP within the byte ceiling", async () => {
  const width = 224;
  const height = 224;
  const pixels = Buffer.alloc(width * height * 3);
  for (let i = 0; i < pixels.length; i += 1) {
    pixels[i] = (i * 31 + Math.floor(i / 7) * 17) % 256;
  }
  const input = await sharp(pixels, {
    raw: { width, height, channels: 3 },
  })
    .webp({ quality: 30 })
    .toBuffer();
  assert.ok(input.length <= CAFE_MENU_IMAGE_MAX_BYTES);

  const result = await optimizeCafeMenuImage(input);
  const metadata = await sharp(result.buffer).metadata();
  assert.equal(metadata.format, "webp");
  assert.ok(result.bytes <= CAFE_MENU_IMAGE_MAX_BYTES);
  assert.ok(result.width <= 320 && result.height <= 320);
  assert.equal(metadata.exif, undefined);
  assert.equal(metadata.icc, undefined);
  assert.equal(metadata.xmp, undefined);
  assert.equal(metadata.iptc, undefined);
  assert.ok(
    result.bytes <= CAFE_MENU_IMAGE_PREFERRED_MAX_BYTES ||
      result.bytes < CAFE_MENU_IMAGE_PREFERRED_MIN_BYTES,
  );
  console.log(
    `Cafe image compression: ${input.length} B input → ${result.bytes} B WebP (${result.width}×${result.height}); hard maximum ${CAFE_MENU_IMAGE_MAX_BYTES} B.`,
  );
});

test("menu image optimization rejects non-WebP data", async () => {
  const jpeg = await sharp({
    create: {
      width: 32,
      height: 32,
      channels: 3,
      background: { r: 190, g: 120, b: 82 },
    },
  })
    .jpeg()
    .toBuffer();
  await assert.rejects(
    optimizeCafeMenuImage(jpeg),
    (error: unknown) =>
      error instanceof CafeMenuImageValidationError &&
      error.message.includes("WebP"),
  );
});

test("menu image optimization rejects invalid and over-limit payloads", async () => {
  await assert.rejects(
    optimizeCafeMenuImage(Buffer.from("not an image")),
    CafeMenuImageValidationError,
  );
  await assert.rejects(
    optimizeCafeMenuImage(Buffer.alloc(CAFE_MENU_IMAGE_MAX_BYTES + 1)),
    (error: unknown) =>
      error instanceof CafeMenuImageValidationError &&
      error.message.includes("20,000"),
  );
});
