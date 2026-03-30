# life-sports-instructor

스포츠지도사 시험 준비를 위한 정적 웹앱(PWA)입니다.  
기출문제 풀이, 결과 분석, 오답노트, 기록 관리 기능을 제공합니다.

## 핵심 기능
- 프로필 생성/선택/이름변경/삭제
- 연도/과목 풀이
  - `연도 그대로` 출제
  - `전체 섞기` 출제(과목당 20문항 랜덤)
- 단일 과목 시작 모드
- 스크롤형 문제 풀이 + 제출 전 미응답 확인
- 제출 후 일괄 채점(전체/과목별 통계)
- `[1,2,3,4]` 문항 채점 제외 + 보정 정답 기능
- 오답노트 누적/재풀이(전체/과목별)
- 기록 누적 조회
- 데이터 내보내기/가져오기(JSON)
- PWA(Manifest + Service Worker)

## 기술 스택
- React 18
- TypeScript
- Vite 5
- localStorage 기반 상태 저장

## 로컬 실행
```bash
npm ci
npm run dev
```

## 빌드
```bash
npm run build
```

## GitHub Pages 배포
- GitHub Actions 워크플로우: `.github/workflows/deploy-pages.yml`
- `main` 브랜치 push 시 자동 배포
- 기본 배포 URL:
  - `https://uyeong.github.io/life-sports-instructor/`

## 주요 경로
- 앱 진입/화면 로직: `src/App.tsx`
- 도메인 규칙: `src/domain/*`
- 데이터 로더: `src/data/index.ts`
- 타입: `src/types/*`
- 저장소 어댑터: `src/lib/storage.ts`
- 스펙 문서: `docs/spec.md`
- 작업 목록: `TODO.md`

## 참고
- 결과 화면에는 해설을 표시하지 않습니다.
- 정답 보정은 `[1,2,3,4]` 문항에 대해서만 지원합니다.
