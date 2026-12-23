"""Single set of quantized weights, two execution graphs for WebGPU and WASM."""
from pathlib import Path
import json
import shutil
import numpy as np
import onnx
from onnx import helper, external_data_helper
import onnxruntime as ort
from onnxruntime.quantization import quantize_dynamic, QuantType
import torch
from model import EXAMPLES, load


class Encoder(torch.nn.Module):
    def __init__(self, model):
        super().__init__()
        self.norm = model.encoder.embeddings.LayerNorm
        self.stack = model.encoder.encoder
        self.head = model.head

    def forward(self, vectors, mask):
        hidden = self.stack(self.norm(vectors), attention_mask=mask, return_dict=False)[0]
        return self.head(hidden[:, 0]).flatten()


def pack(folder):
    # The CPU exporter uses per-output-channel int8 weights. Use those same
    # tensors as constant DequantizeLinear inputs in the GPU graph. ORT folds
    # those constants once, leaving ordinary float MatMuls on WebGPU.
    src, cpu = onnx.load('encoder.onnx'), onnx.load('dynamic.onnx')
    tensors = {t.name: t for t in cpu.graph.initializer}
    shared = {}
    nodes = []
    for t in list(src.graph.initializer):
        name = t.name
        if name == 'head.weight' or name + '_quantized' not in tensors:
            continue
        assert len(t.dims) == 2, name
        names = [name + suffix for suffix in ('_quantized', '_scale', '_zero_point')]
        for n in names:
            shared[n] = tensors[n]
        src.graph.initializer.remove(t)
        nodes.append(helper.make_node('DequantizeLinear', names, [name], axis=1))
    assert len(nodes) >= 72, len(nodes)
    src.graph.initializer.extend(shared.values())
    original = list(src.graph.node)
    del src.graph.node[:]
    src.graph.node.extend(nodes + original)
    offsets = {}
    with (folder / 'weights.bin').open('wb') as stream:
        for n, t in shared.items():
            if len(t.raw_data) < 4096:
                continue
            offsets[n] = (stream.tell(), len(t.raw_data))
            stream.write(t.raw_data)
    for graph, name in ((src, 'gpu'), (cpu, 'cpu')):
        for t in graph.graph.initializer:
            if t.name in offsets:
                offset, length = offsets[t.name]
                external_data_helper.set_external_data(t, location='weights.bin', offset=offset, length=length)
                t.ClearField('raw_data')
        path = folder / (name + '.onnx')
        path.write_bytes(graph.SerializeToString())
        onnx.checker.check_model(str(path))
        print(name, path.stat().st_size)
    assert 80_000_000 < (folder / 'weights.bin').stat().st_size < 90_000_000


def main():
    root, tok, model = load()
    out = Path('wsd-assets')
    out.mkdir(exist_ok=True)
    for name in ('tokenizer.json','tokenizer_config.json'):
        shutil.copyfile(root / name, out / name)
    # The original 250k-word table alone exceeds many mobile GPU buffer limits.
    # Keep it on the host. Expand only the rows referenced in this batch.
    emb = model.encoder.embeddings
    words = emb.word_embeddings.weight.detach().numpy()
    scale = np.maximum(np.max(np.abs(words), axis=1), 1e-8) / 127
    packed = np.rint(words / scale[:, None]).astype(np.int8)
    pos = (emb.position_embeddings.weight[2:130] + emb.token_type_embeddings.weight[0]).detach().numpy()
    assert packed.shape[1] == 768 and pos.shape == (128,768)
    packed.tofile(out/'words.i8')
    scale.astype('<f4').tofile(out/'scales.f32')
    pos.astype('<f4').tofile(out/'positions.f32')
    batch = tok([x for x, choices in EXAMPLES for _ in choices],
                [c for _, choices in EXAMPLES for c in choices], padding=True,
                return_token_type_ids=False, return_tensors='pt')
    ids = batch.input_ids.numpy()
    vectors = torch.from_numpy(packed[ids] * scale[ids,None] + pos[:ids.shape[1]])
    mask = (batch.attention_mask[:,None,None,:].float()-1)*10000
    with torch.inference_mode():
        baseline = model(**batch).numpy()
        sub = Encoder(model).eval()
        approx = sub(vectors,mask).numpy()
        print('reference',baseline,'packed embeddings',approx, flush=True)
        torch.onnx.export(sub,(vectors,mask),'encoder.onnx',input_names=['vectors','mask'],output_names=['scores'],
                          dynamic_axes={'vectors':{0:'batch',1:'tokens'},'mask':{0:'batch',3:'tokens'},'scores':{0:'batch'}},
                          opset_version=17,dynamo=False)
    quantize_dynamic('encoder.onnx','dynamic.onnx',op_types_to_quantize=['MatMul'],
                     weight_type=QuantType.QInt8,per_channel=True)
    pack(out)
    for name in ['gpu','cpu']:
        opts=ort.SessionOptions()
        opts.graph_optimization_level=ort.GraphOptimizationLevel.ORT_ENABLE_BASIC
        sess=ort.InferenceSession(str(out/(name+'.onnx')),opts,providers=['CPUExecutionProvider'])
        scores=sess.run(None,{'vectors':vectors.numpy(),'mask':mask.numpy()})[0]
        print(name,'logits',scores)
        assert np.isfinite(scores).all() and scores.shape==(5,)
        assert np.max(np.abs(scores-baseline)) < 2
        assert scores[0]>scores[1] and scores[2]>max(scores[3:])
    (out/'validation.json').write_text(json.dumps({'cases':EXAMPLES,'ids':ids.tolist(),'scores':scores.tolist()}))


if __name__=='__main__':
    main()
