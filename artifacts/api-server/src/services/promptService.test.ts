import assert from "node:assert/strict";
import test from "node:test";
import {
  buildReviewGenerationPrompt,
  REVIEW_STYLE_VARIATION_COUNT,
  selectReviewStyleVariation,
} from "./promptService";

test("review styles rotate without repeating within a session", () => {
  const sessionId = "session-for-style-rotation";
  const styles = [1, 2, 3].map((generationCount) =>
    selectReviewStyleVariation(sessionId, generationCount),
  );

  assert.equal(new Set(styles).size, styles.length);
  assert.ok(styles.every((style) => style >= 0 && style < REVIEW_STYLE_VARIATION_COUNT));
  assert.equal(selectReviewStyleVariation(sessionId, 2), styles[1]);
});

test("session identifiers distribute first drafts across the style set", () => {
  const styles = new Set(
    Array.from({ length: 60 }, (_, index) =>
      selectReviewStyleVariation(`customer-session-${index}`, 1),
    ),
  );

  assert.equal(styles.size, REVIEW_STYLE_VARIATION_COUNT);
});

test("style variations preserve the selected keywords and constrain claims", () => {
  const input = {
    businessName: "Sample Cafe",
    category: "Cafe",
    keywords: ["friendly staff", "fresh coffee"],
    rating: 5,
    tone: "WARM" as const,
    language: "en",
    variationIndex: 2,
  };

  const prompt = buildReviewGenerationPrompt(input);

  assert.match(prompt.user, /Things the customer liked: friendly staff, fresh coffee/);
  assert.match(prompt.system, /Preserve every selected keyword phrase exactly/);
  assert.match(prompt.system, /Do not invent or imply experiences/);
  assert.match(prompt.user, /Writing structure:/);
});

test("lower-rating style variation remains calm and honest", () => {
  const prompt = buildReviewGenerationPrompt({
    businessName: "Sample Cafe",
    category: "Cafe",
    keywords: ["long wait"],
    rating: 2,
    tone: "ENTHUSIASTIC",
    variationIndex: 0,
  });

  assert.match(prompt.user, /Requested voice: calm and candid/);
  assert.match(prompt.user, /below average/);
});
