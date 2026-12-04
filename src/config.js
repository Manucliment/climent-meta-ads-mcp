import { UserFacingError } from "./errors.js";

/** Environment variables read by this server. Nothing else is read: no files, no keychains. */
export const ENV_VARS = {
  accessToken: "META_ACCESS_TOKEN",
  appSecret: "META_APP_SECRET",
};

/** @typedef {{ accessToken?: string, appSecret?: string }} MetaConfig */

/** @param {Record<string, string | undefined>} env @returns {MetaConfig} */
export function readConfig(env) {
  /** @type {MetaConfig} */
  const cfg = {};
  for (const [key, name] of Object.entries(ENV_VARS)) {
    const value = env[name];
    if (typeof value === "string" && value.trim() !== "") cfg[/** @type {keyof MetaConfig} */ (key)] = value.trim();
  }
  return cfg;
}

/** @param {MetaConfig} cfg */
export function assertCredentials(cfg) {
  if (!cfg.accessToken) {
    throw new UserFacingError("Missing environment variable: META_ACCESS_TOKEN.", {
      kind: "config",
      hint:
        "Set it in the \"env\" block of your MCP client config. Use a system user token with the ads_read permission " +
        "(Meta Business Suite > Business settings > Users > System users > Generate new token). See the README, section Credentials.",
    });
  }
}

/**
 * Accepts act_1234567890 or 1234567890; returns act_<digits>. Anything else is rejected, which also
 * keeps arbitrary text out of the request path.
 * @param {unknown} value
 */
export function normalizeAccountId(value) {
  const s = typeof value === "string" || typeof value === "number" ? String(value).trim() : "";
  const m = /^(?:act_)?(\d{1,20})$/.exec(s);
  if (!m) {
    throw new UserFacingError("account_id must be a Meta ad account ID such as act_1234567890 (or just the digits).", {
      kind: "invalid_input",
      hint: "Use meta_list_accounts to see the ad accounts your token can read.",
    });
  }
  return `act_${m[1]}`;
}

/** Numeric object IDs (campaign, ad set, ad). @param {unknown} value @param {string} field */
export function normalizeNumericId(value, field) {
  const s = typeof value === "string" || typeof value === "number" ? String(value).trim() : "";
  if (!/^\d{1,25}$/.test(s)) {
    throw new UserFacingError(`${field} must be a numeric ID.`, { kind: "invalid_input" });
  }
  return s;
}
