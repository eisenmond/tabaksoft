import { industryVocabulary } from "./ch-industry-vocabulary.js";

// The sectors draw on Swiss NOGA 2025, with subdivisions for common services.
const sectorName = 100;
const coreService = 95;
const specialty = 85;
const related = 75;
const relevanceByTier = { sectorName, coreService, specialty, related };

export function buildIndustryCandidate(input, language, relevance = coreService) {
  const term = input.trim();
  const words = term.split(/[\s-]+/u).filter(Boolean).length;
  const label = term.normalize("NFC").toLowerCase().replace(/[\s-]+/gu, "");
  const lengthPenalty = Math.min(12, Math.ceil(Math.max(0, label.length - 10) / 2));
  const score = Math.max(0, Math.min(100, Math.round(relevance) - lengthPenalty - 5 * Math.max(0, words - 1)));
  return { domain: `${label}.ch`, language, term, score, words };
}

function languageCandidates(id, language, terms) {
  const groups = industryVocabulary[id]?.[language] ?? {};
  const extraTerms = Object.entries(groups).flatMap(([tier, vocabulary]) =>
    vocabulary.map((term) => [term, relevanceByTier[tier]]),
  );
  return [...terms, ...extraTerms].map(([term, relevance]) => buildIndustryCandidate(term, language, relevance));
}

function industry(id, name, german, english) {
  const vocabulary = [...languageCandidates(id, "de", german), ...languageCandidates(id, "en", english)];
  const seen = new Set();
  const candidates = vocabulary.filter(({ domain }) => {
    if (seen.has(domain)) return false;
    seen.add(domain);
    return true;
  });
  candidates.sort((a, b) => b.score - a.score || a.domain.localeCompare(b.domain));
  return { id, name, candidates };
}

