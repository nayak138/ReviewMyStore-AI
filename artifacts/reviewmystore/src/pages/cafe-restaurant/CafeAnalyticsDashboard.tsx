import { useMemo, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import {
  Activity,
  BarChart3,
  Calendar,
  CheckCircle2,
  Clock3,
  Info,
  LoaderCircle,
  ShieldCheck,
  Table2,
} from "lucide-react";
import {
  getGetCafeRestaurantAnalyticsQueryKey,
  useGetCafeRestaurantAnalytics,
  useUpdateCafeRestaurantAnalyticsSettings,
  type CafeAnalyticsCoverageStatus,
  type CafeAnalyticsDailyPoint,
} from "@workspace/api-client-react";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { useToast } from "@/hooks/use-toast";

type PresetRange = 7 | 30 | 90;

function formatShortDate(isoDate: string): string {
  const parts = isoDate.split("-");
  if (parts.length !== 3) return isoDate;
  const date = new Date(Date.UTC(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2])));
  return new Intl.DateTimeFormat("en-IN", {
    day: "numeric",
    month: "short",
    timeZone: "UTC",
  }).format(date);
}

function formatUpdatedAt(iso: string | null, timeZone: string): string {
  if (!iso) return "No activity recorded yet";
  try {
    return `Updated ${new Intl.DateTimeFormat("en-IN", {
      day: "numeric",
      month: "short",
      hour: "numeric",
      minute: "2-digit",
      timeZone,
    }).format(new Date(iso))}`;
  } catch {
    return "Updated recently";
  }
}

function coverageBadge(status: CafeAnalyticsCoverageStatus) {
  if (status === "FULL") {
    return {
      label: "Full",
      className: "bg-[#e5f0e7] text-[#35634b]",
    };
  }
  if (status === "PARTIAL") {
    return {
      label: "Partial",
      className: "bg-[#f6ead7] text-[#8a6133]",
    };
  }
  return {
    label: "Not collected",
    className: "bg-[#ecefe9] text-[#6d7d75]",
  };
}

