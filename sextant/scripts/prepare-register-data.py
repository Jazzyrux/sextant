#!/usr/bin/env python3
"""Normalize a company-register CSV into JSONL for training and ingestion.

    python3 scripts/prepare-register-data.py \
      --input .gev/directories/brreg-enheter/*.csv.gz \
      --output .gev/datasets/brreg.jsonl.gz

The CSV is read with Python's `csv` module, which handles quoted commas and
newlines correctly. The output is one JSON object per line, with the fields the
Sextant book and the sector model need. Nothing is inferred: empty stays null.
"""

import argparse
import csv
import glob
import gzip
import json
import os
import sys


def first(pattern):
    matches = sorted(glob.glob(pattern))
    if not matches:
        sys.exit(f"prepare-register-data: no file matches {pattern}")
    return matches[0]


def text(row, index, limit=2000):
    if index is None:
        return None
    value = row[index].strip() if index < len(row) else ""
    if not value:
        return None
    return value[:limit]


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--input", required=True)
    parser.add_argument("--output", required=True)
    args = parser.parse_args()
    source = first(args.input)

    opener = gzip.open if source.endswith(".gz") else open
    os.makedirs(os.path.dirname(os.path.abspath(args.output)), exist_ok=True)
    out_opener = gzip.open if args.output.endswith(".gz") else open

    written = 0
    skipped = 0
    with opener(source, "rt", encoding="utf-8-sig", errors="replace", newline="") as handle:
        reader = csv.reader(handle)
        header = next(reader)
        index = {name: i for i, name in enumerate(header)}

        def col(name):
            return index.get(name)

        required = ["navn", "organisasjonsnummer"]
        missing = [name for name in required if col(name) is None]
        if missing:
            sys.exit(f"prepare-register-data: missing columns: {', '.join(missing)}")

        with out_opener(args.output, "wt", encoding="utf-8") as output:
            for row in reader:
                name = text(row, col("navn"), 400)
                org = text(row, col("organisasjonsnummer"), 40)
                if not name or not org:
                    skipped += 1
                    continue
                record = {
                    "name": name,
                    "org": org,
                    "nace": text(row, col("naeringskode1.kode"), 20),
                    "naceLabel": text(row, col("naeringskode1.beskrivelse"), 240),
                    "legalForm": text(row, col("organisasjonsform.beskrivelse"), 120),
                    "address": text(row, col("forretningsadresse.adresse"), 500),
                    "postalCode": text(row, col("forretningsadresse.postnummer"), 24),
                    "city": text(row, col("forretningsadresse.poststed"), 160),
                    "municipality": text(row, col("forretningsadresse.kommune"), 160),
                    "country": text(row, col("forretningsadresse.landkode"), 3),
                    "phone": text(row, col("telefon"), 80) or text(row, col("mobil"), 80),
                    "email": text(row, col("epostadresse"), 200),
                    "website": text(row, col("hjemmeside"), 600),
                    "employees": text(row, col("antallAnsatte"), 20),
                    "founded": text(row, col("stiftelsesdato"), 20),
                    "activity": text(row, col("aktivitet"), 1000),
                    "vat": text(row, col("registrertIMvaRegisteret"), 10),
                    "bankrupt": text(row, col("konkurs"), 10),
                    "lastAccounts": text(row, col("sisteInnsendteAarsregnskap"), 8),
                }
                output.write(json.dumps(record, ensure_ascii=False) + "\n")
                written += 1

    print(f"{written} lignes → {args.output} ({skipped} ignorées)")


if __name__ == "__main__":
    main()
