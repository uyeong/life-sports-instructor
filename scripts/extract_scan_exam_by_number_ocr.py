#!/usr/bin/env python3
"""Extract scan-only exam PDF using OCR on question numbers.

This extractor prioritizes stable `subject-code + question-number` IDs and image
segments. It is suitable when text layers are unavailable and OCR text quality
is low, but question number order (1..20) is still visible.
"""

from __future__ import annotations

import argparse
import csv
import json
import re
import subprocess
from collections import defaultdict
from pathlib import Path

import fitz
from PIL import Image

SUBJECTS = [
    ("11", "스포츠사회학"),
    ("22", "스포츠교육학"),
    ("33", "스포츠심리학"),
    ("44", "한국체육사"),
    ("55", "운동생리학"),
    ("66", "운동역학"),
    ("77", "스포츠윤리"),
    ("01", "특수체육론"),
    ("02", "유아체육론"),
    ("03", "노인체육론"),
]

QNUM_RE = re.compile(r"^(\d{1,2})(?:[\.,])?$")


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser()
    parser.add_argument("--input", required=True)
    parser.add_argument("--output", required=True)
    parser.add_argument("--exam-id", required=True)
    parser.add_argument("--title", required=True)
    parser.add_argument("--year", type=int, required=True)
    parser.add_argument("--exam-date", required=True)
    parser.add_argument("--license", required=True)
    parser.add_argument("--type", required=True)
    parser.add_argument("--tessdata-dir", default="./.tessdata")
    parser.add_argument("--dpi-scale", type=float, default=4.0)
    parser.add_argument("--min-band-gap", type=int, default=430)
    return parser.parse_args()


def run_tesseract_tsv(image_path: Path, output_base: Path, tessdata_dir: str) -> Path:
    tsv_path = Path(str(output_base) + ".tsv")
    if tsv_path.exists():
        return tsv_path
    subprocess.run(
        [
            "tesseract",
            str(image_path),
            str(output_base),
            "-l",
            "eng",
            "--tessdata-dir",
            tessdata_dir,
            "--psm",
            "6",
            "tsv",
        ],
        check=True,
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
    )
    return tsv_path


def collect_candidates(
    pdf_path: Path,
    work_dir: Path,
    tessdata_dir: str,
    dpi_scale: float,
    min_band_gap: int,
) -> list[dict[str, object]]:
    doc = fitz.open(pdf_path)
    per_unit: dict[int, list[dict[str, object]]] = defaultdict(list)

    for page_no in range(2, doc.page_count + 1):
        page = doc[page_no - 1]
        page_png = work_dir / f"p{page_no}.png"
        if not page_png.exists():
            page.get_pixmap(matrix=fitz.Matrix(dpi_scale, dpi_scale), alpha=False).save(page_png)

        img = Image.open(page_png)
        width, height = img.size
        mid = width // 2

        for col in ("L", "R"):
            if col == "L":
                crop = img.crop((80, 120, mid - 40, height - 80))
                unit = (page_no - 2) * 2
            else:
                crop = img.crop((mid + 40, 120, width - 80, height - 80))
                unit = (page_no - 2) * 2 + 1

            strip = crop.crop((0, 0, 220, crop.size[1]))
            strip_png = work_dir / f"p{page_no}-{col}-strip.png"
            if not strip_png.exists():
                strip.save(strip_png)

            tsv_path = run_tesseract_tsv(
                strip_png, work_dir / f"p{page_no}-{col}-strip", tessdata_dir=tessdata_dir
            )

            rows: list[dict[str, object]] = []
            with tsv_path.open(encoding="utf-8") as f:
                reader = csv.DictReader(f, delimiter="\t")
                for row in reader:
                    text = (row.get("text") or "").strip()
                    match = QNUM_RE.fullmatch(text)
                    if not match:
                        continue

                    n = int(match.group(1))
                    if not (0 <= n <= 25):
                        continue

                    x = int(row["left"])
                    y = int(row["top"])
                    conf = float(row.get("conf") or -1)

                    if y < 180 or x >= 220:
                        continue

                    rows.append(
                        {
                            "n": n,
                            "x": x,
                            "y": y,
                            "conf": conf,
                            "page": page_no,
                            "col": col,
                            "unit": unit,
                            "raw": text,
                        }
                    )

            rows.sort(key=lambda item: item["y"])
            deduped: list[dict[str, object]] = []
            for item in rows:
                if not deduped or item["y"] - deduped[-1]["y"] >= min_band_gap:
                    deduped.append(item)
                    continue

                old = deduped[-1]
                old_punct = 1 if str(old["raw"]).endswith((".", ",")) else 0
                new_punct = 1 if str(item["raw"]).endswith((".", ",")) else 0
                old_score = (old_punct, float(old["conf"]), -int(old["x"]))
                new_score = (new_punct, float(item["conf"]), -int(item["x"]))
                if new_score > old_score:
                    deduped[-1] = item

            per_unit[unit] = deduped

    units = sorted(per_unit.keys())
    starts = [units[0]]
    for i, unit in enumerate(units[1:], start=1):
        prev = units[i - 1]
        min_cur = min(int(item["n"]) for item in per_unit[unit]) if per_unit[unit] else 99
        max_prev = max(int(item["n"]) for item in per_unit[prev]) if per_unit[prev] else 0
        if min_cur <= 2 and max_prev >= 18 and unit - starts[-1] >= 3:
            starts.append(unit)
    starts = starts[:10]
    if len(starts) != 10:
        raise RuntimeError(f"Failed to detect 10 subject starts. Detected: {starts}")

    ends = starts[1:] + [units[-1] + 1]

    selected: list[dict[str, object]] = []
    for subject_idx, (start_unit, end_unit) in enumerate(zip(starts, ends), start=1):
        pool: list[dict[str, object]] = []
        for unit in units:
            if start_unit <= unit < end_unit:
                pool.extend(per_unit[unit])

        # Footer artifacts often appear as tiny page-index digits near bottom.
        pool = [item for item in pool if not (int(item["y"]) > 3600 and int(item["n"]) <= 4)]
        pool.sort(key=lambda item: (int(item["unit"]), int(item["y"])))

        cursor = 0
        for expected in range(1, 21):
            found = None
            for idx in range(cursor, len(pool)):
                if int(pool[idx]["n"]) == expected:
                    found = idx
                    break

            if found is None:
                # Synthetic fallback keeps numbering stable when OCR misses one start marker.
                if cursor < len(pool):
                    ref = pool[cursor]
                    y = max(180, int(ref["y"]) - 330)
                    selected.append(
                        {
                            "subjectIndex": subject_idx,
                            "expected": expected,
                            "n": expected,
                            "page": int(ref["page"]),
                            "col": str(ref["col"]),
                            "unit": int(ref["unit"]),
                            "y": y,
                            "synthetic": True,
                        }
                    )
                else:
                    ref = selected[-1]
                    selected.append(
                        {
                            "subjectIndex": subject_idx,
                            "expected": expected,
                            "n": expected,
                            "page": int(ref["page"]),
                            "col": str(ref["col"]),
                            "unit": int(ref["unit"]),
                            "y": min(3600, int(ref["y"]) + 330),
                            "synthetic": True,
                        }
                    )
                continue

            item = dict(pool[found])
            item["expected"] = expected
            item["subjectIndex"] = subject_idx
            item["synthetic"] = False
            selected.append(item)
            cursor = found + 1

    if len(selected) != 200:
        raise RuntimeError(f"Expected 200 selected starts, got {len(selected)}")
    return selected


