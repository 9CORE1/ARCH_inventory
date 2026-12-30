"""사용: run_ocr.py <data> <models/ocr> <결과.json> <변형> <검출방식> <인식모델>[,<인식모델>]"""
import json, re, sys, time
import cv2, numpy as np
from ocr import Ocr


def norm(s): return re.sub(r"[øΦφ⌀∅]", "Ø", re.sub(r"[\s]", "", s).replace("×", "x").replace("–", "-").replace("：", ":"))


def to_page(quads, shape, skew):
    """기울인 스캔은 정답 좌표계로 되돌려 채점한다(인식에는 쓰지 않음)."""
    h, w = shape[:2]
    m = cv2.invertAffineTransform(cv2.getRotationMatrix2D((w / 2, h / 2), 1.2, 1)) if skew else np.eye(2, 3)
    return [(q @ m[:, :2].T + m[:, 2]) / [w, h] for q in quads]


def score(truth, quads, texts):
    used, rows = set(), []
    cs = [q.mean(0) for q in quads]
    for t in truth:
        x0, y0, x1, y1 = t["bbox"]; px, py = .0015, .002
        hit = [i for i, c in enumerate(cs) if x0 - px <= c[0] <= x1 + px and y0 - py <= c[1] <= y1 + py]
        hit.sort(key=lambda i: -cs[i][1] if t["rot"] else cs[i][0]); used |= set(hit)
        pred = "".join(texts[i][0] for i in hit)
        rows.append(dict(kind=t["kind"], field=t["field"], rot=t["rot"], truth=t["text"], pred=pred, found=bool(hit),
                         ok=norm(pred) == norm(t["text"]), conf=min((texts[i][1] for i in hit), default=0)))
    return rows, len(quads) - len(used)


def main(data, models, out, variant, mode, recs):
    truth = json.load(open(f"{data}/truth.json")); res = {}
    engines = {r: Ocr(models, r) for r in recs.split(",")}; first = next(iter(engines.values()))
    for r in engines: res[r] = dict(variant=variant, mode=mode, rec=r, rows=[], all={}, n=len(truth), extra=0, det_s=0, rec_s=0)
    for d in truth:
        img = cv2.imread(f"{data}/{variant}/{d['id']}.png")
        t0 = time.time(); quads = first.detect(img, mode); dt = time.time() - t0
        page = to_page(quads, img.shape, variant == "scan")
        for r, e in engines.items():
            t0 = time.time(); texts = [e.read(img, q) for q in quads]
            rows, extra = score(d["texts"], page, texts); a = res[r]
            a["rows"] += [dict(id=d["id"], **x) for x in rows]; a["extra"] += extra; a["all"][d["id"]] = [x[0] for x in texts]; a["det_s"] += dt; a["rec_s"] += time.time() - t0
    json.dump(list(res.values()), open(out, "w"), ensure_ascii=False)


if __name__ == "__main__":
    if len(sys.argv) != 7: sys.exit(__doc__)
    main(*sys.argv[1:])
