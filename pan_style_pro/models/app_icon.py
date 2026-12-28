"""An app icon somebody else drew, in our style.

Most apps for Odoo ship the icon of Odoo's old template: a white drawing on a
flat colour with a long shadow. Among symbols on a white tile that is a loud
block. `restyle` takes the drawing out and prints it in two tones of its own
colour.
"""

import colorsys
import io

from PIL import Image, ImageChops, ImageDraw, ImageFilter, ImageOps

from odoo.tools.misc import file_open

GRAIN = "pan_style_pro/static/src/img/app_icon_grain.png"
SIZE = 192  # of the icon we make
SYMBOL = 164  # the longest side of the drawing in it
WORK = 384  # the size it is read at
EDGE = 14  # rounded corners and the light line of the old template


def restyle(content):
    """Our version of the picture as PNG, or None when it is fine as it is: a
    symbol on a transparent or white background, or no picture we can read."""
    try:
        with Image.open(io.BytesIO(content)) as image:
            image = image.convert("RGBA").resize((WORK, WORK), Image.LANCZOS)
    except (OSError, ValueError, Image.DecompressionBombError):
        return None
    if _share(image.getchannel("A"), 200) < 0.85:
        return None
    flat = Image.new("RGB", image.size, "white")
    flat.paste(image, mask=image.getchannel("A"))
    if all(min(flat.getpixel((x, WORK // 2))) > 225 for x in (EDGE, WORK - EDGE)):
        return None
    ours = _drawing(flat) or _rounded(image)
    output = io.BytesIO()
    ours.save(output, "PNG", optimize=True)
    return output.getvalue()


def _drawing(flat):
    """The white drawing in two tones, or None when the icon is not a white
    drawing on one colour."""
    whiteness = ImageChops.darker(ImageChops.darker(*flat.split()[:2]), flat.split()[2])
    if not 0.01 < _share(whiteness, 225) < 0.6:
        return None
    color = _background(flat)
    if not color:
        return None
    drawing = whiteness.point(lambda value: max(0, min(255, (value - 185) * 5)))
    ImageDraw.Draw(drawing).rectangle((0, 0, WORK - 1, WORK - 1), outline=0, width=EDGE)
    box = drawing.point(lambda value: 255 * (value > 128)).getbbox()
    if not box:
        return None
    drawing = ImageOps.contain(drawing.crop(box), (SYMBOL, SYMBOL), Image.LANCZOS)
    lines = Image.new("L", (SIZE, SIZE))
    lines.paste(drawing, ((SIZE - drawing.width) // 2, (SIZE - drawing.height) // 2))
    lines = lines.filter(ImageFilter.MaxFilter(3))

    # What the lines enclose, such as a page or a car window, is the light tone.
    outside = lines.point(lambda value: 255 * (value > 110))
    ImageDraw.floodfill(outside, (0, 0), 128)
    enclosed = outside.point(lambda value: 255 * (value == 0))
    enclosed = enclosed.filter(ImageFilter.MaxFilter(5)).filter(ImageFilter.GaussianBlur(0.7))

    dark, light = _tones(color)
    ours = Image.composite(Image.new("RGB", lines.size, dark), Image.new("RGB", lines.size, light), lines)
    ours.putalpha(ImageChops.multiply(ImageChops.lighter(lines, enclosed), _grain()))
    return ours


def _background(flat):
    """(hue, saturation, value) of the background, None when there are more colours."""
    image = flat.quantize(8)
    palette = image.getpalette()
    colors = [
        (count, colorsys.rgb_to_hsv(*(part / 255 for part in palette[index * 3 : index * 3 + 3])))
        for count, index in image.getcolors()
        if min(palette[index * 3 : index * 3 + 3]) <= 215
    ]
    if not colors:
        return None
    hue, saturation, value = max(colors, key=lambda color: color[0] * (0.2 + color[1][1]))[1]
    others = 0
    for count, (other, strength, brightness) in colors:
        distance = min(abs(other - hue), 1 - abs(other - hue))
        if strength > 0.25 and brightness > 0.25 and distance > 0.09:
            others += count
    if others / sum(count for count, _color in colors) > 0.12:
        return None
    return hue, saturation, value


def _tones(color):
    hue, saturation, value = color
    if saturation > 0.12:
        saturation = max(0.5, min(0.8, saturation * 1.15))
        tones = (saturation, max(0.5, min(0.72, value * 0.85))), (saturation * 0.55, 0.93)
    else:
        tones = (saturation, 0.42), (saturation * 0.55, 0.78)
    return [tuple(round(255 * part) for part in colorsys.hsv_to_rgb(hue, *tone)) for tone in tones]


def _grain():
    with file_open(GRAIN, "rb") as picture, Image.open(picture) as grain:
        return grain.convert("L")


def _rounded(image):
    """A picture we cannot redraw keeps its colours and gets round corners."""
    side = SYMBOL + 12
    corners = Image.new("L", (WORK, WORK))
    ImageDraw.Draw(corners).rounded_rectangle((0, 0, WORK - 1, WORK - 1), WORK // 5, fill=255)
    image.putalpha(ImageChops.multiply(image.getchannel("A"), corners))
    ours = Image.new("RGBA", (SIZE, SIZE))
    ours.paste(image.resize((side, side), Image.LANCZOS), ((SIZE - side) // 2,) * 2)
    return ours


def _share(channel, above):
    """How much of the picture is brighter than `above`."""
    histogram = channel.histogram()
    return sum(histogram[above + 1 :]) / sum(histogram)
