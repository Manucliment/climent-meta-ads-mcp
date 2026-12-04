import assert from "node:assert/strict";
import { test } from "node:test";
import { parseDateRange } from "../src/dates.js";

test("default is last_30d", () => {
  assert.deepEqual(parseDateRange({}), { kind: "preset", preset: "last_30d" });
});

test("valid custom range", () => {
  assert.deepEqual(parseDateRange({ since: "2026-02-01", until: "2026-02-28" }), { kind: "range", since: "2026-02-01", until: "2026-02-28" });
});

test("invalid inputs are rejected with clear messages", () => {
  const bad = [
    [{ since: "2026-02-01" }, /Both since and until/],
    [{ since: "2026-02-30", until: "2026-03-01" }, /real date/],
    [{ since: "01/02/2026", until: "2026-03-01" }, /YYYY-MM-DD/],
    [{ since: "2026-03-02", until: "2026-03-01" }, /after/],
    [{ preset: "last_7d", since: "2026-03-01", until: "2026-03-02" }, /either a preset/],
    [{ preset: "last_99d" }, /Unknown preset/],
  ];
  for (const [args, re] of bad) {
    assert.throws(() => parseDateRange(args), (e) => e.kind === "invalid_input" && re.test(e.message), JSON.stringify(args));
  }
});
