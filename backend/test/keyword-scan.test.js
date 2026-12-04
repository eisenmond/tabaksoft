import assert from "node:assert/strict";
import { once } from "node:events";
import { randomUUID } from "node:crypto";
import { setTimeout as sleep } from "node:timers/promises";
import test from "node:test";
import { MongoClient } from "mongodb";
import { createApp } from "../src/app.js";
import { connectDatabase } from "../src/dao/index.js";
import { DomainAvailabilityDAO } from "../src/dao/domain-availability.dao.js";
import { AppError } from "../src/lib/errors.js";
import { signToken } from "../src/lib/jwt.js";

const uri = process.env.TABAKSOFT_TEST_MONGODB_URI;
const options = { skip: !uri && "Set TABAKSOFT_TEST_MONGODB_URI to run isolated MongoDB integration tests." };
const fixtureName = () => "tabaksoft_scan_test_" + randomUUID().replaceAll("-", "");

test("the admin can start, pause and resume the full keyword scan through the API", options, async (t) => {
  assert.equal(uri, "mongodb://127.0.0.1:27118");
  const config = {
    mongoUri: uri, mongoDatabase: fixtureName(), adminName: "Test", adminEmail: "test@example.invalid",
    adminPassword: randomUUID(), clientOrigin: "http://localhost", jwtSecret: randomUUID(), jwtExpiresIn: "1h",
  };
  const { client, daos } = await connectDatabase(config);
  t.after(async () => { await client.db(config.mongoDatabase).dropDatabase(); await client.close(); });
  const server = createApp({ daos, config }).listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => new Promise(resolve => server.close(resolve)));
  const admin = await daos.users.findByEmail(config.adminEmail);
  const staff = await daos.users.createUser({ name: "Staff", email: "staff@example.invalid" });
  async function token(user) {
    const userId = user._id.toString();
    const session = await daos.sessions.createSession({ userId, expiresAt: new Date(Date.now() + 60000), refreshTokenHash: randomUUID() });
    return signToken({ userId, role: user.role, sessionId: session._id.toString() }, config);
  }
  const adminToken = await token(admin);
  const path = "http://127.0.0.1:" + server.address().port + "/api/v1/domain-hunter/keyword-scan";
  const request = (method, suffix = "", bearer = adminToken) => fetch(path + suffix, { method, headers: bearer ? { Authorization: "Bearer " + bearer } : {} });
  const initial = await request("GET");
  assert.equal(initial.status, 200);
  assert.equal((await initial.json()).data.state, "idle");
  assert.equal((await request("POST", "", null)).status, 401);
  assert.equal((await request("POST", "", await token(staff))).status, 403);
  const starts = await Promise.all([request("POST"), request("POST")]);
  const [first, duplicate] = await Promise.all(starts.map(async res => (await res.json()).data));
  assert.equal(first.state, "running");
  assert.ok(first.total > 1);
  assert.equal(first.startedAt, duplicate.startedAt);
  assert.equal((await (await request("POST", "/pause")).json()).data.state, "paused");
  assert.equal((await (await request("POST")).json()).data.startedAt, first.startedAt);
});

test("registry checks, leases, throttling and progress survive worker changes", options, async (t) => {
  assert.equal(uri, "mongodb://127.0.0.1:27118");
  const { KeywordScan } = await import("../src/lib/keyword-scan.js");
  const client = await MongoClient.connect(uri);
  const db = client.db(fixtureName());
  t.after(async () => { await db.dropDatabase(); await client.close(); });
  let time = Date.now();
  const availability = new DomainAvailabilityDAO(db);
  const calls = [];
  let release;
  let enter;
  const checking = new Promise(resolve => { enter = resolve; });
  const names = ["hütte.ch", "hütte.ch", "reise.ch", "zelt.ch"];
  const replies = [
    () => new Promise(resolve => { release = resolve; enter(); }),
    () => { throw new AppError(429, "DOMAIN_CHECK_LIMIT", "limited"); },
    () => false,
  ];
  const check = async ascii => {
    calls.push(ascii);
    if (!replies.length) throw new Error("Invalid registry response");
    return replies.shift()();
  };
  const create = (domains = names) => new KeywordScan({
    db, domainAvailability: availability, domains, check, now: () => new Date(time),
  });
  const first = create();
  await first.start();
  let page = await first.status();
  assert.equal(page.total, 3);
  const active = first.step();
  await checking;
  const restarted = create(["different.ch"]);
  await restarted.step();
  assert.deepEqual(calls, ["xn--htte-0ra.ch"]);
  await first.pause();
  release(true);
  await active;
  page = await restarted.status();
  assert.equal(page.state, "paused");
  assert.equal(page.processed, 1);
  assert.equal(page.available, 1);
  time += 5000;
  await restarted.start();
  await restarted.step();
  page = await restarted.status();
  assert.equal(page.processed, 1);
  assert.ok(new Date(page.nextCheckAt).getTime() > time + 60000);
  await restarted.pause();
  await restarted.start();
  await restarted.step();
  assert.equal(calls.length, 2);
  time = new Date(page.nextCheckAt).getTime() + 1;
  await restarted.step();
  assert.equal((await restarted.status()).unavailable, 1);
  for (let tries = 0; tries < 6 && (await restarted.status()).state !== "completed"; tries++) {
    const next = await restarted.status();
    time = Math.max(time + 2000, new Date(next.nextCheckAt).getTime() + 1);
    await restarted.step();
  }
  page = await restarted.status();
  assert.equal(page.state, "completed");
  assert.equal(page.processed, 3);
  assert.equal(page.unknown, 1);
  assert.equal((await availability.getChecks(["zelt"])).size, 0);
  assert.equal((await availability.getChecks(["hütte"])).get("hütte.ch").available,true);
  await restarted.start();
  assert.equal((await restarted.status()).total, 1);
  assert.equal((await restarted.status()).processed, 0);
});


test("a background worker recovers an expired lease and fences an older result", options, async (t) => {
  assert.equal(uri, "mongodb://127.0.0.1:27118");
  const { KeywordScan } = await import("../src/lib/keyword-scan.js");
  const client = await MongoClient.connect(uri);
  const db = client.db(fixtureName());
  t.after(async () => { await db.dropDatabase(); await client.close(); });
  const domainAvailability = new DomainAvailabilityDAO(db);
  let time = Date.now();
  const settings = { db, domainAvailability, domains: ["reise.ch"], now: () => new Date(time) };
  let release;
  let enter;
  const checking = new Promise(resolve => { enter = resolve; });
  const old = new KeywordScan({ ...settings, check: () => new Promise(resolve => { release = resolve; enter(); }) });
  await old.start();
  const obsolete = old.step();
  await checking;
  time += 120000;
  const current = new KeywordScan({ ...settings, check: async () => false });
  current.startWorker();
  try {
    for (let poll = 0; poll < 100 && (await current.status()).state !== "completed"; poll++) await sleep(30);
    const status = await current.status();
    assert.equal(status.state, "completed");
    assert.equal(status.processed, 1);
    assert.equal(status.unavailable, 1);
  } finally {
    release(true);
    await obsolete;
    await current.stopWorker();
  }
  assert.equal((await old.status()).available, 0);
  assert.equal((await domainAvailability.getChecks(["reise"])).get("reise.ch").available, false);
});
