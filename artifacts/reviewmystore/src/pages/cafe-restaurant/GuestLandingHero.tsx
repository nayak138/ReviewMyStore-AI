import { useState } from "react";
import { Share2, Star } from "lucide-react";
import { GoogleMark } from "./GuestPromotionArt";

type Props = {
  name: string;
  coverUrl?: string | null;
  rating?: number | null;
  reviewCount?: number | null;
  onShare?: () => void;
  shareNotice?: string;
  preview?: boolean;
};

/** The uploaded artwork owns the visual identity; the name is semantic only. */
export function GuestLandingHero({ name, coverUrl, rating, reviewCount, onShare, shareNotice, preview = false }: Props) {
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  const image = coverUrl && coverUrl !== failedSrc ? coverUrl : null;
  const hasRating = typeof rating === "number" && Number.isFinite(rating);
  const Heading = preview ? "h3" : "h1";
  return (
    <section className={`gv-hero ${image ? "gv-hero--art" : "gv-hero--fallback"}`} aria-label="Restaurant" data-testid={preview ? undefined : "cafe-guest-hero"}>
      {image && <div className="gv-cover"><img key={image} src={image} alt={`${name} hero artwork`} onError={() => setFailedSrc(image)} fetchPriority={preview ? "auto" : "high"} /></div>}
      {onShare && <div className="gv-topbar"><button type="button" className="gv-share" onClick={onShare} aria-label="Share restaurant" data-testid="button-cafe-action-share"><Share2 size={22} aria-hidden="true" /></button></div>}
      <div className="gv-identity gv-visually-hidden">
        <Heading data-testid={preview ? "text-preview-cafe-name" : "text-public-cafe-name"}>{name}</Heading>
      </div>
      {(hasRating || shareNotice) && <div className="gv-hero-bottom">
        {hasRating && <div className="gv-rating" data-testid="text-cafe-google-rating"><span className="gv-rating-mark" aria-label="Google"><GoogleMark /></span><strong>{rating!.toFixed(1)}</strong><Star size={16} fill="#ffc342" color="#ffc342" aria-hidden="true" />{typeof reviewCount === "number" && <span className="gv-rating-count">{reviewCount.toLocaleString("en-IN")} reviews</span>}</div>}
        {shareNotice && <p className="gv-share-notice" role="status" data-testid="status-share-result">{shareNotice}</p>}
      </div>}
    </section>
  );
}
