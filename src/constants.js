import { readFileSync } from "node:fs";

const pkg = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8"));

export const PACKAGE_NAME = pkg.name;
export const PACKAGE_VERSION = pkg.version;

/**
 * What users pass to `npx -y`: the GitHub tarball of the main branch, served by codeload. Unlike
 * `github:owner/repo`, it does not need Git on the machine (a clean Windows has none).
 */
export const INSTALL_SOURCE = `https://codeload.github.com/Manucliment/${pkg.name}/tar.gz/refs/heads/main`;

/**
 * Default Meta Graph / Marketing API version: v26.0 (since 0.1.1, 2026-12-09; it was v25.0).
 * Why not the newest: the production integration this server mirrors (same auth: Authorization: Bearer +
 * appsecret_proof, and the same fields) moved to v26.0 on 2026-12-09 and calls the live API every day.
 * v25.0 stops working on 2027-02-23 (Marketing API changelog). Users opt in to v27.0 with
 * META_GRAPH_API_VERSION. With v26.0 Meta rejects the "Instagram Explore Feed" placement (explore);
 * this server never sends a placement, it only reads the ones Meta returns in breakdowns.
 * https://developers.facebook.com/docs/graph-api/changelog
 * https://developers.facebook.com/docs/marketing-api/marketing-api-changelog
 */
export const DEFAULT_META_GRAPH_API_VERSION = "v26.0";
export const API_VERSION_ENV = "META_GRAPH_API_VERSION";
export const META_GRAPH_API_HOST = "https://graph.facebook.com";

export const UPSELL_URL =
  "https://climentmedia.com/?utm_source=github&utm_medium=mcp_instructions&utm_campaign=climent-meta-ads-mcp";
