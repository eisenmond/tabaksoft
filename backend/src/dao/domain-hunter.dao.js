import { IMPORT_TIMEOUT_MS } from "../lib/ch-zone.js";
import { AppError, conflict } from "../lib/errors.js";

const ZONE = "ch";
const ACTIVE_COLLECTION = "domain_hunter_ch";
const RETRY_INTERVAL_MS = 24 * 60 * 60 * 1000;
const PAGE_SIZE = 50;

export class DomainHunterDAO {
  constructor(db) {
    this.active = db.collection(ACTIVE_COLLECTION);
    this.staging = db.collection(`${ACTIVE_COLLECTION}_staging`);
    this.jobs = db.collection("domain_hunter_jobs");
  }

  async getStatus() {
    const [snapshot, latest] = await Promise.all([
      this.active.findOne({ _id: ZONE }),
      this.jobs.findOne({ _id: ZONE }),
    ]);
    const startedAt = latest?.startedAt?.getTime();
    const nextImportAt = startedAt ? new Date(startedAt + RETRY_INTERVAL_MS) : null;
    let state = "idle";
    let error = null;

    if (latest && snapshot?.startedAt.getTime() !== startedAt) {
      if (!latest.error && Date.now() < startedAt + IMPORT_TIMEOUT_MS) {
        state = "running";
      } else {
        state = "failed";
        error = latest.error || "The zone import was interrupted.";
      }
    }

    return {
      state,
      error,
      nextImportAt,
      snapshot: snapshot ? {
        serial: snapshot.serial,
        recordCount: snapshot.recordCount,
        importedAt: snapshot.importedAt,
      } : null,
    };
  }

  async getRecords(search, cursor) {
    const snapshot = await this.active.findOne({ _id: ZONE });
    if (!snapshot) return { items: [], next: null };

    const version = `${snapshot.startedAt.getTime()}/`;
    const prefix = `${version}${search}`;
    if (cursor && !cursor.startsWith(prefix)) {
      throw conflict("This results page has expired. Start the search again.");
    }
    const range = cursor ? { $gt: cursor } : { $gte: prefix };
    const records = await this.active.find({ _id: { ...range, $lt: `${prefix}\uffff` } })
      .sort({ _id: 1 }).limit(PAGE_SIZE + 1).toArray();
    const items = records.slice(0, PAGE_SIZE);
    return { items, next: records.length > PAGE_SIZE ? items.at(-1)._id : null };
  }

  async findDelegated(labels, snapshotImportedAt) {
    const readSnapshot = () => this.active.findOne({ _id: ZONE }, { projection: { startedAt: 1, importedAt: 1 } });
    const expected = snapshotImportedAt ? new Date(snapshotImportedAt).getTime() : null;
    const snapshot = await readSnapshot();
    if (expected !== null && snapshot?.importedAt.getTime() !== expected) {
      throw conflict("The zone snapshot changed. Reload the results to use the latest snapshot.");
    }
    if (!snapshot || !labels.length) return new Set();

    const generation = snapshot.startedAt.getTime();
    const ranges = labels.map((label) => {
      const prefix = `${generation}/${label}.ch./`;
      return { _id: { $gte: prefix, $lt: `${prefix}\uffff` } };
    });
    const records = await this.active.find({ type: "NS", class: "IN", $or: ranges }, {
      projection: { _id: 0, owner: 1 },
    }).toArray();
    if (expected !== null && (await readSnapshot())?.importedAt.getTime() !== expected) {
      throw conflict("The zone snapshot changed. Reload the results to use the latest snapshot.");
    }
    return new Set(records.map(({ owner }) => owner.slice(0, -4)));
  }

  async startImport() {
    const startedAt = new Date();
    try {
      // The unique job ID makes the daily claim atomic across processes and restarts.
      await this.jobs.updateOne(
        { _id: ZONE, startedAt: { $lte: new Date(startedAt.getTime() - RETRY_INTERVAL_MS) } },
        { $set: { startedAt }, $unset: { error: "" } },
        { upsert: true },
      );
    } catch (error) {
      if (error.code === 11000) {
        throw new AppError(429, "ZONE_IMPORT_LIMIT", "Switch allows one transfer every 24 hours.");
      }
      throw error;
    }
    return startedAt;
  }

  async clearStaging() {
    await this.staging.drop().catch((error) => {
      if (error.code !== 26) throw error;
    });
  }

  async replaceZone(startedAt, transfer) {
    await this.clearStaging();
    try {
      const summary = await transfer((records) => this.staging.insertMany(records));
      await this.staging.insertOne({ _id: ZONE, startedAt, importedAt: new Date(), ...summary });
      await this.staging.rename(ACTIVE_COLLECTION, { dropTarget: true });
    } catch (error) {
      await this.clearStaging().catch((cleanupError) => console.error("Could not clear the staging zone", cleanupError));
      throw error;
    }
  }

  async failImport(startedAt, message) {
    await this.jobs.updateOne({ _id: ZONE, startedAt }, { $set: { error: message } });
  }
}
