"""
读取 data/xiamen-pois.json，生成面向阅读的呈现材料：
  厦门市POI数据整理.md      分类清单 + 坐标 + 类型字典 + 口径说明
  厦门市POI数据一览.html    自带数据的可筛选查看页（无需服务器，双击即可打开）
"""
import datetime
import html
import json
import os

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SRC = os.path.join(ROOT, "data", "xiamen-pois.json")
OUT_MD = os.path.join(ROOT, "厦门市POI数据整理.md")
OUT_HTML = os.path.join(ROOT, "厦门市POI数据一览.html")

data = json.load(open(SRC, encoding="utf-8"))
stats = data["stats"]
rows = data["pois"]
mapped = [r for r in rows if r["map_imported"]]
TODAY = datetime.date.today().isoformat()

CAT_ORDER = [("hotel", "酒店住宿"), ("sight", "旅游景点"), ("shopping", "购物商店"),
             ("food", "餐饮美食"), ("transport", "交通"), ("other", "服务与其他")]
CAT_INTRO = {
    "hotel": "连锁与经济型酒店为主，含少量青年旅舍；可直接作为住宿备选。",
    "sight": "含景点、观景点、纪念地、博物馆、公园、游客中心等；其中相当一部分是万石植物园内的细分园区。",
    "shopping": "含购物中心、百货、超市、便利店，以及服装、书店、五金、美发等街铺。",
    "food": "含餐厅、咖啡馆、快餐、面包店、酒吧、饮品店等。",
    "transport": "几乎全部为公共自行车站点（原始名称末尾的站点编号已去除），另有 1 家租车行。",
    "other": "银行、邮局、医院、学校、公厕、运动场等生活服务设施。",
}


def esc(text):
    return str(text).replace("|", "\\|").replace("\n", " ")


def md_table(header, body):
    out = ["| " + " | ".join(esc(h) for h in header) + " |",
           "| " + " | ".join("---" for _ in header) + " |"]
    for row in body:
        out.append("| " + " | ".join(esc(c) for c in row) + " |")
    return "\n".join(out)


def coord_table(group):
    body = [[r["index"], r["name"], r["fclass"], r["fclass_cn"],
             "%.6f" % r["lng_wgs84"], "%.6f" % r["lat_wgs84"],
             "%.6f" % r["lng_gcj02"], "%.6f" % r["lat_gcj02"]] for r in group]
    return md_table(["序号", "名称", "原始类型 fclass", "中文类型",
                     "WGS84 经度", "WGS84 纬度", "GCJ-02 经度", "GCJ-02 纬度"], body)


# ============================== Markdown ==============================
md = []
md.append("# 厦门市 POI 数据整理")
md.append("")
md.append("> 数据来源：`【批量下载】厦门市等.zip` → `遥感/D161中国POI数据/分市/厦门市.shp`（含 `.dbf`、`.prj`、`.cpg`）  ")
md.append("> 处理方式：读取 shapefile 几何点与 dbf 属性 → 名称清洗 → 六大类归并 → WGS84 转 GCJ-02 → 输出 CSV/JSON 并并入地图 POI 图层  ")
md.append("> 坐标系：WGS84（`GCS_WGS_1984`）为原始值，另附高德/国内地图使用的 GCJ-02 转换值  ")
md.append("> 整理日期：%s  " % TODAY)
md.append("> 配套文件：`data/xiamen-pois.csv`（完整清单）、`data/xiamen-pois.json`（结构化数据）、`厦门市POI数据一览.html`（可筛选查看页）")
md.append("")

