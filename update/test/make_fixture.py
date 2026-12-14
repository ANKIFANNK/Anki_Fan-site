"""Node の結果と比べるための入力と、Python の出力を json にする。
  ANKI_FAN で: python <このファイル> 出力.json
"""
import json, os, random, sys
sys.path.insert(0, r"C:\Users\nojima\Documents\PlatformIO\Projects\ANKI_FAN")
import io, contextlib
import flash_panels as fp
from ankifan_tool import updfile
from ankifan_tool.payloads import Payload

random.seed(7)
rb = lambda n: bytes(random.getrandbits(8) for _ in range(n))
firmware = rb(20003)
payloads = [Payload("a", 0x00100000, rb(150000)), Payload("b", 0x0060F000, rb(70001)), Payload("c", 0x00C00000 - 0x20000, b"")][:2]
names = ["猫", "dog", "とても長い名前がここに入ります。三十一バイトを超えます" * 2]
panels = [(n, rb(15000)) for n in names]
with contextlib.redirect_stdout(io.StringIO()):
    pout = fp.build([(n, d) for n, d in panels])
gen, dg = 0x12345678, 2
upd = updfile.build(firmware, payloads + [Payload("p", 0x00C00000, pout)], gen, dg)
# Node 側は panels と payloads を別に作るので、同じ並びで upd を作り直す入力を渡す
json.dump({
    "firmware": firmware.hex(),
    "payloads": [{"label": p.label, "addr": p.addr, "data": p.data.hex()} for p in payloads]
                + [{"label": "p", "addr": 0x00C00000, "data": pout.hex()}],
    "panels": [{"name": n, "data": d.hex()} for n, d in panels],
    "panels_out": pout.hex(), "gen": gen, "data_gen": dg, "upd_out": upd.hex(),
}, open(sys.argv[1], "w"))
print("fixture", len(upd))
