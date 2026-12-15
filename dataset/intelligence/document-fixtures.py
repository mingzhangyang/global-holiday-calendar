"""Synthetic deterministic binary documents for B3 tests; no third-party data."""
import io
import sys
import zipfile

def workbook(variant):
    ns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"
    rel="http://schemas.openxmlformats.org/package/2006/relationships"
    r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"
    ctype='<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/></Types>'
    book=f'<workbook xmlns="{ns}" xmlns:r="{r}"><workbookPr date1904="{1 if variant=="1904" else 0}"/><sheets><sheet name="Holidays" sheetId="1" r:id="rId1" state="{"hidden" if variant=="hidden" else "visible"}"/></sheets></workbook>'
    relations=f'<Relationships xmlns="{rel}"><Relationship Id="rId1" Type="{r}/worksheet" Target="worksheets/sheet1.xml"/></Relationships>'
    if variant=="external":
        relations=relations.replace('Target="worksheets/sheet1.xml"','Target="https://example.com/x" TargetMode="External"')
    def cell(ref,text):
        return f'<c r="{ref}" t="inlineStr"><is><t>{text}</t></is></c>'
    header="".join(cell(f"{col}1",v) for col,v in zip("ABCD",["Name","Date","Note","Region"]))
    date=cell("B2","2026-01-01")
    if variant in ("serial","1904","leap"):
        value={"serial":"46023","1904":"44561","leap":"60"}[variant]
        date=f'<c r="B2"><v>{value}</v></c>'
    if variant=="formula":
        date='<c r="B2"><f>DATE(2026,1,1)</f><v>46023</v></c>'
    shared = {}
    if variant.startswith("shared-"):
        date='<c r="B2" t="s"><v>0</v></c>'
        part="xl/strings/current.xml"
        shared[part]=f'<sst xmlns="{ns}"><si><t>2026-01-02</t></si></sst>'
        if variant in ("shared-conflict", "shared-unlinked"):
            shared["xl/sharedStrings.xml"]=f'<sst xmlns="{ns}"><si><t>2026-01-01</t></si></sst>'
        relation=f'<Relationship Id="rId2" Type="{r}/sharedStrings" Target="strings/current.xml"/>'
        if variant=="shared-duplicate":
            relation+=relation.replace("rId2","rId3")
        if variant=="shared-traversal":
            relation=relation.replace("strings/current.xml","../strings/current.xml")
        if variant!="shared-unlinked":
            relations=relations.replace("</Relationships>",relation+"</Relationships>")
        if variant!="shared-wrong-type":
            ctype=ctype.replace("</Types>",f'<Override PartName="/{part}" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sharedStrings+xml"/></Types>')
    row=cell("A2","New Year")+date+cell("C2","")+cell("D2","GB/SCT" if variant=="scope" else "GB/ENG")
    ws=f'<worksheet xmlns="{ns}"><sheetData><row r="1">{header}</row><row r="2">{row}</row></sheetData></worksheet>'
    if variant=="entity":
        ws='<!DOCTYPE worksheet [<!ENTITY x "unsafe">]>'+ws
    out=io.BytesIO()
    with zipfile.ZipFile(out,"w",zipfile.ZIP_DEFLATED) as z:
        for name,data in {"[Content_Types].xml":ctype,"xl/workbook.xml":book,"xl/_rels/workbook.xml.rels":relations,"xl/worksheets/sheet1.xml":ws}.items():
            z.writestr(name,data)
        for name,data in shared.items():
            z.writestr(name,data)
        if variant=="traversal": z.writestr("../escape.xml","x")
        if variant=="bomb": z.writestr("big.xml","x"*4_000_001)
        if variant=="macro": z.writestr("xl/vbaProject.bin","x")
    return out.getvalue()

def pdf(variant):
    lines=["Example Banking Schedule 2026","Authorized bank dates:","New Year                         Thursday, January 1, 2026",
           "* Optional noon closing Thursday, December 24, 2026.","Example Official"]
    if variant=="changed": lines[3]=lines[3].replace("Optional","Mandatory")
    if variant=="date": lines[2]=lines[2].replace("Thursday","Friday")
    if variant=="scanned": lines=[]
    # Monospaced text yields predictable columns with pdftotext -layout.
    stream="BT /F1 10 Tf 50 750 Td "+ " ".join(("0 -20 Td " if i else "")+"("+line+") Tj" for i,line in enumerate(lines))+" ET"
    stream=stream.encode("ascii")
    objects=[b"<< /Type /Catalog /Pages 2 0 R >>",b"<< /Type /Pages /Kids [3 0 R] /Count 1 >>",b"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>",b"<< /Type /Font /Subtype /Type1 /BaseFont /Courier >>",b"<< /Length "+str(len(stream)).encode()+b" >>\nstream\n"+stream+b"\nendstream"]
    out=b"%PDF-1.4\n"; offsets=[0]
    for i,obj in enumerate(objects,1):
        offsets.append(len(out));out+=str(i).encode()+b" 0 obj\n"+obj+b"\nendobj\n"
    start=len(out);out+=b"xref\n0 6\n0000000000 65535 f \n"+b"".join(f"{v:010d} 00000 n \n".encode() for v in offsets[1:])
    return out+b"trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n"+str(start).encode()+b"\n%%EOF\n"

if __name__=="__main__":
    sys.stdout.buffer.write(workbook(sys.argv[2]) if sys.argv[1]=="xlsx" else pdf(sys.argv[2]))
