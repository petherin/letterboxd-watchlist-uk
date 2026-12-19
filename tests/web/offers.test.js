import test from "node:test";
import assert from "node:assert";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { isActive, bestOffer, offersByService, loadOffers } from "../../docs/js/offers.js";
import { SERVICES } from "../../docs/js/services.js";

const NOW = Date.parse("2026-12-19T12:00:00Z");
const offer = (extra = {}) => ({ text: "A deal.", freeDays: 7, monthlyPrice: 11.99, checked: "2026-12-19", links: [{ label: "MUBI", url: "https://mubi.com/x" }], ...extra });

test("an offer is valid when it has text, was checked recently and is within its dates", () => {
  assert.ok(isActive(offer(), NOW));
  assert.ok(isActive(offer({ from: "2026-12-19", until: "2026-12-19" }), NOW), "the last day counts");
  assert.ok(!isActive(offer({ until: "2026-12-18" }), NOW), "ended");
  assert.ok(!isActive(offer({ from: "2026-12-20" }), NOW), "not started");
  assert.ok(!isActive(offer({ text: "  " }), NOW));
  assert.ok(!isActive(offer({ audience: "students" }), NOW));
  assert.ok(!isActive(offer({ checked: undefined }), NOW), "no check date");
  assert.ok(!isActive(offer({ checked: "nonsense" }), NOW));
  assert.ok(!isActive(null, NOW));
});

test("an offer nobody has re-checked for 60 days drops out by itself", () => {
  assert.ok(isActive(offer({ checked: "2026-10-21" }), NOW)); // 59 days
  assert.ok(!isActive(offer({ checked: "2026-10-19" }), NOW)); // 61 days
});

test("bestOffer prefers the longest free trial, then the lowest price, and ignores invalid offers", () => {
  const list = [
    offer({ text: "short", freeDays: 7 }),
    offer({ text: "long but ended", freeDays: 90, until: "2026-12-01" }),
    offer({ text: "long pricey", freeDays: 30, monthlyPrice: 9.99 }),
    offer({ text: "long cheap", freeDays: 30, monthlyPrice: 7.99 }),
  ];
  assert.strictEqual(bestOffer(list, NOW).text, "long cheap");
  assert.strictEqual(bestOffer([offer({ until: "2026-01-01" })], NOW), null);
  assert.strictEqual(bestOffer([], NOW), null);
  assert.strictEqual(bestOffer(undefined, NOW), null);
});

test("bestOffer keeps only https links", () => {
  const best = bestOffer([offer({ links: [{ label: "ok", url: "https://a.example/" }, { label: "bad", url: "javascript:alert(1)" }, { label: "", url: "https://b.example/" }, null] })], NOW);
  assert.deepStrictEqual(best.links, [{ label: "ok", url: "https://a.example/" }]);
});

test("offersByService has only known services that have a valid offer", () => {
  const data = { MUBI: [offer()], Netflix: [offer({ until: "2020-01-01" })], "Made Up": [offer()] };
  assert.deepStrictEqual(Object.keys(offersByService(data, NOW)), ["MUBI"]);
  assert.deepStrictEqual(offersByService(null, NOW), {});
});

test("loadOffers returns no offers on any failure", async () => {
  const ok = (data) => async () => ({ ok: true, json: async () => data });
  assert.deepStrictEqual(Object.keys(await loadOffers(NOW, ok({ MUBI: [offer()] }))), ["MUBI"]);
  assert.deepStrictEqual(await loadOffers(NOW, async () => ({ ok: false, json: async () => ({}) })), {});
  assert.deepStrictEqual(await loadOffers(NOW, async () => { throw new Error("offline"); }), {});
  assert.deepStrictEqual(await loadOffers(NOW, async () => ({ ok: true, json: async () => { throw new Error("bad json"); } })), {});
});

test("the shipped offers.json is well formed and only names our services", () => {
  const data = JSON.parse(fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), "../../docs/offers.json"), "utf8"));
  for (const [service, list] of Object.entries(data)) {
    assert.ok(service in SERVICES, `${service} is not one of our services`);
    for (const o of list) {
      assert.match(o.checked, /^\d{4}-\d{2}-\d{2}$/, `${service}: needs a "checked" date`);
      assert.ok(o.text && o.links.length > 0);
      for (const link of o.links) assert.match(link.url, /^https:\/\/[^ ]+$/);
    }
  }
});
