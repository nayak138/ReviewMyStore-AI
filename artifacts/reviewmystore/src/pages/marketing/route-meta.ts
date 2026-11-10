import { blogPosts } from "./blog-data";

export interface RouteMeta {
  title: string;
  description: string;
  socialImage?: string;
  socialImageAlt?: string;
}

export const DEFAULT_META: RouteMeta = {
  title: "5-Star.AI — Reviews and Replies powered by Google",
  description:
    "Invite genuine Google reviews at the natural moment of delight, collect private feedback when things fall short, and draft thoughtful replies. Customers keep 100% control over their wording and always decide what gets shared.",
  socialImage: "/social/landing-hero-card-2026.png",
  socialImageAlt:
    "5-Star.AI homepage hero: Reviews and Replies powered by Google, with an illustrative editable customer review workflow.",
};

export const ABOUT_META: RouteMeta = {
  title: "About Us — 5-Star.AI",
  description:
    "5-Star.AI helps local businesses turn happy customers into 5-star Google reviews — without the awkward asking. Learn about our mission and values.",
};

export const CONTACT_META: RouteMeta = {
  title: "Contact Us — 5-Star.AI",
  description:
    "Contact ODICHAT AI LAB PRIVATE LIMITED, the company behind 5-Star.AI. Email, call, or find our registered and operational office in Bhubaneswar, India.",
};

export const BLOG_META: RouteMeta = {
  title: "Blog — 5-Star.AI",
  description:
    "Practical guides on Google reviews, local SEO, and reputation management for local businesses, from the 5-Star.AI team.",
};

export const RESOURCES_META: RouteMeta = {
  title: "Resources & Guides — 5-Star.AI",
  description:
    "Step-by-step guides for collecting Google reviews with 5-Star.AI: setup, QR codes, shareable links, AI drafts, and analytics.",
};

export const PRIVACY_META: RouteMeta = {
  title: "Privacy Policy — 5-STAR.AI",
  description:
    "Learn how 5-STAR.AI collects, uses, and protects information for businesses and their customers.",
};

export const TERMS_META: RouteMeta = {
  title: "Terms of Service — 5-STAR.AI",
  description:
    "Read the Terms of Service for 5-STAR.AI, the AI-powered Google review platform for local businesses.",
};

export const PRODUCT_OFFER_META: RouteMeta = {
  title: "Buy a Google Review QR for Your Shop — 5-STAR.AI",
  description:
    "One-time QR Code PDF or NFC + QR standee for Indian local businesses. Our team designs and configures it for you after purchase, with lifetime hosting and support.",
};

export function blogPostMeta(post: {
  slug: string;
  title: string;
  excerpt: string;
  socialImage?: string;
}): RouteMeta {
  return {
    title: `${post.title} — 5-Star.AI Blog`,
    description: post.excerpt,
    socialImage: post.socialImage ?? "/social/social-card.png",
    socialImageAlt: `${post.title} — 5-Star.AI`,
  };
}

/** Metadata for every indexable marketing route, keyed by route path. */
export function marketingRouteMeta(): Record<string, RouteMeta> {
  const meta: Record<string, RouteMeta> = {
    "/": DEFAULT_META,
    "/about": ABOUT_META,
    "/contactus": CONTACT_META,
    "/blog": BLOG_META,
    "/resources": RESOURCES_META,
    "/privacy": PRIVACY_META,
    "/terms": TERMS_META,
    "/product-offer": PRODUCT_OFFER_META,
  };
  for (const post of blogPosts) {
    meta[`/blog/${post.slug}`] = blogPostMeta(post);
  }
  return meta;
}
