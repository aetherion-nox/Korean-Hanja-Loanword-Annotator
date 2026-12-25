"""Exercise persisted Web lookups against the normal Python dictionary service."""
import json
import sqlite3
import sys
import unittest
from unittest.mock import patch

import test_quantity_bonus as fixture
sys.path.insert(0, str(fixture.ROOT / 'python/browser-support'))
import browser_bridge as bridge
from app.services.dictionary import DictionaryService


class StartupIndex(unittest.IsolatedAsyncioTestCase):
    add = fixture.Tests.add

    async def asyncSetUp(self):
        await fixture.Tests.asyncSetUp(self)
        self.add('이산화 탄소', '二酸化炭素', '명사', 'gas')
        self.add('한자 문화권', '漢字文化圈', '명사', 'phrase')
        self.add('학교-생활', '學校生活', '명사', 'school')
        self.add('-라면', '라면', '명사', 'suffix')
        self.add('사전-', '事前', '명사', 'prefix')
        self.original = bridge.DB_PATH
        bridge.DB_PATH = str(self.path)
        self.restart()
        fake = patch('backend.analysis.TokenizerService', return_value=fixture.tokenizer())
        fake.start()
        self.addCleanup(fake.stop)
        self.output = self.path.with_suffix('.bin')

    def restart(self):
        bridge._engine = None
        bridge._stats_cache.clear()
        bridge.set_startup()

    async def asyncTearDown(self):
        self.restart()
        bridge.DB_PATH = self.original
        await fixture.Tests.asyncTearDown(self)

    async def prepare(self):
        status = await bridge.status()
        await bridge.request({'action':'warmup'})
        exporter = bridge.export_startup(self.output)
        with self.assertRaises(StopIteration) as done:
            while True:
                next(exporter)
        self.assertTrue(done.exception.value)
        return status

    async def test_restore_preserves_every_key_and_skips_all_four_scans(self):
        status = await self.prepare()
        old = bridge._engine.dictionary
        maps = (old._collocations, old._edge_alias_index,
                old._phrase_index.phrases, old._phrase_index.children)
        self.assertTrue(all(maps))
        self.restart()
        bridge.set_startup(self.output)
        with patch.multiple(DictionaryService, **{
            name:unittest.mock.AsyncMock(side_effect=AssertionError(name))
            for name in ('get_stats','load_collocations','_load_edge_alias_index','load_phrase_index')
        }):
            self.assertEqual(await bridge.status(),status)
            await bridge.request({'action':'warmup'})
        pairs, aliases, phrases = bridge._startup_maps
        for source, restored in zip(maps,(pairs,aliases,phrases.phrases,phrases.children)):
            for key, expected in source.items():
                self.assertIn(key, restored)
                self.assertEqual(restored.get(key), json.loads(json.dumps(expected)))
            self.assertNotIn('missing-key', restored)
        result = await bridge.analyze('2주',dict(hanja=True,loanword=True))
        self.restart()
        reference = await bridge.analyze('2주',dict(hanja=True,loanword=True))
        for item in (result,reference):
            item['stats'].pop('timings_ms',None)
        self.assertEqual(result,reference)

    async def test_changed_database_or_broken_header_uses_normal_dictionary(self):
        await self.prepare()
        with sqlite3.connect(self.path) as db:
            db.execute("UPDATE import_metadata SET sha256='replacement'")
        for broken in (False,True):
            self.restart()
            if broken:
                self.output.write_bytes(b'broken')
            bridge.set_startup(self.output)
            self.assertEqual((await bridge.status())['dictionary_fingerprint'],'replacement')
            self.assertIsNone(bridge._startup_maps)
            await bridge.request({'action':'warmup'})
            self.assertTrue(bridge._engine.dictionary._phrase_index.children)


if __name__=='__main__':
    unittest.main()
