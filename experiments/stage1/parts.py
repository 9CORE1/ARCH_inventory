"""가상 부품 정의. 실제 도면·업체와 무관한 시험용 데이터."""

BASE = {
    "P01": dict(kind="flange", name=("플랜지 허브", "FLANGE HUB"), od=120, hub=70, bore=40, length=80, thick=14, n=6, hole=14, pcd=95, bore_tol="H7", material="S45C", thread=None),
    "P02": dict(kind="flange", name=("커플링 허브", "COUPLING HUB"), od=160, hub=90, bore=55, length=95, thick=20, n=8, hole=10, pcd=130, bore_tol="+0.03 0", material="SCM440", thread=None),
    "P03": dict(kind="flange", name=("베어링 커버", "BEARING COVER"), od=100, hub=60, bore=25, length=30, thick=12, n=4, hole=9, pcd=82, bore_tol="H8", material="AL6061", thread=None),
    "P04": dict(kind="shaft", name=("구동축", "DRIVE SHAFT"), seg=[(30, 40), (45, 90), (35, 50)], thread="M20x1.5", tol="h6", material="SCM440"),
    "P05": dict(kind="shaft", name=("배관 커플링", "PIPE COUPLING"), seg=[(20, 14), (28, 26), (23, 20)], thread="M23x1.5", tol="+0.1 0", material="SUS316L"),
    "P06": dict(kind="shaft", name=("아이들러 축", "IDLER SHAFT"), seg=[(25, 30), (25, 30), (40, 12), (30, 60)], thread="M16x2", tol="h7", material="S45C"),
    "P07": dict(kind="plate", name=("고정 브래킷", "FIX BRACKET"), w=150, h=90, thick=10, nx=2, ny=2, hole=11, slot=None, material="SS400", tol="±0.1"),
    "P08": dict(kind="plate", name=("센서 플레이트", "SENSOR PLATE"), w=110, h=110, thick=6, nx=3, ny=3, hole=7, slot=(40, 12), material="AL5052", tol="±0.05"),
}

# 형상은 거의 같지만 제조상 다른 부품(Hard Rule이 잡아야 하는 대상)
NEAR_MISS = {
    "P01N": {**BASE["P01"], "hole": 12},
    "P02N": {**BASE["P02"], "n": 6},
    "P04N": {**BASE["P04"], "thread": "M20x2.5"},
    "P07N": {**BASE["P07"], "material": "SUS304", "hole": 9},
}


def catalog():
    """(부품ID, 양식, 도번, 사양) 목록. 같은 부품을 A/B 양식으로 각각 그린다."""
    rows = []
    for i, (pid, spec) in enumerate(BASE.items(), 1):
        rows.append((pid, "A", f"A-{1000 + i * 7}", spec))
        rows.append((pid, "B", f"BH3{i:02d}581{i * 13:03d}", spec))
    for i, (pid, spec) in enumerate(NEAR_MISS.items(), 1):
        rows.append((pid, "A", f"C-{7700 + i * 9}", spec))
    return rows


# 규칙을 만들 때 보지 않은 검증용 부품
HOLDOUT = {
    "H01": dict(kind="flange", name=("펌프 커버", "PUMP COVER"), od=210, hub=105, bore=62, length=66, thick=18, n=12, hole=13, pcd=176, bore_tol="G7", material="GC250", thread=None),
    "H02": dict(kind="shaft", name=("스핀들", "SPINDLE"), seg=[(17, 22), (32, 75), (26, 33), (19, 28)], thread="M12x1.25", tol="k6", material="SKD11"),
    "H03": dict(kind="plate", name=("모터 베이스", "MOTOR BASE"), w=240, h=135, thick=16, nx=3, ny=2, hole=18, slot=None, material="SS275", tol="±0.2"),
    "H04": dict(kind="flange", name=("스페이서 링", "SPACER RING"), od=88, hub=58, bore=36, length=27, thick=9, n=3, hole=5, pcd=73, bore_tol="+0.05 0", material="SUS303", thread=None),
}
HOLDOUT_NEAR = {
    "H01N": {**HOLDOUT["H01"], "hole": 11},
    "H02N": {**HOLDOUT["H02"], "thread": "M12x1.75"},
    "H03N": {**HOLDOUT["H03"], "material": "SUS316"},
    "H04N": {**HOLDOUT["H04"], "n": 4},
}


def holdout_catalog():
    rows = []
    for i, (pid, spec) in enumerate(HOLDOUT.items(), 1):
        rows += [(pid, "A", f"DK-{4200 + i * 31}", spec), (pid, "B", f"NV7{i * 219:04d}65", spec)]
    return rows + [(pid, "A", f"EX-{860 + i * 17}", spec) for i, (pid, spec) in enumerate(HOLDOUT_NEAR.items(), 1)]
