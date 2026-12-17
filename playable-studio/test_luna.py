import json
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch
import zipfile

import server
import library
import playground as pg


class LunaExportTest(unittest.TestCase):
    def test_creative_settings_and_legacy_cache(self):
        fields = [
            dict(key="GlowOpacity", type="number", default=48, min=0, max=100, step=1, slider=True),
            dict(key="EnableTime", type="boolean", default=True),
            dict(key="cta", type="text", default="PLAY NOW"),
        ]
        for field in fields:
            field["lunaClass"] = "CozyRoom"
        html = ('<html><head><script type="application/json" id="playground-fields">'
                + json.dumps(dict(fields=fields)) + '</script></head><body></body></html>')
        db = dict(variants={"v": dict(version="a", name="test", values=dict(
                      GlowOpacity=70, EnableTime=False, cta="Try me"))},
                  versions={"a": dict(concept="c", source="source")},
                  concepts={"c": dict(app="game")},
                  apps={"game": dict(name="Game", ios="", android="https://example.org/game")},
                  packages={})
        with (tempfile.TemporaryDirectory() as tmp,
              patch.object(server, "OUTPUT", Path(tmp)),
              patch.object(pg.cloud, "publish"),
              patch.object(pg, "source", return_value=(html, pg.catalog(html, "Game"))),
              patch.object(library, "read", return_value=db),
              patch.object(library, "save")):
            def export():
                return library.prepare("v", server.build, ["luna"])[0]

            old = export()
            db["packages"]["v"]["rows"][0].pop("lunaFieldsVersion")
            new = export()
            self.assertNotEqual(old["id"], new["id"])
            self.assertEqual(new["id"], export()["id"])
            with zipfile.ZipFile(Path(tmp) / new["id"] / new["name"]) as archive:
                settings = json.loads(archive.read("playground.json"))["fields"]["CozyRoom"]
                self.assertEqual(settings["GlowOpacity"]["defaultValue"], 70)
                self.assertEqual(settings["GlowOpacity"]["constraints"]["value_max"], 100)
                self.assertEqual(settings["EnableTime"]["defaultValue"], 0)
                self.assertEqual(settings["cta"]["defaultValue"], ["Try me"])

    def test_plain_html(self):
        self.assertEqual(server.luna_fields("<html></html>", "Game"), {})
