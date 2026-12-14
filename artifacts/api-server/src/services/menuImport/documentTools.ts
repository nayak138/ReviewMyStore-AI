import { spawn } from "node:child_process";
import { mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import sharp from "sharp";
import { getMenuImportLimits } from "./config";

/**
 * Bounded document tooling. PDF structure, text and rendering use poppler
 * (pdfinfo, pdftotext, pdftoppm) as isolated child processes: no shell, fixed
 * argument arrays, a per-call temp folder, hard time/memory/output limits.
 */

export class DocumentToolError extends Error {
  constructor(
    readonly code:
      | "TOOL_TIMEOUT"
      | "TOOL_OUTPUT_TOO_LARGE"
      | "TOOL_FAILED"
      | "TOOL_UNAVAILABLE"
      | "PDF_MALFORMED"
      | "PDF_ENCRYPTED"
      | "IMAGE_INVALID"
      | "IMAGE_TOO_LARGE",
    message: string,
  ) {
    super(message);
    this.name = "DocumentToolError";
  }
}

type RunOptions = {
  timeoutMs: number;
  maxOutputBytes: number;
  memoryLimitBytes?: number;
  cwd?: string;
};

const DEFAULT_MEMORY_LIMIT = 1024 * 1024 * 1024;

export async function runBounded(
  command: "pdfinfo" | "pdftotext" | "pdftoppm",
  args: string[],
  options: RunOptions,
): Promise<{ stdout: Buffer; stderr: string }> {
  const memory = options.memoryLimitBytes ?? DEFAULT_MEMORY_LIMIT;
  const cpuSeconds = Math.max(2, Math.ceil(options.timeoutMs / 1000));
  const finalCommand = "prlimit";
  const finalArgs = [
    `--as=${memory}`,
    `--cpu=${cpuSeconds}`,
    `--fsize=${Math.max(options.maxOutputBytes, 64 * 1024 * 1024)}`,
    "--",
    command,
    ...args,
  ];
  return new Promise((resolve, reject) => {
    const child = spawn(finalCommand, finalArgs, {
      shell: false,
      cwd: options.cwd,
      env: { PATH: process.env.PATH ?? "", LANG: "C.UTF-8" },
      stdio: ["ignore", "pipe", "pipe"],
    });
    const out: Buffer[] = [];
    let outBytes = 0;
    let errText = "";
    let settled = false;
    const finish = (fn: () => void) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      fn();
    };
    const timer = setTimeout(() => {
      child.kill("SIGKILL");
      finish(() =>
        reject(new DocumentToolError("TOOL_TIMEOUT", `${command} timed out.`)),
      );
    }, options.timeoutMs);
    child.stdout.on("data", (chunk: Buffer) => {
      outBytes += chunk.length;
      if (outBytes > options.maxOutputBytes) {
        child.kill("SIGKILL");
        finish(() =>
          reject(
            new DocumentToolError(
              "TOOL_OUTPUT_TOO_LARGE",
              `${command} produced too much output.`,
            ),
          ),
        );
        return;
      }
      out.push(chunk);
    });
    child.stderr.on("data", (chunk: Buffer) => {
      if (errText.length < 4000) errText += chunk.toString("utf8");
    });
    child.on("error", (error) =>
      finish(() =>
        reject(
          new DocumentToolError(
            "TOOL_UNAVAILABLE",
            `${command} could not be started: ${(error as Error).message}`,
          ),
        ),
      ),
    );
    child.on("close", (code) =>
      finish(() => {
        if (code === 0) resolve({ stdout: Buffer.concat(out), stderr: errText });
        else
          reject(
            new DocumentToolError(
              "TOOL_FAILED",
              `${command} exited with code ${code}: ${errText.slice(0, 300)}`,
            ),
          );
      }),
    );
  });
}

