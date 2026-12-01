"use strict";

// The local origin the scenarios talk to through the proxy. One HTTP and one HTTPS server,
// both on "::" so they answer on localhost, 127.0.0.1 and ::1, and both with a WebSocket
// echo. The response is chosen by the last path segment, so a rule can match any prefix.
const http = require("http");
const https = require("https");
const zlib = require("zlib");
const { WebSocketServer } = require("ws");

const HTML_PAGE = "<!DOCTYPE html><html><head><title>u0p</title></head><body><p>origin page</p></body></html>";
const BIG_BODY = Buffer.alloc(1024 * 1024, "a");

const readBody = (req) =>
  new Promise((resolve) => {
    const chunks = [];
    req.on("data", (c) => chunks.push(c));
    req.on("end", () => resolve(Buffer.concat(chunks)));
  });

const createHandler = (scheme, hits) => async (req, res) => {
  const body = await readBody(req);
  const url = new URL(req.url, `${scheme}://origin.invalid`);
  const last = url.pathname.split("/").filter(Boolean).pop() || "";
  hits.push({ scheme, method: req.method, path: req.url });

  // Two headers every echo response carries, so Headers rules have something to remove and change.
  const baseHeaders = { "x-origin-drop": "origin", "x-origin-change": "origin" };

  if (last === "page.html") {
    res.writeHead(200, { ...baseHeaders, "content-type": "text/html; charset=utf-8" });
    return res.end(HTML_PAGE);
  }
  if (last === "lib.js") {
    res.writeHead(200, { "content-type": "application/javascript" });
    return res.end("window.__u0pLib = 1;");
  }
  if (last === "gzip" || last === "br") {
    const payload = Buffer.from(JSON.stringify({ encoded: last }));
    const encoded = last === "gzip" ? zlib.gzipSync(payload) : zlib.brotliCompressSync(payload);
    res.writeHead(200, { "content-type": "application/json", "content-encoding": last });
    return res.end(encoded);
  }
  if (last === "big") {
    res.writeHead(200, { "content-type": "application/octet-stream", "content-length": BIG_BODY.length });
    return res.end(BIG_BODY);
  }
  if (last === "origin-redirect") {
    res.writeHead(302, { location: "/u0p/pass/echo?from=origin-redirect" });
    return res.end();
  }
  const status = /^status-(\d{3})$/.exec(last);
  if (status) {
    res.writeHead(Number(status[1]), { "content-type": "text/plain" });
    return res.end(`status ${status[1]}`);
  }

  // Default: echo what arrived.
  res.writeHead(200, { ...baseHeaders, "content-type": "application/json" });
  res.end(
    JSON.stringify({
      origin: scheme,
      method: req.method,
      path: req.url,
      headers: req.headers,
      body: body.toString("utf8"),
    })
  );
};

const attachWebSocketEcho = (server) => {
  const wss = new WebSocketServer({ server });
  // ws re-emits the HTTP server's errors (a failed bind, say) on the WebSocketServer. listen()
  // below already rejects on that error, so don't let the re-emitted copy throw.
  wss.on("error", () => {});
  wss.on("connection", (ws) => {
    ws.on("message", (data, isBinary) => {
      const text = isBinary ? null : data.toString();
      const close = text && /^close:(\d{4})$/.exec(text);
      if (close) return ws.close(Number(close[1]), "requested");
      ws.send(data, { binary: isBinary });
    });
  });
  return wss;
};

const listen = (server) =>
  new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen({ host: "::", port: 0, ipv6Only: false }, () => resolve(server.address().port));
  });

const closeServer = (server) =>
  new Promise((resolve) => {
    if (!server.listening) return resolve();
    server.closeAllConnections?.();
    server.close(() => resolve());
  });

const startOrigin = async ({ certPem, keyPem }) => {
  const hits = [];
  const httpServer = http.createServer(createHandler("http", hits));
  const httpsServer = https.createServer({ cert: certPem, key: keyPem }, createHandler("https", hits));
  const wsServers = [attachWebSocketEcho(httpServer), attachWebSocketEcho(httpsServer)];
  const close = async () => {
    wsServers.forEach((w) => w.clients.forEach((c) => c.terminate()));
    await Promise.all([closeServer(httpServer), closeServer(httpsServer)]);
  };
  try {
    const httpPort = await listen(httpServer);
    const httpsPort = await listen(httpsServer);
    return { httpPort, httpsPort, hits, close };
  } catch (error) {
    // If one server started and the other didn't, close the one that did.
    await close();
    throw error;
  }
};

module.exports = { startOrigin, HTML_PAGE, BIG_BODY };
