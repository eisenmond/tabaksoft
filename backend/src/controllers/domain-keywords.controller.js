import { asyncHandler } from "../lib/async-handler.js";
import { keywordCatalogues } from "../lib/domain-keywords.js";
import { badRequest } from "../lib/errors.js";

const PAGE_SIZE = 50;
const filters = new Set(["all", "either", "english", "german", "both", "unchecked"]);

function parseQuery({ words, language = "english", page = "1", q = "", filter = "all" }) {
  if (words !== "1" && words !== "2") throw badRequest("Choose 1 or 2 words.");
  if (language !== "english" && language !== "german") throw badRequest("Choose English or German for the word count.");
  if (typeof page !== "string" || !/^[1-9]\d{0,7}$/.test(page)) throw badRequest("Choose a positive page number.");
  if (typeof q !== "string" || q.length > 128) throw badRequest("Search with up to 128 characters.");
  if (!filters.has(filter)) throw badRequest("Choose a valid availability filter.");
  return { words: Number(words), language, page: Number(page), search: q.trim().normalize("NFC").toLowerCase(), filter };
}

function matches(filter, english, german) {
  switch (filter) {
    case "either": return english === true || german === true;
    case "english": return english === true;
    case "german": return german === true;
    case "both": return english === true && german === true;
    case "unchecked": return english == null || german == null;
    default: return true;
  }
}

function checkedName(name, checks) {
  const result = checks.get(name.domain);
  return { ...name, available: result?.available ?? null, checkedAt: result?.checkedAt ?? null };
}

export function createDomainKeywordsController({ domainAvailability }) {
  return {
    list: asyncHandler(async (req, res) => {
      const { words, language, page, search, filter } = parseQuery(req.query);
      const { rows, labels } = keywordCatalogues[language].get(words);
      const checks = await domainAvailability.getChecks(labels);
      const englishFree = new Set();
      const germanFree = new Set();
      let bothAvailable = 0;
      const filtered = rows.filter(row => {
        const en = checks.get(row.english.domain)?.available;
        const de = checks.get(row.german.domain)?.available;
        if (en === true) englishFree.add(row.english.domain);
        if (de === true) germanFree.add(row.german.domain);
        if (en === true && de === true) bothAvailable++;
        return row.searchText.includes(search) && matches(filter, en, de);
      });
      const currentPage = Math.min(page, Math.max(1, Math.ceil(filtered.length / PAGE_SIZE)));
      const start = (currentPage - 1) * PAGE_SIZE;
      const items = filtered.slice(start, start + PAGE_SIZE).map(({ english, german, source }) => ({
        english: checkedName(english, checks), german: checkedName(german, checks), source,
      }));
      res.set("Cache-Control", "no-store").json({ data: {
        items, page: currentPage, pageSize: PAGE_SIZE, filteredTotal: filtered.length,
        totals: { pairs: rows.length, englishAvailable: englishFree.size, germanAvailable: germanFree.size,
          bothAvailable, uncheckedNames: labels.length - checks.size },
      } });
    }),
  };
}
