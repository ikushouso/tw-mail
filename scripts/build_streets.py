#!/usr/bin/env python3
"""從 OpenStreetMap 取出郵遞區號用得到的街道線形與地名位置。

  python3 scripts/build_streets.py taiwan-latest.osm.pbf

需要 osmium、shapely、numpy。輸出 data/streets/{前三碼}.json，每列一條街或一個地名：
  [縣市/鄉鎮市區, 路名, [線, ...]]，線 = [緯度, 經度, 緯度差, 經度差, ...]（乘 1e5 的整數）；只有一個點時是地名位置。
"""
import collections, json, pathlib, re, sys, unicodedata
import numpy as np, osmium, shapely
from shapely.geometry import LineString, MultiLineString, Polygon
from shapely.ops import linemerge

D = pathlib.Path(__file__).resolve().parent.parent / "data"
CN = "零一二三四五六七八九"

def cn(s):
    if "十" in s:
        a, b = s.split("十", 1)
        return (CN.index(a) if a else 1) * 10 + (CN.index(b) if b else 0)
    return CN.index(s) if len(s) == 1 else int("".join(str(CN.index(c)) for c in s))

VAR = str.maketrans("臺双峯崙庄館豊塩坂磘硘脚裏", "台雙峰崘莊舘豐鹽阪窯窯腳裡")
def fold(s):
    s = re.sub(r"\s", "", unicodedata.normalize("NFKC", s)).translate(VAR)
    try:
        s = re.sub(r"([一二三四五六七八九十]+)段", lambda m: f"{cn(m[1])}段", s)
        s = re.sub(r"([零一二三四五六七八九十]+)(巷|弄)", lambda m: f"{cn(m[1])}{m[2]}", s) if re.search(r"[路街道段]", s) else s
    except ValueError:
        pass
    return s

# 1. 想找的名字：{行政區: {比對用名字: 資料裡的路名}}
index = json.load(open(D / "index.json", encoding="utf-8"))
want, zip3 = {}, {}
for city, slug, _ in index["cities"]:
    for area, z, roads in json.load(open(D / "zip" / f"{slug}.json", encoding="utf-8")):
        k = f"{city}/{area}"; zip3[k] = z; w = want[k] = {}
        for r, (new, _) in roads.items():
            w[fold(r)] = r
            bare = re.sub(r"\d+段$", "", r)
            if bare != r: w.setdefault(fold(bare), bare)      # 地圖上沒標段號時備用
            for m in re.finditer(r"\d+:(\d+巷(?:\d+弄)?)", new):   # 規則點名的巷弄
                w[fold(r + m[1])] = r + m[1]
allnames = set().union(*want.values())

# 2. 行政區多邊形
T = json.load(open(D / "towns.json", encoding="utf-8"))
s, t = np.array(T["transform"]["scale"]), np.array(T["transform"]["translate"])
arcs = [np.cumsum(np.array(a), 0) * s + t for a in T["arcs"]]
ring = lambda r: np.concatenate([arcs[i] if i >= 0 else arcs[~i][::-1] for i in r])
keys, polys = [], []
for g in T["towns"]:
    k = "/".join(g["n"])
    if k not in want: continue
    for p in ([g["arcs"]] if g["type"] == "Polygon" else g["arcs"]):
        R = [ring(r) for r in p]
        keys.append(k); polys.append(shapely.make_valid(Polygon(R[0], R[1:])))
tree = shapely.STRtree(polys)

# 3. 讀 OSM。路 > 聚落 > 其他同名設施（公車站、廟、學校名稱完全等於地名者）
ways, places, stops = [], [], []
def names(tags):
    for k in ("name", "name:zh", "name:zh-Hant", "alt_name", "old_name"):
        for n in (tags.get(k) or "").split(";"):
            if n and (f := fold(n)) in allnames: yield f

def cands(tags):
    out = set(names(tags))
    p = tags.get("place")
    if p or tags.get("highway") == "bus_stop":
        n = re.sub(r"[(（].*", "", tags.get("name") or "")
        for v in (n, re.sub(r"(社區|部落|聚落|站|口)$", "", n)):
            if fold(v) in allnames: out.add(fold(v))
    return out

for o in osmium.FileProcessor(sys.argv[1]).with_locations().with_filter(osmium.filter.KeyFilter("highway", "place", "public_transport", "natural")):
    if o.is_way() and "highway" in o.tags and o.tags["highway"] not in ("proposed", "construction", "platform"):
        ns = set(names(o.tags))
        if ns:
            c = [(n.lon, n.lat) for n in o.nodes if n.location.valid()]
            if len(c) > 1: ways.append((ns, c))
    elif o.is_node():
        ns = cands(o.tags)
        if ns: (places if "place" in o.tags else stops).append((ns, (o.lon, o.lat)))
print("路", len(ways), "聚落", len(places), "同名站點", len(stops), flush=True)
if len(sys.argv) < 3 and len(ways) < 20000: sys.exit("街道資料太少，來源可能有問題，停止更新")

# 4. 依行政區切開
lines = collections.defaultdict(list); pts = collections.defaultdict(list)
for i in range(0, len(ways), 5000):
    W = ways[i:i + 5000]; G = [LineString(c) for _, c in W]
    a, b = tree.query(G, predicate="intersects")
    for wi, pi in zip(a, b):
        k = keys[pi]; hit = [want[k][n] for n in W[wi][0] if n in want[k]]
        if not hit: continue
        g = G[wi] if shapely.covers(polys[pi], G[wi]) else shapely.intersection(G[wi], polys[pi])
        for q in shapely.get_parts(g):
            if q.geom_type == "LineString" and q.length > 0:
                for r in hit: lines[k, r].append(q)
for src, last in ((places, False), (stops, True)):
    if not src: continue
    a, b = tree.query(shapely.points([p for _, p in src]), predicate="intersects")
    new = collections.defaultdict(list)
    for i, pi in zip(a, b):
        for n in src[i][0]:
            if (r := want[keys[pi]].get(n)) and (keys[pi], r) not in lines and (keys[pi], r) not in pts: new[keys[pi], r].append(src[i][1])
    for k, v in new.items(): pts[k] = [np.median(np.array(v), 0)]

# 5. 寫檔
def enc(c):
    q = np.rint(np.array(c)[:, ::-1] * 1e5).astype(int)
    q = q[np.r_[True, np.any(np.diff(q, axis=0) != 0, 1)]]
    return np.vstack([q[:1], np.diff(q, axis=0)]).ravel().tolist()
out = collections.defaultdict(list)
for (k, r), L in sorted(lines.items()):
    m = linemerge(MultiLineString(L)) if len(L) > 1 else L[0]
    out[zip3[k]].append([k, r, [enc(q.simplify(3e-5).coords) for q in shapely.get_parts(m)]])
for (k, r), P in sorted(pts.items()):
    out[zip3[k]].append([k, r, [enc([p]) for p in P]])
(D / "streets").mkdir(exist_ok=True)
for z in set(zip3.values()):
    (D / "streets" / f"{z}.json").write_text("[\n" + ",\n".join(json.dumps(r, ensure_ascii=False, separators=(",", ":")) for r in out[z]) + "\n]\n", encoding="utf-8")
total = sum(len({x for x in w.values()}) for w in want.values())
road = lambda r: bool(re.search("路|街|大道", r))
print("名稱", total, "有線", len(lines), "有點", len(pts))
json.dump({"lines": len(lines), "points": len(pts), "names": total}, open(D / "streets-info.json", "w"))
