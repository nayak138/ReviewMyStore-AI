import { describe, expect, it } from "vitest";
import { LANGUAGES } from "./languages";
import {
  getReviewPageStrings,
  type ReviewPageActionStrings,
} from "./reviewPageTranslations";

const actionKeys: Array<keyof ReviewPageActionStrings> = [
  "businessContactLinks",
  "removeDetail",
  "call",
  "directions",
  "saveContact",
  "share",
  "linkCopied",
  "reviewsCountSuffix",
  "chooseLanguage",
  "writeYourOwnReview",
  "preReviewHelper",
  "ratingHelper",
  "noTalkingPoints",
  "addYourOwn",
  "addDetailLabel",
  "addDetailPlaceholder",
  "addDetailButton",
  "fiveStarReview",
  "reviewReadyEyebrow",
  "reviewReadyTitle",
  "generatedReviewLabel",
  "editReviewHelper",
  "copyAndReviewButton",
  "afterCopyHelper",
  "refineReviewHelper",
  "changeDetails",
  "hideDetails",
  "rewritesExhausted",
  "feedbackClose",
  "feedbackCloseDialog",
  "feedbackSendError",
];

describe("review page action translations", () => {
  it.each(LANGUAGES.filter(({ code }) => code !== "en"))(
    "provides localized action and helper copy for $englishName",
    ({ code }) => {
      const english = getReviewPageStrings("en");
      const translated = getReviewPageStrings(code);

      for (const key of actionKeys) {
        expect(translated[key], `${code}.${key}`).toBeTruthy();
        expect(translated[key], `${code}.${key}`).not.toBe(english[key]);
      }
    },
  );
});
