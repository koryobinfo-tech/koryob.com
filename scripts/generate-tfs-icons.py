#!/usr/bin/env python3
"""Generate Android launcher (including adaptive) icons from user-provided TFS logos.

Usage: python3 scripts/generate-tfs-icons.py customer|courier
Runs after `npx cap add android`. Never changes Android app IDs.
"""
import sys
from pathlib import Path
from PIL import Image, ImageDraw, ImageOps

ROOT = Path(__file__).resolve().parents[1]
DENSITIES = {"mdpi":48,"hdpi":72,"xhdpi":96,"xxhdpi":144,"xxxhdpi":192}


def make(which):
    if which not in ("customer","courier"):
        raise SystemExit("Expected customer or courier")
    sub="capacitor-app" if which=="customer" else "courier-app"
    image_name="tfs-"+which+".webp"
    source=ROOT/sub/"public"/"branding"/image_name
    resources=ROOT/sub/"android"/"app"/"src"/"main"/"res"
    if not source.is_file() or not resources.is_dir():
        raise SystemExit("TFS logo or generated Android project is missing: "+str(source))
    with Image.open(source) as im:
        logo=im.convert("RGB")
        if logo.width<80 or logo.height<80:
            raise SystemExit("Uploaded logo resolution is too small")
        for name,size in DENSITIES.items():
            folder=resources/("mipmap-"+name)
            folder.mkdir(parents=True,exist_ok=True)
            resized=ImageOps.fit(logo,(size,size),method=Image.Resampling.LANCZOS)
            resized.save(folder/"ic_launcher.png",format="PNG",optimize=True)
            mask=Image.new("L",(size,size),0)
            ImageDraw.Draw(mask).ellipse((0,0,size-1,size-1),fill=255)
            round_icon=resized.convert("RGBA")
            round_icon.putalpha(mask)
            round_icon.save(folder/"ic_launcher_round.png",format="PNG",optimize=True)
        # Adaptive launcher icon (432 px) foreground is confined to safe-zone.
        size=432
        adaptive=Image.new("RGBA",(size,size),(0,0,0,0))
        scaled=ImageOps.fit(logo,(290,290),method=Image.Resampling.LANCZOS).convert("RGBA")
        adaptive.alpha_composite(scaled,((size-290)//2,(size-290)//2))
        drawable=resources/"drawable"
        drawable.mkdir(parents=True,exist_ok=True)
        adaptive.save(drawable/"tfs_icon_foreground.png",format="PNG",optimize=True)

    colors=resources/"values"/"tfs_icon_colors.xml"
    colors.parent.mkdir(parents=True,exist_ok=True)
    colors.write_text('<?xml version="1.0" encoding="utf-8"?>\n'
        '<resources><color name="tfs_icon_background">#A0000A</color></resources>\n',encoding="utf-8")
    anydpi=resources/"mipmap-anydpi-v26"
    anydpi.mkdir(parents=True,exist_ok=True)
    xml=('<?xml version="1.0" encoding="utf-8"?>\n'
        '<adaptive-icon xmlns:android="http://schemas.android.com/apk/res/android">\n'
        '  <background android:drawable="@color/tfs_icon_background"/>\n'
        '  <foreground android:drawable="@drawable/tfs_icon_foreground"/>\n'
        '</adaptive-icon>\n')
    for name in ("ic_launcher.xml","ic_launcher_round.xml"):
        (anydpi/name).write_text(xml,encoding="utf-8")
    print("TFS "+which+" launcher icon prepared in all mipmap densities including Android adaptive")


if __name__=="__main__":
    if len(sys.argv)!=2:
        raise SystemExit("Usage: generate-tfs-icons.py customer|courier")
    make(sys.argv[1])
