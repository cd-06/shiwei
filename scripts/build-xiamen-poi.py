"""
从【批量下载】厦门市等.zip 解压出的 D161 shapefile 中整理厦门市 POI 数据（初步处理）。

输入：data/poi-source/遥感/D161中国POI数据/分市/厦门市.shp|.dbf
输出：
  data/xiamen-pois.csv      机器可读的完整清单（UTF-8 BOM，Excel 可直接打开）
  data/xiamen-pois.json     结构化数据 + 统计

字段：名称、原始类型 fclass、中文类型、六大分类、WGS84 经纬度、GCJ-02 经纬度、
      是否导入地图图层（与 public/data/pois.geojson 口径一致）及未导入原因。
读取、坐标转换、分类与过滤规则全部沿用 scripts/build-pois.py，保证清单与地图图层对得上。
"""
import csv
import json
import math
import os
import re
import struct
from collections import Counter

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
BASE = os.path.join(ROOT, "data", "poi-source", "遥感", "D161中国POI数据", "分市")
STEM = os.path.join(BASE, "厦门市")
OUT_CSV = os.path.join(ROOT, "data", "xiamen-pois.csv")
OUT_JSON = os.path.join(ROOT, "data", "xiamen-pois.json")

# ---------- shapefile 读取（与 build-pois.py 同一实现） ----------

def read_dbf(path):
    data = open(path, "rb").read()
    count = struct.unpack_from("<I", data, 4)[0]
    header_len = struct.unpack_from("<H", data, 8)[0]
    record_len = struct.unpack_from("<H", data, 10)[0]
    fields = []
    pos = 32
    while data[pos] != 0x0D:
        d = data[pos:pos + 32]
        name = d[:11].split(b"\0")[0].decode("utf-8", "replace")
        fields.append((name, chr(d[11]), d[16], d[17]))
        pos += 32
    records = []
    for i in range(count):
        raw = data[header_len + i * record_len: header_len + (i + 1) * record_len]
        if not raw or raw[:1] == b"*":
            continue
        offset = 1
        row = {}
        for name, typ, length, dec in fields:
            chunk = raw[offset:offset + length]
            offset += length
            if typ == "C":
                row[name] = chunk.split(b"\0")[0].decode("utf-8", "replace").strip()
            elif typ == "N":
                text = chunk.decode("ascii", "replace").strip()
                try:
                    row[name] = float(text) if dec else int(float(text or 0))
                except ValueError:
                    row[name] = 0
            else:
                row[name] = chunk.decode("utf-8", "replace").strip()
        records.append(row)
    return fields, records


def read_shp_points(path):
    data = open(path, "rb").read()
    points = []
    pos = 100
    while pos + 8 <= len(data):
        _num, words = struct.unpack_from(">II", data, pos)
        pos += 8
        content = data[pos:pos + words * 2]
        pos += words * 2
        if not content:
            continue
        stype = struct.unpack_from("<I", content, 0)[0]
        if stype in (1, 11, 21):
            x, y = struct.unpack_from("<dd", content, 4)
            points.append((x, y))
        elif stype == 0:
            points.append((None, None))
    return points


def out_of_china(lng, lat):
    return not (73.0 < lng < 136.0 and 3.0 < lat < 54.0)


def transform_lat(lng, lat):
    ret = -100.0 + 2.0 * lng + 3.0 * lat + 0.2 * lat * lat + 0.1 * lng * lat + 0.2 * math.sqrt(abs(lng))
    ret += (20.0 * math.sin(6.0 * lng * math.pi) + 20.0 * math.sin(2.0 * lng * math.pi)) * 2.0 / 3.0
    ret += (20.0 * math.sin(lat * math.pi) + 40.0 * math.sin(lat / 3.0 * math.pi)) * 2.0 / 3.0
    ret += (160.0 * math.sin(lat / 12.0 * math.pi) + 320 * math.sin(lat * math.pi / 30.0)) * 2.0 / 3.0
    return ret


