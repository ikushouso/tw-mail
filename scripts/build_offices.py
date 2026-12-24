#!/usr/bin/env python3
"""中華郵政全國營業據點 CSV → data/offices.json

每列：[緯度, 經度, "局", 縣市, 鄉鎮市區, 局名, 地址, 3+3 碼, 0, {tel, h: [週一..週日 郵務時間], b: [週一..週五 儲匯時間，與郵務不同才有], n: 備註}]
"""
import csv, datetime, io, json, pathlib, re, sys, unicodedata

D = pathlib.Path(__file__).resolve().parent.parent / "data"
b = open(sys.argv[1], "rb").read()
try: txt = b.decode("utf-8-sig")
except UnicodeDecodeError: txt = b.decode("cp950", "replace")
R = [{re.sub(r"\s", "", a or ""): re.sub(r"\s+", " ", unicodedata.normalize("NFKC", v or "")).strip() if isinstance(v, str) else "" for a, v in r.items()} for r in csv.DictReader(io.StringIO(txt))]
print("欄位", list(R[0]) if R else "空"); print("樣本", R[0] if R else "")

def hours(s):
    s = re.sub(r"\s", "", s).replace("~", "–").replace("-", "–").replace("至", "–")
    return "" if s.upper() in ("", "N", "NO", "無", "X", "–", "休息", "不營業", "未營業") else s
out = []
for r in R:
    try: ln, la = float(r["經度"]), float(r["緯度"])
    except (KeyError, ValueError): continue
    if la > ln: la, ln = ln, la
    if not (21.8 < la < 26.5 and 118 < ln < 122.2): continue
    name = r.get("局名") or r.get("電腦局名")
    if not name.endswith(("郵局", ")", "支局", "處")): name += "郵局"
    d = "一二三四五"
    h = [hours(r.get(f"週{c}郵務", "")) for c in d] + [hours(r.get("週六", "")), hours(r.get("週日", ""))]
    bk = [hours(r.get(f"週{c}儲匯", "")) for c in d]
    o = {"tel": r.get("郵務電話") or r.get("儲匯電話"), "h": h}
    if bk != h[:5] and any(bk): o["b"] = bk
    if r.get("營業時間備註"): o["n"] = r["營業時間備註"]
    addr = re.sub(r"^\d{3,6}", "", r.get("地址", ""))
    city, area = r["縣市"].replace("台", "臺"), r["鄉鎮市區"]
    for p in (city, city.replace("臺", "台"), area): addr = addr.removeprefix(p)
    out.append([round(la, 5), round(ln, 5), "局", city, area, name, addr, r.get("六碼郵遞區號", ""), 0, o])
print("郵局", len(out), "有平日時間", sum(any(x[9]["h"][:5]) for x in out), "週六", sum(bool(x[9]["h"][5]) for x in out), "週日", sum(bool(x[9]["h"][6]) for x in out))
if len(out) < 1000 and "--small" not in sys.argv: sys.exit("郵局資料太少，來源可能有問題，停止更新")
(D / "offices.json").write_text("[\n" + ",\n".join(json.dumps(r, ensure_ascii=False, separators=(",", ":")) for r in out) + "\n]\n", encoding="utf-8")
m = json.loads((D / "index.json").read_text(encoding="utf-8")); m["offices"] = len(out); m["officeDate"] = datetime.date.today().isoformat()
(D / "index.json").write_text(json.dumps(m, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
