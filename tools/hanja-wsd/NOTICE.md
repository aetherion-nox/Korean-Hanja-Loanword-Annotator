# Hanja-WSD Base (run6)

Model and original method by Qifeng Xu (ORCID 0009-0009-1584-1519).
[Model card and weights](https://huggingface.co/LinkinShan/hanja-wsd-base) · [Original project](https://github.com/Evsio0n/hanja-wsd) · [Author](https://shan.ink).

The browser model is a conversion of revision 3318139cb0c8d4d23e0cd7cf00fe883c293d8c9d. The Korean Annotator project converted the model to a row-wise INT8 embedding table and two ONNX graphs sharing quantized encoder weights. WASM uses dynamic INT8 quantization. WebGPU runs floating-point operations with dequantized weights. The original and converted model are licensed under [Creative Commons Attribution-NonCommercial-ShareAlike 4.0 International](https://creativecommons.org/licenses/by-nc-sa/4.0/). Noncommercial use only. Retain attribution and this notice when redistributing the model. No author endorsement is implied.

The extension implementation remains GPL-3.0-only. ONNX Runtime and Hugging Face Tokenizers retain their respective licenses. No training corpus or author lexicon is included.
