import assert from "node:assert/strict";
import { test } from "node:test";
import { startHttpServer } from "../src/http.js";
import { createServer } from "../src/server.js";
import { FAKE_ENV, mockFetch } from "./helpers.js";

const TOKEN = "test-bearer-token-0123456789abcdef0123456789";

const INIT = {
  jsonrpc: "2.0",
  id: 1,
  method: "initialize",
  params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "t", version: "0" } },
};

async function withServer(fn) {
  const mock = mockFetch();
  const srv = await startHttpServer({
    createMcpServer: () => createServer({ env: { ...FAKE_ENV }, fetch: mock.fetch }),
    bearerToken: TOKEN,
    port: 0,
  });
  try {
    await fn(srv.url, mock);
  } finally {
    await srv.close();
  }
}

function post(url, body, headers = {}) {
  return fetch(url, {
    method: "POST",
    headers: { "content-type": "application/json", accept: "application/json, text/event-stream", ...headers },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
}

test("refuses to start without a long enough bearer token", async () => {
  for (const bearerToken of [undefined, "", "short-token"]) {
    let srv;
    try {
      srv = await startHttpServer({ createMcpServer: () => createServer({ env: {} }), bearerToken, port: 0 });
    } catch (err) {
      assert.match(err.message, /MCP_HTTP_BEARER_TOKEN/);
      continue;
    }
    await srv.close(); // never leave a listening server behind, or the test run hangs
    assert.fail(`started with an invalid bearer token: ${JSON.stringify(bearerToken)}`);
  }
});

test("rejects requests without the bearer token or with a wrong one", async () => {
  await withServer(async (url, mock) => {
    for (const headers of [{}, { authorization: `Bearer ${TOKEN}x` }, { authorization: TOKEN }, { authorization: `Basic ${TOKEN}` }, { authorization: "Bearer " }]) {
      const res = await post(url, INIT, headers);
      assert.equal(res.status, 401, JSON.stringify(headers));
      assert.match(res.headers.get("www-authenticate") ?? "", /Bearer/);
      const body = await res.json();
      assert.equal(body.error.code, -32001);
    }
    assert.equal(mock.calls.length, 0);
  });
});

test("accepts the right bearer token: initialize and tools/list work", async () => {
  await withServer(async (url) => {
    const auth = { authorization: `Bearer ${TOKEN}` };
    const init = await post(url, INIT, auth);
    assert.equal(init.status, 200);
    const initBody = await init.json();
    assert.equal(initBody.result.serverInfo.name, "climent-meta-ads-mcp");
    assert.match(initBody.result.instructions, /read-only|Read-only/i);

    const list = await post(url, { jsonrpc: "2.0", id: 2, method: "tools/list", params: {} }, { ...auth, "mcp-protocol-version": "2025-06-18" });
    assert.equal(list.status, 200);
    const names = (await list.json()).result.tools.map((t) => t.name);
    assert.ok(names.includes("meta_insights_breakdown"));
  });
});

test("other methods, paths and bad bodies", async () => {
  await withServer(async (url) => {
    const auth = { authorization: `Bearer ${TOKEN}` };
    assert.equal((await fetch(url, { method: "GET", headers: auth })).status, 405);
    assert.equal((await fetch(url, { method: "GET" })).status, 401);
    assert.equal((await post(url, "{not json", auth)).status, 400);
    assert.equal((await post(url.replace("/mcp", "/other"), INIT, auth)).status, 404);
    const health = await fetch(url.replace("/mcp", "/healthz"));
    assert.deepEqual(await health.json(), { ok: true });
  });
});
