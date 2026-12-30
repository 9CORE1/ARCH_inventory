"""부품 사양을 A/B 두 회사 양식으로 배치한다."""
import math
from sheet import H, W


def _hole(s, n, d): return f"{n}-Ø{d}" if s == "A" else f"{n}xØ{d}"


def flange(sh, p, style, front, side, k):
    fx, fy = front
    for r, w in ((p["od"], .6), (p["hub"], .35), (p["bore"], .6)): sh.circle(fx, fy, r / 2 * k, w)
    sh.circle(fx, fy, p["pcd"] / 2 * k, .18, (4, 2))
    phase = 0 if style == "A" else math.pi / p["n"]
    for i in range(p["n"]):
        a = 2 * math.pi * i / p["n"] + phase
        sh.circle(fx + p["pcd"] / 2 * k * math.cos(a), fy + p["pcd"] / 2 * k * math.sin(a), p["hole"] / 2 * k, .5)
    R = p["od"] / 2 * k
    sh.line(fx - R - 8, fy, fx + R + 8, fy, .13, (6, 2)); sh.line(fx, fy - R - 8, fx, fy + R + 8, .13, (6, 2))
    sh.line(fx + R * .6, fy + R * .6, fx + R + 6, fy + R + 8, .18)
    sh.text(fx + R + 7, fy + R + 8, _hole(style, p["n"], p["hole"]), kind="hole")
    sh.text(fx + R + 7, fy + R + 2, f"PCD {p['pcd']}" if style == "A" else f"P.C.D {p['pcd']}", kind="hole")
    x, y = side; L, T = p["length"] * k, p["thick"] * k; hub, od, b = (p[q] / 2 * k for q in ("hub", "od", "bore"))
    fl = x if style == "A" else x + L - T
    for sgn in (1, -1):
        lo, hi = (b, hub) if sgn > 0 else (-hub, -b)
        sh.rect(x, y + lo, L, hi - lo); sh.hatch(x, y + lo, L, hi - lo)
        lo, hi = (hub, od) if sgn > 0 else (-od, -hub)
        sh.rect(fl, y + lo, T, hi - lo); sh.hatch(fl, y + lo, T, hi - lo)
    sh.dim_h(x, x + L, y - od - 12, str(p["length"])); sh.dim_h(fl, fl + T, y + od + 6, str(p["thick"]))
    sh.dim_v(x - 14, y - od, y + od, f"Ø{p['od']}"); sh.dim_v(x + L + 12, y - b, y + b, f"Ø{p['bore']} {p['bore_tol']}")
    sh.dim_v(x + L + 24, y - hub, y + hub, f"Ø{p['hub']}")


def shaft(sh, p, style, front, side, k):
    segs = p["seg"] if style == "A" else p["seg"][::-1]
    x, y = side[0] - 60, side[1]; R = max(d for d, _ in segs) / 2 * k; x0 = x
    for i, (d, l) in enumerate(segs):
        sh.rect(x, y - d / 2 * k, l * k, d * k, .6)
        sh.dim_h(x, x + l * k, y - R - 12, str(l))
        off = R + 8 + (i % 2) * 8
        sh.line(x + l * k / 2, y + d / 2 * k, x + l * k / 2, y + off, .18)
        sh.text(x + l * k / 2 + 1, y + off, f"Ø{d}" + (f" {p['tol']}" if d == max(q for q, _ in segs) else ""), kind="dimension")
        x += l * k
    sh.dim_h(x0, x, y - R - 24, str(sum(l for _, l in segs)))
    end = x0 if style == "A" else x; sh.line(end, y - 5, end + (-14 if style == "A" else 14), y - 14, .18)
    sh.text(end - 30 if style == "A" else end + 15, y - 18, p["thread"], kind="thread")
    sh.line(x0 - 8, y, x + 8, y, .13, (6, 2))
    fx, fy = front
    for d in sorted({d for d, _ in segs}): sh.circle(fx, fy, d / 2 * k, .5)


