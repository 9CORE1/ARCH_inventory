"""E2E 전용 까다로운 PDF. 사용: make_fixtures.py <stage1 data 폴더> <글꼴.ttf> <출력폴더>"""
import io, sys
from pathlib import Path
import cv2, numpy as np
from reportlab.lib.utils import ImageReader
from reportlab.pdfgen import canvas
sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "experiments/stage1"))
from drawings import draw
from parts import BASE
from sheet import Sheet

W, H = 1683.78, 1190.55
img = lambda a: ImageReader(io.BytesIO(cv2.imencode(".jpg", a, [cv2.IMWRITE_JPEG_QUALITY, 45])[1].tobytes()))


def main(data, font, out):
    out.mkdir(parents=True, exist_ok=True)
    a, b, c3 = (cv2.imread(str(data / "scan" / f"{n}.png"), 0) for n in ("P02_A", "P07_A", "P08_A"))
    c = canvas.Canvas(str(out / "multipage.pdf"), pagesize=(W, H))
    c.drawImage(img(a), 0, 0, W, H); c.showPage()
    c.setPageSize((H, W)); c.drawImage(img(cv2.rotate(b, cv2.ROTATE_90_CLOCKWISE)), 0, 0, H, W); c.showPage()
    c.setPageSize((W * .85, H)); c.drawImage(img(c3[:, : int(c3.shape[1] * .85)]), 0, 0, W * .85, H); c.save()
    low = cv2.resize(a, (1100, 776), interpolation=cv2.INTER_AREA); c = canvas.Canvas(str(out / "strips-lowres.pdf"), pagesize=(W, H))
    for i in range(4): c.drawImage(img(low[i * 194:(i + 1) * 194]), 0, H * (3 - i) / 4, W, H / 4)
    c.save()
    sh = Sheet(out / "vector-with-background.pdf", font); sh.c.drawImage(img(np.full((1, 1), 255, np.uint8)), 0, 0, W, H); draw(sh, "A", "A-1007", BASE["P01"])


if __name__ == "__main__":
    if len(sys.argv) != 4: sys.exit(__doc__)
    main(Path(sys.argv[1]), sys.argv[2], Path(sys.argv[3]))


def mixed_text_and_outline():
    """치수는 선으로, 관리 문구만 글자로 저장된 PDF"""
    import fitz
    from pathlib import Path
    root = Path(__file__).resolve().parents[2]
    doc = fitz.open(root / 'sample-data/basic/outlined/P01_A.pdf')
    doc[0].insert_text((60, 60), 'CONTROLLED COPY / DO NOT SCALE THE DRAWING', fontsize=9)
    doc.save(root / 'web/tests/fixtures/mixed-outline.pdf', garbage=4, deflate=True)


mixed_text_and_outline()
