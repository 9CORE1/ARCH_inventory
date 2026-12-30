"""웹앱 시연·E2E용 불량 유형별 샘플. 사용: make_samples.py <stage1 data 폴더> <출력폴더>"""
import io, json, shutil, sys
from pathlib import Path
import cv2, numpy as np
from reportlab.lib.pdfencrypt import StandardEncryption
from reportlab.lib.utils import ImageReader
from reportlab.pdfgen import canvas

A2 = (1683.78, 1190.55)


def jpg(img, q=45): return cv2.imencode(".jpg", cv2.cvtColor(img, cv2.COLOR_BGR2GRAY), [cv2.IMWRITE_JPEG_QUALITY, q])[1].tobytes()


def scan_pdf(path, img, size=A2, **kw):
    c = canvas.Canvas(str(path), pagesize=size, **kw)
    c.drawImage(ImageReader(io.BytesIO(jpg(img))), 0, 0, *size); c.save()


def main(data, out):
    out.mkdir(parents=True, exist_ok=True); rows = []
    clean, scan = (lambda n: cv2.imread(str(data / "clean" / f"{n}.png"))), (lambda n: cv2.imread(str(data / "scan" / f"{n}.png")))
    def add(file, name, expect): rows.append(dict(file=file, name=name, expect=expect)); return out / file
    shutil.copy(data / "pdf/P01_A.pdf", add("01-text-a.pdf", "A-1007 플랜지 허브.pdf", "passed"))
    shutil.copy(data / "pdf/P01_B.pdf", add("02-text-b.pdf", "BH301581013 FLANGE HUB.pdf", "passed"))
    shutil.copy(data / "pdf/P01_A.pdf", add("03-duplicate.pdf", "A-1007 플랜지 허브 (재수신).pdf", "duplicate"))
    shutil.copy(data / "outlined/P03_B.pdf", add("04-outlined.pdf", "BH303581039 BEARING COVER.pdf", "passed"))
    scan_pdf(add("05-scan.pdf", "A-1014 커플링 허브 스캔.pdf", "passed"), scan("P02_A"))
    low = cv2.resize(scan("P04_A"), (1100, 777), interpolation=cv2.INTER_AREA)
    scan_pdf(add("06-lowres.pdf", "A-1028 구동축 팩스본.pdf", "resupply"), low)
    scan_pdf(add("07-blur.pdf", "A-1035 배관 커플링 흐림.pdf", "resupply"), cv2.GaussianBlur(scan("P05_A"), (0, 0), 4))
    scan_pdf(add("08-rotated.pdf", "A-1049 고정 브래킷 회전.pdf", "fix"), cv2.rotate(scan("P07_A"), cv2.ROTATE_90_CLOCKWISE), A2[::-1])
    img = clean("P08_A"); add("09-cropped.jpg", "A-1056 센서 플레이트 잘림.jpg", "resupply").write_bytes(jpg(img[:, : int(img.shape[1] * .85)], 60))
    scan_pdf(add("10-encrypted.pdf", "C-7709 플랜지 허브 암호.pdf", "resupply"), clean("P01N_A"), encrypt=StandardEncryption("sample-pass"))
    add("11-corrupt.pdf", "A-1042 아이들러 축 손상.pdf", "resupply").write_bytes(b"%PDF-1.4\n" + bytes(range(256)) * 8)
    add("12-image.jpg", "BH304581052 DRIVE SHAFT.jpg", "passed").write_bytes(jpg(clean("P04_B"), 60))
    (out / "manifest.json").write_text(json.dumps(rows, ensure_ascii=False, indent=1))


if __name__ == "__main__":
    if len(sys.argv) != 3: sys.exit(__doc__)
    main(Path(sys.argv[1]), Path(sys.argv[2]))
