import { blogPosts } from "./blog-data";

export interface RouteMeta {
  title: string;
  description: string;
  socialImage?: string;
  socialImageAlt?: string;
}

export const DEFAULT_META: RouteMeta = {
  title: "AI powered Google Reviews | 5-Star.AI",
  description:
    "QR campaign links and customer-controlled AI-assisted Google review drafts help turn every in-store visit into an invitation to leave a Google review. 5-Star.AI pairs smart QR & NFC standees with customer-controlled AI review drafts, private negative-feedback routing, automated AI reply suggestions, and social media scheduling—all in one mobile-first platform.",
  socialImage: "/social/landing-hero-card-2026.png",
  socialImageAlt:
    "5-Star.AI — AI powered Google Reviews with QR campaigns, customer-controlled AI drafts, and review-management tools.",
};

export const ABOUT_META: RouteMeta = {
  title: "About Us — 5-Star.AI",
  description:
    "Learn how 5-Star.AI uses QR links and editable AI-assisted drafts to help customers share honest Google reviews while keeping control over every word.",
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
    "Choose a standard, personalized QR PDF to print yourself, or get the same QR PDF with an NFC standee.",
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
