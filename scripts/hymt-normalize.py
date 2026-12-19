"""Build an offline Traditional-to-Simplified comparison table from OpenCC."""
from pathlib import Path
import sys
import json
from zipfile import ZipFile
root=Path(sys.argv[1])
with ZipFile(sys.argv[2]) as z:
    chars=next(p for p in z.namelist() if p.endswith('/TSCharacters.txt'))
    table={}
    for line in z.read(chars).decode('utf-8-sig').splitlines():
        if line and not line.startswith('#'):
            key,value=line.split('\t')
            table[key]=value.split()[0]
    assert table['經']=='经' and table['濟']=='济'
    (root/'ts.json').write_text(json.dumps(table,ensure_ascii=False))
    license_path=next(p for p in z.namelist() if 'dist-info/LICENSE' in p)
    (root/'OpenCC-LICENSE.txt').write_bytes(z.read(license_path))
with (root/'NOTICE.txt').open('a') as notice:
    notice.write('OpenCC TSCharacters dictionary, converted to a first-variant lookup table from opencc-python-reimplemented 0.1.7. https://github.com/BYVoid/OpenCC (Apache-2.0)\n')
