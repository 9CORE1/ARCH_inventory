"""샘플 도면 PDF, 이미지 변형, 정답(truth.json)을 만든다.  사용: make_samples.py <출력폴더> <글꼴.ttf> [holdout]"""
import json, sys
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path
import cv2, numpy as np, pypdfium2 as pdfium
from drawings import draw
from parts import catalog, holdout_catalog
from sheet import Sheet

PX = 3509  # 자료 7쪽의 전문 솔루션 입력 폭


def render(pdf, width):
    doc = pdfium.PdfDocument(str(pdf)); page = doc[0]
    return page.render(scale=width / page.get_width()).to_numpy()[:, :, :3].copy()


def scan(img, seed):
    """복합기 스캔 흉내: 1.2도 기울기, 흐림, 잡음, JPEG 손실."""
    h, w = img.shape[:2]
    out = cv2.warpAffine(img, cv2.getRotationMatrix2D((w / 2, h / 2), 1.2, 1), (w, h), borderValue=(255,) * 3)
    noise = np.random.default_rng(seed).normal(0, 14, (h, w, 1))
    out = np.clip(cv2.GaussianBlur(out, (0, 0), 1.0) * .92 + noise, 0, 255).astype(np.uint8)
    return cv2.imdecode(cv2.imencode(".jpg", out, [cv2.IMWRITE_JPEG_QUALITY, 55])[1], 1)


def build(job):
    i, (pid, style, no, spec), out, font = job
    name = f"{pid}_{style}"; pdf = out / "pdf" / f"{name}.pdf"
    sh = Sheet(pdf, font); draw(sh, style, no, spec)
    if i % 5 == 0: draw(Sheet(out / "outlined" / f"{name}.pdf", font, True), style, no, spec)
    img = render(pdf, PX)
    for v, im in dict(clean=img, low=cv2.resize(img, None, fx=.5, fy=.5, interpolation=cv2.INTER_AREA), scan=scan(img, i)).items():
        cv2.imwrite(str(out / v / f"{name}.png"), im)
    return dict(id=name, part=pid, style=style, drawing_no=no, spec=spec, texts=sh.texts)


def main(out, font, rows):
    for d in ("pdf", "outlined", "clean", "low", "scan"): (out / d).mkdir(parents=True, exist_ok=True)
    with ProcessPoolExecutor(4) as ex:
        truth = list(ex.map(build, [(i, r, out, font) for i, r in enumerate(rows)]))
    (out / "truth.json").write_text(json.dumps(truth, ensure_ascii=False, indent=1))
    print(len(truth), "장,", sum(len(t["texts"]) for t in truth), "개 글자 항목")


if __name__ == "__main__":
    if len(sys.argv) not in (3, 4): sys.exit(__doc__)
    main(Path(sys.argv[1]), sys.argv[2], holdout_catalog() if sys.argv[3:] == ["holdout"] else catalog())
