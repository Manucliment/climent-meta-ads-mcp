import { z } from "zod";
import { accountStatus } from "./client.js";
import { normalizeAccountId, normalizeNumericId } from "./config.js";
import { DATE_PRESETS, describeDateRange, parseDateRange } from "./dates.js";

export const DEFAULT_MAX_ROWS = 50;
export const MAX_ROWS = 500;
const ADS_PAGE_CAP = 200; // ads carry creative payloads; keep a single page reasonable

// ---------- shared argument schemas (same names as the Google Ads server) ----------

const accountArgs = {
  account_id: z.string().describe("Meta ad account ID, e.g. act_1234567890 (the act_ prefix is optional)."),
};

const dateArgs = {
  preset: z.enum(DATE_PRESETS).optional().describe("Date preset in the ad account time zone (default last_30d; last_N excludes today). Use either preset or since+until."),
  since: z.string().optional().describe("Start date, YYYY-MM-DD, inclusive."),
  until: z.string().optional().describe("End date, YYYY-MM-DD, inclusive."),
};

const maxRowsArg = {
  max_rows: z.number().int().min(1).max(MAX_ROWS).optional().describe(`Maximum rows to return (default ${DEFAULT_MAX_ROWS}, max ${MAX_ROWS}).`),
};

const statusArg = {
  status: z
    .enum(["enabled", "not_removed"])
    .optional()
    .describe("enabled = only items Meta reports as ACTIVE; not_removed (default) = Meta's default listing, which leaves out deleted items."),
};

// ---------- helpers ----------

const INSIGHT_FIELDS = ["spend", "impressions", "reach", "frequency", "clicks", "inline_link_clicks", "actions", "action_values"];

// Currencies whose budgets Meta stores without subunits (offset 1). Everything else uses 100.
// https://developers.facebook.com/docs/marketing-api/currencies
const OFFSET_ONE = new Set(["CLP", "COP", "CRC", "HUF", "ISK", "IDR", "JPY", "KRW", "PYG", "TWD", "VND"]);

/** Insights numbers come as strings; a missing metric on a returned row is 0. */
function metric(v) {
  if (v === undefined || v === null || v === "") return 0;
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
}

function round(n, digits) {
  const f = 10 ** digits;
  return Math.round(n * f) / f;
}

/** Budget in minor units -> account currency. Absent stays null (not 0). */
export function budgetToCurrency(value, currency) {
  if (value === undefined || value === null || value === "") return null;
  const n = Number(value);
  if (!Number.isFinite(n)) return null;
  return round(n / (OFFSET_ONE.has(String(currency).toUpperCase()) ? 1 : 100), 2);
}

/** [{action_type, value}] -> { type: number }, biggest first, capped. */
function actionMap(list, cap = 15) {
  if (!Array.isArray(list)) return {};
  return Object.fromEntries(
    list
      .filter((a) => a && typeof a.action_type === "string")
      .map((a) => [a.action_type, round(metric(a.value), 2)])
      .sort((x, y) => y[1] - x[1])
      .slice(0, cap),
  );
}

function actionValue(list, type) {
  if (!Array.isArray(list)) return 0;
  const hit = list.find((a) => a?.action_type === type);
  return hit ? metric(hit.value) : 0;
}

/** @param {any} row an insights row (or undefined when the item had no delivery) */
export function mapInsight(row = {}) {
  const spend = metric(row.spend);
  const impressions = metric(row.impressions);
  const clicks = metric(row.clicks);
  const linkClicks = metric(row.inline_link_clicks);
  const purchases = actionValue(row.actions, "purchase");
  const purchaseValue = actionValue(row.action_values, "purchase");
  const leads = actionValue(row.actions, "lead");
  return {
    spend: round(spend, 2),
    impressions,
    reach: metric(row.reach),
    frequency: row.frequency !== undefined ? round(metric(row.frequency), 2) : null,
    clicks,
    link_clicks: linkClicks,
    ctr: impressions ? round(clicks / impressions, 4) : null,
    cpc: clicks ? round(spend / clicks, 2) : null,
    cpm: impressions ? round((spend / impressions) * 1000, 2) : null,
    purchases: round(purchases, 2),
    purchase_value: round(purchaseValue, 2),
    cost_per_purchase: purchases ? round(spend / purchases, 2) : null,
    roas: spend ? round(purchaseValue / spend, 2) : null,
    leads: round(leads, 2),
    cost_per_lead: leads ? round(spend / leads, 2) : null,
    actions: actionMap(row.actions),
  };
}