def transform_lng(lng, lat):
    ret = 300.0 + lng + 2.0 * lat + 0.1 * lng * lng + 0.1 * lng * lat + 0.1 * math.sqrt(abs(lng))
    ret += (20.0 * math.sin(6.0 * lng * math.pi) + 20.0 * math.sin(2.0 * lng * math.pi)) * 2.0 / 3.0
    ret += (20.0 * math.sin(lng * math.pi) + 40.0 * math.sin(lng / 3.0 * math.pi)) * 2.0 / 3.0
    ret += (150.0 * math.sin(lng / 12.0 * math.pi) + 300.0 * math.sin(lng / 30.0 * math.pi)) * 2.0 / 3.0
    return ret


def wgs84_to_gcj02(lng, lat):
    if out_of_china(lng, lat):
        return lng, lat
    dlat = transform_lat(lng - 105.0, lat - 35.0)
    dlng = transform_lng(lng - 105.0, lat - 35.0)
    radlat = lat / 180.0 * math.pi
    magic = math.sin(radlat)
    magic = 1 - 0.00669342162296594323 * magic * magic
    sqrtmagic = math.sqrt(magic)
    dlat = (dlat * 180.0) / ((6335552.717000426 / (magic * sqrtmagic)) * math.pi)
    dlng = (dlng * 180.0) / ((6378245.0 / sqrtmagic) * math.cos(radlat) * math.pi)
    return lng + dlng, lat + dlat


# ---------- 分类与中文类型（与 build-pois.py 的集合完全一致） ----------

FOOD = {"restaurant", "cafe", "fast_food", "bar", "pub", "food_court", "bakery",
        "beverages", "ice_cream", "greengrocer", "butcher"}
SHOPPING = {"mall", "department_store", "supermarket", "convenience", "clothes", "jeweller",
            "market_place", "gift_shop", "shoe_shop", "sports_shop", "bookshop", "toy_shop",
            "bicycle_shop", "mobile_phone_shop", "computer_shop", "stationery", "florist",
            "garden_centre", "kiosk", "newsagent", "optician", "chemist", "beauty_shop",
            "hairdresser", "furniture_shop", "doityourself", "outdoor_shop"}
SIGHT = {"attraction", "viewpoint", "museum", "arts_centre", "memorial", "monument", "ruins",
         "archaeological", "castle", "fort", "tourist_info", "park", "theatre", "cinema",
         "stadium", "swimming_pool", "zoo", "theme_park", "aquarium", "picnic_site",
         "lighthouse", "water_mill", "fountain"}
HOTEL = {"hotel", "hostel", "guesthouse", "motel", "alpine_hut", "caravan_site"}
TRANSPORT = {"bus_station", "bus_stop", "railway_station", "train_station", "subway_entrance",
             "airport", "ferry_terminal", "taxi", "parking", "fuel", "charging_station",
             "car_rental", "bicycle_rental", "car_wash"}
EXCLUDED_FCLASSES = {"police", "military", "comms_tower", "camera_surveillance", "prison", "embassy"}
SUSPICIOUS_NAME = re.compile(r"(^|\b)chin(\b|$)|radar|military|check ?point|police|surveillance|prison|embassy", re.I)
CATEGORY_LABELS = {"food": "餐饮美食", "shopping": "购物商店", "sight": "旅游景点",
                   "hotel": "酒店住宿", "transport": "交通", "other": "服务与其他"}
CATEGORY_ORDER = ["hotel", "sight", "shopping", "food", "transport", "other"]
GENERIC_NAMES = {"厦门市", "福建省", "中国"}

