import sharp, { type Metadata } from "sharp";

export const CAFE_MENU_IMAGE_MAX_BYTES = 20_000;
export const CAFE_MENU_IMAGE_TARGET_BYTES = 10_000;
export const CAFE_MENU_IMAGE_PREFERRED_MIN_BYTES = 8_000;
export const CAFE_MENU_IMAGE_PREFERRED_MAX_BYTES = 12_000;
export const CAFE_MENU_IMAGE_TARGET_DIMENSION = 320;

const dimensionSteps = [320, 288, 256, 224, 192, 160];
const qualitySteps = [84, 80, 76, 72, 68, 64, 60, 56, 52, 48, 44];

export class CafeMenuImageValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "CafeMenuImageValidationError";
  }
}

export type OptimizedCafeMenuImage = {
  buffer: Buffer;
  width: number;
  height: number;
  bytes: number;
};

/**
 * Accepts only valid WebP input, fully decodes it, then writes a fresh metadata-
 * free WebP. It prefers the 8–12 KB band, always enforces the 20 KB ceiling,
 * and reduces resolution only after the quality ladder cannot meet the target.
 */
export async function optimizeCafeMenuImage(
  input: Buffer,
): Promise<OptimizedCafeMenuImage> {
  if (input.length < 1 || input.length > CAFE_MENU_IMAGE_MAX_BYTES) {
    throw new CafeMenuImageValidationError(
      "Menu images must be no larger than 20,000 bytes.",
    );
  }

  let metadata: Metadata;
  try {
    metadata = await sharp(input, {
      failOn: "error",
      limitInputPixels: 12_000_000,
    }).metadata();
    // Decode pixel data as well. metadata() alone does not catch all damaged
    // image payloads and format/type headers can be forged by direct uploads.
    await sharp(input, {
      failOn: "error",
      limitInputPixels: 12_000_000,
    })
      .rotate()
      .raw()
      .toBuffer();
  } catch {
    throw new CafeMenuImageValidationError(
      "The uploaded file is not a readable image.",
    );
  }

  if (metadata.format !== "webp") {
    throw new CafeMenuImageValidationError(
      "Menu photos must be compressed to WebP before upload.",
    );
  }
  let firstUnderHardLimit: Buffer | undefined;
  for (const dimension of dimensionSteps) {
    for (const quality of qualitySteps) {
      const output = await sharp(input, {
        failOn: "error",
        limitInputPixels: 12_000_000,
      })
        .rotate()
        .resize({
          width: dimension,
          height: dimension,
          fit: "cover",
          position: "attention",
          withoutEnlargement: true,
        })
        .webp({ quality, effort: 6, smartSubsample: true })
        .toBuffer();

      if (output.length > CAFE_MENU_IMAGE_MAX_BYTES) continue;
      firstUnderHardLimit ??= output;
      if (
        output.length >= CAFE_MENU_IMAGE_PREFERRED_MIN_BYTES &&
        output.length <= CAFE_MENU_IMAGE_PREFERRED_MAX_BYTES
      ) {
        const resultMetadata = await sharp(output).metadata();
        return {
          buffer: output,
          width: resultMetadata.width ?? 0,
          height: resultMetadata.height ?? 0,
          bytes: output.length,
        };
      }
    }
  }

  if (!firstUnderHardLimit) {
    throw new CafeMenuImageValidationError(
      "This image cannot be reduced below the 20,000-byte maximum.",
    );
  }

  const resultMetadata = await sharp(firstUnderHardLimit).metadata();
  return {
    buffer: firstUnderHardLimit,
    width: resultMetadata.width ?? 0,
    height: resultMetadata.height ?? 0,
    bytes: firstUnderHardLimit.length,
  };
}
