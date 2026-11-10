import { renderToString } from "react-dom/server";
import { Route, Router } from "wouter";

import { ThemeProvider } from "@/components/theme-provider";
import About from "./pages/marketing/About";
import Blog from "./pages/marketing/Blog";
import BlogPost from "./pages/marketing/BlogPost";
import ContactUs from "./pages/marketing/ContactUs";
import ProductOffer from "./pages/marketing/ProductOffer";
import Privacy from "./pages/marketing/Privacy";
import RepoLandingPage from "./pages/marketing/repo-landing/RepoLandingPage";
import Resources from "./pages/marketing/Resources";
import { marketingRouteMeta } from "./pages/marketing/route-meta";
import Terms from "./pages/marketing/Terms";

export function renderMarketingRoute(route: string): string {
  if (!Object.hasOwn(marketingRouteMeta(), route)) {
    throw new Error(`Cannot prerender non-marketing route: ${route}`);
  }
  const componentByRoute = {
    "/": () => <RepoLandingPage onRequestTrial={() => {}} />,
    "/about": About,
    "/contactus": ContactUs,
    "/blog": Blog,
    "/resources": Resources,
    "/privacy": Privacy,
    "/terms": Terms,
    "/product-offer": ProductOffer,
  } as const;
  const isBlogPost = route.startsWith("/blog/");
  const Page = componentByRoute[route as keyof typeof componentByRoute];
  const pageRoute = isBlogPost
    ? <Route path="/blog/:slug" component={BlogPost} />
    : Page
      ? <Route path={route} component={Page} />
      : null;
  if (!pageRoute) throw new Error(`No prerender component for marketing route: ${route}`);
  const body = renderToString(
    <ThemeProvider attribute="class" defaultTheme="system" enableSystem>
      <Router ssrPath={route}>{pageRoute}</Router>
    </ThemeProvider>,
  );
  // A successful bundle is not enough: keep meaningful, unambiguous content
  // available to readers and crawlers before client-side hydration.
  if ((body.match(/<h1(?:\s|>)/g) ?? []).length !== 1) {
    throw new Error(`Marketing route must contain exactly one H1: ${route}`);
  }
  return body;
}