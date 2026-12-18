import { useState } from "react";
import { BookmarkPlus, Globe2, MapPin, Phone, Share2 } from "lucide-react";
import { SiFacebook, SiInstagram, SiWhatsapp, SiX, SiYoutube } from "react-icons/si";
import type { PublicCafe } from "@workspace/api-client-react";
import { downloadVCard } from "@/lib/vcard";
import {
  safePhoneHref,
  safeSocialUrl,
  safeWhatsappHref,
  safeWebsiteUrl,
} from "@/lib/urlValidation";

type CafeContact = PublicCafe["businessContact"];

function SocialAction({
  label,
  href,
  children,
}: {
  label: string;
  href: string | null;
  children: React.ReactNode;
}) {
  if (!href) return null;
  return (
    <a
      href={href}
      target="_blank"
      rel="noreferrer"
      aria-label={label}
      title={label}
      data-testid={`link-cafe-action-${label.toLowerCase().replaceAll("/", "-").replaceAll(" ", "-")}`}
      className="group flex shrink-0 flex-col items-center gap-2 rounded-xl px-2 py-1 text-[11px] font-medium text-[#5e716c] transition-colors hover:text-[#263b3a] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#527a70]"
    >
      <span className="flex h-10 w-10 items-center justify-center rounded-full border border-[#dce2d9] bg-[#fbfaf5] text-[#324a46] transition-transform group-hover:-translate-y-0.5">
        {children}
      </span>
      <span>{label}</span>
    </a>
  );
}

export function CafePublicActions({
  name,
  contact,
  xUrl,
  youtubeUrl,
}: {
  name: string;
  contact: CafeContact;
  xUrl?: string | null;
  youtubeUrl?: string | null;
}) {
  const [shareNotice, setShareNotice] = useState("");
  const phoneHref = safePhoneHref(contact.phone);
  const whatsappHref = safeWhatsappHref(contact.whatsappNumber);
  const websiteHref = safeWebsiteUrl(contact.website);
  const canSaveContact = Boolean(
    contact.phone?.trim() || contact.address?.trim() || websiteHref,
  );
  const facebookHref = safeSocialUrl(contact.facebookUrl, "facebook");
  const instagramHref = safeSocialUrl(contact.instagramUrl, "instagram");
  const validX = safeWebsiteUrl(xUrl);
  const validYoutube = safeWebsiteUrl(youtubeUrl);
  const directionsHref =
    contact.latitude != null && contact.longitude != null
      ? `https://www.google.com/maps/dir/?api=1&destination=${contact.latitude},${contact.longitude}`
      : contact.googlePlaceId
        ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(contact.address || name)}&query_place_id=${encodeURIComponent(contact.googlePlaceId)}`
        : contact.address
          ? `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(contact.address)}`
          : null;

  const share = async () => {
    const shareData = { title: name, text: `Visit ${name}`, url: window.location.href };
    try {
      if (navigator.share) {
        await navigator.share(shareData);
      } else {
        await navigator.clipboard.writeText(window.location.href);
        setShareNotice("Page link copied");
      }
    } catch (error) {
      if (error instanceof Error && error.name === "AbortError") return;
      try {
        await navigator.clipboard.writeText(window.location.href);
        setShareNotice("Page link copied");
      } catch {
        setShareNotice("Sharing is unavailable in this browser");
      }
    }
  };

  return (
    <div className="w-full min-w-0 max-w-full">
      <div
        className="cafe-action-scroll flex min-w-0 items-start gap-1 overflow-x-auto px-1 pb-3 pt-1"
        role="group"
        aria-label="Cafe contact and sharing actions"
        tabIndex={0}
        data-testid="cafe-public-action-row"
      >
        <SocialAction label="Call" href={phoneHref}><Phone size={17} /></SocialAction>
        <SocialAction label="WhatsApp" href={whatsappHref}><SiWhatsapp size={18} /></SocialAction>
        <SocialAction label="Website" href={websiteHref}><Globe2 size={17} /></SocialAction>
        <SocialAction label="Directions" href={directionsHref}><MapPin size={17} /></SocialAction>
        {canSaveContact && <button
          type="button"
          onClick={() => downloadVCard({ name, phone: contact.phone, address: contact.address, website: contact.website })}
          aria-label="Save contact"
          title="Save contact"
          data-testid="button-cafe-action-save-contact"
          className="group flex shrink-0 flex-col items-center gap-2 rounded-xl px-2 py-1 text-[11px] font-medium text-[#5e716c] transition-colors hover:text-[#263b3a] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#527a70]"
        >
          <span className="flex h-10 w-10 items-center justify-center rounded-full border border-[#dce2d9] bg-[#fbfaf5] text-[#324a46] transition-transform group-hover:-translate-y-0.5">
            <BookmarkPlus size={17} />
          </span>
          <span>Save Contact</span>
        </button>}
        <SocialAction label="Facebook" href={facebookHref}><SiFacebook size={17} /></SocialAction>
        <SocialAction label="Instagram" href={instagramHref}><SiInstagram size={17} /></SocialAction>
        <SocialAction label="X/Twitter" href={validX}><SiX size={16} /></SocialAction>
        <SocialAction label="YouTube" href={validYoutube}><SiYoutube size={18} /></SocialAction>
        <button
          type="button"
          onClick={share}
          aria-label="Share"
          title="Share"
          data-testid="button-cafe-action-share"
          className="group flex shrink-0 flex-col items-center gap-2 rounded-xl px-2 py-1 text-[11px] font-medium text-[#5e716c] transition-colors hover:text-[#263b3a] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#527a70]"
        >
          <span className="flex h-10 w-10 items-center justify-center rounded-full border border-[#dce2d9] bg-[#fbfaf5] text-[#324a46] transition-transform group-hover:-translate-y-0.5">
            <Share2 size={17} />
          </span>
          <span>Share</span>
        </button>
      </div>
      <p className="sr-only" aria-live="polite" data-testid="status-share-result">{shareNotice}</p>
    </div>
  );
}
