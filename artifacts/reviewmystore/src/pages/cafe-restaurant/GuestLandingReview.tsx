import { ArrowUpRight, Star } from "lucide-react";
import { GoogleMark } from "./GuestPromotionArt";

/** Decorative stars invite a review; they are not the cafe's actual rating. */
export function GuestLandingReview() {
  return <>
    <span className="gv-google" aria-hidden="true"><GoogleMark /></span>
    <span className="gv-review-copy"><strong>Your feedback means a lot to us</strong></span>
    <span className="gv-review-stars" aria-hidden="true">{Array.from({ length: 5 }, (_, i) => <Star key={i} fill="currentColor" strokeWidth={1.5} />)}</span>
    <span className="gv-review-cta">Review on Google <ArrowUpRight size={16} strokeWidth={2.5} aria-hidden="true" /></span>
  </>;
}
