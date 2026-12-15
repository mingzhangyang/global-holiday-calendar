"""Bounded, read-only document extraction. Linux governance worker, not website runtime."""
import io
import json
import os
import posixpath
import re
import resource
import stat
import subprocess
import sys
import tempfile
import zipfile
import xml.etree.ElementTree as ET
from pathlib import PurePosixPath

MAX_INPUT = 2_000_000
MAX_EXPANDED = 16_000_000
MAX_XML = 4_000_000
NS = "{http://schemas.openxmlformats.org/spreadsheetml/2006/main}"
REL = "{http://schemas.openxmlformats.org/package/2006/relationships}"
RID = "{http://schemas.openxmlformats.org/officeDocument/2006/relationships}id"

def require(value, message):
    if not value:
        raise ValueError(message)

def xlsx(raw, sheet_name=None):
    with zipfile.ZipFile(io.BytesIO(raw)) as book:
        infos = book.infolist()
        require(0 < len(infos) <= 256, "ZIP entry limit")
        names = set()
        total = 0
        for info in infos:
            name = info.filename
            path = PurePosixPath(name)
            require(name not in names and not path.is_absolute() and "\\" not in name
                    and ".." not in path.parts and ":" not in name and not info.flag_bits & 1
                    and not stat.S_ISLNK(info.external_attr >> 16), "unsafe ZIP member")
            require(info.compress_type in (zipfile.ZIP_STORED, zipfile.ZIP_DEFLATED)
                    and info.file_size <= MAX_XML
                    and info.file_size <= max(1024, info.compress_size * 250), "ZIP member limit")
            total += info.file_size
            require(total <= MAX_EXPANDED, "ZIP expanded limit")
            names.add(name)
            lower = name.lower()
            require(not any(token in lower for token in ("vbaproject", "externallinks/", "embeddings/", "activex/", "macrosheets/", "connections.xml")), "active or external workbook content")

        def xml(name):
            require(name in names, "missing OOXML member")
            with book.open(name) as stream:
                data = stream.read(MAX_XML + 1)
            require(len(data) <= MAX_XML, "XML byte limit")
            text = data.decode("utf-8-sig", errors="strict")
            require(not re.search(r"<!\s*(?:DOCTYPE|ENTITY)", text, re.I), "unsafe XML declaration")
            return ET.fromstring(text)

        types = xml("[Content_Types].xml")
        require(any(e.get("PartName") == "/xl/workbook.xml" and e.get("ContentType") ==
                    "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"
                    for e in types), "unsupported workbook content type")
        for name in names:
            if name.endswith(".rels"):
                for relation in xml(name):
                    require(relation.tag == REL+"Relationship" and relation.get("TargetMode", "Internal") == "Internal",
                            "external OOXML relationship")
        wb = xml("xl/workbook.xml")
        require(wb.tag == NS+"workbook", "unsupported workbook namespace")
        props = wb.find(NS+"workbookPr")
        date1904 = props.get("date1904", "0") if props is not None else "0"
        require(date1904 in ("0", "1", "false", "true"), "invalid date system")
        sheets = wb.findall(NS+"sheets/"+NS+"sheet")
        rels = xml("xl/_rels/workbook.xml.rels")
        def worksheet_target(sheet):
            selected = [r for r in rels if r.get("Id") == sheet.get(RID)]
            require(len(selected) == 1 and selected[0].get("Type") == "http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet", "invalid worksheet relationship")
            target = selected[0].get("Target", "")
            require(target and "\\" not in target and ":" not in target and "%" not in target and ".." not in PurePosixPath(target).parts, "unsafe worksheet path")
            target = target.lstrip("/") if target.startswith("/") else posixpath.join("xl", target)
            require(re.fullmatch(r"xl/worksheets/[A-Za-z0-9_.-]+\.xml", target), "unsupported worksheet target")
            return target
        if sheet_name is None:
            # Structural probe only: never expose names, cell text or formulas.
            require(0 < len(sheets) <= 64, "worksheet count limit")
            summary = []
            targets = set()
            for index, sheet in enumerate(sheets, 1):
                target = worksheet_target(sheet)
                require(target not in targets, "duplicate worksheet target")
                targets.add(target)
                ws = xml(target)
                require(ws.tag == NS+"worksheet", "invalid worksheet")
                data = ws.find(NS+"sheetData")
                require(data is not None, "missing worksheet data")
                rows = list(data)
                require(len(rows) <= 10001 and all(row.tag == NS+"row" for row in rows), "worksheet row limit")
                require(all(len(row) <= 64 and all(c.tag == NS+"c" for c in row) for row in rows), "worksheet column limit")
                state = sheet.get("state", "visible")
                require(state in ("visible", "hidden", "veryHidden"), "invalid worksheet state")
                summary.append({"index": index, "state": state, "rows": len(rows),
                    "maxCellsPerRow": max((len(row) for row in rows), default=0),
                    "formulaCells": sum(c.find(NS+"f") is not None for row in rows for c in row),
                    "merged": ws.find(NS+"mergeCells") is not None,
                    "hiddenRows": sum(row.get("hidden", "0") not in ("0", "false") for row in rows),
                    "hiddenColumns": any(c.get("hidden", "0") not in ("0", "false") for c in ws.findall(NS+"cols/"+NS+"col"))})
            return {"dateSystem": "1904" if date1904 in ("1", "true") else "1900", "sheets": summary}
        found = [s for s in sheets if s.get("name") == sheet_name]
        require(len(found) == 1 and found[0].get("state", "visible") == "visible", "missing/hidden worksheet")
        target = worksheet_target(found[0])
        shared = []
        strings = [r for r in rels if r.get("Type", "").endswith("/sharedStrings")]
        require(len(strings) <= 1, "ambiguous shared strings relationship")
        if strings:
            relation = strings[0]
            require(relation.get("Type") == "http://schemas.openxmlformats.org/officeDocument/2006/relationships/sharedStrings"
                    and relation.get("Id") and sum(r.get("Id") == relation.get("Id") for r in rels) == 1,
                    "invalid shared strings relationship")
            part = relation.get("Target", "")
            require(part and re.fullmatch(r"/?[A-Za-z0-9_.-]+(?:/[A-Za-z0-9_.-]+)*\.xml", part)
                    and not any(p in (".", "..") for p in part.split("/")), "unsafe shared strings target")
            part = part[1:] if part.startswith("/") else posixpath.join("xl", part)
            overrides = [e for e in types if e.get("PartName") == "/" + part]
            require(len(overrides) == 1 and overrides[0].tag == "{http://schemas.openxmlformats.org/package/2006/content-types}Override"
                    and overrides[0].get("ContentType") == "application/vnd.openxmlformats-officedocument.spreadsheetml.sharedStrings+xml",
                    "invalid shared strings content type")
            root = xml(part)
            require(root.tag == NS+"sst", "invalid shared strings")
            for item in root.findall(NS+"si"):
                require(len(shared) < 10000, "shared string limit")
                shared.append(string_value(item))
        ws = xml(target)
        require(ws.tag == NS+"worksheet" and ws.find(NS+"mergeCells") is None, "merged or invalid worksheet")
        # A hidden column changes the visible table semantics.
        require(not any(c.get("hidden") in ("1", "true") for c in ws.findall(NS+"cols/"+NS+"col")), "hidden columns")
        data = ws.find(NS+"sheetData")
        require(data is not None, "missing worksheet data")
        rows = []
        for row in data:
            require(row.tag == NS+"row" and row.get("hidden", "0") in ("0", "false"), "hidden or unsupported row")
            n = row.get("r", "")
            require(re.fullmatch(r"[1-9]\d{0,4}", n) and int(n) <= 10001, "row number limit")
            require(not rows or int(n) > rows[-1]["line"], "unordered or duplicate row")
            cells = {}
            for c in row:
                require(c.tag == NS+"c" and c.find(NS+"f") is None, "formula or invalid cell")
                address = c.get("r", "")
                match = re.fullmatch(r"([A-Z]{1,2})([1-9]\d{0,4})", address)
                require(match and match[2] == n, "invalid cell coordinate")
                col = 0
                for letter in match[1]:
                    col = col * 26 + ord(letter) - 64
                require(1 <= col <= 64 and str(col) not in cells, "column limit or duplicate")
                kind = c.get("t", "n")
                v = c.find(NS+"v")
                value = v.text if v is not None else None
                if kind == "inlineStr":
                    item = c.find(NS+"is")
                    require(item is not None, "missing inline string")
                    cells[str(col)] = ["text", string_value(item)]
                elif kind == "s":
                    require(value is not None and re.fullmatch(r"\d{1,6}", value) and int(value) < len(shared), "invalid shared string index")
                    cells[str(col)] = ["text", shared[int(value)]]
                elif kind == "n":
                    if value is not None:
                        require(re.fullmatch(r"[0-9]{1,7}", value), "unsupported numeric value")
                        cells[str(col)] = ["number", value]
                    else:
                        cells[str(col)] = ["text", ""]
                elif kind == "d":
                    require(value is not None, "missing ISO date")
                    cells[str(col)] = ["date", value]
                else:
                    raise ValueError("unsupported cell type")
            require(cells, "empty worksheet row")
            rows.append({"line": int(n), "cells": cells})
            require(len(rows) <= 10001, "worksheet row limit")
        return {"dateSystem": "1904" if date1904 in ("1", "true") else "1900", "rows": rows}

