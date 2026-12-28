#!/usr/bin/env -S uv run --script
# /// script
# requires-python = ">=3.10"
# dependencies = ["fonttools==4.69.1", "brotli==1.2.1"]
# ///
"""Rebuild the small webfont directly from the approved SVG. No system fonts."""
from copy import deepcopy
from io import BytesIO
from pathlib import Path
from xml.etree import ElementTree

from fontTools.fontBuilder import FontBuilder
from fontTools.pens.t2CharStringPen import T2CharStringPen
from fontTools.pens.transformPen import TransformPen
from fontTools.svgLib.path import parse_path
from fontTools.ttLib import TTFont

MARKS = Path(__file__).resolve().parents[1] / "docs" / "brand" / "marks"
SOURCE = MARKS / "wf-comma.svg"
OUTPUT = MARKS / "wf-comma.woff2"
# (unicode, glyph name, advance, left, bottom, scale). Coordinates use 1000 units/em.
# Keep the Chinese cell intact and leave room for a descender in Latin text.
GLYPHS = (
    (0x002C, "comma", 278, 28, -144, 1.02),
    (0xFF0C, "uniFF0C", 1000, 72, -66, 1.40),
    (0xFE50, "uniFE50", 500, 64, -65, 1.12),
    (0xFE10, "uniFE10", 1000, 618, 504, 1.40),
)


def rgba(hex_color):
    return tuple(channel / 255 for channel in bytes.fromhex(hex_color.removeprefix("#"))) + (1.0,)


def build(color=True):
    path, = ElementTree.parse(SOURCE).findall("{http://www.w3.org/2000/svg}path")
    names = {code: name for code, name, *_ in GLYPHS}
    chars = {".notdef": T2CharStringPen(500, None).getCharString()}
    metrics = {".notdef": (500, 0)}
    for _, name, width, left, bottom, scale in GLYPHS:
        # Preserve the cubic curves. The design is drawn downwards from the top.
        pen = T2CharStringPen(width, None)
        parse_path(path.attrib["d"], TransformPen(pen, (scale, 0, 0, -scale, left, bottom + scale * 255)))
        chars[name] = pen.getCharString()
        metrics[name] = (width, left)

    # Unmapped COLR v0 layers keep a normal outline fallback for each character.
    layers = {}
    if color:
        for name in names.values():
            layer = name + ".ink"
            chars[layer] = deepcopy(chars[name])
            metrics[layer] = metrics[name]
            layers[name] = [(layer, 0)]
    colors = [path.attrib["fill"], "#DB805E"]

    font = FontBuilder(1000, isTTF=False)
    font.setupGlyphOrder(list(chars))
    font.setupCharacterMap(names)
    font.setupHorizontalMetrics(metrics)
    font.setupHorizontalHeader(ascent=880, descent=-144, lineGap=0)
    family = "WF Comma" if color else "WF Comma Ink"
    font.setupNameTable({
        "familyName": family, "styleName": "Regular", "fullName": family + " Regular",
        "uniqueFontIdentifier": "Wandering Fiction " + family + " 1.1",
        "psName": family.replace(" ", "") + "-Regular", "version": "Version 1.1",
    })
    font.setupOS2(sTypoAscender=880, sTypoDescender=-144, usWinAscent=880, usWinDescent=144)
    font.setupPost()
    font.setupCFF(family.replace(" ", "") + "-Regular", {"FullName": family + " Regular",
                                      "FamilyName": family, "Weight": "Regular"}, chars, {})
    if color:
        font.setupCOLR(layers, version=0)
        font.setupCPAL([[rgba(color)] for color in colors])
    font.font.recalcTimestamp = False
    font.font["head"].created = font.font["head"].modified = 3786912000
    font.font.flavor = "woff2"
    output = BytesIO()
    font.save(output)
    output.seek(0)
    with TTFont(output) as result:
        assert result.getBestCmap() == names
        assert dict(result["hmtx"].metrics) == metrics
        if color:
            assert set(result["COLR"].ColorLayers) == set(names.values())
            assert [palette[0].hex() for palette in result["CPAL"].palettes] == [c + "FF" for c in colors]
    return output.getvalue()


if __name__ == "__main__":
    OUTPUT.write_bytes(build())
    (MARKS / "wf-comma-ink.woff2").write_bytes(build(color=False))
    print(f"{OUTPUT.name}: {OUTPUT.stat().st_size} bytes")
