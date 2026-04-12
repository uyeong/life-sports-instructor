#!/usr/bin/env python3
"""Extract written exam PDF into JSON + question segment images."""

from __future__ import annotations

import argparse
import json
import re
from dataclasses import dataclass
from pathlib import Path

import fitz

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

UNIT_TOP_MARGIN = 45.0

QSTART_RE = re.compile(r"(?m)^\s*(\d{1,2})\.(?!\d)\s*")
WORD_QNUM_RE = re.compile(r"^([1-9]|1\d|20)\.$")
OPT_MARKERS = ["①", "②", "③", "④"]
SHARED_RANGE_RE = re.compile(r"(\[\s*(\d{1,2})\s*~\s*(\d{1,2})\s*\].*)", re.DOTALL)
SHARED_RANGE_PREFIX_RE = re.compile(r"^\[\s*(\d{1,2})\s*~\s*(\d{1,2})\s*\]")


@dataclass(frozen=True)
class StartEvent:
    subject_code: str
    question_number: int
    page_index: int
    col: str
    y: float
    x: float

    @property
    def unit_index(self) -> int:
        return self.page_index * 2 + (0 if self.col == "L" else 1)


@dataclass(frozen=True)
class SegmentBox:
    page_index: int
    x0: float
    y0: float
    x1: float
    y1: float


def normalize_text(text: str) -> str:
    text = text.replace("\u00ad", "").replace("∙", "•")
    text = re.sub(r"[ \t]+", " ", text)
    text = re.sub(r"\n{3,}", "\n\n", text)
    return text.strip()


def infer_exam_meta(pdf_path: Path) -> dict[str, object]:
    filename = pdf_path.name
    year_match = re.search(r"(\d{4})", filename)
    exam_type_match = re.search(r"([A-Z])형", filename)
    license_match = re.search(r"(\d급(?:류)?\s*스포츠지도사)", filename)

    year = int(year_match.group(1)) if year_match else 2021
    exam_type = exam_type_match.group(1) if exam_type_match else "A"

    if license_match:
        license_name = re.sub(r"\s+", " ", license_match.group(1)).strip()
        license_name = re.sub(r"(급(?:류)?)(스포츠지도사)", r"\1 \2", license_name)
    else:
        license_name = "2급 스포츠지도사"

    exam_date = f"{year}-01-01"
    with fitz.open(pdf_path) as doc:
        if doc.page_count > 0:
            page1 = doc[0].get_text("text")
            date_match = re.search(r"(\d{4})\.\s*(\d{1,2})\.\s*(\d{1,2})", page1)
            if date_match:
                y, m, d = (int(date_match.group(1)), int(date_match.group(2)), int(date_match.group(3)))
                exam_date = f"{y:04d}-{m:02d}-{d:02d}"

    exam_id = f"{year}-2nd-written-{exam_type.lower()}"
    title = f"{year}년도 {license_name} 필기시험 {exam_type}형"

    return {
        "id": exam_id,
        "title": title,
        "year": year,
        "examDate": exam_date,
        "license": license_name,
        "type": exam_type,
    }


def clean_lines(lines: list[str]) -> list[str]:
    stripped = [line.strip() for line in lines]
    out: list[str] = []

    for idx, line in enumerate(stripped):
        prev_line = stripped[idx - 1] if idx > 0 else ""
        next_line = stripped[idx + 1] if idx + 1 < len(stripped) else ""

        if not line:
            out.append("")
            continue

        if re.fullmatch(r"\d*급\s*스포츠지도사\s*필기시험", line):
            continue
        if re.fullmatch(r"[A-Z]형", line):
            continue
        if line == "형":
            continue
        if re.fullmatch(r"[A-Z]", line) and prev_line == "형":
            continue
        if (
            line.isdigit()
            and next_line == "형"
            and re.fullmatch(r"\d*급\s*스포츠지도사\s*필기시험", prev_line)
        ):
            continue
        if line.isdigit() and re.fullmatch(r"\d*급\s*스포츠지도사\s*필기시험", prev_line):
            continue
        if re.fullmatch(r"\d+면", line):
            continue

        out.append(line)

    return out


