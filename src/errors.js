import { redact } from "./redact.js";

/**
 * An error whose message is safe and useful to show to the user, with a hint on how to fix it.
 * kind is a short machine-friendly category (config, auth, permission_denied, access_level,
 * rate_limit, invalid_input, rejected_query, api_error, network).
 */
export class UserFacingError extends Error {
  /**
   * @param {string} message
   * @param {{ kind?: string, hint?: string, requestId?: string }} [opts]
   */
  constructor(message, { kind = "api_error", hint, requestId } = {}) {
    super(message);
    this.name = "UserFacingError";
    this.kind = kind;
    this.hint = hint;
    this.requestId = requestId;
  }
}

/**
 * Turn any thrown value into an MCP tool error result. Every string is redacted.
 * @param {unknown} err
 * @param {Array<string | undefined | null>} secrets
 */
export function toToolError(err, secrets) {
  let text;
  if (err instanceof UserFacingError) {
    text = `Error (${err.kind}): ${err.message}`;
    if (err.hint) text += `\nHow to fix: ${err.hint}`;
    if (err.requestId) text += `\nRequest ID: ${err.requestId}`;
  } else if (err instanceof TypeError && /fetch failed|network|ENOTFOUND|ECONN/i.test(String(err.message) + String(err.cause ?? ""))) {
    text = `Error (network): could not reach the API (${err.message}).\nHow to fix: check your internet connection, proxy or firewall, then retry.`;
  } else {
    const message = err instanceof Error ? err.message : String(err);
    text = `Error (internal): ${message}`;
  }
  return { isError: true, content: [{ type: "text", text: redact(text, secrets) }] };
}
