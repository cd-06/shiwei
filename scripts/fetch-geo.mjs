/**
 * 抓取并整理全国行政区划边界（省 / 市 / 区县），数据源：阿里云 DataV.GeoAtlas。
 * 生成：
 *   public/data/china.geojson              全国省级边界
 *   public/data/provinces/{省adcode}.json  省内市/区县边界
 *   public/data/counties/{省adcode}.json   省内全部区县边界
 *   public/data/admin-index.json           可检索的行政区划树
 * 仅用于地图展示，边界不作为测绘或行政依据。
 */
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '..');
const OUT = path.join(ROOT, 'public', 'data');
const BASE = 'https://geo.datav.aliyun.com/areas_v3/bound/';

const roundGeometry = (geometry) => {
  if (!geometry) return geometry;
  const round = (coords) => {
    if (typeof coords[0] === 'number') return [Number(coords[0].toFixed(4)), Number(coords[1].toFixed(4))];
    return coords.map(round);
  };
  return { type: geometry.type, coordinates: round(geometry.coordinates) };
};

const cleanProps = (p, extra = {}) => ({
  name: p.name || '南海诸岛',
  adcode: String(p.adcode),
  level: p.level || (p.adcode === '100000_JD' ? 'special' : ''),
  center: p.center || p.centroid || null,
  centroid: p.centroid || p.center || null,
  childrenNum: p.childrenNum ?? 0,
  parent: p.parent?.adcode ? String(p.parent.adcode) : null,
  ...extra,
});

const cleanFeature = (f, extra) => ({
  type: 'Feature',
  properties: cleanProps(f.properties, extra),
  geometry: roundGeometry(f.geometry),
});

const featureCollection = (features) => ({ type: 'FeatureCollection', features });

let requestCount = 0;
const failures = [];

async function getJSON(adcode) {
  const url = `${BASE}${adcode}_full.json`;
  for (let attempt = 0; attempt < 3; attempt += 1) {
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(45000) });
      requestCount += 1;
      if (res.status === 404) return null;
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return await res.json();
    } catch (err) {
      if (attempt === 2) {
        failures.push({ adcode, message: err.message });
        return null;
      }
      await new Promise((resolve) => setTimeout(resolve, 800 * (attempt + 1)));
    }
  }
  return null;
}

async function mapLimit(items, limit, worker) {
  const results = new Array(items.length);
  let cursor = 0;
  const runners = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (cursor < items.length) {
      const index = cursor;
      cursor += 1;
      results[index] = await worker(items[index], index);
    }
  });
  await Promise.all(runners);
  return results;
}

await mkdir(path.join(OUT, 'provinces'), { recursive: true });
await mkdir(path.join(OUT, 'counties'), { recursive: true });

console.log('抓取全国省级边界 …');
const chinaRaw = await getJSON(100000);
if (!chinaRaw) throw new Error('无法获取全国边界数据');

const provinceFeatures = chinaRaw.features.map((f) => cleanFeature(f));
const china = featureCollection(provinceFeatures);
await writeFile(path.join(OUT, 'china.geojson'), JSON.stringify(china));
console.log(`  省级要素 ${provinceFeatures.length}，${(JSON.stringify(china).length / 1024).toFixed(0)} KB`);

const provinces = [];

for (const provinceFeature of provinceFeatures) {
  const p = provinceFeature.properties;
  if (p.adcode === '100000_JD' || p.adcode === '710000' || !p.childrenNum) {
    provinces.push({ ...p, children: [] });
    console.log(`跳过 ${p.name}（无下级边界数据）`);
    continue;
  }

  const provinceRaw = await getJSON(p.adcode);
  if (!provinceRaw) {
    provinces.push({ ...p, children: [] });
    console.log(`跳过 ${p.name}（省级数据不可用）`);
    continue;
  }

  const children = provinceRaw.features.map((f) => cleanFeature(f, { province: p.name, provinceAdcode: p.adcode }));
  const childrenCollection = featureCollection(children);
  await writeFile(path.join(OUT, 'provinces', `${p.adcode}.json`), JSON.stringify(childrenCollection));

  // 直辖市的下级本身就是区县；其余省份的下级为地级市，需要继续抓取区县。
  const cityFeatures = children.filter((f) => f.properties.level === 'city' && f.properties.childrenNum > 0);
  let countyFeatures = [];
  if (cityFeatures.length) {
    const groups = await mapLimit(cityFeatures, 6, async (cityFeature) => {
      const city = cityFeature.properties;
      const cityRaw = await getJSON(city.adcode);
      if (!cityRaw) return [];
      return cityRaw.features.map((f) => cleanFeature(f, {
        province: p.name,
        provinceAdcode: p.adcode,
        city: city.name,
        cityAdcode: city.adcode,
      }));
    });
    const seen = new Set();
    for (const feature of groups.flat()) {
      if (seen.has(feature.properties.adcode)) continue;
      seen.add(feature.properties.adcode);
      countyFeatures.push(feature);
    }
    if (countyFeatures.length) {
      await writeFile(
        path.join(OUT, 'counties', `${p.adcode}.json`),
        JSON.stringify(featureCollection(countyFeatures)),
      );
    }
  }

  const countiesByCity = new Map();
  for (const county of countyFeatures) {
    const key = county.properties.cityAdcode || 'direct';
    if (!countiesByCity.has(key)) countiesByCity.set(key, []);
    countiesByCity.get(key).push(county);
  }

  const nested = children.map((f) => {
    const c = f.properties;
    const ownCounties = countiesByCity.get(c.adcode) || [];
    const isMunicipalityDistrict = c.level === 'district';
    return {
      ...c,
      children: isMunicipalityDistrict
        ? []
        : ownCounties.map((countyFeature) => ({ ...countyFeature.properties, children: [] })),
      // 直辖市的区县位于第二层，为前端统一按“区县”展示保留标记。
      municipality: isMunicipalityDistrict,
    };
  });

  provinces.push({ ...p, children: nested });
  console.log(`${p.name}: ${children.length} 个下级 / ${countyFeatures.length} 个区县`);
}

const adminIndex = {
  generatedAt: new Date().toISOString(),
  source: 'DataV.GeoAtlas（仅用于地图展示）',
  provinces,
};
await writeFile(path.join(OUT, 'admin-index.json'), JSON.stringify(adminIndex));

const normalProvinces = provinces.filter((province) => province.adcode !== '100000_JD' && province.name);
const prefectureLevel = provinces.reduce(
  (total, province) => total + (province.children || []).filter((child) => child.level === 'city').length,
  0,
);
const municipalityDistricts = provinces.reduce(
  (total, province) => total + (province.children || []).filter((child) => child.level === 'district').length,
  0,
);
const countiesUnderCities = provinces.reduce(
  (total, province) => total + (province.children || []).reduce((sum, child) => sum + (child.children || []).length, 0),
  0,
);
const stats = {
  provinceLevel: normalProvinces.length,
  prefectureLevel,
  municipalityDistricts,
  countyLevel: countiesUnderCities + municipalityDistricts,
  specialAreas: provinces.length - normalProvinces.length,
  totalBoundaries: provinces.length + prefectureLevel + municipalityDistricts + countiesUnderCities,
  requests: requestCount,
  failures,
};
await writeFile(path.join(OUT, 'geo-stats.json'), JSON.stringify(stats, null, 2));
console.log('完成：', stats);
