import assert from "node:assert/strict";
import net from "node:net";
import { test } from "node:test";
import {
  ExternalTestNetworkBlockedError,
  getBlockedExternalTestHosts,
} from "./blockExternalTestNetwork.js";

test("blocks provider HTTP requests before they leave the isolated test process", async () => {
  const before = getBlockedExternalTestHosts().length;
  await assert.rejects(
    fetch("https://api.razorpay.com/v1/orders"),
    ExternalTestNetworkBlockedError,
  );
  assert.ok(getBlockedExternalTestHosts().length > before);
  assert.equal(getBlockedExternalTestHosts().at(-1), "api.razorpay.com");
});

test("blocks provider TCP connections before opening a socket", () => {
  const socket = new net.Socket();
  try {
    assert.throws(
      () => socket.connect({ host: "api.resend.com", port: 443 }),
      ExternalTestNetworkBlockedError,
    );
  } finally {
    socket.destroy();
  }
});

test("blocks the Replit object-storage sidecar port", async () => {
  await assert.rejects(
    fetch("http://127.0.0.1:1106/object-storage/signed-object-url"),
    ExternalTestNetworkBlockedError,
  );
});
