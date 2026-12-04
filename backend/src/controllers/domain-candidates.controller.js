import { asyncHandler } from "../lib/async-handler.js";
import { findShortCandidates, parseShortQuery } from "../lib/ch-short-candidates.js";

export function createDomainCandidatesController({ domainHunter, domainAvailability }) {
  return {
    list: asyncHandler(async (req, res) => {
      const query = parseShortQuery(req.query);
      const { snapshot } = await domainHunter.getStatus();
      const snapshotImportedAt = snapshot?.importedAt ?? null;
      let result = { items: [], next: null };
      if (snapshotImportedAt) {
        result = await findShortCandidates(query, {
          findDelegated: (labels) => domainHunter.findDelegated(labels, snapshotImportedAt),
          getChecks: (labels) => domainAvailability.getChecks(labels),
        });
      }
      res.set("Cache-Control", "no-store").json({ data: { ...result, snapshotImportedAt } });
    }),
  };
}
