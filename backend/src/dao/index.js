import { MongoClient } from "mongodb";
import { UsersDAO } from "./users.dao.js";
import { ProjectsDAO } from "./projects.dao.js";
import { hashPassword } from "../lib/password.js";
import { AccountTokensDAO } from "./account-tokens.dao.js";
import { SessionsDAO } from "./sessions.dao.js";
import { DomainHunterDAO } from "./domain-hunter.dao.js";
import { DomainAvailabilityDAO } from "./domain-availability.dao.js";
import { DomainIndustriesDAO } from "./domain-industries.dao.js";
import { KeywordScan } from "../lib/keyword-scan.js";
import { GermanDictionaryScan } from "../lib/german-dictionary-scan.js";
import { germanDictionary } from "../lib/german-dictionary.js";
import { DictionaryTrendsDAO } from "./dictionary-trends.dao.js";
import { RegistryPacer } from "../lib/registry-pacer.js";
import { keywordDomains } from "../lib/domain-keywords.js";

export async function connectDatabase(config) {
  const client = new MongoClient(config.mongoUri);
  await client.connect();
  const db = client.db(config.mongoDatabase);
  const daos = { users: new UsersDAO(db.collection("users")), projects: new ProjectsDAO(db.collection("projects")), accountTokens: new AccountTokensDAO(db.collection("account_tokens")), sessions: new SessionsDAO(db.collection("sessions")) };
  daos.dictionaryTrends = new DictionaryTrendsDAO(db);
  daos.domainAvailability = new DomainAvailabilityDAO(db);
  daos.domainIndustries = new DomainIndustriesDAO(db.collection("domain_hunter_industries"));
  await Promise.all(Object.values(daos).map((dao) => dao.createIndexes()));
  await daos.users.ensureAdministrator({
    name: config.adminName,
    email: config.adminEmail,
    passwordHash: await hashPassword(config.adminPassword),
  });
  daos.domainHunter = new DomainHunterDAO(db);
  daos.registryPacer = new RegistryPacer(db);
  const scanOptions = { db, domainAvailability: daos.domainAvailability, registryPacer: daos.registryPacer };
  daos.keywordScan = new KeywordScan({ ...scanOptions, domains: keywordDomains });
  daos.germanDictionaryScan = new GermanDictionaryScan({ ...scanOptions, dictionary: germanDictionary });
  await daos.germanDictionaryScan.createIndexes();
  return { client, daos };
}