def string_value(item):
    require(not any(child.tag not in (NS+"t", NS+"r") for child in item), "unsupported rich text")
    value = "".join(t.text or "" for t in item.iter(NS+"t"))
    require(len(value) <= 1000, "cell text limit")
    return value

def pdf(raw):
    require(raw.startswith(b"%PDF-"), "invalid PDF signature")
    # Poppler text-only commands; no JS, OCR, shell, or network fetches.
    # Temporary output is capped by RLIMIT_FSIZE; parent also bounds total time.
    with tempfile.TemporaryDirectory(prefix="holiday-pdf-") as tmp:
        path = os.path.join(tmp, "input.pdf")
        with open(path, "wb") as stream:
            stream.write(raw)
        env = {"PATH": "/usr/bin:/bin", "LANG": "C", "LC_ALL": "C", "HOME": tmp}
        info = subprocess.run(["pdfinfo", path], cwd=tmp, env=env, capture_output=True, timeout=4, check=True)
        text = info.stdout.decode("utf-8", errors="strict")
        pages = re.search(r"^Pages:\s+(\d+)\s*$", text, re.M)
        require(pages and 1 <= int(pages[1]) <= 20 and re.search(r"^Encrypted:\s+no\s*$", text, re.M),
                "encrypted or oversized PDF")
        out = os.path.join(tmp, "text.txt")
        subprocess.run(["pdftotext", "-layout", "-enc", "UTF-8", path, out], cwd=tmp, env=env,
                       stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, timeout=5, check=True)
        with open(out, "rb") as stream:
            value = stream.read(MAX_XML + 1)
        require(0 < len(value) <= MAX_XML, "PDF text limit")
        text = value.decode("utf-8", errors="strict")
        parts = text.split("\f")
        if parts[-1] == "":
            parts.pop()
        require(len(parts) == int(pages[1]), "PDF page boundary drift")
        return {"pages": parts}

def main():
    resource.setrlimit(resource.RLIMIT_AS, (512 * 1024 * 1024, 512 * 1024 * 1024))
    resource.setrlimit(resource.RLIMIT_CPU, (8, 8))
    resource.setrlimit(resource.RLIMIT_FSIZE, (MAX_XML, MAX_XML))
    raw = sys.stdin.buffer.read(MAX_INPUT + 1)
    require(0 < len(raw) <= MAX_INPUT, "document byte limit")
    if len(sys.argv) == 3 and sys.argv[1] == "xlsx":
        result = xlsx(raw, sys.argv[2])
    elif len(sys.argv) == 2 and sys.argv[1] == "xlsx-inspect":
        result = xlsx(raw)
    elif len(sys.argv) == 2 and sys.argv[1] == "pdf":
        result = pdf(raw)
    else:
        raise ValueError("invalid document reader mode")
    output = json.dumps(result, ensure_ascii=True)
    require(len(output) <= 8_000_000, "document output limit")
    print(output)

if __name__ == "__main__":
    try:
        main()
    except Exception as exc:
        # Do not log attacker-controlled document text or subprocess diagnostics.
        print("document extraction failed: " + type(exc).__name__, file=sys.stderr)
        sys.exit(1)
