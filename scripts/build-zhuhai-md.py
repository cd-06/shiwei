"""
把 MinerU 解析出的 Markdown（HTML 表格形式）整理为最终可读的 .md 文档。

- 保留 MinerU 的解析文本（标题、说明、统计），把 <table> 转成标准 Markdown 表格；
- 用原始结构化数据 data/zhuhai-pois.csv 校核并修正少量 OCR 字形/繁简差异；
- 补充类型字典与数据口径说明。

输出：珠海市POI数据整理.md
"""
import csv
import json
import os
import re
from collections import Counter

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
RAW = os.path.join(ROOT, "data", "zhuhai-mineru-raw.md")
CSV = os.path.join(ROOT, "data", "zhuhai-pois.csv")
JSON = os.path.join(ROOT, "data", "zhuhai-pois.json")
OUT = os.path.join(ROOT, "珠海市POI数据整理.md")

raw = open(RAW, encoding="utf-8").read()
rows = list(csv.DictReader(open(CSV, encoding="utf-8-sig")))
stats = json.load(open(JSON, encoding="utf-8"))["stats"]
by_index = {int(r["index"]): r for r in rows}


def esc(text):
    return str(text).replace("|", "\\|").replace("\n", " ")


def md_table(header, body):
    out = ["| " + " | ".join(esc(h) for h in header) + " |",
           "| " + " | ".join("---" for _ in header) + " |"]
    for row in body:
        out.append("| " + " | ".join(esc(c) for c in row) + " |")
    return "\n".join(out)


def parse_tables(text):
    tables = []
    for t in re.findall(r"<table>(.*?)</table>", text, re.S):
        parsed = []
        for tr in re.findall(r"<tr>(.*?)</tr>", t, re.S):
            tds = [re.sub(r"<.*?>", "", x).strip()
                   for x in re.findall(r"<td>(.*?)</td>", tr, re.S)]
            parsed.append(tds)
        tables.append(parsed)
    return tables


tables = parse_tables(raw)
sections = re.split(r"^(#{1,4} .*)$", raw, flags=re.M)

out = []
out.append("# 珠海市 POI 数据整理")
out.append("")
out.append("> 数据来源：`【批量下载】珠海市等.zip` → `遥感/D161中国POI数据/分市/珠海市.shp`（含 `.dbf`/`.prj`）  ")
out.append("> 整理方式：结构化提取坐标与类型 → 生成中文 PDF → 经 **MinerU 精准解析 API（vlm 模型）** 转为 Markdown，再与原始数据校核  ")
out.append("> 坐标系：WGS84（原始，GCS_WGS_1984），另附 GCJ-02（高德/国内地图）转换值  ")
out.append("> 记录数：**%d** 条（有名称 %d 条，未命名 %d 条）；原始类型 fclass **%d** 种  "
           % (stats["records"], stats["named"], stats["unnamed"], stats["fclassCount"]))
out.append("> 坐标范围：经度 %.6f–%.6f，纬度 %.6f–%.6f"
           % (stats["bounds"]["lngMin"], stats["bounds"]["lngMax"],
              stats["bounds"]["latMin"], stats["bounds"]["latMax"]))
out.append("")
out.append("## 字段说明")
out.append("")
out.append("| 字段 | 含义 |")
out.append("| --- | --- |")
out.append("| 序号 | 原始 shapefile 记录顺序（1–%d） |" % stats["records"])
out.append("| 名称 | 兴趣点名称；无名称记为「（未命名）」，可用 `osm_id` 溯源（见 CSV/JSON） |")
out.append("| 类型 fclass | OSM 原始兴趣点类型，共 %d 种 |" % stats["fclassCount"])
out.append("| 中文类型 | fclass 对应中文译名 |")
out.append("| 分类 | 六大类归并：餐饮美食、购物、旅游景点、酒店住宿、交通、服务与其他 |")
out.append("| WGS84 经度 / 纬度 | 原始 shapefile 坐标，6 位小数 |")
out.append("| GCJ-02 经纬度 | 由 WGS84 转换，供高德等国内底图直接使用 |")
out.append("")
out.append("## 一、分类统计")
out.append("")
out.append(md_table(tables[0][0], tables[0][1:]))
out.append("")
out.append("## 二、原始类型分布（前 20）")
out.append("")
out.append(md_table(tables[1][0], tables[1][1:]))
out.append("")

