"""Makes the light icons of the app from the large originals, which stay out of the repository.

Usage: python scripts/icons.py <folder with the originals>   (needs Pillow)
"""
import sys
from pathlib import Path
from PIL import Image

ICONS = {
    'logo': 'logo_icon', 'search': 'loolup_icon', 'list': 'list_2_icon', 'add': 'add_price_icon', 'menu': 'menu_icon',
    'scan': 'scan_icon', 'camera': 'camera_icon', 'light-on': 'light_on_icon', 'light-off': 'light_off_icon', 'recent': 'clock_icon',
    'compare': 'arrows_icon',
}
# The largest icon is shown at 42 px on screens with three pixels per point.
SIZE = 128


def load(path: Path, clean: bool) -> Image.Image:
    image = Image.open(path).convert('RGBA')
    if clean:  # The glow of this one ends in a straight cut.
        image.putalpha(image.getchannel('A').point(lambda alpha: 0 if alpha < 110 else alpha))
    box = image.getchannel('A').point(lambda alpha: 255 if alpha > 40 else 0).getbbox()
    image = image.crop(box)
    side = max(image.size)
    square = Image.new('RGBA', (side, side))
    square.paste(image, ((side - image.width) // 2, (side - image.height) // 2))
    return square.resize((SIZE, SIZE), Image.LANCZOS)


source = Path(sys.argv[1])
target = Path(__file__).parent.parent / 'src/web/icons'
target.mkdir(exist_ok=True)
for name, original in ICONS.items():
    icon = load(source / f'{original}.png', clean=name == 'light-on')
    icon.save(target / f'{name}.webp', quality=90)
    if name == 'logo':
        icon.save(target.parent.parent.parent / 'pricedeck/icon.png', optimize=True)
