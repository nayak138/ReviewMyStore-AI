import { useEffect, useMemo, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, LoaderCircle, Maximize2, ZoomIn, ZoomOut } from "lucide-react";
import {
  getGetCafeMenuImportSourcePageQueryKey, useGetCafeMenuImportSourcePage,
  type CafeMenuImportSourceBox, type CafeMenuImportSourcePageInfo,
} from "@workspace/api-client-react";
import { secondary } from "./shared";

const ZOOMS = [1, 1.5, 2, 3] as const;
const iconButton = `${secondary} !min-h-9 !px-2`;

/**
 * Shows the private source page a dish was read from. Pages read from a text
 * layer mark the exact line; photos and scans show the whole page with the
 * line that was read quoted above it, because no position is known for them.
 */
export function SourceViewer({ profileId, jobId, pages, pageNumber, sourceText, sourceBox, dishName }: {
  profileId: string; jobId: string; pages: CafeMenuImportSourcePageInfo[]; pageNumber: number | null;
  sourceText: string | null; sourceBox: CafeMenuImportSourceBox | null; dishName: string;
}) {
  const ordered = useMemo(() => [...pages].sort((a, b) => a.pageNumber - b.pageNumber), [pages]);
  const [current, setCurrent] = useState(pageNumber ?? ordered[0]?.pageNumber ?? 1);
  const [zoomIndex, setZoomIndex] = useState(0);
  const [loaded, setLoaded] = useState(false);
  const scroller = useRef<HTMLDivElement>(null);
  const index = ordered.findIndex((p) => p.pageNumber === current);
  const info = index >= 0 ? ordered[index] : undefined;
  const onDishPage = pageNumber !== null && current === pageNumber;
  const box = onDishPage ? sourceBox : null;
  const zoom = ZOOMS[zoomIndex];

  const image = useGetCafeMenuImportSourcePage(profileId, jobId, current, {
    query: {
      queryKey: getGetCafeMenuImportSourcePageQueryKey(profileId, jobId, current),
      enabled: !!info?.hasImage, retry: false, staleTime: 5 * 60_000, gcTime: 2 * 60_000, refetchOnWindowFocus: false,
    },
  });
  const blob = image.data;
  const [url, setUrl] = useState("");
  useEffect(() => {
    setLoaded(false);
    if (!(blob instanceof Blob) || typeof URL.createObjectURL !== "function") { setUrl(""); return; }
    const next = URL.createObjectURL(blob);
    setUrl(next);
    return () => URL.revokeObjectURL(next);
  }, [blob]);

  // Bring the marked line into view inside the viewer, without scrolling the whole screen.
  useEffect(() => {
    const el = scroller.current;
    if (!el || !loaded || !box) return;
    el.scrollTop = Math.max(0, (box.y + box.h / 2) * el.scrollHeight - el.clientHeight / 2);
    el.scrollLeft = Math.max(0, (box.x + box.w / 2) * el.scrollWidth - el.clientWidth / 2);
  }, [loaded, zoom, box, url]);

  const go = (step: number) => { const next = ordered[index + step]; if (next) setCurrent(next.pageNumber); };

  return (
    <section className="min-w-0 rounded-lg border border-[#dfe6dc] bg-[#fffefa]" aria-label={`Source page for ${dishName}`} data-testid="panel-import-source-viewer">
      <header className="flex flex-wrap items-center gap-2 border-b border-[#e6e9e1] px-3 py-2">
        <div className="min-w-0 flex-1">
          <p className="text-[10px] font-bold uppercase tracking-[.16em] text-[#819187]" data-testid="text-source-page-label">Source · page {current}{ordered.length ? ` of ${ordered.length}` : ""}</p>
          {info && <p className="truncate text-xs text-[#78877f]" title={info.fileName}>{info.fileName}</p>}
        </div>
        <div className="flex items-center gap-1">
          <button type="button" className={iconButton} onClick={() => setZoomIndex(Math.max(0, zoomIndex - 1))} disabled={zoomIndex === 0 || !url} aria-label="Zoom out" data-testid="button-source-zoom-out"><ZoomOut className="h-4 w-4" /></button>
          <span className="w-10 text-center text-xs tabular-nums text-[#5f7168]" data-testid="text-source-zoom">{Math.round(zoom * 100)}%</span>
          <button type="button" className={iconButton} onClick={() => setZoomIndex(Math.min(ZOOMS.length - 1, zoomIndex + 1))} disabled={zoomIndex === ZOOMS.length - 1 || !url} aria-label="Zoom in" data-testid="button-source-zoom-in"><ZoomIn className="h-4 w-4" /></button>
          <button type="button" className={iconButton} onClick={() => setZoomIndex(0)} disabled={zoomIndex === 0 || !url} aria-label="Fit page to width" data-testid="button-source-zoom-fit"><Maximize2 className="h-4 w-4" /></button>
        </div>
      </header>

      {sourceText && onDishPage && (
        <p className="border-b border-[#e6e9e1] px-3 py-2 text-xs leading-5 text-[#5f7168]" data-testid="text-source-line">
          Read from this page: <mark className="rounded bg-[#fbe6a6] px-1 py-0.5 text-[#4d3c0c]">{sourceText}</mark>
          {!box && info?.hasImage && <span className="block text-[11px] text-[#8a978f]">This page was read from a photo or scan, so the line cannot be marked on the image. Find it on the page below.</span>}
        </p>
      )}
      {!onDishPage && pageNumber !== null && (
        <p className="border-b border-[#e6e9e1] px-3 py-2 text-xs text-[#78877f]">This dish was read from page {pageNumber}. <button type="button" className="font-semibold text-[#36564e] underline" onClick={() => setCurrent(pageNumber)} data-testid="button-source-back-to-dish-page">Go to page {pageNumber}</button></p>
      )}

      <div ref={scroller} className="max-h-[52vh] min-h-32 overflow-auto bg-[#eef1ea] lg:max-h-[64vh]" tabIndex={0} aria-label="Source page image. Scroll to move around the page." data-testid="scroller-source-page">
        {!info && <p className="p-4 text-sm text-[#71827b]">This page is not part of the import.</p>}
        {info && !info.hasImage && <p className="p-4 text-sm text-[#71827b]" data-testid="text-source-no-image">A picture of this page is not available. Use the line quoted above to check the dish.</p>}
        {info?.hasImage && image.isLoading && <p className="flex items-center gap-2 p-4 text-sm text-[#71827b]" role="status"><LoaderCircle className="h-4 w-4 animate-spin" />Loading page</p>}
        {info?.hasImage && image.isError && <p className="p-4 text-sm text-[#8a3b2b]" role="alert" data-testid="text-source-error">This page could not be shown. <button type="button" className="font-semibold underline" onClick={() => image.refetch()}>Try again</button></p>}
        {url && (
          <div className="relative" style={{ width: `${zoom * 100}%` }}>
            <img src={url} alt={`Page ${current} of the uploaded menu`} className="block h-auto w-full select-none" draggable={false} onLoad={() => setLoaded(true)} data-testid="img-source-page" />
            {box && (
              <div
                aria-hidden
                className="pointer-events-none absolute rounded-sm border-2 border-[#d9902b] bg-[#f5c14b]/30 shadow-[0_0_0_2px_rgba(255,255,255,.6)]"
                style={{ left: `${Math.max(0, box.x - 0.006) * 100}%`, top: `${Math.max(0, box.y - 0.004) * 100}%`, width: `${Math.min(1, box.w + 0.012) * 100}%`, height: `${Math.min(1, box.h + 0.008) * 100}%` }}
                data-testid="highlight-source-line"
              />
            )}
          </div>
        )}
      </div>

      <footer className="flex items-center justify-between gap-2 border-t border-[#e6e9e1] px-3 py-2">
        <button type="button" className={secondary} onClick={() => go(-1)} disabled={index <= 0} data-testid="button-source-previous"><ChevronLeft className="h-4 w-4" />Previous</button>
        <span className="text-xs text-[#78877f]">{box ? "The marked line is where this dish was read." : ""}</span>
        <button type="button" className={secondary} onClick={() => go(1)} disabled={index < 0 || index >= ordered.length - 1} data-testid="button-source-next">Next<ChevronRight className="h-4 w-4" /></button>
      </footer>
    </section>
  );
}
