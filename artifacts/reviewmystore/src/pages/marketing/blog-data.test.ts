import { describe, expect, it } from "vitest";
import { blogPosts } from "./blog-data";
import { marketingRouteMeta } from "./route-meta";

describe("competitor comparison articles", () => {
  const comparisonPosts = blogPosts.filter((post) => post.category === "Comparisons");

  it("publishes one sourced article for each shortlisted competitor", () => {
    expect(comparisonPosts).toHaveLength(8);
    expect(new Set(blogPosts.map((post) => post.slug)).size).toBe(blogPosts.length);
    expect(new Set(blogPosts.map((post) => post.title)).size).toBe(blogPosts.length);

    for (const post of comparisonPosts) {
      expect(post.sources?.length).toBeGreaterThan(0);
      expect(post.sections.length).toBeGreaterThanOrEqual(3);
      expect(post.sources?.every((source) => source.href.startsWith("https://"))).toBe(true);
      expect(post.socialImage).toBe("/social/social-card.png");
      expect(marketingRouteMeta()[`/blog/${post.slug}`]).toMatchObject({
        title: `${post.title} — 5-Star.AI Blog`,
        description: post.excerpt,
        socialImage: "/social/social-card.png",
      });
    }
  });
});