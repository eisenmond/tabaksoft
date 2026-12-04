import { constants } from "node:fs";
import { access } from "node:fs/promises";
import { domainToASCII } from "node:url";
import { asyncHandler } from "../lib/async-handler.js";
import { transferZone, ZoneTransferError } from "../lib/ch-zone.js";
import { checkAvailability, parseDomain, parseShortDomain } from "../lib/ch-availability.js";
import { parseShortQuery } from "../lib/ch-short-candidates.js";
import { AppError, badRequest, conflict } from "../lib/errors.js";

const namePrefix = /^[a-z0-9_.-]*$/;

function parseSearch(query = "") {
  if (typeof query !== "string" || query.length > 254) throw badRequest("Enter a valid DNS name or prefix.");
  const search = query.trim().toLowerCase();
  if (namePrefix.test(search)) return search;
  // URL delimiters can otherwise be interpreted as part of a URL by the IDN converter.
  if (/[\x00-\x2c/:;<=>?@[\\\]^`{|}~\x7f]/.test(search)) throw badRequest("Enter a valid DNS name or prefix.");
  const ascii = domainToASCII(search);
  if (!ascii || ascii.length > 254 || !namePrefix.test(ascii)) throw badRequest("Enter a valid DNS name or prefix.");
  return ascii;
}

export function createDomainHunterController({ domainHunter, domainAvailability, config }) {
  const keyFile = config.chZoneTsigKeyFile;
  const keyIsReadable = () => keyFile ? access(keyFile, constants.R_OK).then(() => true, () => false) : false;
  const getStatus = async () => ({ ...await domainHunter.getStatus(), configured: await keyIsReadable() });

  return {
    available: asyncHandler(async (req, res) => {
      const query = parseShortQuery(req.query);
      const [result, { snapshot }] = await Promise.all([domainAvailability.list(query), domainHunter.getStatus()]);
      const snapshotImportedAt = snapshot?.importedAt ?? null;
      const labels = result.items.map(({ domain }) => domainToASCII(domain).slice(0, -3));
      const delegated = snapshotImportedAt && labels.length ? await domainHunter.findDelegated(labels, snapshotImportedAt) : null;
      const items = result.items.map((item, index) => ({ ...item, inZone: delegated?.has(labels[index]) ?? null }));
      res.set("Cache-Control", "no-store").json({ data: { ...result, items, snapshotImportedAt } });
    }),
    check: asyncHandler(async (req, res) => {
      const parse = req.body?.short === true ? parseShortDomain : parseDomain;
      const domain = parse(req.body?.domain);
      const checkedAt = new Date();
      let available;
      try {
        available = await checkAvailability(domain.ascii);
      } catch (error) {
        if (error instanceof AppError) throw error;
        console.error("Switch Domain Check failed", error);
        return res.status(503).json({ error: { message: "Switch Domain Check is temporarily unavailable. Try again later." } });
      }
      await domainAvailability.saveCheck(domain, available, checkedAt);
      res.set("Cache-Control", "no-store").json({ data: { domain: `${domain.label}.ch`, available, checkedAt } });
    }),
    status: asyncHandler(async (_req, res) => {
      res.set("Cache-Control", "no-store").json({ data: await getStatus() });
    }),
    records: asyncHandler(async (req, res) => {
      const search = parseSearch(req.query.search);
      const cursor = req.query.cursor || "";
      if (typeof cursor !== "string" || cursor.length > 512) throw badRequest("Invalid results cursor.");
      res.set("Cache-Control", "no-store").json({ data: await domainHunter.getRecords(search, cursor) });
    }),
    importZone: asyncHandler(async (req, res) => {
      if (req.body?.acceptSwitchTerms !== true) throw badRequest("Confirm that your use meets Switch's zone data terms.");
      if (!await keyIsReadable()) throw conflict("Configure the Switch .ch TSIG key on the API server before importing.");
      const startedAt = await domainHunter.startImport();
      void domainHunter.replaceZone(startedAt, (insert) => transferZone(keyFile, startedAt, insert))
        .catch((error) => {
          if (error instanceof ZoneTransferError) return domainHunter.failImport(startedAt, error.message);
          console.error("Could not import the .ch zone", error);
          return domainHunter.failImport(startedAt, "The .ch zone could not be indexed. Check the API logs for details.");
        })
        .catch((error) => console.error("Could not record the .ch zone import failure", error));
      res.status(202).set("Cache-Control", "no-store").json({ data: await getStatus() });
    }),
  };
}
