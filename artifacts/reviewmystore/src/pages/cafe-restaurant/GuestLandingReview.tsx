import { ArrowUpRight, Sparkle, Star } from "lucide-react";
import { GoogleMark } from "./GuestPromotionArt";

/** Gold accent is decorative, not the cafe's actual rating. */
export function GuestLandingReview() {
  return <>
    <span className="gv-google" aria-hidden="true"><GoogleMark /></span>
    <span className="gv-review-copy"><strong>Your feedback means a lot to us</strong></span>
    <span className="gv-review-stars" aria-hidden="true">
      <Star className="gv-review-star-main" fill="currentColor" strokeWidth={1.4} />
      <Sparkle className="gv-review-star-glint gv-review-star-glint-top" fill="currentColor" strokeWidth={1.2} />
      <Sparkle className="gv-review-star-glint gv-review-star-glint-bottom" fill="currentColor" strokeWidth={1.2} />
    </span>
    <span className="gv-review-cta">Review on Google <ArrowUpRight size={16} strokeWidth={2.5} aria-hidden="true" /></span>
  </>;
}
