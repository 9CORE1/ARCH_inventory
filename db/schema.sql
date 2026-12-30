-- 도면분석 + 예지보전 MVP 스키마 (PostgreSQL 16 + pgvector)
CREATE EXTENSION IF NOT EXISTS vector;

CREATE TABLE users (
  id            bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  login_id      text NOT NULL UNIQUE,
  display_name  text NOT NULL,
  password_hash text NOT NULL,
  role          text NOT NULL CHECK (role IN ('viewer','reviewer','maintainer','admin')),
  created_at    timestamptz NOT NULL DEFAULT now()
);

-- 1. 도면 분석 ---------------------------------------------------------------
CREATE TABLE drawings (
  id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  drawing_no  text,                       -- 추출 전에는 NULL
  revision    text NOT NULL DEFAULT '',
  title       text,
  issuer      text,                       -- 발주처/협력사
  file_path   text NOT NULL,
  file_sha256 char(64) NOT NULL UNIQUE,   -- 동일 파일 중복 업로드 차단
  is_sample   boolean NOT NULL DEFAULT false,
  uploaded_by bigint REFERENCES users(id),
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX drawings_no_idx ON drawings (drawing_no, revision);

CREATE TABLE analysis_runs (
  id             bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  drawing_id     bigint NOT NULL REFERENCES drawings(id),
  engine         text NOT NULL,
  engine_version text NOT NULL,
  status         text NOT NULL DEFAULT 'queued'
                 CHECK (status IN ('queued','running','needs_review','confirmed','failed')),
  error_message  text,
  raw_result     jsonb,                   -- 모델 원본 출력(재현용, 수정 금지)
  embedding      vector(384),
  confirmed_by   bigint REFERENCES users(id),
  confirmed_at   timestamptz,
  created_at     timestamptz NOT NULL DEFAULT now(),
  CHECK (status <> 'confirmed' OR (confirmed_by IS NOT NULL AND confirmed_at IS NOT NULL))
);
CREATE INDEX analysis_runs_drawing_idx ON analysis_runs (drawing_id, created_at DESC);

CREATE TABLE regions (
  id         bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  run_id     bigint NOT NULL REFERENCES analysis_runs(id) ON DELETE CASCADE,
  kind       text NOT NULL CHECK (kind IN ('view','title_block','note','parts_list')),
  page_no    int NOT NULL CHECK (page_no > 0),
  bbox       real[] NOT NULL CHECK (cardinality(bbox) = 4), -- 0~1 정규화 [x0,y0,x1,y1]
  confidence real CHECK (confidence BETWEEN 0 AND 1)
);

CREATE TABLE features (
  id           bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  run_id       bigint NOT NULL REFERENCES analysis_runs(id) ON DELETE CASCADE,
  region_id    bigint REFERENCES regions(id) ON DELETE SET NULL,
  kind         text NOT NULL CHECK (kind IN
               ('dimension','hole','thread','roughness','gdt','material','heat_treatment','note')),
  label        text,
  raw_text     text NOT NULL,
  nominal      numeric,
  tol_upper    numeric,
  tol_lower    numeric,
  quantity     int CHECK (quantity > 0),
  unit         text,
  attributes   jsonb NOT NULL DEFAULT '{}',
  page_no      int NOT NULL DEFAULT 1,
  bbox         real[] CHECK (bbox IS NULL OR cardinality(bbox) = 4),
  confidence   real CHECK (confidence BETWEEN 0 AND 1),
  source       text NOT NULL CHECK (source IN ('ai','human')),
  replaces_id  bigint UNIQUE REFERENCES features(id) ON DELETE CASCADE, -- 수정 시 새 행 추가
  is_deleted   boolean NOT NULL DEFAULT false,
  created_by   bigint REFERENCES users(id),
  CHECK (tol_upper IS NULL OR tol_lower IS NULL OR tol_upper >= tol_lower),
  CHECK (source <> 'human' OR created_by IS NOT NULL)
);
CREATE INDEX features_run_idx ON features (run_id, kind);

-- 사람의 수정이 반영된 현재 값
CREATE VIEW current_features AS
SELECT f.* FROM features f
WHERE NOT f.is_deleted
  AND NOT EXISTS (SELECT 1 FROM features n WHERE n.replaces_id = f.id);

-- 2. 동일품 판정 -------------------------------------------------------------
CREATE TABLE comparisons (
  id           bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  run_a_id     bigint NOT NULL REFERENCES analysis_runs(id),
  run_b_id     bigint NOT NULL REFERENCES analysis_runs(id),
  rule_version text NOT NULL,
  similarity   real NOT NULL CHECK (similarity BETWEEN 0 AND 1),
  ai_verdict   text NOT NULL CHECK (ai_verdict IN ('likely_same','needs_review','likely_different')),
  created_at   timestamptz NOT NULL DEFAULT now(),
  CHECK (run_a_id < run_b_id),
  UNIQUE (run_a_id, run_b_id, rule_version)
);

CREATE TABLE comparison_items (
  id            bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  comparison_id bigint NOT NULL REFERENCES comparisons(id) ON DELETE CASCADE,
  feature_a_id  bigint REFERENCES features(id),
  feature_b_id  bigint REFERENCES features(id),
  result        text NOT NULL CHECK (result IN ('match','changed','only_a','only_b','unknown')),
  severity      text NOT NULL CHECK (severity IN ('info','minor','critical')),
  rule_code     text,
  explanation   text NOT NULL,
  CHECK (feature_a_id IS NOT NULL OR feature_b_id IS NOT NULL OR result = 'unknown')
);
CREATE INDEX comparison_items_idx ON comparison_items (comparison_id, severity);

CREATE TABLE reviews (   -- 추가 전용. 최신 행이 유효한 판정
  id            bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  comparison_id bigint NOT NULL REFERENCES comparisons(id),
  decision      text NOT NULL CHECK (decision IN ('same','different','hold')),
  reason        text NOT NULL CHECK (length(trim(reason)) > 0),
  reviewer_id   bigint NOT NULL REFERENCES users(id),
  created_at    timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX reviews_comparison_idx ON reviews (comparison_id, id DESC);

-- 3. 부품 Master / 재고 / 설비 -----------------------------------------------
CREATE TABLE parts (
  id             bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  part_code      text NOT NULL UNIQUE,
  name           text NOT NULL,
  lead_time_days int CHECK (lead_time_days >= 0),
  merged_into_id bigint REFERENCES parts(id),  -- 병합된 부품은 삭제하지 않음
  CHECK (merged_into_id IS NULL OR merged_into_id <> id)
);

CREATE TABLE part_drawings (
  drawing_id bigint PRIMARY KEY REFERENCES drawings(id),  -- 도면 1장은 부품 1개에만 소속
  part_id    bigint NOT NULL REFERENCES parts(id),
  review_id  bigint REFERENCES reviews(id),               -- 묶은 근거(최초 도면은 NULL)
  linked_by  bigint NOT NULL REFERENCES users(id),
  linked_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX part_drawings_part_idx ON part_drawings (part_id);

CREATE TABLE stock_items (   -- ERP 품목은 도번 단위로 흩어져 있으므로 도면에 연결
  id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  erp_code    text NOT NULL,
  drawing_id  bigint NOT NULL REFERENCES drawings(id),
  location    text NOT NULL,
  on_hand     int NOT NULL CHECK (on_hand >= 0),
  reserved    int NOT NULL DEFAULT 0 CHECK (reserved >= 0),
  imported_at timestamptz NOT NULL DEFAULT now(),
  CHECK (reserved <= on_hand),
  UNIQUE (erp_code, location)
);

CREATE TABLE equipment (
  id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  asset_code  text NOT NULL UNIQUE,
  name        text NOT NULL,
  location    text,
  criticality int NOT NULL CHECK (criticality BETWEEN 1 AND 5),
  rated_rpm   numeric CHECK (rated_rpm > 0)
);

CREATE TABLE equipment_parts (
  id           bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  equipment_id bigint NOT NULL REFERENCES equipment(id),
  part_id      bigint NOT NULL REFERENCES parts(id),
  position     text NOT NULL,
  quantity     int NOT NULL DEFAULT 1 CHECK (quantity > 0),
  UNIQUE (equipment_id, position)
);

-- 4. 예지보전 ----------------------------------------------------------------
CREATE TABLE failure_modes (   -- 신호 패턴 → 의심 부품 연결. 초기값은 전문가가 승인
  id                bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  equipment_part_id bigint NOT NULL REFERENCES equipment_parts(id),
  name              text NOT NULL,
  signal_pattern    text NOT NULL,
  recommended_check text NOT NULL,
  approved_by       bigint REFERENCES users(id),
  UNIQUE (equipment_part_id, name)
);

CREATE TABLE sensors (
  id           bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  equipment_id bigint NOT NULL REFERENCES equipment(id),
  code         text NOT NULL UNIQUE,
  metric       text NOT NULL,
  unit         text NOT NULL,
  warn_limit   double precision,
  alarm_limit  double precision,
  data_source  text NOT NULL CHECK (data_source IN ('simulated','public_dataset','field')),
  CHECK (warn_limit IS NULL OR alarm_limit IS NULL OR alarm_limit > warn_limit)
);

CREATE TABLE sensor_readings (
  sensor_id   bigint NOT NULL REFERENCES sensors(id),
  measured_at timestamptz NOT NULL,
  value       double precision NOT NULL,
  PRIMARY KEY (sensor_id, measured_at)
);

CREATE TABLE alerts (
  id              bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  equipment_id    bigint NOT NULL REFERENCES equipment(id),
  sensor_id       bigint NOT NULL REFERENCES sensors(id),
  failure_mode_id bigint REFERENCES failure_modes(id),
  level           text NOT NULL CHECK (level IN ('warning','alarm')),
  detector        text NOT NULL CHECK (detector IN ('threshold','trend','anomaly_model')),
  evidence        jsonb NOT NULL,
  status          text NOT NULL DEFAULT 'open'
                  CHECK (status IN ('open','acknowledged','resolved','false_alarm')),
  opened_at       timestamptz NOT NULL DEFAULT now(),
  closed_at       timestamptz
);
-- 같은 원인의 알림이 반복 생성되는 것을 방지
CREATE UNIQUE INDEX alerts_one_active_idx ON alerts (sensor_id, detector)
  WHERE status IN ('open','acknowledged');

CREATE TABLE work_orders (
  id             bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  alert_id       bigint REFERENCES alerts(id),
  equipment_id   bigint NOT NULL REFERENCES equipment(id),
  part_id        bigint REFERENCES parts(id),
  stock_item_id  bigint REFERENCES stock_items(id),
  status         text NOT NULL DEFAULT 'planned'
                 CHECK (status IN ('planned','in_progress','done','cancelled')),
  due_date       date,
  actual_finding text,       -- 실제 고장 여부: 향후 모델 학습의 정답 데이터
  was_real_fault boolean,
  assigned_to    bigint REFERENCES users(id),
  created_at     timestamptz NOT NULL DEFAULT now(),
  completed_at   timestamptz,
  CHECK (status <> 'done' OR (actual_finding IS NOT NULL
         AND was_real_fault IS NOT NULL AND completed_at IS NOT NULL))
);

CREATE TABLE audit_logs (
  id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id     bigint REFERENCES users(id),
  action      text NOT NULL,
  target_type text NOT NULL,
  target_id   bigint,
  detail      jsonb NOT NULL DEFAULT '{}',
  created_at  timestamptz NOT NULL DEFAULT now()
);

-- 부품별 가용 재고: 도번이 달라도 동일품이면 함께 조회
CREATE VIEW part_available_stock AS
SELECT pd.part_id, d.id AS drawing_id, d.drawing_no, s.id AS stock_item_id,
       s.erp_code, s.location, s.on_hand - s.reserved AS available
FROM part_drawings pd
JOIN drawings d ON d.id = pd.drawing_id
JOIN stock_items s ON s.drawing_id = d.id;
