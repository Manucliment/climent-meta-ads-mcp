import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { createServer } from "../src/server.js";

// Fake credentials: obviously not real, and never read from disk.
export const FAKE_TOKEN = "EAAFakeTokenForTestsOnly0000000000000000";
export const FAKE_APP_SECRET = "fake-app-secret-for-tests-0000";
export const FAKE_ENV = Object.freeze({ META_ACCESS_TOKEN: FAKE_TOKEN });

export const BASE = "https://graph.facebook.com/v26.0";

/**
 * A fetch double that answers by path (without query string). Every call is recorded with its
 * parsed query parameters (JSON values decoded).
 * @param {Record<string, any | ((params: Record<string, any>) => { status?: number, body: any })>} routes
 */
export function mockFetch(routes = {}) {
  /** @type {Array<{ url: string, path: string, method: string, headers: Record<string, string>, params: Record<string, any> }>} */
  const calls = [];
  const fetchImpl = async (input, init = {}) => {
    const url = new URL(String(input));
    const params = {};
    for (const [k, v] of url.searchParams) {
      try {
        params[k] = /^[[{]/.test(v) ? JSON.parse(v) : v;
      } catch {
        params[k] = v;
      }
    }
    const version = (/^\/(v\d+\.\d)\//.exec(url.pathname) ?? [])[1];
    const path = url.pathname.replace(/^\/v\d+\.\d/, "");
    calls.push({ url: String(input), version, path, method: init.method ?? "GET", headers: init.headers ?? {}, params });
    const route = routes[path];
    let reply;
    if (typeof route === "function") reply = route(params);
    else if (route !== undefined) reply = { body: route };
    else reply = { status: 400, body: { error: { message: `unmocked ${path}`, type: "Test", code: 999 } } };
    return new Response(JSON.stringify(reply.body), { status: reply.status ?? 200, headers: { "content-type": "application/json" } });
  };
  return { fetch: fetchImpl, calls, byPath: (p) => calls.filter((c) => c.path === p) };
}

export const ACCOUNT = { id: "act_1234567890", account_id: "1234567890", name: "Example Store", currency: "EUR", timezone_name: "Europe/Madrid", account_status: 1 };

export async function connect({ env = FAKE_ENV, fetch } = {}) {
  const server = createServer({ env: { ...env }, fetch });
  const client = new Client({ name: "test", version: "0.0.0" });
  const [a, b] = InMemoryTransport.createLinkedPair();
  await Promise.all([server.connect(a), client.connect(b)]);
  return { client, server };
}

export async function callJson(client, name, args) {
  const res = await client.callTool({ name, arguments: args });
  const text = res.content?.[0]?.text ?? "";
  if (res.isError) return { isError: true, text };
  return { isError: false, json: JSON.parse(text), text };
}
