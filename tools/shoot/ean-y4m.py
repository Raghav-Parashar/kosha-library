# Writes a Y4M video (640x480, 10 frames) of a barcode, for Chrome's fake camera: EAN-13 for a
# 13-digit ISBN, Code 128 (set B) for anything else, such as a card number or a copy's barcode.
# usage: python3 ean-y4m.py <code> <out.y4m>
import sys
code = sys.argv[1]; out = sys.argv[2]
def ean13(code):
    L = ["0001101","0011001","0010011","0111101","0100011","0110001","0101111","0111011","0110111","0001011"]
    G = ["0100111","0110011","0011011","0100001","0011101","0111001","0000101","0010001","0001001","0010111"]
    R = ["1110010","1100110","1101100","1000010","1011100","1001110","1010000","1000100","1001000","1110100"]
    P = ["LLLLLL","LLGLGG","LLGGLG","LLGGGL","LGLLGG","LGGLLG","LGGGLL","LGLGLG","LGLGGL","LGGLGL"]
    d = [int(c) for c in code]
    bits = "101"
    for i, k in enumerate(P[d[0]]): bits += (L if k == "L" else G)[d[i+1]]
    bits += "01010"
    for x in d[7:]: bits += R[x]
    bits += "101"
    return bits


# Code 128 bar and space widths for values 0-105, then the stop pattern.
C128 = """212222 222122 222221 121223 121322 131222 122213 122312 132212 221213 221312 231212 112232 122132
122231 113222 123122 123221 223211 221132 221231 213212 223112 312131 311222 321122 321221 312212 322112
322211 212123 212321 232121 111323 131123 131321 112313 132113 132311 211313 231113 231311 112133 112331
132131 113123 113321 133121 313121 211331 231131 213113 213311 213131 311123 311321 331121 312113 312311
332111 314111 221411 431111 111224 111422 121124 121421 141122 141221 112214 112412 122114 122411 142112
142211 241211 221114 413111 241112 134111 111242 121142 121241 114212 124112 124211 411212 421112 421211
212141 214121 412121 111143 111341 131141 114113 114311 411113 411311 113141 114131 311141 411131 211412
211214 211232 2331112""".split()


def code128(code):
    values = [104] + [ord(c) - 32 for c in code]
    check = (104 + sum(i * v for i, v in enumerate(values[1:], 1))) % 103
    bits = ""
    for v in values + [check, 106]:
        for i, w in enumerate(C128[v]):
            bits += ("1" if i % 2 == 0 else "0") * int(w)
    return bits


bits = ean13(code) if len(code) == 13 and code.isdigit() else code128(code)
W, H = 640, 480
m = min(4, 600 // len(bits))
bw = len(bits) * m
x0 = (W - bw) // 2
y0, y1 = 150, 330
Y = bytearray([235]) * (W * H)
for y in range(y0, y1):
    for i, b in enumerate(bits):
        if b == "1":
            s = y * W + x0 + i * m
            Y[s:s+m] = bytes([16]) * m
UV = bytes([128]) * (W * H // 4)
with open(out, "wb") as f:
    f.write(f"YUV4MPEG2 W{W} H{H} F10:1 Ip A1:1 C420jpeg\n".encode())
    for _ in range(10):
        f.write(b"FRAME\n"); f.write(Y); f.write(UV); f.write(UV)
