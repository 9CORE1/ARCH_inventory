"""형상 검색 실험. 사용: run_embed.py <data> <models> <결과.json> <모델파일> <page|views>"""
import json, sys, time
import cv2, numpy as np
from ocr import MEAN, STD, session


def views(img):
    """테두리·표제란(큰 연결 덩어리)과 글자(작은 덩어리)를 빼고 형상 묶음별로 자른다."""
    g = cv2.medianBlur(cv2.cvtColor(img, cv2.COLOR_BGR2GRAY), 3); H, W = g.shape
    ink = (g < 170).astype(np.uint8)
    n, lab, st, _ = cv2.connectedComponentsWithStats(cv2.dilate(ink, np.ones((3, 3))))
    big = np.maximum(st[:, 2] / W, st[:, 3] / H)
    keep = (big < .8) & (np.maximum(st[:, 2], st[:, 3]) > W * .02); keep[0] = False
    shape = ink * keep[lab]
    k = int(W * .02); m, l2, s2, _ = cv2.connectedComponentsWithStats(cv2.dilate(shape, np.ones((k, k))))
    out = []
    for x, y, w, h, _ in sorted(s2[1:].tolist(), key=lambda s: -s[2] * s[3])[:4]:
        if max(w, h) < W * .06: continue
        c = 255 - shape[y:y + h, x:x + w] * 255; s = max(w, h); sq = np.full((s, s), 255, np.uint8)
        sq[(s - h) // 2:(s - h) // 2 + h, (s - w) // 2:(s - w) // 2 + w] = c
        out.append(cv2.cvtColor(sq, cv2.COLOR_GRAY2BGR))
    return out or [img]


def embedder(path):
    if path.endswith("pixel"):  # AI 없이 축소 이미지만 비교하는 기준선
        def f(im):
            v = cv2.GaussianBlur(cv2.resize(im, (32, 32), interpolation=cv2.INTER_AREA), (0, 0), 1)[:, :, 0].astype(np.float32).ravel()
            return v - v.mean() + 1e-6
        return f
    s = session(path, 2); name = s.get_inputs()[0].name
    def f(im):
        x = (cv2.resize(im, (224, 224), interpolation=cv2.INTER_AREA)[:, :, ::-1].astype(np.float32) / 255 - MEAN) / STD
        o = s.run(None, {name: x.transpose(2, 0, 1)[None].astype(np.float32)})[0]
        return o[0, 0] if o.ndim == 3 else o[0]
    return f


def sim(a, b):
    m = a @ b.T
    return float((m.max(1).mean() + m.max(0).mean()) / 2)


def main(data, models, out, model, mode):
    truth = json.load(open(f"{data}/truth.json")); f = embedder(f"{models}/{model}"); t0 = time.time(); E = {}
    for v in ("clean", "scan"):
        for d in truth:
            img = cv2.imread(f"{data}/{v}/{d['id']}.png")
            e = np.stack([f(p) for p in (views(img) if mode == "views" else [img])])
            E[v, d["id"]] = e / np.linalg.norm(e, axis=1, keepdims=True)
    sec = (time.time() - t0) / len(E); ids = [d["id"] for d in truth]; part = {d["id"]: d["part"] for d in truth}; r = dict(model=model, mode=mode, sec=sec)
    bases = [p[:-1] for p in part.values() if p.endswith("N")]
    r["n_views"] = [len(E["clean", i]) for i in ids]
    for v in ("clean", "scan"):
        S = {(a, b): sim(E[v, a], E["clean", b]) for a in ids for b in ids if a != b}
        ranks, ranks_x = [], []
        for a in ids:
            twin = [b for b in ids if b != a and part[b] == part[a]]
            if not twin: continue
            o = sorted((b for b in ids if b != a), key=lambda b: -S[a, b]); ranks.append(o.index(twin[0]) + 1)
            ranks_x.append([b for b in o if part[b] != part[a] + "N"].index(twin[0]) + 1)
        r[v] = dict(ranks=ranks, ranks_no_nearmiss=ranks_x, sims={f"{a}|{b}": S[a, b] for a, b in S},
                    twin=np.mean([S[f"{p}_A", f"{p}_B"] for p in bases]), near=np.mean([S[f"{p}_A", f"{p}N_A"] for p in bases]))
    json.dump(r, open(out, "w"))


if __name__ == "__main__":
    if len(sys.argv) != 6: sys.exit(__doc__)
    main(*sys.argv[1:])
