import { once } from "node:events";
import { readFileSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";

// The bot may reach the test page, never the preview server that proxies the owner's API.
export async function startBrowserTestPage() {
  const body = readFileSync(new URL("./browser-test-page.html", import.meta.url));
  const route = "/__browser-test-page";
  const server = createServer((request, response) => {
    if (request.method !== "GET" || request.url !== route) {
      response.writeHead(404).end();
      return;
    }
    response.writeHead(200, { "content-type": "text/html; charset=utf-8" }).end(body);
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const host = `127.0.0.1:${(server.address() as AddressInfo).port}`;
  return {
    url: `http://${host}${route}`,
    browserEngine: { egress: { allow: [host] } },
    close() {
      server.close();
      server.closeAllConnections();
    },
  };
}
