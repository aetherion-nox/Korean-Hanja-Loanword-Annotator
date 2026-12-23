"""Optional loopback-only service. No web-server dependencies or text logs."""
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
import re
import threading
from time import perf_counter
from model import load, torch

PORT = 18791
DEVICE = 'cuda' if torch.cuda.is_available() else 'cpu'
LOCK = threading.Lock()


def encode(text):
    return tokenizer.encode(text, add_special_tokens=False)


def prepare(row):
    left, word, right, candidates = [row[k] for k in ('left', 'surface', 'right', 'candidates')]
    if not (isinstance(left, str) and isinstance(right, str) and max(len(left), len(right)) <= 120
            and re.fullmatch('[가-힣]{2,8}', word) and isinstance(candidates, list)
            and 2 <= len(candidates) <= 64 and all(isinstance(c, str) and len(c) == len(word) for c in candidates)):
        raise ValueError()
    tails = [encode(c) for c in candidates]
    budget = 124 - max(map(len, tails))
    while True:
        ids = encode(left + '【' + word + '】' + right)
        if len(ids) <= budget:
            return [[0, *ids, 2, 2, *tail, 2] for tail in tails]
        k = max(1, (len(ids) - budget + 1) // 2)
        if len(left) > len(right):
            left = left[k:]
        elif right:
            right = right[:-k]
        else:
            raise ValueError()


@torch.inference_mode()
def score(rows):
    if not isinstance(rows, list) or not 1 <= len(rows) <= 32 or sum(len(r['candidates']) for r in rows) > 64:
        raise ValueError()
    chunks = [prepare(row) for row in rows]
    ids = [seq for chunk in chunks for seq in chunk]
    width = max(map(len, ids))
    padded = torch.tensor([seq + [1]*(width-len(seq)) for seq in ids], device=DEVICE)
    mask = (padded != 1).long()
    with torch.autocast('cuda', dtype=torch.float16, enabled=DEVICE=='cuda'):
        values = model(padded, mask).float().cpu().tolist()
    pos = 0
    result = []
    for block in chunks:
        result.append(values[pos:pos+len(block)])
        pos += len(block)
    return result


class Handler(BaseHTTPRequestHandler):
    def log_message(self, *args):
        pass

    def setup(self):
        super().setup()
        self.connection.settimeout(10)

    def respond(self, status, **result):
        data = json.dumps(dict(model='run6', device=DEVICE, **result), allow_nan=False).encode()
        self.send_response(status)
        self.send_header('Content-Type', 'application/json')
        self.send_header('Cache-Control', 'no-store')
        self.send_header('Content-Length', str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def allowed(self):
        return self.headers.get('Host') == f'127.0.0.1:{PORT}' and (
            'Origin' not in self.headers or self.headers['Origin'].startswith('chrome-extension://'))

    def do_GET(self):
        self.respond(200 if self.allowed() and self.path == '/health' else 403)

    def do_POST(self):
        if (not self.allowed() or self.path != '/v1/hanja' or
                self.headers.get('X-KRA-Model') != 'run6' or self.headers.get_content_type() != 'application/json'):
            return self.respond(403)
        try:
            n = int(self.headers.get('Content-Length', '0'))
            if not 0 < n <= 131072:
                return self.respond(413)
            rows = json.loads(self.rfile.read(n))['rows']
            with LOCK:
                scores = score(rows)
            self.respond(200, scores=scores)
        except (KeyError, TypeError, ValueError):
            self.respond(400)
        except RuntimeError:
            self.respond(500)


if __name__ == '__main__':
    print('Loading LinkinShan/hanja-wsd-base, run6 ...', flush=True)
    _, tokenizer, model = load()
    model.to(DEVICE)
    if DEVICE == 'cuda':
        model.half()
    start = perf_counter()
    sample = score([dict(left='그는 ', surface='의사', right='를 분명히 밝혔다.', candidates=['意思', '醫師', '義士'])])[0]
    if sample[0] <= max(sample[1:]):
        raise RuntimeError('Hanja-WSD self-test failed')
    server = ThreadingHTTPServer(('127.0.0.1', PORT), Handler)
    print(f'Ready: {DEVICE} 127.0.0.1:{PORT} (warmup {(perf_counter()-start)*1000:.0f} ms). Keep this window open.', flush=True)
    server.serve_forever()
