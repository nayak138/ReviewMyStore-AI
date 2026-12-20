import { ArrowUpRight, Star } from "lucide-react";
import { GoogleMark } from "./GuestPromotionArt";

/** Decorative stars invite a review; they are not the cafe's actual rating. */
export function GuestLandingReview() {
  return <>
    <span className="gv-google" aria-hidden="true"><GoogleMark /></span>
    <span className="gv-review-copy"><strong>How was your visit?</strong><small>Share a quick review on Google</small></span>
    <span className="gv-review-stars" aria-hidden="true">{Array.from({ length: 5 }, (_, i) => <Star key={i} fill="currentColor" strokeWidth={1.5} />)}</span>
    <span className="gv-review-cta">Write a Review <ArrowUpRight size={16} strokeWidth={2.5} aria-hidden="true" /></span>
  </>;
}
