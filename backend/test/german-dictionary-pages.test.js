import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import test from "node:test";
import { MongoClient } from "mongodb";
import { createApp } from "../src/app.js";
import { signToken } from "../src/lib/jwt.js";

const uri = process.env.TABAKSOFT_TEST_MONGODB_URI;
test("German dictionary paging keeps unknown, pending and previous-run observations distinct", {skip: !uri}, async t => {
  assert.equal(uri, "mongodb://127.0.0.1:27118");
  const client = await MongoClient.connect(uri);
  const db = client.db("tabaksoft_dictionary_pages_" + randomUUID().replaceAll("-", ""));
  t.after(async () => { await db.dropDatabase(); await client.close(); });
  const labels = ["aal", "aale", "aales", "aals", "ärger", "öfen"];
  const runId = randomUUID();
  const checkedAt = new Date("2026-12-01T12:00:00Z");
  const results = db.collection("results");
  await results.insertMany([
    {runId, ordinal:0, label:"aal", outcome:"unavailable", checkedAt},
    {runId, ordinal:1, label:"aale", outcome:"available", checkedAt},
    {runId, ordinal:2, label:"aales", outcome:"unknown", checkedAt},
    {runId, ordinal:3, label:"aals", outcome:"available", checkedAt},
    {runId:"old", ordinal:0, label:"öfen", outcome:"available", checkedAt},
  ].map(row => ({ ...row, _id: row.runId + "/" + row.label })));
  const config = { clientOrigin:"http://localhost", jwtSecret:randomUUID(), jwtExpiresIn:"10m" };
  const daos = {
    users: {findById:async () => ({role:"admin",status:"active"})}, sessions:{isActive:async () => true},
    germanDictionaryScan:{
      status:async()=>({runId, catalogueId:"fixture", processed:3, total:labels.length}),
      labelsForCatalogue:async id=>{assert.equal(id,"fixture");return labels;},
      results,
    },
  };
  const server = createApp({daos, config}).listen(0, "127.0.0.1");
  await once(server,"listening");
  t.after(()=>new Promise(done=>server.close(done)));
  const url="http://127.0.0.1:"+server.address().port+"/api/v1/domain-hunter/german-dictionary";
  const token=signToken({userId:"admin",sessionId:"fixture",role:"admin"},config);
  const query=async(params)=>fetch(url+"?"+new URLSearchParams(params), {headers:{Authorization:"Bearer "+token}});
  const all=await query({prefix:"AAL"});
  assert.equal(all.status,200);
  const page=(await all.json()).data;
  assert.deepEqual(page.items.map(x=>x.status),["unavailable","available","unknown","pending"]);
  assert.equal(page.items[2].checkedAt, checkedAt.toISOString());
  assert.equal(page.items[3].checkedAt,null);
  const free=(await (await query({filter:"available"})).json()).data;
  assert.deepEqual(free.items.map(x=>x.domain),["aale.ch"]);
  const checkedPage = await query({filter:"checked"});
  assert.equal(checkedPage.status,200);
  const checked = (await checkedPage.json()).data;
  assert.deepEqual(checked.items.map(row => [row.word, row.status]),[
    ["aal","unavailable"],["aale","available"],["aales","unknown"],
  ]);
  assert.equal(checked.next,null);
  const pending=(await (await query({filter:"pending"})).json()).data;
  assert.deepEqual(pending.items.map(x=>x.word),["aals","ärger","öfen"]);
  assert.equal((await query({filter:"invalid"})).status,400);
  assert.equal((await query({prefix:"invalid.name"})).status,400);
  assert.equal((await fetch(url)).status,401);
});
