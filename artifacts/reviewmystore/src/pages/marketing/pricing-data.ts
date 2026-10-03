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