"""Install the pinned official Kiwi WASM and matching model into each build."""
import base64
import hashlib
import json
import os
from pathlib import Path, PurePosixPath
import shutil
import tarfile
import tempfile
from urllib.request import urlopen

ROOT = Path(__file__).resolve().parents[1]
INFO = ROOT / 'packages/shared/third_party/Kiwi-build-info.json'


def file_hash(path, algorithm='sha256'):
    with path.open('rb') as stream:
        return hashlib.file_digest(stream, algorithm).hexdigest()


def download_verified(url, expected, cache):
    algorithm, digest = expected.split(':', 1)
    cache.mkdir(parents=True, exist_ok=True)
    path = cache / PurePosixPath(url).name
    if path.exists():
        if file_hash(path, algorithm) == digest:
            return path
        raise ValueError(f'Untrusted cached Kiwi asset: {path}')
    fd, tmp = tempfile.mkstemp(dir=cache, prefix=path.name + '.')
    try:
        with os.fdopen(fd, 'wb') as output, urlopen(url, timeout=180) as response:
            shutil.copyfileobj(response, output)
        temporary = Path(tmp)
        if file_hash(temporary, algorithm) != digest:
            raise ValueError(f'Kiwi asset integrity check failed: {url}')
        os.replace(temporary, path)
        return path
    finally:
        Path(tmp).unlink(missing_ok=True)


def install(stage):
    info = json.loads(INFO.read_text())
    version = info['engine']['version']
    engine = info['engine']
    model = info['model']
    if model['release'] != 'v' + version:
        raise ValueError('Kiwi engine and model versions differ')
    cache = Path(os.environ.get('KRA_KIWI_CACHE', ROOT / '.work/kiwi-downloads'))
    sha512 = base64.b64decode(engine['integrity'].removeprefix('sha512-'), validate=True).hex()
    code = download_verified(engine['url'], 'sha512:' + sha512, cache)
    data = download_verified(model['url'], model['digest'], cache)
    expected = info['bundled_files']
    # Stage only the explicitly pinned members; never unpack arbitrary tar paths.
    with tempfile.TemporaryDirectory(prefix='kiwi-overlay-') as tmp:
        overlay = Path(tmp)
        for archive_path, prefix, destination in [(code, 'package/dist/', 'runtime/kiwi/'),
                                                   (data, 'models/cong/base/', 'runtime/models/')]:
            with tarfile.open(archive_path, 'r:gz') as archive:
                members = {}
                for member in archive:
                    if not member.isfile() or not member.name.startswith(prefix):
                        continue
                    name = destination + member.name[len(prefix):]
                    if name not in expected:
                        continue
                    if name in members:
                        raise ValueError(f'Duplicate Kiwi archive member: {name}')
                    members[name] = member
                for name, member in members.items():
                    target = overlay / name
                    target.parent.mkdir(parents=True, exist_ok=True)
                    with archive.extractfile(member) as source, target.open('wb') as output:
                        shutil.copyfileobj(source, output)
        with tarfile.open(code, 'r:gz') as archive:
            metadata = json.load(archive.extractfile('package/package.json'))
        if (metadata.get('name'), metadata.get('version'), metadata.get('type'), metadata.get('license')) != ('kiwi-nlp', version, 'module', 'Apache-2.0'):
            raise ValueError('Unexpected Kiwi npm package metadata')
        (overlay / 'runtime/kiwi/package.json').write_text('{"type":"module"}\n')
        for name, digest in expected.items():
            target = overlay / name
            if not target.is_file() or file_hash(target) != digest:
                raise ValueError(f'Kiwi bundled member checksum mismatch: {name}')
        for folder in ('runtime/kiwi', 'runtime/models'):
            shutil.rmtree(stage / folder, ignore_errors=True)
            shutil.copytree(overlay / folder, stage / folder)
    assets_path = stage / 'runtime/assets.json'
    assets = json.loads(assets_path.read_text())
    assets.update(kiwi_version=version, kiwipiepy_model=version, kiwi_model_version=version,
                  model_source=model['url'], model_type='cong',
                  model_files=sorted(name.removeprefix('runtime/models/') for name in expected
                                     if name.startswith('runtime/models/')))
    assets_path.write_text(json.dumps(assets, ensure_ascii=False, indent=2) + '\n')


def verify_zip(archive, prefix):
    info = json.loads(INFO.read_text())
    assets = json.loads(archive.read(f'{prefix}/runtime/assets.json'))
    version = info['engine']['version']
    if any(assets[key] != version for key in ('kiwi_version', 'kiwipiepy_model', 'kiwi_model_version')):
        raise ValueError('Packaged Kiwi version metadata mismatch')
    model_files = {name.removeprefix('runtime/models/') for name in info['bundled_files']
                   if name.startswith('runtime/models/')}
    if set(assets['model_files']) != model_files:
        raise ValueError('Packaged Kiwi model manifest mismatch')
    for name, expected in info['bundled_files'].items():
        with archive.open(f'{prefix}/{name}') as stream:
            if hashlib.file_digest(stream, 'sha256').hexdigest() != expected:
                raise ValueError(f'Packaged Kiwi file mismatch: {name}')
