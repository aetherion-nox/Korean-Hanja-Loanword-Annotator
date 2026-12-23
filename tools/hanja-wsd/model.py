"""Run Qifeng Xu's Hanja-WSD Base, run6. See NOTICE.md."""
from pathlib import Path
import os
import shutil
import torch
from huggingface_hub import snapshot_download
from transformers import AutoModel, PreTrainedTokenizerFast

REPO = 'LinkinShan/hanja-wsd-base'
REV = '3318139cb0c8d4d23e0cd7cf00fe883c293d8c9d'
FILES = ['config.json', 'model.safetensors', 'head.pt', 'tokenizer.json', 'tokenizer_config.json']


def load():
    root = Path(snapshot_download(REPO, revision=REV, allow_patterns=FILES, token=False))
    tok = PreTrainedTokenizerFast(tokenizer_file=str(root / 'tokenizer.json'), pad_token='<pad>')
    model = Scorer(root).eval()
    return root, tok, model


class Scorer(torch.nn.Module):
    def __init__(self, root):
        super().__init__()
        self.encoder = AutoModel.from_pretrained(root, local_files_only=True, use_safetensors=True,
                                                   add_pooling_layer=False, attn_implementation='eager')
        self.head = torch.nn.Linear(self.encoder.config.hidden_size, 1)
        self.head.load_state_dict(torch.load(root / 'head.pt', map_location='cpu', weights_only=True))

    def forward(self, input_ids, attention_mask):
        first = self.encoder(input_ids=input_ids, attention_mask=attention_mask).last_hidden_state[:, 0]
        return self.head(first).flatten()


EXAMPLES = [('그녀는 아침마다 【화장】을 한다.', ['化粧', '火葬']),
            ('그는 【의사】를 분명히 밝혔다.', ['意思', '醫師', '義士'])]


def export():
    import json
    import numpy as np
    import onnxruntime as ort
    from onnxruntime.quantization import quantize_dynamic, QuantType
    root, tok, model = load()
    out = Path('wsd-assets')
    out.mkdir(exist_ok=True)
    for name in ['tokenizer.json', 'tokenizer_config.json']:
        shutil.copyfile(root / name, out / name)
    batch = tok([ctx for ctx, choices in EXAMPLES for _ in choices],
                [c for _, choices in EXAMPLES for c in choices], padding=True,
                return_token_type_ids=False, return_tensors='pt')
    with torch.inference_mode():
        baseline = model(**batch).numpy()
        print('Reference logits', baseline, flush=True)
        torch.onnx.export(model, (batch.input_ids, batch.attention_mask), 'base.onnx',
                          input_names=['input_ids', 'attention_mask'], output_names=['scores'],
                          dynamic_axes={'input_ids': {0:'batch', 1:'tokens'},
                                        'attention_mask': {0:'batch', 1:'tokens'}, 'scores': {0:'batch'}},
                          opset_version=17, dynamo=False)
    dest = out / 'run6.onnx'
    quantize_dynamic('base.onnx', str(dest), op_types_to_quantize=['MatMul', 'Gather'],
                     weight_type=QuantType.QInt8, per_channel=True)
    sess = ort.InferenceSession(str(dest), providers=['CPUExecutionProvider'])
    scores = sess.run(None, {key:value.numpy() for key,value in batch.items()})[0]
    print('INT8 logits', scores, dest.stat().st_size)
    assert np.isfinite(scores).all() and scores.shape == (5,)
    for row in [baseline, scores]:
        assert row[0] > row[1] and row[2] > max(row[3:])
    (out/'validation.json').write_text(json.dumps({'cases':EXAMPLES, 'ids':batch.input_ids.tolist(),
                                                  'scores':scores.tolist()}))


if __name__ == '__main__':
    export()
