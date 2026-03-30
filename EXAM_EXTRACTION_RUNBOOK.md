# 시험지 추출 작업 런북

이 문서는 `2급류 스포츠지도사` 필기시험 PDF를 `JSON + 문제 이미지` 형태로 추출할 때의 표준 절차를 정리한 문서입니다.

## 1. 산출물 위치 규칙
- 타입 정의: `src/types/exam.ts`
- 데이터(JSON): `src/data/<exam-id>.json`
- 문제 이미지: `public/exams/<exam-id>/questions/*.png`
- 원본 PDF 보관: `public/originals/*.pdf`

`exam-id` 예시
- `2024-2nd-written-a`
- `2024-2nd-written-b`
- `2025-2nd-written`

## 2. PDF 유형 판별
먼저 PDF가 어떤 유형인지 확인합니다.

1. 텍스트 레이어가 있는 PDF
- `fitz`로 텍스트 추출 가능
- 문제/보기 텍스트를 JSON에 직접 저장 가능

2. 스캔형(텍스트 레이어 없음) PDF
- OCR로 문항 번호만 안정적으로 잡고, 문제는 이미지 중심으로 저장
- `prompt/options`는 placeholder 사용

## 3. 스캔형 PDF 추출 절차 (OCR)
재사용 스크립트:
- `scripts/extract_scan_exam_by_number_ocr.py`

실행 예시:
```bash
python3 scripts/extract_scan_exam_by_number_ocr.py \
  --input "2024년 2급류 스포츠지도사 필기시험 A형(KSPO).pdf" \
  --output "src/data/2024-2nd-written-a.json" \
  --exam-id "2024-2nd-written-a" \
  --title "2024년도 2급류 스포츠지도사 필기시험 A형" \
  --year 2024 \
  --exam-date 2024-04-27 \
  --license "2급류 스포츠지도사" \
  --type A \
  --tessdata-dir ./.tessdata
```

결과 특성:
- 각 문항 `id`: `과목코드-문항번호` (예: `11-01`)
- `assets`에 문제 세그먼트 이미지 저장
- `answer`는 초기값 `null`

## 4. 텍스트 레이어 PDF 추출 절차
재사용 스크립트:
- `scripts/extract_text_exam_segments.py`

실행 예시:
```bash
python3 scripts/extract_text_exam_segments.py \
  --input "2021 2급 스포츠지도사 필기시험 A형.pdf" \
  --output "src/data/2021-2nd-written-a.json"
```

핵심 원칙:
- 문제 stem + ①~④ 보기 텍스트 파싱
- 표/그림 보기는 `"[이미지/표 선택지 참조]"`로 두고 `assets` 이미지 연결
- 문항 번호와 과목 순서(10과목 x 20문항)를 최종 검증

## 5. 이미지 검수(수동)
이미지는 사람이 직접 확인합니다.

검수 체크:
- 문항 시작/끝이 잘리지 않았는지
- 표/그림/보기가 실제로 읽히는지
- 중복 세그먼트(예: `*-2.png`)가 불필요한지

검수 후 불필요 이미지 삭제 시:
- JSON의 해당 `assets.path`도 함께 제거
- 남은 `assets`의 `id/order` 재정렬

## 6. 정답 매핑 절차
최종정답 PDF를 기준으로 A/B형 각각 매핑합니다.

원칙:
- 문항 번호 기준 매핑 (과목별 1~20)
- 단일정답: `1 | 2 | 3 | 4`
- 복수정답: 배열 (예: `[1,3]`)
- 표에서 한 칸에 두 줄로 복수 표기된 경우 실제 표기 그대로 배열 반영

매핑 후 검증:
- `null` 답안 0건
- 전체 문항 수와 답안 수 일치
- 복수정답 문항은 타입(`ChoiceNumber[]`) 준수

## 7. 최종 검증 체크리스트
- 과목 10개 여부
- 과목별 문항 20개 여부
- 이미지 경로 존재 여부
- `answer` 타입 준수 여부
- A/B 파일명, `type`, `sourceFile` 일치 여부

## 8. 작업 후 정리
중간 산출물은 삭제합니다.

주요 삭제 대상:
- `.ocrtmp/`
- `scripts/__pycache__/`
- `tmp-*.png`

원본(`public/originals`), 최종 JSON(`src/data`), 최종 문제 이미지(`public/exams`)는 유지합니다.