export async function withTempDir<T>(fn: (dir: string) => Promise<T>): Promise<T> {
  const dir = await mkdtemp(join(tmpdir(), "menu-import-"));
  try {
    return await fn(dir);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

export type PdfInfo = { pages: number };

/** Reads the page count and rejects encrypted or malformed PDFs. */
export async function inspectPdf(path: string): Promise<PdfInfo> {
  let stdout: Buffer;
  try {
    ({ stdout } = await runBounded("pdfinfo", ["--", path], {
      timeoutMs: 15_000,
      maxOutputBytes: 256 * 1024,
    }));
  } catch (error) {
    if (error instanceof DocumentToolError && error.code === "TOOL_FAILED") {
      if (/incorrect password|encrypted/i.test(error.message)) {
        throw new DocumentToolError("PDF_ENCRYPTED", "This PDF is password protected.");
      }
      throw new DocumentToolError("PDF_MALFORMED", "This PDF could not be read.");
    }
    throw error;
  }
  const text = stdout.toString("utf8");
  if (/^Encrypted:\s+yes/im.test(text)) {
    throw new DocumentToolError("PDF_ENCRYPTED", "This PDF is password protected.");
  }
  const pages = Number(/^Pages:\s+(\d+)/im.exec(text)?.[1] ?? 0);
  if (!Number.isInteger(pages) || pages < 1) {
    throw new DocumentToolError("PDF_MALFORMED", "This PDF has no readable pages.");
  }
  return { pages };
}

export type TextLine = {
  text: string;
  box: { x: number; y: number; w: number; h: number };
};

export type PageText = {
  lines: TextLine[];
  text: string;
  usable: boolean;
};

function decodeEntities(value: string): string {
  return value
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&amp;/g, "&");
}

/** Parses `pdftotext -bbox-layout` output into positioned lines. */
export function parseBboxLayout(html: string): PageText {
  const pageMatch = /<page width="([\d.]+)" height="([\d.]+)"/.exec(html);
  const width = Number(pageMatch?.[1] ?? 0) || 1;
  const height = Number(pageMatch?.[2] ?? 0) || 1;
  const lines: TextLine[] = [];
  const lineRe =
    /<line xMin="([\d.]+)" yMin="([\d.]+)" xMax="([\d.]+)" yMax="([\d.]+)">([\s\S]*?)<\/line>/g;
  let match: RegExpExecArray | null;
  while ((match = lineRe.exec(html))) {
    const words = [...match[5].matchAll(/<word[^>]*>([\s\S]*?)<\/word>/g)].map(
      (w) => decodeEntities(w[1]),
    );
    const text = words.join(" ").replace(/\s+/g, " ").trim();
    if (!text) continue;
    const x0 = Number(match[1]);
    const y0 = Number(match[2]);
    const x1 = Number(match[3]);
    const y1 = Number(match[4]);
    lines.push({
      text,
      box: {
        x: Math.max(0, x0 / width),
        y: Math.max(0, y0 / height),
        w: Math.min(1, (x1 - x0) / width),
        h: Math.min(1, (y1 - y0) / height),
      },
    });
  }
  const text = lines.map((l) => l.text).join("\n");
  return { lines, text, usable: isUsableText(text) };
}

export function isUsableText(text: string, minChars = 80): boolean {
  const compact = text.replace(/\s+/g, "");
  if (compact.length < minChars) return false;
  // Garbage (font-mapping failures) shows up as replacement/control characters.
  const bad = (compact.match(/[\uFFFD\u0000-\u001F]/g) ?? []).length;
  return bad / compact.length < 0.05;
}

export async function extractPdfPageText(
  path: string,
  pageNumber: number,
): Promise<PageText> {
  const { stdout } = await runBounded(
    "pdftotext",
    [
      "-bbox-layout",
      "-f",
      String(pageNumber),
      "-l",
      String(pageNumber),
      "--",
      path,
      "-",
    ],
    { timeoutMs: 30_000, maxOutputBytes: 8 * 1024 * 1024 },
  );
  return parseBboxLayout(stdout.toString("utf8"));
}

const RENDER_LONG_SIDE = 1800;

/** Renders one whole PDF page to a JPEG (never a cropped dish image). */
export async function renderPdfPage(
  path: string,
  pageNumber: number,
): Promise<{ data: Buffer; width: number; height: number }> {
  return withTempDir(async (dir) => {
    await runBounded(
      "pdftoppm",
      [
        "-jpeg",
        "-jpegopt",
        "quality=82",
        "-scale-to",
        String(RENDER_LONG_SIDE),
        "-f",
        String(pageNumber),
        "-l",
        String(pageNumber),
        "--",
        path,
        join(dir, "page"),
      ],
      { timeoutMs: 60_000, maxOutputBytes: 1024 * 1024, cwd: dir },
    );
    const files = (await readdir(dir)).filter((f) => f.endsWith(".jpg"));
    if (files.length !== 1) {
      throw new DocumentToolError("TOOL_FAILED", "Page render produced no image.");
    }
    const data = await readFile(join(dir, files[0]));
    const meta = await sharp(data).metadata();
    return { data, width: meta.width ?? 0, height: meta.height ?? 0 };
  });
}

/**
 * Normalises an uploaded photo: pixel limit, auto-rotate, metadata removed,
 * bounded size, flattened to JPEG. The result is a whole page, never a crop.
 */
export async function normalizePhoto(
  input: Buffer,
): Promise<{ data: Buffer; width: number; height: number }> {
  const limit = getMenuImportLimits().maxPixelsPerImage;
  try {
    const image = sharp(input, { limitInputPixels: limit, failOn: "error" });
    const meta = await image.metadata();
    if (!meta.width || !meta.height) {
      throw new DocumentToolError("IMAGE_INVALID", "The image has no readable size.");
    }
    if (meta.width * meta.height > limit) {
      throw new DocumentToolError("IMAGE_TOO_LARGE", "The image has too many pixels.");
    }
    const { data, info } = await sharp(input, {
      limitInputPixels: limit,
      failOn: "error",
    })
      .rotate()
      .resize({
        width: RENDER_LONG_SIDE,
        height: RENDER_LONG_SIDE,
        fit: "inside",
        withoutEnlargement: true,
      })
      .flatten({ background: "#ffffff" })
      .jpeg({ quality: 85 })
      .toBuffer({ resolveWithObject: true });
    return { data, width: info.width, height: info.height };
  } catch (error) {
    if (error instanceof DocumentToolError) throw error;
    const message = (error as Error).message ?? "";
    if (/pixel limit|exceeds/i.test(message)) {
      throw new DocumentToolError("IMAGE_TOO_LARGE", "The image has too many pixels.");
    }
    throw new DocumentToolError("IMAGE_INVALID", "The image could not be read.");
  }
}

export type DetectedKind = "PDF" | "JPEG" | "PNG" | "WEBP";

export function detectFileKind(buffer: Buffer): DetectedKind | null {
  if (buffer.length >= 5 && buffer.subarray(0, 5).toString("latin1") === "%PDF-") {
    return "PDF";
  }
  if (buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return "JPEG";
  }
  if (
    buffer.length >= 8 &&
    buffer.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))
  ) {
    return "PNG";
  }
  if (
    buffer.length >= 12 &&
    buffer.subarray(0, 4).toString("latin1") === "RIFF" &&
    buffer.subarray(8, 12).toString("latin1") === "WEBP"
  ) {
    return "WEBP";
  }
  return null;
}

