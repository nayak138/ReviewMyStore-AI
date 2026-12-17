import { describe, expect, it } from "vitest";
import { forgetGuestMenu, getGuestMenuReturn, rememberGuestMenu } from "./guestMenuState";
describe("guest menu return state",()=>{
  it("restores filters and scroll only for the same restaurant",()=>{
    const state={search:"coffee",diet:"VEG",category:"drinks",scroll:480};
    rememberGuestMenu("first",state);
    expect(getGuestMenuReturn("first")).toEqual(state);
    expect(getGuestMenuReturn("second")).toEqual({search:"",diet:"ALL",category:"ALL",scroll:0});
    forgetGuestMenu("first");
    expect(getGuestMenuReturn("first").scroll).toBe(0);
  });
});
