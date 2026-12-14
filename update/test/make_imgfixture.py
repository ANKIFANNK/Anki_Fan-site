import json, sys
sys.path.insert(0, r"C:\Users\nojima\Documents\PlatformIO\Projects\ANKI_FAN")
import numpy as np
from ankifan_tool import imgconv as ic
rng = np.random.default_rng(3)
x = np.linspace(0, 255, 400)[None, :].repeat(300, 0)
y = np.linspace(0, 255, 300)[:, None].repeat(400, 1)
a = np.clip((x + y) / 2 + rng.normal(0, 20, (300, 400)), 0, 255).round().astype(np.uint8).astype(np.float32)
out = {"gray": bytes(a.astype(np.uint8).flatten()).hex()}
for algo in ["threshold", "bayer", "floyd", "atkinson"]:
    out[algo] = ic.to_bytes(ic.binarize(a, algo, 128)).hex()
json.dump(out, open(sys.argv[1], "w"))
