"""A2 도면 한 장을 PDF로 그리면서 모든 글자의 위치를 정답으로 기록한다."""
import math
from fontTools.pens.basePen import BasePen
from fontTools.ttLib import TTFont as FT
from reportlab.lib.units import mm
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.pdfgen import canvas

W, H = 594, 420  # A2 가로(mm)
CAP = 0.70       # 글꼴 크기 대비 대문자 높이


class _PathPen(BasePen):
    def __init__(self, glyphs, path, sx, dx):
        super().__init__(glyphs)
        self.p, self.s, self.dx = path, sx, dx
    def _t(self, pt): return pt[0] * self.s + self.dx, pt[1] * self.s
    def _moveTo(self, a): self.p.moveTo(*self._t(a))
    def _lineTo(self, a): self.p.lineTo(*self._t(a))
    def _curveToOne(self, a, b, c): self.p.curveTo(*self._t(a), *self._t(b), *self._t(c))
    def _closePath(self): self.p.close()


class Sheet:
    def __init__(self, path, font_path, outlined=False):
        if "KR" not in pdfmetrics.getRegisteredFontNames():
            pdfmetrics.registerFont(TTFont("KR", font_path))
        self.c = canvas.Canvas(str(path), pagesize=(W * mm, H * mm))
        self.outlined, self.ft, self.texts = outlined, FT(font_path), []

    def line(self, x0, y0, x1, y1, w=0.25, dash=None):
        self.c.setLineWidth(w * mm)
        self.c.setDash(*([[d * mm for d in dash], 0] if dash else []))
        self.c.line(x0 * mm, y0 * mm, x1 * mm, y1 * mm)
        self.c.setDash()

    def circle(self, x, y, r, w=0.5, dash=None):
        self.c.setLineWidth(w * mm)
        self.c.setDash(*([[d * mm for d in dash], 0] if dash else []))
        self.c.circle(x * mm, y * mm, r * mm)
        self.c.setDash()

    def rect(self, x, y, w, h, lw=0.5):
        self.c.setLineWidth(lw * mm)
        self.c.rect(x * mm, y * mm, w * mm, h * mm)

    def text(self, x, y, s, h=3.0, rot=0, kind="note", field=None):
        """h는 대문자 높이(mm). (x, y)는 글자 시작점."""
        size = h / CAP * mm
        tw = pdfmetrics.stringWidth(s, "KR", size) / mm
        c = self.c
        c.saveState(); c.translate(x * mm, y * mm); c.rotate(rot)
        if self.outlined:
            self._outline(s, size)
        else:
            c.setFont("KR", size); c.drawString(0, 0, s)
        c.restoreState()
        lo, hi, a = -0.2 * h, 1.15 * h, math.radians(rot)
        pts = [(u * math.cos(a) - v * math.sin(a), u * math.sin(a) + v * math.cos(a)) for u in (0, tw) for v in (lo, hi)]
        xs, ys = [x + p[0] for p in pts], [y + p[1] for p in pts]
        box = [min(xs) / W, 1 - max(ys) / H, max(xs) / W, 1 - min(ys) / H]
        self.texts.append(dict(text=s, rot=rot, kind=kind, field=field, h=h, bbox=[round(v, 5) for v in box]))
        return tw

    def _outline(self, s, size):
        gs, cmap, upm = self.ft.getGlyphSet(), self.ft.getBestCmap(), self.ft["head"].unitsPerEm
        k, dx = size / upm, 0
        for ch in s:
            g = gs[cmap[ord(ch)]]
            p = self.c.beginPath(); g.draw(_PathPen(gs, p, k, dx)); self.c.drawPath(p, stroke=0, fill=1)
            dx += g.width * k

    def dim_h(self, x0, x1, y, s, **kw):
        self.line(x0, y, x1, y, 0.18); self._ticks(x0, y, x1, y)
        self.text((x0 + x1) / 2 - len(s) * 1.1, y + 1, s, kind="dimension", **kw)

    def dim_v(self, x, y0, y1, s, **kw):
        self.line(x, y0, x, y1, 0.18); self._ticks(x, y0, x, y1)
        self.text(x - 1, (y0 + y1) / 2 - len(s) * 1.1, s, rot=90, kind="dimension", **kw)

    def _ticks(self, *p):
        for x, y in (p[:2], p[2:]): self.line(x - 1, y - 1, x + 1, y + 1, 0.3)

    def hatch(self, x, y, w, h, step=4):
        d = -h
        while d < w:
            x0, x1 = max(0, d), min(w, d + h)
            self.line(x + x0, y + x0 - d, x + x1, y + x1 - d, 0.13); d += step

    def save(self): self.c.save()
