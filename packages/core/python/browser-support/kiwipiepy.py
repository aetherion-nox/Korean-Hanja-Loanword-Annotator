"""Kiwi WASM host adapter; classification stays in the unchanged tokenizer."""
import json
import re
from bisect import bisect_left
from types import SimpleNamespace
_callback = None

def configure(callback):
    global _callback
    _callback = callback

_astral = re.compile(r'[\U00010000-\U0010ffff]')

def _surrogate_interiors(text):
    # A supplementary code point contributes one extra UTF-16 unit. Its
    # second unit is never a legal boundary, including for zero-length tokens.
    return tuple(m.start() + i + 1 for i, m in enumerate(_astral.finditer(text)))

def python_offset(text, offset, interiors=None):
    if not isinstance(offset, int) or offset < 0:
        raise ValueError('Invalid Kiwi UTF-16 offset')
    if interiors is None:
        interiors = _surrogate_interiors(text)
    if offset > len(text) + len(interiors):
        raise ValueError('Kiwi offset exceeds source text')
    if not interiors:
        return offset
    before = bisect_left(interiors, offset)
    if before < len(interiors) and interiors[before] == offset:
        raise ValueError('Kiwi offset splits a surrogate pair')
    return offset - before

class Kiwi:
    def __init__(self, *args, **kwargs):
        if _callback is None:
            raise RuntimeError('Kiwi WASM tokenizer has not been configured')
    def tokenize(self, text):
        raw = _callback(text)
        if not isinstance(raw, (str, list, dict)) and hasattr(raw, 'to_py'):
            raw = raw.to_py()
        if isinstance(raw, str):
            raw = json.loads(raw)
        if isinstance(raw, dict):
            raw = raw['tokens']
        interiors = _surrogate_interiors(text)
        result = []
        for token in raw:
            position = token.get('position', token.get('start'))
            start = python_offset(text, position, interiors)
            length = token.get('len', token.get('length'))
            end = python_offset(text, position + length, interiors)
            result.append(SimpleNamespace(form=token.get('str', token.get('form')), tag=token['tag'], start=start, len=end-start))
        return result
