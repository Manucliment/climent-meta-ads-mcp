import assert from "node:assert/strict";
import { test } from "node:test";
import { redact } from "../src/redact.js";
import { toToolError, UserFacingError } from "../src/errors.js";

test("redact removes exact secret values, also URL-encoded", () => {
  const secret = "my/secret+value=xyz";
  const out = redact(`a ${secret} b ${encodeURIComponent(secret)} c`, [secret]);
  assert.equal(out, "a [REDACTED] b [REDACTED] c");
});

test("redact ignores short or missing secrets instead of shredding text", () => {
  assert.equal(redact("abc def", ["abc", undefined, null, ""]), "abc def");
});

test("redact catches token shapes it was not told about", () => {
  const cases = [
    ["Authorization: Bearer ya29.a0AfB_fakefakefake", "ya29."],
    ["Bearer abcdefghijklmnop", "abcdefghijklmnop"],
    ["refresh 1//0gFAKEFAKEFAKEFAKEFAKE end", "1//0gFAKE"],
    ["secret GOCSPX-abcDEF123_xyz end", "GOCSPX-abc"],
    ["https://x/?access_token=EAAB123&fields=id", "EAAB123"],
    ["?appsecret_proof=deadbeef&x=1", "deadbeef"],
    ['{"refresh_token": "abc123456789"}', "abc123456789"],
    ["token EAABsbCS1iHgBAKfakeFAKEfake1234567890", "EAABsbCS1"],
    ["client_secret=s3cr3t&grant_type=refresh_token", "s3cr3t"],
  ];
  for (const [input, leaked] of cases) {
    const out = redact(input);
    assert.ok(!out.includes(leaked), `leaked "${leaked}" in: ${out}`);
    assert.ok(out.includes("[REDACTED]"), `no marker in: ${out}`);
  }
});

test("redact leaves ordinary text alone", () => {
  const text = "Permission denied for customer 1234567890: status code=403, campaign 'Spring sale'";
  assert.equal(redact(text, ["unrelated-secret-value"]), text);
});

test("tool errors are redacted, including the hint", () => {
  const token = "ya29.liveLookingAccessToken123";
  const res = toToolError(new UserFacingError(`failed with ${token}`, { kind: "auth", hint: "token was 1//refreshrefreshrefresh" }), [token]);
  assert.equal(res.isError, true);
  assert.ok(!res.content[0].text.includes(token));
  assert.ok(!res.content[0].text.includes("1//refresh"));
  assert.match(res.content[0].text, /Error \(auth\)/);
});
