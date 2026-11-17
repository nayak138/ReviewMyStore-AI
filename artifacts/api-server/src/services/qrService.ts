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
// Coordinates are scaled from the supplied 1200 x 1800 Canva artwork.
// Keep the QR, including its quiet zone, entirely inside the blue corner frame.
const QR_X = 84;
const QR_Y = 158.88;
const QR_SIZE = 120;
const BUSINESS_NAME_BOX = { x: 28.8, y: 298.56, width: 230.4, height: 23.52 };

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

/** Print-ready 4in x 6in card following the latest Canva layout. */
export async function generateQrPdf(input: QrAssetInput): Promise<Buffer> {
  // Rasterize the QR at high resolution so the embedded image prints crisply.
  const qrPng = await QRCode.toBuffer(input.url, {
    ...QR_OPTIONS,
    margin: 4,
    type: "png",
    width: 1200,
  });

  templateBackground ??= readPdfAsset("qr-card-template-background.png");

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

  const businessName = input.businessName.replace(/\s+/g, " ").trim().toUpperCase() || "YOUR BUSINESS";
  doc.save().rect(
    BUSINESS_NAME_BOX.x,
    BUSINESS_NAME_BOX.y,
    BUSINESS_NAME_BOX.width,
    BUSINESS_NAME_BOX.height,
  ).clip();
  doc.font("Helvetica-Bold").fillColor("#090909");
  const minimumNameFontSize = 5;
  let nameFontSize = 18.5;
  const fitsNameBox = (name: string, fontSize: number) => {
    doc.fontSize(fontSize);
    return (
      doc.widthOfString(name) <= BUSINESS_NAME_BOX.width &&
      doc.heightOfString(name, {
        width: BUSINESS_NAME_BOX.width,
        lineBreak: false,
      }) <= BUSINESS_NAME_BOX.height
    );
  };
  let displayBusinessName = businessName;

  while (
    nameFontSize > minimumNameFontSize &&
    !fitsNameBox(displayBusinessName, nameFontSize)
  ) {
    nameFontSize -= 0.5;
  }

  if (!fitsNameBox(displayBusinessName, nameFontSize)) {
    nameFontSize = minimumNameFontSize;
    doc.fontSize(nameFontSize);
    const characters = Array.from(businessName);
    displayBusinessName = "…";
    while (characters.length > 0) {
      const candidate = `${characters.join("").trimEnd()}…`;
      if (fitsNameBox(candidate, nameFontSize)) {
        displayBusinessName = candidate;
        break;
      }
      characters.pop();
    }
  }

  doc.fontSize(nameFontSize);
  const nameHeight = doc.heightOfString(displayBusinessName, {
    width: BUSINESS_NAME_BOX.width,
    lineBreak: false,
  });
  doc.text(
    displayBusinessName,
    BUSINESS_NAME_BOX.x,
    // Helvetica's line box includes descender/leading space below the capitals.
    // Compensate so the visible uppercase name is centered in the nameplate.
    BUSINESS_NAME_BOX.y + (BUSINESS_NAME_BOX.height - nameHeight) / 2 + nameFontSize * 0.2,
    {
      width: BUSINESS_NAME_BOX.width,
      height: BUSINESS_NAME_BOX.height,
      align: "center",
      lineBreak: false,
    },
  );
  doc.restore();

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
