import { cn } from "@/lib/utils";

const BASE = import.meta.env.BASE_URL;

// These files are the single primary brand asset set:
// favicon = the icon, dark-logo = dark lettering for light surfaces,
// light-logo = light lettering for dark surfaces.
export const BRAND_ICON = `${BASE}brand/favicon.png`;
export const BRAND_LOGO_LIGHT = `${BASE}brand/dark-logo.png`;
export const BRAND_LOGO_DARK = `${BASE}brand/light-logo.png`;
const PRODUCT_OFFER_ICON = `${BASE}brand/product-offer-app-mark-48.webp`;
const PRODUCT_OFFER_DARK_SURFACE_LOGO = `${BASE}brand/product-offer-logo-on-dark-384.webp`;

/** Primary 5-STAR.AI horizontal lockup. */
export function BrandLogo({
  className,
  alt = "5-STAR.AI",
  surface = "theme",
}: {
  className?: string;
  alt?: string;
  surface?: "theme" | "dark";
}) {
  if (surface === "dark") {
    return (
      <img
        src={PRODUCT_OFFER_DARK_SURFACE_LOGO}
        alt={alt}
        width={384}
        height={96}
        className={cn("object-contain", className)}
      />
    );
  }

  return (
    <>
      <img src={BRAND_LOGO_LIGHT} alt={alt} width={800} height={200} className={cn("object-contain dark:hidden", className)} />
      <img src={BRAND_LOGO_DARK} alt="" aria-hidden="true" width={800} height={200} className={cn("hidden object-contain dark:block", className)} />
    </>
  );
}

/** Compact storefront-and-star mark for app and auth surfaces. */
export function BrandIcon({
  className,
  alt = "5-STAR.AI",
  compact = false,
}: {
  className?: string;
  alt?: string;
  compact?: boolean;
}) {
  return (
    <img
      src={compact ? PRODUCT_OFFER_ICON : BRAND_ICON}
      alt={alt}
      width={compact ? 48 : 256}
      height={compact ? 48 : 256}
      className={className}
    />
  );
}
