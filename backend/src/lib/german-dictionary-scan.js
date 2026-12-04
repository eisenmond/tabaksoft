import { KeywordScan } from "./keyword-scan.js";

const CHUNK_SIZE = 1024;

export class GermanDictionaryScan extends KeywordScan {
  constructor({ dictionary, ...options }) {
    super({ ...options, domains: dictionary.labels, catalogueId: dictionary.id, collection: "domain_hunter_german_dictionary_scans" });
    this.source = dictionary.source;
    this.results = options.db.collection("domain_hunter_german_dictionary_results");
    this.chunks = options.db.collection("domain_hunter_german_dictionary_chunks");
  }

  async status() {
    const run = await super.status();
    const source = run.catalogueId === this.catalogue ? this.source :
      (await this.chunks.findOne({ _id: run.catalogueId }, { projection: { source: 1 } }))?.source;
    return { ...run, source };
  }

  async createIndexes() {
    await this.results.createIndex({ runId: 1, outcome: 1, label: 1 });
  }

  async saveCatalogue() {
    const ready = await this.chunks.findOne({ _id: this.catalogue }, { projection: { total: 1 } });
    if (ready) return;
    // Never put a full dictionary into one BSON document. Publish the version marker last.
    let writes = [];
    for (let i = 0; i < this.domains.length; i += CHUNK_SIZE) {
      const chunk = Math.floor(i / CHUNK_SIZE);
      writes.push({ updateOne: {
        filter: { _id: this.catalogue + "/" + chunk },
        update: { $setOnInsert: { chunk, catalogue: this.catalogue, labels: this.domains.slice(i, i + CHUNK_SIZE) } }, upsert: true,
      } });
      if (writes.length === 32) {
        await this.chunks.bulkWrite(writes);
        writes = [];
      }
    }
    if (writes.length) await this.chunks.bulkWrite(writes);
    await this.chunks.updateOne({ _id: this.catalogue }, { $setOnInsert: { total: this.domains.length, source: this.source } }, { upsert: true });
  }

  async labelsForCatalogue(id) {
    if (id === this.catalogue) return this.domains;
    if (this.previous?.id !== id) {
      const version = await this.chunks.findOne({ _id: id });
      const chunks = await this.chunks.find({ catalogue: id }).sort({ chunk: 1 }).toArray();
      const domains = chunks.flatMap(chunk => chunk.labels);
      if (!version || domains.length !== version.total) throw new Error("The saved dictionary version is incomplete.");
      this.previous = { id, domains };
    }
    return this.previous.domains;
  }

  getDomains(catalogue) {
    return this.labelsForCatalogue(catalogue);
  }

  async saveObservation(job, target, outcome, checkedAt) {
    const { label } = target;
    await this.results.updateOne({ _id: job.runId + "/" + label }, { $setOnInsert: {
      runId: job.runId, label, ordinal: job.processed, outcome, checkedAt,
    } }, { upsert: true });
    await super.saveObservation(job, target, outcome, checkedAt);
  }
}
