import { readFileSync } from "node:fs";
import { asyncHandler } from "../lib/async-handler.js";
import { parseDomain } from "../lib/ch-availability.js";
import { badRequest } from "../lib/errors.js";

const dictionary = new URL("../data/domain-keywords.json", import.meta.url);
const pairs = JSON.parse(readFileSync(dictionary, "utf8")).map(({ english, german, source }) => ({
  wordCount: english.split(" ").length,
  english: candidate(english),
  german: candidate(german),
  source,
}));

function candidate(keyword) {
  const { label } = parseDomain(keyword.replaceAll(" ", ""));
  return { keyword, label };
}

function withCheck({ keyword, label }, checks) {
  const domain = `${label}.ch`;
  const check = checks.get(domain);
  return { keyword, domain, available: check?.available ?? null, checkedAt: check?.checkedAt ?? null };
}

export function createDomainKeywordsController({ domainAvailability }) {
  return {
    list: asyncHandler(async (req, res) => {
      const { words } = req.query;
      if (words !== "1" && words !== "2") throw badRequest("Choose 1 or 2 English words.");
      const selected = pairs.filter(({ wordCount }) => wordCount === Number(words));
      const labels = selected.flatMap(({ english, german }) => [english.label, german.label]);
      const checks = await domainAvailability.getChecks(labels);
      const items = selected.map(({ english, german, source }) => ({
        english: withCheck(english, checks),
        german: withCheck(german, checks),
        source,
      }));
      res.set("Cache-Control", "no-store").json({ data: { items } });
    }),
  };
}
