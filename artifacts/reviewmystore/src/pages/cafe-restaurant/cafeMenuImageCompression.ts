export const CAFE_MENU_IMAGE_MAX_BYTES = 20_000;
export const CAFE_MENU_IMAGE_TARGET_BYTES = 10_000;
export const CAFE_MENU_IMAGE_PREFERRED_MIN_BYTES = 8_000;
export const CAFE_MENU_IMAGE_PREFERRED_MAX_BYTES = 12_000;
export const CAFE_MENU_IMAGE_TARGET_DIMENSION = 320;
export const CAFE_MENU_IMAGE_MAX_SOURCE_BYTES = 50 * 1024 * 1024;
export const CAFE_MENU_IMAGE_MAX_SOURCE_DIMENSION = 16_384;
export const CAFE_MENU_IMAGE_MAX_SOURCE_PIXELS = 64_000_000;

const dimensionSteps = [320, 288, 256, 224, 192, 160];
const qualitySteps = [0.84, 0.8, 0.76, 0.72, 0.68, 0.64, 0.6, 0.56, 0.52, 0.48, 0.44];
const JPEG_DIMENSION_SCAN_LIMIT = 4 * 1024 * 1024;

type ImageDimensions = { width: number; height: number };

function uint24le(bytes: Uint8Array, offset: number) {
  return bytes[offset] | (bytes[offset + 1] << 8) | (bytes[offset + 2] << 16);
}

function uint32le(bytes: Uint8Array, offset: number) {
  return (bytes[offset] | (bytes[offset + 1] << 8) | (bytes[offset + 2] << 16) | (bytes[offset + 3] << 24)) >>> 0;
}

function uint32be(bytes: Uint8Array, offset: number) {
  return ((bytes[offset] << 24) | (bytes[offset + 1] << 16) | (bytes[offset + 2] << 8) | bytes[offset + 3]) >>> 0;
}

function imageDimensionsError() {
  return new Error("The selected image dimensions could not be read safely. Choose a valid JPG, PNG, or WebP image.");
}

function dimensionsFromJpeg(bytes: Uint8Array): ImageDimensions | null {
  if (bytes[0] !== 0xff || bytes[1] !== 0xd8) return null;
  let offset = 2;
  while (offset < bytes.length) {
    if (bytes[offset] !== 0xff) {
      offset += 1;
      continue;
    }
    while (bytes[offset] === 0xff) offset += 1;
    const marker = bytes[offset++];
    if (marker === undefined || marker === 0xd9 || marker === 0xda) break;
    if (marker === 0x00 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) continue;
    if (offset + 2 > bytes.length) break;
    const segmentLength = (bytes[offset] << 8) | bytes[offset + 1];
    if (segmentLength < 2 || offset + segmentLength > bytes.length) break;
    const isStartOfFrame =
      marker >= 0xc0 &&
      marker <= 0xcf &&
      marker !== 0xc4 &&
      marker !== 0xc8 &&
      marker !== 0xcc;
    if (isStartOfFrame) {
      if (segmentLength < 7) break;
      return {
        height: (bytes[offset + 3] << 8) | bytes[offset + 4],
        width: (bytes[offset + 5] << 8) | bytes[offset + 6],
      };
    }
    offset += segmentLength;
  }
  return null;
}

function dimensionsFromPng(bytes: Uint8Array): ImageDimensions | null {
  const signature = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
  if (!signature.every((byte, index) => bytes[index] === byte)) return null;
  if (
    bytes.length < 24 ||
    bytes[12] !== 0x49 ||
    bytes[13] !== 0x48 ||
    bytes[14] !== 0x44 ||
    bytes[15] !== 0x52
  ) {
    return null;
  }
  return {
    width: uint32be(bytes, 16),
    height: uint32be(bytes, 20),
  };
}

