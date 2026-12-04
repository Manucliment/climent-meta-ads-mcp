import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { test } from "node:test";
import { ACCOUNT, callJson, connect, FAKE_APP_SECRET, FAKE_ENV, FAKE_TOKEN, mockFetch } from "./helpers.js";

const ACT = "act_1234567890";

const insight = (extra) => ({
  spend: "100.50",
  impressions: "20000",
  reach: "15000",
  frequency: "1.333333",
  clicks: "400",
  inline_link_clicks: "300",
  actions: [
    { action_type: "link_click", value: "300" },
    { action_type: "purchase", value: "5" },
    { action_type: "omni_purchase", value: "6" },
    { action_type: "lead", value: "2" },
  ],
  action_values: [{ action_type: "purchase", value: "402" }],
  ...extra,
});

test("tool list: the expected read-only tools and nothing else", async () => {
  const { client } = await connect({ fetch: mockFetch().fetch });
  const { tools } = await client.listTools();
  assert.deepEqual(tools.map((t) => t.name).sort(), [
    "meta_account_summary",
    "meta_ad_sets",
    "meta_ads",
    "meta_campaigns",
    "meta_insights_breakdown",
    "meta_list_accounts",
  ]);
  for (const t of tools) assert.equal(t.annotations?.readOnlyHint, true, t.name);
  assert.match(client.getInstructions(), /cannot change anything/);
  assert.equal((client.getInstructions().match(/climentmedia\.com/g) ?? []).length, 1);
});

test("every request is a GET with the token in the Authorization header, never in the URL", async () => {
  const mock = mockFetch({ "/me/adaccounts": { data: [ACCOUNT] } });
  const { client } = await connect({ fetch: mock.fetch });
  await callJson(client, "meta_list_accounts", {});
  assert.equal(mock.calls.length, 1);
  const call = mock.calls[0];
  assert.equal(call.method, "GET");
  assert.equal(call.headers.authorization, `Bearer ${FAKE_TOKEN}`);
  assert.ok(!call.url.includes(FAKE_TOKEN));
  assert.equal(call.params.access_token, undefined);
  assert.equal(call.params.appsecret_proof, undefined);
});

test("appsecret_proof is sent when META_APP_SECRET is set", async () => {
  const mock = mockFetch({ "/me/adaccounts": { data: [] } });
  const { client } = await connect({ fetch: mock.fetch, env: { ...FAKE_ENV, META_APP_SECRET: FAKE_APP_SECRET } });
  await callJson(client, "meta_list_accounts", {});
  const expected = createHmac("sha256", FAKE_APP_SECRET).update(FAKE_TOKEN).digest("hex");
  assert.equal(mock.calls[0].params.appsecret_proof, expected);
});

test("default Graph API version is v25.0; META_GRAPH_API_VERSION opts in to another one", async () => {
  const mock = mockFetch({ "/me/adaccounts": { data: [] } });
  const { client } = await connect({ fetch: mock.fetch });
  await callJson(client, "meta_list_accounts", {});
  assert.ok(mock.calls[0].url.startsWith("https://graph.facebook.com/v25.0/me/adaccounts?"), mock.calls[0].url);

  const mock27 = mockFetch({ "/me/adaccounts": { data: [] } });
  const c27 = await connect({ fetch: mock27.fetch, env: { ...FAKE_ENV, META_GRAPH_API_VERSION: "v27.0" } });
  const res = await callJson(c27.client, "meta_list_accounts", {});
  assert.equal(res.isError, false, res.text);
  assert.equal(mock27.calls[0].version, "v27.0");
  assert.ok(mock27.calls[0].url.startsWith("https://graph.facebook.com/v27.0/me/adaccounts?"));
});

test("an invalid META_GRAPH_API_VERSION is a clear config error, before any network call", async () => {
  for (const bad of ["v27", "27.0", "v27.0.1", "V27.0", "v27.0/me", "latest"]) {
    const mock = mockFetch();
    const { client } = await connect({ fetch: mock.fetch, env: { ...FAKE_ENV, META_GRAPH_API_VERSION: bad } });
    const res = await callJson(client, "meta_list_accounts", {});
    assert.equal(res.isError, true, bad);
    assert.match(res.text, /Error \(config\): META_GRAPH_API_VERSION must look like v25\.0 or v27\.0/, bad);
    assert.equal(mock.calls.length, 0, bad);
  }
});

