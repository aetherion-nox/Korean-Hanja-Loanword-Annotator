"""Exploratory score audit on the identical released graphs, CPU provider.
Not a statistical benchmark or a learned KEEP classifier.
Each true homograph also yields a missing-correct-sense single-candidate case.
Held-out groups are kept separate by word. Run after export_web.py.
"""
from pathlib import Path
import argparse
import json
import numpy as np
import onnxruntime as ort
from tokenizers import Tokenizer

ROOT = Path(__file__).resolve().parent
MIXED = [
    ("손목시계", "그는 손목시계로 시간을 확인했다.", "손목時計"),
    ("인터넷망", "통신 장애 때문에 인터넷망이 끊겼다.", "internet網"),
    ("팬층", "이 배우는 폭넓은 팬층을 가지고 있다.", "fan層"),
    ("피자집", "친구와 피자집에 갔다.", "pizza집"),
    ("생고기", "익지 않은 생고기를 먹지 마라.", "生고기"),
    ("헛수고", "애썼지만 헛수고였다.", "헛受苦"),
    ("버스정류장", "버스정류장에서 기다렸다.", "bus停留場"),
    ("수도꼭지", "수도꼭지를 잠가 물을 아낀다.", "水道꼭지"),
]
# Mixed compounds are clear positives. Avoid calling invented spellings natural
# dictionary alternatives. A separate stress test can check such corrupt data.
def main():
    p=argparse.ArgumentParser()
    p.add_argument("--assets",type=Path,default=Path("wsd-assets"))
    p.add_argument("--output",type=Path,default=Path(".work/origin-scores.json"))
    args=p.parse_args()
    a=args.assets
    tokenizer=Tokenizer.from_file(str(a/"tokenizer.json"))
    words=np.memmap(a/"words.i8",mode="r",dtype=np.int8).reshape(-1,768)
    scale=np.memmap(a/"scales.f32",mode="r",dtype=np.float32)
    pos=np.memmap(a/"positions.f32",mode="r",dtype=np.float32).reshape(-1,768)
    def encode(s):return tokenizer.encode(s,add_special_tokens=False).ids
    cases=[]
    for i,(kind,word,yes,origin,no,other) in enumerate(json.loads((ROOT/"origin_cases.json").read_text())):
        # A single marked occurrence, as in the browser worker.
        for sentence,correct in [(yes,origin),(no,other)]:
            choices=[origin]+([other] if other is not None else [])
            cases.append(dict(group=kind,word=word,sentence=sentence,correct=correct,choices=choices,holdout=i%3==2))
    for word,sentence,origin in MIXED:
        cases.append(dict(group="mixed-extra",word=word,sentence=sentence,correct=origin,choices=[origin],holdout=True))
    opts=ort.SessionOptions();opts.intra_op_num_threads=4;opts.inter_op_num_threads=1
    for graph in ("cpu","gpu"):
        sess=ort.InferenceSession(str(a/(graph+".onnx")),sess_options=opts,providers=["CPUExecutionProvider"])
        for case in cases:
            word, sentence, choices=case["word"],case["sentence"],case["choices"]
            marked=sentence.replace(word,"【"+word+"】",1)
            pairs=[[0,*encode(marked),2,2,*encode(c),2] for c in choices]
            assert max(map(len,pairs))<=128
            length=max(map(len,pairs));ids=np.array([x+[1]*(length-len(x)) for x in pairs])
            mask=np.array([[0]*len(x)+[-10000]*(length-len(x)) for x in pairs],dtype=np.float32)[:,None,None,:]
            v=words[ids]*scale[ids,None]+pos[:length]
            case[graph]=sess.run(None,{"vectors":v.astype(np.float32),"mask":mask})[0].tolist()
        del sess
    args.output.write_text(json.dumps(cases,ensure_ascii=False,indent=2))
    for graph in ("cpu","gpu"):
        for split in (False,True):
            rows=[c for c in cases if c["holdout"]==split and c["group"]!="mixed-extra"]
            for threshold in (-2,-1,0,0.5,1,2):
                good=[s for c in rows for o,s in zip(c["choices"],c[graph]) if o==c["correct"]]
                bad=[s for c in rows for o,s in zip(c["choices"],c[graph]) if o!=c["correct"]]
                print(graph,"holdout" if split else "calibration",threshold,"accept",sum(s>=threshold for s in good),len(good),"reject",sum(s<threshold for s in bad),len(bad))
        for c in cases:
            if c["group"]=="mixed-extra":print(graph,c["word"],c[graph])
    print(args.output)
if __name__=="__main__":main()
