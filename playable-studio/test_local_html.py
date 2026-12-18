import unittest

from local_html import prepare_local_html


class LocalHTMLTest(unittest.TestCase):
    def test_only_executable_modules_are_wrapped(self):
        packed = '<script type="application/octet-stream">abc\r\n123 &amp; crossorigin</script>'
        src = packed + """<link rel="modulepreload" href="old.js">
<script nonce="abc" type=module crossorigin>await Promise.resolve();</script>
<img alt="keep crossorigin here" crossorigin="anonymous">"""
        for gate in (None, 'studioLunaReady'):
            with self.subTest(gate=gate):
                result = prepare_local_html(src, gate)
                self.assertIn(packed, result)
                self.assertIn('<script nonce="abc">', result)
                self.assertIn('<img alt="keep crossorigin here">', result)
                self.assertNotIn('modulepreload', result)
                self.assertEqual('await window.studioLunaReady' in result, bool(gate))

    def test_unbundled_inputs_report_an_error(self):
        for src in ('<script type="module" src="./game.js"></script>',
                    '<script type="module">import "./game.js";</script>'):
            with self.assertRaises(ValueError):
                prepare_local_html(src)
