import { describe, expect, it } from "vitest";
import { cafeEditableForm, cafeFormSignature } from "./guestProfileForm";
const profile = { displayName: "Cafe", slug: "cafe", description: null, welcomeMessage: null, brandColor: "#06452f", guestTheme: {secondary:"#eeeeee",accent:"#ffaa00",background:"#ffffff",coverPosition:50}, xUrl:null, youtubeUrl:null, features:{menu:true,surpriseMe:true,wifi:true,games:true,googleReviews:true,offers:true}, coverUrl:"/cover.jpg",logoUrl:"/logo.jpg" };
describe("guest editor hydration",()=>{
  it("keeps the same editable signature after removing or replacing an asset",()=>{
    const before=cafeFormSignature("1",cafeEditableForm(profile));
    const removed={...profile,coverUrl:null,logoUrl:null};
    expect(cafeFormSignature("1",cafeEditableForm(removed))).toBe(before);
    const replaced = {...profile,coverUrl:"/new.jpg"};
    expect(cafeFormSignature("1",cafeEditableForm(replaced))).toBe(before);
  });
  it("hydrates new saved editable fields and never reuses a different restaurant",()=>{
    const before=cafeFormSignature("1",cafeEditableForm(profile));
    expect(cafeFormSignature("1",cafeEditableForm({...profile,brandColor:"#ff0000"}))).not.toBe(before);
    expect(cafeFormSignature("2",cafeEditableForm(profile))).not.toBe(before);
  });
  it("hydrates Cafe-owned contact fields and manual Google Place ID",()=>{
    const form = cafeEditableForm({
      ...profile,
      address: "42 Indiranagar",
      phone: "+91 8000011111",
      website: "https://cafe.example.com",
      googlePlaceId: "ChIJManualPlace123",
    });
    expect(form.address).toBe("42 Indiranagar");
    expect(form.phone).toBe("+91 8000011111");
    expect(form.website).toBe("https://cafe.example.com");
    expect(form.googlePlaceId).toBe("ChIJManualPlace123");
    expect(cafeFormSignature("1", form)).not.toBe(cafeFormSignature("1", cafeEditableForm(profile)));
  });
});
