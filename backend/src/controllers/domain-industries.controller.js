import { domainToASCII } from "node:url";
import { parseDomain } from "../lib/ch-availability.js";
import { buildIndustryCandidate, industries } from "../lib/ch-industries.js";
import { asyncHandler } from "../lib/async-handler.js";
import { badRequest, conflict, notFound } from "../lib/errors.js";

const builtInById = new Map(industries.map((sector) => [sector.id, sector]));
const builtInNameKeys = new Set(industries.map(({ name }) => name.normalize("NFC").toLowerCase()));

function parseTerms(input = "", language) {
  if (typeof input !== "string" || input.length > 2000) throw badRequest("Enter up to 20 search terms per language.");
  const terms = input.normalize("NFC").split(/\r?\n/).map((term) => term.trim()).filter(Boolean);
  if (terms.length > 20) throw badRequest("Enter up to 20 search terms per language.");

  const candidates = new Map();
  for (const [index, term] of terms.entries()) {
    if (term.length > 80 || !/^[\p{L}0-9 \t-]+$/u.test(term)) {
      throw badRequest(`Use letters, numbers, spaces, or hyphens in search terms. Check “${term}”.`);
    }
    const candidate = buildIndustryCandidate(term, language, index === 0 ? 100 : 85);
    let parsed;
    try { parsed = parseDomain(candidate.domain); }
    catch { throw badRequest(`“${term}” does not form a valid .ch domain name.`); }

    const domain = `${parsed.label}.ch`;
    if (!candidates.has(domain)) candidates.set(domain, { ...candidate, domain });
  }
  return [...candidates.values()];
}

export function createDomainIndustriesController({ domainIndustries, domainAvailability, domainHunter }) {
  return {
    list: asyncHandler(async (_req, res) => {
      const builtIn = industries.map(({ id, name }) => ({ id, name }));
      const custom = await domainIndustries.list();
      res.set("Cache-Control", "no-store").json({ data: { sectors: [...builtIn, ...custom] } });
    }),
    candidates: asyncHandler(async (req, res) => {
      const { language = "all" } = req.query;
      if (!["de", "en", "all"].includes(language)) throw badRequest("Choose German, English, or both.");
      const sector = builtInById.get(req.params.sector) || await domainIndustries.get(req.params.sector);
      if (!sector) throw notFound("Industry");

      const matches = sector.candidates.filter((candidate) => language === "all" || candidate.language === language);
      const labels = [...new Set(matches.map(({ domain }) => domain.slice(0, -3)))];
      const asciiLabels = new Map(labels.map((label) => [label, domainToASCII(`${label}.ch`).slice(0, -3)]));
      const [checks, { snapshot }] = await Promise.all([domainAvailability.getChecks(labels), domainHunter.getStatus()]);
      const delegated = snapshot ? await domainHunter.findDelegated([...asciiLabels.values()], snapshot.importedAt) : null;
      const items = matches.map((candidate) => ({
        ...candidate,
        inZone: delegated?.has(asciiLabels.get(candidate.domain.slice(0, -3))) ?? null,
        ...(checks.get(candidate.domain) || { available: null, checkedAt: null }),
      }));
      res.set("Cache-Control", "no-store").json({ data: { items, snapshotImportedAt: snapshot?.importedAt ?? null } });
    }),
    create: asyncHandler(async (req, res) => {
      const { name, germanTerms, englishTerms } = req.body || {};
      if (typeof name !== "string" || name.length > 100) throw badRequest("Enter an industry name of 2 to 70 characters.");
      const displayName = name.trim().normalize("NFC").replace(/\s+/g, " ");
      if (displayName.length < 2 || displayName.length > 70 || /[\p{C}]/u.test(displayName)) {
        throw badRequest("Enter an industry name of 2 to 70 characters.");
      }
      const nameKey = displayName.toLowerCase();
      if (builtInNameKeys.has(nameKey)) throw conflict("An industry with this name already exists.");
      const candidates = [...parseTerms(germanTerms, "de"), ...parseTerms(englishTerms, "en")];
      if (!candidates.length) throw badRequest("Add at least one German or English search term.");
      candidates.sort((a, b) => b.score - a.score || a.domain.localeCompare(b.domain));

      const sector = await domainIndustries.create({ name: displayName, nameKey, candidates });
      res.status(201).set("Cache-Control", "no-store").json({ data: { sector } });
    }),
  };
}