FCLASS_CN = {
    "artwork": "公共艺术", "atm": "自动取款机", "attraction": "景点", "bakery": "面包店",
    "bank": "银行", "bar": "酒吧", "beauty_shop": "美容店", "bench": "长椅",
    "beverages": "饮品店", "bicycle_rental": "公共自行车站", "bicycle_shop": "自行车店",
    "bookshop": "书店", "cafe": "咖啡馆", "camera_surveillance": "监控摄像头",
    "car_dealership": "汽车经销", "car_rental": "汽车租赁", "chemist": "日化店",
    "cinema": "电影院", "clinic": "诊所", "clothes": "服装店", "college": "院校",
    "comms_tower": "通信塔", "community_centre": "社区中心", "convenience": "便利店",
    "courthouse": "法院", "dentist": "牙科诊所", "department_store": "百货商店",
    "doctors": "诊所", "doityourself": "五金建材", "fast_food": "快餐店",
    "fire_station": "消防站", "florist": "花店", "fountain": "喷泉",
    "furniture_shop": "家具店", "general": "综合商店", "greengrocer": "果蔬店",
    "hairdresser": "理发店", "hospital": "医院", "hostel": "青年旅舍", "hotel": "酒店",
    "jeweller": "珠宝店", "kindergarten": "幼儿园", "laundry": "洗衣店",
    "library": "图书馆", "mall": "购物中心", "market_place": "集市", "memorial": "纪念地",
    "mobile_phone_shop": "手机店", "monument": "纪念碑", "museum": "博物馆",
    "nightclub": "夜店", "optician": "眼镜店", "park": "公园", "pharmacy": "药店",
    "picnic_site": "野餐点", "pitch": "运动场", "playground": "游乐场", "police": "警务设施",
    "post_box": "邮筒", "post_office": "邮局", "pub": "酒馆", "restaurant": "餐厅",
    "ruins": "遗迹", "school": "学校", "shelter": "遮蔽亭", "sports_centre": "体育中心",
    "sports_shop": "体育用品店", "stadium": "体育场", "stationery": "文具店",
    "supermarket": "超市", "swimming_pool": "游泳池", "telephone": "公共电话",
    "theatre": "剧院", "toilet": "公共厕所", "tourist_info": "游客中心", "tower": "塔",
    "town_hall": "市政厅", "toy_shop": "玩具店", "travel_agent": "旅行社",
    "veterinary": "宠物医院", "viewpoint": "观景点", "waste_basket": "垃圾桶",
    "water_tower": "水塔", "zoo": "动物园",
}
REASON_CN = {
    "unnamed": "原始数据无名称",
    "code_only": "站点名只剩编号",
    "short_name": "名称过短",
    "suspicious": "名称疑似边境/军事设施",
    "generic": "名称仅为城市名",
    "bad_coords": "坐标缺失",
    "sensitive": "敏感设施类别",
    "duplicate": "OSM ID 重复",
}


def category_for(fclass):
    f = (fclass or "").lower()
    for key, group in (("food", FOOD), ("shopping", SHOPPING), ("sight", SIGHT),
                       ("hotel", HOTEL), ("transport", TRANSPORT)):
        if f in group:
            return key
    return "other"


def clean_text(value):
    return " ".join(str(value or "").replace("\x00", " ").split())


def clean_poi_name(name, fclass):
    """与 build-pois.py 一致：仅对公共自行车站点去掉末尾编号。"""
    if fclass == "bicycle_rental" and name:
        stripped = re.sub(r"[\s<B]+$", "", name)
        stripped = re.sub(r"\s*\d{3,6}$", "", stripped).strip()
        if stripped:
            return stripped
    return name


# ---------- 组装数据 ----------

