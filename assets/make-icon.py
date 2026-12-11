"""Draw the market card icon (raster) for dsh-hector-bell: a flat gold hand bell."""
from PIL import Image, ImageDraw

GOLD = (0xD8, 0xA5, 0x31, 255)
DARK = (0xB0, 0x7C, 0x1E, 255)


def draw_bell(size: int) -> Image.Image:
    # 144-unit design grid (4x the 36-unit SVG icon), scaled to the output size.
    s = size / 144.0
    img = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)

    def box(x0, y0, x1, y1):
        return [x0 * s, y0 * s, x1 * s, y1 * s]

    # Handle
    d.ellipse(box(65, 10, 79, 24), fill=DARK)
    # Dome and flaring skirt
    d.ellipse(box(30, 26, 114, 110), fill=GOLD)
    d.polygon([(52 * s, 68 * s), (92 * s, 68 * s), (120 * s, 112 * s), (24 * s, 112 * s)], fill=GOLD)
    # Rim
    d.rounded_rectangle(box(18, 104, 126, 122), radius=int(9 * s), fill=GOLD)
    # Clapper
    d.ellipse(box(60, 120, 84, 138), fill=DARK)
    return img


if __name__ == "__main__":
    import sys

    out_dir = sys.argv[1]
    for size in (180, 512):
        draw_bell(size).save(f"{out_dir}/icon-{size}.png")
        print("wrote", f"{out_dir}/icon-{size}.png")
