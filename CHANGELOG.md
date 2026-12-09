# Changelog

## 0.1.1 - 2026-12-09

- Install without Git: every command now uses `npx -y https://codeload.github.com/Manucliment/climent-meta-ads-mcp/tar.gz/refs/heads/main` instead of `github:Manucliment/climent-meta-ads-mcp` (which needs Git, and a clean Windows has none). The CLI help say the same.
- README: separate Claude Desktop blocks for Windows (`cmd /c npx`, required: plain `npx` fails with `spawn npx ENOENT`) and Mac (with the `which npx` fix), Claude Code lines for PowerShell and for Mac, where the logs are, and a note on ChatGPT.
- Meta Graph API **v26.0** by default (it was v25.0, which stops working on 23 February 2027). It is the version the production integration this server mirrors uses since 2026-12-09. `META_GRAPH_API_VERSION` still opts in to another version.
- Ready for the npm registry (`files`, version).

## 0.1.0 - 2026-12-04

- Install from GitHub: `npx -y github:Manucliment/climent-meta-ads-mcp` (not published on the npm registry).

First release.

- Read-only MCP server for the Meta Marketing API, over stdio (`npx -y github:Manucliment/climent-meta-ads-mcp`) or Streamable HTTP with a bearer token (`... http`).
- Calls Graph API **v25.0** by default; `META_GRAPH_API_VERSION` (format `v<major>.<minor>`, e.g. `v27.0`) opts in to another version, and a malformed value is a clear config error. The default version, the authentication and the requested fields mirror an integration that has called the live API daily in production (as of 2026-12-04).
- Tools: `meta_list_accounts`, `meta_account_summary`, `meta_campaigns`, `meta_ad_sets`, `meta_ads` (with creative text and thumbnail URL), `meta_insights_breakdown` (age, gender, age_gender, country, region, platform, placement).
- Token in the Authorization header; optional `appsecret_proof` with `META_APP_SECRET`.
- Budgets converted from Meta's minor units using the account currency.
- Clear tool errors for a missing or expired token, permissions, appsecret_proof, rate limits and oversized requests. Secrets redacted from every error.
