import { randomUUID } from "node:crypto";
import { setTimeout as sleep } from "node:timers/promises";
import { checkAvailability } from "./ch-availability.js";
import { AppError } from "./errors.js";

const ID = "switch-domain-check";
export const REGISTRY_INTERVAL_MS = 1000;
const LEASE_MS = 30000;

export class RegistryPacer {
  constructor(db, now = () => new Date()) {
    this.gates = db.collection("domain_hunter_registry_limits");
    this.keywordJobs = db.collection("domain_hunter_keyword_scans");
    this.now = now;
  }

  async initialize() {
    if (this.initialized) return;
    // Carry forward any cooldown saved by the keyword worker before this shared gate existed.
    const old = await this.keywordJobs.findOne({ _id: "current", attempts: { $gt: 0 } }, { projection: { nextCheckAt: 1 } });
    await this.gates.updateOne({ _id: ID }, { $setOnInsert: {
      nextAt: old?.nextCheckAt || new Date(0), leaseUntil: new Date(0), failures: 0,
    } }, { upsert: true });
    this.initialized = true;
  }

  async attempt(ascii, check = checkAvailability) {
    await this.initialize();
    const now = this.now();
    const lease = randomUUID();
    const { value: gate } = await this.gates.findOneAndUpdate(
      { _id: ID, leaseUntil: { $lte: now }, nextAt: { $lte: now } },
      { $set: { lease, leaseUntil: new Date(now.getTime() + LEASE_MS) } },
      { returnDocument: "after" },
    );
    if (!gate) {
      const current = await this.gates.findOne({ _id: ID });
      const error = new AppError(429, "REGISTRY_SLOT_BUSY", "The registry is busy. Please try again shortly.");
      // An in-flight lookup normally finishes well before its crash-recovery lease expires.
      error.retryAt = current.leaseUntil > now
        ? new Date(Math.max(current.nextAt.getTime(), now.getTime() + 250))
        : current.nextAt;
      throw error;
    }

    let failures = 0;
    const startedAt = this.now();
    let nextAt = new Date(startedAt.getTime() + REGISTRY_INTERVAL_MS);
    try {
      return await check(ascii, startedAt);
    } catch (error) {
      const base = error.code === "DOMAIN_CHECK_LIMIT" ? 900000 : error.code === "DOMAIN_CHECK_TEMPORARY" ? 60000 : 0;
      failures = base ? gate.failures + 1 : 0;
      const delay = base ? Math.min(3600000, base * 2 ** Math.min(failures - 1, 8)) : REGISTRY_INTERVAL_MS;
      nextAt = new Date(this.now().getTime() + delay);
      if (base) error.retryAt = nextAt;
      throw error;
    } finally {
      await this.gates.updateOne({ _id: ID, lease }, {
        $set: { nextAt, leaseUntil: new Date(0), failures },
        $unset: { lease: "" },
      });
    }
  }

  async check(ascii, check = checkAvailability) {
    // Let a manual check through during ordinary pacing without holding the request open through a registry cooldown.
    const deadline = Date.now() + 3000;
    for (;;) {
      try { return await this.attempt(ascii, check); }
      catch (error) {
        const delay = error.retryAt?.getTime() - this.now().getTime();
        if (error.code !== "REGISTRY_SLOT_BUSY" || Date.now() + delay > deadline) throw error;
        await sleep(Math.max(25, delay));
      }
    }
  }
}
