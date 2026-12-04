import { spawn } from "node:child_process";

export const IMPORT_TIMEOUT_MS = 60 * 60 * 1000;
const BATCH_SIZE = 5000;
const recordPattern = /^(\S+\.)\s+(\d+)\s+(\S+)\s+(\S+)\s+(.+)$/;
const authenticationFailure = /^;+\s*(?:couldn't (?:verify signature|create key|read key)|warning\s+--.*\btsig\b)/i;

export class ZoneTransferError extends Error {}

async function* readLines(stream) {
  let pending = "";
  stream.setEncoding("utf8");
  for await (const chunk of stream) {
    const lines = (pending + chunk).split("\n");
    pending = lines.pop();
    yield* lines;
  }
  if (pending) yield pending;
}

export async function indexZone(lines, startedAt, insertRecords) {
  let openingSoa;
  let serial;
  let closed = false;
  let recordCount = 0;
  let records = [];

  for await (const input of lines) {
    const line = input.trim();
    if (authenticationFailure.test(line)) {
      throw new ZoneTransferError("dig could not authenticate the .ch zone transfer. Check the server's key file.");
    }
    if (/^;+\s*transfer failed\b/i.test(line)) {
      throw new ZoneTransferError("Switch refused or interrupted the .ch zone transfer.");
    }
    if (!line || line.startsWith(";")) continue;
    const match = recordPattern.exec(line);
    if (!match || closed) throw new ZoneTransferError("Switch returned an invalid .ch zone transfer.");

    const [, name, ttl, recordClass, type, value] = match;
    const owner = name.toLowerCase();
    const apexSoa = owner === "ch." && type === "SOA" && recordClass === "IN";
    if (!openingSoa) {
      serial = value.split(/\s+/)[2];
      if (!apexSoa || !/^\d{1,10}$/.test(serial)) {
        throw new ZoneTransferError("Switch did not return the opening .ch SOA record.");
      }
      openingSoa = value;
    } else if (apexSoa) {
      if (value !== openingSoa) throw new ZoneTransferError("The .ch zone changed during the transfer.");
      closed = true;
      continue;
    }

    records.push({
      _id: `${startedAt.getTime()}/${owner}/${recordCount}`,
      owner,
      ttl: Number(ttl),
      class: recordClass,
      type,
      value,
    });
    recordCount += 1;
    if (records.length === BATCH_SIZE) {
      await insertRecords(records);
      records = [];
    }
  }

  if (!closed || recordCount < 2) {
    throw new ZoneTransferError("Switch did not return a complete .ch zone transfer.");
  }
  if (records.length) await insertRecords(records);
  return { serial, recordCount };
}

export async function transferZone(keyFile, startedAt, insertRecords) {
  const dig = spawn("dig", [
    "-r", "-k", keyFile, "@zonedata.switch.ch", "ch.", "AXFR",
    "+noall", "+answer", "+noidnout", "+noonesoa", "+tries=1", "+timeout=60",
  ], { stdio: ["ignore", "pipe", "pipe"], timeout: IMPORT_TIMEOUT_MS });
  // dig may print key errors and still exit successfully. Keep the key path out of the error response.
  let hadDiagnostics = false;
  dig.stderr.on("data", (chunk) => { hadDiagnostics ||= /\S/.test(chunk.toString()); });
  const finished = new Promise((resolve) => {
    dig.once("error", (error) => resolve({ error }));
    dig.once("close", (code, signal) => resolve({ code, signal }));
  });

  try {
    // Consume stdout concurrently with dig so the full transfer is never buffered in memory.
    const indexed = await indexZone(readLines(dig.stdout), startedAt, insertRecords).catch((error) => {
      if (!(error instanceof ZoneTransferError)) throw error;
      return error;
    });
    const { code, signal, error } = await finished;
    if (error?.code === "ENOENT") throw new ZoneTransferError("Install dig on the API server before importing.");
    if (signal === "SIGTERM") throw new ZoneTransferError("The .ch zone transfer timed out.");
    if (hadDiagnostics) throw new ZoneTransferError("dig reported an error during the .ch zone transfer. Check the server's key file and connection to Switch.");
    if (indexed instanceof ZoneTransferError) throw indexed;
    if (error || code !== 0) throw new ZoneTransferError("dig could not transfer the .ch zone. Check the server's key file and connection to Switch.");
    return indexed;
  } finally {
    dig.kill();
    await finished;
  }
}
