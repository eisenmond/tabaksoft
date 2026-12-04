import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { MongoClient } from "mongodb";
import { createApp } from "../src/app.js";
import { connectDatabase } from "../src/dao/index.js";
import { DomainAvailabilityDAO } from "../src/dao/domain-availability.dao.js";
import { signToken } from "../src/lib/jwt.js";
import { AppError } from "../src/lib/errors.js";

const uri = process.env.TABAKSOFT_TEST_MONGODB_URI;
const options = { skip: !uri && "Set TABAKSOFT_TEST_MONGODB_URI to enable isolated MongoDB tests." };
const testDb = () => "dict_scan_test_" + randomUUID().replaceAll("-", "");

test("only an administrator can start and resume a separate German dictionary scan", options, async t => {
  assert.equal(uri, "mongodb://127.0.0.1:27118");
  const config = { mongoUri: uri, mongoDatabase: testDb(), clientOrigin: "http://localhost",
    adminName: "Smoke", adminEmail: "dictionary@example.invalid", adminPassword: randomUUID(), jwtSecret: randomUUID(), jwtExpiresIn: "10m" };
  const { client, daos } = await connectDatabase(config);
  t.after(async () => { await client.db(config.mongoDatabase).dropDatabase(); await client.close(); });
  const server = createApp({ daos, config }).listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => new Promise(resolve => server.close(resolve)));
  async function headers(user) {
    const id = user._id.toString();
    const session = await daos.sessions.createSession({ userId: id, refreshTokenHash: randomUUID(), expiresAt: new Date(Date.now() + 60000) });
    return { Authorization: "Bearer " + signToken({ userId: id, role: user.role, sessionId: session._id.toString() }, config) };
  }
  const admin = await headers(await daos.users.findByEmail(config.adminEmail));
  const user = await headers(await daos.users.createUser({ name: "Staff", email: "staff@example.invalid" }));
  const path = "http://127.0.0.1:" + server.address().port + "/api/v1/domain-hunter/german-dictionary/scan";
  const first = await fetch(path,{headers:admin});
  assert.equal(first.status, 200);
  assert.equal((await first.json()).data.state,"idle");
  assert.equal((await fetch(path,{method:"POST"})).status,401);
  assert.equal((await fetch(path,{method:"POST", headers:user})).status,403);
  async function action(suffix="") {
    const response = await fetch(path+suffix,{headers:admin,method:"POST"});
    assert.equal(response.status,200);
    return (await response.json()).data;
  }
  const [a,b] = await Promise.all([action(),action()]);
  assert.equal(a.state,"running");
  assert.ok(a.total>300000);
  assert.equal(a.runId,b.runId);
  assert.equal((await action("/pause")).state,"paused");
  assert.equal((await action()).runId,a.runId);
  assert.equal((await daos.keywordScan.status()).state,"idle");
});

