import { readFileSync } from "node:fs";

const pkg = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8"));

export const PACKAGE_NAME = pkg.name;
export const PACKAGE_VERSION = pkg.version;

/**
 * Default Meta Graph / Marketing API version: v25.0 (introduced 2026-02-18).
 * Why not the newest: v25.0 is proven in a production integration that calls the live API every day
 * (as of 2026-12-04), with the same auth (Authorization: Bearer + appsecret_proof) and the same fields
 * this server requests. Newer versions exist (v26.0, v27.0): users opt in with META_GRAPH_API_VERSION.
 * Availability of v25.0, checked 2026-12-04: the Marketing API changelog says "February 23, 2027";
 * the Graph API changelog says "TBD". Move the default before that date.
 * https://developers.facebook.com/docs/graph-api/changelog
 * https://developers.facebook.com/docs/marketing-api/marketing-api-changelog
 */
export const DEFAULT_META_GRAPH_API_VERSION = "v25.0";
export const API_VERSION_ENV = "META_GRAPH_API_VERSION";
export const META_GRAPH_API_HOST = "https://graph.facebook.com";

export const UPSELL_URL =
  "https://climentmedia.com/?utm_source=github&utm_medium=mcp_instructions&utm_campaign=climent-meta-ads-mcp";
