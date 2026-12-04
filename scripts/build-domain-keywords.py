#!/usr/bin/env python3
"""Rebuild Domain Hunter's bilingual catalogue from verified, versioned vocabularies."""

import argparse
from collections import Counter, defaultdict
import gzip
from hashlib import sha256
import json
from pathlib import Path
import re
import subprocess
from tempfile import TemporaryDirectory
import unicodedata
import urllib.request
import xml.etree.ElementTree as ET
from zipfile import ZipFile


DATA_DIR = Path(__file__).resolve().parents[1] / "backend/src/data"
CPV = ("cpv.zip", "https://ted.europa.eu/documents/d/ted/cpv_2008_xml",
       "4129cbbce332c89ee7ce49b74aefa02f31848480d4c885f91cfb015191259146")
STW = ("stw.rdf.zip", "https://zbw.eu/stw/version/9.22/download/stw.rdf.zip",
       "8ee0e031851b7dc69884f08dbfe9661b807a5ca922a5b3a7665246d03ba99a0c")
SHOPIFY_URL = "https://github.com/Shopify/product-taxonomy/releases/download/v2026-11/"
SHOPIFY_EN = ("categories.en.txt.gz", SHOPIFY_URL + "categories.en.txt.gz",
              "c35e21a0be29ab38304ddeeb408fd9873b13a572dd392f3cf2351ae64e2e2671")
SHOPIFY_DE = ("categories.de.txt.gz", SHOPIFY_URL + "categories.de.txt.gz",
              "a8dc975e4ac2c09ea0e7bbce5cc182a70fb120a897e6d36f5f552911fa1f31c3")
RDF = "{http://www.w3.org/1999/02/22-rdf-syntax-ns#}"
SKOS = "{http://www.w3.org/2004/02/skos/core#}"
OWL = "{http://www.w3.org/2002/07/owl#}"
LANG = "{http://www.w3.org/XML/1998/namespace}lang"
ENGLISH = re.compile(r"[a-z]+(?: [a-z]+)?")
GERMAN = re.compile(r"[a-zäöüàâéèêëîïôûçœ]+(?: [a-zäöüàâéèêëîïôûçœ]+)?")


def verified_file(directory, source):
    filename, url, expected = source
    archive = directory / filename
    if archive.exists():
        content = archive.read_bytes()
    else:
        with urllib.request.urlopen(url, timeout=90) as response:
            content = response.read()
    if sha256(content).hexdigest() != expected:
        raise ValueError(f"Unexpected checksum for {url}. Review the new source before updating the pin.")
    if not archive.exists():
        archive.write_bytes(content)
    return archive


def procurement_terms(archive):
    # The publisher uses Deflate64, which Python's standard zipfile cannot decompress.
    xml = subprocess.run(["unzip", "-p", str(archive), "cpv_2008.xml"], check=True, stdout=subprocess.PIPE).stdout
    for concept in ET.fromstring(xml).iter("CPV"):
        english = concept.findtext("TEXT[@LANG='EN']")
        german = concept.findtext("TEXT[@LANG='DE']")
        url = "https://eur-lex.europa.eu/eli/reg/2008/213/oj/eng#:~:text=" + concept.attrib["CODE"]
        yield english, german, url


def economics_terms(archive):
    labels = defaultdict(dict)
    subjects = defaultdict(set)
    codes = {}
    deprecated = set()
    with ZipFile(archive) as package, package.open("stw.rdf") as source:
        for _, element in ET.iterparse(source, events=("end",)):
            if element.tag != RDF + "Description":
                continue
            identifier = element.get(RDF + "about", "")
            if identifier.startswith("thsys/"):
                notation = element.findtext(SKOS + "notation")
                if notation:
                    codes[identifier] = notation.split(".")[0]
            elif identifier.startswith("descriptor/"):
                if element.findtext(OWL + "deprecated") == "true":
                    deprecated.add(identifier)
                for parent in element.findall(SKOS + "broader"):
                    subjects[identifier].add(parent.get(RDF + "resource"))
                for label in element.findall(SKOS + "prefLabel"):
                    labels[identifier][label.get(LANG)] = label.text
            element.clear()

    for identifier, terms in sorted(labels.items()):
        # Select commodities, industries, business and economics. Geographic and
        # general descriptors use separate STW subject groups.
        if identifier not in deprecated and any(codes.get(p) in {"P", "W", "B", "V"} for p in subjects[identifier]):
            yield terms.get("en"), terms.get("de"), "https://zbw.eu/stw/" + identifier


def retail_labels(archive):
    labels = {}
    with gzip.open(archive, mode="rt", encoding="utf-8") as source:
        for line in source:
            if line.startswith("gid://shopify/TaxonomyCategory/"):
                identifier, hierarchy = line.strip().split(" : ", 1)
                labels[identifier.strip().rsplit("/", 1)[1]] = hierarchy.rsplit(" > ", 1)[-1]
    return labels


def retail_terms(cache):
    english = retail_labels(verified_file(cache, SHOPIFY_EN))
    german = retail_labels(verified_file(cache, SHOPIFY_DE))
    if english.keys() != german.keys():
        raise ValueError("English and German Shopify releases contain different category IDs")
    for identifier, label in sorted(english.items()):
        yield label, german[identifier], "https://shopify.github.io/product-taxonomy/releases/2026-11/?categoryId=" + identifier


