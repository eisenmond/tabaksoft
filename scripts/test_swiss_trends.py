import importlib.util
from pathlib import Path
import unittest

spec = importlib.util.spec_from_file_location("swiss_trends", Path(__file__).with_name("fetch-swiss-trends.py"))
trends = importlib.util.module_from_spec(spec)
spec.loader.exec_module(trends)

HEADER = "Trends,Search volume,Started,Ended,Trend breakdown,Explore link\n"
DATE = "December 4, 2026 at 7:10:00\u202fAM UTC"
def csv_row(geo):
    return (f'Bankkonto,2K+,"{DATE}",,"bankkonto, sparkonto",'
            f'https://trends.google.com/trends/explore?q=bankkonto&geo={geo}&hl=en\n')

RSS = b"""<rss xmlns:ht="https://trends.google.com/trending/rss"><channel>
<link>https://trends.google.com/trending/rss?geo=CH</link><item><title>Bank</title>
<ht:approx_traffic>1,000+</ht:approx_traffic><pubDate>Fri, 4 Dec 2026 03:00:00 -0800</pubDate>
<ht:news_item><ht:news_item_title>Other words</ht:news_item_title></ht:news_item></item></channel></rss>"""


class SwissTrendsTests(unittest.TestCase):
    def test_rss_imports_only_trend_groups_and_converts_their_start_time(self):
        self.assertEqual(trends.rss_items(RSS), [{"query": "Bank", "approxTraffic": "1,000+",
                                                  "publishedAt": "2026-12-04T11:00:00Z"}])
        with self.assertRaises(ValueError):
            trends.rss_items(RSS.replace(b"geo=CH", b"geo=DE"))

    def test_csv_preserves_exported_groups_and_checks_geography(self):
        self.assertEqual(trends.csv_items((HEADER + csv_row("CH")).encode("utf-8-sig")),
                         [{"query": "Bankkonto", "approxTraffic": "2K+", "publishedAt": "2026-12-04T07:10:00Z"}])
        with self.assertRaises(ValueError):
            trends.csv_items((HEADER + csv_row("DE")).encode())

    def test_malformed_report_cannot_create_an_empty_or_partial_snapshot(self):
        with self.assertRaises(ValueError):
            trends.rss_items(b"<rss><channel/></rss>")
        with self.assertRaises(ValueError):
            trends.csv_items((HEADER + csv_row("CH") + csv_row("CH").replace(DATE, "bad date")).encode())
        with self.assertRaises(ValueError):
            trends.csv_items(b"word,frequency\nBank,7\n")


if __name__ == "__main__":
    unittest.main()
