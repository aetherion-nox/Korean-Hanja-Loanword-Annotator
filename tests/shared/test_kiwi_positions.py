"""Verify inverse UTF-16 offsets without a machine-dependent timing limit."""
from pathlib import Path
import sys
import unittest
from unittest.mock import patch

sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'python/browser-support'))
import kiwipiepy as adapter


class KiwiPositions(unittest.TestCase):
    def test_every_boundary_and_invalid_surrogate_interior(self):
        for text in ('', '학교', '😀𠀀한😀ABC𠀀', '가\ud800나'):
            positions=adapter._surrogate_interiors(text)
            units=0
            for index,char in enumerate(text):
                self.assertEqual(adapter.python_offset(text,units,positions),index)
                if ord(char)>0xffff:
                    with self.assertRaisesRegex(ValueError,'splits'):
                        adapter.python_offset(text,units+1,positions)
                    units+=1
                units+=1
            self.assertEqual(adapter.python_offset(text,units,positions),len(text))
            for invalid in (-1,units+1,1.5,None):
                with self.assertRaises(ValueError):
                    adapter.python_offset(text,invalid,positions)

    def test_single_index_for_many_out_of_order_overlapping_tokens(self):
        text='😀학교'*4000
        rows=[dict(position=4*i+2,length=2,str='학교',tag='NNG') for i in reversed(range(4000))]
        rows.extend([dict(start=0,len=4,form='😀학교',tag='NNP'),dict(start=2,len=0,form='',tag='NNG')])
        with patch.object(adapter,'_callback',return_value={'tokens':rows}), \
             patch.object(adapter,'_surrogate_interiors',wraps=adapter._surrogate_interiors) as builds:
            tokens=adapter.Kiwi().tokenize(text)
        builds.assert_called_once_with(text)
        self.assertEqual([(t.start,t.len) for t in tokens],[(3*i+1,2) for i in reversed(range(4000))]+[(0,3),(1,0)])

if __name__=='__main__':
    unittest.main()
