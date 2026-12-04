import { createHash } from "node:crypto";
import { germanDictionary, lowerBound } from "../lib/german-dictionary.js";

const dashboard = "https://trends.google.com/trending?geo=CH";
const sources = new Set([dashboard + "&hours=168&hl=en", "https://trends.google.com/trending/rss?geo=CH"]);

function date(value, field) {
  if (typeof value !== "string" || !/^\d{4}-\d\d-\d\dT.+(?:Z|[+-]\d\d:\d\d)$/i.test(value) ||
      !Number.isFinite(Date.parse(value))) throw new Error("Invalid Trends " + field + ".");
  return new Date(value);
}

function volumeLowerBound(bucket) {
  const match = /^(\d{1,3}(?:,\d{3})+|\d+)(\.\d+)?\s*([KMB])?\+?$/i.exec(bucket ?? "");
  if (!match) return null;
  const amount = Number(match[1].replaceAll(",", "") + (match[2] ?? ""));
  const scale = {K:1e3, M:1e6, B:1e9}[match[3]?.toUpperCase()] ?? 1;
  const count = amount * scale;
  return Number.isSafeInteger(count) ? count : null;
}

function sourceItem(row) {
  const query = typeof row?.query === "string" ? row.query.trim().normalize("NFC") : "";
  if (!query || query.length > 1000) throw new Error("Invalid Trends query.");
  const approxTraffic = row.approxTraffic ?? null;
  if (approxTraffic !== null && (typeof approxTraffic !== "string" || approxTraffic.length > 100)) {
    throw new Error("Invalid Trends approximate traffic bucket.");
  }
  return { query, publishedAt: date(row.publishedAt, "publishedAt"), approxTraffic };
}

function newView() {
  return {
    summary: { sourceUrl: dashboard, region: "CH", firstFetchedAt: null, lastFetchedAt: null, matchedWords: 0, snapshots: 0 },
    matches: new Map(), labels: [], seen: new Set(), modifiedSince: null, refreshAfter: 0,
  };
}

export class DictionaryTrendsDAO {
  constructor(db, dictionary = germanDictionary) {
    this.snapshots = db.collection("domain_hunter_german_dictionary_trends");
    this.dictionary = dictionary;
    this.views = new Map();
  }

  async createIndexes() {
    await this.snapshots.createIndex({ catalogueId: 1, modifiedAt: 1 });
  }

  async importSnapshot(snapshot) {
    if (snapshot?.region !== "CH" || !sources.has(snapshot.sourceUrl)) throw new Error("Invalid Swiss Trends source.");
    const { sourceUrl, region } = snapshot;
    const fetchedAt = date(snapshot.fetchedAt, "fetchedAt");
    if (!Array.isArray(snapshot.items) || !snapshot.items.length) throw new Error("Empty Swiss Trends snapshot.");
    const catalogueId = this.dictionary.id;
    const items = snapshot.items.map(sourceItem);
    const matches = [];
    for (const row of items) {
      const label = row.query.toLowerCase().replaceAll("ß", "ss");
      if (this.dictionary.labels[lowerBound(this.dictionary.labels, label)] === label) {
        matches.push({ label, ...row, volumeLowerBound: volumeLowerBound(row.approxTraffic) });
      }
    }
    // Feed order and fetch time can change without any revision to the published observations.
    const contents = items.map(row => JSON.stringify(row)).sort();
    const snapshotId = createHash("sha256").update(JSON.stringify([catalogueId, sourceUrl, contents])).digest("hex");
    const result = await this.snapshots.updateOne({ _id: snapshotId }, {
      $setOnInsert: { catalogueId, sourceUrl, region, itemCount: items.length, matches },
      $min: { firstFetchedAt: fetchedAt }, $max: { lastFetchedAt: fetchedAt }, $currentDate: { modifiedAt: true },
    }, { upsert: true });
    const cached = this.views.get(catalogueId);
    if (cached) cached.refreshAfter = 0;
    return { snapshotId, inserted: Boolean(result.upsertedCount), items: items.length,
      matchedEvents: matches.length, matchedWords: new Set(matches.map(row => row.label)).size };
  }

  async view(catalogueId) {
    let view = this.views.get(catalogueId);
    if (!view) {
      view = newView();
      this.views.set(catalogueId, view);
    }
    if (view.refreshAfter <= Date.now()) {
      view.loading ??= this.refresh(catalogueId, view).finally(() => { delete view.loading; });
      await view.loading;
    }
    return view;
  }

  async refresh(catalogueId, view) {
    const filter = { catalogueId };
    // Re-read the cutoff millisecond to catch concurrent imports with identical timestamps.
    if (view.modifiedSince) filter.modifiedAt = { $gte: view.modifiedSince };
    const rows = this.snapshots.find(filter);
    const summary = view.summary;
    let modifiedSince = view.modifiedSince;
    for await (const row of rows) {
      view.seen.add(row._id);
      if (!modifiedSince || row.modifiedAt > modifiedSince) modifiedSince = row.modifiedAt;
      if (!summary.firstFetchedAt || row.firstFetchedAt < summary.firstFetchedAt) summary.firstFetchedAt = row.firstFetchedAt;
      if (!summary.lastFetchedAt || row.lastFetchedAt > summary.lastFetchedAt) summary.lastFetchedAt = row.lastFetchedAt;
      for (const { label, ...event } of row.matches) {
        const old = view.matches.get(label);
        if (old && (old.publishedAt > event.publishedAt ||
            (+old.publishedAt === +event.publishedAt && old.fetchedAt > row.lastFetchedAt))) continue;
        view.matches.set(label, { ...event, sourceUrl: row.sourceUrl, fetchedAt: row.lastFetchedAt });
      }
    }
    view.modifiedSince = modifiedSince;
    summary.snapshots = view.seen.size;
    if (summary.matchedWords !== view.matches.size) view.labels = [...view.matches.keys()].sort();
    summary.matchedWords = view.matches.size;
    view.refreshAfter = Date.now() + 5_000;
  }
}