fields, records = read_dbf(STEM + ".dbf")
points = read_shp_points(STEM + ".shp")
rows = []
seen_ids = set()
renamed = 0
for index, record in enumerate(records):
    fclass = (record.get("fclass") or "").strip()
    raw_name = clean_text(record.get("name")) or clean_text(record.get("name_1")) or clean_text(record.get("gb"))
    name = clean_poi_name(raw_name, fclass)
    if name != raw_name:
        renamed += 1
    cat = category_for(fclass)
    osm_id = str(record.get("osm_id") or "").strip()

    reason = None
    if not raw_name:
        reason = "unnamed"
    elif fclass == "bicycle_rental" and name.isdigit():
        reason = "code_only"
    elif len(name) < 2:
        reason = "short_name"
    elif SUSPICIOUS_NAME.search(name):
        reason = "suspicious"
    elif name in GENERIC_NAMES:
        reason = "generic"
    elif index >= len(points):
        reason = "bad_coords"
    else:
        lng, lat = points[index]
        if lng is None or lat is None or not math.isfinite(lng) or not math.isfinite(lat):
            reason = "bad_coords"
        elif out_of_china(lng, lat):
            reason = "bad_coords"
        elif fclass in EXCLUDED_FCLASSES:
            reason = "sensitive"
        else:
            poi_id = ("poi-" + osm_id) if osm_id and osm_id != "0" else "poi-厦门市-%d" % index
            if poi_id in seen_ids:
                reason = "duplicate"
            else:
                seen_ids.add(poi_id)

    lng, lat = points[index] if index < len(points) else (None, None)
    if lng is None or lat is None:
        lng = lat = 0.0
    gcj_lng, gcj_lat = wgs84_to_gcj02(lng, lat) if lng or lat else (0.0, 0.0)
    rows.append({
        "index": len(rows) + 1,
        "osm_id": osm_id,
        "name": name or "（未命名）",
        "has_name": bool(name),
        "fclass": fclass,
        "fclass_cn": FCLASS_CN.get(fclass, fclass),
        "category": cat,
        "category_cn": CATEGORY_LABELS[cat],
        "code": record.get("code", 0),
        "lng_wgs84": round(lng, 6),
        "lat_wgs84": round(lat, 6),
        "lng_gcj02": round(gcj_lng, 6),
        "lat_gcj02": round(gcj_lat, 6),
        "map_imported": reason is None,
        "note": REASON_CN.get(reason, ""),
    })

named_rows = [r for r in rows if r["has_name"]]
mapped_rows = [r for r in rows if r["map_imported"]]
cat_all = Counter(r["category"] for r in rows)
cat_named = Counter(r["category"] for r in named_rows)
cat_mapped = Counter(r["category"] for r in mapped_rows)
fclass_all = Counter(r["fclass"] for r in rows)
fclass_mapped = Counter(r["fclass"] for r in mapped_rows)
reason_counts = Counter(r["note"] for r in rows if r["note"])
lngs = [r["lng_wgs84"] for r in rows if r["has_name"]]
lats = [r["lat_wgs84"] for r in rows if r["has_name"]]
stats = {
    "source": "【批量下载】厦门市等.zip / 遥感/D161中国POI数据/分市/厦门市.shp",
    "province": "福建省",
    "city": "厦门市",
    "coordinateSystem": "WGS84（原始），附 GCJ-02 转换值",
    "projection": 'GEOGCS["GCS_WGS_1984"]',
    "records": len(rows),
    "named": len(named_rows),
    "unnamed": len(rows) - len(named_rows),
    "mapImported": len(mapped_rows),
    "fclassCount": len(fclass_all),
    "renamedBicycleStations": renamed,
    "categoryCounts": {CATEGORY_LABELS[k]: {"all": cat_all.get(k, 0), "named": cat_named.get(k, 0),
                                            "mapped": cat_mapped.get(k, 0)} for k in CATEGORY_ORDER},
    "topFclasses": [{"fclass": k, "cn": FCLASS_CN.get(k, k), "all": v, "mapped": fclass_mapped.get(k, 0)}
                    for k, v in fclass_all.most_common()],
    "excluded": dict(reason_counts),
    "boundsNamed": {"lngMin": min(lngs), "lngMax": max(lngs), "latMin": min(lats), "latMax": max(lats)},
}
assert stats["mapImported"] == len(mapped_rows)

os.makedirs(os.path.dirname(OUT_CSV), exist_ok=True)
with open(OUT_CSV, "w", encoding="utf-8-sig", newline="") as f:
    w = csv.DictWriter(f, fieldnames=list(rows[0].keys()))
    w.writeheader()
    w.writerows(rows)
with open(OUT_JSON, "w", encoding="utf-8") as f:
    json.dump({"stats": stats, "pois": rows}, f, ensure_ascii=False, indent=1)

print("records", stats["records"], "named", stats["named"], "mapped", stats["mapImported"],
      "renamed", renamed)
print("categories", json.dumps(stats["categoryCounts"], ensure_ascii=False))
print("excluded", stats["excluded"])
print("bounds", stats["boundsNamed"])
print("csv", OUT_CSV, os.path.getsize(OUT_CSV), "bytes")
