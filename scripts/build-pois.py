"""
把 DataV 的行政区划索引与 D161 分市 POI shapefile 合并，生成前端可直接加载的 GeoJSON。

输入：
  data/poi-source/遥感/D161中国POI数据/分市/*.shp|.dbf
  public/data/admin-index.json
输出：
  public/data/pois.geojson
  public/data/poi-stats.json

说明：
- 原始数据为 WGS84，展示底图为高德 GCJ-02，因此输出时转换为 GCJ-02。
- 只保留有名称的 POI；没有名称的观测点无法帮助旅行者寻找，不进入地图。
- 原始数据覆盖的是用户分批提供的 D161 分市数据（当前 21 个市州），不是全国。
"""
import glob
import json
import math
import os
import re
import struct
from collections import Counter

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
BASE = os.path.join(ROOT, "data", "poi-source", "遥感", "D161中国POI数据", "分市")
ADMIN_INDEX = os.path.join(ROOT, "public", "data", "admin-index.json")
FCLASS_CN_PATH = os.path.join(ROOT, "scripts", "fclass-cn.json")
OUT_GEOJSON = os.path.join(ROOT, "public", "data", "pois.geojson")
OUT_STATS = os.path.join(ROOT, "public", "data", "poi-stats.json")

FOOD = {
    "restaurant", "cafe", "fast_food", "bar", "pub", "food_court", "bakery",
    "beverages", "ice_cream", "greengrocer", "butcher",
}
SHOPPING = {
    "mall", "department_store", "supermarket", "convenience", "clothes", "jeweller",
    "market_place", "gift_shop", "shoe_shop", "sports_shop", "bookshop", "toy_shop",
    "bicycle_shop", "mobile_phone_shop", "computer_shop", "stationery", "florist",
    "garden_centre", "kiosk", "newsagent", "optician", "chemist", "beauty_shop",
    "hairdresser", "furniture_shop", "doityourself", "outdoor_shop",
}
SIGHT = {
    "attraction", "viewpoint", "museum", "arts_centre", "memorial",
    "monument", "ruins", "archaeological", "castle", "fort", "tourist_info",
    "park", "theatre", "cinema", "stadium", "swimming_pool", "zoo",
    "theme_park", "aquarium", "picnic_site", "lighthouse", "water_mill",
    "fountain",
}
HOTEL = {"hotel", "hostel", "guesthouse", "motel", "alpine_hut", "caravan_site"}
TRANSPORT = {
    "bus_station", "bus_stop", "railway_station", "train_station", "subway_entrance",
    "airport", "ferry_terminal", "taxi", "parking", "fuel", "charging_station",
    "car_rental", "bicycle_rental", "car_wash",
}
# 边境/军事设施、监控设施、通信铁塔等不属于旅行 POI，也会带来敏感内容，直接排除。
EXCLUDED_FCLASSES = {
    "police", "military", "comms_tower", "camera_surveillance", "prison", "embassy",
}
# 数据中有一批名为 chin ... / radar dome / military checkpoint 的边境设施。
SUSPICIOUS_NAME = re.compile(r"(^|\b)chin(\b|$)|radar|military|check ?point|police|surveillance|prison|embassy", re.I)
# 福州批次原始数据中有 2#/3#/5# 等楼栋编号和 10/22 等纯数字名称，无法指代地点，只在该批次剔除。
LOCAL_CODE_NAME = re.compile(r"^\d{1,3}#?$")
LOCAL_CODE_REGIONS = {"福州市"}
# 泉州（含金门区域）、漳州批次带有涉政治/军事等敏感名称，以及 W013、0.9km 类编号名称；
# 只在新增批次剔除，既有 21 个市州图层保持不变。
NEW_BATCH_REGIONS = {"泉州市", "漳州市"}
NEW_BATCH_SENSITIVE_NAME = re.compile(
    r"中華民國|民国|民國|總統|总统|蔣公|蒋公|蔣經國|蒋经国|俞大維|胡璉|中正|國軍|国军|毋忘在莒|反空降|"
    r"解放軍|解放军|部隊|部队|軍事|军事|軍區|军区|武警|台灣|臺灣|台湾|地方法院|人民法院|法院|警察|海巡|公所|"
    r"中共|黨校|党校|戰鬥|战斗|砲|炮|陣地|阵地|據點|据点|營區|营区|戰史|战史|戰役|战役|民防|坑道|"
    r"八二三|壽與國同|陣亡將士|巷戰|巷战|國立|国立|精神堡壘|精神堡垒|勇士堡|鐵漢堡|雄獅堡|三角堡|"
    r"勝利門|胜利门|古寧頭|古宁头|中興在望|中兴在望|莒光|地雷|中南海"
)
NEW_BATCH_CODE_NAME = re.compile(r"^\d{1,3}#?$|^\d+(\.\d+)?km$|^[A-Za-z]{1,2}\d{3,5}$")
CATEGORY_LABELS = {
    "food": "餐饮美食",
    "shopping": "购物",
    "sight": "旅游景点",
    "hotel": "酒店住宿",
    "transport": "交通",
    "other": "服务与其他",
}
# fclass → 中文类型名，供前端标签与弹窗显示（如 hotel → 酒店）
with open(FCLASS_CN_PATH, encoding="utf-8") as _f:
    FCLASS_CN = json.load(_f)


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
    shape_type = struct.unpack_from("<I", data, 32)[0]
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
    return shape_type, points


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


