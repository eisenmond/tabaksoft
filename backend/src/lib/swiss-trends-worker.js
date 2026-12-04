import { execFile } from "node:child_process";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

const runFile = promisify(execFile);
const script = fileURLToPath(new URL("../../../scripts/fetch-swiss-trends.py", import.meta.url));
const hour = 60 * 60 * 1000;

async function fetchSwissFeed(signal) {
  const { stdout } = await runFile("python3", [script], {
    encoding: "utf8", timeout: 45000, maxBuffer: 512 * 1024, killSignal: "SIGKILL", signal,
  });
  return JSON.parse(stdout);
}

export function startSwissTrendsWorker(importSnapshot, {
  fetchSnapshot = fetchSwissFeed,
  onError = error => console.error("Swiss Google Trends refresh failed", error.message),
} = {}) {
  const controller = new AbortController();
  const { signal } = controller;
  let timer;
  let inFlight;

  async function refresh() {
    try {
      const snapshot = await fetchSnapshot(signal);
      if (!signal.aborted) await importSnapshot(snapshot);
    } catch (error) {
      if (!signal.aborted) onError(error);
    } finally {
      if (!signal.aborted) schedule(hour);
    }
  }

  function schedule(delay) {
    timer = setTimeout(() => { inFlight = refresh(); }, delay);
    timer.unref();
  }

  schedule(0);
  return async function stop() {
    clearTimeout(timer);
    controller.abort();
    await inFlight;
  };
}
