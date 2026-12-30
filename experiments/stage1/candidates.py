"""형상 유사도 + OCR 추출값으로 후보를 고르고 중요 차이를 찾는다. 정답 위치·종류는 쓰지 않는다.
사용: candidates.py <data> <ocr.json> <emb.json> <clean|scan>"""
import json, re, sys
from summarize import fix

GRADE = re.compile(r"^(S\d\dC|SCM\d{3}|SUS\d{3}L?|SS\d{3}|AL\d{4}|GC\d{3}|SKD\d+)$")


def extract(texts):
    f = dict(hole=set(), thread=set(), material=set(), dim=set())
    for t in texts:
        s = fix(t, "dimension")
        if m := re.fullmatch(r"(\d+)[-xX]Ø(\d+(?:\.\d+)?)", s): f["hole"].add((m[1], m[2]))
        elif m := re.fullmatch(r"M(\d+)[xX](\d+(?:\.\d+)?)", s): f["thread"].add(m.groups())
        elif GRADE.match(s): f["material"].add(s)
        elif re.match(r"^(Ø|t|P\.?C\.?D\.?)?\d", s): f["dim"].add(s.replace(".C.D", "CD"))
    return f


def value_sim(a, b):
    A, B = ({(k, v) for k in f for v in f[k]} for f in (a, b))
    return len(A & B) / max(1, len(A | B))


def critical(a, b):
    """(다른 항목, 한쪽이라도 못 읽은 항목)"""
    diff = [k for k in ("hole", "thread", "material") if a[k] and b[k] and a[k] != b[k]]
    return diff, [k for k in ("hole", "thread", "material") if bool(a[k]) != bool(b[k])]


def main(data, ocr, emb, variant):
    part = {d["id"]: d["part"] for d in json.load(open(f"{data}/truth.json"))}; ids = list(part)
    F = {i: extract(t) for i, t in json.load(open(ocr))[0]["all"].items()}; S = json.load(open(emb))[variant]["sims"]
    score = dict(shape=lambda a, b: S[f"{a}|{b}"], value=lambda a, b: value_sim(F[a], F[b]),
                 both=lambda a, b: value_sim(F[a], F[b]) + .5 * S[f"{a}|{b}"], both_rule=lambda a, b: value_sim(F[a], F[b]) + .5 * S[f"{a}|{b}"] - bool(critical(F[a], F[b])[0]))
    for n, f in score.items():
        r = []
        for a in ids:
            tw = [b for b in ids if b != a and part[a] == part[b]]
            if tw: r.append(sorted((b for b in ids if b != a), key=lambda b: -f(a, b)).index(tw[0]) + 1)
        print(f"  {n:10s} Top1/3/5 = {'/'.join(str(sum(x <= k for x in r)) for k in (1, 3, 5))} / {len(r)}")
    pairs = [(a, b) for i, a in enumerate(ids) for b in ids[i + 1:]]
    same = [p for p in pairs if part[p[0]] == part[p[1]]]; near = [p for p in pairs if part[p[1]] == part[p[0]] + "N"]
    for n, ps in (("동일품 쌍", same), ("가짜 쌍", near)):
        c = [critical(F[a], F[b]) for a, b in ps]
        print(f"  {n}: {len(ps)}개 중 중요 차이 경고 {sum(bool(d) for d, _ in c)}, 미판독 {sum(not d and bool(u) for d, u in c)}, 문제없음 {sum(not d and not u for d, u in c)}", [(p, x) for p, x in zip(ps, c) if any(x)][:12] if n == "동일품 쌍" else "")


if __name__ == "__main__":
    if len(sys.argv) != 5: sys.exit(__doc__)
    main(*sys.argv[1:])