function dimensionsFromWebp(bytes: Uint8Array): ImageDimensions | null {
  if (
    bytes.length < 20 ||
    String.fromCharCode(...bytes.slice(0, 4)) !== "RIFF" ||
    String.fromCharCode(...bytes.slice(8, 12)) !== "WEBP"
  ) {
    return null;
  }
  let offset = 12;
  while (offset + 8 <= bytes.length) {
    const type = String.fromCharCode(...bytes.slice(offset, offset + 4));
    const chunkSize = uint32le(bytes, offset + 4);
    const data = offset + 8;
    if (data + chunkSize > bytes.length) break;
    if (type === "VP8X" && chunkSize >= 10) {
      return {
        width: uint24le(bytes, data + 4) + 1,
        height: uint24le(bytes, data + 7) + 1,
      };
    }
    if (type === "VP8L" && chunkSize >= 5 && bytes[data] === 0x2f) {
      return {
        width: 1 + bytes[data + 1] + ((bytes[data + 2] & 0x3f) << 8),
        height: 1 + ((bytes[data + 2] >> 6) | (bytes[data + 3] << 2) | ((bytes[data + 4] & 0x0f) << 10)),
      };
    }
    if (
      type === "VP8 " &&
      chunkSize >= 10 &&
      bytes[data + 3] === 0x9d &&
      bytes[data + 4] === 0x01 &&
      bytes[data + 5] === 0x2a
    ) {
      return {
        width: ((bytes[data + 6] | (bytes[data + 7] << 8)) & 0x3fff),
        height: ((bytes[data + 8] | (bytes[data + 9] << 8)) & 0x3fff),
      };
    }
    offset = data + chunkSize + (chunkSize & 1);
  }
  return null;
}

function assertSafeDimensions({ width, height }: ImageDimensions) {
  if (
    !Number.isSafeInteger(width) ||
    !Number.isSafeInteger(height) ||
    width < 1 ||
    height < 1
  ) {
    throw imageDimensionsError();
  }
  if (
    width > CAFE_MENU_IMAGE_MAX_SOURCE_DIMENSION ||
    height > CAFE_MENU_IMAGE_MAX_SOURCE_DIMENSION ||
    width * height > CAFE_MENU_IMAGE_MAX_SOURCE_PIXELS
  ) {
    throw new Error("Photos must be no larger than 64 megapixels or 16,384 pixels on either side. Choose a smaller photo.");
  }
}

async function readSourceDimensions(file: File): Promise<ImageDimensions> {
  let bytes: Uint8Array;
  try {
    const scanLength = Math.min(file.size, JPEG_DIMENSION_SCAN_LIMIT);
    bytes = new Uint8Array(await file.slice(0, scanLength).arrayBuffer());
  } catch {
    throw imageDimensionsError();
  }
  const dimensions =
    dimensionsFromPng(bytes) ??
    dimensionsFromJpeg(bytes) ??
    dimensionsFromWebp(bytes);
  if (!dimensions) throw imageDimensionsError();
  assertSafeDimensions(dimensions);
  return dimensions;
}

export type CafeMenuCompressedImage = {
  file: File;
  width: number;
  height: number;
  bytes: number;
  targetReached: boolean;
};

function canvasBlob(canvas: HTMLCanvasElement, quality: number) {
  return new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (!blob || blob.size === 0 || blob.type.toLowerCase() !== "image/webp") {
          reject(new Error("Your browser could not create a WebP image. Try a current browser."));
          return;
        }
        resolve(blob);
      },
      "image/webp",
      quality,
    );
  });
}

type DecodedImage = {
  source: CanvasImageSource;
  width: number;
  height: number;
  dispose: () => void;
};

async function decodeImage(file: File): Promise<DecodedImage> {
  if (typeof createImageBitmap === "function") {
    try {
      const bitmap = await createImageBitmap(file);
      return { source: bitmap, width: bitmap.width, height: bitmap.height, dispose: () => bitmap.close() };
    } catch {
      // Some mobile and embedded browsers support HTML image decoding but not
      // ImageBitmap for every format. Try the regular image element decoder.
    }
  }

  let url: string;
  try {
    url = URL.createObjectURL(file);
  } catch {
    throw new Error("This browser cannot prepare a menu image. Try a current browser.");
  }
  const image = new Image();
  try {
    await new Promise<void>((resolve, reject) => {
      image.onload = () => resolve();
      image.onerror = () => reject(new Error("The selected image could not be opened."));
      image.src = url;
    });
    if (!image.naturalWidth || !image.naturalHeight) throw new Error("The selected image could not be opened.");
    return {
      source: image,
      width: image.naturalWidth,
      height: image.naturalHeight,
      dispose: () => {
        image.onload = null;
        image.onerror = null;
        image.removeAttribute("src");
        URL.revokeObjectURL(url);
      },
    };
  } catch (error) {
    URL.revokeObjectURL(url);
    throw error;
  }
}

