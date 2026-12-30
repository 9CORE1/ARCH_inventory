"""브라우저 비교용 입력·기준 출력 저장. 사용: export_tensors.py <도면.png> <models> <출력폴더>"""
import json, sys
from pathlib import Path
import cv2, numpy as np
from ocr import MEAN, STD, Ocr, session

img, models, out = cv2.imread(sys.argv[1]), Path(sys.argv[2]), Path(sys.argv[3]); items = []


class Spy:
    def __init__(self, s, tag): self.s, self.tag = s, tag
    def get_inputs(self): return self.s.get_inputs()
    def run(self, o, feed):
        (name, x), r = next(iter(feed.items())), self.s.run(o, feed); n = len(items)
        x.astype(np.float32).tofile(out / f"{n}.in"); r[0].astype(np.float32).tofile(out / f"{n}.out")
        items.append(dict(tag=self.tag, name=name, dims=x.shape, out=r[0].shape)); return r


e = Ocr(models / "ocr", "korean_PP-OCRv5_mobile_rec"); e.det, e.rec = Spy(e.det, "det"), Spy(e.rec, "rec")
for q in e.detect(img, "1920"): e.read(img, q)
s = session(models / "dinov2s_q8.onnx"); x = (cv2.resize(img, (224, 224)).astype(np.float32) / 255 - MEAN) / STD
Spy(s, "emb").run(None, {s.get_inputs()[0].name: x.transpose(2, 0, 1)[None].astype(np.float32)})
(out / "index.json").write_text(json.dumps(items)); print(len(items), "개 입력 저장")
