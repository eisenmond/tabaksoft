#!/usr/bin/env python3
"""Build the German .ch label list from Debian's pinned Swiss German wordlist."""
import argparse
import collections
import gzip
import hashlib
import io
from pathlib import Path
import re
import subprocess
import tarfile
import tempfile
import unicodedata
import urllib.request

PACKAGE = "wswiss_20161207-15_all.deb"
URL = "https://deb.debian.org/debian/pool/main/i/igerman98/" + PACKAGE
SHA256 = "1b01a41ad2378a22eb0c8b5f7b0c1aa5102a08c88e63ba2ef9d6b267cec87351"
OUTPUT = Path(__file__).resolve().parents[1] / "backend/src/data/german-dictionary.txt.gz"
# The wordlist consists of single words. Preserve every registry-supported letter.
LETTERS = re.compile(r"[a-zàèðùáéñúâêòûãëóüäìôýåíõþæîöÿçïøœ]+")


def read_words(package):
    if hashlib.sha256(package.read_bytes()).hexdigest() != SHA256:
        raise ValueError("Unexpected Debian package checksum")
    payload = subprocess.run(["ar", "p", str(package), "data.tar.xz"], check=True,
                             stdout=subprocess.PIPE).stdout
    with tarfile.open(fileobj=io.BytesIO(payload), mode="r:xz") as archive:
        with archive.extractfile("./usr/share/dict/swiss") as dictionary:
            return dictionary.read().decode("utf-8").splitlines()


def build(words, output):
    labels = set()
    stats = collections.Counter()
    for word in words:
        label = unicodedata.normalize("NFC", word.lower())
        if not LETTERS.fullmatch(label):
            stats["unsupported"] += 1
        elif len(label) < 3 or len(label.encode("idna")) > 63:
            stats["length"] += 1
        elif label in labels:
            stats["duplicate"] += 1
        else:
            labels.add(label)
    content = ("\n".join(sorted(labels)) + "\n").encode("utf-8")
    buffer = io.BytesIO()
    with gzip.GzipFile(filename="", mode="wb", fileobj=buffer, mtime=0) as writer:
        writer.write(content)
    output.write_bytes(buffer.getvalue())
    print(f"{len(words):,} source forms; {len(labels):,} distinct labels; "
          f"{stats['length']} outside length limits; {stats['duplicate']} duplicates; "
          f"{stats['unsupported']} with unsupported characters.")
    print("Uncompressed SHA-256", hashlib.sha256(content).hexdigest())


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--package", type=Path, help="Use an existing verified Debian package")
    parser.add_argument("--output", type=Path, default=OUTPUT, help="Destination gzip file")
    args = parser.parse_args()
    if args.package:
        words = read_words(args.package)
    else:
        with tempfile.TemporaryDirectory() as temp:
            package = Path(temp) / PACKAGE
            with urllib.request.urlopen(URL, timeout=60) as response:
                package.write_bytes(response.read())
            words = read_words(package)
    build(words, args.output)


if __name__ == "__main__":
    main()
