import { useId, useState, type FC, type ReactNode } from "react";
import { ModalSurface } from "@/components/ui/dialog";
import { BarChart3, Check, CheckCircle2, Copy, ExternalLink, Eye, Inbox, Info, MessageCircle, Send, Settings2, Sparkles, Star, Smartphone, QrCode, Sliders, X } from "lucide-react";
import { BrandIcon } from "./brand";

const Panel: FC<{ children: ReactNode; className?: string }> = ({ children, className = "" }) => <div className={`rounded-2xl bg-[#0D1322] border border-[#1E293B] ${className}`}>{children}</div>;

export const ProductPreview: FC = () => {
  const [tab, setTab] = useState<"customer" | "owner">("customer");
  const [copied, setCopied] = useState(false);
  const copy = () => { setCopied(true); void navigator.clipboard?.writeText("We had a fantastic evening at Kite & Bay Bistro!"); window.setTimeout(() => setCopied(false), 2000); };
  return <section id="product-preview" className="py-20 lg:py-28 bg-[#090D1A] border-y border-[#162035]/80"><div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
    <div className="max-w-3xl mx-auto text-center space-y-4 mb-12"><div className="text-xs font-semibold uppercase tracking-wider text-blue-400">Product in Practice</div><h2 className="repo-serif text-3xl sm:text-4xl text-[#F8FAFC]">Designed for customer ease.<br className="hidden sm:inline" /> Built for owner clarity.</h2><p className="text-base sm:text-lg text-slate-300 leading-relaxed">See how the system operates from both sides of the counter — keeping customers in complete control of their words while giving business owners peace of mind.</p><div className="pt-4 flex justify-center"><div className="inline-flex p-1 bg-[#11182A] border border-[#1E293B] rounded-xl"><button onClick={() => setTab("customer")} data-testid="button-product-customer" aria-pressed={tab === "customer"} className={`flex items-center gap-2 px-5 py-2.5 rounded-lg text-sm font-medium ${tab === "customer" ? "bg-[#1A73E8] text-white shadow-md" : "text-slate-400"}`}><Smartphone className="w-4 h-4" />Customer Experience</button><button onClick={() => setTab("owner")} data-testid="button-product-owner" aria-pressed={tab === "owner"} className={`flex items-center gap-2 px-5 py-2.5 rounded-lg text-sm font-medium ${tab === "owner" ? "bg-[#1A73E8] text-white shadow-md" : "text-slate-400"}`}><Settings2 className="w-4 h-4" />Business Owner Experience</button></div></div></div>
    {tab === "customer" ? <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-center"><div className="lg:col-span-6 space-y-6"><div><span className="text-xs font-semibold text-blue-400 uppercase tracking-wider">The 30-Second Customer Flow</span><h3 className="repo-serif text-2xl text-white mt-2">Zero blank-page friction. Complete customer autonomy.</h3><p className="text-slate-300 text-sm leading-relaxed mt-2">Most satisfied customers intend to leave a review, but get stuck wondering what to write. 5-Star.AI removes the friction without taking away their voice.</p></div><div className="space-y-4">{([["Open a QR Campaign Link","Customers scan a table tent QR or click a campaign link. No app download required.",QrCode],["Rate & Tap Key Highlights","Customers pick their star rating and select 2–3 highlights about what stood out.",Star],["Thoughtful AI Drafting Aid","5-Star.AI shapes chosen highlights into a coherent, editable draft matching their selected tone.",Sparkles],["Customer Retains Full Control","The customer edits any words, copies the text, and chooses whether to proceed to Google Reviews. Nothing is ever posted automatically.",Eye]] as const).map(([title, desc, Icon], i) => { const I = Icon; return <div key={String(title)} className={`p-4 rounded-xl border flex items-start gap-3.5 ${i === 3 ? "bg-blue-950/20 border-[#2563EB]/40" : "bg-[#0D1322] border-[#1E293B]"}`}><div className="p-2 rounded-lg bg-blue-500/10 text-blue-400 shrink-0"><I className="w-5 h-5" /></div><div><h4 className="text-sm font-semibold text-white">{i + 1}. {title}</h4><p className="text-xs text-slate-300 mt-0.5 leading-relaxed">{desc}</p></div></div>; })}</div></div><div className="lg:col-span-6"><Panel className="max-w-md mx-auto bg-[#070A13] border-2 p-5 shadow-2xl"><div className="flex items-center justify-between pb-3 border-b border-[#1A233A] mb-4"><div className="flex items-center gap-2"><BrandIcon size={24} /><span className="text-xs font-semibold text-white">Kite & Bay Bistro (Demo)</span></div><span className="text-[10px] text-slate-400 font-mono">Illustrative Customer View</span></div><div className="space-y-4"><div className="text-center py-2"><p className="text-xs text-slate-300">How was your visit today?</p><div className="flex justify-center gap-2 mt-2">{[1,2,3,4,5].map((s) => <div key={s} className="w-9 h-9 rounded-lg bg-[#11182A] border border-amber-500/30 flex items-center justify-center text-amber-400"><Star className="w-5 h-5 fill-amber-400" /></div>)}</div></div><div><label className="text-[11px] text-slate-400 block mb-1.5">What made your experience great?</label><div className="flex flex-wrap gap-1.5"><span className="px-2.5 py-1 text-xs rounded-md bg-blue-600/20 text-blue-300 border border-blue-500/40">Fresh seasonal menu</span><span className="px-2.5 py-1 text-xs rounded-md bg-blue-600/20 text-blue-300 border border-blue-500/40">Attentive hospitality</span></div></div><div className="p-3.5 rounded-xl bg-[#11182A] border border-[#22304C]"><div className="text-[11px] text-blue-400 font-medium flex items-center gap-1"><Sparkles className="w-3 h-3 text-amber-400" />Suggested Draft (Editable)</div><textarea readOnly rows={3} data-testid="textarea-product-sample" className="w-full mt-2 bg-[#0A0F1D] text-xs text-slate-200 p-2.5 rounded-lg border border-[#1E293B] resize-none" value="We had a fantastic evening at Kite & Bay Bistro! The seasonal menu was wonderful and the staff made sure our table had everything we needed." /></div><div className="grid grid-cols-2 gap-2"><button onClick={copy} data-testid="button-product-copy-draft" className="py-2.5 px-3 text-xs rounded-lg bg-[#162035] text-slate-200 border border-[#263352] flex items-center justify-center gap-1.5">{copied ? <><Check className="w-3.5 h-3.5 text-emerald-400" />Copied</> : <><Copy className="w-3.5 h-3.5" />Copy Wording</>}</button><button onClick={() => document.getElementById("demo-generator")?.scrollIntoView({ behavior: "smooth" })} data-testid="button-product-continue-demo" className="py-2.5 px-3 text-xs font-semibold rounded-lg bg-[#1A73E8] text-white flex items-center justify-center gap-1.5">Continue to demo<ExternalLink className="w-3.5 h-3.5" /></button></div><p className="text-[10px] text-center text-slate-400">Sample preview — customers review and choose what to publish themselves.</p></div></Panel></div></div> : <OwnerPreview />}</div></section>;
};

const OwnerPreview: FC = () => <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-center"><div className="lg:col-span-6 space-y-6"><div><span className="text-xs font-semibold text-blue-400 uppercase tracking-wider">The Business Command Center</span><h3 className="repo-serif text-2xl text-white mt-2">Protect your brand. Respond with clarity and speed.</h3><p className="text-slate-300 text-sm leading-relaxed mt-2">Oversee customer sentiment in one unified workspace. Turn constructive feedback into service improvements and draft thoughtful review responses without stress.</p></div><div className="space-y-4">{([["Effortless Campaign Deployment","Create QR campaign links for each location and place them where customers can find them.",QrCode],["Private Constructive Feedback Inbox","For 1–2 star ratings, an optional dismissible private-feedback prompt gives managers another way to listen. Customers can skip it and continue with a public draft.",Inbox],["Thoughtful Review-Reply Drafting","Draft gracious, tailored replies in your brand tone for an owner to review and approve.",MessageCircle],["Location Health & Sentiment Tracking","Monitor review velocity and recurring positive keywords without artificial guarantees.",BarChart3]] as const).map(([title, desc, Icon]) => { const I = Icon; return <div key={String(title)} className="p-4 rounded-xl bg-[#0D1322] border border-[#1E293B] flex items-start gap-3.5"><div className="p-2 rounded-lg bg-blue-500/10 text-blue-400"><I className="w-5 h-5" /></div><div><h4 className="text-sm font-semibold text-white">{title}</h4><p className="text-xs text-slate-300 mt-0.5 leading-relaxed">{desc}</p></div></div>; })}</div></div><div className="lg:col-span-6"><Panel className="p-5 shadow-2xl space-y-4"><div className="flex items-center justify-between pb-3 border-b border-[#1E293B]"><div><h4 className="text-sm font-semibold text-white">Management Console</h4><p className="text-[11px] text-slate-400">Downtown Bistro · Illustrative dashboard</p></div><span className="text-[10px] font-mono text-emerald-400 bg-emerald-950/60 border border-emerald-800/40 px-2 py-0.5 rounded">Demo State</span></div><div className="p-3.5 rounded-xl bg-amber-950/20 border border-amber-900/40 space-y-2"><span className="text-xs font-semibold text-amber-300 flex items-center gap-1.5"><Inbox className="w-4 h-4" />Private Constructive Feedback</span><p className="text-xs text-slate-300 leading-relaxed">“We loved the dessert, but the main courses took almost 40 minutes to arrive. Would appreciate an update during rush hours.”</p><button data-testid="button-owner-demo-feedback" onClick={() => void navigator.clipboard?.writeText("Illustrative private feedback note")} className="text-xs font-medium text-amber-300 bg-amber-900/40 px-2.5 py-1 rounded border border-amber-800">Copy illustrative note</button></div><div className="p-3.5 rounded-xl bg-[#11182A] border border-[#1E293B] space-y-2.5"><span className="text-xs font-semibold text-blue-400 flex items-center gap-1.5"><MessageCircle className="w-4 h-4" />Google Review Reply Assistant</span><p className="text-xs text-slate-200 p-2 rounded-lg bg-[#0A0F1D] border border-[#162035] italic">“The staff was so accommodating with our dietary restrictions. Excellent experience!”</p><p className="text-xs text-slate-200 p-2 rounded-lg bg-[#162035]/60 border border-[#22304C]">“Thank you so much! Our kitchen team takes allergies and dietary preferences very seriously.”</p><button data-testid="button-owner-copy-reply" onClick={() => void navigator.clipboard?.writeText("Illustrative owner reply")} className="text-xs px-3 py-1.5 rounded bg-blue-600 text-white font-medium">AI Reply</button></div><div className="text-[10px] text-slate-500 text-center font-mono">Sample data — not customer results. Business owners review final replies.</div></Panel></div></div>;

const defaultOwnerReview =
  "We visited on Friday night. The food was sensational, but drinks took nearly 25 minutes.";

function createOwnerReply(review: string, businessName: string) {
  const waitMinutes = review.match(/\b(\d+)\s*minutes?\b/i)?.[1];
  const qualifier = /\bnearly\b/i.test(review)
    ? "nearly "
    : /\balmost\b/i.test(review)
      ? "almost "
      : "";
  const mentionsDrinks = /\bdrinks?\b/i.test(review);
  const enjoyedFood =
    /\b(?:food|meal)\b/i.test(review) &&
    /\b(?:sensational|delicious|excellent|great|wonderful|fantastic)\b/i.test(
      review,
    );

  if (mentionsDrinks && waitMinutes) {
    return `Thank you for visiting ${businessName}. ${
      enjoyedFood ? "We're glad you enjoyed the food, and " : ""
    }we're sorry your drinks took ${qualifier}${waitMinutes} minutes. That's longer than it should be. We'll review our drink service with the team so we can improve. We appreciate you letting us know and hope to welcome you back.`;
  }

  if (/\b(?:wait|waited|late|delay|delayed|slow|took)\b/i.test(review)) {
    return `Thank you for visiting ${businessName}. We're sorry your wait was longer than expected and that we didn't keep you informed. That's not the experience we want. We'll review this with our team and work to improve. We appreciate you letting us know.`;
  }

  return `Thank you for sharing your experience at ${businessName}. We appreciate your feedback and will share it with our team. We hope to welcome you back.`;
}

export const ReviewGeneratorDemo: FC = () => {
  const fieldId = useId();
  const businesses = [
    {
      id: "cedar",
      name: "Cedar & Stone Artisan Kitchen",
      details: "Celebrated our anniversary; server Sarah made our evening unforgettable.",
      highlights: ["Wood-fired crust", "Attentive hospitality", "Cozy patio garden", "Prompt seating"],
      ownerReview: defaultOwnerReview,
    },
    {
      id: "apex",
      name: "Apex Physical Therapy & Wellness",
      details: "Post-knee surgery rehabilitation program with Dr. Vance.",
      highlights: ["Knowledgeable therapists", "Punctual appointments", "Clear home exercise plan"],
      ownerReview:
        "My appointment started nearly 25 minutes late, and no one let me know what was happening. The therapist was excellent.",
    },
  ];
  const [mode, setMode] = useState<"customer" | "business">("customer");
  const [business, setBusiness] = useState(businesses[0]);
  const [rating, setRating] = useState(5);
  const [highlights, setHighlights] = useState(businesses[0].highlights.slice(0, 2));
  const [tone, setTone] = useState("Warm");
  const [details, setDetails] = useState(businesses[0].details);
  const [customerDraft, setCustomerDraft] = useState(
    "We had such a lovely visit to Cedar & Stone Artisan Kitchen. Celebrating our anniversary made the thoughtful hospitality especially memorable. Thank you for a truly warm experience!",
  );
  const [ownerReview, setOwnerReview] = useState(businesses[0].ownerReview);
  const [ownerReply, setOwnerReply] = useState(() =>
    createOwnerReply(businesses[0].ownerReview, businesses[0].name),
  );
  const [copied, setCopied] = useState(false);
  const [postNotice, setPostNotice] = useState("");
  const [handoff, setHandoff] = useState(false);
  const draft = mode === "customer" ? customerDraft : ownerReply;

  const updateDraft = (value: string) => {
    if (mode === "customer") {
      setCustomerDraft(value);
      return;
    }
    setOwnerReply(value);
    setPostNotice("");
  };

  const generate = () => {
    if (mode === "business") {
      setOwnerReply(createOwnerReply(ownerReview, business.name));
      setPostNotice("");
      return;
    }
    setCustomerDraft(`We had a ${tone.toLowerCase()} experience at ${business.name}. ${details} The ${highlights.join(" and ").toLowerCase()} stood out to us. Thank you for a memorable visit!`);
  };

  const copy = () => {
    void navigator.clipboard?.writeText(draft);
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1800);
  };

  const postReply = () => {
    setPostNotice("Demo only — this reply was not posted to Google.");
  };
  return <section id="demo-generator" className="py-20 lg:py-28 bg-[#070A13] relative overflow-hidden"><div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 relative z-10"><div className="max-w-3xl mx-auto text-center space-y-4 mb-10"><div className="inline-flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-blue-400"><Sparkles className="w-3.5 h-3.5 text-amber-400" />Interactive illustrative prototype</div><h2 className="repo-serif text-3xl sm:text-5xl text-[#F8FAFC]">Try the AI Review Generator</h2><p className="text-base sm:text-lg text-slate-300 leading-relaxed">Test the drafting engine firsthand. Everything here is local, editable, and never posts to Google.</p><span data-testid="text-demo-disclaimer" className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-mono text-amber-300 bg-amber-950/40 border border-amber-800/40"><Info className="w-3.5 h-3.5" />Sample data — not customer results. Fictional businesses for demo only.</span><div className="pt-3 flex justify-center"><div className="p-1 bg-[#11182A] border border-[#1E293B] rounded-xl inline-flex"><button onClick={() => setMode("customer")} data-testid="button-demo-customer-mode" className={`px-5 py-2 rounded-lg text-xs sm:text-sm font-medium ${mode === "customer" ? "bg-[#1A73E8] text-white" : "text-slate-400"}`}>Customer Review Mode</button><button onClick={() => setMode("business")} data-testid="button-demo-business-mode" className={`px-5 py-2 rounded-lg text-xs sm:text-sm font-medium ${mode === "business" ? "bg-[#1A73E8] text-white" : "text-slate-400"}`}>Business Owner Reply Mode</button></div></div></div>
      <Panel className="max-w-5xl mx-auto overflow-hidden">
        <div className="px-5 py-3.5 bg-[#11182A] border-b border-[#1E293B] flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <BrandIcon size={26} />
            <div>
              <span className="text-xs font-semibold text-white block">
                {mode === "customer" ? "Customer Review Assistant" : "Owner Response Desk"}
              </span>
              <span className="text-[11px] text-slate-400">Illustrative local demo state</span>
            </div>
          </div>
          <label htmlFor={`${fieldId}-business`} className="sr-only">Demo business</label>
          <select
            id={`${fieldId}-business`}
            value={business.id}
            data-testid="select-demo-business"
            onChange={(e) => {
              const next = businesses.find((item) => item.id === e.target.value) ?? businesses[0];
              setBusiness(next);
              setHighlights(next.highlights.slice(0, 2));
              setDetails(next.details);
              setOwnerReview(next.ownerReview);
              setOwnerReply(createOwnerReply(next.ownerReview, next.name));
              setPostNotice("");
            }}
            className="bg-[#0A0F1D] text-slate-200 border border-[#22304C] rounded-lg px-2.5 py-1.5 text-xs"
          >
            <option value="cedar">Cedar & Stone (fictional)</option>
            <option value="apex">Apex Wellness (fictional)</option>
          </select>
        </div>

        <div className="p-6 sm:p-8 grid grid-cols-1 lg:grid-cols-12 gap-8">
          <div className="lg:col-span-6 space-y-6">
            {mode === "customer" ? (
              <>
                <div>
                  <label className="text-xs font-semibold uppercase tracking-wider text-slate-300 block">
                    1. Select Your Rating
                  </label>
                  <div className="flex items-center gap-2 mt-2">
                    <div className="flex gap-1.5 p-2 rounded-xl bg-[#090D18] border border-[#1E293B]">
                      {[1, 2, 3, 4, 5].map((s) => (
                        <button
                          key={s}
                          type="button"
                          onClick={() => setRating(s)}
                          data-testid={`button-demo-rating-${s}`}
                          aria-label={`Rate ${s} out of 5 stars`}
                          className="p-1"
                        >
                          <Star
                            className={`w-6 h-6 ${rating >= s ? "fill-amber-400 text-amber-400" : "text-slate-600"}`}
                          />
                        </button>
                      ))}
                    </div>
                    <span className="text-xs text-slate-400">
                      {rating === 5 ? "Exceptional example" : "Illustrative public-draft example"}
                    </span>
                  </div>
                </div>

                <div>
                  <label className="text-xs font-semibold uppercase tracking-wider text-slate-300 block">
                    2. Key Experience Highlights
                  </label>
                  <div className="flex flex-wrap gap-2 mt-2">
                    {business.highlights.map((highlight) => {
                      const selected = highlights.includes(highlight);
                      return (
                        <button
                          key={highlight}
                          onClick={() =>
                            setHighlights(
                              selected
                                ? highlights.filter((item) => item !== highlight)
                                : [...highlights, highlight],
                            )
                          }
                          data-testid={`button-demo-highlight-${highlight.toLowerCase().replaceAll(" ", "-")}`}
                          aria-pressed={selected}
                          className={`text-xs px-3 py-1.5 rounded-lg border ${selected ? "bg-blue-600/20 text-blue-300 border-blue-500/60" : "bg-[#11182A] text-slate-400 border-[#1E293B]"}`}
                        >
                          {selected ? "Selected · " : "Choose · "}
                          {highlight}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div>
                  <label className="text-xs font-semibold uppercase tracking-wider text-slate-300 block">
                    3. Draft Tone
                  </label>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 mt-2">
                    {["Warm", "Enthusiastic", "Short & Direct", "Detailed"].map((option) => (
                      <button
                        key={option}
                        onClick={() => setTone(option)}
                        data-testid={`button-demo-tone-${option.toLowerCase().replaceAll(" ", "-")}`}
                        className={`py-2 px-2.5 rounded-lg text-xs border ${tone === option ? "bg-amber-500/15 text-amber-300 border-amber-500/50" : "bg-[#11182A] text-slate-400 border-[#1E293B]"}`}
                      >
                        {option}
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <label htmlFor={`${fieldId}-details`} className="text-xs font-medium text-slate-300 block">
                    Optional Visit Details
                  </label>
                  <input
                    id={`${fieldId}-details`}
                    value={details}
                    onChange={(e) => setDetails(e.target.value)}
                    data-testid="input-demo-visit-details"
                    className="w-full mt-1 bg-[#090D18] text-xs text-slate-200 border border-[#1E293B] rounded-lg px-3 py-2"
                  />
                </div>
              </>
            ) : (
              <div>
                <label htmlFor={`${fieldId}-review`} className="text-xs font-semibold uppercase tracking-wider text-slate-300 block">
                  Customer Review to Answer
                </label>
                <textarea
                  id={`${fieldId}-review`}
                  rows={5}
                  value={ownerReview}
                  onChange={(e) => {
                    setOwnerReview(e.target.value);
                    setPostNotice("");
                  }}
                  data-testid="textarea-demo-owner-review"
                  className="w-full mt-2 bg-[#090D18] text-xs text-slate-200 border border-[#1E293B] rounded-lg p-3 resize-none"
                />
                <p className="text-xs text-slate-500 mt-2">
                  Use this illustrative workspace to explore reply drafting.
                </p>
              </div>
            )}

            <button
              onClick={generate}
              data-testid="button-demo-generate"
              className="flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#1A73E8] text-white text-xs font-semibold"
            >
              <Sparkles className="w-4 h-4 text-amber-300" />
              {mode === "customer" ? "Generate Customer Draft" : "Draft Owner Reply"}
            </button>
          </div>

          <div className="lg:col-span-6">
            <div className="min-h-[340px] rounded-xl bg-[#090D18] border border-[#1E293B] p-4 sm:p-5 flex flex-col">
              <div className="flex items-center justify-between pb-3 border-b border-[#1A233A]">
                <label htmlFor={`${fieldId}-draft`} className="text-xs font-semibold text-white flex items-center gap-2">
                  <Sparkles className="w-4 h-4 text-amber-400" />
                  {mode === "customer" ? "Customer Draft (Fully Editable)" : "Suggested Business Reply"}
                </label>
                <span className="text-[10px] text-emerald-400 bg-emerald-950/60 border border-emerald-800/40 px-2 py-0.5 rounded">
                  Ready to edit
                </span>
              </div>
              <textarea
                id={`${fieldId}-draft`}
                value={draft}
                onChange={(e) => updateDraft(e.target.value)}
                data-testid="textarea-demo-draft"
                rows={8}
                className="w-full flex-1 mt-4 bg-[#070A13] text-sm text-slate-100 p-3.5 rounded-lg border border-[#22304C] resize-none leading-relaxed"
              />
              <div className="flex items-center justify-between gap-3 pt-3 border-t border-[#1A233A] mt-3">
                <span className="text-[11px] text-slate-500">
                  {draft.length} characters · Edit any sentence
                </span>
                <div className="flex gap-2">
                  {mode === "customer" ? (
                    <button
                      onClick={copy}
                      data-testid="button-demo-copy"
                      className="inline-flex items-center gap-1.5 py-2 px-3.5 rounded-lg bg-[#162035] border border-[#263352] text-xs text-slate-200"
                    >
                      {copied ? (
                        <>
                          <Check className="w-3.5 h-3.5 text-emerald-400" />
                          Copied
                        </>
                      ) : (
                        <>
                          <Copy className="w-3.5 h-3.5" />
                          Copy Draft
                        </>
                      )}
                    </button>
                  ) : (
                    <button
                      onClick={postReply}
                      data-testid="button-demo-post-reply"
                      className="inline-flex items-center gap-1.5 py-2 px-3.5 rounded-lg bg-[#1A73E8] text-xs font-semibold text-white"
                    >
                      <Send className="w-3.5 h-3.5" aria-hidden="true" />
                      Post Reply
                    </button>
                  )}
                  {mode === "customer" && (
                    <button
                      onClick={() => setHandoff(true)}
                      data-testid="button-demo-continue-google"
                      className="inline-flex items-center gap-1.5 py-2 px-4 rounded-lg bg-[#1A73E8] text-xs font-semibold text-white"
                    >
                      Continue to Google
                      <ExternalLink className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </div>
              {postNotice && (
                <p
                  className="mt-3 text-[11px] text-amber-300"
                  role="status"
                  data-testid="text-demo-post-notice"
                >
                  {postNotice}
                </p>
              )}
            </div>
          </div>
        </div>

        <div className="px-6 py-3 bg-[#0A0F1D] border-t border-[#1E293B] flex flex-col sm:flex-row items-center justify-between gap-2 text-[11px] text-slate-400">
          <span>Illustrative frontend prototype — no reviews or replies are posted.</span>
          <span className="font-mono text-[10px] text-slate-500">
            {mode === "customer" ? "Customer makes the final submission" : "Owner controls the final reply"}
          </span>
        </div>
      </Panel>
      {handoff && (
        <ModalSurface
          label="How Google Handoff Works"
          onClose={() => setHandoff(false)}
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm"
        >
          <div className="max-w-md w-full rounded-2xl bg-[#0D1322] border border-[#263352] p-6 shadow-2xl space-y-4">
            <div className="flex items-start justify-between">
              <div className="flex items-center gap-2.5">
                <BrandIcon size={32} />
                <h3 className="text-base font-semibold text-white">How Google Handoff Works</h3>
              </div>
              <button
                onClick={() => setHandoff(false)}
                data-testid="button-close-google-handoff"
                aria-label="Close dialog"
                className="text-slate-400 hover:text-white p-1"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="space-y-3 text-xs text-slate-300 leading-relaxed">
              <p>
                The live product helps a customer copy their editable draft and open the official
                Google review flow. This page is only a fictional demo.
              </p>
              <div className="p-3 rounded-xl bg-[#11182A] border border-[#1E293B]">
                <div className="font-semibold text-white flex items-center gap-1.5">
                  <CheckCircle2 className="w-4 h-4 text-emerald-400" />
                  Customer retains 100% control
                </div>
                <p className="text-slate-400 mt-1">
                  No review is posted or redirected from this illustrative prototype.
                </p>
              </div>
            </div>
            <div className="flex justify-end">
              <button
                onClick={() => setHandoff(false)}
                data-testid="button-dismiss-google-handoff"
                className="px-4 py-2 rounded-lg bg-[#1A73E8] text-xs font-semibold text-white"
              >
                Understood
              </button>
            </div>
          </div>
        </ModalSurface>
      )}
    </div>
  </section>;
};