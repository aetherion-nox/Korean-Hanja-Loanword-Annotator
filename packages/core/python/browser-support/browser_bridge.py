"""Host adaptation only: unchanged Python rules and importer run inside Pyodide."""
import asyncio
import contextlib
import io
import json
import os
from pathlib import Path
import runpy
import sys
import types

ROOT = Path(__file__).resolve().parents[2]
DB_PATH = '/dictionary/hanja_dict.db'
_engine = None
_stats_cache = {}
_progress_callback = None

def _report_progress(detail):
    """Post only confirmed interpreter milestones to the worker host."""
    if _progress_callback is None:return
    try:_progress_callback(json.dumps(detail,ensure_ascii=False))
    except Exception:pass  # UI telemetry must never change lexical analysis.

async def _to_thread(func, /, *args, **kwargs):
    return func(*args, **kwargs)

def configure(tokenizer, project_root=None, database=DB_PATH, progress_callback=None):
    """Install a synchronous JSON-producing Kiwi WASM callback in this worker."""
    global _engine, ROOT, DB_PATH, _progress_callback
    _progress_callback = progress_callback
    if project_root is not None: ROOT = Path(project_root)
    DB_PATH = database
    if str(ROOT) not in sys.path: sys.path.insert(0, str(ROOT))
    import kiwipiepy
    kiwipiepy.configure(tokenizer)
    asyncio.to_thread = _to_thread
    upstream = str(ROOT / 'backend' / 'upstream')
    if upstream not in sys.path:
        sys.path.insert(0, upstream)
    # The native bootstrap launches subprocesses. The browser only needs its
    # source-path setup; the unchanged CLI is invoked below in this interpreter.
    bootstrap = types.ModuleType('backend.bootstrap')
    bootstrap.ensure_environment = lambda: None
    sys.modules['backend.bootstrap'] = bootstrap
    _engine = None
    _stats_cache.clear()
    set_startup()

# Data-only index file. No Python objects or executable serialization.
# Partition large mappings so a cold start does not construct millions of
# Python objects. Only buckets touched by a lookup are decoded.
class _BucketMap:
    def __init__(self, stream, spec, kind):
        from functools import lru_cache
        self.stream = stream
        self.kind = kind
        self.count, self.offsets = spec
        self.compressed = self.count < 0
        if self.compressed:
            self.count = -1-self.count
        # Keep small collocation/alias tables hot. Even a short article can
        # touch every bucket. Large and compressed maps retain the old bound.
        capacity = 256 if (not self.compressed and kind in ('pairs', 'aliases')
                           and self.count <= 3072 and self.offsets[-1]-self.offsets[0] <= 131072) else 96
        self.read = lru_cache(maxsize=capacity)(self._read)

    def __bool__(self):
        return bool(self.count)

    def _read(self, bucket):
        begin, end = self.offsets[bucket:bucket + 2]
        if begin == end:
            return {}
        self.stream.seek(begin)
        raw = self.stream.read(end - begin)
        if self.compressed:
            import zlib
            result = {}
            for key, rows in json.loads(zlib.decompress(raw)):
                result.setdefault(tuple(key) if self.kind=='phrases' else key, []).extend(rows)
            return result
        values = json.loads(raw)
        if self.kind in ('pairs', 'phrases'):
            return {tuple(k): v for k, v in values}
        return dict(values)

    def __getitem__(self, key):
        return self.read(_bucket(key, len(self.offsets)-1))[key]

    def get(self, key, default=None):
        # Most (word, context) combinations are absent. Avoid raising a
        # Python exception on every negative dictionary probe.
        return self.read(_bucket(key, len(self.offsets)-1)).get(key, default)

    def __contains__(self, key):
        return self.get(key) is not None


def _bucket(key, size):
    import zlib
    word = '\0'.join(key) if isinstance(key, tuple) else key
    return zlib.crc32(word.encode('utf-8')) % size


def _pack(value):
    return json.dumps(value, ensure_ascii=False, separators=(',', ':')).encode('utf-8')


