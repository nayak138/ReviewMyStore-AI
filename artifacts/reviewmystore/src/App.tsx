import {
  Switch,
  Route,
  useLocation,
  Router as WouterRouter,
} from "wouter";
import {
  useEffect,
  useRef,
  useState,
  lazy,
  Suspense,
  type ComponentType,
} from "react";
import { ThemeProvider } from "@/components/theme-provider";
import { BrandIcon } from "@/components/brand-logo";
import { MarketingPageViewTracker } from "@/components/marketing-pageview-tracker";
import type { TrialDialogPlacement } from "@/components/book-demo-dialog";
import { usePageMeta } from "./pages/marketing/use-page-meta";

// Keep public routes separate so a review visitor doesn't download marketing
// content or the protected dashboard before the review page can render.
const AuthenticatedApp = lazy(() => import("./auth/AuthenticatedApp"));
const AppFontStyles = lazy(() => import("./styles/app-fonts"));
const About = lazy(() => import("./pages/marketing/About"));
const ContactUs = lazy(() => import("./pages/marketing/ContactUs"));
const Blog = lazy(() => import("./pages/marketing/Blog"));
const BlogPost = lazy(() => import("./pages/marketing/BlogPost"));
const Resources = lazy(() => import("./pages/marketing/Resources"));
const Privacy = lazy(() => import("./pages/marketing/Privacy"));
const Terms = lazy(() => import("./pages/marketing/Terms"));
const ProductOffer = lazy(() => import("./pages/marketing/ProductOffer"));
const Marketing = lazy(() => import("./pages/Marketing"));
const RepoLandingPage = lazy(
  () => import("./pages/marketing/repo-landing/RepoLandingPage"),
);
const GuidedTrialDialog = lazy(async () => {
  const { BookDemoDialogContent } = await import(
    "@/components/book-demo-dialog"
  );
  return { default: BookDemoDialogContent };
});

const basePath = import.meta.env.BASE_URL.replace(/\/$/, "");

function LandingHome() {
  const [trialDialogMounted, setTrialDialogMounted] = useState(false);
  const [trialDialogOpen, setTrialDialogOpen] = useState(false);
  const [trialPlacement, setTrialPlacement] =
    useState<TrialDialogPlacement>("hero");
  const triggerRef = useRef<HTMLElement | null>(null);

  const openTrialRequest = (placement: TrialDialogPlacement) => {
    const activeElement = document.activeElement;
    const stableMobileMenuTrigger =
      placement === "header_mobile"
        ? document.querySelector<HTMLElement>('[data-testid="button-mobile-menu"]')
        : null;
    triggerRef.current =
      stableMobileMenuTrigger ??
      (activeElement instanceof HTMLElement ? activeElement : null);
    setTrialPlacement(placement);
    setTrialDialogMounted(true);
    setTrialDialogOpen(true);
  };

  return (
    <>
      <RepoLandingPage onRequestTrial={openTrialRequest} />
      {trialDialogMounted && (
        <Suspense
          fallback={
            <div
              className="fixed inset-0 z-[100] flex items-center justify-center bg-black/75 p-4"
              role="status"
              aria-live="polite"
              data-testid="status-trial-dialog-loading"
            >
              <div className="rounded-xl border border-slate-700 bg-slate-950 px-5 py-4 text-sm text-white shadow-xl">
                Opening the call request form…
              </div>
            </div>
          }
        >
          <GuidedTrialDialog
            open={trialDialogOpen}
            onOpenChange={setTrialDialogOpen}
            marketingDark
            dialogId="repo-landing-trial-request"
            triggerRef={triggerRef}
            hasAppProviders={false}
            placement={trialPlacement}
          />
        </Suspense>
      )}
    </>
  );
}

function LegacyMarketingHome() {
  usePageMeta(
    "Original Landing Page Backup — 5-Star.AI",
    "The original 5-Star.AI landing page, preserved as a public backup.",
    "/home-legacy",
    "noindex,follow",
  );
  return <Marketing />;
}

function lazyWithAppProviders(
  loadPage: () => Promise<{ default: ComponentType }>,
) {
  return lazy(async () => {
    const [{ default: Page }, { AppProviders }] = await Promise.all([
      loadPage(),
      import("@/components/app-providers"),
    ]);
    return {
      default: function AppProvidedRoute() {
        return (
          <AppProviders>
            <Page />
          </AppProviders>
        );
      },
    };
  });
}

