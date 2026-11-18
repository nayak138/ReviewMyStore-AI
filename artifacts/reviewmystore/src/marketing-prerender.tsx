import { PassThrough } from "node:stream";
import { renderToPipeableStream } from "react-dom/server";
import App from "./App";
import { marketingRouteMeta } from "./pages/marketing/route-meta";

function renderApp(route: string): Promise<string> {
  return new Promise((resolve, reject) => {
    let didError: unknown;
    let stream: ReturnType<typeof renderToPipeableStream>;

    stream = renderToPipeableStream(<App ssrPath={route} />, {
      onAllReady() {
        if (didError) {
          reject(didError);
          return;
        }

        const output = new PassThrough();
        let html = "";
        output.on("data", (chunk: Buffer) => {
          html += chunk.toString();
        });
        output.on("error", reject);
        output.on("end", () => resolve(html));
        stream.pipe(output);
      },
      onShellError: reject,
      onError(error) {
        didError ??= error;
      },
    });
  });
}

export async function renderMarketingRoute(route: string): Promise<string> {
  if (!Object.hasOwn(marketingRouteMeta(), route)) {
    throw new Error(`Cannot prerender non-marketing route: ${route}`);
  }
  const body = await renderApp(route);
  // A successful bundle is not enough: keep meaningful, unambiguous content
  // available to readers and crawlers before client-side hydration.
  if ((body.match(/<h1(?:\s|>)/g) ?? []).length !== 1) {
    throw new Error(`Marketing route must contain exactly one H1: ${route}`);
  }
  return body;
}