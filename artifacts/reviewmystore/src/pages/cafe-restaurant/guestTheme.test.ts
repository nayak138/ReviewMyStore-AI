import { describe, expect, it } from "vitest";
import { guestThemeStyle, readableInk } from "./guestTheme";
describe("restaurant guest colours",()=>{
  it("selects readable foregrounds for extreme colours",()=>{expect(readableInk("#000000")).toBe("#ffffff");expect(readableInk("#ffffff")).toBe("#000000");});
  it("scopes colours and crop and rejects invalid values",()=>{expect(guestThemeStyle("#aabbcc",{secondary:"#123456",accent:"#abcdef",background:"#ffffff",coverPosition:75})).toMatchObject({"--gv-primary":"#aabbcc","--gv-cover-position":"75%","--gv-ink":"#000000"});expect(guestThemeStyle("bad")).toMatchObject({"--gv-primary":"#06452f"});});
});