export const DECLARED_TYPE_FOR_KIND: Record<DetectedKind, string[]> = {
  PDF: ["application/pdf"],
  JPEG: ["image/jpeg", "image/jpg"],
  PNG: ["image/png"],
  WEBP: ["image/webp"],
};

/** Writes buffer to a temp file so poppler can read it. */
export async function writeTempFile(dir: string, name: string, data: Buffer) {
  const path = join(dir, name);
  await writeFile(path, data);
  return path;
}

/**
 * Edge-energy score of a page image (standard deviation of a Laplacian
 * response on a fixed-width greyscale copy). Text that is too soft to read
 * reliably scores low; the page's prices are then held for manual checking.
 */
export async function measureSharpness(image: Buffer): Promise<number> {
  const { data, info } = await sharp(image)
    .greyscale()
    .resize({ width: 1000, withoutEnlargement: false })
    .convolve({ width: 3, height: 3, kernel: [0, 1, 0, 1, -4, 1, 0, 1, 0] })
    .raw()
    .toBuffer({ resolveWithObject: true });
  let sum = 0;
  let sumSq = 0;
  for (let i = 0; i < data.length; i++) {
    sum += data[i];
    sumSq += data[i] * data[i];
  }
  const mean = sum / data.length;
  void info;
  return Math.sqrt(Math.max(0, sumSq / data.length - mean * mean));
}

/** Below this score the AI would be guessing at small print. Tuned on the benchmark samples. */
export const MIN_PAGE_SHARPNESS = 3;
