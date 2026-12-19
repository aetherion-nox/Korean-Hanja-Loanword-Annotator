"""Identify legacy STQ headers in the SHA-pinned Tencent GGUF, without modifying it."""
import json
import math
from pathlib import Path
import struct
import sys

root = Path(sys.argv[1])
path = root / "model.gguf"
sizes = {0:1, 1:1, 2:2, 3:2, 4:4, 5:4, 6:4, 7:1, 10:8, 11:8, 12:8}
def read(fmt):
    return struct.unpack("<"+fmt, f.read(struct.calcsize("<"+fmt)))[0]
def skip(kind):
    if kind == 8:
        f.seek(read("Q"), 1)
    elif kind == 9:
        elem, n = read("I"), read("Q")
        if elem in sizes:
            f.seek(n*sizes[elem], 1)
        else:
            for _ in range(n):
                skip(elem)
    else:
        f.seek(sizes[kind], 1)

with path.open("rb") as f:
    assert f.read(4)==b"GGUF" and read("I")==3
    nt, nk = read("Q"), read("Q")
    for _ in range(nk):
        skip(8)
        skip(read("I"))
    rows=[]
    for _ in range(nt):
        name=f.read(read("Q")).decode()
        count=math.prod(read("Q") for _ in range(read("I")))
        header=f.tell()
        kind, offset=read("I"), read("Q")
        rows.append((offset,header,kind,count,name))
    data=(f.tell()+31)//32*32
rows.sort()
mapping=[]
for i,(offset,header,kind,count,name) in enumerate(rows):
    end=rows[i+1][0] if i+1<len(rows) else path.stat().st_size-data
    if kind<39:
        continue
    size=count//256*42
    print(name,kind,count,end-offset,size)
    assert count%256==0 and size<=end-offset<size+32 and kind<=43
    if kind!=43:
        mapping.append([header,kind])
assert mapping
print("Validated STQ headers:",len(mapping))
(root/"layout.json").write_text(json.dumps(mapping))