b = stats["boundsNamed"]
md.append("## 一、数据概览")
md.append("")
md.append(md_table(["指标", "数值", "说明"], [
    ["原始记录", "{:,}".format(stats["records"]), "shapefile 点记录总数，每条对应一处地点"],
    ["有名称记录", "{:,}".format(stats["named"]), "名称为空或只有编号的记录无法用于检索"],
    ["已导入地图图层", "{:,}".format(stats["mapImported"]), "与 `public/data/pois.geojson` 中厦门市条目一一对应"],
    ["原始类型 fclass", "%d 种" % stats["fclassCount"], "OSM 原始分类，见第十节字典"],
    ["经度范围（有名称）", "%.4f° E – %.4f° E" % (b["lngMin"], b["lngMax"]), "覆盖厦门岛内外及翔安、同安、集美、海沧"],
    ["纬度范围（有名称）", "%.4f° N – %.4f° N" % (b["latMin"], b["latMax"]), ""],
]))
md.append("")
md.append("**分类统计**（同一份数据按三种口径：全部原始记录 / 其中有名称的 / 最终进入地图图层的）")
md.append("")
cat_body = []
for key, label in CAT_ORDER:
    c = stats["categoryCounts"][label]
    cat_body.append([label, c["all"], c["named"], c["mapped"], CAT_INTRO[key]])
tot = lambda k: sum(stats["categoryCounts"][label][k] for _, label in CAT_ORDER)
cat_body.append(["**合计**", "**%d**" % tot("all"), "**%d**" % tot("named"), "**%d**" % tot("mapped"), ""])
md.append(md_table(["分类", "全部记录", "有名称", "地图图层", "包含内容"], cat_body))
md.append("")
md.append("> 说明：酒店、景点、商店三类合计有名称 %d 条（酒店 %d、景点 %d、商店 %d），全部进入地图图层；下面第四至七节逐条列出名称与两套坐标。" % (
    sum(stats["categoryCounts"][l]["mapped"] for l in ("酒店住宿", "旅游景点", "购物商店")),
    stats["categoryCounts"]["酒店住宿"]["mapped"], stats["categoryCounts"]["旅游景点"]["mapped"],
    stats["categoryCounts"]["购物商店"]["mapped"]))
md.append("")

md.append("## 二、字段说明（`data/xiamen-pois.csv`）")
md.append("")
md.append(md_table(["列名", "含义", "示例"], [
    ["index", "清单序号，1 起，与本文表格「序号」一致", "1"],
    ["osm_id", "OSM 原始要素 ID，可用于溯源", "660688688"],
    ["name", "地点名称（公共自行车站点已去除末尾编号；无名称记为「（未命名）」）", "厦门磐基酒店"],
    ["has_name", "原始数据是否带名称", "True"],
    ["fclass", "OSM 原始类型", "hotel"],
    ["fclass_cn", "fclass 的中文译名", "酒店"],
    ["category / category_cn", "归并后的六大类（英文键 / 中文名）", "hotel / 酒店住宿"],
    ["code", "原始数据中的分类代码（与 fclass 对应，如 2401=hotel）", "2401"],
    ["lng_wgs84 / lat_wgs84", "原始 WGS84 经纬度（6 位小数，约 0.1 米分辨率）", "118.115646 / 24.484666"],
    ["lng_gcj02 / lat_gcj02", "转换为 GCJ-02 后的经纬度，用于高德、腾讯等国内底图", "118.120606 / 24.482013"],
    ["map_imported", "是否已进入地图 POI 图层", "True"],
    ["note", "未进入地图图层的原因；空白表示已导入", ""],
]))
md.append("")
md.append("CSV 为 UTF-8 带 BOM 编码，Excel / WPS 双击打开中文不乱码。")
md.append("")

md.append("## 三、清洗规则与口径")
md.append("")
ex = stats["excluded"]
md.append("1. **原始 %d 条 → 有名称 %d 条 → 地图图层 %d 条**。未进入地图图层的记录仍完整保留在 CSV/JSON 中，只是 `map_imported=False` 并在 `note` 写明原因，便于复核。" % (
    stats["records"], stats["named"], stats["mapImported"]))
