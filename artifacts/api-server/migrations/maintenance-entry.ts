// Offline release artifact ONLY. Not imported by the application.
// Use instead of src/index.ts in the temporary maintenance release.
import { createServer } from "node:http";

const port = Number(process.env.PORT);
if (!Number.isInteger(port) || port < 1 || port > 65535) throw Error("Invalid port");
createServer((request, response) => {
  const health = request.method === "GET" && request.url === "/api/healthz";
  response.setHeader("Cache-Control", "no-store");
  response.setHeader("Content-Type", "application/json");
  response.setHeader("X-Cafe-Maintenance", "1");
  if (!health) response.setHeader("Retry-After", "60");
  response.writeHead(health ? 200 : 503);
  response.end(health ? '{"status":"ok"}' : '{"code":"MAINTENANCE"}');
}).listen(port, "0.0.0.0");
