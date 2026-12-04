import { createConnection } from "node:net";
import { domainToASCII, domainToUnicode } from "node:url";
import { AppError, badRequest } from "./errors.js";

const accentedLetters = "àèðùáéñúâêòûãëóüäìôýåíõþæîöÿçïøœ";
const letters = `a-z${accentedLetters}`;
export const asciiLetters = "abcdefghijklmnopqrstuvwxyz";
export const chLetters = `${asciiLetters}${accentedLetters}`;
const allowedLabel = new RegExp(`^[${letters}0-9][${letters}0-9-]{1,61}[${letters}0-9]$`);
const allowedPrefix = new RegExp(`^[${letters}0-9-]{0,4}$`);
const onlyLetters = new RegExp(`^[${letters}]+$`);
const validInput = /^[\p{L}0-9.-]+$/u;

export const kinds = ["all", "letters", "numbers", "mixed", "ascii", "special"];
export const shortLabelPatterns = { ascii: /^[a-z]+$/, special: /[^a-z0-9]/ };
export const spellings = ["any", "ae", "ä"];

export function parseDomain(input) {
  if (typeof input !== "string" || input.length > 128) throw badRequest("Enter a valid .ch domain name.");
  const clean = input.trim().normalize("NFC").toLowerCase();
  const qualified = clean.includes(".") ? clean.replace(/\.$/, "") : `${clean}.ch`;
  if (!validInput.test(clean) || !/^[^.]+\.ch$/.test(qualified)) throw badRequest("Enter a valid .ch domain name.");
  const ascii = domainToASCII(qualified);
  const label = domainToUnicode(ascii).slice(0, -3);
  if (!allowedLabel.test(label) || label.slice(2, 4) === "--" || ascii.length > 66) {
    throw badRequest("Enter a valid .ch domain name.");
  }

  let kind = "other";
  if (onlyLetters.test(label)) kind = "letters";
  else if (/^[0-9]+$/.test(label)) kind = "numbers";
  else if (!label.includes("-")) kind = "mixed";

  return { label, ascii, length: label.length, kind, ae: label.includes("ae"), umlaut: label.includes("ä") };
}

export function parseShortDomain(input) {
  const domain = parseDomain(input);
  if (domain.length > 4) throw badRequest("Enter a 3- or 4-character .ch name.");
  return domain;
}

export function parsePrefix(input = "") {
  if (typeof input !== "string" || input.length > 12) throw badRequest("Enter a valid name prefix.");
  const prefix = input.trim().normalize("NFC").toLowerCase();
  if (!allowedPrefix.test(prefix)) throw badRequest("Enter a valid name prefix.");
  return prefix;
}

export function checkAvailability(ascii) {
  return new Promise((resolve, reject) => {
    const socket = createConnection({ host: "whois.nic.ch", port: 4343 }, () => socket.write(`${ascii}\r\n`));
    const timeout = setTimeout(() => socket.destroy(new Error("Domain Check timed out")), 7000);
    let response = "";
    socket.setEncoding("utf8");
    socket.on("data", (chunk) => {
      response += chunk;
      if (response.length > 4096) socket.destroy(new Error("Domain Check response was too large"));
    });
    socket.once("close", () => clearTimeout(timeout));
    socket.once("error", reject);
    socket.once("end", () => {
      const code = /^\s*(-?\d+)\s*:/.exec(response)?.[1];
      if (code === "1" || code === "0") resolve(code === "1");
      else if (code === "-95") reject(new AppError(429, "DOMAIN_CHECK_LIMIT", "Switch is limiting availability checks. Try again later."));
      else if (code === "-99") reject(new AppError(503, "DOMAIN_CHECK_TEMPORARY", "Switch Domain Check is temporarily unavailable."));
      else if (code === "-1") reject(new AppError(400, "DOMAIN_CHECK_INVALID", "Switch could not check this domain name."));
      else reject(new Error(`Unexpected Domain Check result code ${code ?? "(none)"}`));
    });
  });
}