def build_exam_json(
    pdf_path: Path,
    selected: list[dict[str, object]],
    output_json: Path,
    exam_id: str,
    title: str,
    year: int,
    exam_date: str,
    license_name: str,
    exam_type: str,
) -> tuple[int, int]:
    image_cache: dict[int, Image.Image] = {}

    def get_page_image(page_no: int, source_dir: Path) -> Image.Image:
        if page_no not in image_cache:
            image_cache[page_no] = Image.open(source_dir / f"p{page_no}.png")
        return image_cache[page_no]

    def unit_bounds_px(unit: int, source_dir: Path) -> tuple[int, str, int, int, int, int]:
        page_no = unit // 2 + 2
        img = get_page_image(page_no, source_dir)
        width, height = img.size
        mid = width // 2
        if unit % 2 == 0:
            return page_no, "L", 80, 120, mid - 40, height - 80
        return page_no, "R", mid + 40, 120, width - 80, height - 80

    source_dir = Path(".ocrtmp") / exam_id
    source_dir.mkdir(parents=True, exist_ok=True)

    # Re-render page images for deterministic crop source.
    doc = fitz.open(pdf_path)
    for page_no in range(2, doc.page_count + 1):
        page_png = source_dir / f"p{page_no}.png"
        if not page_png.exists():
            doc[page_no - 1].get_pixmap(matrix=fitz.Matrix(4, 4), alpha=False).save(page_png)

    grouped = [selected[i * 20 : (i + 1) * 20] for i in range(10)]
    public_dir = Path("public") / "exams" / exam_id / "questions"
    public_dir.mkdir(parents=True, exist_ok=True)
    public_prefix = f"/exams/{exam_id}/questions"

    subject_payload = []
    for subject_idx, (code, name) in enumerate(SUBJECTS):
        starts = grouped[subject_idx]
        questions = []

        for qnum, start in enumerate(starts, start=1):
            next_start = starts[qnum] if qnum < 20 else None
            qid = f"{code}-{qnum:02d}"
            start_unit = int(start["unit"])
            start_page, _, _, start_y_top, _, _ = unit_bounds_px(start_unit, source_dir)
            start_y = start_y_top + int(start["y"])

            if next_start:
                end_unit = int(next_start["unit"])
                _, _, _, end_y_top, _, _ = unit_bounds_px(end_unit, source_dir)
                end_y = end_y_top + int(next_start["y"])
            else:
                end_unit = start_unit
                end_y = None

            assets = []
            order = 1
            for unit in range(start_unit, end_unit + 1):
                page_no, _, x0, y_top, x1, y_bottom = unit_bounds_px(unit, source_dir)
                img = get_page_image(page_no, source_dir)

                if next_start and start_unit == end_unit:
                    y0 = max(y_top, start_y - 24)
                    y1 = min(y_bottom, end_y - 20)
                elif unit == start_unit:
                    y0 = max(y_top, start_y - 24)
                    y1 = y_bottom
                elif next_start and unit == end_unit:
                    y0 = y_top
                    y1 = min(y_bottom, end_y - 20)
                else:
                    y0 = y_top
                    y1 = y_bottom

                if y1 - y0 < 24:
                    continue

                filename = f"{qid}-{order}.png"
                img.crop((x0, y0, x1, y1)).save(public_dir / filename)
                assets.append(
                    {
                        "id": f"{qid}-seg-{order}",
                        "type": "question-segment",
                        "path": f"{public_prefix}/{filename}",
                        "pdfPage": page_no,
                        "bbox": [round(x0 / 4, 1), round(y0 / 4, 1), round(x1 / 4, 1), round(y1 / 4, 1)],
                        "order": order,
                    }
                )
                order += 1

            if not assets:
                page_no, _, x0, y_top, x1, y_bottom = unit_bounds_px(start_unit, source_dir)
                y0 = max(y_top, start_y - 24)
                filename = f"{qid}-1.png"
                get_page_image(page_no, source_dir).crop((x0, y0, x1, y_bottom)).save(public_dir / filename)
                assets = [
                    {
                        "id": f"{qid}-seg-1",
                        "type": "question-segment",
                        "path": f"{public_prefix}/{filename}",
                        "pdfPage": page_no,
                        "bbox": [round(x0 / 4, 1), round(y0 / 4, 1), round(x1 / 4, 1), round(y_bottom / 4, 1)],
                        "order": 1,
                    }
                ]

            questions.append(
                {
                    "id": qid,
                    "number": qnum,
                    "prompt": "[스캔 기반 추출] 문제 이미지를 확인하세요.",
                    "options": [
                        {"id": 1, "text": "[이미지/표 선택지 참조]"},
                        {"id": 2, "text": "[이미지/표 선택지 참조]"},
                        {"id": 3, "text": "[이미지/표 선택지 참조]"},
                        {"id": 4, "text": "[이미지/표 선택지 참조]"},
                    ],
                    "answer": None,
                    "assets": assets,
                }
            )

        subject_payload.append({"code": code, "name": name, "questions": questions})

    exam = {
        "id": exam_id,
        "title": title,
        "year": year,
        "examDate": exam_date,
        "license": license_name,
        "type": exam_type,
        "sourceFile": pdf_path.name,
        "subjects": subject_payload,
    }

    output_json.parent.mkdir(parents=True, exist_ok=True)
    output_json.write_text(json.dumps(exam, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    q_count = sum(len(subject["questions"]) for subject in subject_payload)
    a_count = sum(len(question["assets"]) for subject in subject_payload for question in subject["questions"])
    return q_count, a_count


def main() -> None:
    args = parse_args()
    pdf_path = Path(args.input)
    if not pdf_path.exists():
        raise SystemExit(f"PDF not found: {pdf_path}")

    work_dir = Path(".ocrtmp") / args.exam_id
    work_dir.mkdir(parents=True, exist_ok=True)

    selected = collect_candidates(
        pdf_path=pdf_path,
        work_dir=work_dir,
        tessdata_dir=args.tessdata_dir,
        dpi_scale=args.dpi_scale,
        min_band_gap=args.min_band_gap,
    )

    output_json = Path(args.output)
    q_count, a_count = build_exam_json(
        pdf_path=pdf_path,
        selected=selected,
        output_json=output_json,
        exam_id=args.exam_id,
        title=args.title,
        year=args.year,
        exam_date=args.exam_date,
        license_name=args.license,
        exam_type=args.type,
    )

    synthetic = [item for item in selected if item.get("synthetic")]
    print(f"Saved JSON: {output_json}")
    print(f"Questions: {q_count}, Assets: {a_count}, Synthetic Starts: {len(synthetic)}")
    if synthetic:
        for item in synthetic:
            q_index = (int(item["subjectIndex"]) - 1) * 20 + int(item["expected"])
            print(
                f"  synthetic subject={item['subjectIndex']} q={item['expected']} "
                f"(global={q_index}) page={item['page']} col={item['col']} y={item['y']}"
            )


if __name__ == "__main__":
    main()
