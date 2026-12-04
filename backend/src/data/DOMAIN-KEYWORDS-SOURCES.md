# Domain Hunter keyword sources

The catalogue pairs English and German terms by their publishers’ shared concept or category IDs. Each row links to the source for that pair. A small set of locally generated combinations has a null source. Availability and check times come from the registry and are stored separately.

| Source | Release | Retained pairs | Rights |
|---|---|---:|---|
| Shopify, Standard Product Taxonomy | [2026-11](https://github.com/Shopify/product-taxonomy/releases/tag/v2026-11) | 13,169 | Copyright (c) Shopify. [MIT License](SHOPIFY-TAXONOMY-LICENSE.txt) |
| European Union, Common Procurement Vocabulary | [CPV 2008](https://ted.europa.eu/en/simap/cpv) | 2,671 | © European Union. [Reuse notice](https://ted.europa.eu/en/legal-notice) and [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) |
| ZBW – Leibniz Information Centre for Economics, STW Thesaurus for Economics | [9.22](https://zbw.eu/stw/version/9.22/download/about.en.html) | 3,299 | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) |
| Existing curated keyword pairs | Source links in each row | 50 | Original Tabaksoft selections |
| Local combinations | Reviewed product and service stems | 92 | Original Tabaksoft combinations |

The build selects one- and two-word labels in each language, normalises whitespace and case, and uses Swiss German spelling for the letter ß. Retail keywords use the category label at the end of a Shopify category path. Procurement keywords use the main CPV vocabulary. Economics terms use current preferred labels in STW’s commodities, economic sectors, business and economics groups. Local combinations join a product and a compatible service in English and use an explicit German compound stem. Duplicate domain spellings within each language are removed, retaining the earlier source. The original 50 pairs take priority.

Both languages retain their own natural word counts. The catalogue includes 3,298 single-word and 15,983 two-word English entries. The German equivalents include 16,949 single-word and 2,332 two-word entries. Together these represent 19,281 keyword pairs and 37,678 distinct domain spellings.

## Rebuild the catalogue

From the repository root, run the following with Python 3 and Info-ZIP unzip with Deflate64 support. The script downloads four publisher files, checks their pinned SHA-256 hashes, and writes the merged catalogue.

```sh
python3 scripts/build-domain-keywords.py
```

Use `--cache-dir PATH` to retain or reuse the verified downloads. The build works offline once all four files are cached. Use `--output PATH` to generate a comparison copy. The 50 hand-curated pairs are preserved in `backend/src/data/domain-keywords-curated.json`.