/** @param {import("./dates.js").DateRange} range */
function dateParams(range) {
  return range.kind === "preset" ? { date_preset: range.preset } : { time_range: { since: range.since, until: range.until } };
}

const ACTIONS_NOTE =
  "purchases/leads use Meta's deduplicated 'purchase' and 'lead' action types. The actions object lists raw action types, which overlap (purchase, omni_purchase, offsite_conversion.fb_pixel_purchase): do not add them up.";

function envelope({ accountId, currency, range, rows, truncated, notes = [] }) {
  const allNotes = [...notes];
  if (truncated) allNotes.push("More rows exist than were returned. Raise max_rows or add filters.");
  return {
    account_id: accountId,
    currency,
    ...(range ? { date_range: describeDateRange(range) } : {}),
    row_count: rows.length,
    truncated,
    rows,
    ...(allNotes.length ? { notes: allNotes } : {}),
  };
}

function optionalId(value, field) {
  return value === undefined || value === "" ? undefined : normalizeNumericId(value, field);
}

function filtering(entries) {
  const f = entries.filter(Boolean);
  return f.length ? f : undefined;
}

/**
 * Merge an object list (configuration) with insights rows (performance) by ID, sort by spend, cap.
 * @param {{ items: any[], insights: any[], idKey: string, mapItem: (item: any) => object, mapInsightOnly: (row: any) => object,
 *   onlyListed: boolean, maxRows: number, truncatedSources: boolean }} p
 */
function mergeBySpend({ items, insights, idKey, mapItem, mapInsightOnly, onlyListed, maxRows, truncatedSources }) {
  const byId = new Map();
  for (const ins of insights) byId.set(String(ins[idKey]), ins);
  const rows = [];
  const seen = new Set();
  for (const item of items) {
    const id = String(item.id);
    seen.add(id);
    rows.push({ ...mapItem(item), ...mapInsight(byId.get(id)) });
  }
  if (!onlyListed) {
    for (const ins of insights) {
      const id = String(ins[idKey]);
      if (!seen.has(id)) rows.push({ ...mapInsightOnly(ins), ...mapInsight(ins) });
    }
  }
  rows.sort((a, b) => b.spend - a.spend);
  return { rows: rows.slice(0, maxRows), truncated: truncatedSources || rows.length > maxRows };
}

const BREAKDOWNS = {
  age: ["age"],
  gender: ["gender"],
  age_gender: ["age", "gender"],
  country: ["country"],
  region: ["region"],
  platform: ["publisher_platform"],
  placement: ["publisher_platform", "platform_position"],
};

const LEVEL_FIELDS = {
  account: [],
  campaign: ["campaign_id", "campaign_name"],
  adset: ["campaign_id", "campaign_name", "adset_id", "adset_name"],
  ad: ["campaign_id", "campaign_name", "adset_id", "adset_name", "ad_id", "ad_name"],
};

/** Text, title and link of a creative, from wherever Meta put them. */
export function creativeSummary(c) {
  if (!c) return { creative_id: null, title: null, body: null, link_url: null, call_to_action: null, thumbnail_url: null, variants: null };
  const oss = c.object_story_spec ?? {};
  const link = oss.link_data ?? {};
  const video = oss.video_data ?? {};
  const afs = c.asset_feed_spec ?? {};
  const texts = (list) => (Array.isArray(list) ? list.map((x) => x?.text).filter((t) => typeof t === "string").slice(0, 5) : []);
  const bodies = texts(afs.bodies);
  const titles = texts(afs.titles);
  return {
    creative_id: c.id ?? null,
    title: c.title ?? link.name ?? video.title ?? titles[0] ?? null,
    body: c.body ?? link.message ?? video.message ?? bodies[0] ?? null,
    link_url: link.link ?? video.call_to_action?.value?.link ?? afs.link_urls?.[0]?.website_url ?? null,
    call_to_action: c.call_to_action_type ?? link.call_to_action?.type ?? video.call_to_action?.type ?? null,
    thumbnail_url: c.thumbnail_url ?? null,
    variants: bodies.length > 1 || titles.length > 1 ? { bodies, titles } : null,
  };
}

// ---------- tool definitions ----------

