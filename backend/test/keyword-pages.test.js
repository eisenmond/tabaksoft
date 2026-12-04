import assert from "node:assert/strict";
import test from "node:test";
import { createDomainKeywordsController } from "../src/controllers/domain-keywords.controller.js";

const checkedAt = new Date("2026-12-01T12:00:00Z");
const available = new Set(["stonemason.ch", "wärmepumpe.ch"]);
const unavailable = new Set(["heatpump.ch"]);
const domainAvailability = {
  async getChecks(labels) {
    const entries = labels.map((label) => label + ".ch")
      .filter((name) => available.has(name) || unavailable.has(name))
      .map((name) => [name, { available: available.has(name), checkedAt }]);
    return new Map(entries);
  },
};

function list(query) {
  const controller = createDomainKeywordsController({ domainAvailability });
  return new Promise((resolve, reject) => {
    controller.list({ query }, { set() { return this; }, json(body) { resolve(body.data); } }, reject);
  });
}

test("keyword search and availability filters use the full catalogue, with whole-mode totals", async () => {
  const result = await list({ words: "2", q: "WÄRMEPUMPE", filter: "german", page: "99" });
  assert.equal(result.page, 1);
  assert.ok(result.pageSize > 0);
  assert.ok(result.filteredTotal >= 1);
  assert.ok(result.items.every((row) => row.german.domain === "wärmepumpe.ch"));
  assert.ok(result.totals.pairs > result.filteredTotal);
  assert.equal(result.totals.germanAvailable, 1);
  const hidden = await list({ words: "2", q: "WÄRMEPUMPE", filter: "both" });
  assert.equal(hidden.filteredTotal, 0);
  assert.deepEqual(hidden.items, []);
  assert.deepEqual(hidden.totals, result.totals);
  for (const invalid of [{filter: "x"}, {page: "0"}, {q:["abc"]}]) {
    await assert.rejects(list({words: "1", ...invalid}), error => error.statusCode === 400);
  }
});

test("both sourced vocabularies serve thousands of candidates across stable, bounded pages", async () => {
  let total = 0;
  for (const words of ["1", "2"]) {
    const first = await list({ words, page:"1" });
    const second = await list({ words, page:"2" });
    total += first.totals.pairs;
    assert.ok(first.totals.pairs >= 1000);
    assert.equal(first.items.length, first.pageSize);
    assert.equal(second.page, 2);
    const pairs = [...first.items, ...second.items].map(row => row.english.domain+"/"+row.german.domain);
    assert.equal(new Set(pairs).size, pairs.length);
  }
  assert.ok(total >= 2000);
});

test("the word-count language selects German compounds independently of the English phrase", async () => {
  const english = await list({ words: "2", language: "english", q: "heatpump.ch" });
  const german = await list({ words: "1", language: "german", q: "heatpump.ch" });
  const excluded = await list({ words: "2", language: "german", q: "heatpump.ch" });
  assert.ok(english.items.some(row => row.german.domain === "wärmepumpe.ch"));
  assert.ok(german.items.some(row => row.german.domain === "wärmepumpe.ch"));
  assert.ok(excluded.items.every(row => row.german.domain !== "wärmepumpe.ch"));
  await assert.rejects(list({ words: "1", language: "bogus" }), error => error.statusCode === 400);
});