def category_for(fclass):
    f = (fclass or "").lower()
    if f in FOOD:
        return "food"
    if f in SHOPPING:
        return "shopping"
    if f in SIGHT:
        return "sight"
    if f in HOTEL:
        return "hotel"
    if f in TRANSPORT:
        return "transport"
    if f in {"tower", "observation_tower", "artwork", "camp_site"}:
        return "other"
    return "other"


def clean_text(value):
    return " ".join(str(value or "").replace("\x00", " ").split())


def clean_poi_name(name, fclass):
    """去除公共自行车站点名称末尾的站点编号（如 “奥林匹克博物馆北站 1049<”）。
    只作用于 bicycle_rental，避免误伤其他类别里以数字结尾的品牌名（如 7-11、85℃）。"""
    if fclass == "bicycle_rental" and name:
        stripped = re.sub(r"[\s<B]+$", "", name)
        stripped = re.sub(r"\s*\d{3,6}$", "", stripped).strip()
        if stripped:
            return stripped
    return name


admin = json.load(open(ADMIN_INDEX, encoding="utf-8"))
lookup = {}
for province in admin.get("provinces", []):
    lookup[province.get("name")] = (province.get("name"), province.get("name"))
    for child in province.get("children", []):
        lookup[child.get("name")] = (province.get("name"), child.get("name"))

features = []
category_counts = Counter()
fclass_counts = Counter()
coverage = []
skipped_no_name = 0
skipped_short_name = 0
skipped_bad_coords = 0
skipped_outside = 0
skipped_generic_name = 0
skipped_sensitive = 0
skipped_suspicious = 0
skipped_code_name = 0
skipped_local_code = 0
skipped_political_name = 0
renamed = 0
duplicates = 0
seen_ids = set()
name_fields = Counter()

