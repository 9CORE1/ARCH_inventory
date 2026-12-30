-- 시연 시나리오 검증: 알림 → 의심 부품 → 도번이 다른 동일품 재고. 마지막에 전부 롤백.
\set ON_ERROR_STOP on
BEGIN;
INSERT INTO users(login_id,display_name,password_hash,role) VALUES ('t','검수자','x','reviewer');
INSERT INTO drawings(drawing_no,file_path,file_sha256,is_sample) VALUES
 ('A-1001','a.pdf',repeat('a',64),true),('B-2035','b.pdf',repeat('b',64),true),('C-7789','c.pdf',repeat('c',64),true);
INSERT INTO analysis_runs(drawing_id,engine,engine_version) SELECT id,'test','0' FROM drawings ORDER BY id;
INSERT INTO features(run_id,kind,raw_text,nominal,source) VALUES (1,'hole','Ø10',10,'ai');
INSERT INTO features(run_id,kind,raw_text,nominal,source,replaces_id,created_by) VALUES (1,'hole','Ø12',12,'human',1,1);
INSERT INTO comparisons(run_a_id,run_b_id,rule_version,similarity,ai_verdict) VALUES (1,2,'v1',.97,'needs_review');
INSERT INTO reviews(comparison_id,decision,reason,reviewer_id) VALUES (1,'same','치수·재질 일치',1);
INSERT INTO parts(part_code,name) VALUES ('P-0001','커플링 허브');
INSERT INTO part_drawings(drawing_id,part_id,review_id,linked_by) VALUES (1,1,NULL,1),(2,1,1,1);
INSERT INTO stock_items(erp_code,drawing_id,location,on_hand,reserved) VALUES
 ('E-A',1,'W1',0,0),('E-B',2,'W2',3,1),('E-C',3,'W1',9,0);
INSERT INTO equipment(asset_code,name,criticality) VALUES ('P-101','냉각수 펌프',4);
INSERT INTO equipment_parts(equipment_id,part_id,position) VALUES (1,1,'구동측 커플링');
INSERT INTO failure_modes(equipment_part_id,name,signal_pattern,recommended_check) VALUES (1,'커플링 마모·정렬 불량','2X 증가','정렬 측정');
INSERT INTO sensors(equipment_id,code,metric,unit,warn_limit,alarm_limit,data_source) VALUES (1,'P101-V2X','vibration_2x','mm/s',2,4,'simulated');
INSERT INTO alerts(equipment_id,sensor_id,failure_mode_id,level,detector,evidence) VALUES (1,1,1,'warning','trend','{}');
DO $$
DECLARE r record; ok boolean;
BEGIN
  SELECT count(*) n, min(nominal) v INTO r FROM current_features WHERE run_id=1;
  ASSERT r.n=1 AND r.v=12, '사람 수정값이 현재 값이어야 함';
  SELECT count(*) n, min(v.drawing_no) d, min(v.available) q INTO r
    FROM alerts a JOIN failure_modes f ON f.id=a.failure_mode_id
    JOIN equipment_parts ep ON ep.id=f.equipment_part_id
    JOIN part_available_stock v ON v.part_id=ep.part_id AND v.available>0;
  ASSERT r.n=1 AND r.d='B-2035' AND r.q=2, '동일품 재고 조회 실패';
  ok:=false; BEGIN INSERT INTO part_drawings VALUES (2,1,NULL,1,now()); EXCEPTION WHEN unique_violation THEN ok:=true; END;
  ASSERT ok, '도면 중복 소속이 차단되어야 함';
  ok:=false; BEGIN INSERT INTO alerts(equipment_id,sensor_id,level,detector,evidence) VALUES (1,1,'alarm','trend','{}'); EXCEPTION WHEN unique_violation THEN ok:=true; END;
  ASSERT ok, '활성 알림 중복이 차단되어야 함';
  ok:=false; BEGIN INSERT INTO work_orders(equipment_id,status) VALUES (1,'done'); EXCEPTION WHEN check_violation THEN ok:=true; END;
  ASSERT ok, '정비 결과 없는 완료가 차단되어야 함';
  RAISE NOTICE 'SCENARIO OK';
END $$;
ROLLBACK;
