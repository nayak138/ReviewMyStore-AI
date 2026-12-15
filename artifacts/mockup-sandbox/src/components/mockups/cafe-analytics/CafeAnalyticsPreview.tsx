import {
  Activity,
  BarChart3,
  Calendar,
  Clock3,
  Info,
  ShieldCheck,
  Table2,
} from "lucide-react";

const dailySeries = [
  { date: "2026-12-09", label: "9 Dec", coverage: "UNCOVERED", cafeOpens: null, featureOpens: null, googleReviewClicks: null },
  { date: "2026-12-10", label: "10 Dec", coverage: "UNCOVERED", cafeOpens: null, featureOpens: null, googleReviewClicks: null },
  { date: "2026-12-11", label: "11 Dec", coverage: "FULL", cafeOpens: 28, featureOpens: 21, googleReviewClicks: 3 },
  { date: "2026-12-12", label: "12 Dec", coverage: "FULL", cafeOpens: 36, featureOpens: 29, googleReviewClicks: 4 },
  { date: "2026-12-13", label: "13 Dec", coverage: "FULL", cafeOpens: 42, featureOpens: 34, googleReviewClicks: 5 },
  { date: "2026-12-14", label: "14 Dec", coverage: "FULL", cafeOpens: 39, featureOpens: 31, googleReviewClicks: 4 },
  { date: "2026-12-15", label: "15 Dec", coverage: "PARTIAL", cafeOpens: 21, featureOpens: 15, googleReviewClicks: 2 },
] as const;

const features = [
  { label: "Menu", enabled: true, opens: 54 },
  { label: "Surprise Me", enabled: true, opens: 26 },
  { label: "Wi-Fi", enabled: true, opens: 22 },
  { label: "Google Reviews", enabled: true, opens: 16 },
  { label: "Offers & Discounts", enabled: true, opens: 12 },
  { label: "Games", enabled: false, opens: 0 },
];