# 六大类清单：以 MinerU 解析结果为骨架，用原始数据校正名称/坐标
cat_order = ["餐饮美食", "购物", "旅游景点", "酒店住宿", "交通", "服务与其他"]
headings = ["三、POI 清单 · %d）%s" % (i, c) for i, c in enumerate(cat_order, 1)]
fixed = 0
for i, (heading, tbl) in enumerate(zip(headings, tables[2:]), 1):
    cat = cat_order[i - 1]
    body = []
    for tr in tbl[1:]:
        if len(tr) != 8 or not tr[0].isdigit():
            continue
        idx = int(tr[0])
        r = by_index.get(idx)
        if not r:
            body.append(tr)
            continue
        corrected = [
            str(idx), r["name"], r["fclass"], r["fclass_cn"], r["category_cn"],
            "%.6f" % float(r["lng_wgs84"]), "%.6f" % float(r["lat_wgs84"]),
            "%.6f, %.6f" % (float(r["lng_gcj02"]), float(r["lat_gcj02"])),
        ]
        if corrected != tr:
            fixed += 1
        body.append(corrected)
    out.append("## 三、POI 清单 · %d）%s（%d 条）" % (i, cat, len(body)))
    out.append("")
    out.append(md_table(tbl[0], body))
    out.append("")

# 类型字典
fclass_counter = Counter(r["fclass"] for r in rows)
fclass_cn = {r["fclass"]: r["fclass_cn"] for r in rows}
fclass_cat = {r["fclass"]: r["category_cn"] for r in rows}
out.append("## 四、地点类型字典（全部 %d 种）" % len(fclass_counter))
out.append("")
out.append("| 类型 fclass | 中文类型 | 所属分类 | 数量 |")
out.append("| --- | --- | --- | --- |")
for f, n in fclass_counter.most_common():
    out.append("| %s | %s | %s | %d |" % (esc(f), esc(fclass_cn[f]), fclass_cat[f], n))
out.append("")
out.append("## 五、数据口径与文件")
out.append("")
out.append("- 原始 shapefile 为点要素（Point），`.prj` 声明 `GCS_WGS_1984`；名称取自 `name`，缺失时回退 `name_1`、`gb`。")
out.append("- 未命名记录仍保留在清单中，因为它们同样带有明确的类型与坐标；如需按名称筛选，可忽略「（未命名）」行。")
out.append("- GCJ-02 由 WGS84 经标准偏移算法转换；仅用于地图展示，不作为测绘或导航依据。")
out.append("- 分类规则与项目 `scripts/build-pois.py` 一致，便于与已有 POI 图层合并。")
out.append("- 机器可读版本：`data/zhuhai-pois.csv`（UTF-8 BOM，含 osm_id 与两套坐标）、`data/zhuhai-pois.json`。")
out.append("- MinerU 原始解析输出：`data/zhuhai-mineru-raw.md`；解析结果包：`data/zhuhai-mineru-raw_mineru.zip`；送解析文档：`珠海市POI整理.pdf`。")
out.append("- 处理脚本：`scripts/build-zhuhai-poi.py`（shapefile → CSV/JSON/PDF）、`scripts/mineru-extract.py`（MinerU API）、`scripts/build-zhuhai-md.py`（Markdown 整理）。")
out.append("")

text = "\n".join(out)
with open(OUT, "w", encoding="utf-8") as f:
    f.write(text)
print("saved", OUT, len(text), "chars")
print("corrected rows:", fixed)
print("tables:", len(tables))