md.append("2. 未导入的原因分布：" + "、".join("%s %d 条" % (k, v) for k, v in ex.items()) + "。")
md.append("3. **名称清洗**：%d 条公共自行车站点名称末尾带有站点编号（如 `奥林匹克博物馆北站 1049<`、`软件园54号楼站 131500`），已统一去除；`266`、`267` 这类只剩编号的站点视为无名称。" % stats["renamedBicycleStations"])
md.append("4. **敏感设施剔除**：与项目既有口径一致，`police`（派出所、交警大队等）等类别不进入旅行图层。")
md.append("5. **重复记录**：`osm_id` 相同的要素只保留第一条，厦门有 1 条重复（香港回归祖国纪念碑，分别以 `memorial`、`attraction` 出现）。")
md.append("6. **坐标转换**：WGS84 → GCJ-02 使用与 `scripts/build-pois.py` 相同的算法；在厦门，两套坐标相差约 500 米，直接混用会导致点位偏移，请按底图选用。")
md.append("7. **与地图一致**：`scripts/build-pois.py` 已重新运行，`public/data/pois.geojson` 现含 20 个市州、%s 条 POI，其中厦门 %d 条。" % ("{:,}".format(17168), stats["mapImported"]))
md.append("")

sec = 4
cn_num = {4: "四", 5: "五", 6: "六", 7: "七", 8: "八", 9: "九"}
for key, label in CAT_ORDER:
    group = [r for r in mapped if r["category"] == key]
    md.append("## %s、%s（%d 条）" % (cn_num[sec], label, len(group)))
    md.append("")
    md.append(CAT_INTRO[key])
    md.append("")
    md.append(coord_table(group))
    md.append("")
    sec += 1

md.append("## 十、类型字典（fclass → 中文，全部 %d 种）" % stats["fclassCount"])
md.append("")
md.append(md_table(["fclass", "中文类型", "全部记录", "地图图层"],
                   [[x["fclass"], x["cn"], x["all"], x["mapped"]] for x in stats["topFclasses"]]))
md.append("")

# 质量观察：用数据说话
TRAD_ONLY = set("廈門飯賓館灣園區號樓臺學圖書廁錦國東際華龍豐萬興來體藝術陽島嶼橋頭車馬鳳鳥魚貝見頁風飛")
zh_trad = [r["name"] for r in mapped if any(ch in TRAD_ONLY for ch in r["name"])]
foreign_only = [r for r in mapped if not any("\u4e00" <= ch <= "\u9fff" for ch in r["name"])]
hotel_generic = [r for r in mapped if r["name"] in {"酒店", "宾馆", "旅馆"}]
md.append("## 十一、数据质量提示")
md.append("")
md.append("- **命名语言混杂**：地图图层中有 %d 条名称不含中文字符（如 `Sheraton`、`Langham Place`、`Walmart`），%d 条使用繁体字（如 `廈門牡丹港都大酒店`）；均为原始 OSM 名称，未做统一改写，检索时建议中英文都试。" % (len(foreign_only), len(set(zh_trad))))
md.append("- **泛化名称**：酒店类中有 %d 条名称只写「酒店」，无法区分具体门店，建议在地图上以坐标为准或人工补充；未删除。" % len(hotel_generic))
md.append("- **景点构成**：景点类 64 条里，万石植物园片区（多肉植物区、雨林世界、藤本植物区、蔷薇园等）占了不少，真正独立的景区数量少于条目数；另有个别 OSM 原始噪声（如 `（笃行5-405）`、`司机休息室`）。")
md.append("- **交通构成**：交通类 109 条中 108 条是公共自行车站点，没有机场、火车站、码头等枢纽记录；需要时请用项目里的「地图点选自定义地点」补充。")
md.append("- **时效性**：数据为用户提供的历史 OSM 快照，店铺开关、名称、位置可能已变化；出行前建议用「高德」链接核对。")
md.append("")

with open(OUT_MD, "w", encoding="utf-8", newline="\n") as f:
    f.write("\n".join(md))
print("md", OUT_MD, os.path.getsize(OUT_MD), "bytes")

# ============================== HTML ==============================
CAT_COLOR = {"hotel": "#7c3aed", "sight": "#059669", "shopping": "#db2777",
             "food": "#d97706", "transport": "#2563eb", "other": "#64748b"}
