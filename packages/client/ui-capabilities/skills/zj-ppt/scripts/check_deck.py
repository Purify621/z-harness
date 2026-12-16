"""Reopen a PPTX and report structural issues without altering the file."""

import argparse
import json
from pathlib import Path

from pptx import Presentation


def inspect_deck(path: Path, expected_pages: int | None) -> dict:
    """Check slide count, missing content and visible template text."""
    deck = Presentation(str(path))
    issues = []
    count = len(deck.slides)
    if count == 0 or (expected_pages is not None and count != expected_pages):
        issues.append({"pages": count, "expected": expected_pages})
    for number, slide in enumerate(deck.slides, 1):
        # Pictures, charts and shapes can carry meaning without a text frame.
        if not any(not shape.is_placeholder or shape.has_table or shape.has_chart
                   or getattr(shape, "image", None) is not None
                   or (shape.has_text_frame and shape.text.strip()) for shape in slide.shapes):
            issues.append({"page": number, "issue": "empty or unfilled placeholders"})
        for shape in slide.shapes:
            if shape.has_text_frame and any(s in shape.text.lower() for s in (
                "单击此处添加", "click to add", "lorem ipsum", "{{", "待替换",
            )):
                issues.append({"page": number, "issue": "check placeholder", "shape": shape.name})
    return {"pages": count, "issues": issues}


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("file", type=Path)
    parser.add_argument("--pages", type=int)
    args = parser.parse_args()
    result = inspect_deck(args.file, args.pages)
    print(json.dumps(result, ensure_ascii=False, indent=2))
    raise SystemExit(1 if result["issues"] else 0)
