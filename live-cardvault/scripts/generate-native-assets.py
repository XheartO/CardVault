#!/usr/bin/env python3
"""Regenerate native icon/splash PNGs from resources/icon.png.

Binary assets cannot travel through the text-only GitHub snapshot push,
so after a fresh clone: place the 1024x1024 leaf master at
resources/icon.png (brand/icons/icon-1024-master-for-store.png) and run
    python3 scripts/generate-native-assets.py
Requires Pillow. The gradle-wrapper.jar is likewise binary; Android
Studio / `gradle wrapper` regenerates it, or re-run `npx cap add android`
in a scratch copy and copy android/gradle/wrapper/gradle-wrapper.jar.
"""
import base64
import re
from pathlib import Path

from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parent.parent
BG = (5, 5, 7)


def load_master() -> Image.Image:
    source_art = ROOT / "resources/iridesmint-icon-source.jpg"
    if source_art.exists():
        return Image.open(source_art).convert("RGB").resize((1024, 1024), Image.Resampling.LANCZOS)
    icon = ROOT / "resources/icon.png"
    if icon.exists():
        return Image.open(icon).convert("RGB")
    # Fallback: decode the small leaf data URI shipped in the web bundle.
    text = (ROOT / "src/brandLeaf.js").read_text()
    m = re.search(r"data:image/[^;]+;base64,([A-Za-z0-9+/=]+)", text)
    if not m:
        raise SystemExit("resources/icon.png missing and no leaf data URI found")
    import io
    leaf = Image.open(io.BytesIO(base64.b64decode(m.group(1)))).convert("RGBA")
    canvas = Image.new("RGB", (1024, 1024), BG)
    leaf = leaf.resize((700, int(700 * leaf.height / leaf.width)), Image.LANCZOS)
    canvas.paste(leaf, ((1024 - leaf.width) // 2, (1024 - leaf.height) // 2), leaf)
    return canvas


def main() -> None:
    master = load_master()
    (ROOT / "resources").mkdir(exist_ok=True)
    master.save(ROOT / "resources/icon.png", optimize=True)
    splash = Image.new("RGB", (2732, 2732), BG)
    leaf = master.resize((1150, 1150), Image.LANCZOS)
    splash.paste(leaf, ((2732 - 1150) // 2, (2732 - 1150) // 2))
    splash.save(ROOT / "resources/splash.png", optimize=True)

    ios_icon = ROOT / "ios/App/App/Assets.xcassets/AppIcon.appiconset/AppIcon-512@2x.png"
    ios_icon.parent.mkdir(parents=True, exist_ok=True)
    master.save(ios_icon, optimize=True)
    for name, size in (
        ("splash-2732x2732-2.png", 910),
        ("splash-2732x2732-1.png", 1820),
        ("splash-2732x2732.png", 2732),
    ):
        p = ROOT / f"ios/App/App/Assets.xcassets/Splash.imageset/{name}"
        p.parent.mkdir(parents=True, exist_ok=True)
        splash.resize((size, size), Image.LANCZOS).save(p, optimize=True)

    densities = {"mdpi": 48, "hdpi": 72, "xhdpi": 96, "xxhdpi": 144, "xxxhdpi": 192}
    for density, size in densities.items():
        d = ROOT / f"android/app/src/main/res/mipmap-{density}"
        d.mkdir(parents=True, exist_ok=True)
        master.resize((size, size), Image.LANCZOS).save(d / "ic_launcher.png", optimize=True)
        img = master.resize((size, size), Image.LANCZOS).convert("RGBA")
        mask = Image.new("L", (size, size), 0)
        ImageDraw.Draw(mask).ellipse((0, 0, size - 1, size - 1), fill=255)
        out = Image.new("RGBA", (size, size), (0, 0, 0, 0))
        out.paste(img, (0, 0), mask)
        out.save(d / "ic_launcher_round.png", optimize=True)
        fg = int(size * 2.25)
        canvas = Image.new("RGBA", (fg, fg), BG + (255,))
        inner = int(fg * 0.78)
        canvas.paste(master.resize((inner, inner), Image.LANCZOS),
                     ((fg - inner) // 2, (fg - inner) // 2))
        canvas.save(d / "ic_launcher_foreground.png", optimize=True)

    splashes = {
        "drawable": (480, 320), "drawable-port-mdpi": (320, 480),
        "drawable-port-hdpi": (480, 800), "drawable-port-xhdpi": (720, 1280),
        "drawable-port-xxhdpi": (960, 1600), "drawable-port-xxxhdpi": (1280, 1920),
        "drawable-land-mdpi": (480, 320), "drawable-land-hdpi": (800, 480),
        "drawable-land-xhdpi": (1280, 720), "drawable-land-xxhdpi": (1600, 960),
        "drawable-land-xxxhdpi": (1920, 1280),
    }
    for folder, (w, h) in splashes.items():
        d = ROOT / f"android/app/src/main/res/{folder}"
        d.mkdir(parents=True, exist_ok=True)
        canvas = Image.new("RGB", (w, h), BG)
        side = int(min(w, h) * 0.62)
        canvas.paste(master.resize((side, side), Image.LANCZOS),
                     ((w - side) // 2, (h - side) // 2))
        canvas.save(d / "splash.png", optimize=True)
    print("native assets generated")


if __name__ == "__main__":
    main()
