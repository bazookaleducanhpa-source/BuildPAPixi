"""Prepare already bundled HTML for file-based ad network players."""
import re
import subprocess
from html.parser import HTMLParser


def prepare_local_html(source, gate=None):
    changes = []
    lines = [0] + [m.end() for m in re.finditer("\n", source)]

    class Scanner(HTMLParser):
        module_start = None

        def source_position(self):
            line, col = self.getpos()
            return lines[line-1] + col

        def handle_starttag(self, tag, attrs):
            attrs = dict(attrs)
            raw = self.get_starttag_text()
            pos = self.source_position()
            module = tag == "script" and (attrs.get("type") or "").lower() == "module"
            if tag == "link" and (attrs.get("rel") or "").lower() == "modulepreload":
                changes.append((pos, pos+len(raw), ""))
                return
            if not module and "crossorigin" not in attrs:
                return
            if module and "src" in attrs:
                raise ValueError("Bundle the module script into the standalone HTML before exporting.")
            # Tokenize complete attributes so quoted text and packed media stay intact.
            attr = r"""(\s+)([^\s=/>]+)(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+))?"""
            clean = re.sub(attr, lambda m: "" if m[2].lower() == "crossorigin" or
                           (module and m[2].lower()=="type") else m[0], raw)
            if module:
                self.module_start = pos+len(raw)
                clean += '\n(async function(){\n"use strict";\n'
                clean += 'if(document.readyState==="loading")await new Promise(r=>document.addEventListener("DOMContentLoaded",r,{once:true}));\n'
                if gate:
                    clean += f"await window.{gate};\n"
            changes.append((pos,pos+len(raw),clean))

        def handle_endtag(self, tag):
            if tag == "script" and self.module_start is not None:
                pos = self.source_position()
                code = source[self.module_start:pos]
                check = subprocess.run(["node","--check","-"], input='(async function(){"use strict";\n'+code+'\n})();',
                                       encoding="utf8",capture_output=True,timeout=30)
                if check.returncode:
                    raise ValueError("Inline module needs bundling before local HTML export (check imports, exports and import.meta).")
                changes.append((pos,pos,"\n})();\n"))
                self.module_start = None

    parser = Scanner(convert_charrefs=False)
    parser.feed(source)
    parser.close()
    parts, last = [], 0
    for start,end,value in changes:
        parts.extend((source[last:start],value))
        last=end
    return "".join(parts)+source[last:]
