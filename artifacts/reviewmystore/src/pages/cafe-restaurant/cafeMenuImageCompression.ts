export const CAFE_MENU_IMAGE_MAX_BYTES = 20_000;
export const CAFE_MENU_IMAGE_TARGET_BYTES = 10_000;
export const CAFE_MENU_IMAGE_PREFERRED_MIN_BYTES = 8_000;
export const CAFE_MENU_IMAGE_PREFERRED_MAX_BYTES = 12_000;
export const CAFE_MENU_IMAGE_TARGET_DIMENSION = 320;

const dimensionSteps = [320, 288, 256, 224, 192, 160];
const qualitySteps = [0.84, 0.8, 0.76, 0.72, 0.68, 0.64, 0.6, 0.56, 0.52, 0.48, 0.44];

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
        if (!blob) {
          reject(new Error("Your browser could not create a WebP image."));
          return;
        }
        resolve(blob);
      },
      "image/webp",
      quality,
    );
  });
}

function decodeImage(file: File): Promise<ImageBitmap> {
  if (typeof createImageBitmap !== "function") {
    return Promise.reject(
      new Error("This browser cannot prepare a menu image. Try a current browser."),
    );
  }
  return createImageBitmap(file).catch(() => {
    throw new Error("The selected image could not be opened.");
  });
}

function centerCrop(bitmap: ImageBitmap, dimension: number) {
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
    bitmap,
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
  const bitmap = await decodeImage(sourceFile);
  let firstUnderHardLimit: { blob: Blob; width: number; height: number } | undefined;
  try {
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
    bitmap.close();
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
