"""Generate Pasli PWA icons (no external assets)."""
from PIL import Image, ImageDraw
import math, os

OUT = os.path.join(os.path.dirname(__file__), "..", "public")

def icon(size: int, maskable: bool = False) -> Image.Image:
    S = size * 4
    img = Image.new("RGBA", (S, S), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    pad = 0 if maskable else int(S * 0.04)
    r = int(S * 0.22)
    d.rounded_rectangle([pad, pad, S - pad, S - pad], radius=r, fill="#0B1220")
    # subtle glow circle
    d.ellipse([S*0.18, S*0.12, S*0.82, S*0.88], fill="#101B2F")
    cx, cy = S/2, S/2
    # ribcage arcs (three ribs, opening downward)
    rib_color = "#FF8A65"
    lw = max(2, int(S*0.045))
    for i, sc in enumerate((1.0, 0.78, 0.56)):
        w = S * 0.30 * sc
        h = S * 0.24 * sc
        box = [cx - w, cy - S*0.20 - h*0.15 + i*S*0.005, cx + w, cy + S*0.10 + h*0.6]
        d.arc(box, start=200, end=340, fill=rib_color, width=lw)
    # spine
    d.line([(cx, cy - S*0.30), (cx, cy + S*0.22)], fill="#FFB59F", width=max(2, int(S*0.025)))
    # breath wave across lower third
    pts = []
    for x in range(int(S*0.18), int(S*0.82), max(1, S//120)):
        t = (x - S*0.18) / (S*0.64)
        y = cy + S*0.30 - math.sin(t * math.pi * 2.0) * S*0.045
        pts.append((x, y))
    d.line(pts, fill="#5EEAD4", width=max(2, int(S*0.035)), joint="curve")
    return img.resize((size, size), Image.LANCZOS)

for s in (192, 512):
    icon(s).save(os.path.join(OUT, f"icon-{s}.png"))
icon(512, maskable=True).save(os.path.join(OUT, "icon-maskable-512.png"))
icon(180).save(os.path.join(OUT, "apple-touch-icon.png"))
icon(64).save(os.path.join(OUT, "favicon-64.png"))
print("icons written")
