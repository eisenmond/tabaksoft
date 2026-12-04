#!/usr/bin/env python3
"""Convert Google Trending Now for Switzerland to a Domain Hunter import.

With no arguments, fetch the current public RSS feed. A saved Google export
requires its original acquisition timestamp. For CSV use the English, UTC,
past-7-days export from https://trends.google.com/trending?geo=CH&hours=168&hl=en.
Pipe stdout to (cd backend && node src/lib/import-dictionary-trends.js).
"""
import argparse
import csv
from datetime import datetime, timezone
from email.utils import parsedate_to_datetime
import io
import json
from pathlib import Path
import sys
from urllib.parse import parse_qs, urlsplit
from urllib.request import Request, urlopen
from xml.etree import ElementTree

RSS_URL = "https://trends.google.com/trending/rss?geo=CH"
CSV_URL = "https://trends.google.com/trending?geo=CH&hours=168&hl=en"
LIMIT = 4 * 1024 * 1024


def utc_iso(value):
    if value.tzinfo is None:
        raise ValueError("A timestamp with a timezone is required")
    return value.astimezone(timezone.utc).isoformat().replace("+00:00", "Z")


def rss_items(data):
    channel = ElementTree.fromstring(data).find("channel")
    if channel is None or channel.findtext("link") != RSS_URL:
        raise ValueError("Expected the Google Trending Now RSS feed for Switzerland")
    items = []
    for element in channel.findall("item"):
        query = (element.findtext("title") or "").strip()
        start = element.findtext("pubDate")
        if not start or not query:
            raise ValueError("Missing RSS title or publication date")
        items.append({"query": query, "publishedAt": utc_iso(parsedate_to_datetime(start)),
                      "approxTraffic": (element.findtext("{https://trends.google.com/trending/rss}approx_traffic") or "").strip()})
    return items


def csv_items(data):
    reader = csv.DictReader(io.StringIO(data.decode("utf-8-sig"), newline=""))
    required = {"Trends", "Search volume", "Started", "Ended", "Trend breakdown", "Explore link"}
    if not required.issubset(reader.fieldnames or []):
        raise ValueError("Expected the English Google Trending Now CSV export")
    items = []
    for row in reader:
        link = urlsplit(row["Explore link"] or "")
        if (link.scheme, link.netloc, link.path) != ("https", "trends.google.com", "/trends/explore") or parse_qs(link.query).get("geo") != ["CH"]:
            raise ValueError(f"Row {reader.line_num} is missing a Swiss Google Trends Explore link")
        query = row["Trends"].strip()
        if not query:
            raise ValueError(f"Missing trend title on row {reader.line_num}")
        start = " ".join(row["Started"].split())
        started = datetime.strptime(start, "%B %d, %Y at %I:%M:%S %p UTC").replace(tzinfo=timezone.utc)
        items.append({"query": query, "publishedAt": utc_iso(started), "approxTraffic": row["Search volume"].strip()})
    return items


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    group = parser.add_mutually_exclusive_group()
    group.add_argument("--csv", type=Path, help="Saved English, UTC, seven-day Swiss CSV export")
    group.add_argument("--rss", type=Path, help="Previously downloaded Swiss RSS XML")
    parser.add_argument("--fetched-at", help="Original acquisition time (ISO 8601, including timezone)")
    args = parser.parse_args()
    path = args.csv or args.rss
    if bool(path) != bool(args.fetched_at):
        parser.error("Use --fetched-at with a saved source file")
    if path:
        with path.open("rb") as source:
            data = source.read(LIMIT + 1)
        observed = datetime.fromisoformat(args.fetched_at.replace("Z", "+00:00"))
    else:
        request = Request(RSS_URL, headers={"User-Agent": "Tabaksoft Domain Hunter/1.0", "Accept": "application/rss+xml, application/xml"})
        with urlopen(request, timeout=20) as response:
            data = response.read(LIMIT + 1)
        observed = datetime.now(timezone.utc)
    if len(data) > LIMIT:
        raise ValueError("Swiss trends export exceeded the 4 MiB limit")
    items = csv_items(data) if args.csv else rss_items(data)
    if not items:
        raise ValueError("Google returned no trend groups in this export")
    snapshot = {"sourceUrl": CSV_URL if args.csv else RSS_URL, "region": "CH", "fetchedAt": utc_iso(observed), "items": items}
    json.dump(snapshot, sys.stdout, ensure_ascii=False)
    print()


if __name__ == "__main__":
    main()
