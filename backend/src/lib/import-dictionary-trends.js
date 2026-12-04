import "dotenv/config";
import { MongoClient } from "mongodb";
import { DictionaryTrendsDAO } from "../dao/dictionary-trends.dao.js";

async function main() {
  const { MONGODB_URI, MONGODB_DB } = process.env;
  if (!MONGODB_URI || !MONGODB_DB) throw new Error("MONGODB_URI and MONGODB_DB are required.");
  const chunks = [];
  let bytes = 0;
  for await (const chunk of process.stdin) {
    bytes += chunk.length;
    if (bytes > 16 * 1024 * 1024) throw new Error("Trends snapshot exceeds 16 MiB.");
    chunks.push(chunk);
  }
  const snapshot = JSON.parse(Buffer.concat(chunks).toString("utf8"));
  const client = new MongoClient(MONGODB_URI);
  try {
    await client.connect();
    const trends = new DictionaryTrendsDAO(client.db(MONGODB_DB));
    await trends.createIndexes();
    const result = await trends.importSnapshot(snapshot);
    console.log(JSON.stringify(result));
  } finally {
    await client.close();
  }
}

main().catch(error => {
  console.error("Trends import failed.", error.message);
  process.exitCode = 1;
});
