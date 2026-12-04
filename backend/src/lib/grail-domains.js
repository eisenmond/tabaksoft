import { readFileSync } from "node:fs";
import { domainToUnicode } from "node:url";
import { parseDomain } from "./ch-availability.js";

const dictionary = new URL("../data/grail-domains.json", import.meta.url);
let catalogue;

export function compileGrailSales(sales) {
  const byLabel = new Map();
  for (const sale of sales) {
    const sourceName = sale.sourceDomain?.trim().normalize("NFC").toLowerCase();
    if (!/^[\p{L}\p{M}0-9-]+\.com$/u.test(sourceName) || !Number.isFinite(sale.salePriceUsd) || sale.salePriceUsd <= 0) continue;
    if (!sale.sourceUrl?.startsWith("https://")) continue;

    // Keep the original label. Some valid .com names are ineligible under .ch rules.
    const label = domainToUnicode(sourceName).slice(0, -4);
    let parsed;
    try { parsed = parseDomain(`${label}.ch`); }
    catch { continue; }
    if (parsed.label !== label) continue;

    const previous = byLabel.get(label);
    const saleYear = Number.isInteger(sale.saleYear) ? sale.saleYear : null;
    if (previous && (previous.salePriceUsd > sale.salePriceUsd ||
        (previous.salePriceUsd === sale.salePriceUsd && previous.saleYear >= saleYear))) continue;

    byLabel.set(label, {
      label,
      asciiLabel: parsed.ascii.slice(0, -3),
      domain: `${label}.ch`,
      sourceDomain: `${label}.com`,
      salePriceUsd: sale.salePriceUsd,
      saleYear,
      sourceUrl: sale.sourceUrl,
      priceNote: sale.priceNote || null,
      venue: sale.venue || null,
      sector: sale.sector || null,
      language: sale.language || null,
      words: Number.isInteger(sale.words) ? sale.words : null,
    });
  }

  return [...byLabel.values()]
    .sort((first, second) => second.salePriceUsd - first.salePriceUsd || first.label.localeCompare(second.label))
    .map((entry, index) => ({ ...entry, rank: index + 1 }));
}

export function getGrailCatalogue() {
  if (!catalogue) {
    const { source, sales } = JSON.parse(readFileSync(dictionary, "utf8"));
    catalogue = { source, entries: compileGrailSales(sales) };
  }
  return catalogue;
}
