/**
 * Renders the benchmark samples into generated-artifacts/menu-import-benchmark
 * (git-ignored) using the system Chromium and sharp. Usage: tsx build.ts
 */
import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import sharp from "sharp";
import { SAMPLES, truthFor, type PageDef, type SampleDef } from "./samples";

const OUT = resolve(process.cwd(), "../../generated-artifacts/menu-import-benchmark");
const NOTO = "/nix/store/h099i3ifsrf61n7bi33jnn1yr0xjglp4-noto-fonts-2026.10.01/share/fonts/noto";

function html(sample: SampleDef, page: PageDef, pageIndex: number): string {
  const family = sample.lang === "hi" ? "NotoDeva" : sample.lang === "or" ? "NotoOriya" : "DejaVu Sans";
  const blocks = page.blocks
    .map((b) => {
      const heading = b.showHeading === false ? "" : `<h2>${b.category}</h2>`;
      const dishes = b.dishes
        .map((dish) => {
          const price = dish.variants.length === 1
            ? dish.variants[0].price
            : dish.variants.map((x) => `${x.label} ${x.price}`).join(" / ");
          return `<div class="dish"><div class="row"><span class="n">${dish.veg === false ? "● " : "○ "}${dish.name}</span><span class="p">${price}</span></div>${dish.desc ? `<div class="d">${dish.desc}</div>` : ""}</div>`;
        })
        .join("");
      return `<section>${heading}${dishes}</section>`;
    })
    .join("");
  return `<!doctype html><meta charset="utf-8"><style>
@font-face{font-family:NotoDeva;src:url(file://${NOTO}/NotoSansDevanagari.ttf)}
@font-face{font-family:NotoOriya;src:url(file://${NOTO}/NotoSansOriya.ttf)}
@page{size:A4;margin:14mm}
body{font-family:'${family}',sans-serif;margin:0;padding:${sample.format === "image" ? "40px" : "0"};background:#fffdf7;color:#222;width:${sample.format === "image" ? "820px" : "auto"}}
h1{font-size:26px;text-align:center;margin:0 0 14px;letter-spacing:2px}
h2{font-size:19px;border-bottom:2px solid #b08;padding-bottom:3px;margin:16px 0 8px}
.cols{column-count:${page.columns};column-gap:28px}
section{break-inside:avoid-column}
.row{display:flex;justify-content:space-between;gap:10px;font-size:15px;font-weight:600}
.d{font-size:12px;color:#555;margin:0 0 6px}.dish{margin-bottom:8px}.p{white-space:nowrap}
.note{margin-top:24px;font-size:11px;color:#444}
</style><body><h1>${sample.title.split(" ")[0].toUpperCase()} KITCHEN — PAGE ${pageIndex + 1}</h1><div class="cols">${blocks}</div>${page.footerNote ? `<div class="note">${page.footerNote}</div>` : ""}</body>`;
}

function chromium(args: string[]) {
  execFileSync("chromium", ["--headless=new", "--no-sandbox", "--disable-gpu", "--allow-file-access-from-files", ...args], {
    stdio: "ignore",
    timeout: 60_000,
  });
}

async function degrade(path: string, d: NonNullable<SampleDef["degrade"]>) {
  let img = sharp(path).rotate(d.rotate, { background: "#e9e4d8" });
  const meta = await img.clone().png().toBuffer().then((b) => sharp(b).metadata());
  let buf = await img.png().toBuffer();
  if (d.scale) {
    buf = await sharp(buf).resize(Math.round((meta.width ?? 900) * d.scale)).png().toBuffer();
  }
  buf = await sharp(buf).blur(Math.max(0.3, d.blur)).png().toBuffer();
  const raw = await sharp(buf).raw().toBuffer({ resolveWithObject: true });
  for (let i = 0; i < raw.data.length; i++) {
    raw.data[i] = Math.max(0, Math.min(255, raw.data[i] + (Math.random() - 0.5) * 2 * d.noise));
  }
  return sharp(raw.data, { raw: raw.info }).jpeg({ quality: d.quality }).toBuffer();
}

async function main() {
  mkdirSync(OUT, { recursive: true });
  const manifest: unknown[] = [];
  for (const sample of SAMPLES) {
    const files: string[] = [];
    if (sample.format === "pdf") {
      // One PDF containing every page.
      const doc = sample.pages
        .map((p, i) => html(sample, p, i).replace("<!doctype html>", "").replace(/<meta[^>]*>/, ""))
        .join('<div style="break-after:page"></div>');
      const htmlPath = join(OUT, `${sample.id}.html`);
      writeFileSync(htmlPath, `<!doctype html><meta charset="utf-8">${doc}`);
      const pdfPath = join(OUT, `${sample.id}.pdf`);
      chromium([`--print-to-pdf=${pdfPath}`, "--no-pdf-header-footer", `file://${htmlPath}`]);
      files.push(pdfPath);
    } else {
      for (let i = 0; i < sample.pages.length; i++) {
        const htmlPath = join(OUT, `${sample.id}-${i + 1}.html`);
        writeFileSync(htmlPath, html(sample, sample.pages[i], i));
        const png = join(OUT, `${sample.id}-${i + 1}.png`);
        chromium([`--screenshot=${png}`, "--window-size=900,1100", "--hide-scrollbars", `file://${htmlPath}`]);
        const jpg = join(OUT, `${sample.id}-${i + 1}.jpg`);
        writeFileSync(jpg, await degrade(png, sample.degrade ?? { rotate: 0, blur: 0.3, noise: 4, quality: 80 }));
        files.push(jpg);
      }
    }
    manifest.push({ id: sample.id, title: sample.title, traits: sample.traits, files, truth: truthFor(sample) });
    process.stdout.write(`built ${sample.id}\n`);
  }
  writeFileSync(join(OUT, "manifest.json"), JSON.stringify(manifest, null, 1));
}
void main();
