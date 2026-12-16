"""Read-only CSV/XLSX profile. Report counts, never data rows."""

import argparse
import csv
import json
from hashlib import sha256
from pathlib import Path


def rows(path: Path, sheet: str | None, encoding: str):
    """Yield rows from a selected sheet or a CSV with a header."""
    if path.suffix.lower() == ".csv":
        if sheet is not None:
            raise ValueError("--sheet requires an Excel workbook")
        with path.open(encoding=encoding, newline="") as source:
            yield from csv.reader(source, strict=True)
        return
    if path.suffix.lower() not in (".xlsx", ".xlsm"):
        raise ValueError("Expected CSV, XLSX or XLSM")
    from openpyxl import load_workbook

    workbook = load_workbook(path, read_only=True, data_only=False)
    try:
        if sheet is None and len(workbook.sheetnames) != 1:
            raise ValueError("Select --sheet from " + repr(workbook.sheetnames))
        page = workbook[sheet or workbook.sheetnames[0]]
        yield from page.values
    finally:
        workbook.close()


def normalize(value):
    """Treat whitespace-only values as missing without altering other values."""
    return None if isinstance(value, str) and not value.strip() else value


def profile(source) -> dict:
    """Count empty cells by position and duplicate rows beyond the first."""
    header = list(next(source, []))
    if not header or all(normalize(v) is None for v in header):
        raise ValueError("The first row must contain a header")
    seen = set()
    missing = [0] * len(header)
    count = blank = 0
    for index, values in enumerate(source, start=2):
        row = tuple(map(normalize, values))
        if all(v is None for v in row):
            blank += 1
            continue
        if len(row) != len(header):
            raise ValueError(f"Column count differs from header at record {index}")
        count += 1
        for col, value in enumerate(row):
            missing[col] += int(value is None)
        seen.add(sha256(repr(row).encode("utf-8")).digest())
    return {"rows": count, "blank_rows": blank, "duplicate_rows": count - len(seen),
            "columns": [{"name": name, "missing": n} for name, n in zip(header, missing)]}


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("file", type=Path)
    parser.add_argument("--sheet")
    parser.add_argument("--encoding", default="utf-8-sig")
    args = parser.parse_args()
    with_source = rows(args.file, args.sheet, args.encoding)
    try:
        print(json.dumps(profile(with_source), ensure_ascii=False, default=str, indent=2))
    finally:
        with_source.close()
