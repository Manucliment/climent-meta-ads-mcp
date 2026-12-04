# Security policy

## Design

- **Read-only.** The Graph API client has a single call site and the only HTTP method in the package is `GET`. Meta writes with `POST` and `DELETE`; a test fails if either appears.
- **Validated IDs.** Ad account, campaign, ad set and ad IDs are validated as digits (plus the `act_` prefix), so tool input cannot change the request path.
- **Your token stays with you.** It is read from `META_ACCESS_TOKEN` only, sent in the `Authorization` header (never in a URL) and only to `graph.facebook.com`. With `META_APP_SECRET`, calls are signed with `appsecret_proof`. No telemetry, no third-party calls.
- **No secrets in output.** Tokens are never logged. Tool errors pass through a redaction step that removes the token, the app secret, the proof and anything shaped like a Meta or Google token.
- **HTTP mode** refuses to start without `MCP_HTTP_BEARER_TOKEN` (32+ characters), compares it in constant time, listens on `127.0.0.1` by default and is stateless. It serves plain HTTP: put it behind HTTPS before exposing it.

## Your side

- Prefer a system user with **view performance** access to the ad accounts and only the `ads_read` permission. Never grant `ads_management` to a token used here.
- Keep the access token, app secret and bearer token secret. Revoke a leaked system user token in Business settings > System users.
- Pin the package version in production setups (`npx -y climent-meta-ads-mcp@0.1.0`).

## Reporting a vulnerability

Please do not open a public issue. Report it privately through GitHub: open the repository's **Security** tab and choose **Report a vulnerability**. Include a description and, if possible, steps to reproduce. We aim to answer within 5 business days.
