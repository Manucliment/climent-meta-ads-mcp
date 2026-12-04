import { UserFacingError } from "./errors.js";

/** Presets shared by the Google Ads and Meta Ads servers. All "last_N" presets exclude today. */
export const DATE_PRESETS = /** @type {const} */ ([
  "today",
  "yesterday",
  "last_7d",
  "last_14d",
  "last_30d",
  "this_month",
  "last_month",
]);

export const DEFAULT_PRESET = "last_30d";

const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

/** @param {string} value */
function isValidIsoDate(value) {
  const m = ISO_DATE.exec(value);
  if (!m) return false;
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  return d.getUTCFullYear() === Number(m[1]) && d.getUTCMonth() === Number(m[2]) - 1 && d.getUTCDate() === Number(m[3]);
}

/**
 * @typedef {{ kind: "preset", preset: string } | { kind: "range", since: string, until: string }} DateRange
 */

/**
 * Validate the date arguments of a tool call.
 * @param {{ preset?: string, since?: string, until?: string }} args
 * @returns {DateRange}
 */
export function parseDateRange({ preset, since, until } = {}) {
  if (since !== undefined || until !== undefined) {
    if (preset !== undefined) {
      throw new UserFacingError("Use either a preset or since/until, not both.", { kind: "invalid_input" });
    }
    if (since === undefined || until === undefined) {
      throw new UserFacingError("Both since and until are required for a custom date range.", {
        kind: "invalid_input",
        hint: "Pass both as YYYY-MM-DD, e.g. since=2026-11-01 until=2026-11-30.",
      });
    }
    for (const [name, value] of [["since", since], ["until", until]]) {
      if (!isValidIsoDate(value)) {
        throw new UserFacingError(`${name} must be a real date in YYYY-MM-DD format (got "${value}").`, { kind: "invalid_input" });
      }
    }
    if (since > until) {
      throw new UserFacingError(`since (${since}) is after until (${until}).`, { kind: "invalid_input" });
    }
    return { kind: "range", since, until };
  }
  const p = preset ?? DEFAULT_PRESET;
  if (!DATE_PRESETS.includes(/** @type {any} */ (p))) {
    throw new UserFacingError(`Unknown preset "${p}". Valid presets: ${DATE_PRESETS.join(", ")}.`, { kind: "invalid_input" });
  }
  return { kind: "preset", preset: p };
}

/** @param {DateRange} range */
export function describeDateRange(range) {
  return range.kind === "preset" ? { preset: range.preset } : { since: range.since, until: range.until };
}
