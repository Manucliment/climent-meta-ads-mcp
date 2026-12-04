import { createHash, timingSafeEqual } from "node:crypto";
import { createServer as createHttpServer } from "node:http";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";

export const MIN_BEARER_LENGTH = 32;
const MAX_BODY_BYTES = 1_000_000;

/** Constant-time comparison of two strings (hashes first so lengths do not leak). */
export function safeEqual(a, b) {
  const ha = createHash("sha256").update(String(a)).digest();
  const hb = createHash("sha256").update(String(b)).digest();
  return timingSafeEqual(ha, hb);
}

/** @param {import("node:http").IncomingMessage} req @param {string} expected */
export function isAuthorized(req, expected) {
  const header = req.headers.authorization;
  if (typeof header !== "string") return false;
  const m = /^Bearer\s+(\S+)\s*$/i.exec(header);
  if (!m) return false;
  return safeEqual(m[1], expected);
}

function sendJson(res, status, body, headers = {}) {
  res.writeHead(status, { "content-type": "application/json", ...headers });
  res.end(JSON.stringify(body));
}

function jsonRpcError(res, status, code, message, headers) {
  sendJson(res, status, { jsonrpc: "2.0", error: { code, message }, id: null }, headers);
}

/** @param {import("node:http").IncomingMessage} req */
function readBody(req) {
  return new Promise((resolve, reject) => {
    let size = 0;
    /** @type {Buffer[]} */
    const chunks = [];
    req.on("data", (chunk) => {
      size += chunk.length;
      if (size > MAX_BODY_BYTES) {
        reject(Object.assign(new Error("body too large"), { status: 413 }));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
    req.on("error", reject);
  });
}

/**
 * Stateless Streamable HTTP server protected by a static bearer token.
 * A fresh MCP server instance handles each POST, so no state is shared between requests.
 * @param {{ createMcpServer: () => import("@modelcontextprotocol/sdk/server/mcp.js").McpServer,
 *   bearerToken: string | undefined, host?: string, port?: number, path?: string,
 *   log?: (msg: string) => void }} opts
 * @returns {Promise<{ url: string, close: () => Promise<void>, server: import("node:http").Server }>}
 */
export async function startHttpServer({ createMcpServer, bearerToken, host = "127.0.0.1", port = 3000, path = "/mcp", log = () => {} }) {
  if (typeof bearerToken !== "string" || bearerToken.length < MIN_BEARER_LENGTH) {
    throw new Error(
      `MCP_HTTP_BEARER_TOKEN must be set to a random secret of at least ${MIN_BEARER_LENGTH} characters ` +
        "(for example the output of: openssl rand -hex 32). HTTP mode refuses to start without it.",
    );
  }
  const httpServer = createHttpServer(async (req, res) => {
    try {
      const url = new URL(req.url ?? "/", "http://localhost");
      if (url.pathname === "/healthz" && req.method === "GET") {
        sendJson(res, 200, { ok: true });
        return;
      }
      if (url.pathname !== path) {
        sendJson(res, 404, { error: "not found" });
        return;
      }
      if (!isAuthorized(req, bearerToken)) {
        jsonRpcError(res, 401, -32001, "Unauthorized: send Authorization: Bearer <MCP_HTTP_BEARER_TOKEN>.", {
          "www-authenticate": 'Bearer realm="mcp"',
        });
        return;
      }
      if (req.method !== "POST") {
        jsonRpcError(res, 405, -32000, "Method not allowed: this server is stateless, use POST.", { allow: "POST" });
        return;
      }
      let body;
      try {
        const raw = await readBody(req);
        body = JSON.parse(raw);
      } catch (err) {
        const status = /** @type {any} */ (err)?.status === 413 ? 413 : 400;
        jsonRpcError(res, status, -32700, status === 413 ? "Request body too large." : "Parse error: body must be JSON.");
        return;
      }
      const mcp = createMcpServer();
      const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
      res.on("close", () => {
        transport.close().catch(() => {});
        mcp.close().catch(() => {});
      });
      await mcp.connect(transport);
      await transport.handleRequest(req, res, body);
    } catch (err) {
      log(`request failed: ${err instanceof Error ? err.name : "error"}`);
      if (!res.headersSent) jsonRpcError(res, 500, -32603, "Internal server error.");
      else res.end();
    }
  });
  await new Promise((resolve, reject) => {
    httpServer.once("error", reject);
    httpServer.listen(port, host, () => resolve(undefined));
  });
  const address = /** @type {import("node:net").AddressInfo} */ (httpServer.address());
  const shownHost = address.family === "IPv6" ? `[${address.address}]` : address.address;
  const url = `http://${shownHost}:${address.port}${path}`;
  log(`listening on ${url}`);
  return {
    url,
    server: httpServer,
    close: () => new Promise((resolve) => httpServer.close(() => resolve(undefined))),
  };
}