function DailyActivityChart({ series }: { series: CafeAnalyticsDailyPoint[] }) {
  const maxVal = useMemo(() => {
    let max = 0;
    for (const point of series) {
      if (point.cafeOpens !== null && point.cafeOpens > max) max = point.cafeOpens;
      if (point.featureOpens !== null && point.featureOpens > max) max = point.featureOpens;
    }
    return Math.max(max, 4);
  }, [series]);

  if (series.length === 0) return null;

  const showEvery = series.length <= 10 ? 1 : series.length <= 31 ? 5 : 14;

  return (
    <div className="mt-4" data-testid="chart-cafe-daily-activity">
      <div className="flex flex-wrap items-center gap-4 text-[11px] text-[#6a7c73]">
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-sm bg-[#36564e]" /> Cafe opens
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-sm bg-[#8aa99b]" /> Feature opens
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-sm border border-dashed border-[#b9c4ba] bg-[#f0f2ec]" /> Not collected
        </span>
      </div>

      <div className="mt-3 overflow-x-auto pb-1">
        <div
          className="flex h-40 min-w-[280px] items-end gap-1.5 border-b border-[#e3e8df] px-1 pt-2"
          role="img"
          aria-label={`Daily guest activity across ${series.length} days`}
        >
          {series.map((point) => {
            const isUncovered = point.coverage === "UNCOVERED";
            const cafePct =
              point.cafeOpens !== null ? Math.round((point.cafeOpens / maxVal) * 100) : 0;
            const featurePct =
              point.featureOpens !== null ? Math.round((point.featureOpens / maxVal) * 100) : 0;

            return (
              <div
                key={point.date}
                className="flex h-full min-w-[14px] flex-1 flex-col items-center justify-end"
                title={
                  isUncovered
                    ? `${point.date}: Not collected`
                    : `${point.date} (${point.coverage.toLowerCase()}): ${point.cafeOpens ?? 0} Cafe opens, ${point.featureOpens ?? 0} feature opens`
                }
                data-testid={`bar-cafe-day-${point.date}`}
                data-coverage={point.coverage}
              >
                {isUncovered ? (
                  <div className="h-10 w-full max-w-[26px] rounded-t border border-dashed border-[#c5cfc6] bg-[#f1f3ee]" />
                ) : (
                  <div className="flex h-full w-full max-w-[28px] items-end justify-center gap-0.5">
                    <div
                      className="w-1/2 rounded-t bg-[#36564e] transition-all"
                      style={{ height: `${Math.max(cafePct, point.cafeOpens ? 6 : 2)}%` }}
                    />
                    <div
                      className="w-1/2 rounded-t bg-[#8aa99b] transition-all"
                      style={{ height: `${Math.max(featurePct, point.featureOpens ? 6 : 2)}%` }}
                    />
                  </div>
                )}
              </div>
            );
          })}
        </div>
        <div className="mt-1.5 flex min-w-[280px] gap-1.5 px-1 text-[10px] text-[#7c8d84]">
          {series.map((point, index) => (
            <div key={point.date} className="min-w-[14px] flex-1 truncate text-center">
              {index === 0 || index === series.length - 1 || index % showEvery === 0
                ? formatShortDate(point.date)
                : ""}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

export function CafeAnalyticsDashboard({
  profileId,
  canManage,
}: {
  profileId: string;
  canManage: boolean;
}) {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const [mode, setMode] = useState<"preset" | "custom">("preset");
  const [days, setDays] = useState<PresetRange>(7);
  const [customStart, setCustomStart] = useState("");
  const [customEnd, setCustomEnd] = useState("");
  const [appliedCustom, setAppliedCustom] = useState<{
    startDate: string;
    endDate: string;
  } | null>(null);
  const [customError, setCustomError] = useState<string | null>(null);
  const [showTable, setShowTable] = useState(false);

  const queryParams = useMemo(() => {
    if (mode === "custom" && appliedCustom) {
      return {
        profileId,
        startDate: appliedCustom.startDate,
        endDate: appliedCustom.endDate,
      };
    }
    return { profileId, days };
  }, [profileId, mode, days, appliedCustom]);

  const analyticsQuery = useGetCafeRestaurantAnalytics(queryParams, {
    query: {
      enabled: Boolean(profileId),
      queryKey: getGetCafeRestaurantAnalyticsQueryKey(queryParams),
    },
  });

  const updateSettings = useUpdateCafeRestaurantAnalyticsSettings({
    mutation: {
      onSuccess: (updated) => {
        queryClient.invalidateQueries({
          queryKey: getGetCafeRestaurantAnalyticsQueryKey(queryParams),
        });
        toast({
          title: updated.enabled ? "Guest analytics enabled" : "Guest analytics paused",
          description: updated.enabled
            ? "Daily aggregate counters will now be collected for this Cafe."
            : "New guest interactions will not be counted while paused.",
        });
      },
      onError: (error) => {
        toast({
          title: "Could not update analytics setting",
          description: error.message,
          variant: "destructive",
        });
      },
    },
  });

  const applyCustomRange = (event: React.FormEvent) => {
    event.preventDefault();
    setCustomError(null);
    if (!customStart || !customEnd) {
      setCustomError("Choose both a start date and an end date.");
      return;
    }
    if (customStart > customEnd) {
      setCustomError("Start date cannot be later than end date.");
      return;
    }
    const diffMs = Date.parse(`${customEnd}T00:00:00Z`) - Date.parse(`${customStart}T00:00:00Z`);
    const spanDays = Math.floor(diffMs / (24 * 60 * 60 * 1000)) + 1;
    if (spanDays > 90) {
      setCustomError("Choose a date range of 90 days or fewer.");
      return;
    }
    setMode("custom");
    setAppliedCustom({ startDate: customStart, endDate: customEnd });
  };

  if (analyticsQuery.isLoading) {
    return (
      <section
        id="cafe-analytics-section"
        className="mt-7 rounded-2xl border border-[#dce2d9] bg-[#fbfaf5] p-5 sm:p-7"
        aria-label="Loading Cafe guest analytics"
        data-testid="panel-cafe-analytics-loading"
      >
        <Skeleton className="h-7 w-48" />
        <div className="mt-5 grid grid-cols-2 gap-3 lg:grid-cols-4">
          {Array.from({ length: 4 }, (_, index) => (
            <Skeleton key={index} className="h-24 rounded-xl" />
          ))}
        </div>
        <Skeleton className="mt-5 h-48 w-full rounded-xl" />
      </section>
    );
  }

  if (analyticsQuery.isError || !analyticsQuery.data) {
    return (
      <section
        id="cafe-analytics-section"
        className="mt-7 rounded-2xl border border-[#e1c6bf] bg-[#fff9f5] p-6"
        role="alert"
        data-testid="panel-cafe-analytics-error"
      >
        <h2 className="text-base font-semibold text-[#263b3a]">Guest analytics could not be loaded</h2>
        <p className="mt-1 text-sm text-[#705d56]">
          Please try again in a moment. Guest pages remain unaffected.
        </p>
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="mt-4"
          onClick={() => analyticsQuery.refetch()}
          data-testid="button-retry-cafe-analytics"
        >
          Try again
        </Button>
      </section>
    );
  }

  const data = analyticsQuery.data;
  const editable = canManage && data.canManage;
  const maxFeatureOpens = Math.max(
    1,
    ...data.featureBreakdown.map((item) => item.opens),
  );

  const coverageTone =
    data.coverage.status === "FULL"
      ? "border-[#cfe0d3] bg-[#edf5ee] text-[#325b46]"
      : data.coverage.status === "PARTIAL"
        ? "border-[#e7d8be] bg-[#faf3e6] text-[#7c592c]"
        : "border-[#dce2d9] bg-[#f4f5ef] text-[#5e7168]";

  const coverageMessage =
    data.coverage.status === "FULL"
      ? `Full coverage across all ${data.range.days} days (${formatShortDate(data.range.startDate)} – ${formatShortDate(data.range.endDate)}).`
      : data.coverage.status === "PARTIAL"
        ? `Partial coverage: ${data.coverage.fullDays} full, ${data.coverage.partialDays} partial, ${data.coverage.uncoveredDays} not collected. Uncovered days are not counted as zero.`
        : "Analytics was not active during this date range. Missing days are shown as Not collected, never as zero.";

  return (
    <section
      id="cafe-analytics-section"
      className="mt-7 rounded-2xl border border-[#dce2d9] bg-[#fbfaf5] p-5 sm:p-7"
      aria-labelledby="cafe-analytics-heading"
      data-testid="panel-cafe-analytics"
    >
      <header className="flex flex-col justify-between gap-4 border-b border-[#e6ebe3] pb-5 md:flex-row md:items-start">
        <div className="min-w-0">
          <p className="mb-1 flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-[.17em] text-[#7e9086]">
            <BarChart3 className="h-3.5 w-3.5 text-[#527a70]" /> Cafe analytics
          </p>
          <h2 id="cafe-analytics-heading" className="cafe-display text-2xl font-medium text-[#263b3a] sm:text-3xl">
            Guest activity
          </h2>
          <p className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[#6f8178]">
            <span className="inline-flex items-center gap-1" data-testid="text-cafe-analytics-timezone">
              <Clock3 className="h-3.5 w-3.5" /> {data.timeZone}
            </span>
            <span data-testid="text-cafe-analytics-updated">
              {formatUpdatedAt(data.coverage.lastUpdatedAt, data.timeZone)}
            </span>
            <span>Retained up to {data.retentionDays} days</span>
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <span
            className={`rounded-full px-3 py-1 text-[10px] font-bold uppercase tracking-[.12em] ${
              data.enabled
                ? "bg-[#e5f0e7] text-[#35634b]"
                : "bg-[#ecefe9] text-[#6d7d75]"
            }`}
            data-testid="status-cafe-analytics-enabled"
          >
            {data.enabled ? "Collecting" : "Paused"}
          </span>
          {editable ? (
            <Button
              type="button"
              size="sm"
              variant={data.enabled ? "outline" : "default"}
              disabled={updateSettings.isPending}
              onClick={() =>
                updateSettings.mutate({
                  profileId,
                  data: { enabled: !data.enabled },
                })
              }
              className={
                data.enabled
                  ? "border-[#cbd8cd] text-[#36564e] hover:bg-[#edf3e9]"
                  : "bg-[#36564e] text-[#fbfaf5] hover:bg-[#29463f]"
              }
              data-testid="button-toggle-cafe-analytics"
            >
              {updateSettings.isPending && (
                <LoaderCircle className="mr-1.5 h-3.5 w-3.5 animate-spin" />
              )}
              {data.enabled ? "Pause collection" : "Enable analytics"}
            </Button>
          ) : (
            <span
              className="rounded-full bg-[#f3ebda] px-3 py-1 text-[10px] font-bold uppercase tracking-[.12em] text-[#94693e]"
              data-testid="status-cafe-analytics-readonly"
            >
              View only
            </span>
          )}
        </div>
      </header>

      <div className="mt-4 flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Analytics date range">
          {([7, 30, 90] as const).map((preset) => {
            const active = mode === "preset" && days === preset;
            return (
              <button
                key={preset}
                type="button"
                aria-pressed={active}
                onClick={() => {
                  setMode("preset");
                  setDays(preset);
                  setCustomError(null);
                }}
                className={`rounded-full px-3.5 py-1.5 text-xs font-semibold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#527a70] ${
                  active
                    ? "bg-[#36564e] text-[#fbfaf5]"
                    : "border border-[#dce2d9] bg-[#f6f7f1] text-[#586e65] hover:bg-[#ebf0e7]"
                }`}
                data-testid={`button-analytics-range-${preset}`}
              >
                {preset} days
              </button>
            );
          })}
          <button
            type="button"
            aria-pressed={mode === "custom"}
            onClick={() => {
              setMode("custom");
              if (!customStart) setCustomStart(data.range.startDate);
              if (!customEnd) setCustomEnd(data.range.endDate);
            }}
            className={`inline-flex items-center gap-1 rounded-full px-3.5 py-1.5 text-xs font-semibold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#527a70] ${
              mode === "custom"
                ? "bg-[#36564e] text-[#fbfaf5]"
                : "border border-[#dce2d9] bg-[#f6f7f1] text-[#586e65] hover:bg-[#ebf0e7]"
            }`}
            data-testid="button-analytics-range-custom"
          >
            <Calendar className="h-3.5 w-3.5" /> Custom
          </button>
        </div>

        <button
          type="button"
          onClick={() => setShowTable((prev) => !prev)}
          className="inline-flex w-fit items-center gap-1.5 rounded-lg border border-[#dce2d9] bg-[#f6f7f1] px-3 py-1.5 text-xs font-semibold text-[#36564e] hover:bg-[#ebf0e7] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#527a70]"
          data-testid="button-toggle-analytics-table"
        >
          <Table2 className="h-3.5 w-3.5" />
          {showTable ? "Hide daily table" : "View daily table"}
        </button>
      </div>

      {mode === "custom" && (
        <form
          onSubmit={applyCustomRange}
          className="mt-3 flex flex-col gap-2.5 rounded-xl border border-[#e0e6dd] bg-[#f6f7f1] p-3.5 sm:flex-row sm:items-end"
          data-testid="form-analytics-custom-range"
        >
          <label className="flex-1 text-xs font-semibold text-[#5a6f66]">
            Start date
            <input
              type="date"
              value={customStart}
              onChange={(event) => setCustomStart(event.target.value)}
              className="mt-1 h-9 w-full rounded-lg border border-[#d4ddd4] bg-[#fffefa] px-2.5 text-xs text-[#263b3a]"
              data-testid="input-analytics-start-date"
            />
          </label>
          <label className="flex-1 text-xs font-semibold text-[#5a6f66]">
            End date
            <input
              type="date"
              value={customEnd}
              onChange={(event) => setCustomEnd(event.target.value)}
              className="mt-1 h-9 w-full rounded-lg border border-[#d4ddd4] bg-[#fffefa] px-2.5 text-xs text-[#263b3a]"
              data-testid="input-analytics-end-date"
            />
          </label>
          <Button
            type="submit"
            size="sm"
            className="h-9 bg-[#36564e] text-[#fbfaf5] hover:bg-[#29463f]"
            data-testid="button-apply-analytics-range"
          >
            Apply (max 90d)
          </Button>
          {customError && (
            <p className="text-xs text-[#a34f42] sm:ml-2" role="alert" data-testid="error-analytics-range">
              {customError}
            </p>
          )}
        </form>
      )}

      <div
        className={`mt-4 flex items-start gap-2.5 rounded-xl border px-3.5 py-2.5 text-xs leading-5 ${coverageTone}`}
        role="status"
        data-testid="banner-cafe-analytics-coverage"
        data-coverage-status={data.coverage.status}
      >
        {data.coverage.status === "FULL" ? (
          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
        ) : (
          <Info className="mt-0.5 h-4 w-4 shrink-0" />
        )}
        <div className="min-w-0">
          <p className="font-medium">{coverageMessage}</p>
          {!data.enabled && editable && (
            <p className="mt-0.5 opacity-90">
              Enable analytics above to begin counting daily aggregate guest activity for this Cafe.
            </p>
          )}
        </div>
      </div>

      <div className="mt-5 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <div
          className="rounded-xl border border-[#e0e6dd] bg-[#f7f8f2] p-4"
          data-testid="kpi-cafe-opens"
        >
          <p className="text-[11px] font-semibold uppercase tracking-[.12em] text-[#75877e]">
            Cafe opens
          </p>
          <p className="cafe-display mt-2 text-3xl font-medium text-[#263b3a]" data-testid="value-kpi-cafe-opens">
            {data.coverage.status === "UNCOVERED" ? "—" : data.summary.cafeOpens.toLocaleString("en-IN")}
          </p>
          <p className="mt-1 text-[11px] text-[#7c8d84]">Published page loads</p>
        </div>

        <div
          className="rounded-xl border border-[#e0e6dd] bg-[#f7f8f2] p-4"
          data-testid="kpi-feature-opens"
        >
          <p className="text-[11px] font-semibold uppercase tracking-[.12em] text-[#75877e]">
            Feature opens
          </p>
          <p className="cafe-display mt-2 text-3xl font-medium text-[#263b3a]" data-testid="value-kpi-feature-opens">
            {data.coverage.status === "UNCOVERED" ? "—" : data.summary.featureOpens.toLocaleString("en-IN")}
          </p>
          <p className="mt-1 text-[11px] text-[#7c8d84]">Across all 6 Cafe utilities</p>
        </div>

        <div
          className="rounded-xl border border-[#e0e6dd] bg-[#f7f8f2] p-4"
          data-testid="kpi-review-drafts"
        >
          <p className="text-[11px] font-semibold uppercase tracking-[.12em] text-[#75877e]">
            Review drafts
          </p>
          <p className="cafe-display mt-2 text-3xl font-medium text-[#263b3a]" data-testid="value-kpi-review-drafts">
            {data.coverage.status === "UNCOVERED" ? "—" : data.summary.reviewDraftsGenerated.toLocaleString("en-IN")}
          </p>
          <p className="mt-1 text-[11px] text-[#7c8d84]">AI drafts prepared</p>
        </div>

        <div
          className="rounded-xl border border-[#e0e6dd] bg-[#f7f8f2] p-4"
          data-testid="kpi-google-review-clicks"
        >
          <p className="text-[11px] font-semibold uppercase tracking-[.12em] text-[#75877e]">
            Google review clicks
          </p>
          <p className="cafe-display mt-2 text-3xl font-medium text-[#263b3a]" data-testid="value-kpi-google-review-clicks">
            {data.coverage.status === "UNCOVERED" ? "—" : data.summary.googleReviewClicks.toLocaleString("en-IN")}
          </p>
          <p className="mt-1 text-[11px] text-[#7c8d84]">Link clicks, not submitted reviews</p>
        </div>
      </div>

      <div className="mt-5 grid min-w-0 grid-cols-1 gap-5 lg:grid-cols-[minmax(0,1.35fr)_minmax(260px,.65fr)]">
        <div className="min-w-0 rounded-xl border border-[#e0e6dd] bg-[#fffefa] p-4 sm:p-5">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-semibold text-[#263b3a]">Daily guest activity</h3>
              <p className="text-xs text-[#7c8d84]">
                {formatShortDate(data.range.startDate)} – {formatShortDate(data.range.endDate)} ({data.range.days} {data.range.days === 1 ? "day" : "days"})
              </p>
            </div>
            <Activity className="h-4 w-4 text-[#7b9085]" />
          </div>
          <DailyActivityChart series={data.dailySeries} />
        </div>

        <div className="min-w-0 rounded-xl border border-[#e0e6dd] bg-[#fffefa] p-4 sm:p-5">
          <h3 className="text-sm font-semibold text-[#263b3a]">Feature opens</h3>
          <p className="text-xs text-[#7c8d84]">Utility opens in selected period</p>
          <ul className="mt-4 space-y-3" data-testid="list-cafe-analytics-features">
            {data.featureBreakdown.map((item) => {
              const widthPct =
                data.coverage.status === "UNCOVERED"
                  ? 0
                  : Math.round((item.opens / maxFeatureOpens) * 100);
              return (
                <li key={item.feature} data-testid={`row-analytics-feature-${item.feature}`}>
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="flex min-w-0 items-center gap-1.5 font-medium text-[#304842]">
                      <span className="truncate">{item.feature === "surprise_me" ? "Waiter AI" : item.label}</span>
                      {!item.enabled && (
                        <span className="rounded bg-[#ecefe9] px-1.5 py-0.5 text-[10px] text-[#788880]">
                          Off
                        </span>
                      )}
                    </span>
                    <span className="shrink-0 font-semibold text-[#263b3a]" data-testid={`value-analytics-feature-${item.feature}`}>
                      {data.coverage.status === "UNCOVERED" ? "—" : item.opens.toLocaleString("en-IN")}
                    </span>
                  </div>
                  <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-[#edf1ea]">
                    <div
                      className="h-full rounded-full bg-[#527a70] transition-all"
                      style={{ width: `${widthPct}%` }}
                    />
                  </div>
                </li>
              );
            })}
          </ul>
        </div>
      </div>

      <div className="mt-5 rounded-xl border border-[#e0e6dd] bg-[#fffefa] p-4 sm:p-5">
        <h3 className="text-sm font-semibold text-[#263b3a]">Operational details</h3>
        <p className="text-xs text-[#7c8d84]">
          Confirmed aggregate interactions across Cafe utilities. Counts are server-recorded totals, not unique guests.
        </p>
        <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
          {[
            {
              key: "menu-item-views",
              label: "Menu item views",
              value: data.operationalDetails.menuItemViews,
              note: "Dish detail opens",
            },
            {
              key: "surprise-results",
              label: "Waiter AI results",
              value: data.operationalDetails.surpriseResults,
              note: "Spreads suggested",
            },
            {
              key: "wifi-copies",
              label: "Wi-Fi copies",
              value: data.operationalDetails.wifiCopies,
              note: "Confirmed clipboard copies",
            },
            {
              key: "games-played",
              label: "Games started / done",
              value: `${data.operationalDetails.gameStarts} / ${data.operationalDetails.gameCompletes}`,
              note: `TTT ${data.operationalDetails.gamesByType.ticTacToeStarts} · Memory ${data.operationalDetails.gamesByType.memoryMatchStarts}`,
            },
            {
              key: "review-draft-copies",
              label: "Drafts copied",
              value: data.operationalDetails.reviewDraftCopies,
              note: "Confirmed draft copies",
            },
            {
              key: "offer-detail-views",
              label: "Offer details viewed",
              value: data.operationalDetails.offerDetailViews,
              note: "Detail views, not redemptions",
            },
          ].map((metric) => (
            <div
              key={metric.key}
              className="rounded-lg border border-[#e8ece4] bg-[#f8f9f4] p-3"
              data-testid={`metric-cafe-analytics-${metric.key}`}
            >
              <p className="text-[11px] font-medium text-[#667870]">{metric.label}</p>
              <p className="mt-1.5 text-xl font-semibold text-[#263b3a]">
                {data.coverage.status === "UNCOVERED"
                  ? "—"
                  : typeof metric.value === "number"
                    ? metric.value.toLocaleString("en-IN")
                    : metric.value}
              </p>
              <p className="mt-1 text-[10px] leading-4 text-[#83938b]">{metric.note}</p>
            </div>
          ))}
        </div>
      </div>

      {showTable && (
        <div
          className="mt-5 overflow-x-auto rounded-xl border border-[#e0e6dd] bg-[#fffefa]"
          data-testid="table-cafe-analytics-daily"
        >
          <table className="w-full min-w-[460px] text-left text-xs">
            <thead className="border-b border-[#e4e9e0] bg-[#f5f7f1] text-[10px] font-bold uppercase tracking-[.12em] text-[#6d7f76]">
              <tr>
                <th className="px-4 py-3">Date ({data.timeZone})</th>
                <th className="px-4 py-3">Coverage</th>
                <th className="px-4 py-3 text-right">Cafe opens</th>
                <th className="px-4 py-3 text-right">Feature opens</th>
                <th className="px-4 py-3 text-right">Google review clicks</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#edf0e9]">
              {data.dailySeries.map((point) => {
                const badge = coverageBadge(point.coverage);
                return (
                  <tr key={point.date} data-testid={`row-analytics-day-${point.date}`}>
                    <td className="px-4 py-2.5 font-medium text-[#263b3a]">{point.date}</td>
                    <td className="px-4 py-2.5">
                      <span className={`inline-block rounded-full px-2 py-0.5 text-[10px] font-semibold ${badge.className}`}>
                        {badge.label}
                      </span>
                    </td>
                    <td className="px-4 py-2.5 text-right text-[#36564e]">
                      {point.cafeOpens === null ? "—" : point.cafeOpens}
                    </td>
                    <td className="px-4 py-2.5 text-right text-[#36564e]">
                      {point.featureOpens === null ? "—" : point.featureOpens}
                    </td>
                    <td className="px-4 py-2.5 text-right text-[#36564e]">
                      {point.googleReviewClicks === null ? "—" : point.googleReviewClicks}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      <footer className="mt-4 flex items-center gap-2 text-[11px] text-[#7c8d84]">
        <ShieldCheck className="h-3.5 w-3.5 shrink-0 text-[#527a70]" />
        <span>
          Privacy-first aggregate counters only: no guest identifiers, IP addresses, raw review notes, or Wi-Fi credentials are stored.
        </span>
      </footer>
    </section>
  );
}
