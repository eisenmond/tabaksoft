import { readFileSync } from "node:fs";
import { chLetters, shortLabelPatterns } from "./ch-availability.js";

export const wordFilters = ["any", "de", "en"];

const dictionaryFiles = {
  de: new URL("../data/short-words-de.txt", import.meta.url),
  en: new URL("../data/short-words-en.txt", import.meta.url),
};
const dictionaries = new Map();
const dictionaryWord = new RegExp(`^[${chLetters}]{3,4}$`);

function dictionary(language) {
  if (!dictionaries.has(language)) {
    const source = readFileSync(dictionaryFiles[language], "utf8");
    const labels = source.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
    if (!labels.length || labels.some((label) => !dictionaryWord.test(label))) {
      throw new Error(`Invalid short-domain dictionary for ${language}.`);
    }
    dictionaries.set(language, [...new Set(labels)].sort());
  }
  return dictionaries.get(language);
}

export function shortWordLabels({ word, length, kind, spelling, prefix = "", after = "" }) {
  if (kind === "numbers" || kind === "mixed" || prefix.length > length) return [];
  const labelPattern = shortLabelPatterns[kind];

  return dictionary(word).filter((label) =>
    label.length === length && label > after && label.startsWith(prefix)
    && (spelling === "any" || label.includes(spelling))
    && (!labelPattern || labelPattern.test(label)));
}
