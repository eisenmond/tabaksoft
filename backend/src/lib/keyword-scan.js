import { createHash, randomUUID } from "node:crypto";
import { checkAvailability, parseDomain } from "./ch-availability.js";

const CURRENT = "current";
const INTERVAL_MS = 1000;
const LEASE_MS = 30000;
const IDLE_POLL_MS = 15000;
const emptyCounts = { processed: 0, available: 0, unavailable: 0, unknown: 0 };

export class KeywordScan {
  constructor({ db, domainAvailability, domains, check = checkAvailability, now = () => new Date() }) {
    this.jobs = db.collection("domain_hunter_keyword_scans");
    this.availability = domainAvailability;
    this.domains = [...new Set(domains)];
    this.catalogue = createHash("sha256").update(this.domains.join("\n")).digest("hex");
    this.check = check;
    this.now = now;
  }

  async status() {
    const job = await this.jobs.findOne({ _id: CURRENT });
    if (!job) return { state: "idle", total: this.domains.length, ...emptyCounts, startedAt: null, updatedAt: null, nextCheckAt: null, message: "" };
    const { state, total, processed, available, unavailable, unknown, startedAt, updatedAt, nextCheckAt, message } = job;
    return { state, total, processed, available, unavailable, unknown, startedAt, updatedAt, nextCheckAt: state === "completed" ? null : nextCheckAt, message };
  }

  async start() {
    const prior = await this.jobs.findOne({ _id: CURRENT });
    const now = this.now();
    if (prior?.state === "paused") {
      // Preserve a registry cooldown and any lookup already in flight when resuming.
      await this.jobs.updateOne({ _id: CURRENT, runId: prior.runId, state: "paused" }, { $set: { state: "running", updatedAt: now } });
    } else if (!prior || prior.state === "completed") {
      // Keep the run's list immutable even if a different catalogue ships during the scan.
      await this.jobs.updateOne({ _id: this.catalogue }, { $setOnInsert: { domains: this.domains } }, { upsert: true });
      const job = {
        runId: randomUUID(), state: this.domains.length ? "running" : "completed",
        catalogue: this.catalogue, total: this.domains.length, ...emptyCounts, attempts: 0,
        startedAt: now, updatedAt: now, nextCheckAt: prior?.nextCheckAt > now ? prior.nextCheckAt : now,
        leaseUntil: new Date(0), message: "",
      };
      if (prior) {
        await this.jobs.replaceOne({ _id: CURRENT, runId: prior.runId, state: "completed" }, { _id: CURRENT, ...job });
      } else {
        await this.jobs.updateOne({ _id: CURRENT }, { $setOnInsert: job }, { upsert: true });
      }
    }
    this.schedule(0);
    return this.status();
  }

  async pause() {
    await this.jobs.updateOne({ _id: CURRENT, state: "running" }, { $set: { state: "paused", updatedAt: this.now() } });
    return this.status();
  }

  async getDomains(catalogue) {
    if (catalogue === this.catalogue) return this.domains;
    if (this.previous?.id !== catalogue) {
      const saved = await this.jobs.findOne({ _id: catalogue });
      if (!saved) throw new Error("The active scan's keyword list could not be loaded.");
      this.previous = { id: catalogue, domains: saved.domains };
    }
    return this.previous.domains;
  }

  async step() {
    const now = this.now();
    const lease = randomUUID();
    const { value: job } = await this.jobs.findOneAndUpdate({
      _id: CURRENT, state: "running", nextCheckAt: { $lte: now }, leaseUntil: { $lte: now },
    }, { $set: { lease, leaseUntil: new Date(now.getTime() + LEASE_MS) } }, { returnDocument: "after" });
    if (!job) {
      const current = await this.jobs.findOne({ _id: CURRENT });
      if (current?.state !== "running") return IDLE_POLL_MS;
      return Math.max(100, Math.min(IDLE_POLL_MS, Math.max(current.nextCheckAt, current.leaseUntil) - this.now()));
    }

    const guard = { _id: CURRENT, runId: job.runId, lease };
    const domains = await this.getDomains(job.catalogue);
    const target = parseDomain(domains[job.processed]);
    let available;
    try {
      available = await this.check(target.ascii);
    } catch (error) {
      const attempts = job.attempts + 1;
      const restricted = error.code === "DOMAIN_CHECK_LIMIT";
      const unavailableService = error.code === "DOMAIN_CHECK_TEMPORARY";
      if (restricted || unavailableService || (error.code !== "DOMAIN_CHECK_INVALID" && attempts < 3)) {
        const initialDelay = restricted ? 15 * 60000 : unavailableService ? 60000 : 10000;
        const delay = Math.min(initialDelay * 2 ** Math.min(attempts - 1, 8), 3600000);
        const finished = this.now();
        const message = restricted ? "SWITCH is limiting checks. This scan will retry automatically." : "The registry check failed. This scan will retry automatically.";
        await this.jobs.updateOne(guard, { $set: {
          attempts, nextCheckAt: new Date(finished.getTime() + delay), updatedAt: finished, leaseUntil: new Date(0), message,
        }, $unset: { lease: "" } });
        return delay;
      }
    }

    // A failed or invalid lookup never replaces an earlier, timestamped registry result.
    const outcome = available === true ? "available" : available === false ? "unavailable" : "unknown";
    if (outcome !== "unknown") await this.availability.saveCheck(target, available, now);
    const finished = this.now();
    const complete = job.processed + 1 === job.total;
    await this.jobs.updateOne(guard, {
      $inc: { processed: 1, [outcome]: 1 },
      $set: {
        ...(complete && { state: "completed" }), attempts: 0, message: "", updatedAt: finished,
        leaseUntil: new Date(0), nextCheckAt: new Date(finished.getTime() + INTERVAL_MS),
      },
      $unset: { lease: "" },
    });
    return INTERVAL_MS;
  }

  schedule(delay) {
    if (!this.workerEnabled || this.inFlight) return;
    clearTimeout(this.timer);
    this.timer = setTimeout(async () => {
      let nextDelay = IDLE_POLL_MS;
      this.inFlight = this.step();
      try { nextDelay = await this.inFlight; }
      catch (error) { console.error("Domain Hunter scan worker will retry", error); }
      finally { this.inFlight = null; this.schedule(nextDelay); }
    }, delay);
    this.timer.unref();
  }

  startWorker() {
    this.workerEnabled = true;
    this.schedule(0);
  }

  async stopWorker() {
    this.workerEnabled = false;
    clearTimeout(this.timer);
    await this.inFlight?.catch(() => {});
  }
}
