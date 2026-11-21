import { Facebook } from "lucide-react";
import { cn } from "@/lib/utils";

export const WHATSAPP_SUPPORT_URL = "https://wa.me/918260958168";

const socialLinks = [
  {
    key: "facebook",
    label: "Facebook",
    href: "https://www.facebook.com/p/5-StarAI-61594646582019/",
  },
  {
    key: "instagram",
    label: "Instagram",
    href: "https://www.instagram.com/5_star.ai/",
  },
  {
    key: "whatsapp",
    label: "WhatsApp",
    href: WHATSAPP_SUPPORT_URL,
  },
] as const;

type BrandSocialLinksProps = {
  className?: string;
  tone?: "default" | "dark";
};

export function BrandSocialLinks({
  className,
  tone = "default",
}: BrandSocialLinksProps) {
  const toneClass =
    tone === "dark"
      ? "text-slate-300 hover:text-white focus-visible:ring-white/60"
      : "text-muted-foreground hover:text-foreground focus-visible:ring-primary";

  return (
    <nav
      aria-label="5-Star.AI social links"
      className={cn("flex flex-wrap items-center gap-2", className)}
      data-testid="brand-social-links"
    >
      {socialLinks.map(({ key, label, href }) => (
        <a
          key={key}
          href={href}
          target="_blank"
          rel="noopener noreferrer"
          aria-label={`5-Star.AI on ${label}`}
          data-testid={`link-brand-social-${key}`}
          className={cn(
            "inline-flex min-h-9 items-center gap-2 rounded-full border border-current/20 px-3 py-2 text-xs font-medium transition-colors hover:bg-current/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2",
            toneClass,
          )}
        >
          {key === "facebook" ? (
            <Facebook className="h-4 w-4" aria-hidden="true" />
          ) : (
            <img
              src={`${import.meta.env.BASE_URL}social/${key}-32.webp`}
              alt=""
              aria-hidden="true"
              width={16}
              height={16}
              loading="lazy"
              className="h-4 w-4 object-contain"
            />
          )}
          <span>{label}</span>
        </a>
      ))}
    </nav>
  );
}
