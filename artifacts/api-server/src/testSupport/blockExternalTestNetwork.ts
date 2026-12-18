import net from "node:net";

const forbiddenLoopbackPort = 1106;
const root = process.env.M6C_ISOLATED_TEST_ROOT;
const socket =
  root &&
  `${root}/.s.PGSQL.${new URL(process.env.DATABASE_URL!).searchParams.get("port")}`;
const originalFetch = globalThis.fetch.bind(globalThis);
const blockedHosts: string[] = [];

export class ExternalTestNetworkBlockedError extends Error {
  constructor(host: string) {
    super(
      `External network access is blocked in isolated API tests (${host}).`,
    );
    this.name = "ExternalTestNetworkBlockedError";
  }
}

function normalizedHost(value: unknown): string {
  return String(value ?? "")
    .replace(/^\[|\]$/g, "")
    .toLowerCase();
}

function isLoopback(host: string): boolean {
  return (
    host === "localhost" ||
    host === "::1" ||
    host === "0:0:0:0:0:0:0:1" ||
    (net.isIPv4(host) && host.startsWith("127."))
  );
}

function assertAllowedSocket(address: unknown, alternateHost?: unknown): void {
  if (Array.isArray(address)) {
    return assertAllowedSocket(address[0], address[1]);
  }
  if (typeof address === "string") {
    if (socket && address === socket) {
      return;
    }
    blockedHosts.push("unix-socket");
    throw new ExternalTestNetworkBlockedError("unix-socket");
  }

  if (typeof address === "number") {
    const host = normalizedHost(alternateHost);
    if (isLoopback(host) && address !== forbiddenLoopbackPort) return;
    blockedHosts.push(host || "unknown-host");
    throw new ExternalTestNetworkBlockedError(host || "unknown-host");
  }

  if (typeof address !== "object" || address === null) {
    blockedHosts.push("unknown-host");
    throw new ExternalTestNetworkBlockedError("unknown-host");
  }

  const options = address as {
    path?: string;
    host?: string;
    hostname?: string;
    port?: number;
  };
  if (options.path) {
    if (socket && options.path === socket) {
      return;
    }
    blockedHosts.push("unix-socket");
    throw new ExternalTestNetworkBlockedError("unix-socket");
  }

  const host = normalizedHost(options.host ?? options.hostname);
  const port = Number(options.port);
  if (isLoopback(host) && port !== forbiddenLoopbackPort) {
    return;
  }
  blockedHosts.push(host || "unknown-host");
  throw new ExternalTestNetworkBlockedError(host || "unknown-host");
}

const originalConnect = net.Socket.prototype.connect;
net.Socket.prototype.connect = function isolatedConnect(
  this: net.Socket,
  ...args: any[]
): net.Socket {
  assertAllowedSocket(args[0], args[1]);
  return originalConnect.apply(this, args as never);
} as typeof net.Socket.prototype.connect;

globalThis.fetch = async (input, init) => {
  const rawUrl =
    typeof input === "string"
      ? input
      : input instanceof URL
        ? input.href
        : input.url;
  let host = "unknown-host";
  try {
    const url = new URL(rawUrl);
    host = normalizedHost(url.hostname);
    const port = url.port
      ? Number(url.port)
      : url.protocol === "https:"
        ? 443
        : 80;
    if (isLoopback(host) && port !== forbiddenLoopbackPort) {
      return originalFetch(input, init);
    }
  } catch {
    // Invalid and non-HTTP URLs are blocked below without exposing their contents.
  }
  blockedHosts.push(host);
  throw new ExternalTestNetworkBlockedError(host);
};

export function getBlockedExternalTestHosts(): string[] {
  return [...blockedHosts];
}