order_idx = {k: i for i, (k, _) in enumerate(CAT_ORDER)}
mapped_sorted = sorted(mapped, key=lambda r: (order_idx[r["category"]], r["index"]))
records = []
for r in mapped_sorted:
    records.append({
        "i": r["index"], "n": r["name"], "c": r["category"], "f": r["fclass_cn"],
        "w": "%.6f, %.6f" % (r["lng_wgs84"], r["lat_wgs84"]),
        "g": "%.6f, %.6f" % (r["lng_gcj02"], r["lat_gcj02"]),
        "gl": "%.6f" % r["lng_gcj02"], "ga": "%.6f" % r["lat_gcj02"],
    })
tabs = [{"k": "all", "label": "全部", "n": len(records)}] + [
    {"k": k, "label": l, "n": sum(1 for r in records if r["c"] == k)} for k, l in CAT_ORDER]
legend = [{"k": k, "label": l, "color": CAT_COLOR[k]} for k, l in CAT_ORDER]
payload = {"records": records, "tabs": tabs, "legend": legend,
           "meta": {"date": TODAY, "records": stats["records"], "named": stats["named"],
                    "mapped": stats["mapImported"], "fclass": stats["fclassCount"],
                    "lngMin": "%.4f" % b["lngMin"], "lngMax": "%.4f" % b["lngMax"],
                    "latMin": "%.4f" % b["latMin"], "latMax": "%.4f" % b["latMax"]}}
DATA_JSON = json.dumps(payload, ensure_ascii=False, separators=(",", ":")).replace("</", "<\\/")

