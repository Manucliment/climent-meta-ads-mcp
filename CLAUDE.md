# climent-meta-ads-mcp

Free, open-source, **read-only** MCP server for the Meta Marketing API. Sibling project: `climent-google-ads-mcp`
(same tool vocabulary, same metric names, and four shared modules copied between the two).

## Stack
- Node >= 20, ESM, plain JavaScript with JSDoc. Runtime deps: `@modelcontextprotocol/sdk` 1.32.2 and `zod` 4.6.7, nothing else.
- Graph / Marketing API **v26.0** by default (since 0.1.1; it was v25.0) (`DEFAULT_META_GRAPH_API_VERSION` in `src/constants.js`), overridable with `META_GRAPH_API_VERSION` (format `v<major>.<minor>`, e.g. `v27.0`, validated in `src/config.js`). v26.0 and v27.0 exist. REST via `fetch`.
- Why v26.0: the default version, the authentication (Authorization Bearer + appsecret_proof) and every requested field mirror an integration that calls the live API daily in production, on v26.0 since 2026-12-09.
- v25.0 stops working on 2027-02-23 (Marketing API changelog). With v26.0 Meta rejects the "Instagram Explore Feed" placement (`explore`); this server sends no placement, it only reads the breakdowns Meta returns.
- Runs on each user's machine with their own token: stdio via `npx`, or Streamable HTTP behind a bearer token.

## Commands
- Tests: `npm test` (node:test, spec reporter). 38 tests; every request is a mocked `fetch`, no credentials needed.
- CLI: `node bin/cli.js --help` · `node bin/cli.js` (stdio) · `node bin/cli.js http` (needs `MCP_HTTP_BEARER_TOKEN`, 32+ chars).
- Package contents: `npm pack --dry-run`.

## Facts checked in the official docs (2026-12-04)
- Marketing API access tiers: **Limited access** (default, "heavily rate-limited per ad account", 1 system user) and **Full access** (500 calls in 15 days, error rate under 15%, App Review; 10 system users). Renamed on 2026-05-04 (formerly Standard/Advanced).
- Own ad accounts: standard access to `ads_read` is enough. Other people's ad accounts: advanced access (App Review).
- Budget currencies with offset 1: CLP, COP, CRC, HUF, ISK, IDR, JPY, KRW, PYG, TWD, VND. Insights `spend` is in major units.
- Breakdowns used: `age`, `gender`, `age,gender`, `country`, `region`, `publisher_platform`, `publisher_platform,platform_position`. `impression_device` is left out: since 2026-08-06 it must be enabled through the Insights Feature Settings API.

## Not verified
- This package has not itself made a live API call. Response and error shapes follow the docs and are mocked in tests.
- The Authorization Bearer header is proven on v26.0 by the production integration above; not measured on v27.0 (opt-in).
- Where Meta draws the "other people's ad accounts" line for accounts shared with a business as a partner (the README says so).

## Traps
- `src/redact.js`, `src/errors.js`, `src/dates.js` and `src/http.js` are copied from the Google sibling. Fix both and run both suites.
- Meta action types overlap (`purchase`, `omni_purchase`, `offsite_conversion.fb_pixel_purchase`); `purchases` uses `purchase` only. The test fixture gives them DIFFERENT values on purpose: with equal values, switching the action type turned no test red.

## Architecture
- `src/client.js`: the only HTTP client, one `fetch` call site, method fixed to `GET`. Token in the header; `appsecret_proof` when `META_APP_SECRET` is set. Maps Graph errors (190, 10/200-299, 4/17/32/613/80000+, 100/33, 1/2).
- `src/tools.js`: the six `meta_*` tools. Object lists (configuration) and insights (performance) are merged by ID and sorted by spend.
- `src/server.js`: McpServer with read-only `instructions`. `src/http.js`: stateless Streamable HTTP with bearer auth.
- `test/readonly.test.js` fails if another HTTP method or a second `fetch` call site appears.

## Conventions
- English everywhere in the repo (it is public). No customer names, real account IDs, personal data or local paths in committed files; example IDs are obviously fake (act_1234567890).
- Local, uncommitted notes go in `CLAUDE.local.md` (gitignored).
