"""PP-OCRv5 ONNX 검출·인식. 이후 브라우저(onnxruntime-web)로 옮길 수 있도록 전후처리를 직접 구현한다."""
import cv2, numpy as np, onnxruntime as ort, yaml

ort.set_default_logger_severity(3)
MEAN, STD = np.array([.485, .456, .406], np.float32), np.array([.229, .224, .225], np.float32)


def session(path, threads=2):
    o = ort.SessionOptions(); o.intra_op_num_threads = threads
    return ort.InferenceSession(str(path), o, providers=["CPUExecutionProvider"])


class Ocr:
    def __init__(self, folder, rec):
        self.det = session(f"{folder}/PP-OCRv5_mobile_det.onnx")
        self.rec = session(f"{folder}/{rec}.onnx")
        cfg = yaml.safe_load(open(f"{folder}/{rec}.yml", encoding="utf8"))
        self.chars = [""] + [str(c) for c in cfg["PostProcess"]["character_dict"]] + [" "]

    def _detect(self, img, scale):
        h, w = img.shape[:2]
        nw, nh = (max(32, round(v * scale / 32) * 32) for v in (w, h))
        x = (cv2.resize(img, (nw, nh), interpolation=cv2.INTER_AREA).astype(np.float32) / 255 - MEAN) / STD
        prob = self.det.run(None, {self.det.get_inputs()[0].name: x.transpose(2, 0, 1)[None]})[0][0, 0]
        cs, _ = cv2.findContours((prob > .3).astype(np.uint8), cv2.RETR_LIST, cv2.CHAIN_APPROX_SIMPLE)
        quads = []
        for c in cs:
            (cx, cy), (bw, bh), ang = cv2.minAreaRect(c)
            if min(bw, bh) < 3: continue
            mask = np.zeros(prob.shape, np.uint8); cv2.drawContours(mask, [c], -1, 1, -1)
            if prob[mask > 0].mean() < .6: continue
            d = bw * bh * 1.5 / (2 * (bw + bh))
            quads.append(cv2.boxPoints(((cx, cy), (bw + 2 * d, bh + 2 * d), ang)) * [w / nw, h / nh])
        return quads

    def detect(self, img, mode):
        """mode: 숫자면 긴 변을 그 픽셀로 축소, 'tile'이면 원본 해상도로 나눠서 검출."""
        if mode != "tile": return self._detect(img, min(1, int(mode) / max(img.shape[:2])))
        size, step, (h, w), out = 1280, 1080, img.shape[:2], []
        for y in range(0, max(1, h - size + step), step):
            for x in range(0, max(1, w - size + step), step):
                t = img[y:y + size, x:x + size]
                for q in self._detect(t, 1):
                    lo, hi = q.min(0), q.max(0); th, tw = t.shape[:2]
                    cut = (lo[0] < 3 and x > 0) or (lo[1] < 3 and y > 0) or (hi[0] > tw - 3 and x + tw < w) or (hi[1] > th - 3 and y + th < h)
                    if not cut: out.append(q + [x, y])
        return dedupe(out)

    def read(self, img, quad):
        c = quad[np.argsort(quad.sum(1))]; tl, br = c[0], c[-1]
        tr, bl = sorted(c[1:3], key=lambda p: p[1] - p[0])
        w, h = (int(max(np.linalg.norm(a - b), np.linalg.norm(d - e))) for a, b, d, e in ((tr, tl, br, bl), (bl, tl, br, tr)))
        if min(w, h) < 4: return "", 0.
        m = cv2.getPerspectiveTransform(np.float32([tl, tr, br, bl]), np.float32([[0, 0], [w, 0], [w, h], [0, h]]))
        crop = cv2.warpPerspective(img, m, (w, h), flags=cv2.INTER_CUBIC, borderMode=cv2.BORDER_REPLICATE)
        if h > 1.5 * w: crop = cv2.rotate(crop, cv2.ROTATE_90_CLOCKWISE)
        nw = max(48, int(np.ceil(48 * crop.shape[1] / crop.shape[0])))
        x = cv2.resize(crop, (nw, 48)).astype(np.float32) / 127.5 - 1
        p = self.rec.run(None, {self.rec.get_inputs()[0].name: x.transpose(2, 0, 1)[None]})[0][0]
        if p.shape[1] != len(self.chars): raise ValueError(f"사전 크기 불일치 {p.shape[1]} != {len(self.chars)}")
        idx = p.argmax(1); keep = (idx > 0) & np.r_[True, idx[1:] != idx[:-1]]
        return "".join(self.chars[i] for i in idx[keep]), float(p.max(1)[keep].mean()) if keep.any() else 0.


def dedupe(quads):
    boxes = [np.r_[q.min(0), q.max(0)] for q in quads]; out = []
    for i in sorted(range(len(quads)), key=lambda i: -np.prod(boxes[i][2:] - boxes[i][:2])):
        a = boxes[i]
        def covered(j):
            b = boxes[j]; iw = np.minimum(a[2:], b[2:]) - np.maximum(a[:2], b[:2])
            return (iw > 0).all() and iw.prod() / (a[2:] - a[:2]).prod() > .6
        if not any(covered(j) for j in out): out.append(i)
    return [quads[i] for i in out]
