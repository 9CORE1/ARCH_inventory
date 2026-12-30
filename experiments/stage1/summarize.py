"""결과 요약. 사용: summarize.py <결과폴더>"""
import glob, json, re, sys
from collections import Counter
from run_ocr import norm


def fix(s, kind):
    """치수 표기 규칙: 정수는 0으로 시작하지 않으므로 맨 앞 0은 Ø를 잘못 읽은 것으로 본다."""
    s = norm(s)
    if kind in ("dimension", "hole", "thread"): s = re.sub(r"^[,._'`]+|[,_'`]+$", "", s)  # 치수선 끝이 쉼표로 읽힌 것
    if kind in ("dimension", "hole", "thread"): s = re.sub(r"(?<![\d.])[0OQ](?=[1-9])", "Ø", s)
    return re.sub(r"(?<=[\dC+\-])O|O(?=\.\d)", "0", s) if kind != "title" else s


def rate(rows, f): return sum(map(f, rows)) / len(rows) if rows else float("nan")


def main(folder):
    print("변형 방식 모델 | 검출 원문일치 규칙보정 | 치수 구멍 나사 표제란 주석 | 세로글자 | 추가검출 | 검출s 인식s")
    for p in sorted(glob.glob(f"{folder}/ocr_*.json")):
        for a in json.load(open(p)):
            R = a["rows"]; g = lambda r: fix(r["pred"], r["kind"]) == fix(r["truth"], r["kind"])
            k = " ".join(f"{rate([r for r in R if r['kind'] == q], g):.2f}" for q in ("dimension", "hole", "thread", "title", "note"))
            print(a["variant"], a["mode"], a["rec"].split("_")[0], f"| {rate(R, lambda r: r['found']):.3f} {rate(R, lambda r: r['ok']):.3f} {rate(R, g):.3f} | {k} | {rate([r for r in R if r['rot']], g):.2f} | {a['extra']} | {a['det_s'] / a.get('n', 20):.2f} {a['rec_s'] / a.get('n', 20):.2f}")
            if a["rec"].startswith("korean"):
                bad = [r for r in R if not g(r)]; conf = [r for r in bad if r["conf"] > .9]
                print("   신뢰도 0.9 초과 오답:", len(conf), Counter((r["truth"], r["pred"]) for r in bad if r["found"]).most_common(7))
    print("\n형상 검색: 모델 방식 | 정상본 Top1/3/5 | 스캔본 Top1/3/5 | 동일품·유사오답 유사도(정상본) | 초/장")
    for p in sorted(glob.glob(f"{folder}/emb_*.json")):
        r = json.load(open(p)); top = lambda v: "/".join(str(sum(x <= k for x in r[v]["ranks"])) for k in (1, 3, 5))
        print(r["model"], r["mode"], "|", top("clean"), "|", top("scan"), f"(/{len(r['clean']['ranks'])}) | {r['clean']['twin']:.3f} {r['clean']['near']:.3f} | {r['sec']:.2f}")
    if not glob.glob(f"{folder}/filetype.json"): return
    f = json.load(open(f"{folder}/filetype.json")); print("\nPDF 종류:", Counter(map(tuple, f["types"]))); print("글자 직접 추출:", f["text"]["ok"], "/", f["text"]["total"], f["text"]["bad"][:5])


if __name__ == "__main__": main(sys.argv[1])
