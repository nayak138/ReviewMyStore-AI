import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { compressCafeMenuImage } from "./cafeMenuImageCompression";

describe("menu photo browser compression", () => {
  const source = new File(["test JPEG"], "dish.jpg", { type: "image/jpeg" });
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
});
