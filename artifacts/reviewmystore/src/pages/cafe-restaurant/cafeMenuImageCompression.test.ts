import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  CAFE_MENU_IMAGE_MAX_SOURCE_BYTES,
  CAFE_MENU_IMAGE_MAX_SOURCE_PIXELS,
  compressCafeMenuImage,
} from "./cafeMenuImageCompression";

describe("menu photo browser compression", () => {
  function jpegFile(width = 640, height = 480) {
    const bytes = new Uint8Array(21);
    bytes.set([0xff, 0xd8, 0xff, 0xc0, 0x00, 0x11, 0x08], 0);
    bytes[7] = (height >> 8) & 0xff;
    bytes[8] = height & 0xff;
    bytes[9] = (width >> 8) & 0xff;
    bytes[10] = width & 0xff;
    return new File([bytes], "dish.jpg", { type: "image/jpeg" });
  }

  function pngFile(width: number, height: number) {
    const bytes = new Uint8Array(24);
    bytes.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52]);
    new DataView(bytes.buffer).setUint32(16, width, false);
    new DataView(bytes.buffer).setUint32(20, height, false);
    return new File([bytes], "dish.png", { type: "image/png" });
  }

  function webpFile(width: number, height: number) {
    const bytes = new Uint8Array(30);
    bytes.set([0x52, 0x49, 0x46, 0x46, 22, 0, 0, 0, 0x57, 0x45, 0x42, 0x50, 0x56, 0x50, 0x38, 0x58, 10, 0, 0, 0]);
    const widthMinusOne = width - 1;
    const heightMinusOne = height - 1;
    bytes[24] = widthMinusOne & 0xff;
    bytes[25] = (widthMinusOne >> 8) & 0xff;
    bytes[26] = (widthMinusOne >> 16) & 0xff;
    bytes[27] = heightMinusOne & 0xff;
    bytes[28] = (heightMinusOne >> 8) & 0xff;
    bytes[29] = (heightMinusOne >> 16) & 0xff;
    return new File([bytes], "dish.webp", { type: "image/webp" });
  }

  const source = jpegFile();
  const close = vi.fn();
  const drawImage = vi.fn();
  const webp = new Blob([new Uint8Array(10_000)], { type: "image/webp" });

  beforeEach(() => {
    close.mockClear();
    drawImage.mockClear();
    vi.stubGlobal("createImageBitmap", vi.fn().mockResolvedValue({ width: 640, height: 480, close }));
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({ drawImage } as unknown as CanvasRenderingContext2D);
    vi.spyOn(HTMLCanvasElement.prototype, "toBlob").mockImplementation((callback) => callback(webp));
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("produces a genuine optimized WebP and closes the bitmap", async () => {
    const result = await compressCafeMenuImage(source);
    expect(result.file.type).toBe("image/webp");
    expect(result.bytes).toBe(10_000);
    expect(result.width).toBe(320);
    expect(result.height).toBe(320);
    expect(result.targetReached).toBe(true);
    expect(close).toHaveBeenCalledOnce();
  });

  it("rejects a browser's PNG fallback instead of uploading a mislabeled WebP", async () => {
    vi.mocked(HTMLCanvasElement.prototype.toBlob).mockImplementation((callback) => callback(new Blob(["PNG"], { type: "image/png" })));
    await expect(compressCafeMenuImage(source)).rejects.toThrow("could not create a WebP image");
    expect(close).toHaveBeenCalledOnce();
  });

  it("falls back to the HTML image decoder if ImageBitmap fails", async () => {
    vi.mocked(createImageBitmap).mockRejectedValueOnce(new Error("Unsupported decoder"));
    const create = vi.fn(() => "blob:source-photo");
    const revoke = vi.fn();
    vi.stubGlobal("URL", Object.assign(class extends URL {}, { createObjectURL: create, revokeObjectURL: revoke }));
    const removeAttribute = vi.fn();
    class FallbackImage {
      naturalWidth = 640;
      naturalHeight = 480;
      onload: (() => void) | null = null;
      onerror: (() => void) | null = null;
      removeAttribute = removeAttribute;
      set src(_value: string) { this.onload?.(); }
    }
    vi.stubGlobal("Image", FallbackImage);
    const result = await compressCafeMenuImage(source);
    expect(result.file.type).toBe("image/webp");
    expect(create).toHaveBeenCalledWith(source);
    expect(drawImage).toHaveBeenCalled();
    expect(revoke).toHaveBeenCalledWith("blob:source-photo");
    expect(removeAttribute).toHaveBeenCalledWith("src");
  });

  it("rejects source files above the byte limit before reading or decoding them", async () => {
    const tooLarge = {
      type: "image/jpeg",
      size: CAFE_MENU_IMAGE_MAX_SOURCE_BYTES + 1,
      slice: vi.fn(),
    } as unknown as File;
    await expect(compressCafeMenuImage(tooLarge)).rejects.toThrow("no larger than 50 MB");
    expect(tooLarge.slice).not.toHaveBeenCalled();
    expect(createImageBitmap).not.toHaveBeenCalled();
  });

  it.each([
    ["JPG", jpegFile(8192, 8192)],
    ["PNG", pngFile(8192, 8192)],
    ["WebP", webpFile(8192, 8192)],
  ])("rejects an over-64MP %s before full-resolution decoding", async (_format, file) => {
    await expect(compressCafeMenuImage(file)).rejects.toThrow("64 megapixels");
    expect(createImageBitmap).not.toHaveBeenCalled();
  });

  it("allows a standard 50MP smartphone JPEG and validates decoded dimensions too", async () => {
    vi.mocked(createImageBitmap).mockResolvedValueOnce({ width: 8192, height: 6144, close } as ImageBitmap);
    const result = await compressCafeMenuImage(jpegFile(8192, 6144));
    expect(result.file.type).toBe("image/webp");
    expect(result.width).toBe(320);
    expect(close).toHaveBeenCalledOnce();
  });

  it("rejects a decoder result above the pixel limit and releases the bitmap", async () => {
    const oversizedBitmapClose = vi.fn();
    vi.mocked(createImageBitmap).mockResolvedValueOnce({
      width: 8192,
      height: 8192,
      close: oversizedBitmapClose,
    } as ImageBitmap);
    await expect(compressCafeMenuImage(jpegFile())).rejects.toThrow("64 megapixels");
    expect(oversizedBitmapClose).toHaveBeenCalledOnce();
  });

  it("keeps the source pixel limit aligned with the advertised maximum", () => {
    expect(CAFE_MENU_IMAGE_MAX_SOURCE_PIXELS).toBe(64_000_000);
  });

  it("downsamples large smartphone images during ImageBitmap decode to bound memory", async () => {
    vi.mocked(createImageBitmap).mockResolvedValueOnce({ width: 853, height: 640, close } as ImageBitmap);
    const result = await compressCafeMenuImage(jpegFile(4000, 3000));
    expect(createImageBitmap).toHaveBeenCalledWith(
      expect.any(File),
      expect.objectContaining({ resizeWidth: 853, resizeQuality: "high" }),
    );
    expect(result.width).toBe(320);
    expect(close).toHaveBeenCalledOnce();
  });

  it("accepts a valid JPEG when the browser leaves file.type empty", async () => {
    const validBytes = new Uint8Array(21);
    validBytes.set([0xff, 0xd8, 0xff, 0xc0, 0x00, 0x11, 0x08, 0x01, 0xe0, 0x02, 0x80], 0);
    const typelessJpeg = new File([validBytes], "dish.jpg", { type: "" });
    const result = await compressCafeMenuImage(typelessJpeg);
    expect(result.file.type).toBe("image/webp");
  });

  it("rejects corrupt or non-image bytes renamed to .jpg before decoding", async () => {
    const fake = new File(["<html>not an image</html>"], "dish.jpg", { type: "image/jpeg" });
    await expect(compressCafeMenuImage(fake)).rejects.toThrow("dimensions could not be read safely");
    expect(createImageBitmap).not.toHaveBeenCalled();
  });

  it("rejects empty zero-byte files cleanly", async () => {
    const empty = new File([], "empty.png", { type: "image/png" });
    await expect(compressCafeMenuImage(empty)).rejects.toThrow("empty");
    expect(createImageBitmap).not.toHaveBeenCalled();
  });
});
