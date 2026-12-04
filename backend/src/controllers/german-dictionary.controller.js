import { asyncHandler } from "../lib/async-handler.js";
import { badRequest, conflict } from "../lib/errors.js";
import { germanDictionary, lowerBound } from "../lib/german-dictionary.js";

const pageSize = 50;
const filters = new Set(["all", "checked", "available", "unavailable", "unknown", "pending"]);

function parseQuery({ prefix = "", filter = "all", after = "", trends = "all" }) {
  if (trends !== "all" && trends !== "matched") throw badRequest("Choose a Trends filter.");
  if (!filters.has(filter)) throw badRequest("Choose a dictionary status.");
  if (typeof prefix !== "string" || prefix.length > 80) throw badRequest("Enter a German word prefix.");
  prefix = prefix.trim().normalize("NFC").toLowerCase().replaceAll("ß", "ss");
  if (!/^\p{L}*$/u.test(prefix)) throw badRequest("Use letters for the word prefix.");
  if (typeof after !== "string" || after.length > 80 || !/^\p{L}*$/u.test(after) || (after && !after.startsWith(prefix))) {
    throw badRequest("Invalid dictionary page cursor.");
  }
  return { prefix, filter, after, trends };
}

function item(word, result) {
  return { word, domain: word + ".ch", status: result?.outcome ?? "pending", checkedAt: result?.checkedAt ?? null };
}

async function registryItems(scan, state, page, done) {
  const observations = done.length ? await scan.results.find({
    _id: { $in: done.map(label => state.runId + "/" + label) }, ordinal: { $lt: state.processed },
  }).toArray() : [];
  const byLabel = new Map(observations.map(row => [row.label, row]));
  if (byLabel.size !== done.length) throw conflict("Dictionary results changed. Reload this page.");
  return page.map(label => item(label, byLabel.get(label)));
}

async function matchedItems(scan, state, catalogueId, matched, { prefix, after, filter }) {
  if (!matched.length) return [];
  const catalogue = await scan.labelsForCatalogue(catalogueId);
  const pendingWord = catalogue[state.processed];
  const checkedEnd = pendingWord === undefined ? matched.length : lowerBound(matched, pendingWord);
  let from = lowerBound(matched, after || prefix, Boolean(after));
  if (filter === "pending") from = Math.max(from, checkedEnd);
  const end = filter === "all" || filter === "pending" ? matched.length : checkedEnd;
  const prefixEnd = Math.min(end, lowerBound(matched, prefix + "\uffff"));
  const items = [];
  while (from < prefixEnd && items.length <= pageSize) {
    const batch = matched.slice(from, Math.min(prefixEnd, from + pageSize + 1));
    const done = batch.slice(0, Math.max(0, checkedEnd - from));
    const rows = await registryItems(scan, state, batch, done);
    items.push(...rows.filter(row => filter === "all" || filter === "checked" || filter === row.status));
    from += batch.length;
  }
  return items;
}

export function createGermanDictionaryController({ germanDictionaryScan, dictionaryTrends }) {
  return {
    list: asyncHandler(async (req, res) => {
      const query = parseQuery(req.query);
      const { prefix, filter, after } = query;
      const state = await germanDictionaryScan.status();
      const catalogueId = state.catalogueId ?? germanDictionary.id;
      const source = state.source ?? (catalogueId === germanDictionary.id ? germanDictionary.source :
        { name: "Archived Swiss Standard German dictionary", version: catalogueId, url: germanDictionary.source.url });
      // Rows may be written just before a worker commits the count. Publish only committed ordinals.
      const committed = { runId: state.runId, ordinal: { $lt: state.processed } };
      const trends = await dictionaryTrends.view(catalogueId);
      let items;
      if (query.trends === "matched") {
        items = await matchedItems(germanDictionaryScan, state, catalogueId, trends.labels, query);
      } else if (filter === "all" || filter === "checked" || filter === "pending") {
        const labels = await germanDictionaryScan.labelsForCatalogue(catalogueId);
        const from = Math.max(filter === "pending" ? state.processed : 0,
          lowerBound(labels, after || prefix, Boolean(after)));
        const end = filter === "checked" ? Math.min(state.processed, from + pageSize + 1) : from + pageSize + 1;
        const page = labels.slice(from, end).filter(label => label.startsWith(prefix));
        const done = page.slice(0, Math.max(0, state.processed - from));
        items = await registryItems(germanDictionaryScan, state, page, done);
      } else if (state.processed) {
        const range = { ...(after ? { $gt: after } : { $gte: prefix }), $lt: prefix + "\uffff" };
        const rows = await germanDictionaryScan.results.find({ ...committed, outcome: filter, label: range })
          .sort({ label: 1 }).limit(pageSize + 1).toArray();
        items = rows.map(row => item(row.label, row));
      } else {
        items = [];
      }
      const next = items.length > pageSize ? items[pageSize - 1].word : null;
      const page = items.slice(0, pageSize).map(row => ({ ...row, trend: trends.matches.get(row.word) ?? null }));
      res.set("Cache-Control", "no-store").json({ data: { items: page, next, source, total: state.total, trends: trends.summary } });
    }),
  };
}