for dbf in sorted(glob.glob(os.path.join(BASE, "*.dbf"))):
    region = os.path.splitext(os.path.basename(dbf))[0]
    shp = dbf[:-4] + ".shp"
    _fields, records = read_dbf(dbf)
    _shape, points = read_shp_points(shp)
    province, city = lookup.get(region, ("", region))
    coverage.append({"region": region, "province": province, "records": len(records)})
    for index, record in enumerate(records):
        name = clean_text(record.get("name"))
        if not name:
            name = clean_text(record.get("name_1"))
            if name:
                name_fields["name_1"] += 1
        if not name:
            name = clean_text(record.get("gb"))
            if name:
                name_fields["gb"] += 1
        if not name:
            skipped_no_name += 1
            continue
        fclass = (record.get("fclass") or "").strip()
        cleaned = clean_poi_name(name, fclass)
        if fclass == "bicycle_rental" and cleaned.isdigit():
            # 站点名称只剩编号（如 “266”），没有检索价值
            skipped_code_name += 1
            continue
        if cleaned != name:
            renamed += 1
            name = cleaned
        if len(name) < 2:
            skipped_short_name += 1
            continue
        if region in LOCAL_CODE_REGIONS and LOCAL_CODE_NAME.fullmatch(name):
            skipped_local_code += 1
            continue
        if SUSPICIOUS_NAME.search(name):
            skipped_suspicious += 1
            continue
        if region in NEW_BATCH_REGIONS:
            if NEW_BATCH_CODE_NAME.fullmatch(name):
                skipped_local_code += 1
                continue
            if NEW_BATCH_SENSITIVE_NAME.search(name):
                skipped_political_name += 1
                continue
        if name in {city, province, "中国", "西藏自治区", "内蒙古自治区", "新疆维吾尔自治区"}:
            skipped_generic_name += 1
            continue
        if index >= len(points):
            skipped_bad_coords += 1
            continue
        lng, lat = points[index]
        if lng is None or lat is None or not math.isfinite(lng) or not math.isfinite(lat):
            skipped_bad_coords += 1
            continue
        if out_of_china(lng, lat):
            skipped_outside += 1
            continue
        if fclass in EXCLUDED_FCLASSES:
            skipped_sensitive += 1
            continue
        category = category_for(fclass)
        gcj_lng, gcj_lat = wgs84_to_gcj02(lng, lat)
        osm_id = str(record.get("osm_id") or "").strip()
        poi_id = f"poi-{osm_id}" if osm_id and osm_id not in ("0",) else f"poi-{region}-{index}"
        if poi_id in seen_ids:
            duplicates += 1
            continue
        seen_ids.add(poi_id)
        category_counts[category] += 1
        fclass_counts[fclass] += 1
        features.append({
            "type": "Feature",
            "properties": {
                "id": poi_id,
                "name": name,
                "category": category,
                "fclass": fclass,
                "fclass_cn": FCLASS_CN.get(fclass, fclass),
                "code": record.get("code", 0),
                "province": province,
                "city": city,
                "source": "D161 / OSM historical snapshot",
            },
            "geometry": {
                "type": "Point",
                "coordinates": [round(gcj_lng, 6), round(gcj_lat, 6)],
            },
        })

geojson = {
    "type": "FeatureCollection",
    "name": "拾味山河兴趣点",
    "features": features,
}
os.makedirs(os.path.dirname(OUT_GEOJSON), exist_ok=True)
with open(OUT_GEOJSON, "w", encoding="utf-8", newline="") as f:
    json.dump(geojson, f, ensure_ascii=False, separators=(",", ":"))

stats = {
    "generatedAt": __import__("datetime").datetime.now().astimezone().isoformat(timespec="seconds"),
    "source": "D161中国POI数据 / 分市 shapefile",
    "asOf": "用户提供的历史快照（截至去年）",
    "coordinateSystem": "GCJ-02（由原始 WGS84 转换）",
    "coverage": coverage,
    "coverageCount": len(coverage),
    "rawRecords": sum(item["records"] for item in coverage),
    "imported": len(features),
    "named": sum(1 for feature in features if feature["properties"]["name"]),
    "skippedNoName": skipped_no_name,
    "skippedShortName": skipped_short_name,
    "skippedBadCoordinates": skipped_bad_coords,
    "skippedOutsideChina": skipped_outside,
    "skippedGenericName": skipped_generic_name,
    "skippedSensitive": skipped_sensitive,
    "skippedSuspiciousName": skipped_suspicious,
    "skippedCodeOnlyName": skipped_code_name,
    "skippedLocalCodeName": skipped_local_code,
    "skippedPoliticalName": skipped_political_name,
    "renamedStations": renamed,
    "duplicates": duplicates,
    "categoryCounts": dict(category_counts),
    "categoryLabels": CATEGORY_LABELS,
    "topFclasses": fclass_counts.most_common(30),
    "alternateNameFields": dict(name_fields),
    "note": "已收录 %d 个市州；无名称的 POI 未导入地图；公共自行车站点名称末尾的编号已清洗。" % len(coverage),
}
with open(OUT_STATS, "w", encoding="utf-8") as f:
    json.dump(stats, f, ensure_ascii=False, indent=2)

print("features", len(features))
print("category counts", dict(category_counts))
print("coverage", len(coverage), [item["region"] for item in coverage])
print("skipped no name", skipped_no_name, "short", skipped_short_name, "bad coords", skipped_bad_coords, "outside", skipped_outside, "generic", skipped_generic_name, "sensitive", skipped_sensitive, "suspicious", skipped_suspicious, "code-only", skipped_code_name, "local-code", skipped_local_code, "political", skipped_political_name, "duplicates", duplicates, "renamed", renamed)
print("output", OUT_GEOJSON, os.path.getsize(OUT_GEOJSON), "bytes")
