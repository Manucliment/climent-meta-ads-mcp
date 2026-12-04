import assert from "node:assert/strict";
import { test } from "node:test";
import { ACCOUNT, callJson, connect, FAKE_APP_SECRET, FAKE_ENV, FAKE_TOKEN, mockFetch } from "./helpers.js";

const ACT = "act_1234567890";

function failing(error, status = 400) {
  return mockFetch({ [`/${ACT}`]: () => ({ status, body: { error: { type: "OAuthException", fbtrace_id: "trace-fake-1", ...error } } }) });
}

async function run(mock, env = FAKE_ENV) {
  const { client } = await connect({ fetch: mock.fetch, env });
  return callJson(client, "meta_campaigns", { account_id: ACT });
}

test("missing META_ACCESS_TOKEN: clear tool error, no network call", async () => {
  const mock = mockFetch();
  const res = await run(mock, {});
  assert.equal(res.isError, true);
  assert.match(res.text, /Error \(config\): Missing environment variable: META_ACCESS_TOKEN\./);
  assert.match(res.text, /ads_read/);
  assert.equal(mock.calls.length, 0);
});

test("expired token (190/463)", async () => {
  const res = await run(failing({ code: 190, error_subcode: 463, message: "Session has expired." }, 401));
  assert.match(res.text, /Error \(auth\): Meta rejected the access token \(expired\)/);
  assert.match(res.text, /trace-fake-1/);
});

test("permission errors point at ads_read and asset assignment", async () => {
  for (const code of [10, 200, 294]) {
    const res = await run(failing({ code, message: "Permission error" }, 403));
    assert.match(res.text, /Error \(permission_denied\)/, String(code));
    assert.match(res.text, /Assign assets/);
  }
  const res = await run(failing({ code: 100, error_subcode: 33, message: "Unsupported get request." }));
  assert.match(res.text, /Error \(permission_denied\): Not found, or this token cannot see it/);
});

test("rate limits", async () => {
  for (const code of [4, 17, 613, 80000, 80004]) {
    const res = await run(failing({ code, message: "User request limit reached" }));
    assert.match(res.text, /Error \(rate_limit\)/, String(code));
    assert.match(res.text, /Limited access tier/);
  }
});

test("appsecret_proof required", async () => {
  const res = await run(failing({ code: 100, message: "API calls from the server require an appsecret_proof argument" }));
  assert.match(res.text, /Error \(config\).*appsecret_proof/);
  assert.match(res.text, /META_APP_SECRET/);
});

test("too much data", async () => {
  const res = await run(failing({ code: 1, message: "Please reduce the amount of data you're asking for, then retry your request" }, 500));
  assert.match(res.text, /shorten the date range/);
});

test("an API error that echoes credentials is redacted", async () => {
  const leak = `bad token ${FAKE_TOKEN} secret ${FAKE_APP_SECRET} url https://graph.facebook.com/x?access_token=${FAKE_TOKEN}`;
  const res = await run(failing({ code: 999, message: leak }), { ...FAKE_ENV, META_APP_SECRET: FAKE_APP_SECRET });
  assert.equal(res.isError, true);
  assert.ok(!res.text.includes(FAKE_TOKEN));
  assert.ok(!res.text.includes(FAKE_APP_SECRET));
  assert.match(res.text, /\[REDACTED\]/);
});

test("account info is cached: a second tool call does not refetch it", async () => {
  const mock = mockFetch({ [`/${ACT}`]: ACCOUNT, [`/${ACT}/insights`]: { data: [] } });
  const { client } = await connect({ fetch: mock.fetch });
  await callJson(client, "meta_account_summary", { account_id: ACT });
  await callJson(client, "meta_account_summary", { account_id: ACT, preset: "yesterday" });
  assert.equal(mock.byPath(`/${ACT}`).length, 1);
});