HTML = """<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>厦门市 POI 数据一览 · 拾味山河</title>
<style>
:root{
  --bg:#f6f3ec; --paper:#fffdf8; --ink:#1f2937; --muted:#6b6257; --line:#e4dccd;
  --accent:#9a3412; --accent-soft:#fdeee2; --mono:"Consolas","SFMono-Regular","Menlo",monospace;
  --shadow:0 1px 2px rgba(60,40,20,.06),0 8px 24px rgba(60,40,20,.06);
}
*{box-sizing:border-box}
html,body{margin:0;padding:0}
body{background:var(--bg);color:var(--ink);font-family:"PingFang SC","Microsoft YaHei","Noto Sans SC",system-ui,sans-serif;font-size:14px;line-height:1.55}
header.hero{padding:34px 28px 22px;max-width:1280px;margin:0 auto}
.eyebrow{font-size:12px;letter-spacing:.22em;color:var(--accent);font-weight:600}
h1{margin:8px 0 6px;font-size:30px;letter-spacing:.02em;font-weight:700}
.sub{color:var(--muted);max-width:820px;margin:0 0 18px}
.sub code{font-family:var(--mono);background:var(--accent-soft);padding:1px 6px;border-radius:4px;font-size:12.5px;color:#7c2d12}
.chips{display:flex;flex-wrap:wrap;gap:10px}
.chip{background:var(--paper);border:1px solid var(--line);border-radius:10px;padding:8px 14px;min-width:104px;box-shadow:var(--shadow)}
.chip b{display:block;font-size:20px;font-variant-numeric:tabular-nums;line-height:1.2}
.chip span{font-size:12px;color:var(--muted)}
main{max-width:1280px;margin:0 auto;padding:0 28px 48px}
.panel{background:var(--paper);border:1px solid var(--line);border-radius:14px;box-shadow:var(--shadow);overflow:hidden}
.toolbar{display:flex;flex-wrap:wrap;gap:12px;align-items:center;justify-content:space-between;padding:14px 16px;border-bottom:1px solid var(--line)}
.tabs{display:flex;flex-wrap:wrap;gap:6px}
.tab{border:1px solid var(--line);background:transparent;color:var(--ink);border-radius:999px;padding:6px 13px;font-size:13px;cursor:pointer;font-family:inherit;transition:all .15s}
.tab:hover{border-color:#c9b79f}
.tab.on{background:var(--ink);color:#fff;border-color:var(--ink)}
.tab .cnt{opacity:.62;margin-left:4px;font-variant-numeric:tabular-nums}
.search{display:flex;align-items:center;gap:8px;background:#f5efe4;border:1px solid var(--line);border-radius:9px;padding:7px 11px;min-width:230px;flex:1 1 230px;max-width:340px}
.search input{border:0;background:transparent;outline:none;flex:1;font-size:14px;font-family:inherit;color:var(--ink);min-width:0}
.search svg{flex:none;opacity:.5}
.hint{display:flex;flex-wrap:wrap;align-items:center;gap:14px;padding:10px 16px;border-bottom:1px solid var(--line);color:var(--muted);font-size:12.5px;background:#fbf7ef}
.legend{display:flex;flex-wrap:wrap;gap:12px}
.legend i{display:inline-block;width:8px;height:8px;border-radius:50%;margin-right:5px}
#count{margin-left:auto;white-space:nowrap}
.tablewrap{overflow:auto;max-height:70vh}
table{border-collapse:collapse;width:100%;min-width:900px}
thead th{position:sticky;top:0;background:#f1ebe0;color:#57493a;font-weight:600;font-size:12.5px;text-align:left;padding:10px 12px;border-bottom:1px solid var(--line);white-space:nowrap;z-index:1}
tbody td{padding:9px 12px;border-bottom:1px solid #efe9dd;vertical-align:middle}
tbody tr:hover{background:#fdf6ea}
td.idx{color:#9b9184;font-variant-numeric:tabular-nums;width:64px}
td.name{font-weight:600;max-width:360px}
td.cat{white-space:nowrap}
.chipcat{display:inline-flex;align-items:center;gap:6px;font-size:12.5px;padding:2px 10px 2px 8px;border-radius:999px;background:#f4f0e8;color:#4b4236}
.chipcat i{width:7px;height:7px;border-radius:50%;display:inline-block}
td.type{color:var(--muted);white-space:nowrap}
td.coord{font-family:var(--mono);font-size:12.5px;color:#3f3a33;white-space:nowrap}
td.coord small{display:block;font-family:inherit;color:#9b9184;font-size:11px;letter-spacing:.03em}
td a.amap{display:inline-block;border:1px solid var(--line);border-radius:7px;padding:4px 10px;font-size:12.5px;color:var(--accent);text-decoration:none;white-space:nowrap;background:#fff}
td a.amap:hover{background:var(--accent-soft);border-color:#e7c4ae}
.empty{padding:40px 16px;text-align:center;color:var(--muted)}
footer{max-width:1280px;margin:0 auto;padding:0 28px 40px;color:var(--muted);font-size:12.5px;line-height:1.8}
footer code{font-family:var(--mono);background:#ece5d8;padding:1px 5px;border-radius:4px;font-size:12px}
@media (max-width:720px){
  header.hero{padding:24px 16px 16px} h1{font-size:24px}
  main,footer{padding-left:16px;padding-right:16px}
  .toolbar{padding:12px} .hint{padding:10px 12px}
  .tablewrap{max-height:none}
}
</style>
</head>
<body>
<header class="hero">
  <div class="eyebrow">拾味山河 · 厦门市 POI 数据整理</div>
  <h1>厦门市兴趣点一览</h1>
  <p class="sub">来源于 <code>【批量下载】厦门市等.zip</code> 中的 D161 分市 shapefile（<code>厦门市.shp</code>）。原始坐标 WGS84，另附高德 GCJ-02 转换值；表中为已进入地图图层的 <b id="m-mapped"></b> 条有名称记录。</p>
  <div class="chips" id="chips"></div>
</header>
<main>
  <section class="panel">
    <div class="toolbar">
      <div class="tabs" id="tabs" role="tablist"></div>
      <label class="search">
        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><circle cx="11" cy="11" r="7"/><path d="M20 20l-3.6-3.6"/></svg>
        <input id="q" type="search" placeholder="搜索名称或类型，如 酒店 / 咖啡 / 鼓浪屿" autocomplete="off">
      </label>
    </div>
    <div class="hint">
      <div class="legend" id="legend"></div>
      <span id="count"></span>
    </div>
    <div class="tablewrap">
      <table>
        <thead><tr>
          <th>序号</th><th>名称</th><th>分类</th><th>类型</th><th>WGS84（原始）</th><th>GCJ-02（高德）</th><th>地图</th>
        </tr></thead>
        <tbody id="rows"></tbody>
      </table>
    </div>
  </section>
</main>
<footer>
  坐标均为十进制度，保留 6 位小数。<b>WGS84</b> 适用于 OSM、GPS 与部分国际底图；<b>GCJ-02</b> 适用于高德、腾讯及本项目底图，两者在厦门相差约 500 米，请勿混用。<br>
  完整 1,367 条原始记录（含未命名点位及剔除原因）见 <code>data/xiamen-pois.csv</code>；文字版整理见 <code>厦门市POI数据整理.md</code>。
</footer>
<script>
const DATA = __DATA_JSON__;
const COLOR = {}; DATA.legend.forEach(x => COLOR[x.k] = x.color);
const LABEL = {}; DATA.legend.forEach(x => LABEL[x.k] = x.label);
const compact = DATA.records.map(r => [r.i, r.n, r.c, r.f, r.w, r.g, r.gl, r.ga]);
let curTab = 'all', curQ = '';
const $ = s => document.querySelector(s);
const esc = s => String(s).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));

$('#m-mapped').textContent = DATA.meta.mapped;
const chips = [
  ['原始记录', DATA.meta.records], ['有名称', DATA.meta.named], ['地图图层', DATA.meta.mapped],
  ['原始类型', DATA.meta.fclass + ' 种'], ['经度范围', DATA.meta.lngMin + '–' + DATA.meta.lngMax],
  ['纬度范围', DATA.meta.latMin + '–' + DATA.meta.latMax],
];
$('#chips').innerHTML = chips.map(c => '<div class="chip"><b>' + esc(c[1]) + '</b><span>' + esc(c[0]) + '</span></div>').join('');
$('#legend').innerHTML = DATA.legend.map(x => '<span><i style="background:' + x.color + '"></i>' + esc(x.label) + '</span>').join('');

function renderTabs(){
  $('#tabs').innerHTML = DATA.tabs.map(t =>
    '<button class="tab' + (t.k === curTab ? ' on' : '') + '" data-k="' + t.k + '" role="tab">' + esc(t.label) + '<span class="cnt">' + t.n + '</span></button>'
  ).join('');
}
function render(){
  const q = curQ.trim().toLowerCase();
  const list = compact.filter(r => (curTab === 'all' || r[2] === curTab) &&
      (!q || r[1].toLowerCase().includes(q) || r[3].toLowerCase().includes(q) || LABEL[r[2]].includes(q)));
  const html = list.map(r => {
    const href = 'https://uri.amap.com/marker?position=' + r[6] + ',' + r[7] + '&name=' + encodeURIComponent(r[1]) + '&coordinate=gaode&callnative=0';
    return '<tr>' +
      '<td class="idx">' + r[0] + '</td>' +
      '<td class="name">' + esc(r[1]) + '</td>' +
      '<td class="cat"><span class="chipcat"><i style="background:' + COLOR[r[2]] + '"></i>' + esc(LABEL[r[2]]) + '</span></td>' +
      '<td class="type">' + esc(r[3]) + '</td>' +
      '<td class="coord">' + esc(r[4]) + '<small>经度, 纬度</small></td>' +
      '<td class="coord">' + esc(r[5]) + '<small>经度, 纬度</small></td>' +
      '<td><a class="amap" target="_blank" rel="noopener" href="' + href + '">高德查看 ↗</a></td>' +
      '</tr>';
  }).join('');
  $('#rows').innerHTML = html || '<tr><td colspan="7" class="empty">没有匹配的地点，换个关键词试试。</td></tr>';
  $('#count').textContent = '当前显示 ' + list.length + ' 条' + (q || curTab !== 'all' ? '（已筛选）' : '');
}
$('#tabs').addEventListener('click', e => {
  const btn = e.target.closest('.tab'); if (!btn) return;
  curTab = btn.dataset.k; renderTabs(); render();
});
$('#q').addEventListener('input', e => { curQ = e.target.value; render(); });
renderTabs(); render();
</script>
</body>
</html>
"""
with open(OUT_HTML, "w", encoding="utf-8", newline="\n") as f:
    f.write(HTML.replace("__DATA_JSON__", DATA_JSON))
print("html", OUT_HTML, os.path.getsize(OUT_HTML), "bytes")
