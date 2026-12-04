# German dictionary for .ch

The complete published Swiss Standard German wordlist from Debian’s `wswiss` 20161207-15 (igerman98) supplies 356,110 word forms. The list includes nouns, conjugated verbs, declined forms, some abbreviations and names, and established compounds. German allows newly formed compounds, so its vocabulary has no fixed final count. This release gives Domain Hunter an explicit, reproducible denominator. [Debian package](https://packages.debian.org/trixie/wswiss) · [igerman98](https://www.j3e.de/ispell/igerman98/)

Tabaksoft’s 4 December 2026 edition lowercases the source spellings and applies Unicode NFC for domain matching. It preserves umlauts and Swiss `ss`. After 125 entries shorter than three letters and three case duplicates are removed, **355,982** distinct labels qualify. Every remaining entry is alphabetic and valid under Tabaksoft’s .ch parser. The gzip file contains one sorted UTF-8 label per line. Each label takes the suffix `.ch`. Registry observations have their own timestamps.

## Rebuild

Python 3 and `ar` from GNU binutils are sufficient. The builder fetches the pinned Debian package and validates its SHA-256 before reading the dictionary. For an offline rebuild, pass the downloaded package with `--package PATH`. [Upstream archive](https://deb.debian.org/debian/pool/main/i/igerman98/wswiss_20161207-15_all.deb)

```sh
python3 scripts/build-german-dictionary.py
```

The SHA-256 of the source package is `1b01a41ad2378a22eb0c8b5f7b0c1aa5102a08c88e63ba2ef9d6b267cec87351`. The SHA-256 of the uncompressed UTF-8 label file is `92fe03b4333c819988969cf31598a3c85048621290aeb5860b8f27c6192a242d`.

## Licence

Copyright 1999–2016 Björn Jacke and igerman98 contributors. This modified wordlist is distributed under GNU GPL version 2, one of the versions offered for the original dictionary. The data is provided without warranty. The shipped dictionary notices include the full GNU GPL version 2 text. [Local licence text](SHORT-WORDS-LICENSE.md#gnu-general-public-license-version-2) · [Debian copyright and contributor notices](https://metadata.ftp-master.debian.org/changelogs/main/i/igerman98/igerman98_20161207-15_copyright) · [Upstream source archive](https://deb.debian.org/debian/pool/main/i/igerman98/igerman98_20161207.orig.tar.bz2)
