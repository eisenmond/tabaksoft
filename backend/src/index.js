import { createApp } from "./app.js";
import { getConfig } from "./config/env.js";
import { connectDatabase } from "./dao/index.js";
import { startSwissTrendsWorker } from "./lib/swiss-trends-worker.js";

const config = getConfig();
const { client, daos } = await connectDatabase(config);
daos.keywordScan.startWorker();
daos.germanDictionaryScan.startWorker();
const stopSwissTrends = startSwissTrendsWorker(snapshot => daos.dictionaryTrends.importSnapshot(snapshot));
const app = createApp({ daos, config });
const server = app.listen(config.port, config.host, () => console.log(`API listening on ${config.host}:${config.port}`));

async function shutdown(signal) {
  console.log(`${signal} received; closing server`);
  const stopped = Promise.all([daos.keywordScan.stopWorker(), daos.germanDictionaryScan.stopWorker(), stopSwissTrends()]);
  server.close(async () => { await stopped; await client.close(); process.exit(0); });
}
process.on("SIGINT", () => shutdown("SIGINT"));
process.on("SIGTERM", () => shutdown("SIGTERM"));
