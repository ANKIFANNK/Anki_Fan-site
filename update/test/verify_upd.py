import struct, sys, zlib
b = open(sys.argv[1], 'rb').read()
n = len(b) // 512
tot = 0; csum = 0; man = None; nos = set(); typ_count = {}
for i in range(n):
    k = b[i*512:(i+1)*512]
    assert struct.unpack('<II', k[:8]) == (0x494B4E41, 0x32445055) and struct.unpack('<I', k[508:])[0] == 0x3E4B4E41
    c = struct.unpack('<I', k[488:492])[0]
    assert zlib.crc32(k[:488]) & 0xFFFFFFFF == c
    t, _, tgt, sz, no, total, gen = struct.unpack('<HHIIIII', k[8:32])
    nos.add(no); typ_count[t] = typ_count.get(t, 0) + 1
    assert total == n and gen == 0xCAFEBABE
    if t == 0: man = struct.unpack('<6I', k[32:56])
    else: csum = (csum + c) & 0xFFFFFFFF
assert nos == set(range(n)) and man[3] == csum, (man, csum)
print('verified', n, 'blocks', typ_count, 'manifest', man)