def split_stem_options(block: str) -> tuple[str, list[dict[str, object]]]:
    first_positions: dict[str, int] = {}
    for match in re.finditer(r"[①②③④]", block):
        marker = match.group(0)
        if marker not in first_positions:
            first_positions[marker] = match.start()

    if not all(m in first_positions for m in OPT_MARKERS):
        raise ValueError("선택지 4개 마커를 찾지 못했습니다.")

    ordered = sorted(first_positions.items(), key=lambda item: item[1])
    prompt = normalize_text(block[: ordered[0][1]])

    options: list[dict[str, object]] = []
    for idx, (marker, start) in enumerate(ordered):
        end = ordered[idx + 1][1] if idx + 1 < len(ordered) else len(block)
        options.append(
            {
                "id": OPT_MARKERS.index(marker) + 1,
                "text": normalize_text(block[start + 1 : end]),
            }
        )

    options.sort(key=lambda option: option["id"])
    options = repair_option_texts(options)
    return prompt, options


def repair_option_texts(options: list[dict[str, object]]) -> list[dict[str, object]]:
    """Repair common option parsing artifacts in PDF text extraction."""
    repaired = [dict(option) for option in options]

    # Case: ④ marker was not extracted and ③ text absorbed both lines.
    if repaired[2]["text"] and not repaired[3]["text"] and "\n" in repaired[2]["text"]:
        lines = [normalize_text(line) for line in repaired[2]["text"].split("\n")]
        lines = [line for line in lines if line]
        if len(lines) >= 2:
            repaired[2]["text"] = lines[0]
            repaired[3]["text"] = normalize_text("\n".join(lines[1:]))

    # Case: figure/table-only options where text layer is empty.
    for option in repaired:
        if not str(option["text"]).strip():
            option["text"] = "[이미지/표 선택지 참조]"

    return repaired


def redistribute_shared_passage_to_next_question(questions: list[dict[str, object]]) -> None:
    """Move shared range passage (e.g. [17~18]) from previous option tail to next prompt.

    In some PDFs, a range preface line is printed before question N+1 but gets captured
    at the end of question N's last option due plain-text splitting by numeric markers.
    """
    if len(questions) < 2:
        return

    by_id = {opt["id"]: opt for q in questions for opt in q["options"]}
    _ = by_id  # keep lint noise low when no-op in some files

    for i in range(len(questions) - 1):
        cur = questions[i]
        nxt = questions[i + 1]
        opt4 = next((opt for opt in cur["options"] if opt["id"] == 4), None)
        if not opt4:
            continue

        text = str(opt4["text"])
        match = SHARED_RANGE_RE.search(text)
        if not match:
            continue

        start_no = int(match.group(2))
        if start_no != cur["number"] + 1:
            continue

        prefix = normalize_text(text[: match.start()])
        shared = normalize_text(match.group(1))
        if not shared:
            continue

        opt4["text"] = prefix if prefix else "[이미지/표 선택지 참조]"
        nxt["prompt"] = normalize_text(f"{shared}\n{nxt['prompt']}")


