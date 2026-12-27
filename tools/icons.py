"""Draws the PNG icons from the flat letterbox logo. Needed only if the logo changes."""

from pathlib import Path

from PIL import Image, ImageDraw

OUT = Path(__file__).resolve().parent.parent / "src" / "icons"
SCALE = 8  # drawn large, then reduced, for smooth edges


def draw(size: int) -> Image.Image:
    unit = size * SCALE / 24
    image = Image.new("RGBA", (size * SCALE, size * SCALE))
    pen = ImageDraw.Draw(image)
    pen.rounded_rectangle([1 * unit, 2 * unit, 23 * unit, 22 * unit], radius=5 * unit, fill="#f2b90c")
    pen.rounded_rectangle([5.5 * unit, 8 * unit, 18.5 * unit, 11.5 * unit], radius=1.75 * unit, fill="#1c1a14")
    return image.resize((size, size), Image.Resampling.LANCZOS)


OUT.mkdir(exist_ok=True)
for side in (16, 32, 48, 128):
    draw(side).save(OUT / f"{side}.png", optimize=True)
print(f"Icons written to {OUT}")
