from pathlib import Path
from PIL import Image, ImageOps

# Иконка менеджера использует фирменную корону TFS из репозитория.
directory = Path(__file__).resolve().parent
output = directory / "assets"
output.mkdir(exist_ok=True)
with Image.open(directory.parent / "branding" / "tfs-customer.webp") as source:
    image = ImageOps.fit(source.convert("RGBA"), (512, 512), method=Image.Resampling.LANCZOS)
    image.save(output / "tfs-manager.png")
    image.save(output / "tfs-manager.ico", sizes=[(16, 16), (24, 24), (32, 32), (48, 48), (64, 64), (128, 128), (256, 256)])