def parse_questions_from_text(doc: fitz.Document) -> list[dict[str, object]]:
    page_texts = ["\n".join(clean_lines(page.get_text("text").splitlines())) for page in doc]
    full_text = "\n".join(page_texts)

    subject_start = re.search(r"스포츠사회학\(11\)", full_text)
    if not subject_start:
        raise ValueError("첫 과목 시작 위치를 찾지 못했습니다.")
    full_text = full_text[subject_start.start() :]

    subject_pattern = "|".join(re.escape(f"{name}({code})") for code, name in SUBJECTS)
    subject_headers = list(re.finditer(subject_pattern, full_text))

    subjects: list[dict[str, object]] = []

    for idx, header in enumerate(subject_headers):
        code = re.search(r"\((\d{2})\)", header.group(0)).group(1)
        name = header.group(0).rsplit("(", 1)[0]
        start = header.start()
        end = subject_headers[idx + 1].start() if idx + 1 < len(subject_headers) else len(full_text)

        body = full_text[start:end]
        body = body.split("\n", 1)[1] if "\n" in body else ""

        starts = list(QSTART_RE.finditer(body))
        picked: list[re.Match[str]] = []
        cursor = 0

        for expected in range(1, 21):
            selected = None
            for match in starts:
                if int(match.group(1)) == expected and match.start() >= cursor:
                    selected = match
                    break
            if selected is None:
                raise ValueError(f"{code} 과목에서 {expected}번 문항 시작을 찾지 못했습니다.")
            picked.append(selected)
            cursor = selected.end()

        questions: list[dict[str, object]] = []
        for qidx, match in enumerate(picked):
            number = qidx + 1
            qstart = match.start()
            qend = picked[qidx + 1].start() if qidx + 1 < len(picked) else len(body)

            block = body[qstart:qend].strip()
            block = re.sub(r"^\s*\d{1,2}\.(?!\d)\s*", "", block, count=1)

            prompt, options = split_stem_options(block)
            qid = f"{code}-{number:02d}"

            questions.append(
                {
                    "id": qid,
                    "number": number,
                    "prompt": prompt,
                    "options": options,
                    "answer": None,
                    "assets": [],
                }
            )

        redistribute_shared_passage_to_next_question(questions)
        subjects.append({"code": code, "name": name, "questions": questions})

    actual_order = [subject["code"] for subject in subjects]
    expected_order = [code for code, _ in SUBJECTS]
    if actual_order != expected_order[: len(actual_order)]:
        raise ValueError(f"과목 순서 불일치: {actual_order}")

    return subjects


def detect_subject_by_unit(doc: fitz.Document) -> dict[tuple[int, str], str]:
    """Map each reading unit (page, col) to subject code.

    A page can contain two different subjects (left/right), so tracking by page alone is not enough.
    """
    headings: dict[tuple[int, str], str] = {}

    for page_index, page in enumerate(doc):
        x_mid = page.rect.width / 2
        for code, name in SUBJECTS:
            marker = f"{name}({code})"
            for rect in page.search_for(marker):
                col = "L" if rect.x0 < x_mid else "R"
                headings[(page_index, col)] = code

    by_unit: dict[tuple[int, str], str] = {}
    current_subject = None
    for page_index, _page in enumerate(doc):
        for col in ("L", "R"):
            key = (page_index, col)
            if key in headings:
                current_subject = headings[key]
            if current_subject:
                by_unit[key] = current_subject

    return by_unit


def unit_bounds(page: fitz.Page, col: str) -> tuple[float, float, float, float]:
    width = page.rect.width
    x_mid = width / 2

    if col == "L":
        return (20.0, UNIT_TOP_MARGIN, x_mid - 12.0, page.rect.height - 45.0)
    return (x_mid + 12.0, UNIT_TOP_MARGIN, width - 20.0, page.rect.height - 45.0)


def collect_start_events(
    doc: fitz.Document,
    unit_subject: dict[tuple[int, str], str],
    subject_codes: list[str],
) -> dict[str, list[StartEvent]]:
    by_subject: dict[str, list[StartEvent]] = {code: [] for code in subject_codes}

    for page_index, page in enumerate(doc):
        width = page.rect.width
        x_mid = width / 2

        for word in page.get_text("words"):
            x0, y0, x1, y1, text, *_ = word
            match = WORD_QNUM_RE.fullmatch(text)
            if not match:
                continue

            number = int(match.group(1))
            if not (1 <= number <= 20):
                continue
            if y0 < UNIT_TOP_MARGIN or y0 > page.rect.height - 60:
                continue

            col = None
            if x0 < 120:
                col = "L"
            elif x_mid + 5 < x0 < x_mid + 160:
                col = "R"
            if not col:
                continue

            subject_code = unit_subject.get((page_index, col))
            if not subject_code:
                continue

            by_subject[subject_code].append(
                StartEvent(
                    subject_code=subject_code,
                    question_number=number,
                    page_index=page_index,
                    col=col,
                    y=y0,
                    x=x0,
                )
            )

    for code in by_subject:
        by_subject[code].sort(key=lambda ev: (ev.unit_index, ev.y, ev.x))

    selected: dict[str, list[StartEvent]] = {}
    for code in subject_codes:
        events = by_subject[code]
        picks: list[StartEvent] = []
        cursor = 0

        for expected in range(1, 21):
            chosen = None
            for idx in range(cursor, len(events)):
                if events[idx].question_number == expected:
                    chosen = events[idx]
                    cursor = idx + 1
                    break
            if chosen is None:
                raise ValueError(f"{code} 과목 시작 좌표에서 {expected}번 문항을 찾지 못했습니다.")
            picks.append(chosen)

        selected[code] = picks

    return selected


