import QRCode from "qrcode";
import PDFDocument from "pdfkit";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

export type QrFormat = "png" | "svg" | "pdf";

export interface QrAssetInput {
  /** Absolute short-link URL the QR encodes, e.g. https://host/r/abc123 */
  url: string;
  businessName: string;
  campaignName: string;
}

const QR_OPTIONS = {
  errorCorrectionLevel: "H" as const,
  margin: 2,
};

export async function generateQrPng(input: QrAssetInput): Promise<Buffer> {
  return QRCode.toBuffer(input.url, {
    ...QR_OPTIONS,
    type: "png",
    width: 1200,
  });
}

export async function generateQrSvg(input: QrAssetInput): Promise<Buffer> {
  const svg = await QRCode.toString(input.url, { ...QR_OPTIONS, type: "svg" });
  return Buffer.from(svg, "utf8");
}

const INCH = 72; // PDF points per inch

const TEMPLATE_WIDTH = 4 * INCH;
const TEMPLATE_HEIGHT = 6 * INCH;
const QR_X = 75.25885;
const QR_Y = 157.3901;
const QR_SIZE = 137.48229;
const BUSINESS_NAME_BOX = { x: 24, y: 296.5, width: 240, height: 23 };

function readPdfAsset(name: string): Buffer {
  const moduleDir = path.dirname(fileURLToPath(import.meta.url));
  const candidates = [
    path.resolve(moduleDir, "../assets", name), // source/test execution
    path.resolve(moduleDir, "assets", name), // bundled server
  ];
  const assetPath = candidates.find(existsSync);
  if (!assetPath) throw new Error(`QR PDF asset is missing: ${name}`);
  return readFileSync(assetPath);
}

let templateBackground: Buffer | undefined;
let businessNameFont: Buffer | undefined;

/** Print-ready branded 4in x 6in card matching the supplied Canva template. */
export async function generateQrPdf(input: QrAssetInput): Promise<Buffer> {
  // Rasterize the QR at high resolution so the embedded image prints crisply.
  const qrPng = await QRCode.toBuffer(input.url, {
    ...QR_OPTIONS,
    type: "png",
    width: 1200,
  });

  templateBackground ??= readPdfAsset("qr-card-template-background.png");
  businessNameFont ??= readPdfAsset("FredokaOne-Regular.ttf");

  const doc = new PDFDocument({
    size: [TEMPLATE_WIDTH, TEMPLATE_HEIGHT],
    margin: 0,
  });
  const chunks: Buffer[] = [];
  doc.on("data", (chunk: Buffer) => chunks.push(chunk));
  const done = new Promise<Buffer>((resolve, reject) => {
    doc.on("end", () => resolve(Buffer.concat(chunks)));
    doc.on("error", reject);
  });

  // The static artwork is a 300-DPI export of the editable Canva template.
  // Its sample QR and business name were removed before storing the background.
  doc.image(templateBackground, 0, 0, {
    width: TEMPLATE_WIDTH,
    height: TEMPLATE_HEIGHT,
  });
  doc.image(qrPng, QR_X, QR_Y, { width: QR_SIZE, height: QR_SIZE });

  const businessName = input.businessName.trim() || "Your Business";
  doc.font(businessNameFont).fillColor("#090909");
  let nameFontSize = 16.5;
  while (nameFontSize > 8) {
    doc.fontSize(nameFontSize);
    if (doc.widthOfString(businessName) <= BUSINESS_NAME_BOX.width) break;
    nameFontSize -= 0.5;
  }
  doc.fontSize(nameFontSize).text(
    businessName,
    BUSINESS_NAME_BOX.x,
    BUSINESS_NAME_BOX.y,
    {
      width: BUSINESS_NAME_BOX.width,
      height: BUSINESS_NAME_BOX.height,
      align: "center",
      lineBreak: false,
      ellipsis: true,
    },
  );

  doc.end();
  return done;
}

export async function generateQrAsset(
  format: QrFormat,
  input: QrAssetInput,
): Promise<{ body: Buffer; contentType: string; extension: string }> {
  switch (format) {
    case "png":
      return {
        body: await generateQrPng(input),
        contentType: "image/png",
        extension: "png",
      };
    case "svg":
      return {
        body: await generateQrSvg(input),
        contentType: "image/svg+xml",
        extension: "svg",
      };
    case "pdf":
      return {
        body: await generateQrPdf(input),
        contentType: "application/pdf",
        extension: "pdf",
      };
  }
}
