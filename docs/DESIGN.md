# 도면분석 기반 예지보전 시스템: MVP 상세 설계

> **이전 안입니다.** 현재 계획은 [PLAN.md](PLAN.md)를 따릅니다. 이 문서와 `db/schema.sql`은 사내 서버 방식이 필요할 때 참고합니다.

작성일: 2026-12-29 · 상태: 초안 · 근거 자료: 제조AI 솔루션공모전 발표자료(D&I Drawing AI)

## 1. 가정과 범위

아래는 확정된 사실이 아니라 **설계 가정**이다.

| 항목 | 가정 | 바뀌면 영향받는 곳 |
|---|---|---|
| 기존 AI 자산 | 코드·모델을 사용할 수 없음 | `DrawingAnalyzer` 어댑터 교체 |
| 예지보전 대상 | 도면 속 납품품이 아닌 생산설비 | 3·4절 데이터 모델 |
| 센서·정비이력 | 없음. 모의 데이터 사용 | `sensors.data_source`, 탐지 기준 |
| 목표 | 시연용 MVP | 권한, 이중화, ERP 연계 범위 |

**포함**: 단품도 PDF 분석, 추출값 수정, 동일품 판정, 부품·재고 연결, 설비 1종의 이상 알림, 작업지시.
**제외**: 수명예측(RUL), ERP 실시간 연계, 자동 발주, 손글씨 도면, 3D CAD, 모델 재학습 자동화.

## 2. 시연 시나리오

예시 도번은 발표자료에서 가져왔고, 설비와 수치는 가상이다.

1. 도면 A-1001(커플링 허브)을 올린다. 추출된 치수·재질을 확인하고 확정한다.
2. 후보로 B-2035가 나온다. 차이와 근거를 보고 숙련공이 **동일품**으로 판정한다.
3. C-7789는 형상이 비슷하지만 구멍 지름이 다르다. Hard Rule이 막는다.
4. 냉각수 펌프 P-101의 2X 진동이 상승해 주의 알림이 뜬다. 의심 부품은 커플링 허브다.
5. A-1001 재고는 0개지만 동일품 B-2035가 2개 있다. 이 재고로 작업지시를 만든다.
6. 정비 결과(실제 고장 여부)를 입력하고 알림을 닫는다.

## 3. 구조

```
브라우저 ─ Next.js ─ FastAPI ─┬─ PostgreSQL + pgvector
                              ├─ 도면 저장소(사내 디스크 볼륨)
                              └─ 워커 ─ DrawingAnalyzer / AnomalyDetector
```

- 작업 큐는 `analysis_runs.status`를 `FOR UPDATE SKIP LOCKED`로 가져온다. MVP에는 Redis를 두지 않는다.
- 센서 데이터도 일반 테이블로 시작한다. 데이터가 커지면 TimescaleDB를 검토한다.
- 실행 중 외부 네트워크 호출이 없어야 한다. 모델 가중치와 글꼴은 이미지에 포함한다.

```
apps/web/        Next.js 화면 (기능별 폴더: drawings, reviews, parts, equipment, maintenance)
apps/api/        FastAPI + 워커 (같은 도메인 구분)
db/              schema.sql, tests/
sample-data/     직접 만든 도면, 재고 CSV, 모의 센서 데이터
docker-compose.yml
```

### AI 어댑터

```python
class DrawingAnalyzer(Protocol):
    name: str
    version: str
    def analyze(self, pdf_path: Path) -> AnalysisResult: ...  # regions, features, embedding
```

| 기능 | MVP 후보 | 비고 |
|---|---|---|
| PDF 글자 추출 | pdfplumber, pypdfium2 | 벡터 PDF는 OCR 없이 좌표까지 확보 |
| 스캔 도면 OCR | PaddleOCR | 치수 기호 인식률은 샘플로 측정 후 결정 |
| 영역 검출 | 규칙 + 사람 수정 | 이후 학습 모델로 교체 |
| 형상 임베딩 | DINOv2 ViT-S (384차원) | 도면 검색 성능은 미검증, 샘플로 평가 |