# Build bounded groups in dictionary order. Each checkpoint contains only
# data, including repeated keys that straddle group boundaries.
class _PhraseBuckets:
    def __init__(self, phrases):
        self.phrases = phrases
        self.groups = [bytearray() for _ in range(16384)]
        self.count = 0

    def add(self, rows):
        for key, values in rows:
            if self.phrases: key = tuple(key)
            group = self.groups[_bucket(key, len(self.groups))]
            if group:
                group.extend(b',')
            group.extend(_pack((key, values)))
            self.count += 1

    def finish(self):
        import zlib
        stream = io.BytesIO()
        offsets = [0]
        for i, group in enumerate(self.groups):
            if group:
                stream.write(zlib.compress(b'[' + group + b']', 1))
            self.groups[i] = None
            offsets.append(stream.tell())
        return _BucketMap(stream, (-1-self.count, offsets), 'phrases' if self.phrases else 'children')


async def _prepare_phrases(engine, cache):
    import sqlite3, zlib
    from types import SimpleNamespace
    from backend.spaced_phrases import PhraseIndex
    from pyodide.ffi import to_js
    phrase, child = _PhraseBuckets(True), _PhraseBuckets(False)
    identity = json.dumps([engine.fingerprint, engine.dictionary_metadata, _engine_version()],sort_keys=True)
    where = """origin_raw IS NOT NULL AND written_form GLOB '*[가-힣][^가-힣][가-힣]*'
               AND length(written_form) BETWEEN 3 AND 19"""
    with contextlib.closing(sqlite3.connect(Path(DB_PATH).as_uri()+'?mode=ro',uri=True)) as db:
        db.row_factory = sqlite3.Row
        total = db.execute('SELECT count(*) FROM entries WHERE '+where).fetchone()[0]
        done = reused = 0
        last = None
        while done < total:
            size = min(8192, total-done)
            restored = None
            key = str(done)
            try:
                value = await cache(key, identity, None)
                if value is not None:
                    chunk = json.loads(zlib.decompress(bytes(value.to_py())))
                    if chunk[:3] == [last, size, total]:
                        restored = chunk
            except Exception:
                pass
            if restored is None:
                tail = '' if last is None else ' AND id > ?'
                args = () if last is None else (last,)
                rows = db.execute('SELECT id,written_form,origin_raw,subject_category,semantic_category '
                                  'FROM entries WHERE '+where+tail+' ORDER BY id LIMIT 8192', args).fetchall()
                if len(rows) != size:
                    raise ValueError('Dictionary changed during phrase indexing')
                index = PhraseIndex(dict(row) for row in rows)
                end = rows[-1]['id']
                a, b = list(index.phrases.items()), list(index.children.items())
                try:
                    data = zlib.compress(_pack([last, size, total, end, a, b]), 1)
                    await cache(key, identity, to_js(bytearray(data)))
                except Exception:
                    _report_progress(dict(stage='index-warmup',index='phrase',event='write-failed'))
            else:
                _, _, _, end, a, b = restored
                reused += size
            phrase.add(a)
            child.add(b)
            last = end
            done += size
            _report_progress(dict(stage='index-warmup',index='phrase',event='checkpoint',
                                  processed=done,total=total,reused=reused))
    return SimpleNamespace(phrases=phrase.finish(),children=child.finish())


