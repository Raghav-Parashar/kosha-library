# Writes a Y4M video (640x480, 10 frames) showing an EAN-13 barcode, for Chrome's fake camera.
import sys
code = sys.argv[1]; out = sys.argv[2]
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
W, H, m = 640, 480, 4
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
