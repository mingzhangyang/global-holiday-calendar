"""Inert bounded table tokenizer for reviewed HTML schedule profiles.

No network, DOM/browser execution, stylesheet application, or file references.
Only closed non-nested tables with simple rows/cells are eligible for selection.
"""
import json
import re
import sys
from html.parser import HTMLParser

VOID = {"area", "base", "br", "col", "embed", "hr", "img", "input", "link", "meta", "param", "source", "track", "wbr"}
IGNORED = {"script", "style", "template", "noscript", "iframe", "object", "svg", "textarea", "xmp", "plaintext", "title"}
BLOCKS = {"p", "div", "li", "br", "ul", "ol", "blockquote", "dl", "dt", "dd"}
BOUNDARIES = {"h1", "h2", "h3", "h4", "h5", "h6", "section", "article", "main", "footer", "nav", "aside", "td", "th", "tr"}

class Tables(HTMLParser):
    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.stack = []
        self.tables = []
        self.skipped = []
        self.text = []
        self.index = 0
        self.after = None
        self.parts = []

    def flush_after(self):
        if self.after is not None and self.parts:
            block = "".join(self.parts)
            if block.strip():
                self.after.append(block)
        self.parts = []

    def stop_after(self):
        self.flush_after()
        self.after = None

    def close_cell(self, t):
        if t["cell"] is not None:
            if t["row"] is None:
                t["invalid"] = True
            else:
                t["row"]["cells"].append("".join(t["cell"]))
                if len(t["row"]["cells"]) > 64:
                    raise ValueError("too many cells")
            t["cell"] = None

    def close_row(self, t):
        self.close_cell(t)
        if t["row"] is not None:
            t["rows"].append(t["row"])
            t["row"] = None
            if len(t["rows"]) > 1000:
                raise ValueError("too many rows")

    def handle_starttag(self, tag, attrs):
        attr = dict(attrs)
        if self.skipped:
            if tag not in VOID:
                self.skipped.append(tag)
            return
        hidden = ("hidden" in attr or str(attr.get("aria-hidden", "")).lower() == "true" or
                  re.search(r"(?:^|;)\s*(?:display\s*:\s*none|visibility\s*:\s*hidden)", attr.get("style") or "", re.I))
        if tag in IGNORED or hidden:
            if self.stack and (hidden or tag not in {"script", "style"}):
                self.stack[-1]["invalid"] = True
            if tag not in VOID:
                self.skipped.append(tag)
            return
        if tag == "table" or tag in BOUNDARIES:
            self.stop_after()
        elif tag in BLOCKS:
            self.flush_after()
        if tag == "table":
            if self.stack:
                self.stack[-1]["invalid"] = True
            self.index += 1
            if self.index > 300 or len(self.stack) > 16:
                raise ValueError("table limit")
            self.stack.append({"index": self.index, "rows": [], "invalid": False, "row": None, "cell": None})
        elif self.stack:
            t = self.stack[-1]
            if tag == "tr":
                self.close_row(t)
                t["row"] = {"line": self.getpos()[0], "cells": []}
            elif tag in {"td", "th"}:
                self.close_cell(t)
                if t["row"] is None or any(attr.get(k, "1") != "1" for k in ("rowspan", "colspan")):
                    t["invalid"] = True
                t["cell"] = []
            elif tag in {"br", "p", "div", "li"} and t["cell"] is not None:
                t["cell"].append(" ")

    def handle_startendtag(self, tag, attrs):
        self.handle_starttag(tag, attrs)
        if tag not in VOID:
            self.handle_endtag(tag)

    def handle_endtag(self, tag):
        if self.skipped:
            if tag in self.skipped:
                while self.skipped.pop() != tag:
                    pass
            return
        if tag == "table" or tag in BOUNDARIES:
            self.stop_after()
        elif tag in BLOCKS:
            self.flush_after()
        if not self.stack:
            return
        t = self.stack[-1]
        if tag in {"td", "th"}:
            self.close_cell(t)
        elif tag == "tr":
            self.close_row(t)
        elif tag == "table":
            self.close_row(t)
            self.stack.pop()
            closed = {k: t[k] for k in ("index", "rows", "invalid")}
            closed["following"] = []
            self.tables.append(closed)
            if not t["invalid"]:
                self.after = closed["following"]
        elif tag in {"p", "div", "li"} and t["cell"] is not None:
            t["cell"].append(" ")

    def handle_data(self, data):
        if self.skipped:
            return
        self.text.append(data)
        if self.after is not None:
            self.parts.append(data)
        if self.stack and self.stack[-1]["cell"] is not None:
            self.stack[-1]["cell"].append(data)

def main():
    raw = sys.stdin.buffer.read(2_000_001)
    if not raw or len(raw) > 2_000_000:
        raise ValueError("HTML byte limit")
    parser = Tables()
    parser.feed(raw.decode("utf-8", errors="strict"))
    parser.close()
    parser.stop_after()
    # Incomplete tables are not eligible; do not silently ignore an incomplete
    # nested table with potentially conflicting schedule rows.
    if parser.stack:
        raise ValueError("unclosed HTML table")
    print(json.dumps({"tables": parser.tables, "text": " ".join(parser.text)}, ensure_ascii=True))

if __name__ == "__main__":
    main()