def build_segments_for_subject(
    doc: fitz.Document,
    starts: list[StartEvent],
) -> dict[str, list[SegmentBox]]:
    result: dict[str, list[SegmentBox]] = {}

    for idx, start in enumerate(starts):
        qid = f"{start.subject_code}-{start.question_number:02d}"
        result[qid] = []

        next_start = starts[idx + 1] if idx + 1 < len(starts) else None
        start_unit = start.unit_index
        end_unit = next_start.unit_index if next_start else start_unit

        for unit in range(start_unit, end_unit + 1):
            page_index = unit // 2
            col = "L" if unit % 2 == 0 else "R"
            page = doc[page_index]
            x0, y_top, x1, y_bottom = unit_bounds(page, col)

            if next_start and start_unit == end_unit:
                y0 = max(y_top, start.y - 8)
                y1 = min(y_bottom, next_start.y - 8)
            elif unit == start_unit:
                y0 = max(y_top, start.y - 8)
                y1 = y_bottom
            elif next_start and unit == end_unit:
                y0 = y_top
                y1 = min(y_bottom, next_start.y - 8)
            else:
                y0 = y_top
                y1 = y_bottom

            if y1 - y0 < 20:
                continue

            result[qid].append(SegmentBox(page_index=page_index, x0=x0, y0=y0, x1=x1, y1=y1))

        if not result[qid]:
            page = doc[start.page_index]
            x0, y_top, x1, y_bottom = unit_bounds(page, start.col)
            y0 = max(y_top, start.y - 8)
            result[qid].append(SegmentBox(page_index=start.page_index, x0=x0, y0=y0, x1=x1, y1=y_bottom))

    return result


def render_segments(
    doc: fitz.Document,
    segments: dict[str, list[SegmentBox]],
    public_base: Path,
    public_prefix: str,
) -> dict[str, list[dict[str, object]]]:
    public_base.mkdir(parents=True, exist_ok=True)
    assets_map: dict[str, list[dict[str, object]]] = {}

    for qid, boxes in segments.items():
        assets: list[dict[str, object]] = []
        for idx, box in enumerate(boxes, start=1):
            filename = f"{qid}-{idx}.png"
            output_path = public_base / filename
            clip = fitz.Rect(box.x0, box.y0, box.x1, box.y1)

            pix = doc[box.page_index].get_pixmap(matrix=fitz.Matrix(2, 2), clip=clip, alpha=False)
            pix.save(output_path)

            assets.append(
                {
                    "id": f"{qid}-seg-{idx}",
                    "type": "question-segment",
                    "path": f"{public_prefix}/{filename}",
                    "pdfPage": box.page_index + 1,
                    "bbox": [round(box.x0, 1), round(box.y0, 1), round(box.x1, 1), round(box.y1, 1)],
                    "order": idx,
                }
            )
        assets_map[qid] = assets

    return assets_map


def attach_assets(subjects: list[dict[str, object]], assets_map: dict[str, list[dict[str, object]]]) -> None:
    for subject in subjects:
        for question in subject["questions"]:
            qid = question["id"]
            question["assets"] = assets_map.get(qid, [])