test("meta_list_accounts maps accounts and the truncated flag", async () => {
  const mock = mockFetch({
    "/me/adaccounts": (p) => ({ body: { data: [ACCOUNT, { ...ACCOUNT, id: "act_2", account_status: 2 }], paging: { next: "https://graph.facebook.com/next" } } }),
  });
  const { client } = await connect({ fetch: mock.fetch });
  const { json } = await callJson(client, "meta_list_accounts", { max_rows: 1 });
  assert.equal(mock.calls[0].params.limit, "2");
  assert.equal(mock.calls[0].params.fields, "id,account_id,name,currency,timezone_name,account_status");
  assert.deepEqual(json, {
    row_count: 1,
    truncated: true,
    rows: [{ account_id: ACT, name: "Example Store", currency: "EUR", time_zone: "Europe/Madrid", status: "ACTIVE" }],
  });
});

test("meta_account_summary: date preset, metrics, purchases, ROAS and currency", async () => {
  const mock = mockFetch({ [`/${ACT}`]: ACCOUNT, [`/${ACT}/insights`]: { data: [insight()] } });
  const { client } = await connect({ fetch: mock.fetch });
  const { json } = await callJson(client, "meta_account_summary", { account_id: "1234567890", preset: "last_7d" });
  const call = mock.byPath(`/${ACT}/insights`)[0];
  assert.equal(call.params.level, "account");
  assert.equal(call.params.date_preset, "last_7d");
  assert.equal(call.params.time_range, undefined);
  assert.equal(json.currency, "EUR");
  assert.equal(json.spend, 100.5);
  assert.equal(json.ctr, 0.02);
  assert.equal(json.cpc, 0.25);
  assert.equal(json.cpm, 5.03);
  assert.equal(json.frequency, 1.33);
  assert.equal(json.purchases, 5);
  assert.equal(json.purchase_value, 402);
  assert.equal(json.cost_per_purchase, 20.1);
  assert.equal(json.roas, 4);
  assert.equal(json.leads, 2);
  assert.equal(json.cost_per_lead, 50.25);
  assert.deepEqual(Object.keys(json.actions), ["link_click", "omni_purchase", "purchase", "lead"]);
  assert.deepEqual(json.action_values, { purchase: 402 });
});

test("meta_account_summary with a custom range and no delivery: time_range JSON, zeros, null ratios", async () => {
  const mock = mockFetch({ [`/${ACT}`]: ACCOUNT, [`/${ACT}/insights`]: { data: [] } });
  const { client } = await connect({ fetch: mock.fetch });
  const { json } = await callJson(client, "meta_account_summary", { account_id: ACT, since: "2026-11-01", until: "2026-11-30" });
  assert.deepEqual(mock.byPath(`/${ACT}/insights`)[0].params.time_range, { since: "2026-11-01", until: "2026-11-30" });
  assert.equal(json.spend, 0);
  assert.equal(json.cpc, null);
  assert.equal(json.roas, null);
  assert.equal(json.frequency, null);
});

test("meta_campaigns merges configuration and insights, converts budgets, sorts by spend", async () => {
  const mock = mockFetch({
    [`/${ACT}`]: ACCOUNT,
    [`/${ACT}/campaigns`]: {
      data: [
        { id: "11", name: "Prospecting", status: "ACTIVE", effective_status: "ACTIVE", objective: "OUTCOME_SALES", daily_budget: "5000" },
        { id: "12", name: "Idle", status: "PAUSED", effective_status: "PAUSED", objective: "OUTCOME_TRAFFIC" },
      ],
    },
    [`/${ACT}/insights`]: {
      data: [insight({ campaign_id: "11", campaign_name: "Prospecting" }), insight({ campaign_id: "13", campaign_name: "Deleted one", spend: "7" })],
    },
  });
  const { client } = await connect({ fetch: mock.fetch });
  const { json } = await callJson(client, "meta_campaigns", { account_id: ACT });
  const ins = mock.byPath(`/${ACT}/insights`)[0];
  assert.equal(ins.params.level, "campaign");
  assert.equal(ins.params.sort, "spend_descending");
  assert.equal(ins.params.date_preset, "last_30d");
  assert.equal(mock.byPath(`/${ACT}/campaigns`)[0].params.effective_status, undefined);
  assert.deepEqual(json.rows.map((r) => [r.campaign_id, r.spend]), [["11", 100.5], ["13", 7], ["12", 0]]);
  assert.equal(json.rows[0].daily_budget, 50);
  assert.equal(json.rows[0].lifetime_budget, null);
  assert.equal(json.rows[0].objective, "OUTCOME_SALES");
  assert.equal(json.rows[1].status, null);
  assert.equal(json.currency, "EUR");
  assert.equal(json.truncated, false);
});

