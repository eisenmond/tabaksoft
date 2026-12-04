import { shortLabelPatterns } from "../lib/ch-availability.js";
import { shortWordLabels } from "../lib/ch-short-words.js";

const SNAPSHOT_COLLECTION = "domain_hunter_available_ch";
const PAGE_SIZE = 48;

export class DomainAvailabilityDAO {
  constructor(db) {
    this.db = db;
    this.snapshot = db.collection(SNAPSHOT_COLLECTION);
    this.checks = db.collection("domain_hunter_ch_checks");
  }

  async createIndexes() {
    await this.checks.createIndex({ available: 1, length: 1, _id: 1 });
  }

  async list(query) {
    const { length, kind, spelling, prefix, after, word = "any" } = query;
    const metadata = await this.snapshot.findOne({ _id: "snapshot" });
    const filter = { available: true, length };
    const labelPattern = shortLabelPatterns[kind];
    if (kind !== "all" && !labelPattern) filter.kind = kind;
    if (spelling === "ae") filter.ae = true;
    if (spelling === "ä") filter.umlaut = true;
    if (prefix || after) filter._id = { ...(after ? { $gt: after } : { $gte: prefix }), $lt: `${prefix}\uffff` };
    if (labelPattern) filter._id = { ...filter._id, $regex: labelPattern };
    if (word !== "any") filter._id = { ...filter._id, $in: shortWordLabels(query) };

    const loadPage = (collection, query) => collection.find(query).sort({ _id: 1 }).limit(PAGE_SIZE + 1).toArray();
    const [snapshotRows, liveRows] = await Promise.all([
      metadata ? loadPage(this.snapshot, filter) : [],
      loadPage(this.checks, { ...filter, ...(metadata && { checkedAt: { $gte: metadata.checkedAt } }) }),
    ]);
    const rows = new Map(snapshotRows.map((row) => [row._id, row]));
    if (snapshotRows.length) {
      const updates = await this.checks.find({ _id: { $in: [...rows.keys()] }, checkedAt: { $gte: metadata.checkedAt } }).toArray();
      for (const row of updates) {
        if (row.available) rows.set(row._id, row);
        else rows.delete(row._id);
      }
    }
    for (const row of liveRows) rows.set(row._id, row);

    // At the first unread key of either source, request another page before merging further.
    const unread = [snapshotRows[PAGE_SIZE]?._id, liveRows[PAGE_SIZE]?._id].filter(Boolean).sort()[0];
    const keys = [...rows.keys()].filter((key) => !unread || key < unread).sort();
    const page = keys.slice(0, PAGE_SIZE);
    let next = null;
    if (keys.length > PAGE_SIZE) {
      next = page.at(-1);
    } else if (unread) {
      next = [...snapshotRows, ...liveRows].map(({ _id }) => _id).filter((key) => key < unread).sort().at(-1);
    }
    return {
      items: page.map((key) => ({ domain: `${key}.ch`, checkedAt: rows.get(key).checkedAt })),
      next,
      snapshotCheckedAt: metadata?.checkedAt ?? null,
    };
  }

  async saveCheck(domain, available, checkedAt) {
    try {
      await this.checks.updateOne(
        { _id: domain.label, $or: [{ checkedAt: { $lte: checkedAt } }, { checkedAt: { $exists: false } }] },
        { $set: { ...domain, available, checkedAt } },
        { upsert: true },
      );
    } catch (error) {
      if (error.code !== 11000) throw error;
    }
  }

  async getChecks(labels) {
    const rows = await this.checks.find({ _id: { $in: labels } }, { projection: { available: 1, checkedAt: 1 } }).toArray();
    return new Map(rows.map(({ _id, available, checkedAt }) => [`${_id}.ch`, { available, checkedAt }]));
  }

  async replaceSnapshot(checkedAt, stageId, load) {
    const staging = this.db.collection(`${SNAPSHOT_COLLECTION}_${stageId}`);
    try {
      await staging.insertOne({ _id: "snapshot", checkedAt });
      await load((names) => staging.bulkWrite(names.map((domain) => ({
        replaceOne: {
          filter: { _id: domain.label },
          replacement: { _id: domain.label, ...domain, available: true, checkedAt },
          upsert: true,
        },
      })), { ordered: false }));
      await staging.createIndex({ available: 1, length: 1, _id: 1 });
      await staging.rename(SNAPSHOT_COLLECTION, { dropTarget: true });
    } catch (error) {
      await staging.drop().catch((cleanupError) => console.error("Could not remove the staging availability snapshot", cleanupError));
      throw error;
    }
  }
}
