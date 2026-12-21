export type CafePhotoDiagStep =
  | "picker_clicked"
  | "file_selected"
  | "mime_checked"
  | "headers_read"
  | "decode_started"
  | "decode_finished"
  | "compress_finished"
  | "preview_ready"
  | "preview_rendered"
  | "upload_url_requested"
  | "upload_put_started"
  | "upload_put_finished"
  | "finalize_finished"
  | "cancelled"
  | "error"
  | "window_blur"
  | "window_focus"
  | "visibility_hidden"
  | "visibility_visible"
  | "pagehide"
  | "error_boundary"
  | "window_error"
  | "unhandledrejection";

export type CafePhotoMimeCategory = "jpeg" | "png" | "webp" | "empty" | "other";

export type CafePhotoSizeBucket =
  | "0B"
  | "<100KB"
  | "<1MB"
  | "<5MB"
  | "<20MB"
  | "<50MB"
  | ">50MB";

export type CafePhotoMegapixelBucket =
  | "<1MP"
  | "1-12MP"
  | "12-50MP"
  | "50-64MP"
  | ">64MP";

export type CafePhotoDiagMeta = {
  mimeCategory?: CafePhotoMimeCategory;
  sizeBucket?: CafePhotoSizeBucket;
  megapixelBucket?: CafePhotoMegapixelBucket;
  errorCode?: string;
};

export type CafePhotoDiagEntry = {
  step: CafePhotoDiagStep;
  ts: string;
} & CafePhotoDiagMeta;

export type CafePhotoDiagState = {
  attemptId: string;
  inFlight: boolean;
  lastStep: CafePhotoDiagStep;
  updatedAt: string;
  steps: CafePhotoDiagEntry[];
};

const STORAGE_KEY = "rms_dev_menu_photo_diag_v1";
const MAX_ENTRIES = 15;

const TERMINAL_STEPS = new Set<CafePhotoDiagStep>([
  "preview_ready",
  "preview_rendered",
  "finalize_finished",
  "cancelled",
  "error",
]);

function isDevEnabled(): boolean {
  return Boolean(import.meta.env?.DEV) && typeof window !== "undefined";
}

function safeStorage(): Storage | null {
  if (!isDevEnabled()) return null;
  try {
    return window.sessionStorage;
  } catch {
    return null;
  }
}

export function classifyMimeCategory(mimeType: string | null | undefined): CafePhotoMimeCategory {
  const normalized = (mimeType ?? "").trim().toLowerCase();
  if (!normalized) return "empty";
  if (normalized === "image/jpeg" || normalized === "image/jpg" || normalized === "image/pjpeg") {
    return "jpeg";
  }
  if (normalized === "image/png") return "png";
  if (normalized === "image/webp") return "webp";
  return "other";
}

export function classifySizeBucket(bytes: number): CafePhotoSizeBucket {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0B";
  if (bytes < 100 * 1024) return "<100KB";
  if (bytes < 1024 * 1024) return "<1MB";
  if (bytes < 5 * 1024 * 1024) return "<5MB";
  if (bytes < 20 * 1024 * 1024) return "<20MB";
  if (bytes <= 50 * 1024 * 1024) return "<50MB";
  return ">50MB";
}

export function classifyMegapixelBucket(width: number, height: number): CafePhotoMegapixelBucket {
  const pixels = width * height;
  if (!Number.isFinite(pixels) || pixels < 1_000_000) return "<1MP";
  if (pixels <= 12_000_000) return "1-12MP";
  if (pixels <= 50_000_000) return "12-50MP";
  if (pixels <= 64_000_000) return "50-64MP";
  return ">64MP";
}

function readStoredState(): CafePhotoDiagState | null {
  const storage = safeStorage();
  if (!storage) return null;
  try {
    const raw = storage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<CafePhotoDiagState>;
    if (!parsed || typeof parsed.lastStep !== "string" || !Array.isArray(parsed.steps)) {
      return null;
    }
    return {
      attemptId: typeof parsed.attemptId === "string" ? parsed.attemptId : "unknown",
      inFlight: Boolean(parsed.inFlight),
      lastStep: parsed.lastStep as CafePhotoDiagStep,
      updatedAt: typeof parsed.updatedAt === "string" ? parsed.updatedAt : "",
      steps: parsed.steps.slice(-MAX_ENTRIES),
    };
  } catch {
    return null;
  }
}

function publishDebugHandle(state: CafePhotoDiagState | null) {
  if (!isDevEnabled()) return;
  try {
    (window as unknown as { __cafePhotoDiagnostics?: CafePhotoDiagState | null }).__cafePhotoDiagnostics = state;
  } catch {
    // Best-effort dev inspection handle.
  }
}

function writeStoredState(state: CafePhotoDiagState) {
  const storage = safeStorage();
  if (!storage) return;
  try {
    storage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Ignore storage quota or privacy-mode failures.
  }
  publishDebugHandle(state);
}

export function startPhotoDiagnosticAttempt(
  step: "picker_clicked" | "file_selected",
  meta?: CafePhotoDiagMeta,
) {
  if (!isDevEnabled()) return;
  const now = new Date().toISOString();
  const attemptId = `p-${Date.now().toString(36)}`;
  const entry: CafePhotoDiagEntry = { step, ts: now, ...sanitizeMeta(meta) };
  writeStoredState({
    attemptId,
    inFlight: true,
    lastStep: step,
    updatedAt: now,
    steps: [entry],
  });
}

function sanitizeMeta(meta?: CafePhotoDiagMeta): CafePhotoDiagMeta {
  if (!meta) return {};
  const clean: CafePhotoDiagMeta = {};
  if (meta.mimeCategory) clean.mimeCategory = meta.mimeCategory;
  if (meta.sizeBucket) clean.sizeBucket = meta.sizeBucket;
  if (meta.megapixelBucket) clean.megapixelBucket = meta.megapixelBucket;
  if (meta.errorCode) {
    // Keep only short static-style error codes; never arbitrary error messages, paths, or URLs.
    clean.errorCode = meta.errorCode.replace(/[^a-z0-9_-]/gi, "_").slice(0, 48);
  }
  return clean;
}

export function recordPhotoDiagnosticStep(
  step: CafePhotoDiagStep,
  meta?: CafePhotoDiagMeta,
) {
  if (!isDevEnabled()) return;
  const existing = readStoredState();
  const now = new Date().toISOString();
  const entry: CafePhotoDiagEntry = { step, ts: now, ...sanitizeMeta(meta) };
  const nextSteps = [...(existing?.steps ?? []), entry].slice(-MAX_ENTRIES);
  const inFlight = TERMINAL_STEPS.has(step)
    ? false
    : existing
      ? existing.inFlight || step === "picker_clicked" || step === "file_selected"
      : true;
  writeStoredState({
    attemptId: existing?.attemptId ?? `p-${Date.now().toString(36)}`,
    inFlight,
    lastStep: step,
    updatedAt: now,
    steps: nextSteps,
  });
}

export function readInterruptedPhotoDiagnostic(): CafePhotoDiagState | null {
  if (!isDevEnabled()) return null;
  const state = readStoredState();
  publishDebugHandle(state);
  if (!state || !state.inFlight) return null;
  return state;
}

export function clearPhotoDiagnostics() {
  const storage = safeStorage();
  if (storage) {
    try {
      storage.removeItem(STORAGE_KEY);
    } catch {
      // Ignore storage failures.
    }
  }
  publishDebugHandle(null);
}
