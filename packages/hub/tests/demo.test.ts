import { strict as assert } from "node:assert";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { buildEstate } from "../demo/estate.ts";
import { render } from "../demo/render.ts";

// The hub demo is built by the hub's own sync, link, owner and analyzer code; this pins what it
// must show on first load.
test("the demo shows svc-invoice-export as privileged, vaulted nowhere and owned by a leaver", () => {
  const estate = buildEstate();
  const star = estate.view.identities.find((i) => i.displayName === "svc-invoice-export" && i.platform === "azure-entra")!;
  assert.deepEqual(star.links, [{ rel: "governed-by", target: "identityiq:n-200" }]);
  assert.deepEqual(star.owner, { name: "Pat Leaver", email: "pat.leaver@example.com", active: false });
  assert.deepEqual(estate.findings.filter((f) => f.identityId === star.id && f.severity === "high").map((f) => f.ruleId).sort(),
    ["orphan-owner/owner-left", "scope-drift-trimmer/dormant-privileged-identity", "unvaulted-privileged/no-vault"]);
  assert.ok(estate.findings.some((f) => f.ruleId === "orphan-owner/owner-conflict"), "reports-reader's owner conflict shows too");

  const page = render(estate, readFileSync(new URL("../demo/index.html", import.meta.url), "utf8"));
  assert.doesNotMatch(page, /<!--CONTENT-->/);
  assert.match(page, /privileged in Entra ID, vaulted nowhere, owned by a leaver/);
  assert.ok(page.includes("<b>vaulted-by</b> contoso.example\\svc-sql"), "the IGA's svc-sql is vaulted by Safeguard's");
  assert.equal((page.match(/<section /g) ?? []).length, 4);
});