const CustomerReview = lazyWithAppProviders(() => import("./pages/CustomerReview"));
const ShortRedirect = lazyWithAppProviders(() => import("./pages/ShortRedirect"));
const PublicCafe = lazyWithAppProviders(() => import("./pages/cafe-restaurant/PublicCafe"));
const PublicCafeMenuPage = lazyWithAppProviders(() => import("./pages/cafe-restaurant/PublicCafeMenuPage"));
const PublicCafeMenuItemPage = lazyWithAppProviders(() => import("./pages/cafe-restaurant/PublicCafeMenuItemPage"));
const CafeSurpriseMe = lazyWithAppProviders(() => import("./pages/cafe-restaurant/CafeSurpriseMe"));
const CafeWifiPage = lazyWithAppProviders(async () => ({ default: (await import("./pages/cafe-restaurant/CafeEngagementPages")).CafeWifiPage }));
const CafeGamesPage = lazyWithAppProviders(async () => ({ default: (await import("./pages/cafe-restaurant/CafeEngagementPages")).CafeGamesPage }));
const CafeReviewsPage = lazyWithAppProviders(async () => ({ default: (await import("./pages/cafe-restaurant/CafeEngagementPages")).CafeReviewsPage }));
const CafeOffersPage = lazyWithAppProviders(async () => ({ default: (await import("./pages/cafe-restaurant/CafeEngagementPages")).CafeOffersPage }));

/** Suspense fallback for lazy-loaded routes. Renders nothing for the first
 * ~150ms so fast connections never see a flash; after that, shows a subtle
 * centered branded spinner while the page chunk downloads. */
function PageLoader() {
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    const timer = setTimeout(() => setVisible(true), 150);
    return () => clearTimeout(timer);
  }, []);

  if (!visible) return null;

  return (
    <div
      className="flex min-h-[100dvh] items-center justify-center bg-background"
      role="status"
      aria-label="Loading page"
    >
      <div className="flex flex-col items-center gap-4">
        <BrandIcon className="h-10 w-10 animate-pulse" />
        <div className="h-1 w-24 overflow-hidden rounded-full bg-muted">
          <div className="h-full w-1/3 animate-[page-loader-slide_1s_ease-in-out_infinite] rounded-full bg-primary" />
        </div>
      </div>
    </div>
  );
}

function PublicAppRouter() {
  return (
    <Suspense fallback={<PageLoader />}>
      <Switch>
        <Route path="/" component={LandingHome} />
        <Route path="/home-legacy" component={LegacyMarketingHome} />
        <Route path="/about" component={About} />
        <Route path="/contactus" component={ContactUs} />
        <Route path="/blog" component={Blog} />
        <Route path="/blog/:slug" component={BlogPost} />
        <Route path="/resources" component={Resources} />
        <Route path="/privacy" component={Privacy} />
        <Route path="/terms" component={Terms} />
        <Route path="/product-offer" component={ProductOffer} />
        <Route
          path="/review/:businessSlug/:campaignSlug"
          component={CustomerReview}
        />
        <Route path="/r/:code" component={ShortRedirect} />
        <Route path="/cafe/:slug/menu/:itemId" component={PublicCafeMenuItemPage} />
        <Route path="/cafe/:slug/menu" component={PublicCafeMenuPage} />
        <Route path="/cafe/:slug/surprise-me" component={CafeSurpriseMe} />
        <Route path="/cafe/:slug/wifi" component={CafeWifiPage} />
        <Route path="/cafe/:slug/games" component={CafeGamesPage} />
        <Route path="/cafe/:slug/reviews" component={CafeReviewsPage} />
        <Route path="/cafe/:slug/offers" component={CafeOffersPage} />
        <Route path="/cafe/:slug" component={PublicCafe} />
      </Switch>
    </Suspense>
  );
}

function isPublicRoute(pathname: string): boolean {
  const path = pathname.split("?")[0].replace(/\/+$/, "") || "/";
  return (
    path === "/" ||
    path === "/home-legacy" ||
    path === "/about" ||
    path === "/contactus" ||
    path === "/blog" ||
    path.startsWith("/blog/") ||
    path === "/resources" ||
    path === "/privacy" ||
    path === "/terms" ||
    path === "/product-offer" ||
    path.startsWith("/review/") ||
    path.startsWith("/r/")
    || path.startsWith("/cafe/")
  );
}

function AppShell() {
  const [location] = useLocation();

  return (
    <>
      <MarketingPageViewTracker />
      {location.split("?")[0].replace(/\/+$/, "") !== "" && (
        <Suspense fallback={null}>
          <AppFontStyles />
        </Suspense>
      )}
      {isPublicRoute(location) ? (
        <PublicAppRouter />
      ) : (
        <Suspense fallback={<PageLoader />}>
          <AuthenticatedApp />
        </Suspense>
      )}
    </>
  );
}

function App({ ssrPath }: { ssrPath?: string }) {
  return (
    <ThemeProvider attribute="class" defaultTheme="system" enableSystem>
      <WouterRouter base={basePath} ssrPath={ssrPath}>
        <AppShell />
      </WouterRouter>
    </ThemeProvider>
  );
}

export default App;