test("meta_campaigns status=enabled filters the listing and drops insight-only rows", async () => {
  const mock = mockFetch({
    [`/${ACT}`]: { ...ACCOUNT, currency: "JPY" },
    [`/${ACT}/campaigns`]: { data: [{ id: "11", name: "A", effective_status: "ACTIVE", daily_budget: "3000" }] },
    [`/${ACT}/insights`]: { data: [insight({ campaign_id: "99" })] },
  });
  const { client } = await connect({ fetch: mock.fetch });
  const { json } = await callJson(client, "meta_campaigns", { account_id: ACT, status: "enabled" });
  assert.deepEqual(mock.byPath(`/${ACT}/campaigns`)[0].params.effective_status, ["ACTIVE"]);
  assert.equal(json.rows.length, 1);
  assert.equal(json.rows[0].daily_budget, 3000, "JPY has no subunits (offset 1)");
});

test("meta_ad_sets with campaign filter uses the campaign edge and an insights filter", async () => {
  const mock = mockFetch({
    [`/${ACT}`]: ACCOUNT,
    "/555/adsets": { data: [{ id: "21", name: "Broad", effective_status: "ACTIVE", campaign_id: "555", optimization_goal: "OFFSITE_CONVERSIONS", lifetime_budget: "100000" }] },
    [`/${ACT}/insights`]: { data: [insight({ campaign_id: "555", campaign_name: "C", adset_id: "21", adset_name: "Broad" })] },
  });
  const { client } = await connect({ fetch: mock.fetch });
  const { json } = await callJson(client, "meta_ad_sets", { account_id: ACT, campaign_id: "555", max_rows: 10 });
  const ins = mock.byPath(`/${ACT}/insights`)[0];
  assert.equal(ins.params.level, "adset");
  assert.deepEqual(ins.params.filtering, [{ field: "campaign.id", operator: "EQUAL", value: "555" }]);
  assert.equal(ins.params.limit, "11");
  assert.deepEqual(
    { id: json.rows[0].ad_set_id, goal: json.rows[0].optimization_goal, lifetime: json.rows[0].lifetime_budget, campaign: json.rows[0].campaign_name },
    { id: "21", goal: "OFFSITE_CONVERSIONS", lifetime: 1000, campaign: "C" },
  );
});

