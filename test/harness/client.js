"use strict";

// Sends traffic through the proxy the way browsers and phones do:
//   - http://  : an absolute-form request to the proxy;
//   - https:// : CONNECT, then TLS trusting the proxy's own CA, then the request;
//   - ws:// and wss:// : CONNECT (plus TLS for wss), then the WebSocket upgrade.
// Uses Node's http/net/tls and `ws`, which the proxy already depends on.
const http = require("http");
const net = require("net");
const tls = require("tls");
const zlib = require("zlib");
const WebSocket = require("ws");

const openTunnel = (proxyPort, authority, timeoutMs) =>
  new Promise((resolve, reject) => {
    const socket = net.connect(proxyPort, "127.0.0.1");
    socket.setTimeout(timeoutMs, () => {
      socket.destroy();
      reject(new Error("CONNECT timed out"));
    });
    socket.once("error", reject);
    socket.once("connect", () => socket.write(`CONNECT ${authority} HTTP/1.1\r\nHost: ${authority}\r\n\r\n`));
    let head = Buffer.alloc(0);
    const onData = (chunk) => {
      head = Buffer.concat([head, chunk]);
      const end = head.indexOf("\r\n\r\n");
      if (end === -1) return;
      socket.removeListener("data", onData);
      socket.removeListener("error", reject);
      socket.setTimeout(0);
      const statusLine = head.subarray(0, end).toString().split("\r\n")[0];
      if (!/^HTTP\/1\.[01] 200/.test(statusLine)) {
        socket.destroy();
        return reject(new Error(`CONNECT refused: ${statusLine}`));
      }
      const rest = head.subarray(end + 4);
      if (rest.length) socket.unshift(rest);
      resolve(socket);
    };
    socket.on("data", onData);
  });

const tlsOver = (socket, hostname, caPem) =>
  new Promise((resolve, reject) => {
    const bare = hostname.replace(/^\[|\]$/g, "");
    const secure = tls.connect({ socket, servername: net.isIP(bare) ? undefined : bare, ca: caPem });
    secure.once("secureConnect", () => resolve(secure));
    secure.once("error", reject);
  });

const decodeBody = (headers, body) => {
  try {
    if (headers["content-encoding"] === "gzip") return zlib.gunzipSync(body);
    if (headers["content-encoding"] === "br") return zlib.brotliDecompressSync(body);
  } catch (error) {
    return Buffer.from(`<undecodable ${headers["content-encoding"]} body: ${error.message}>`);
  }
  return body;
};

// One request through the proxy. Resolves with { status, headers, body, ms } or { error, ms };
// never rejects, so a scenario can record a failure as a result.
const request = async (proxy, { url, method = "GET", headers = {}, body, timeoutMs = 20000 }) => {
  const start = Date.now();
  const target = new URL(url);
  let options;
  try {
    if (target.protocol === "http:") {
      options = {
        host: "127.0.0.1",
        port: proxy.port,
        path: target.href,
        agent: false,
      };
    } else {
      const tunnel = await openTunnel(proxy.port, target.host, timeoutMs);
      const secure = await tlsOver(tunnel, target.hostname, proxy.caPem);
      // No `agent` here: with `agent: false` Node builds its own Agent and ignores createConnection.
      options = { createConnection: () => secure, path: target.pathname + target.search };
    }
  } catch (error) {
    return { error: error.code || error.message, ms: Date.now() - start };
  }
  return new Promise((resolve) => {
    const req = http.request({ ...options, method, headers: { host: target.host, ...headers } }, (res) => {
      const chunks = [];
      res.on("data", (c) => chunks.push(c));
      res.on("end", () =>
        resolve({
          status: res.statusCode,
          headers: res.headers,
          body: decodeBody(res.headers, Buffer.concat(chunks)),
          ms: Date.now() - start,
        })
      );
      res.on("error", (error) => resolve({ error: error.code || error.message, ms: Date.now() - start }));
    });
    req.setTimeout(timeoutMs, () => req.destroy(new Error("request timed out")));
    req.on("error", (error) => resolve({ error: error.code || error.message, ms: Date.now() - start }));
    if (body !== undefined) req.write(body);
    req.end();
  });
};

// A WebSocket session through the proxy: text echo, binary echo, a 1 MB echo, ping/pong,
// then a close with a chosen code. Resolves with what happened at each step.
const webSocketSession = async (proxy, url, { timeoutMs = 20000 } = {}) => {
  const target = new URL(url);
  const result = { opened: false, text: null, binary: null, bigLength: null, pong: false, closeCode: null };
  let ws;
  try {
    const tunnel = await openTunnel(proxy.port, target.host, timeoutMs);
    const socket = target.protocol === "wss:" ? await tlsOver(tunnel, target.hostname, proxy.caPem) : tunnel;
    ws = new WebSocket(url, { createConnection: () => socket, handshakeTimeout: timeoutMs });
    const nextMessage = () =>
      new Promise((resolve, reject) => {
        ws.once("message", (data, isBinary) => resolve({ data, isBinary }));
        ws.once("error", reject);
      });
    await new Promise((resolve, reject) => {
      ws.once("open", resolve);
      ws.once("error", reject);
    });
    result.opened = true;

    ws.send("u0p-text");
    result.text = (await nextMessage()).data.toString();

    ws.send(Buffer.from([0, 1, 2, 255]), { binary: true });
    const binary = await nextMessage();
    result.binary = binary.isBinary ? Array.from(binary.data) : null;

    ws.send("x".repeat(1024 * 1024));
    result.bigLength = (await nextMessage()).data.length;

    result.pong = await new Promise((resolve) => {
      ws.once("pong", () => resolve(true));
      ws.ping();
      setTimeout(() => resolve(false), 5000);
    });

    result.closeCode = await new Promise((resolve) => {
      ws.once("close", (code) => resolve(code));
      ws.send("close:4001");
    });
  } catch (error) {
    result.error = error.code || error.message;
  } finally {
    if (ws && ws.readyState === WebSocket.OPEN) ws.terminate();
  }
  return result;
};

module.exports = { request, webSocketSession, openTunnel };