def plate(sh, p, style, front, side, k):
    w, h = p["w"] * k, p["h"] * k; x, y = front[0] - w / 2, front[1] - h / 2
    sh.rect(x, y, w, h, .6); m = 15 * k
    for i in range(p["nx"]):
        for j in range(p["ny"]):
            hx, hy = x + m + (w - 2 * m) * i / (p["nx"] - 1), y + m + (h - 2 * m) * j / (p["ny"] - 1)
            if p["slot"] and i == j == 1: continue
            sh.circle(hx, hy, p["hole"] / 2 * k, .5); sh.line(hx - 5, hy, hx + 5, hy, .13); sh.line(hx, hy - 5, hx, hy + 5, .13)
    n = p["nx"] * p["ny"] - (1 if p["slot"] else 0)
    if p["slot"]:
        sw, sl = p["slot"][0] * k, p["slot"][1] * k; sh.rect(front[0] - sw / 2, front[1] - sl / 2, sw, sl)
        sh.text(front[0] - 12, front[1] + sl / 2 + 3, f"{p['slot'][0]}x{p['slot'][1]}", kind="dimension")
    sh.line(x + w - m, y + h - m, x + w + 4, y + h + 6, .18); sh.text(x + w + 5, y + h + 6, _hole(style, n, p["hole"]), kind="hole")
    sh.dim_h(x, x + w, y - 12, f"{p['w']} {p['tol']}"); sh.dim_v(x - 12, y, y + h, f"{p['h']} {p['tol']}")
    sx, sy = side; sh.rect(sx, sy - h / 2, p["thick"] * k, h); sh.hatch(sx, sy - h / 2, p["thick"] * k, h)
    sh.dim_h(sx, sx + p["thick"] * k, sy + h / 2 + 8, f"t{p['thick']}")


def title_block(sh, style, no, p, title):
    if style == "A":
        x, y, cw = W - 200, 12, (30, 65, 30, 65)
        cells = [("품명", title, "name"), ("도번", no, "drawing_no"), ("재질", p["material"], "material"), ("척도", "1:1", "scale"), ("단위", "mm", "unit"), ("개정", "A", "revision")]
        pairs = 2
    else:
        x, y, cw = W - 150, 12, (50, 90)
        cells = [("DWG NO.", no, "drawing_no"), ("TITLE", title, "name"), ("MATERIAL", p["material"], "material"), ("REV.", "0", "revision"), ("UNIT", "mm", "unit"), ("SCALE", "1:1", "scale")]
        pairs = 1
    for i, (lab, val, field) in enumerate(cells):
        row, col = divmod(i, pairs); cx, cy = x + col * (cw[0] + cw[1]), y + row * 11
        sh.rect(cx, cy, cw[0], 11, .25); sh.rect(cx + cw[0], cy, cw[1], 11, .25)
        sh.text(cx + 2, cy + 4, lab, 2.5, kind="label"); sh.text(cx + cw[0] + 3, cy + 3.5, val, 3.5, kind="title", field=field)


def draw(sh, style, no, p):
    sh.rect(10, 10, W - 20, H - 20, .7)
    if style == "B":
        sh.rect(5, 5, W - 10, H - 10, .2)
        for i in range(1, 8): sh.line(W * i / 8, 5, W * i / 8, 10, .2)
    size = p.get("od") or (sum(l for _, l in p["seg"]) if "seg" in p else p["w"])
    k = (150 if p["kind"] != "shaft" else 230) / size
    front, side = ((150, 250), (330, 250)) if style == "A" else ((430, 270), (110, 270))
    {"flange": flange, "shaft": shaft, "plate": plate}[p["kind"]](sh, p, style, front, side, k)
    notes = (["주기", "1. 지시없는 모서리는 C0.5로 면취할 것", "2. 일반공차는 KS B ISO 2768-m 적용"] if style == "A"
             else ["NOTE", "1. SHARP EDGES TO BE REMOVED", "2. MATERIAL MUST BE PURCHASED WITH CERTIFICATE"])
    for i, t in enumerate(notes): sh.text(25, 60 - i * 8, t, 2.5 if i else 3.5, kind="note")
    sh.text(25, 28, "Ra 3.2", 3, kind="roughness")
    title_block(sh, style, no, p, p["name"][0 if style == "A" else 1])
    sh.save()
