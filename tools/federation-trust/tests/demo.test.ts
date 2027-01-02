import { strict as assert } from "node:assert";
import { test } from "node:test";
import { analyze, RULES } from "../src/engine.ts";
import { estate } from "../demo/estate.ts";
import { render } from "../demo/render.ts";

test("the demo shows the three wide trusts and the pinned role stays clean", () => {
  assert.deepEqual(analyze(estate).findings.map((f) => [f.ruleId, f.identityId.split("/")[1], f.severity]), [
    [RULES.wildcard, "deploy-prod", "critical"],
    [RULES.noSubject, "report-upload", "high"],
    [RULES.anyPrincipal, "legacy-export", "high"],
  ]);
  const page = render();
  assert.match(page, /<meta name="build" content="__BUILD_SHA__">/);
  assert.match(page, /<ul><li>site-release<\/li><\/ul>/);
  assert.doesNotMatch(page, /(src|href)="(https?:)?\/\//, "relative paths only");
});