test("the dictionary and keyword workers share registry limits and preserve versioned outcomes across restarts", options, async t => {
  assert.equal(uri, "mongodb://127.0.0.1:27118");
  const { GermanDictionaryScan } = await import("../src/lib/german-dictionary-scan.js");
  const { KeywordScan } = await import("../src/lib/keyword-scan.js");
  const client = await MongoClient.connect(uri);
  const db = client.db(testDb());
  t.after(async () => { await db.dropDatabase(); await client.close(); });
  let time = Date.now();
  const shared = { db, domainAvailability: new DomainAvailabilityDAO(db), now: () => new Date(time) };
  const words = { id:"version-1", labels:["ahorn","hütte","wurzel"] };
  const calls = [];
  const dictionary = new GermanDictionaryScan({ ...shared, dictionary:words, check: async ascii => {
    calls.push(ascii);
    throw new AppError(429,"DOMAIN_CHECK_LIMIT","Registry rate limited");
  }});
  const keywords = new KeywordScan({ ...shared, domains:["reisen.ch"], check: async () => { throw new Error("Network calls must respect registry cooldown"); } });
  await dictionary.createIndexes();
  await dictionary.start();
  await dictionary.step();
  const restricted = await dictionary.status();
  const ready = restricted.nextCheckAt.getTime() + 1;
  assert.ok(ready > time + 60000);
  await keywords.start();
  await keywords.step();
  assert.equal((await keywords.status()).processed,0);
  assert.ok((await keywords.status()).nextCheckAt.getTime() >= ready-1);
  let manualCalls = 0;
  await assert.rejects(keywords.pacer.check("reise.ch", async () => { manualCalls++; return true; }), e => e.code==="REGISTRY_SLOT_BUSY");
  assert.equal(manualCalls,0);
  time = ready;
  const second = new GermanDictionaryScan({ ...shared, dictionary:{id:"next-version",labels:["anderes"]}, check: async ascii => {
    calls.push(ascii);
    if (ascii==="wurzel.ch") throw new AppError(400,"DOMAIN_CHECK_INVALID","invalid");
    return ascii==="xn--htte-0ra.ch";
  } });
  const job=(await second.status()).runId;
  // Simulate process loss after saving the result, before acknowledging progress.
  const save = second.saveObservation.bind(second);
  let crash = true;
  second.saveObservation = async (...args) => {
    await save(...args);
    if (crash) { crash=false; throw new Error("simulated crash after result"); }
  };
  await assert.rejects(second.step(),/simulated crash/);
  assert.equal((await second.status()).processed,0);
  time += 60000;
  await second.step();
  assert.equal(calls.filter(name=>name==="ahorn.ch").length,2);
  for(let count=0;count<2;count++){ time+=2000;await second.step(); }
  const complete=await second.status();
  assert.equal(complete.state,"completed");
  assert.deepEqual([complete.processed,complete.available,complete.unavailable,complete.unknown],[3,1,1,1]);
  const results=await second.results.find({runId:job}).sort({ordinal:1}).toArray();
  assert.deepEqual(results.map(r=>[r.label,r.outcome]),[["ahorn","unavailable"],["hütte","available"],["wurzel","unknown"]]);
  assert.deepEqual(await second.labelsForCatalogue(complete.catalogueId),words.labels);
  const fresh=await second.start();
  assert.notEqual(fresh.runId,complete.runId);
  assert.deepEqual([fresh.total,fresh.processed],[1,0]);
  assert.equal(await second.results.countDocuments({runId:fresh.runId}),0);
});

test("healthy scans start once per second and wait for any slower registry reply", options, async t => {
  assert.equal(uri,"mongodb://127.0.0.1:27118");
  const { GermanDictionaryScan } = await import("../src/lib/german-dictionary-scan.js");
  const client = await MongoClient.connect(uri);
  const db = client.db(testDb());
  t.after(async () => { await db.dropDatabase(); await client.close(); });
  const start = Date.now();
  let time = start;
  const starts = [];
  let enter, finish;
  const slowStarted = new Promise(resolve => { enter = resolve; });
  const slowReply = new Promise(resolve => { finish = resolve; });
  const scanner = new GermanDictionaryScan({
    db, domainAvailability: new DomainAvailabilityDAO(db), now: () => new Date(time),
    dictionary: { id:"test-cadence", labels:["ahorn","birke","weide"] },
    check: async () => {
      starts.push(time);
      if (starts.length === 2) { enter(); await slowReply; }
      else time += 300;
      return true;
    },
  });
  await scanner.start();
  const delay = await scanner.step();
  assert.equal(delay,700);
  assert.equal((await scanner.status()).nextCheckAt.getTime(),start+1000);
  time = start+999;
  await assert.rejects(scanner.pacer.attempt("manuell.ch", async () => true),
    error => error.code==="REGISTRY_SLOT_BUSY" && error.retryAt.getTime()===start+1000);
  time++;
  const slow = scanner.step();
  await slowStarted;
  time += 1500;
  let extraCalls = 0;
  await assert.rejects(scanner.pacer.attempt("manuell.ch", async () => { extraCalls++; return true; }),
    error => error.code==="REGISTRY_SLOT_BUSY");
  finish();
  assert.equal(await slow,0);
  await scanner.step();
  assert.equal(extraCalls,0);
  assert.deepEqual(starts,[start,start+1000,start+2500]);
});
