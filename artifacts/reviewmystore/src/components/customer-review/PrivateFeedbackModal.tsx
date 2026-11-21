import { useState } from "react";
import { Check, Loader2, MessageCircleWarning, X } from "lucide-react";
import { useSubmitPrivateFeedback, type SupportedLanguage } from "@workspace/api-client-react";
import { Button } from "@/components/ui/button";
import { ModalSurface } from "@/components/ui/dialog";
import "./customer-review.css";
import { isRtlLanguage } from "@/lib/languages";
import type { CompleteReviewPageStrings } from "@/lib/reviewPageTranslations";

interface PrivateFeedbackModalProps {
  businessSlug: string;
  campaignSlug: string;
  sessionId: string;
  rating: number;
  language: string;
  strings: CompleteReviewPageStrings;
  onClose: () => void;
}

export function PrivateFeedbackModal({
  businessSlug,
  campaignSlug,
  sessionId,
  rating,
  language,
  strings,
  onClose,
}: PrivateFeedbackModalProps) {
  const [message, setMessage] = useState("");
  const [contact, setContact] = useState("");
  const [submitted, setSubmitted] = useState(false);
  const rtl = isRtlLanguage(language);

  const submitFeedback = useSubmitPrivateFeedback({
    mutation: { onSuccess: () => setSubmitted(true) },
  });

  const handleSubmit = () => {
    if (!message.trim()) return;
    submitFeedback.mutate({
      businessSlug,
      campaignSlug,
      data: {
        sessionId,
        rating,
        message: message.trim(),
        contact: contact.trim() || undefined,
        language: language as SupportedLanguage,
      },
    });
  };

  return (
    <ModalSurface
      label={strings.feedbackModalTitle}
      onClose={onClose}
      lang={language}
      className="rv-navy rv-overlay fixed inset-0 z-50 flex items-end justify-center !bg-[#020c1f]/80 backdrop-blur-sm sm:items-center sm:p-4"
    >
      <div
        dir={rtl ? "rtl" : "ltr"}
        className="w-full max-w-md max-h-[90dvh] overflow-y-auto rv-glass rv-sheet rounded-t-[1.75rem] p-6 sm:rounded-[1.75rem] sm:p-7"
      >
        {submitted ? (
          <div className="flex flex-col items-center py-4 text-center">
            <div className="mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-success/15 text-success">
              <Check className="h-6 w-6" aria-hidden="true" />
            </div>
            <p className="text-sm font-medium text-foreground">{strings.feedbackThanks}</p>
            <Button autoFocus className="rv-cta mt-6 min-h-12 w-full rounded-full text-base font-bold" onClick={onClose}>
              {strings.feedbackClose}
            </Button>
          </div>
        ) : (
          <>
            <div className="mb-5 flex items-start justify-between gap-4">
              <div className="flex items-start gap-3">
                <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-destructive/10 text-destructive">
                  <MessageCircleWarning className="h-5 w-5" aria-hidden="true" />
                </div>
                <div>
                  <h2 id="private-feedback-title" className="font-display text-xl font-semibold tracking-tight text-foreground">
                    {strings.feedbackModalTitle}
                  </h2>
                  <p className="mt-1.5 text-sm leading-6 text-muted-foreground">{strings.feedbackModalSubtitle}</p>
                </div>
              </div>
              <button
                type="button"
                onClick={onClose}
                aria-label={strings.feedbackCloseDialog}
                className="shrink-0 rounded-full p-1.5 text-muted-foreground transition-colors hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>

            <label htmlFor="feedback-message" className="sr-only">{strings.feedbackPlaceholder}</label>
            <textarea
              id="feedback-message"
              value={message}
              onChange={(event) => setMessage(event.target.value)}
              placeholder={strings.feedbackPlaceholder}
              maxLength={1000}
              className="min-h-32 w-full resize-y rounded-2xl border border-input bg-[#061a3a]/80 p-3.5 text-sm leading-6 text-foreground outline-none transition-colors focus:border-primary focus:ring-2 focus:ring-ring/30"
            />
            <label htmlFor="feedback-contact" className="sr-only">{strings.feedbackContactPlaceholder}</label>
            <input
              id="feedback-contact"
              type="text"
              value={contact}
              onChange={(event) => setContact(event.target.value)}
              placeholder={strings.feedbackContactPlaceholder}
              maxLength={200}
              className="mt-3 w-full rounded-2xl border border-input bg-[#061a3a]/80 px-3.5 py-2.5 text-sm text-foreground placeholder:text-muted-foreground outline-none transition-colors focus:border-primary focus:ring-2 focus:ring-ring/30"
            />

            {submitFeedback.isError && (
              <p className="mt-3 rounded-xl bg-destructive/10 px-3.5 py-2.5 text-sm text-destructive" role="alert">
                {strings.feedbackSendError}
              </p>
            )}

            <Button
              className="rv-cta mt-5 h-auto min-h-12 w-full whitespace-normal rounded-full py-3 text-base font-bold leading-snug"
              disabled={!message.trim() || submitFeedback.isPending}
              onClick={handleSubmit}
            >
              {submitFeedback.isPending ? (
                <Loader2 className="me-2 h-4 w-4 animate-spin" aria-hidden="true" />
              ) : null}
              {strings.feedbackSubmit}
            </Button>
            <button
              type="button"
              onClick={onClose}
              className="mt-3 w-full rounded-xl py-2 text-center text-sm font-medium text-muted-foreground underline-offset-4 transition-colors hover:text-foreground hover:underline"
            >
              {strings.feedbackSkip}
            </button>
          </>
        )}
      </div>
    </ModalSurface>
  );
}
