import { readFileSync } from "node:fs";

const pkg = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8"));

export const PACKAGE_NAME = pkg.name;
export const PACKAGE_VERSION = pkg.version;

/**
 * Meta Graph / Marketing API version, pinned. Checked on 2026-12-04: v27.0 is the latest
 * (introduced 2026-11-04, end of availability not announced yet).
 * https://developers.facebook.com/docs/graph-api/changelog
 * https://developers.facebook.com/docs/marketing-api/marketing-api-changelog
 */
export const META_GRAPH_API_VERSION = "v27.0";
export const META_GRAPH_API_BASE = `https://graph.facebook.com/${META_GRAPH_API_VERSION}`;

export const UPSELL_URL =
  "https://climentmedia.com/?utm_source=github&utm_medium=mcp_instructions&utm_campaign=climent-meta-ads-mcp";