test("meta_ads returns creative text, title, link, CTA and thumbnail from the different creative shapes", async () => {
  const mock = mockFetch({
    [`/${ACT}`]: ACCOUNT,
    "/21/ads": {
      data: [
        {
          id: "31",
          name: "Link ad",
          effective_status: "ACTIVE",
          adset_id: "21",
          campaign_id: "555",
          creative: {
            id: "41",
            thumbnail_url: "https://scontent.example.com/thumb.jpg",
            object_story_spec: { link_data: { message: "Body text", name: "Headline", link: "https://example.com/p", call_to_action: { type: "SHOP_NOW" } } },
          },
        },
        {
          id: "32",
          name: "Dynamic ad",
          effective_status: "PAUSED",
          adset_id: "21",
          campaign_id: "555",
          creative: { id: "42", asset_feed_spec: { bodies: [{ text: "B1" }, { text: "B2" }], titles: [{ text: "T1" }], link_urls: [{ website_url: "https://example.com/d" }] } },
        },
      ],
    },
    [`/${ACT}/insights`]: { data: [insight({ ad_id: "32", adset_id: "21", adset_name: "Broad", campaign_id: "555", campaign_name: "C" })] },
  });
  const { client } = await connect({ fetch: mock.fetch });
  const { json } = await callJson(client, "meta_ads", { account_id: ACT, ad_set_id: "21" });
  assert.match(mock.byPath("/21/ads")[0].params.fields, /creative\{id,title,body,thumbnail_url/);
  assert.deepEqual(mock.byPath(`/${ACT}/insights`)[0].params.filtering, [{ field: "adset.id", operator: "EQUAL", value: "21" }]);
  const [dynamic, link] = json.rows;
  assert.equal(dynamic.ad_id, "32");
  assert.equal(dynamic.body, "B1");
  assert.equal(dynamic.title, "T1");
  assert.equal(dynamic.link_url, "https://example.com/d");
  assert.deepEqual(dynamic.variants, { bodies: ["B1", "B2"], titles: ["T1"] });
  assert.equal(dynamic.ad_set_name, "Broad");
  assert.equal(dynamic.spend, 100.5);
  assert.deepEqual(
    { body: link.body, title: link.title, link: link.link_url, cta: link.call_to_action, thumb: link.thumbnail_url, spend: link.spend },
    { body: "Body text", title: "Headline", link: "https://example.com/p", cta: "SHOP_NOW", thumb: "https://scontent.example.com/thumb.jpg", spend: 0 },
  );
});

test("meta_insights_breakdown: placement = publisher_platform + platform_position at campaign level", async () => {
  const mock = mockFetch({
    [`/${ACT}`]: ACCOUNT,
    [`/${ACT}/insights`]: {
      data: [
        insight({ publisher_platform: "instagram", platform_position: "reels", campaign_id: "11", campaign_name: "C", spend: "10" }),
        insight({ publisher_platform: "facebook", platform_position: "feed", campaign_id: "11", campaign_name: "C", spend: "30" }),
      ],
    },
  });
  const { client } = await connect({ fetch: mock.fetch });
  const { json } = await callJson(client, "meta_insights_breakdown", { account_id: ACT, breakdown: "placement", level: "campaign" });
  const call = mock.byPath(`/${ACT}/insights`)[0];
  assert.equal(call.params.breakdowns, "publisher_platform,platform_position");
  assert.equal(call.params.level, "campaign");
  assert.match(call.params.fields, /^campaign_id,campaign_name,spend,/);
  assert.deepEqual(json.rows.map((r) => [r.publisher_platform, r.platform_position, r.spend]), [["facebook", "feed", 30], ["instagram", "reels", 10]]);
  assert.equal(json.rows[0].campaign_id, "11");
});

test("meta_insights_breakdown: age_gender at ad set level renames ids and accepts only known breakdowns", async () => {
  const mock = mockFetch({
    [`/${ACT}`]: ACCOUNT,
    [`/${ACT}/insights`]: { data: [insight({ age: "25-34", gender: "female", adset_id: "21", adset_name: "Broad", campaign_id: "1", campaign_name: "C" })] },
  });
  const { client } = await connect({ fetch: mock.fetch });
  const { json } = await callJson(client, "meta_insights_breakdown", { account_id: ACT, breakdown: "age_gender", level: "adset" });
  assert.equal(mock.byPath(`/${ACT}/insights`)[0].params.breakdowns, "age,gender");
  assert.equal(json.rows[0].age, "25-34");
  assert.equal(json.rows[0].ad_set_id, "21");
  assert.equal(json.rows[0].ad_set_name, "Broad");
  const bad = await client.callTool({ name: "meta_insights_breakdown", arguments: { account_id: ACT, breakdown: "hourly" } });
  assert.equal(bad.isError, true);
});

test("IDs are validated: no path injection reaches fetch", async () => {
  const mock = mockFetch();
  const { client } = await connect({ fetch: mock.fetch });
  for (const account_id of ["act_123/campaigns?method=post", "../me", "act_abc", "123 456"]) {
    const res = await callJson(client, "meta_campaigns", { account_id });
    assert.equal(res.isError, true, account_id);
    assert.match(res.text, /act_1234567890/);
  }
  const res = await callJson(client, "meta_ads", { account_id: ACT, ad_set_id: "21/copies" });
  assert.match(res.text, /numeric ID/);
  assert.equal(mock.calls.length, 0);
});