function centerCrop(bitmap: DecodedImage, dimension: number) {
  const side = Math.min(bitmap.width, bitmap.height);
  const sourceX = Math.floor((bitmap.width - side) / 2);
  const sourceY = Math.floor((bitmap.height - side) / 2);
  const outputSide = Math.min(dimension, side);
  const canvas = document.createElement("canvas");
  canvas.width = outputSide;
  canvas.height = outputSide;
  const context = canvas.getContext("2d", { alpha: true });
  if (!context) throw new Error("The browser could not prepare this image.");
  context.drawImage(
    bitmap.source,
    sourceX,
    sourceY,
    side,
    side,
    0,
    0,
    outputSide,
    outputSide,
  );
  return canvas;
}

export async function compressCafeMenuImage(
  sourceFile: File,
): Promise<CafeMenuCompressedImage> {
  if (
    !["image/jpeg", "image/png", "image/webp"].includes(
      sourceFile.type.toLowerCase(),
    )
  ) {
    throw new Error("Choose a JPG, PNG, or WebP image.");
  }
  if (sourceFile.size < 1) {
    throw new Error("The selected image is empty.");
  }
  if (sourceFile.size > CAFE_MENU_IMAGE_MAX_SOURCE_BYTES) {
    throw new Error("Photos must be no larger than 50 MB. Choose a smaller photo.");
  }
  await readSourceDimensions(sourceFile);
  const bitmap = await decodeImage(sourceFile);
  let firstUnderHardLimit: { blob: Blob; width: number; height: number } | undefined;
  try {
    assertSafeDimensions({ width: bitmap.width, height: bitmap.height });
    for (const requestedDimension of dimensionSteps) {
      const dimension = Math.min(
        requestedDimension,
        bitmap.width,
        bitmap.height,
      );
      if (!dimension) continue;
      const canvas = centerCrop(bitmap, dimension);
      for (const quality of qualitySteps) {
        const blob = await canvasBlob(canvas, quality);
        if (blob.size > CAFE_MENU_IMAGE_MAX_BYTES) continue;
        firstUnderHardLimit ??= {
          blob,
          width: canvas.width,
          height: canvas.height,
        };
        if (
          blob.size >= CAFE_MENU_IMAGE_PREFERRED_MIN_BYTES &&
          blob.size <= CAFE_MENU_IMAGE_PREFERRED_MAX_BYTES
        ) {
          return toCompressedImage(blob, canvas.width, canvas.height, sourceFile.name);
        }
      }
    }
  } finally {
    bitmap.dispose();
  }

  if (!firstUnderHardLimit) {
    throw new Error(
      "This image could not be compressed below the 20,000-byte maximum. Choose a simpler or smaller image.",
    );
  }
  return toCompressedImage(
    firstUnderHardLimit.blob,
    firstUnderHardLimit.width,
    firstUnderHardLimit.height,
    sourceFile.name,
  );
}

function toCompressedImage(
  blob: Blob,
  width: number,
  height: number,
  sourceName: string,
): CafeMenuCompressedImage {
  const safeBaseName =
    sourceName.replace(/\.[^.]+$/, "").replace(/[^a-zA-Z0-9-_]+/g, "-") ||
    "menu-photo";
  const file = new File([blob], `${safeBaseName}.webp`, {
    type: "image/webp",
    lastModified: Date.now(),
  });
  if (file.size > CAFE_MENU_IMAGE_MAX_BYTES) {
    throw new Error("The optimized image is larger than 20,000 bytes.");
  }
  return {
    file,
    width,
    height,
    bytes: file.size,
    targetReached:
      file.size >= CAFE_MENU_IMAGE_PREFERRED_MIN_BYTES &&
      file.size <= CAFE_MENU_IMAGE_PREFERRED_MAX_BYTES,
  };
}