export const industries = [
  industry("cleaning", "Cleaning", [
    ["Reinigung", sectorName], ["Reinigungsdienst", coreService], ["Gebäudereinigung", coreService],
    ["Umzugsreinigung", specialty], ["Fensterreinigung", specialty], ["Büroreinigung", specialty],
  ], [
    ["Cleaning", sectorName], ["Cleaning service", coreService], ["Office cleaning", specialty],
    ["Clean", related], ["End of tenancy cleaning", specialty], ["Window cleaning", specialty],
  ]),
  industry("retail", "Retail & wholesale", [
    ["Einzelhandel", sectorName], ["Detailhandel", sectorName], ["Grosshandel", sectorName],
    ["Fachhandel", specialty], ["Sonderangebote", related],
  ], [
    ["Retail", sectorName], ["Wholesale", sectorName], ["Retail supplies", coreService],
    ["Discount store", specialty], ["Outlet", related],
  ]),
  industry("ecommerce", "E-commerce", [
    ["Onlinehandel", sectorName], ["Versandhandel", coreService], ["Onlineshop", coreService],
    ["Preisvergleich", specialty], ["Shop eröffnen", specialty],
  ], [
    ["Ecommerce", sectorName], ["Online store", coreService], ["Marketplace", coreService],
    ["Shop builder", specialty], ["Online shopping", specialty],
  ]),
  industry("construction", "Construction & renovation", [
    ["Bau", sectorName], ["Bauunternehmen", coreService], ["Umbau", coreService],
    ["Renovation", coreService], ["Bauleitung", specialty], ["Innenausbau", specialty],
  ], [
    ["Construction", sectorName], ["Builder", coreService], ["Building contractor", coreService],
    ["Home renovation", coreService], ["Building company", specialty],
  ]),
  industry("building-trades", "Building trades & home services", [
    ["Handwerk", sectorName], ["Sanitär", coreService], ["Elektriker", coreService],
    ["Schreinerei", coreService], ["Dachdecker", specialty], ["Heizungsservice", specialty],
  ], [
    ["Home services", sectorName], ["Electrician", coreService], ["Plumber", coreService],
    ["Carpenter", coreService], ["Roof repair", specialty], ["Heating service", specialty],
  ]),
  industry("architecture", "Architecture & design", [
    ["Architektur", sectorName], ["Architekturbüro", coreService], ["Innenarchitektur", coreService],
    ["Bauplanung", specialty], ["Raumgestaltung", specialty],
  ], [
    ["Architecture", sectorName], ["Architect", coreService], ["Interior design", coreService],
    ["Design studio", coreService], ["Landscape architecture", specialty],
  ]),
  industry("real-estate", "Real estate & property", [
    ["Immobilien", sectorName], ["Immobilienmakler", coreService], ["Immobilienverwaltung", coreService],
    ["Wohnungssuche", specialty], ["Immobilienbewertung", specialty],
  ], [
    ["Property", sectorName], ["Real estate", sectorName], ["Property management", coreService],
    ["Estate agent", coreService], ["Property valuation", specialty],
  ]),
  industry("finance", "Banking & finance", [
    ["Finanzen", sectorName], ["Bank", sectorName], ["Vermögensverwaltung", coreService],
    ["Anlageberatung", coreService], ["Hypothek", specialty], ["Kreditvergleich", specialty],
  ], [
    ["Finance", sectorName], ["Banking", sectorName], ["Wealth management", coreService],
    ["Financial adviser", coreService], ["Mortgage broker", specialty], ["Private banking", specialty],
  ]),
  industry("insurance", "Insurance", [
    ["Versicherung", sectorName], ["Versicherungsberatung", coreService],
    ["Versicherungsmakler", coreService], ["Krankenkasse", specialty], ["Hausratversicherung", specialty],
  ], [
    ["Insurance", sectorName], ["Insurance consultant", coreService], ["Insurance broker", coreService],
    ["Health insurance", specialty], ["Insurance comparison", specialty],
  ]),
  industry("legal", "Law & legal services", [
    ["Anwalt", sectorName], ["Kanzlei", coreService], ["Rechtsberatung", coreService],
    ["Notariat", specialty], ["Arbeitsrecht", specialty],
  ], [
    ["Law", sectorName], ["Lawyer", coreService], ["Law firm", coreService],
    ["Legal advice", coreService], ["Employment law", specialty],
  ]),
  industry("accounting", "Accounting, tax & fiduciary services", [
    ["Treuhand", sectorName], ["Buchhaltung", sectorName], ["Steuerberatung", coreService],
    ["Lohnbuchhaltung", coreService], ["Wirtschaftsprüfung", specialty],
  ], [
    ["Accounting", sectorName], ["Bookkeeping", coreService], ["Tax adviser", coreService],
    ["Payroll service", coreService], ["Financial audit", specialty],
  ]),
  industry("consulting", "Business consulting", [
    ["Unternehmensberatung", sectorName], ["Strategieberatung", coreService], ["Organisationsberatung", coreService],
    ["Unternehmensnachfolge", specialty], ["Gründungsberatung", specialty],
  ], [
    ["Consulting", sectorName], ["Business consultant", coreService], ["Strategy consulting", coreService],
    ["Business advisory", coreService], ["Succession planning", specialty],
  ]),
  industry("healthcare", "Healthcare & care services", [
    ["Gesundheit", sectorName], ["Arztpraxis", coreService], ["Pflegedienst", coreService],
    ["Physiotherapie", specialty], ["Telemedizin", specialty],
  ], [
    ["Healthcare", sectorName], ["Medical clinic", coreService], ["Home care", coreService],
    ["Physical therapy", specialty], ["Telehealth", specialty],
  ]),
  industry("dental", "Dentistry", [
    ["Zahnarzt", sectorName], ["Zahnarztpraxis", coreService], ["Zahnklinik", coreService],
    ["Dentalhygiene", specialty], ["Kieferorthopädie", specialty],
  ], [
    ["Dentist", sectorName], ["Dentistry", sectorName], ["Dental clinic", coreService],
    ["Dental care", coreService], ["Orthodontics", specialty],
  ]),
  industry("pharma", "Pharmaceuticals & life sciences", [
    ["Pharma", sectorName], ["Biotechnologie", sectorName], ["Medizintechnik", coreService],
    ["Arzneimittel", coreService], ["Wirkstoffentwicklung", specialty],
  ], [
    ["Pharmaceuticals", sectorName], ["Biotech", sectorName], ["Life sciences", coreService],
    ["Medical devices", coreService], ["Drug development", specialty],
  ]),
  industry("manufacturing", "Manufacturing & engineering", [
    ["Industrie", sectorName], ["Maschinenbau", sectorName], ["Fertigung", coreService],
    ["Feinmechanik", specialty], ["Industrieautomation", specialty],
  ], [
    ["Manufacturing", sectorName], ["Engineering", sectorName], ["Precision machining", coreService],
    ["Industrial automation", coreService], ["Factory equipment", specialty],
  ]),
  industry("energy", "Energy & renewables", [
    ["Energie", sectorName], ["Solarenergie", coreService], ["Photovoltaik", coreService],
    ["Wärmepumpe", specialty], ["Energieberatung", specialty],
  ], [
    ["Energy", sectorName], ["Renewables", sectorName], ["Solar installation", coreService],
    ["Heat pump", specialty], ["Energy consulting", specialty],
  ]),
  industry("recycling", "Waste, recycling & environmental services", [
    ["Entsorgung", sectorName], ["Abfallwirtschaft", coreService], ["Wertstoffhof", specialty],
    ["Kreislaufwirtschaft", specialty], ["Umweltberatung", specialty],
  ], [
    ["Recycling", sectorName], ["Waste management", coreService], ["Waste collection", coreService],
    ["Circular economy", specialty], ["Environmental consulting", specialty],
  ]),
  industry("logistics", "Transport & logistics", [
    ["Logistik", sectorName], ["Spedition", coreService], ["Kurierdienst", coreService],
    ["Umzugsfirma", specialty], ["Lagerlogistik", specialty],
  ], [
    ["Logistics", sectorName], ["Transport", sectorName], ["Freight forwarding", coreService],
    ["Courier service", coreService], ["Moving company", specialty],
  ]),
  industry("automotive", "Automotive & mobility", [
    ["Autohandel", sectorName], ["Garage", coreService], ["Autovermietung", coreService],
    ["Autowerkstatt", specialty], ["Ladestation", specialty],
  ], [
    ["Automotive", sectorName], ["Mobility", sectorName], ["Car rental", coreService],
    ["Car repair", coreService], ["Electric vehicle charging", specialty],
  ]),
  industry("hospitality", "Hospitality & tourism", [
    ["Tourismus", sectorName], ["Hotellerie", sectorName], ["Ferienwohnung", coreService],
    ["Reisebüro", coreService], ["Bergferien", specialty],
  ], [
    ["Travel", sectorName], ["Hotel", sectorName], ["Holiday rental", coreService],
    ["Travel agency", coreService], ["Ski holidays", specialty],
  ]),
  industry("food-service", "Restaurants & catering", [
    ["Gastronomie", sectorName], ["Gaststätte", coreService], ["Lieferservice", coreService],
    ["Partyservice", specialty], ["Mittagstisch", specialty],
  ], [
    ["Restaurant", sectorName], ["Catering", sectorName], ["Food delivery", coreService],
    ["Event catering", specialty], ["Meal prep", specialty],
  ]),
  industry("agriculture", "Agriculture & food production", [
    ["Landwirtschaft", sectorName], ["Lebensmittelproduktion", coreService], ["Hofladen", coreService],
    ["Biobauernhof", specialty], ["Käserei", specialty],
  ], [
    ["Agriculture", sectorName], ["Farming", sectorName], ["Food production", coreService],
    ["Organic farm", specialty], ["Farm shop", specialty],
  ]),
  industry("education", "Education & training", [
    ["Bildung", sectorName], ["Weiterbildung", coreService], ["Nachhilfe", coreService],
    ["Sprachschule", specialty], ["Berufsbildung", specialty],
  ], [
    ["Education", sectorName], ["Training", coreService], ["Tutoring", coreService],
    ["Language school", specialty], ["Vocational training", specialty],
  ]),
  industry("childcare", "Childcare & family services", [
    ["Kinderbetreuung", sectorName], ["Kinderkrippe", coreService], ["Tagesmutter", coreService],
    ["Familienberatung", specialty], ["Nachmittagsbetreuung", specialty],
  ], [
    ["Childcare", sectorName], ["Daycare", coreService], ["Nursery school", coreService],
    ["Family support", specialty], ["After school care", specialty],
  ]),
  industry("recruiting", "Recruiting & human resources", [
    ["Personalvermittlung", sectorName], ["Stellenvermittlung", coreService], ["Stellenbörse", coreService],
    ["Personalberatung", coreService], ["Zeitarbeit", specialty],
  ], [
    ["Recruitment", sectorName], ["Staffing", coreService], ["Executive search", coreService],
    ["Job board", coreService], ["HR consulting", specialty],
  ]),
  industry("marketing", "Marketing & communications", [
    ["Werbung", sectorName], ["Werbeagentur", coreService], ["Suchmaschinenoptimierung", coreService],
    ["Öffentlichkeitsarbeit", coreService], ["Markenberatung", specialty],
  ], [
    ["Marketing", sectorName], ["Advertising", sectorName], ["Digital marketing", coreService],
    ["Brand agency", coreService], ["Public relations", coreService], ["Search marketing", specialty],
  ]),
  industry("events", "Events & media", [
    ["Veranstaltung", sectorName], ["Eventagentur", coreService], ["Filmproduktion", coreService],
    ["Messebau", specialty], ["Veranstaltungsort", specialty],
  ], [
    ["Events", sectorName], ["Media production", coreService], ["Event planning", coreService],
    ["Conference venue", specialty], ["Video production", specialty],
  ]),
  industry("beauty", "Beauty & personal care", [
    ["Kosmetik", sectorName], ["Coiffeur", coreService], ["Kosmetikstudio", coreService],
    ["Hautpflege", specialty], ["Nagelstudio", specialty],
  ], [
    ["Beauty", sectorName], ["Hair salon", coreService], ["Beauty salon", coreService],
    ["Skin care", specialty], ["Nail salon", specialty],
  ]),
  industry("fitness", "Fitness & sport", [
    ["Sport", sectorName], ["Fitnessstudio", coreService], ["Personaltraining", coreService],
    ["Sportverein", specialty], ["Sporternährung", specialty],
  ], [
    ["Fitness", sectorName], ["Gym", sectorName], ["Personal trainer", coreService],
    ["Sports coaching", specialty], ["Sports nutrition", specialty],
  ]),
  industry("software", "Software & app development", [
    ["Softwareentwicklung", sectorName], ["Appentwicklung", coreService], ["Webentwicklung", coreService],
    ["Softwareberatung", specialty], ["Geschäftssoftware", specialty],
  ], [
    ["Software", sectorName], ["App development", coreService], ["Web development", coreService],
    ["Software consulting", specialty], ["Business software", specialty],
  ]),
  industry("it-services", "IT services, cloud & telecom", [
    ["Informatik", sectorName], ["Telekommunikation", sectorName], ["IT-Beratung", coreService],
    ["Rechenzentrum", coreService], ["Netzwerkservice", specialty],
  ], [
    ["Telecom", sectorName], ["IT support", coreService], ["Cloud hosting", coreService],
    ["Data centre", coreService], ["Managed IT", specialty],
  ]),
  industry("ai-data", "AI & data services", [
    ["Künstliche Intelligenz", sectorName], ["Datenanalyse", coreService], ["Datenverarbeitung", coreService],
    ["KI-Beratung", coreService], ["Prozessautomatisierung", specialty],
  ], [
    ["Artificial intelligence", sectorName], ["Data analytics", coreService], ["AI consulting", coreService],
    ["Machine learning", coreService], ["Data engineering", specialty],
  ]),
  industry("cybersecurity", "Cybersecurity", [
    ["Cybersicherheit", sectorName], ["IT-Sicherheit", coreService], ["Datenschutz", coreService],
    ["Sicherheitsaudit", specialty], ["Sicherheitsberatung", specialty],
  ], [
    ["Cybersecurity", sectorName], ["Security consulting", coreService], ["Information security", coreService],
    ["Security audit", specialty], ["Incident response", specialty],
  ]),
];
