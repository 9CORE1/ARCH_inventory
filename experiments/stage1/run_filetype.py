"""PDF 종류 판별과 글자 직접 추출 정확도. 사용: run_filetype.py <data> <결과.json>"""
import io, json, re, sys
from pathlib import Path
import cv2, pypdfium2 as pdfium
from reportlab.lib.utils import ImageReader
from reportlab.pdfgen import canvas


def classify(pdf):
    page = pdfium.PdfDocument(pdf)[0]; objs = list(page.get_objects()); area = page.get_width() * page.get_height()
    chars = page.get_textpage().count_chars()
    img = max([(b[2] - b[0]) * (b[3] - b[1]) / area for b in (o.get_bounds() for o in objs if o.type == 3)] or [0])
    if chars >= 20: return "text"
    return "scan" if img > .5 else "outlined" if len(objs) > 50 else "unknown"


def as_scan(png):
    buf = io.BytesIO(); c = canvas.Canvas(buf, pagesize=(1684, 1191))
    c.drawImage(ImageReader(str(png)), 0, 0, 1684, 1191); c.save(); return buf.getvalue()


def main(data, out):
    data = Path(data); res = dict(types=[], text=dict(total=0, ok=0, bad=[]))
    for d in json.loads((data / "truth.json").read_text()):
        pdf = data / "pdf" / f"{d['id']}.pdf"; res["types"].append(("text", classify(pdf)))
        res["types"].append(("scan", classify(as_scan(data / "scan" / f"{d['id']}.png"))))
        page = pdfium.PdfDocument(pdf)[0]; tp = page.get_textpage(); W, H = page.get_width(), page.get_height()
        for t in d["texts"]:
            x0, y0, x1, y1 = t["bbox"]; got = tp.get_text_bounded(x0 * W, (1 - y1) * H, x1 * W, (1 - y0) * H)
            ok = re.sub(r"\s", "", got) == re.sub(r"\s", "", t["text"]); res["text"]["total"] += 1; res["text"]["ok"] += ok
            if not ok: res["text"]["bad"].append((t["text"], got))
    res["types"] += [("outlined", classify(p)) for p in sorted((data / "outlined").glob("*.pdf"))]
    Path(out).write_text(json.dumps(res, ensure_ascii=False))


if __name__ == "__main__":
    if len(sys.argv) != 3: sys.exit(__doc__)
    main(*sys.argv[1:])