도입 전에 각 라이브러리와 가중치의 라이선스를 확인한다. Ultralytics YOLO와 PyMuPDF는 AGPL 또는 상용 라이선스이므로 기본 구성에서 뺐다.

## 4. 판정 규칙

### 동일품 비교

| 코드 | 조건 | 처리 |
|---|---|---|
| R01 | 재질이 다름 | critical |
| R02 | 구멍 지름·개수·PCD가 다름 | critical |
| R03 | 나사 규격이 다름 | critical |
| R04 | 기준 치수가 다름(단위 통일 후) | critical |
| R05 | 공차·끼워맞춤이 다름 | critical |
| R06 | GD&T·열처리·표면거칠기가 다름 | minor, 사람 확인 |
| R07 | 한쪽 값이 없거나 신뢰도가 낮음 | unknown, 사람 확인 |

판정 순서:

1. critical이 하나라도 있으면 `likely_different`. 유사도와 무관하다.
2. minor 또는 unknown이 있거나 유사도가 기준 미만이면 `needs_review`.
3. 나머지만 `likely_same`.

- **MVP에서는 `likely_same`도 사람이 확정해야 부품으로 묶인다.** 유사도 기준값은 평가 도면으로 정한다.
- A=B, B=C로 묶을 때 A≠C 판정이 이미 있으면 병합을 거부하고 충돌 화면을 띄운다.
- 부품 병합, 도면 이동, 감사로그는 한 트랜잭션으로 처리한다. 병합된 부품은 `merged_into_id`로 남긴다.
- 비교는 확정된 분석끼리만 한다. 추출값이 바뀌면 새 분석을 만들고 다시 비교한다.

### 이상 감지

| 단계 | 방식 | MVP |
|---|---|---|
| threshold | 주의·경보 한계 초과가 연속 N회 | 포함 |
| trend | 정상 구간 대비 이동평균 상승 | 포함 |
| anomaly_model | Isolation Forest 등 | 실제 정상 데이터 확보 후 |
| RUL | 수명예측 | 제외. 고장 이력 필요 |

- 신호와 부품의 연결은 `failure_modes`가 맡는다. AI의 추정이 아니라 전문가가 승인하는 표이다.
- 알림은 "원인"이 아닌 **"의심 부품"**으로 표시한다. 2X 진동은 정렬 불량 외의 원인도 있다.
- 알림에는 측정값, 기준값, 기간, 데이터 출처를 함께 남긴다. 모의 데이터는 화면에 항상 표시한다.

## 5. API

접두사 `/api/v1`. 응답은 `{ success, data?, error?, meta? }` 형식으로 통일한다.

| 메서드·경로 | 역할 | 권한 |
|---|---|---|
| `POST /auth/login`, `POST /auth/logout` | 세션 | - |
| `GET /dashboard/summary` | 현황 집계 | viewer |
| `POST /drawings` | PDF 업로드, 분석 등록(202) | reviewer |
| `GET /drawings`, `GET /drawings/{id}` | 목록·상세 | viewer |
| `GET /drawings/{id}/file` | 원본 열람(감사로그) | viewer |
| `POST /drawings/{id}/runs`, `GET /runs/{id}` | 재분석·진행 상태 | reviewer / viewer |
| `POST /runs/{id}/features` | 값 추가·수정·삭제(새 행으로 기록) | reviewer |
| `POST /runs/{id}/confirm` | 추출값 확정 | reviewer |
| `GET /runs/{id}/candidates?k=10` | 유사 도면 검색 | viewer |
| `POST /comparisons`, `GET /comparisons/{id}` | 비교 실행·결과 | reviewer / viewer |
| `POST /comparisons/{id}/reviews` | 판정. 병합 충돌 시 409 | reviewer |
| `GET /parts`, `GET /parts/{id}` | 부품, 동일 도면, 재고 | viewer |
| `POST /stock/import` | 재고 CSV 검증·반영 | admin |
| `GET /equipment`, `GET /equipment/{id}` | 설비·부품 구성 | viewer |
| `GET /sensors/{id}/readings?from&to` | 센서 추세 | viewer |
| `POST /sensors/{id}/readings` | 측정값 일괄 입력 | admin |
| `GET /alerts`, `PATCH /alerts/{id}` | 알림·상태 변경 | viewer / maintainer |
| `GET /alerts/{id}/parts` | 의심 부품과 동일품 재고 | viewer |
| `POST /work-orders`, `PATCH /work-orders/{id}` | 작업지시·결과 | maintainer |

