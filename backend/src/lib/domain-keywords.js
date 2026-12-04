import { readFileSync } from "node:fs";
import { parseDomain } from "./ch-availability.js";

function candidate(keyword) {
  const { label } = parseDomain(keyword.replaceAll(" ", ""));
  return { keyword, domain: label + ".ch" };
}

const file = new URL("../data/domain-keywords.json", import.meta.url);
const seeds = JSON.parse(readFileSync(file, "utf8"));

const pairs = seeds.map(({ english, german, source }) => {
  const en = candidate(english);
  const de = candidate(german);
  return {
    english: en, german: de, source,
    searchText: [english, german, en.domain, de.domain].join("\n").toLowerCase(),
  };
});

function groupByWordCount(entries, language) {
  const grouped = new Map();
  for (const words of [1, 2]) {
    const rows = entries.filter(row => row[language].keyword.split(" ").length === words);
    const names = new Set(rows.flatMap(({ english, german }) => [english.domain, german.domain]));
    grouped.set(words, { rows, labels: [...names].map(name => name.slice(0, -3)) });
  }
  return grouped;
}

const germanOrder = new Intl.Collator("de-CH");
const byGerman = [...pairs].sort((a, b) => germanOrder.compare(a.german.keyword, b.german.keyword));
export const keywordCatalogues = {
  english: groupByWordCount(pairs, "english"),
  german: groupByWordCount(byGerman, "german"),
};

// Keep one queue entry when translations or entries share a domain.
export const keywordDomains = [...new Set(pairs.flatMap(({ english, german }) => [english.domain, german.domain]))];