def generated_terms():
    # Each English stem is paired with its German compound form and compatible
    # services. The German linking letter changes between e.g. Uhr and Uhren.
    suffixes = {"rental": "vermietung", "repair": "reparatur", "shop": "shop",
                "maintenance": "wartung", "restoration": "restaurierung", "cleaning": "reinigung",
                "workshop": "werkstatt", "lessons": "unterricht", "storage": "lagerung"}
    stems = [
        ("camera", "Kamera", ["rental", "repair", "shop", "cleaning"]),
        ("watch", "Uhren", ["repair", "shop", "restoration", "workshop"]),
        ("piano", "Klavier", ["rental", "repair", "lessons", "restoration"]),
        ("violin", "Geigen", ["rental", "repair", "lessons", "restoration"]),
        ("harp", "Harfen", ["rental", "repair", "lessons"]),
        ("organ", "Orgel", ["repair", "maintenance", "restoration", "lessons"]),
        ("guitar", "Gitarren", ["rental", "repair", "lessons", "shop"]),
        ("cello", "Cello", ["rental", "lessons", "repair"]),
        ("telescope", "Teleskop", ["rental", "repair", "shop"]),
        ("microscope", "Mikroskop", ["rental", "repair", "maintenance"]),
        ("projector", "Projektor", ["rental", "repair", "maintenance"]),
        ("printer", "Drucker", ["rental", "repair", "maintenance"]),
        ("boat", "Boots", ["rental", "repair", "storage", "cleaning"]),
        ("canoe", "Kanu", ["rental", "shop", "repair"]),
        ("kayak", "Kajak", ["rental", "shop", "repair"]),
        ("sailboat", "Segelboot", ["rental", "repair"]),
        ("snowboard", "Snowboard", ["rental", "repair", "shop"]),
        ("sled", "Schlitten", ["rental", "shop"]),
        ("tent", "Zelt", ["rental", "repair", "cleaning"]),
        ("trailer", "Anhänger", ["rental", "repair", "maintenance"]),
        ("caravan", "Wohnwagen", ["rental", "repair", "cleaning"]),
        ("excavator", "Bagger", ["rental", "repair", "maintenance"]),
        ("forklift", "Stapler", ["rental", "repair", "maintenance"]),
        ("drone", "Drohnen", ["rental", "repair", "shop"]),
        ("bicycle", "Velo", ["rental", "repair", "shop", "workshop"]),
        ("coffee", "Kaffee", ["shop"]),
        ("carpet", "Teppich", ["repair", "cleaning", "restoration"]),
        ("leather", "Leder", ["repair", "cleaning", "workshop"]),
        ("furniture", "Möbel", ["rental", "repair", "restoration", "storage"]),
        ("jewellery", "Schmuck", ["repair", "restoration", "workshop"]),
    ]
    for english, german, services in stems:
        for service in services:
            yield english + " " + service, german + suffixes[service], None


def normalized_pair(english, german, source):
    if not english or not german:
        return None
    english = " ".join(unicodedata.normalize("NFC", english).split()).lower()
    german = " ".join(unicodedata.normalize("NFC", german).split()).replace("ß", "ss").replace("ẞ", "SS")
    if not ENGLISH.fullmatch(english) or not GERMAN.fullmatch(german.lower()):
        return None
    for phrase in (english, german):
        label = phrase.replace(" ", "").lower()
        if len(label) < 3 or len(label) > 63:
            return None
        try:
            label.encode("idna")  # The encoded label also has a 63-octet limit.
        except UnicodeError:
            return None
    return {"english": english, "german": german, "source": source}


def domain_key(word):
    return word.replace(" ", "").lower()


def build(cache):
    curated = json.loads((DATA_DIR / "domain-keywords-curated.json").read_text(encoding="utf-8"))
    catalogue = curated.copy()
    english_domains = {domain_key(pair["english"]) for pair in catalogue}
    german_domains = {domain_key(pair["german"]) for pair in catalogue}
    counts = Counter()
    sources = [("Shopify", retail_terms(cache)),
               ("CPV", procurement_terms(verified_file(cache, CPV))),
               ("STW", economics_terms(verified_file(cache, STW))),
               ("generated", generated_terms())]
    for name, entries in sources:
        for english, german, url in entries:
            pair = normalized_pair(english, german, url)
            if not pair:
                continue
            en = domain_key(pair["english"])
            de = domain_key(pair["german"])
            if en in english_domains or de in german_domains:
                continue
            english_domains.add(en)
            german_domains.add(de)
            catalogue.append(pair)
            counts[name] += 1
    catalogue[len(curated):] = sorted(catalogue[len(curated):], key=lambda pair: pair["english"])
    return catalogue, counts


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--cache-dir", type=Path, help="Keep and reuse the verified publisher archives")
    parser.add_argument("--output", type=Path, default=DATA_DIR / "domain-keywords.json")
    args = parser.parse_args()
    with TemporaryDirectory() as temporary:
        cache = args.cache_dir or Path(temporary)
        cache.mkdir(parents=True, exist_ok=True)
        catalogue, counts = build(cache)
    # One JSON object per line keeps future vocabulary changes reviewable.
    with args.output.open("w", encoding="utf-8") as output:
        output.write("[\n" + ",\n".join("  " + json.dumps(row, ensure_ascii=False) for row in catalogue) + "\n]\n")
    print(f"{len(catalogue)} pairs. Added by source: {dict(counts)}")


if __name__ == "__main__":
    main()
