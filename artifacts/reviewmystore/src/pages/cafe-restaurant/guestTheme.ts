import type { CSSProperties } from "react";
import type { CafeGuestTheme } from "@workspace/api-client-react";
export const defaultGuestTheme: CafeGuestTheme = { secondary: "#e8efdd", accent: "#f6a500", background: "#faf9f5", coverPosition: 50 };
export const guestPresets = [
  { name:"Botanical", primary:"#06452f", secondary:"#e8efdd", accent:"#f6a500", background:"#faf9f5" },
  { name:"Terracotta", primary:"#91462e", secondary:"#f0ddd0", accent:"#d48c43", background:"#fff8f0" },
  { name:"Midnight", primary:"#253c68", secondary:"#e0e7f5", accent:"#d7a64a", background:"#f5f7fc" },
  { name:"Luxury", primary:"#302820", secondary:"#e9d9b7", accent:"#bc9144", background:"#fbf7ec" },
  { name:"Berry", primary:"#80365f", secondary:"#f2dce8", accent:"#bf6c90", background:"#fff7fa" },
  { name:"Minimal", primary:"#252525", secondary:"#eaeaea", accent:"#888888", background:"#fafafa" },
] as const;
const hex = (v: unknown, fallback: string) => typeof v === "string" && /^#[0-9a-f]{6}$/i.test(v) ? v : fallback;
function luminance(color: string) {
  const safe = hex(color,"#ffffff");
  const channels = [1,3,5].map(i => parseInt(safe.slice(i,i+2),16)/255).map(v => v <= .04045 ? v/12.92 : ((v+.055)/1.055)**2.4);
  return channels[0]*.2126+channels[1]*.7152+channels[2]*.0722;
}
export function readableInk(color: string) {
  return luminance(color) > .179 ? "#000000" : "#ffffff";
}
export function accessibleGuestInk(primary: string, background: string) {
  const a=luminance(primary), b=luminance(background);
  return (Math.max(a,b)+.05)/(Math.min(a,b)+.05)>=4.5 ? primary : readableInk(background);
}
export function guestThemeStyle(primary?: string | null, theme?: CafeGuestTheme | null): CSSProperties {
  const p = hex(primary,"#06452f"), b = hex(theme?.background,defaultGuestTheme.background), s = hex(theme?.secondary,defaultGuestTheme.secondary), a = hex(theme?.accent,defaultGuestTheme.accent);
  const pos=typeof theme?.coverPosition==="number" && Number.isFinite(theme.coverPosition) ? Math.min(100,Math.max(0,theme.coverPosition)) : 50;
  return {"--gv-primary":p,"--gv-on-primary":readableInk(p),"--gv-primary-deep":`color-mix(in srgb, ${p} 76%, ${readableInk(p)==="#ffffff"?"#000000":"#ffffff"})`,"--gv-bg":b,"--gv-ink":readableInk(b),"--gv-secondary":s,"--gv-on-secondary":readableInk(s),"--gv-accent":a,"--gv-cover-position":pos+"%","--gm-title":accessibleGuestInk(p,b),"--gm-on-card":accessibleGuestInk(p,"#ffffff")} as CSSProperties;
}