export default function CafeAnalyticsPreview() {
  const maxVal = 42;
  const maxFeature = 54;

  return (
    <main className="min-h-screen bg-[#f4f3ec] p-4 text-[#263b3a] sm:p-7">
      <div className="mx-auto max-w-5xl">
        <section className="rounded-2xl border border-[#dce2d9] bg-[#fbfaf5] p-5 sm:p-7">
          <header className="flex flex-col justify-between gap-4 border-b border-[#e6ebe3] pb-5 md:flex-row md:items-start">
            <div className="min-w-0">
              <p className="mb-1 flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-[.17em] text-[#7e9086]">
                <BarChart3 className="h-3.5 w-3.5 text-[#527a70]" /> Cafe analytics · Saffron Courtyard
              </p>
              <h1 className="font-serif text-2xl font-medium text-[#263b3a] sm:text-3xl">
                Guest activity
              </h1>
              <p className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[#6f8178]">
                <span className="inline-flex items-center gap-1">
                  <Clock3 className="h-3.5 w-3.5" /> Asia/Kolkata
                </span>
                <span>Updated 15 Dec, 3:30 pm</span>
                <span>Retained up to 365 days</span>
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2.5">
              <span className="rounded-full bg-[#e5f0e7] px-3 py-1 text-[10px] font-bold uppercase tracking-[.12em] text-[#35634b]">
                Collecting
              </span>
              <span className="rounded-lg border border-[#cbd8cd] bg-[#fbfaf5] px-3 py-1.5 text-xs font-semibold text-[#36564e]">
                Pause collection
              </span>
            </div>
          </header>

          <div className="mt-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="rounded-full bg-[#36564e] px-3.5 py-1.5 text-xs font-semibold text-[#fbfaf5]">7 days</span>
              <span className="rounded-full border border-[#dce2d9] bg-[#f6f7f1] px-3.5 py-1.5 text-xs font-semibold text-[#586e65]">30 days</span>
              <span className="rounded-full border border-[#dce2d9] bg-[#f6f7f1] px-3.5 py-1.5 text-xs font-semibold text-[#586e65]">90 days</span>
              <span className="inline-flex items-center gap-1 rounded-full border border-[#dce2d9] bg-[#f6f7f1] px-3.5 py-1.5 text-xs font-semibold text-[#586e65]">
                <Calendar className="h-3.5 w-3.5" /> Custom
              </span>
            </div>
            <span className="inline-flex w-fit items-center gap-1.5 rounded-lg border border-[#dce2d9] bg-[#f6f7f1] px-3 py-1.5 text-xs font-semibold text-[#36564e]">
              <Table2 className="h-3.5 w-3.5" /> Daily table shown
            </span>
          </div>

          <div className="mt-4 flex items-start gap-2.5 rounded-xl border border-[#e7d8be] bg-[#faf3e6] px-3.5 py-2.5 text-xs leading-5 text-[#7c592c]">
            <Info className="mt-0.5 h-4 w-4 shrink-0" />
            <p className="font-medium">
              Partial coverage: 4 full, 1 partial, 2 not collected. Uncovered days are not counted as zero.
            </p>
          </div>

          <div className="mt-5 grid grid-cols-2 gap-3 lg:grid-cols-4">
            {[
              { label: "Cafe opens", value: "166", note: "Published page loads" },
              { label: "Feature opens", value: "130", note: "Across all 6 Cafe utilities" },
              { label: "Review drafts", value: "24", note: "AI drafts prepared" },
              { label: "Google review clicks", value: "18", note: "Link clicks, not submitted reviews" },
            ].map((kpi) => (
              <div key={kpi.label} className="rounded-xl border border-[#e0e6dd] bg-[#f7f8f2] p-4">
                <p className="text-[11px] font-semibold uppercase tracking-[.12em] text-[#75877e]">{kpi.label}</p>
                <p className="mt-2 font-serif text-3xl font-medium text-[#263b3a]">{kpi.value}</p>
                <p className="mt-1 text-[11px] text-[#7c8d84]">{kpi.note}</p>
              </div>
            ))}
          </div>

          <div className="mt-5 grid gap-5 lg:grid-cols-[minmax(0,1.35fr)_minmax(260px,.65fr)]">
            <div className="min-w-0 rounded-xl border border-[#e0e6dd] bg-[#fffefa] p-4 sm:p-5">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h2 className="text-sm font-semibold text-[#263b3a]">Daily guest activity</h2>
                  <p className="text-xs text-[#7c8d84]">9 Dec – 15 Dec (7 days)</p>
                </div>
                <Activity className="h-4 w-4 text-[#7b9085]" />
              </div>
              <div className="mt-4 flex flex-wrap items-center gap-4 text-[11px] text-[#6a7c73]">
                <span className="inline-flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-sm bg-[#36564e]" /> Cafe opens</span>
                <span className="inline-flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-sm bg-[#8aa99b]" /> Feature opens</span>
                <span className="inline-flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-sm border border-dashed border-[#b9c4ba] bg-[#f0f2ec]" /> Not collected</span>
              </div>
              <div className="mt-3 flex h-36 items-end gap-2 border-b border-[#e3e8df] px-1 pt-2">
                {dailySeries.map((point) => (
                  <div key={point.date} className="flex h-full flex-1 flex-col items-center justify-end">
                    {point.coverage === "UNCOVERED" ? (
                      <div className="h-10 w-full max-w-[26px] rounded-t border border-dashed border-[#c5cfc6] bg-[#f1f3ee]" />
                    ) : (
                      <div className="flex h-full w-full max-w-[28px] items-end justify-center gap-0.5">
                        <div className="w-1/2 rounded-t bg-[#36564e]" style={{ height: `${Math.round(((point.cafeOpens ?? 0) / maxVal) * 100)}%` }} />
                        <div className="w-1/2 rounded-t bg-[#8aa99b]" style={{ height: `${Math.round(((point.featureOpens ?? 0) / maxVal) * 100)}%` }} />
                      </div>
                    )}
                  </div>
                ))}
              </div>
              <div className="mt-1.5 flex gap-2 px-1 text-[10px] text-[#7c8d84]">
                {dailySeries.map((point) => (
                  <div key={point.date} className="flex-1 truncate text-center">{point.label}</div>
                ))}
              </div>
            </div>

            <div className="min-w-0 rounded-xl border border-[#e0e6dd] bg-[#fffefa] p-4 sm:p-5">
              <h2 className="text-sm font-semibold text-[#263b3a]">Feature opens</h2>
              <p className="text-xs text-[#7c8d84]">Utility opens in selected period</p>
              <ul className="mt-4 space-y-3">
                {features.map((item) => (
                  <li key={item.label}>
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="flex items-center gap-1.5 font-medium text-[#304842]">
                        {item.label}
                        {!item.enabled && <span className="rounded bg-[#ecefe9] px-1.5 py-0.5 text-[10px] text-[#788880]">Off</span>}
                      </span>
                      <span className="font-semibold text-[#263b3a]">{item.opens}</span>
                    </div>
                    <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-[#edf1ea]">
                      <div className="h-full rounded-full bg-[#527a70]" style={{ width: `${Math.round((item.opens / maxFeature) * 100)}%` }} />
                    </div>
                  </li>
                ))}
              </ul>
            </div>
          </div>

          <div className="mt-5 rounded-xl border border-[#e0e6dd] bg-[#fffefa] p-4 sm:p-5">
            <h2 className="text-sm font-semibold text-[#263b3a]">Operational details</h2>
            <p className="text-xs text-[#7c8d84]">Confirmed aggregate interactions across Cafe utilities. Counts are server-recorded totals, not unique guests.</p>
            <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
              {[
                { label: "Menu item views", value: "84", note: "Dish detail opens" },
                { label: "Surprise Me results", value: "21", note: "Spreads suggested" },
                { label: "Wi-Fi copies", value: "19", note: "Confirmed clipboard copies" },
                { label: "Games started / done", value: "0 / 0", note: "TTT 0 · Memory 0" },
                { label: "Drafts copied", value: "14", note: "Confirmed draft copies" },
                { label: "Offer details viewed", value: "9", note: "Detail views, not redemptions" },
              ].map((m) => (
                <div key={m.label} className="rounded-lg border border-[#e8ece4] bg-[#f8f9f4] p-3">
                  <p className="text-[11px] font-medium text-[#667870]">{m.label}</p>
                  <p className="mt-1.5 text-xl font-semibold text-[#263b3a]">{m.value}</p>
                  <p className="mt-1 text-[10px] leading-4 text-[#83938b]">{m.note}</p>
                </div>
              ))}
            </div>
          </div>

          <footer className="mt-4 flex items-center gap-2 text-[11px] text-[#7c8d84]">
            <ShieldCheck className="h-3.5 w-3.5 shrink-0 text-[#527a70]" />
            <span>Privacy-first aggregate counters only: no guest identifiers, IP addresses, raw review notes, or Wi-Fi credentials are stored.</span>
          </footer>
        </section>
      </div>
    </main>
  );
}
