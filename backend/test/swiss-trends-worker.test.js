import assert from "node:assert/strict";
import test from "node:test";
import { setImmediate as settle } from "node:timers/promises";
import { startSwissTrendsWorker } from "../src/lib/swiss-trends-worker.js";

const hour = 60 * 60 * 1000;
const snapshot = {
  sourceUrl: "https://trends.google.com/trending/rss?geo=CH",
  region: "CH", fetchedAt: "2026-12-04T13:18:17Z",
  items: [{ query: "rente", publishedAt: "2026-12-04T11:00:00Z", approxTraffic: "1000+" }],
};

test("startup is nonblocking and hourly refreshes wait for an unfinished import", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const imported = [];
  let release;
  let fetches = 0;
  const stop = startSwissTrendsWorker(async (value) => {
    imported.push(value);
    await new Promise(resolve => { release = resolve; });
  }, { fetchSnapshot: async () => { fetches++; return snapshot; } });

  assert.equal(fetches, 0);
  t.mock.timers.tick(0);
  await settle();
  assert.deepEqual(imported, [snapshot]);
  t.mock.timers.tick(2 * hour);
  assert.equal(fetches, 1);
  release();
  await settle();
  t.mock.timers.tick(hour - 1);
  assert.equal(fetches, 1);
  t.mock.timers.tick(1);
  await settle();
  assert.deepEqual(imported, [snapshot, snapshot]);
  let stopped = false;
  const closing = stop().then(() => { stopped = true; });
  await settle();
  assert.equal(stopped, false);
  release();
  await closing;
  t.mock.timers.tick(hour);
  assert.equal(fetches, 2);
});

test("a failed feed cannot replace saved data and is retried on the next hourly refresh", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  let tries = 0;
  const errors = [];
  const imported = [];
  const stop = startSwissTrendsWorker(value => imported.push(value), {
    fetchSnapshot: async () => {
      if (++tries === 1) throw new Error("feed temporarily unavailable");
      return snapshot;
    },
    onError: error => errors.push(error.message),
  });
  t.mock.timers.tick(0);
  await settle();
  assert.deepEqual(imported, []);
  assert.deepEqual(errors, ["feed temporarily unavailable"]);
  t.mock.timers.tick(hour - 1);
  assert.equal(tries, 1);
  t.mock.timers.tick(1);
  await settle();
  assert.deepEqual(imported, [snapshot]);
  await stop();
});

test("shutdown aborts an in-flight download and discards a late feed result", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  let requestSignal;
  let finish;
  const imported = [];
  const stop = startSwissTrendsWorker(value => imported.push(value), {
    fetchSnapshot: signal => {
      requestSignal = signal;
      return new Promise(resolve => { finish = resolve; });
    },
  });
  t.mock.timers.tick(0);
  assert.equal(requestSignal.aborted, false);
  const closing = stop();
  assert.equal(requestSignal.aborted, true);
  finish(snapshot);
  await closing;
  t.mock.timers.tick(2 * hour);
  assert.deepEqual(imported, []);
});
