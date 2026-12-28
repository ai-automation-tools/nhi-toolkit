import { strict as assert } from "node:assert";
import { test } from "node:test";
import { analyze, RULES } from "../src/engine.ts";
import { ENV_MAP, estate } from "../demo/estate.ts";
import { render } from "../demo/render.ts";

test("the demo shows the crossing identities and the shared key, and the split pair stays clean", () => {
  const r = analyze(estate, ENV_MAP);
  assert.deepEqual(r.findings.map((f) => [f.ruleId, f.identityId]), [
    [RULES.reaches, "demo:svc-deploy-ci"],
    [RULES.spans, "demo:svc-batch-runner"],
    [RULES.credential, "demo:key-orders-test"],
    [RULES.credential, "demo:key-orders-live"],
  ]);
  const page = render();
  assert.match(page, /<meta name="build" content="__BUILD_SHA__">/);
  assert.match(page, /<li>svc-app-dev<\/li><li>svc-app-prod<\/li>/);
  assert.doesNotMatch(page, /(src|href)="(https?:)?\/\//, "relative paths only");
});