/** @param {import("./client.js").MetaAdsClient} client */
export function toolDefinitions(client) {
  return [
    {
      name: "meta_list_accounts",
      title: "List Meta ad accounts",
      description: "List the Meta ad accounts the access token can read, with name, currency, time zone and status.",
      inputSchema: { max_rows: z.number().int().min(1).max(MAX_ROWS).optional().describe("Maximum accounts to return (default 50).") },
      handler: async (args) => {
        const maxRows = args.max_rows ?? DEFAULT_MAX_ROWS;
        const { rows, truncated } = await client.list("/me/adaccounts", { fields: "id,account_id,name,currency,timezone_name,account_status" }, maxRows);
        return {
          row_count: rows.length,
          truncated,
          rows: rows.map((a) => ({
            account_id: a.id ?? (a.account_id ? `act_${a.account_id}` : null),
            name: a.name ?? null,
            currency: a.currency ?? null,
            time_zone: a.timezone_name ?? null,
            status: accountStatus(a.account_status),
          })),
        };
      },
    },
    {
      name: "meta_account_summary",
      title: "Meta ad account summary",
      description:
        "Totals for one Meta ad account over a date range: spend, impressions, reach, frequency, clicks, link clicks, CTR, CPC, CPM, purchases, purchase value, ROAS, leads and the main action types, in the account currency.",
      inputSchema: { ...accountArgs, ...dateArgs },
      handler: async (args) => {
        const accountId = normalizeAccountId(args.account_id);
        const range = parseDateRange(args);
        const info = await client.accountInfo(accountId);
        const json = await client.get(`/${accountId}/insights`, { level: "account", fields: INSIGHT_FIELDS.join(","), ...dateParams(range) });
        const row = Array.isArray(json.data) ? json.data[0] : undefined;
        return {
          account_id: accountId,
          name: info.name,
          currency: info.currency,
          time_zone: info.time_zone,
          date_range: describeDateRange(range),
          ...mapInsight(row),
          action_values: actionMap(row?.action_values),
          notes: [ACTIONS_NOTE],
        };
      },
    },
    {
      name: "meta_campaigns",
      title: "Meta campaigns with performance",
      description:
        "Campaigns of one Meta ad account with status, objective, budget and performance for a date range, sorted by spend. Money in the account currency.",
      inputSchema: { ...accountArgs, ...dateArgs, ...statusArg, ...maxRowsArg },
      handler: async (args) => {
        const accountId = normalizeAccountId(args.account_id);
        const range = parseDateRange(args);
        const maxRows = args.max_rows ?? DEFAULT_MAX_ROWS;
        const info = await client.accountInfo(accountId);
        const onlyEnabled = args.status === "enabled";
        const list = await client.list(
          `/${accountId}/campaigns`,
          {
            fields: "id,name,status,effective_status,objective,daily_budget,lifetime_budget,bid_strategy,buying_type",
            effective_status: onlyEnabled ? ["ACTIVE"] : undefined,
          },
          maxRows,
        );
        const ins = await client.list(
          `/${accountId}/insights`,
          { level: "campaign", fields: ["campaign_id", "campaign_name", ...INSIGHT_FIELDS].join(","), sort: "spend_descending", ...dateParams(range) },
          maxRows,
        );
        const merged = mergeBySpend({
          items: list.rows,
          insights: ins.rows,
          idKey: "campaign_id",
          onlyListed: onlyEnabled,
          maxRows,
          truncatedSources: list.truncated || ins.truncated,
          mapItem: (c) => ({
            campaign_id: String(c.id),
            name: c.name ?? null,
            status: c.effective_status ?? c.status ?? null,
            objective: c.objective ?? null,
            daily_budget: budgetToCurrency(c.daily_budget, info.currency),
            lifetime_budget: budgetToCurrency(c.lifetime_budget, info.currency),
            bid_strategy: c.bid_strategy ?? null,
          }),
          mapInsightOnly: (r) => ({ campaign_id: String(r.campaign_id), name: r.campaign_name ?? null, status: null }),
        });
        return envelope({
          accountId,
          currency: info.currency,
          range,
          ...merged,
          notes: ["Budgets are null when set at ad set level (no campaign budget).", ACTIONS_NOTE],
        });
      },
    },
    {
      name: "meta_ad_sets",
      title: "Meta ad sets with performance",
      description:
        "Ad sets of one Meta ad account (optionally one campaign) with status, optimization goal, budget and performance for a date range, sorted by spend.",
      inputSchema: {
        ...accountArgs,
        campaign_id: z.string().optional().describe("Optional campaign ID to filter by."),
        ...dateArgs,
        ...statusArg,
        ...maxRowsArg,
      },
      handler: async (args) => {
        const accountId = normalizeAccountId(args.account_id);
        const campaignId = optionalId(args.campaign_id, "campaign_id");
        const range = parseDateRange(args);
        const maxRows = args.max_rows ?? DEFAULT_MAX_ROWS;
        const info = await client.accountInfo(accountId);
        const onlyEnabled = args.status === "enabled";
        const list = await client.list(
          campaignId ? `/${campaignId}/adsets` : `/${accountId}/adsets`,
          {
            fields: "id,name,status,effective_status,campaign_id,optimization_goal,billing_event,daily_budget,lifetime_budget,bid_strategy",
            effective_status: onlyEnabled ? ["ACTIVE"] : undefined,
          },
          maxRows,
        );
        const ins = await client.list(
          `/${accountId}/insights`,
          {
            level: "adset",
            fields: ["campaign_id", "campaign_name", "adset_id", "adset_name", ...INSIGHT_FIELDS].join(","),
            sort: "spend_descending",
            filtering: filtering([campaignId && { field: "campaign.id", operator: "EQUAL", value: campaignId }]),
            ...dateParams(range),
          },
          maxRows,
        );
        const names = new Map(ins.rows.map((r) => [String(r.campaign_id), r.campaign_name]));
        const merged = mergeBySpend({
          items: list.rows,
          insights: ins.rows,
          idKey: "adset_id",
          onlyListed: onlyEnabled,
          maxRows,
          truncatedSources: list.truncated || ins.truncated,
          mapItem: (s) => ({
            ad_set_id: String(s.id),
            name: s.name ?? null,
            status: s.effective_status ?? s.status ?? null,
            optimization_goal: s.optimization_goal ?? null,
            daily_budget: budgetToCurrency(s.daily_budget, info.currency),
            lifetime_budget: budgetToCurrency(s.lifetime_budget, info.currency),
            campaign_id: s.campaign_id != null ? String(s.campaign_id) : null,
            campaign_name: names.get(String(s.campaign_id)) ?? null,
          }),
          mapInsightOnly: (r) => ({
            ad_set_id: String(r.adset_id),
            name: r.adset_name ?? null,
            status: null,
            campaign_id: r.campaign_id != null ? String(r.campaign_id) : null,
            campaign_name: r.campaign_name ?? null,
          }),
        });
        return envelope({ accountId, currency: info.currency, range, ...merged, notes: [ACTIONS_NOTE] });
      },
    },
    {
      name: "meta_ads",
      title: "Meta ads with creative and performance",
      description:
        "Ads of one Meta ad account (optionally one campaign or ad set) with status, creative title, body text, link, call to action, thumbnail URL and performance for a date range, sorted by spend.",
      inputSchema: {
        ...accountArgs,
        campaign_id: z.string().optional().describe("Optional campaign ID to filter by."),
        ad_set_id: z.string().optional().describe("Optional ad set ID to filter by."),
        ...dateArgs,
        ...statusArg,
        ...maxRowsArg,
      },
      handler: async (args) => {
        const accountId = normalizeAccountId(args.account_id);
        const campaignId = optionalId(args.campaign_id, "campaign_id");
        const adSetId = optionalId(args.ad_set_id, "ad_set_id");
        const range = parseDateRange(args);
        const maxRows = args.max_rows ?? DEFAULT_MAX_ROWS;
        const info = await client.accountInfo(accountId);
        const onlyEnabled = args.status === "enabled";
        const listPath = adSetId ? `/${adSetId}/ads` : campaignId ? `/${campaignId}/ads` : `/${accountId}/ads`;
        const list = await client.list(
          listPath,
          {
            fields:
              "id,name,status,effective_status,adset_id,campaign_id,creative{id,title,body,thumbnail_url,call_to_action_type,object_story_spec,asset_feed_spec}",
            effective_status: onlyEnabled ? ["ACTIVE"] : undefined,
          },
          Math.min(maxRows, ADS_PAGE_CAP),
        );
        const ins = await client.list(
          `/${accountId}/insights`,
          {
            level: "ad",
            fields: ["campaign_id", "campaign_name", "adset_id", "adset_name", "ad_id", "ad_name", ...INSIGHT_FIELDS].join(","),
            sort: "spend_descending",
            filtering: filtering([
              campaignId && { field: "campaign.id", operator: "EQUAL", value: campaignId },
              adSetId && { field: "adset.id", operator: "EQUAL", value: adSetId },
            ]),
            ...dateParams(range),
          },
          maxRows,
        );
        const insById = new Map(ins.rows.map((r) => [String(r.ad_id), r]));
        const merged = mergeBySpend({
          items: list.rows,
          insights: ins.rows,
          idKey: "ad_id",
          onlyListed: onlyEnabled,
          maxRows,
          truncatedSources: list.truncated || ins.truncated,
          mapItem: (a) => ({
            ad_id: String(a.id),
            name: a.name ?? null,
            status: a.effective_status ?? a.status ?? null,
            ad_set_id: a.adset_id != null ? String(a.adset_id) : null,
            ad_set_name: insById.get(String(a.id))?.adset_name ?? null,
            campaign_id: a.campaign_id != null ? String(a.campaign_id) : null,
            campaign_name: insById.get(String(a.id))?.campaign_name ?? null,
            ...creativeSummary(a.creative),
          }),
          mapInsightOnly: (r) => ({
            ad_id: String(r.ad_id),
            name: r.ad_name ?? null,
            status: null,
            ad_set_id: r.adset_id != null ? String(r.adset_id) : null,
            ad_set_name: r.adset_name ?? null,
            campaign_id: r.campaign_id != null ? String(r.campaign_id) : null,
            campaign_name: r.campaign_name ?? null,
            ...creativeSummary(null),
          }),
        });
        return envelope({
          accountId,
          currency: info.currency,
          range,
          ...merged,
          notes: [
            "thumbnail_url is a temporary signed link from Meta's CDN and expires.",
            "Ads that spent in the range but were not in the listed page have no creative fields; filter by ad set to see them.",
            ACTIONS_NOTE,
          ],
        });
      },
    },
    {
      name: "meta_insights_breakdown",
      title: "Meta insights by age, gender, country, platform or placement",
      description:
        "Performance of one Meta ad account split by a breakdown (age, gender, age_gender, country, region, platform, placement) for a date range, at account, campaign, ad set or ad level, sorted by spend.",
      inputSchema: {
        ...accountArgs,
        breakdown: z.enum(/** @type {[string, ...string[]]} */ (Object.keys(BREAKDOWNS))).describe("How to split the results. placement = publisher_platform + platform_position."),
        level: z.enum(["account", "campaign", "adset", "ad"]).optional().describe("Aggregation level (default account)."),
        campaign_id: z.string().optional().describe("Optional campaign ID to filter by."),
        ad_set_id: z.string().optional().describe("Optional ad set ID to filter by."),
        ...dateArgs,
        ...maxRowsArg,
      },
      handler: async (args) => {
        const accountId = normalizeAccountId(args.account_id);
        const campaignId = optionalId(args.campaign_id, "campaign_id");
        const adSetId = optionalId(args.ad_set_id, "ad_set_id");
        const range = parseDateRange(args);
        const maxRows = args.max_rows ?? DEFAULT_MAX_ROWS;
        const level = args.level ?? "account";
        const breakdowns = BREAKDOWNS[/** @type {keyof typeof BREAKDOWNS} */ (args.breakdown)];
        const info = await client.accountInfo(accountId);
        const ins = await client.list(
          `/${accountId}/insights`,
          {
            level,
            breakdowns: breakdowns.join(","),
            fields: [...LEVEL_FIELDS[/** @type {keyof typeof LEVEL_FIELDS} */ (level)], ...INSIGHT_FIELDS].join(","),
            sort: "spend_descending",
            filtering: filtering([
              campaignId && { field: "campaign.id", operator: "EQUAL", value: campaignId },
              adSetId && { field: "adset.id", operator: "EQUAL", value: adSetId },
            ]),
            ...dateParams(range),
          },
          maxRows,
        );
        const rows = ins.rows.map((r) => {
          const keys = Object.fromEntries(breakdowns.map((b) => [b, r[b] ?? null]));
          const ids = Object.fromEntries(LEVEL_FIELDS[/** @type {keyof typeof LEVEL_FIELDS} */ (level)].map((f) => [f.replace(/^adset_/, "ad_set_"), r[f] ?? null]));
          return { ...keys, ...ids, ...mapInsight(r) };
        });
        rows.sort((a, b) => b.spend - a.spend);
        return envelope({
          accountId,
          currency: info.currency,
          range,
          rows,
          truncated: ins.truncated,
          notes: [
            `Breakdown: ${breakdowns.join(" + ")}. Reach is not additive across rows.`,
            "Meta may model or withhold some breakdown values for privacy; rows can add up to less than the account total.",
            ACTIONS_NOTE,
          ],
        });
      },
    },
  ];
}