def redistribute_shared_passage_assets(subjects: list[dict[str, object]]) -> None:
    """Reassign overflow segment(s) from previous question to shared-passage questions.

    If next question starts with range prefix like [17~18], and previous question has
    multiple segments, trailing segment(s) are treated as shared passage and attached to
    all questions in the declared range.
    """
    for subject in subjects:
        questions = subject["questions"]
        for idx in range(1, len(questions)):
            prev_q = questions[idx - 1]
            curr_q = questions[idx]

            match = SHARED_RANGE_PREFIX_RE.match(curr_q["prompt"].strip())
            if not match:
                continue

            start_no = int(match.group(1))
            end_no = int(match.group(2))
            if start_no != curr_q["number"] or end_no < start_no:
                continue

            if len(prev_q["assets"]) <= 1:
                continue

            # Keep first segment on previous question, move trailing segments as shared.
            shared_assets = prev_q["assets"][1:]
            prev_q["assets"] = prev_q["assets"][:1]

            target_questions = [q for q in questions if start_no <= q["number"] <= end_no]
            if not target_questions:
                continue

            for target in target_questions:
                cloned: list[dict[str, object]] = []
                for sidx, asset in enumerate(shared_assets, start=1):
                    cloned.append(
                        {
                            "id": f"{target['id']}-shared-{sidx}",
                            "type": asset["type"],
                            "path": asset["path"],
                            "pdfPage": asset["pdfPage"],
                            "bbox": asset["bbox"],
                            "order": sidx,
                        }
                    )

                existing = target["assets"]
                for oidx, asset in enumerate(existing, start=len(cloned) + 1):
                    asset["order"] = oidx
                target["assets"] = cloned + existing


def main() -> None:
    parser = argparse.ArgumentParser(
        description="Extract text-layer written exam PDF into JSON + question segment images."
    )
    parser.add_argument("--input", required=True, help="Input PDF path")
    parser.add_argument("--output", default=None, help="Output JSON path")
    parser.add_argument("--exam-id", default=None, help="Override exam id")
    parser.add_argument("--title", default=None, help="Override title")
    parser.add_argument("--year", type=int, default=None, help="Override year")
    parser.add_argument("--exam-date", default=None, help="Override exam date (YYYY-MM-DD)")
    parser.add_argument("--license", default=None, help="Override license name")
    parser.add_argument("--type", default=None, help="Override type (A/B)")
    args = parser.parse_args()

    pdf_path = Path(args.input)
    if not pdf_path.exists():
        raise SystemExit(f"PDF not found: {pdf_path}")

    meta = infer_exam_meta(pdf_path)
    if args.exam_id:
        meta["id"] = args.exam_id
    if args.title:
        meta["title"] = args.title
    if args.year is not None:
        meta["year"] = args.year
    if args.exam_date:
        meta["examDate"] = args.exam_date
    if args.license:
        meta["license"] = args.license
    if args.type:
        meta["type"] = args.type

    output_json = Path(args.output) if args.output else Path(f"src/data/{meta['id']}.json")
    public_base = Path("public/exams") / str(meta["id"]) / "questions"
    public_prefix = f"/exams/{meta['id']}/questions"

    with fitz.open(pdf_path) as doc:
        subjects = parse_questions_from_text(doc)
        subject_codes = [subject["code"] for subject in subjects]
        unit_subject = detect_subject_by_unit(doc)
        start_events = collect_start_events(doc, unit_subject, subject_codes)

        all_segments: dict[str, list[SegmentBox]] = {}
        for code in subject_codes:
            segs = build_segments_for_subject(doc, start_events[code])
            all_segments.update(segs)

        assets_map = render_segments(doc, all_segments, public_base, public_prefix)

    attach_assets(subjects, assets_map)
    redistribute_shared_passage_assets(subjects)

    exam = {**meta, "sourceFile": pdf_path.name, "subjects": subjects}

    output_json.parent.mkdir(parents=True, exist_ok=True)
    output_json.write_text(json.dumps(exam, ensure_ascii=False, indent=2), encoding="utf-8")

    total_questions = sum(len(subject["questions"]) for subject in subjects)
    total_assets = sum(len(question["assets"]) for subject in subjects for question in subject["questions"])

    print(f"Saved JSON: {output_json}")
    print(f"Subjects: {len(subjects)}, Questions: {total_questions}, Segments: {total_assets}")


if __name__ == "__main__":
    main()
