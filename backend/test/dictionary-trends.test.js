import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { MongoClient } from "mongodb";
import { DictionaryTrendsDAO } from "../src/dao/dictionary-trends.dao.js";

const uri = process.env.TABAKSOFT_TEST_MONGODB_URI;
const rss = "https://trends.google.com/trending/rss?geo=CH";
const csv = "https://trends.google.com/trending?geo=CH&hours=168&hl=en";
const dictionary = {id:"fixture", labels:["rente", "strasse", "öfen"]};
const start = "2026-12-04T11:00:00Z";
const event = (query, approxTraffic, publishedAt = start) => ({query, approxTraffic, publishedAt});
const snapshot = {sourceUrl:rss, region:"CH", fetchedAt:"2026-12-04T13:18:00Z", items:[
  event("Rente","1,000+"), event("RENTE","100+", "2026-12-03T12:00:00Z"),
  event("Straße","unreported"), event("O\u0308fen","200+"), event("Rente heute","2M+"),
]};

test("snapshots preserve historic episodes and source buckets, with atomic idempotent imports", {skip: !uri}, async t => {
  assert.equal(uri,"mongodb://127.0.0.1:27118");
  const client = await MongoClient.connect(uri);
  const db = client.db("tabaksoft_trends_" + randomUUID().replaceAll("-",""));
  t.after(async () => { await db.dropDatabase(); await client.close(); });
  const dao = new DictionaryTrendsDAO(db, dictionary);
  await dao.createIndexes();
  const laterCsv = {...snapshot, sourceUrl:csv, fetchedAt:"2026-12-04T13:21:00Z", items:[event("rente","2K+")]};
  await dao.importSnapshot(laterCsv);
  const [one, two] = await Promise.all([dao.importSnapshot(snapshot), dao.importSnapshot({...snapshot, items:[...snapshot.items].reverse()})]);
  assert.equal(one.inserted !== two.inserted,true);
  assert.equal(one.snapshotId,two.snapshotId);
  assert.equal(one.items,5);
  assert.equal(one.matchedWords,3);
  assert.equal(one.matchedEvents,4);
  const earlier = {...snapshot, fetchedAt:"2026-12-04T13:05:00Z"};
  await dao.importSnapshot(earlier);
  const {summary, matches} = await dao.view(dictionary.id);
  assert.equal(summary.snapshots,2);
  assert.equal(summary.matchedWords,3);
  assert.equal(summary.firstFetchedAt.toISOString(),"2026-12-04T13:05:00.000Z");
  assert.equal(summary.lastFetchedAt.toISOString(),"2026-12-04T13:21:00.000Z");
  assert.equal(matches.get("rente").sourceUrl,csv);
  assert.equal(matches.get("rente").volumeLowerBound,2000);
  assert.equal(matches.get("strasse").volumeLowerBound,null);
  assert.equal(matches.get("öfen").query,"Öfen");
  const saved = await db.collection("domain_hunter_german_dictionary_trends").findOne({_id:one.snapshotId});
  assert.equal(saved.matches.filter(e=>e.label==="rente").length,2);
  assert.equal(saved.matches.find(e=>e.approxTraffic==="1,000+").volumeLowerBound,1000);
  const otherCatalogue = await dao.view("archive");
  assert.equal(otherCatalogue.summary.snapshots,0);
  assert.equal(otherCatalogue.summary.matchedWords,0);
  await assert.rejects(dao.importSnapshot({...snapshot,items:[...snapshot.items,event("bad","100+","invalid")]}),/publishedAt/);
  await assert.rejects(dao.importSnapshot({...snapshot,sourceUrl:"https://example.org/"}),/source/);
  assert.equal(await db.collection("domain_hunter_german_dictionary_trends").countDocuments(),2);
});