작업지시에 재고를 지정하면 해당 재고 행을 잠그고 `reserved`를 늘린다. 완료하면 출고, 취소하면 예약을 해제한다.

## 6. 화면

| 경로 | 주요 구성 | 핵심 동작 |
|---|---|---|
| `/` | 검수 대기, 활성 알림, 재고 부족 부품, 최근 판정 | 항목을 누르면 처리 화면으로 이동 |
| `/drawings` | 업로드, 상태·도번·발주처 필터 | 업로드 |
| `/drawings/[id]` | 왼쪽 도면과 영역 표시, 오른쪽 추출값 표 | 값과 도면 위치 상호 강조, 수정, 확정 |
| `/reviews/[id]` | 도면 A/B, 위험도순 차이 목록, 근거 | 동일품·비동일품·보류(사유 필수) |
| `/parts/[id]` | 동일 도면 목록, 묶은 근거, 재고, 사용 설비 | 판정 이력 확인 |
| `/equipment/[id]` | 부품 구성, 센서 추세와 한계선, 알림 | 부품에서 도면으로 이동 |
| `/alerts/[id]` | 근거, 의심 부품, **도번이 다른 동일품 재고** | 작업지시 생성, 오경보 처리 |
| `/work-orders` | 상태별 목록 | 정비 결과 입력 |

- 신뢰도가 낮은 추출값을 목록 위에 둔다.
- 상태는 색과 글자로 함께 표시한다.
- 근거가 없는 종합 점수는 표시하지 않는다.

## 7. 보안

- 업로드: PDF 시그니처, 크기, 페이지 수를 검사하고 저장 이름은 서버가 만든다. 파싱은 시간·메모리 제한이 있는 워커에서 한다.
- 세션: HttpOnly·SameSite 쿠키, CSRF 토큰, 로그인 횟수 제한. 권한은 API에서 검사한다.
- 도면 파일은 정적 경로로 공개하지 않는다. 열람과 판정은 감사로그에 남긴다.
- 사내망이라도 HTTPS를 쓴다. 비밀값은 환경 변수로 넣는다.

## 8. 테스트와 완료 기준

| 구분 | 내용 |
|---|---|
| 단위 | 치수·공차 파서, R01~R07, 이상 감지 |
| 통합 | 업로드→확정, 병합 충돌, 재고 동시 예약, `db/tests/scenario.sql` |
| E2E | 2절 시나리오 전체(Playwright) |

- 커버리지 80% 이상.
- 평가 세트에서 **다른 부품을 `likely_same`으로 낸 건수 0**. 동일품을 놓친 비율은 따로 보고한다.
- 직접 만든 도면의 결과는 시연용이다. 실제 현장 정확도로 제시하지 않는다.
- 네트워크를 끊은 상태에서도 시나리오가 동작한다.

## 9. 구현 순서

1. 뼈대: Docker Compose, DB, 로그인, 샘플 데이터
2. 도면: 업로드, 분석, 수정, 확정
3. 판정: 후보 검색, 비교 규칙, 검수, 부품 병합
4. 연결: 재고 CSV, 설비 구성
5. 예지보전: 모의 센서, 알림, 작업지시
6. 종합 현황, E2E, 오프라인 점검

## 10. 남은 결정

- 기존 D&I 코드·모델의 사용 가능 여부
- 시연에 쓸 실제 도면과 외부 공개 허용 범위
- 실제 적용 시 대상 설비와 센서
