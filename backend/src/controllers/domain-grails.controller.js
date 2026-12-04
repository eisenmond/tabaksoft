import { asyncHandler } from "../lib/async-handler.js";
import { getGrailCatalogue } from "../lib/grail-domains.js";

const LOOKUP_BATCH_SIZE = 96;

export function createDomainGrailsController({ domainHunter, domainAvailability }) {
  let zoneComparison;

  async function findDelegated(entries, importedAt) {
    const version = importedAt.getTime();
    if (zoneComparison?.version === version) return zoneComparison.pending;

    const pending = (async () => {
      const result = new Set();
      for (let start = 0; start < entries.length; start += LOOKUP_BATCH_SIZE) {
        const labels = entries.slice(start, start + LOOKUP_BATCH_SIZE).map(({ asciiLabel }) => asciiLabel);
        for (const label of await domainHunter.findDelegated(labels, importedAt)) result.add(label);
      }
      return result;
    })();
    zoneComparison = { version, pending };
    try { return await pending; }
    catch (error) {
      if (zoneComparison?.pending === pending) zoneComparison = null;
      throw error;
    }
  }

  return {
    list: asyncHandler(async (_req, res) => {
      const { source, entries } = getGrailCatalogue();
      const [{ snapshot }, checks] = await Promise.all([
        domainHunter.getStatus(),
        domainAvailability.getChecks(entries.map(({ label }) => label)),
      ]);
      const snapshotImportedAt = snapshot?.importedAt ?? null;
      const delegated = snapshotImportedAt ? await findDelegated(entries, snapshotImportedAt) : null;
      const items = entries.map(({ label, asciiLabel, ...entry }) => ({
        ...entry,
        inZone: delegated?.has(asciiLabel) ?? null,
        ...(checks.get(entry.domain) ?? { available: null, checkedAt: null }),
      }));
      res.set("Cache-Control", "no-store").json({ data: { items, source, snapshotImportedAt } });
    }),
  };
}
