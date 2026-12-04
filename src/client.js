import { createHmac } from "node:crypto";
import { META_GRAPH_API_HOST } from "./constants.js";
import { assertCredentials, resolveApiVersion } from "./config.js";
import { UserFacingError } from "./errors.js";

// READ-ONLY BY CONSTRUCTION. The only HTTP method in this client is GET, hard-coded below.
// The Graph API writes with POST and DELETE; neither exists in this package.

export class MetaAdsClient {
  /**
   * @param {import("./config.js").MetaConfig} config
   * @param {{ fetch?: typeof fetch }} [deps]
   */
  constructor(config, { fetch: fetchImpl = globalThis.fetch } = {}) {
    this.config = config;
    this.fetch = fetchImpl;
    /** @type {Map<string, any>} */
    this.accountCache = new Map();
  }

  /**
   * appsecret_proof = HMAC-SHA256(key = app secret, message = access token), hex.
   * https://developers.facebook.com/docs/graph-api/securing-requests
   */
  appsecretProof() {
    if (!this.config.appSecret || !this.config.accessToken) return undefined;
    return createHmac("sha256", this.config.appSecret).update(this.config.accessToken).digest("hex");
  }

  /** Every value that must be redacted from output. */
  secrets() {
    return [this.config.accessToken, this.config.appSecret, this.appsecretProof()];
  }

  /**
   * GET a Graph API path built by this package from validated IDs. The token travels in the
   * Authorization header, never in the URL.
   * @param {string} path e.g. "/act_123/insights"
   * @param {Record<string, unknown>} [params]
   */
  async get(path, params = {}) {
    const version = resolveApiVersion(this.config);
    assertCredentials(this.config);
    const url = new URL(`${META_GRAPH_API_HOST}/${version}${path}`);
    for (const [key, value] of Object.entries(params)) {
      if (value === undefined || value === null) continue;
      url.searchParams.set(key, typeof value === "object" ? JSON.stringify(value) : String(value));
    }
    const proof = this.appsecretProof();
    if (proof) url.searchParams.set("appsecret_proof", proof);
    const res = await this.fetch(url.toString(), {
      method: "GET",
      headers: { authorization: `Bearer ${this.config.accessToken}`, accept: "application/json" },
    });
    const text = await res.text();
    let json = null;
    try {
      json = text ? JSON.parse(text) : null;
    } catch {
      json = null;
    }
    if (!res.ok || json?.error) throw metaError(res.status, json);
    return json ?? {};
  }

  /**
   * Fetch one page of an edge with `limit = maxRows + 1` and report whether more exist.
   * @param {string} path
   * @param {Record<string, unknown>} params
   * @param {number} maxRows
   */
  async list(path, params, maxRows) {
    const json = await this.get(path, { ...params, limit: maxRows + 1 });
    const data = Array.isArray(json.data) ? json.data : [];
    return { rows: data.slice(0, maxRows), truncated: data.length > maxRows || Boolean(json.paging?.next) };
  }

  /** Name, currency and time zone of an ad account (cached per process). @param {string} accountId act_... */
  async accountInfo(accountId) {
    if (this.accountCache.has(accountId)) return this.accountCache.get(accountId);
    const a = await this.get(`/${accountId}`, { fields: "id,account_id,name,currency,timezone_name,account_status" });
    const info = {
      account_id: accountId,
      name: a.name ?? null,
      currency: a.currency ?? null,
      time_zone: a.timezone_name ?? null,
      status: accountStatus(a.account_status),
    };
    this.accountCache.set(accountId, info);
    return info;
  }
}

const ACCOUNT_STATUS = {
  1: "ACTIVE",
  2: "DISABLED",
  3: "UNSETTLED",
  7: "PENDING_RISK_REVIEW",
  8: "PENDING_SETTLEMENT",
  9: "IN_GRACE_PERIOD",
  100: "PENDING_CLOSURE",
  101: "CLOSED",
  201: "ANY_ACTIVE",
  202: "ANY_CLOSED",
};

/** @param {unknown} code */
export function accountStatus(code) {
  if (code === undefined || code === null) return null;
  return ACCOUNT_STATUS[/** @type {keyof typeof ACCOUNT_STATUS} */ (Number(code))] ?? String(code);
}

/**
 * Map a Graph API error to a UserFacingError with a concrete fix.
 * https://developers.facebook.com/docs/graph-api/guides/error-handling
 * https://developers.facebook.com/docs/marketing-api/overview/rate-limiting
 * @param {number} status
 * @param {any} json
 */
export function metaError(status, json) {
  const e = json?.error ?? {};
  const code = Number(e.code);
  const sub = Number(e.error_subcode);
  const message = e.error_user_msg || e.message || `HTTP ${status}`;
  const requestId = typeof e.fbtrace_id === "string" ? e.fbtrace_id : undefined;

  if (code === 190 || code === 102) {
    const why = sub === 463 ? "expired" : sub === 460 ? "invalidated by a password change" : "invalid or expired";
    return new UserFacingError(`Meta rejected the access token (${why}): ${message}`, {
      kind: "auth",
      requestId,
      hint: "Generate a new token and update META_ACCESS_TOKEN. A system user token can be set to never expire; user tokens last about 60 days at most.",
    });
  }
  if (/appsecret_proof/i.test(message)) {
    return new UserFacingError(`Meta requires appsecret_proof for this app: ${message}`, {
      kind: "config",
      requestId,
      hint: "Set META_APP_SECRET to your app secret (App settings > Basic). The server then signs every call.",
    });
  }
  if ([4, 17, 32, 613].includes(code) || (code >= 80000 && code <= 80099)) {
    return new UserFacingError(`Meta rate limit reached: ${message}`, {
      kind: "rate_limit",
      requestId,
      hint: "Wait a few minutes and retry with fewer rows or a shorter date range. Apps with the default Limited access tier are heavily rate-limited per ad account.",
    });
  }
  if (code === 10 || code === 294 || (code >= 200 && code <= 299)) {
    return new UserFacingError(`Permission denied: ${message}`, {
      kind: "permission_denied",
      requestId,
      hint:
        "The token needs the ads_read permission, and its user or system user must be assigned to this ad account " +
        "(Business settings > Users > System users > Assign assets). For accounts of other businesses, Meta requires advanced access to ads_read (App Review).",
    });
  }
  if (code === 100 && sub === 33) {
    return new UserFacingError(`Not found, or this token cannot see it: ${message}`, {
      kind: "permission_denied",
      requestId,
      hint: "Check the ID, and that the token's user or system user has access to the ad account. Use meta_list_accounts to see what it can read.",
    });
  }
  if (code === 1 || code === 2 || /reduce the amount of data/i.test(message)) {
    return new UserFacingError(`Meta could not answer this request: ${message}`, {
      kind: "api_error",
      requestId,
      hint: "Usually temporary or too much data at once: retry, shorten the date range or lower max_rows.",
    });
  }
  if (code === 100) {
    return new UserFacingError(`Meta rejected a parameter: ${message}`, { kind: "invalid_input", requestId });
  }
  return new UserFacingError(`Meta API error (HTTP ${status}${Number.isFinite(code) ? `, code ${code}` : ""}): ${message}`, {
    kind: "api_error",
    requestId,
  });
}
