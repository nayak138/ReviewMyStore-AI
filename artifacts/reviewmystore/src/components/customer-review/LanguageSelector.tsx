import { useEffect, useRef, useState } from "react";
import { Check, ChevronDown, Languages } from "lucide-react";
import { LANGUAGES } from "@/lib/languages";
import { cn } from "@/lib/utils";
import type { CompleteReviewPageStrings } from "@/lib/reviewPageTranslations";

interface LanguageSelectorProps {
  value: string;
  onChange: (code: string) => void;
  strings: CompleteReviewPageStrings;
}

export function LanguageSelector({ value, onChange, strings }: LanguageSelectorProps) {
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const current = LANGUAGES.find((l) => l.code === value) ?? LANGUAGES[0];

  useEffect(() => {
    if (!open) return;
    const handleClick = (event: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener("mousedown", handleClick);
    return () => document.removeEventListener("mousedown", handleClick);
  }, [open]);

  return (
    <div ref={containerRef} lang={current.code} dir={current.rtl ? "rtl" : "ltr"} className="relative">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        aria-haspopup="listbox"
        aria-label={strings.chooseLanguage}
        className="flex items-center gap-2 rounded-full border border-[#9ac9ff]/40 bg-[#041e43]/75 px-3 py-1.5 text-xs sm:text-sm font-semibold text-white backdrop-blur-md transition-colors hover:bg-[#07346c] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
      >
        <Languages className="h-4 w-4 text-[#8ab4f8]" aria-hidden="true" />
        <span lang={current.code}>{current.nativeName}</span>
        <ChevronDown className="h-4 w-4 text-[#8ab4f8]" aria-hidden="true" />
      </button>
      {open && (
        <div
          role="listbox"
          className="absolute end-0 z-20 mt-2 max-h-72 w-56 overflow-y-auto rounded-2xl border border-[#9ac9ff]/30 bg-[#06244d] p-1.5 text-white shadow-2xl"
        >
          {LANGUAGES.map((lang) => (
            <button
              key={lang.code}
              lang={lang.code}
              dir={lang.rtl ? "rtl" : "ltr"}
              type="button"
              role="option"
              aria-selected={lang.code === value}
              onClick={() => {
                onChange(lang.code);
                setOpen(false);
              }}
              className={cn(
                "flex w-full items-center justify-between gap-2 rounded-xl px-3 py-2 text-start text-sm transition-colors hover:bg-white/10",
                lang.code === value && "bg-[#1a73e8]/30",
              )}
            >
              <span className="flex min-w-0 flex-col break-words">
                <span className="font-medium">{lang.nativeName}</span>
                {lang.nativeName !== lang.englishName && (
                  <span lang="en" className="text-xs text-white/60">{lang.englishName}</span>
                )}
              </span>
              {lang.code === value && <Check className="h-4 w-4 shrink-0 text-[#8ab4f8]" aria-hidden="true" />}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
