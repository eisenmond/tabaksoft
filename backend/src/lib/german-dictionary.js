import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";

const file = new URL("../data/german-dictionary.txt.gz", import.meta.url);
const content = gunzipSync(readFileSync(file));
export const germanDictionary = {
  id: createHash("sha256").update(content).digest("hex"),
  labels: content.toString("utf8").trimEnd().split("\n"),
  source: {
    name: "Swiss Standard German (Debian wswiss)",
    version: "20161207-15",
    url: "https://packages.debian.org/trixie/wswiss",
  },
};
