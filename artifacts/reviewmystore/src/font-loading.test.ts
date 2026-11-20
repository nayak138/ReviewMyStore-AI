import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const read = (path: string) =>
  readFileSync(new URL(path, import.meta.url), "utf8");
const appFonts = read("./styles/app-fonts.css");
const landing = read("./pages/marketing/repo-landing/repo-landing.css");
const globalStyles = read("./index.css");

describe("public page font loading", () => {
  it("does not chain external font stylesheets through CSS imports", () => {
    for (const css of [appFonts, landing, globalStyles]) {
      expect(css).not.toMatch(/@import\s+(?:url\()?\s*["']?https?:/);
    }
    expect(globalStyles).not.toContain("app-fonts.css");
    expect(read("./styles/app-fonts.ts")).toContain('import "./app-fonts.css"');
    expect(read("./components/book-demo-dialog.tsx")).toContain('import "@/styles/app-fonts.css"');
  });

  it("keeps homepage faces separate from default application faces", () => {
    expect(appFonts).not.toMatch(/Newsreader|Plus Jakarta Sans/);
    expect(landing).not.toMatch(/DM Sans|Fraunces/);
    for (const family of ["Newsreader", "Plus Jakarta Sans"]) {
      expect(landing).toContain(`font-family: "${family}"`);
    }
    for (const family of ["DM Sans", "Fraunces"]) {
      expect(appFonts).toContain(`font-family: "${family}"`);
    }
  });

  it("uses direct variable WOFF2 faces, swap and selective Unicode subsets", () => {
    const faces = [...`${appFonts}\n${landing}`.matchAll(/@font-face\s*\{([^}]+)\}/g)];
    expect(faces).toHaveLength(12);
    for (const [, face] of faces) {
      expect(face).toContain("font-display: swap");
      expect(face).toMatch(/font-weight: (400 700|400 800|600 700);/);
      expect(face).toMatch(/src: url\("https:\/\/fonts\.gstatic\.com\/[^"]+\.woff2"\) format\("woff2"\)/);
      expect(face).toContain("unicode-range:");
    }
  });

  it("retains font preconnects and readable system fallbacks", () => {
    const html = read("../index.html");
    expect(html).toContain('rel="preconnect" href="https://fonts.googleapis.com"');
    expect(html).toContain('rel="preconnect" href="https://fonts.gstatic.com" crossorigin');
    expect(landing).toContain('"Plus Jakarta Sans", ui-sans-serif, system-ui, sans-serif');
    expect(landing).toContain('"Newsreader", Georgia, serif');
  });
});
