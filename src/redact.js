// Redaction of secrets in any text that may leave the process (tool errors, logs).
// Two layers: the exact secret values we know about (from env / runtime), and
// generic patterns for token shapes we may not know about (e.g. echoed by an API).

const REDACTED = "[REDACTED]";

/** @type {Array<[RegExp, string]>} */
const PATTERNS = [
  // key=value in URLs, form bodies and messages
  [/\b(access_token|refresh_token|client_secret|appsecret_proof|developer_token|id_token)=([^&\s"'#]+)/gi, `$1=${REDACTED}`],
  // "key": "value" in JSON
  [/("(?:access_token|refresh_token|client_secret|appsecret_proof|developer_token|id_token)"\s*:\s*")[^"]*"/gi, `$1${REDACTED}"`],
  // HTTP Authorization headers
  [/\b(Bearer|OAuth)\s+[A-Za-z0-9._~+/=-]{8,}/g, `$1 ${REDACTED}`],
  // Google OAuth access tokens, refresh tokens and client secrets
  [/\bya29\.[A-Za-z0-9._-]+/g, REDACTED],
  [/\b1\/\/[A-Za-z0-9._-]{10,}/g, REDACTED],
  [/\bGOCSPX-[A-Za-z0-9_-]+/g, REDACTED],
  // Meta access tokens
  [/\bEAA[A-Za-z0-9]{20,}/g, REDACTED],
];

/**
 * Replace secrets in `input` with "[REDACTED]".
 * @param {unknown} input text (non-strings are stringified)
 * @param {Array<string | undefined | null>} [secrets] exact values to remove (ignored if shorter than 8 chars)
 * @returns {string}
 */
export function redact(input, secrets = []) {
  let text;
  if (typeof input === "string") text = input;
  else if (input instanceof Error) text = input.message;
  else {
    try {
      text = JSON.stringify(input) ?? String(input);
    } catch {
      text = String(input);
    }
  }
  for (const secret of secrets) {
    if (typeof secret !== "string" || secret.length < 8) continue;
    for (const form of new Set([secret, encodeURIComponent(secret)])) {
      text = text.split(form).join(REDACTED);
    }
  }
  for (const [re, replacement] of PATTERNS) text = text.replace(re, replacement);
  return text;
}
