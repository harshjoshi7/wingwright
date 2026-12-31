"""Changes to the pictures of the models: neutral paint, no maker's marks, no real registrations."""
import numpy as np
from PIL import Image, ImageFilter

def erase(im, *boxes):
    """Fills each box (shares of the picture) from its left and right edges."""
    a = np.array(im); h, w = a.shape[:2]
    for x0, y0, x1, y1 in boxes:
        x0, x1, y0, y1 = int(x0 * w), int(x1 * w), int(y0 * h), int(y1 * h); t = np.linspace(0, 1, x1 - x0)[None, :, None]
        a[y0:y1, x0:x1] = (a[y0:y1, x0 - 3:x0].mean(1, keepdims=True) * (1 - t) + a[y0:y1, x1:x1 + 3].mean(1, keepdims=True) * t).astype(np.uint8)
    return Image.fromarray(a)

def a320_nose(im):
    """The nose cone in one colour: no dark ring round the tip, no black lines on its right side."""
    a = np.array(im.convert("RGB")); h, w = a.shape[:2]; V = a.max(2)
    for x0, y0, x1, y1 in ((8, 215, 29, 305), (8, 570, 29, 665), (28, 320, 127, 412)):
        b = tuple(slice(int(p * n / 2048), int(q * n / 2048)) for p, q, n in ((y0, y1, h), (x0, x1, w))); a[b][V[b] < 230] = (232, 234, 236)
    return Image.fromarray(a)

def a320(im):
    """The factory primer (olive, tan, blue) becomes white and light grey, the fin two blues. Panel lines and dirt stay."""
    im = im.convert("RGB"); a = np.asarray(im); h, w = a.shape[:2]; q = im.resize((w // 8, h // 8), Image.BOX).filter(ImageFilter.MedianFilter(9)).resize((w, h), Image.BILINEAR); base = np.asarray(q).max(2)
    V = a.max(2); m = a.min(2); sat = (V.astype(np.int16) - m) * 100 // np.maximum(V, 1); primer = (sat > 13) & (a[..., 0] >= a[..., 2]) & (a[..., 1].astype(np.int16) * 100 > V.astype(np.int16) * 78); blue = (sat > 20) & (a[..., 2] > a[..., 0].astype(np.int16) + 25)
    Y, X = np.ogrid[:h, :w]; y, x = Y / h, X / w; body = y < 0.43; fin = (y > 0.428) & (y < 0.64) & (x > 0.75); out = a.copy()
    shade = np.clip(V.astype(np.int32) * 100 // np.maximum(base, 1), 45, 104)
    def put(mask, rgb):
        for i, c in enumerate(rgb): out[..., i][mask] = np.clip(c * shade[mask] // 100, 0, 255)
    put(primer & body, (240, 241, 243)); put(primer & ~body & ~fin, (205, 208, 212)); put(blue & body, (214, 217, 221)); black = V < 40
    out[black & body & (x > 0.32) & (x < 0.6) & (y > 0.11) & (y < 0.315)] = (214, 217, 221); out[black & body & (x < 0.032) & (y > 0.1) & (y < 0.33)] = (232, 234, 236)
    out[primer & fin] = (38, 108, 190); out[black & fin] = (16, 48, 104)
    k = 1600 * 0.45 / 720 / 1600; return erase(a320_nose(Image.fromarray(out)), (1036 / 1600, 176 * 0.45 / 720, 1114 / 1600, 198 * 0.45 / 720), (1036 / 1600, 493 * 0.45 / 720, 1114 / 1600, 515 * 0.45 / 720))

c = lambda *b: [tuple(v / 640 for v in q) for q in b]
PAINT = {
    "c172p": {"fuselage.png": lambda im: erase(im, *c((410, 92, 497, 118), (93, 436, 177, 463))), "tail.png": lambda im: erase(im, *c((350, 25, 372, 46), (63, 285, 86, 306))), "wing.png": lambda im: erase(im, *c((49, 42, 88, 160), (49, 478, 88, 595)))},
    "dhc6": {"D-IVER.png": lambda im: erase(im, *[tuple(v / 400 for v in q) for q in ((273.6, 71.6, 305, 79), (93.6, 136.2, 125.4, 144), (32, 369.5, 78, 384))])},
    "a320": {"Fuse-Main.png": a320},
}
