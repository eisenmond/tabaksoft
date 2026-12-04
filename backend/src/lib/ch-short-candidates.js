import { domainToASCII } from "node:url";
import { asciiLetters, chLetters, kinds, parsePrefix, parseShortDomain, shortLabelPatterns, spellings } from "./ch-availability.js";
import { shortWordLabels, wordFilters } from "./ch-short-words.js";
import { badRequest } from "./errors.js";

const digits = "0123456789";
const allCharacters = [...`-${digits}${chLetters}`].sort();
const accentCharacters = allCharacters.filter((letter) => letter !== "-" && shortLabelPatterns.special.test(letter));
const alphabets = {
  all: allCharacters,
  letters: [...chLetters].sort(),
  numbers: [...digits],
  mixed: [...`${digits}${chLetters}`].sort(),
  ascii: [...asciiLetters],
  special: allCharacters,
};
const PAGE_SIZE = 48;
const BATCH_SIZE = 96;
const MAX_BATCHES = 8;

export function parseShortQuery(query) {
  const { length, kind = "all", spelling = "any", word = "any", after = "" } = query;
  if (!["3", "4"].includes(length) || !kinds.includes(kind) || !spellings.includes(spelling) || !wordFilters.includes(word)) {
    throw badRequest("Choose a valid length, character set, spelling, and word filter.");
  }
  const prefix = parsePrefix(query.prefix);
  const cursor = after === "" ? "" : parseShortDomain(after).label;
  if (cursor && (cursor.length !== Number(length) || !cursor.startsWith(prefix))) throw badRequest("Invalid results cursor.");
  return { length: Number(length), kind, spelling, word, prefix, after: cursor };
}

export function* shortLabels(query) {
  const { length, kind, spelling, word = "any", prefix = "", after = "" } = query;
  if (word !== "any") {
    yield* shortWordLabels(query);
    return;
  }

  const alphabet = alphabets[kind];
  if (prefix.length > length || [...prefix].some((letter) => !alphabet.includes(letter))) return;
  if (prefix.startsWith("-") || (spelling !== "any" && [...spelling].some((letter) => !alphabet.includes(letter)))) return;

  function* append(label, hasLetter, hasDigit) {
    if (label < after.slice(0, label.length)) return;
    const remaining = length - label.length;
    if (kind === "mixed" && remaining < Number(!hasLetter) + Number(!hasDigit)) return;
    if (spelling !== "any" && !label.includes(spelling)) {
      const required = spelling === "ae" && !label.endsWith("a") ? 2 : 1;
      if (remaining < required) return;
    }
    const needsSpecial = kind === "special" && !shortLabelPatterns.special.test(label);
    if (!remaining) {
      if (!needsSpecial && label > after && !label.endsWith("-") && label.slice(2, 4) !== "--") yield label;
      return;
    }

    // When only the final character can meet the filter, a hyphen would be invalid.
    const nextCharacters = remaining === 1 && needsSpecial ? accentCharacters : alphabet;
    for (const letter of nextCharacters) {
      if (letter === "-" && (!label.length || remaining === 1)) continue;
      yield* append(label + letter, hasLetter || chLetters.includes(letter), hasDigit || digits.includes(letter));
    }
  }

  yield* append(prefix, [...prefix].some((letter) => chLetters.includes(letter)), /\d/.test(prefix));
}

export async function findShortCandidates(query, { findDelegated, getChecks }) {
  const names = shortLabels(query);
  const items = [];
  let lastScanned = null;

  for (let batch = 0; batch < MAX_BATCHES; batch += 1) {
    const labels = [];
    while (labels.length < BATCH_SIZE) {
      const name = names.next();
      if (name.done) break;
      labels.push(name.value);
    }
    if (!labels.length) return { items, next: null };

    const asciiLabels = labels.map((label) => domainToASCII(`${label}.ch`).slice(0, -3));
    const [delegated, checks] = await Promise.all([findDelegated(asciiLabels), getChecks(labels)]);
    for (const [index, label] of labels.entries()) {
      const domain = `${label}.ch`;
      const check = checks.get(domain);
      lastScanned = label;
      if (delegated.has(asciiLabels[index])) continue;

      let status = "candidate";
      if (check?.available === true) status = "available";
      if (check?.available === false) status = "unavailable";
      items.push({ domain, checkedAt: check?.checkedAt ?? null, available: check?.available ?? null, status });
      if (items.length === PAGE_SIZE) {
        const hasMore = index + 1 < labels.length || !names.next().done;
        return { items, next: hasMore ? lastScanned : null };
      }
    }
    if (labels.length < BATCH_SIZE) return { items, next: null };
  }

  return { items, next: names.next().done ? null : lastScanned };
}
