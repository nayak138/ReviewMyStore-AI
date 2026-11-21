export type PricingCurrency = "INR" | "USD";

export const PRICE_TABLE = {
  INR: {
    reviews: { monthly: "₹500", annualStandard: "₹6,000", annualOffer: "₹3,000" },
    allFeatures: { monthly: "₹1,000", annualStandard: "₹12,000", annualOffer: "₹6,000" },
    agencyMonthly: "₹15,000",
  },
  USD: {
    reviews: { monthly: "$6", annualStandard: "$72", annualOffer: "$36" },
    allFeatures: { monthly: "$12", annualStandard: "$144", annualOffer: "$72" },
    agencyMonthly: "$180",
  },
} as const;

export const BUSINESS_PLANS = [
  {
    id: "reviews",
    name: "Reviews + Feedback",
    description: "For a business that wants to collect genuine Google reviews and catch concerns privately.",
    features: [
      "AI-assisted Google review drafts",
      "Negative Feedback Shield and private feedback inbox",
    ],
    trialTestId: "button-pricing-trial",
  },
  {
    id: "allFeatures",
    name: "All Features",
    description: "The complete toolkit for managing reviews and social content in one place.",
    features: [
      "Everything in Reviews + Feedback",
      "AI replies to Google reviews",
      "Social media scheduling",
      "All other 5-STAR.AI features",
    ],
    trialTestId: "button-pricing-trial-all-features",
  },
] as const;

export const AGENCY_FEATURES = [
  "AI Google review generation",
  "Negative Feedback Shield",
  "AI replies to Google reviews",
] as const;

export type PricingFeatureTier = "reviews" | "allFeatures" | "agency";

export const PRICING_FEATURES = [
  {
    id: "qr-campaigns",
    name: "Location-specific QR campaign links",
    detail: "Give each business or location its own review campaign link.",
    included: { reviews: true, allFeatures: true, agency: true },
  },
  {
    id: "review-drafts",
    name: "AI-assisted Google review drafts",
    detail: "Generate review text from the customer's own experience.",
    included: { reviews: true, allFeatures: true, agency: true },
  },
  {
    id: "customer-control",
    name: "Customer edits and controls what they share",
    detail: "Review, edit, and choose whether to continue to Google.",
    included: { reviews: true, allFeatures: true, agency: true },
  },
  {
    id: "feedback-shield",
    name: "Negative Feedback Shield",
    detail: "Offer a private path for customers who want to share a concern.",
    included: { reviews: true, allFeatures: true, agency: true },
  },
  {
    id: "feedback-inbox",
    name: "Private feedback inbox",
    detail: "Keep constructive feedback available to the business owner.",
    included: { reviews: true, allFeatures: true, agency: true },
  },
  {
    id: "review-replies",
    name: "AI reply drafts for Google reviews",
    detail: "Prepare thoughtful replies for an owner to review before posting.",
    included: { reviews: false, allFeatures: true, agency: true },
  },
  {
    id: "operational-insights",
    name: "Operational insights and review trends",
    detail: "See patterns in review activity and business performance.",
    included: { reviews: true, allFeatures: true, agency: false },
  },
  {
    id: "team-analytics",
    name: "Team access and aggregate analytics",
    detail: "Manage team access and review activity across locations.",
    included: { reviews: true, allFeatures: true, agency: false },
  },
  {
    id: "social-scheduling",
    name: "Social media scheduling",
    detail: "Plan and schedule social content from one place.",
    included: { reviews: false, allFeatures: true, agency: false },
  },
] as const;