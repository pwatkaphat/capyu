"""Build the CapyU monogram and quota badges. Run with Python and Pillow."""
from pathlib import Path
import sys
from PIL import Image, ImageDraw

out = Path(sys.argv[1] if len(sys.argv) > 1 else 'assets')
out.mkdir(parents=True, exist_ok=True)
ink = '#007e89'
logo = Image.new('RGBA', (1024, 1024))
pen = ImageDraw.Draw(logo)
pen.ellipse((16, 16, 1007, 1007), fill='white', outline=ink, width=31)
# The U ends in a detached upward arrow, echoing CapyM's rising line.
pen.arc((226, 218, 778, 770), 0, 180, fill=ink, width=144)
pen.rectangle((226, 244, 369, 494), fill=ink)
pen.rectangle((635, 433, 778, 494), fill=ink)
pen.polygon([(706, 191), (878, 404), (535, 404)], fill=ink)

def scaled(image, size):
    return image.resize((size, size), Image.Resampling.LANCZOS)

scaled(logo, 512).save(out / 'icon.png')
scaled(logo, 256).save(out / 'icon.ico', sizes=[(s, s) for s in (16, 24, 32, 48, 64, 128, 256)])
for mood, color in [('chill', '#43dc93'), ('worried', '#ffbd38'), ('panic', '#ff475e')]:
    tray = logo.copy()
    ImageDraw.Draw(tray).ellipse((656, 656, 1016, 1016), fill=color, outline='#113646', width=48)
    scaled(tray, 32).save(out / f'tray-{mood}.png')