def _write_map(stream, mapping):
    if isinstance(mapping, _BucketMap) and mapping.compressed:
        base = stream.tell()
        mapping.stream.seek(0)
        while block := mapping.stream.read(1024*1024):
            stream.write(block)
            yield
        return -1-mapping.count, [base+x for x in mapping.offsets]
    size = min(65536, max(1, len(mapping) // 12))
    groups = [[] for _ in range(size)]
    for i, key in enumerate(mapping):
        groups[_bucket(key, size)].append(key)
        if i % 2048 == 2047:
            yield
    offsets = [stream.tell()]
    for i, group in enumerate(groups):
        if group:
            stream.write(_pack([(key, mapping[key]) for key in group]))
        offsets.append(stream.tell())
        if i % 32 == 31:
            yield
    return len(mapping), offsets


def build_query_db(source, output):
    """One-time derivative for the Web analyser. Keep the original import intact."""
    import sqlite3
    from contextlib import closing
    from app.schema import SCHEMA_SQL
    from app.database import validate_database
    source, output = Path(source).resolve(), Path(output).resolve()
    if source == output or output.exists():
        raise ValueError("Expected a new output path")
    # Never copy or run schema SQL from a user's DB. The analyser uses the
    # candidate rows, metadata, entries and definitions. Examples, translations
    # and the original JSON export remain available in the canonical database.
    with closing(sqlite3.connect(output, uri=True)) as db:
        db.executescript(SCHEMA_SQL)
        db.execute("PRAGMA journal_mode=OFF")
        db.execute("PRAGMA synchronous=OFF")
        db.execute("PRAGMA temp_store=MEMORY")
        db.execute("PRAGMA cache_size=-8192")
        db.execute("ATTACH DATABASE ? AS original", (source.as_uri()+'?mode=ro',))
        db.execute("PRAGMA trusted_schema=OFF")
        page_size = db.execute("PRAGMA main.page_size").fetchone()[0]
        limit = source.stat().st_size * 85 // 100
        for name in ('idx_entries_target_code','idx_entries_pos','idx_entries_origin'):
            db.execute('DROP INDEX IF EXISTS '+name)
        with db:
            for table in ('import_metadata','entries','senses','conversion_candidates'):
                fields = [row[1] for row in db.execute('PRAGMA main.table_info('+table+')')]
                projection = ','.join("''" if field == 'raw_json' else 'src.'+field for field in fields)
                # Move the cursor by row id, not OFFSET. Yield regularly so
                # in-place migration can share the worker with foreground work.
                last = None
                while True:
                    where = '' if last is None else 'WHERE src.id > ?'
                    args = () if last is None else (last,)
                    changed = db.execute(f'INSERT INTO main.{table} SELECT {projection} '
                                         f'FROM original.{table} AS src {where} ORDER BY src.id LIMIT 2048', args)
                    # Stop growing a second in-memory DB when the saving is too small.
                    if db.execute("PRAGMA main.page_count").fetchone()[0] * page_size >= limit:
                        return -1
                    if changed.rowcount < 2048:
                        break
                    last = db.execute(f'SELECT max(id) FROM main.{table}').fetchone()[0]
                    yield
        db.execute('DETACH DATABASE original')
    validate_database(output)
    return output.stat().st_size


_query_export = None


def query_slice():
    global _query_export
    if _query_export is None:
        _query_export = build_query_db(DB_PATH, '/data/annotation-query.db')
    try:
        next(_query_export)
        return 0
    except StopIteration as done:
        _query_export = None
        return done.value
    except Exception:
        _query_export = None
        raise


def export_startup(path):
    if not _engine or not _engine.dictionary or not _engine._ready:
        return False
    stats = getattr(_engine, 'startup_stats', None)
    if stats is None:
        return False
    d = _engine.dictionary
    if d._phrase_index is None or d._edge_alias_index is None or getattr(_engine, 'startup_maps', None) is not None:
        return False
    maps = (d._collocations, d._edge_alias_index, d._phrase_index.phrases, d._phrase_index.children)
    with open(path, 'wb') as f:
        directory = []
        for mapping in maps:
            directory.append((yield from _write_map(f, mapping)))
        header = _pack([_engine.fingerprint, _engine.dictionary_metadata, _engine_version(),
                        stats, directory])
        f.write(header)
        f.write(len(header).to_bytes(4, 'little'))
    return True


def _engine_version():
    from backend.analysis import ENGINE_VERSION
    return ENGINE_VERSION


_startup_file = None
_startup_maps = None
_exporter = None


def export_slice():
    """Yield to the worker queue between bounded groups of index rows."""
    from time import perf_counter
    global _exporter
    if _exporter is None:
        _exporter = export_startup('/data/startup-v1.bin')
    deadline = perf_counter() + 0.018
    try:
        while True:
            next(_exporter)
            if perf_counter() >= deadline:
                return 'more'
    except StopIteration as done:
        _exporter = None
        return 'ready' if done.value else 'skip'
    except Exception:
        _exporter = None
        raise


def _restore_startup(fingerprint, metadata):
    global _startup_file, _startup_maps
    path, _startup_file = _startup_file, None
    if not path:
        return None
    stream = open(path, 'rb')
    try:
        end = stream.seek(-4, 2)
        size = int.from_bytes(stream.read(4), 'little')
        stream.seek(end - size)
        saved, meta, version, stats, directory = json.loads(stream.read(size))
        if (saved, meta, version) != (fingerprint, metadata, _engine_version()):
            stream.close()
            return None
        from types import SimpleNamespace
        kinds = ('pairs', 'aliases', 'phrases', 'children')
        pairs, aliases, phrases, children = (
            _BucketMap(stream, spec, kind) for spec, kind in zip(directory, kinds, strict=True))
        _startup_maps = (pairs, aliases, SimpleNamespace(phrases=phrases, children=children))
        return stats
    except Exception:
        stream.close()
        return None


def set_startup(path=None):
    global _startup_file, _startup_maps, _exporter, _query_export
    if _query_export is not None:
        _query_export.close()
        _query_export = None
        Path('/data/annotation-query.db').unlink(missing_ok=True)
    if _exporter is not None:
        _exporter.close()
        _exporter = None
    _startup_file = path
    _startup_maps = None


async def _get_engine(db_path=None):
    global _engine
    db_path = db_path or DB_PATH
    from backend.analysis import Engine
    if _engine is None or str(_engine.db_path) != str(Path(db_path)):
        _engine = Engine(db_path)
        path = str(Path(db_path).resolve())
        _engine.startup_stats = next((v for k,v in _stats_cache.items() if k[0] == path), None)
        if _startup_maps is not None and Path(db_path).resolve() == Path(DB_PATH).resolve():
            _engine.startup_maps = _startup_maps
    await _engine.initialize()
    cache = globals().get('_phrase_cache')
    if cache is not None and _engine.dictionary is not None and _engine.dictionary._phrase_index is None:
        _report_progress(dict(stage='index-warmup',index='phrase',event='start'))
        _engine.dictionary._phrase_index = await _prepare_phrases(_engine, cache)
        _report_progress(dict(stage='index-warmup',index='phrase',event='done'))
    return _engine

async def analyze(text, modes, db_path=None, progress=None):
    if isinstance(modes, str): modes = json.loads(modes)
    engine=await _get_engine(db_path)
    if engine.dictionary is not None:
        async with engine.dictionary.reuse_read_connection():
            return await engine.analyze(text,modes,progress=progress)
    return await engine.analyze(text,modes,progress=progress)

def masked_native_ranges(targets, records, modes, pos_matches):
    """Only unanimous native senses protect an exact, source-aligned target.

    Missing headwords, uncertain POS, foreign/mixed origins and homographs
    remain open model targets. Missing origin on an existing dictionary entry
    follows the imported dictionary's native/no-origin convention.
    """
    import re
    from backend.loanwords import is_nonconversion_origin
    result=[]
    for target in targets:
        surface=target['surface']
        morphology=target.get('morphology',[])
        forms=[surface]
        tag=morphology[0]['tag'] if morphology else ''
        # Predicate stems can be inflected/allomorphic: use their Kiwi lemma
        # only for a single complete token, never for arbitrary substrings.
        if len(morphology)==1 and tag.split('-')[0] in ('VV','VA'):
            form=morphology[0]['form']
            if re.fullmatch(r'[가-힣]+',form):
                forms.append(form+'다')
        rows=[row for form in dict.fromkeys(forms) for row in records.get(form,[])]
        if modes.get('reviewPosFilter',True) is not False and tag:
            rows=[row for row in rows if pos_matches(tag,row.get('part_of_speech')) is not False]
        if rows and all(is_nonconversion_origin(row.get('origin_raw'),hanja=True,loanword=True) for row in rows):
            result.append([target['start'],target['end']])
    return result

async def masked_native_check(groups,modes,database):
    import re
    engine=await _get_engine(database)
    forms=[]
    for targets in groups:
        for target in targets:
            forms.append(target['surface'])
            morphology=target.get('morphology',[])
            if len(morphology)==1 and morphology[0]['tag'].split('-')[0] in ('VV','VA'):
                form=morphology[0]['form']
                if re.fullmatch(r'[가-힣]+',form):forms.append(form+'다')
    _report_progress({'stage':'analysis-phase','phase':'masked-native-lookup','event':'start'})
    async with engine.dictionary.reuse_read_connection():
        records={}
        unique=list(dict.fromkeys(forms))
        for offset in range(0,len(unique),500):
            records.update(await engine.lookup_entries(unique[offset:offset+500],filter_people=False))
            _report_progress({'stage':'analysis-phase','phase':'masked-native-lookup','event':'checkpoint','processed':min(offset+500,len(unique)),'total':len(unique)})
    return {'fingerprint':engine.fingerprint,'ranges':[masked_native_ranges(targets,records,modes,engine.disambiguation._pos_matches) for targets in groups]}

async def status(db_path=None):
    # Database state does not require a tokenizer or model initialization.
    import sqlite3
    from contextlib import closing
    from app.database import validate_database
    from app.services.dictionary import DictionaryService
    from backend.analysis import ENGINE_VERSION
    database = Path(db_path or DB_PATH).resolve()
    validate_database(database)
    with closing(sqlite3.connect(database.as_uri()+'?mode=ro',uri=True)) as connection:
        connection.row_factory = sqlite3.Row
        row = connection.execute('SELECT sha256,source_filename,data_version,total_entries,total_senses FROM import_metadata LIMIT 1').fetchone()
        if not row or not row['sha256']:
            raise ValueError('Database lacks dictionary import metadata; use the original dictionary importer.')
        metadata = {key:row[key] for key in row.keys() if key!='sha256'}
        fingerprint = row['sha256']
    def signature(path):
        try:
            info = path.stat()
            return (info.st_size, info.st_mtime_ns, info.st_ctime_ns) if info.st_size else None
        except FileNotFoundError:
            return None
    def snapshot():
        return (str(database), fingerprint, signature(database), signature(Path(str(database)+'-wal')))
    cache_key = snapshot()
    if cache_key not in _stats_cache:
        statistics = _restore_startup(fingerprint, metadata) if database == Path(DB_PATH).resolve() else None
        if statistics is None:
            statistics = await DictionaryService(str(database)).get_stats()
        _stats_cache.clear()
        cache_key = snapshot()
        _stats_cache[cache_key] = statistics
    return {'ready':True,'engine_version':ENGINE_VERSION,'dictionary_fingerprint':fingerprint,
            'dictionary_metadata':metadata,'dictionary':_stats_cache[cache_key],'runtime':'browser'}

async def import_database(source, db_path=None):
    """Validate a completed original-importer DB before atomically replacing it."""
    global _engine
    import sqlite3
    from contextlib import closing
    source = Path(source).resolve()
    destination = Path(db_path or DB_PATH).resolve()
    result = await status(source)
    with closing(sqlite3.connect(source.as_uri()+'?mode=ro',uri=True)) as connection:
        if connection.execute('PRAGMA quick_check').fetchall() != [('ok',)]:
            raise ValueError('Dictionary database integrity check failed.')
    destination.parent.mkdir(parents=True,exist_ok=True)
    os.replace(source,destination)
    _engine = None
    _stats_cache.clear()
    if destination == Path(DB_PATH).resolve():
        # The validated source was moved intact. Keep its already computed
        # counts until the next ordinary status check validates file identity.
        _stats_cache[(str(destination), result['dictionary_fingerprint'], None, None)] = result['dictionary']
    return {'imported':True,**result}

async def tokens(text, db_path=None):
    from dataclasses import asdict
    return [asdict(t) for t in await (await _get_engine(db_path)).tokens(text)]

class _Capture(io.StringIO):
    def reconfigure(self, **kwargs): pass

def import_dictionary(zip_path, db_path=None):
    """Run the pinned original importer; its staging preserves a prior DB on error."""
    global _engine
    db_path = db_path or DB_PATH
    source = ROOT / 'backend' / 'upstream' / 'scripts' / 'import_dictionary.py'
    Path(db_path).parent.mkdir(parents=True, exist_ok=True)
    old_argv = sys.argv[:]
    old_environment = os.environ.get('HANJA_DB_PATH')
    capture = _Capture()
    try:
        sys.argv = [str(source),str(zip_path)]
        os.environ['HANJA_DB_PATH'] = str(Path(db_path).resolve())
        with contextlib.redirect_stdout(capture), contextlib.redirect_stderr(capture):
            try: runpy.run_path(str(source),run_name='__main__')
            except SystemExit as exc:
                if exc.code not in (None,0):
                    raise RuntimeError('Dictionary import failed:\n'+capture.getvalue()[-12000:]) from exc
        _engine = None
        _stats_cache.clear()
        return {'imported':True, 'log':capture.getvalue()[-12000:]}
    finally:
        sys.argv = old_argv
        if old_environment is None: os.environ.pop('HANJA_DB_PATH',None)
        else: os.environ['HANJA_DB_PATH'] = old_environment

def compact_analysis_wire(result):
    """Remove repeated full-paragraph context only from the browser JSON wire."""
    if not isinstance(result,dict) or not isinstance(result.get('targets'),list):
        return result
    return {**result,'targets':[
        {key:value for key,value in target.items() if key!='context'}
        for target in result['targets']]}

async def analyze_json(text, modes, db_path=None): return json.dumps(await analyze(text,modes,db_path),ensure_ascii=False)
async def status_json(db_path=None): return json.dumps(await status(db_path),ensure_ascii=False)
def import_dictionary_json(zip_path, db_path=None): return json.dumps(import_dictionary(zip_path,db_path),ensure_ascii=False)

async def request(raw, join_at=0, join_tokens=None):
    message = json.loads(raw) if isinstance(raw,str) else raw
    action = message.get('action')
    if action in ('import','import-db'):
        set_startup()
    database = message.get('db_path', DB_PATH)
    if action == 'status' and not Path(database).is_file():
        result = {'ready':False,'runtime':'browser','dictionary':None}
    elif action in ('status','initialize'):
        result = await status(database)
    elif action == 'warmup':
        if _startup_maps is None:
            _report_progress({'stage':'index-warmup','index':'collocations','event':'start'})
        engine=await _get_engine(database)
        if engine.dictionary is not None:
            dictionary=engine.dictionary
            async with dictionary.reuse_read_connection():
                if dictionary._edge_alias_index is None:
                    _report_progress({'stage':'index-warmup','index':'edge-alias','event':'start'})
                    await dictionary._load_edge_alias_index(await dictionary.get_connection())
                    _report_progress({'stage':'index-warmup','index':'edge-alias','event':'done'})
                if dictionary._phrase_index is None:
                    _report_progress({'stage':'index-warmup','index':'phrase','event':'start'})
                    await dictionary.load_phrase_index()
                    _report_progress({'stage':'index-warmup','index':'phrase','event':'done'})
        result = {'ready':True,'preloaded':True}
    elif action == 'masked-native-check':
        result = await masked_native_check(message['targets'],message.get('modes',{}),database)
    elif action == 'analyze':
        text=message['text']
        _report_progress({'stage':'analysis-paragraph','event':'start','batchIndex':1,'batchTotal':1,
                          'sentenceCharacters':len(text)})
        result = compact_analysis_wire(await analyze(
            text,message.get('modes',{}),database,
            progress=lambda detail:_report_progress({'batchIndex':1,'batchTotal':1,**detail})))
        _report_progress({'stage':'analysis-paragraph','event':'done','batchIndex':1,'batchTotal':1,
                          'sentenceCharacters':len(text)})
    elif action == 'analyze-batch':
        texts=message.get('texts')
        if (not isinstance(texts,list) or not 1<=len(texts)<=12 or
                any(not isinstance(text,str) or len(text)>20000 for text in texts) or
                sum(len(text) for text in texts)>48000):
            raise ValueError('Invalid bounded local paragraph batch')
        engine=await _get_engine(database)
        # Only one analysis request runs at a time in the browser worker.
        # One SQLite connection across this batch avoids opening it on
        # every definition, proper-name and candidate query.
        async def run_batch():
            results=[]
            for index,text in enumerate(texts,1):
                # Only the Web tokenizer can run ahead. Keep one SQLite
                # connection, original batch indices and the same source order.
                if join_tokens is not None and index == join_at + 1:
                    await join_tokens()
                _report_progress({'stage':'analysis-paragraph','event':'start',
                                  'batchIndex':index,'batchTotal':len(texts),
                                  'sentenceCharacters':len(text)})
                detail=lambda event,idx=index:_report_progress(
                    {'batchIndex':idx,'batchTotal':len(texts),**event})
                analyzed=await engine.analyze(text,message.get('modes',{}),progress=detail)
                results.append(compact_analysis_wire(analyzed))
                _report_progress({'stage':'analysis-paragraph','event':'done',
                                  'batchIndex':index,'batchTotal':len(texts),
                                  'sentenceCharacters':len(text),
                                  'batchDoneUnique':index})
            return results
        if engine.dictionary is not None:
            async with engine.dictionary.reuse_read_connection():
                result=await run_batch()
        else:
            result=await run_batch()
    elif action == 'import-db':
        result = await import_database(message['path'],database)
    elif action == 'import':
        result = import_dictionary(message.get('zip_path',message.get('path')),database)
        result.update(await status(database))
    else:
        raise ValueError('Unknown browser engine action: '+str(action))
    return json.dumps(result,ensure_ascii=False)

async def initialize(db_path=None):
    return await status(db_path or DB_PATH)
