import { asyncHandler } from "../lib/async-handler.js";
import { badRequest, conflict } from "../lib/errors.js";
import { germanDictionary } from "../lib/german-dictionary.js";

const pageSize = 50;
const filters = new Set(["all", "checked", "available", "unavailable", "unknown", "pending"]);

function parseQuery({ prefix = "", filter = "all", after = "" }) {
  if (!filters.has(filter)) throw badRequest("Choose a dictionary status.");
  if (typeof prefix !== "string" || prefix.length > 80) throw badRequest("Enter a German word prefix.");
  prefix = prefix.trim().normalize("NFC").toLowerCase().replaceAll("ß", "ss");
  if (!/^\p{L}*$/u.test(prefix)) throw badRequest("Use letters for the word prefix.");
  if (typeof after !== "string" || after.length > 80 || !/^\p{L}*$/u.test(after) || (after && !after.startsWith(prefix))) {
    throw badRequest("Invalid dictionary page cursor.");
  }
  return { prefix, filter, after };
}

// The word file and MongoDB use the same binary ordering for these NFC Latin labels.
function lowerBound(labels, value, exclusive) {
  let start = 0;
  let end = labels.length;
  while (start < end) {
    const middle = Math.floor((start + end) / 2);
    if (labels[middle] < value || (exclusive && labels[middle] === value)) start = middle + 1;
    else end = middle;
  }
  return start;
}

function item(word, result) {
  return { word, domain: word + ".ch", status: result?.outcome ?? "pending", checkedAt: result?.checkedAt ?? null };
}

export function createGermanDictionaryController({ germanDictionaryScan }) {
  return {
    list: asyncHandler(async (req, res) => {
      const { prefix, filter, after } = parseQuery(req.query);
      const state = await germanDictionaryScan.status();
      const catalogueId = state.catalogueId ?? germanDictionary.id;
      const source = state.source ?? (catalogueId === germanDictionary.id ? germanDictionary.source :
        { name: "Archived Swiss Standard German dictionary", version: catalogueId, url: germanDictionary.source.url });
      // Rows may be written just before a worker commits the count. Publish only committed ordinals.
      const committed = { runId: state.runId, ordinal: { $lt: state.processed } };
      let items;
      if (filter === "all" || filter === "checked" || filter === "pending") {
        const labels = await germanDictionaryScan.labelsForCatalogue(catalogueId);
        const from = Math.max(filter === "pending" ? state.processed : 0,
          lowerBound(labels, after || prefix, Boolean(after)));
        const end = filter === "checked" ? Math.min(state.processed, from + pageSize + 1) : from + pageSize + 1;
        const page = labels.slice(from, end).filter(label => label.startsWith(prefix));
        const done = page.slice(0, Math.max(0, state.processed - from));
        const observations = done.length ? await germanDictionaryScan.results
          .find({ _id: { $in: done.map(label => state.runId + "/" + label) }, ordinal: committed.ordinal }).toArray() : [];
        const byLabel = new Map(observations.map(row => [row.label, row]));
        if (byLabel.size !== done.length) throw conflict("Dictionary results changed. Reload this page.");
        items = page.map(label => item(label, byLabel.get(label)));
      } else if (state.processed) {
        const range = { ...(after ? { $gt: after } : { $gte: prefix }), $lt: prefix + "\uffff" };
        const rows = await germanDictionaryScan.results.find({ ...committed, outcome: filter, label: range })
          .sort({ label: 1 }).limit(pageSize + 1).toArray();
        items = rows.map(row => item(row.label, row));
      } else {
        items = [];
      }
      const next = items.length > pageSize ? items[pageSize - 1].word : null;
      res.set("Cache-Control", "no-store").json({ data: { items: items.slice(0, pageSize), next, source, total: state.total } });
    }),
  };
}
