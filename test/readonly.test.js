import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";

// Structural check: the shipped code has no way to write to Meta.
const files = ["src", "bin"].flatMap((dir) =>
  readdirSync(new URL(`../${dir}/`, import.meta.url)).map((f) => ({ name: `${dir}/${f}`, text: readFileSync(new URL(`../${dir}/${f}`, import.meta.url), "utf8") })),
);

test("the Graph API client only ever uses GET", () => {
  const client = files.find((f) => f.name === "src/client.js").text;
  const methods = [...client.matchAll(/method:\s*"([A-Z]+)"/g)].map((m) => m[1]);
  assert.deepEqual(methods, ["GET"]);
  assert.equal((client.match(/this\.fetch\(/g) ?? []).length, 1, "exactly one fetch call site");
});

test("no write verbs or write edges appear in the shipped code", () => {
  for (const { name, text } of files) {
    assert.ok(!/method:\s*"(POST|PUT|PATCH|DELETE)"/.test(text), `${name} uses a write method`);
    assert.ok(!/\/(copies|adimages|advideos|adcreatives|customaudiences|batch)\b/.test(text), `${name} references a write edge`);
  }
});
