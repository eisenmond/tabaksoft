import assert from "node:assert/strict";
import { once } from "node:events";
import test from "node:test";
import { createApp } from "../src/app.js";
import { signToken } from "../src/lib/jwt.js";

test("admin keyword views pair translated .ch domains with their saved checks", async (t) => {
  const config = { clientOrigin: "http://localhost", jwtSecret: "keyword-test-secret", jwtExpiresIn: "1h" };
  const checkedAt = new Date("2025-01-20T10:00:00.000Z");
  const checks = new Map([
    ["wärmepumpe.ch", { available: true, checkedAt }],
    ["heatpump.ch", { available: false, checkedAt }],
  ]);
  const daos = {
    users: { findById: async (id) => ({ role: id, status: "active" }) },
    sessions: { isActive: async () => true },
    domainAvailability: {
      getChecks: async (labels) => new Map(labels.map((label) => `${label}.ch`)
        .filter((domain) => checks.has(domain)).map((domain) => [domain, checks.get(domain)])),
    },
  };
  const server = createApp({ daos, config }).listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => new Promise((resolve) => server.close(resolve)));
  const get = (query, role = "admin") => fetch(
    `http://127.0.0.1:${server.address().port}/api/v1/domain-hunter/keywords${query}`,
    { headers: role ? { Authorization: `Bearer ${signToken({ userId: role, sessionId: "session", role }, config)}` } : {} },
  );

  const two = await get("?words=2");
  assert.equal(two.status, 200);
  assert.equal(two.headers.get("cache-control"), "no-store");
  const twoItems = (await two.json()).data.items;
  assert.ok(twoItems.length > 0);
  assert.ok(twoItems.every(({ english }) => english.keyword.split(" ").length === 2));
  const pump = twoItems.find(({ english }) => english.keyword === "heat pump");
  assert.deepEqual(pump.english, { keyword: "heat pump", domain: "heatpump.ch", available: false, checkedAt: checkedAt.toISOString() });
  assert.deepEqual(pump.german, { keyword: "Wärmepumpe", domain: "wärmepumpe.ch", available: true, checkedAt: checkedAt.toISOString() });
  assert.match(pump.source, /^https:\/\//);

  const one = await get("?words=1");
  assert.equal(one.status, 200);
  const oneItems = (await one.json()).data.items;
  assert.ok(oneItems.length > 0);
  assert.ok(oneItems.every(({ english }) => english.keyword.split(" ").length === 1));
  const bakery = oneItems.find(({ english }) => english.keyword === "bakery");
  assert.deepEqual(bakery.german, { keyword: "Bäckerei", domain: "bäckerei.ch", available: null, checkedAt: null });
  for (const query of ["", "?words=3", "?words=1&words=2"]) {
    const invalid = await get(query);
    assert.equal(invalid.status, 400);
    assert.match((await invalid.json()).error.message, /1.*2/);
  }
  assert.equal((await get("?words=1", "")).status, 401);
  assert.equal((await get("?words=2", "user")).status, 403);
});
