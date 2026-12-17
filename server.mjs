/**
 * 拾味山河 · 零依赖本地服务
 * - 静态托管 public/
 * - SQLite 持久化地点、评论与点赞（Node.js 内置 node:sqlite）
 * - 同一局域网内的设备均可访问并参与讨论
 */
import http from 'node:http';
import { createReadStream } from 'node:fs';
import { access, mkdir, readFile, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { createHash, randomUUID } from 'node:crypto';
import { createGzip } from 'node:zlib';
import { DatabaseSync } from 'node:sqlite';
import { networkInterfaces } from 'node:os';
import { spots as seedSpots, seedComments } from './data/seed.mjs';

const ROOT = path.resolve(import.meta.dirname);
const PUBLIC = path.join(ROOT, 'public');
const DATA = path.join(ROOT, 'data');
const DB_FILE = process.env.DB_FILE || path.join(DATA, 'travel.db');
const UPLOADS = process.env.UPLOADS_DIR || path.join(DATA, 'uploads');
const PORT = Number(process.env.PORT || 4173);
const HOST = process.env.HOST || '0.0.0.0';
const CATEGORIES = new Set(['sight', 'food', 'experience', 'night']);
const COMMENT_TEMPLATES = new Set(['food', 'itinerary', 'photo', 'tips']);
const POI_COMMENT_TEMPLATES = new Set(['cost', 'time', 'environment', 'photo']);

await mkdir(DATA, { recursive: true });
await mkdir(UPLOADS, { recursive: true });

/* ------------------------------------------------------------------ */
/* 数据库                                                              */
/* ------------------------------------------------------------------ */

const db = new DatabaseSync(DB_FILE);
db.exec(`
  PRAGMA journal_mode = WAL;
  PRAGMA synchronous = NORMAL;
  PRAGMA foreign_keys = ON;

  CREATE TABLE IF NOT EXISTS meta (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS spots (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    category TEXT NOT NULL,
    province TEXT NOT NULL DEFAULT '',
    city TEXT NOT NULL DEFAULT '',
    county TEXT NOT NULL DEFAULT '',
    address TEXT NOT NULL DEFAULT '',
    lat REAL NOT NULL,
    lng REAL NOT NULL,
    summary TEXT NOT NULL DEFAULT '',
    highlights TEXT NOT NULL DEFAULT '[]',
    foods TEXT NOT NULL DEFAULT '[]',
    best_time TEXT NOT NULL DEFAULT '',
    duration TEXT NOT NULL DEFAULT '',
    tips TEXT NOT NULL DEFAULT '',
    tags TEXT NOT NULL DEFAULT '[]',
    author TEXT NOT NULL DEFAULT '拾味山河',
    base_likes INTEGER NOT NULL DEFAULT 0,
    featured INTEGER NOT NULL DEFAULT 0,
    source TEXT NOT NULL DEFAULT 'curated',
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS comments (
    id TEXT PRIMARY KEY,
    spot_id TEXT NOT NULL REFERENCES spots(id) ON DELETE CASCADE,
    parent_id TEXT REFERENCES comments(id) ON DELETE CASCADE,
    author TEXT NOT NULL,
    content TEXT NOT NULL,
    base_likes INTEGER NOT NULL DEFAULT 0,
    template TEXT NOT NULL DEFAULT '',
    location TEXT NOT NULL DEFAULT '',
    play_time TEXT NOT NULL DEFAULT '',
    weather TEXT NOT NULL DEFAULT '',
    food_shops TEXT NOT NULL DEFAULT '',
    photos TEXT NOT NULL DEFAULT '[]',
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS spot_likes (
    spot_id TEXT NOT NULL REFERENCES spots(id) ON DELETE CASCADE,
    client_id TEXT NOT NULL,
    created_at TEXT NOT NULL,
    PRIMARY KEY (spot_id, client_id)
  );

  CREATE TABLE IF NOT EXISTS comment_likes (
    comment_id TEXT NOT NULL REFERENCES comments(id) ON DELETE CASCADE,
    client_id TEXT NOT NULL,
    created_at TEXT NOT NULL,
    PRIMARY KEY (comment_id, client_id)
  );

  CREATE TABLE IF NOT EXISTS poi_comments (
    id TEXT PRIMARY KEY,
    poi_id TEXT NOT NULL,
    author TEXT NOT NULL,
    content TEXT NOT NULL,
    base_likes INTEGER NOT NULL DEFAULT 0,
    poi_name TEXT NOT NULL,
    poi_category TEXT NOT NULL DEFAULT 'other',
    poi_type TEXT NOT NULL DEFAULT '',
    province TEXT NOT NULL DEFAULT '',
    city TEXT NOT NULL DEFAULT '',
    lat REAL NOT NULL DEFAULT 0,
    lng REAL NOT NULL DEFAULT 0,
    template TEXT NOT NULL DEFAULT '',
    cost TEXT NOT NULL DEFAULT '',
    tip TEXT NOT NULL DEFAULT '',
    duration TEXT NOT NULL DEFAULT '',
    best_time TEXT NOT NULL DEFAULT '',
    environment TEXT NOT NULL DEFAULT '',
    crowd TEXT NOT NULL DEFAULT '',
    photos TEXT NOT NULL DEFAULT '[]',
    created_at TEXT NOT NULL
  );

  CREATE INDEX IF NOT EXISTS idx_comments_spot ON comments(spot_id, created_at);
  CREATE INDEX IF NOT EXISTS idx_poi_comments_poi ON poi_comments(poi_id, created_at);
  CREATE INDEX IF NOT EXISTS idx_comments_parent ON comments(parent_id);
  CREATE INDEX IF NOT EXISTS idx_spots_region ON spots(province, city, county);
`);

// 兼容已存在的旧数据库：为评论补充模板与照片字段，全部允许为空。
const commentColumns = new Set(db.prepare('PRAGMA table_info(comments)').all().map((column) => column.name));
const commentMigrations = {
  template: "TEXT NOT NULL DEFAULT ''",
  location: "TEXT NOT NULL DEFAULT ''",
  play_time: "TEXT NOT NULL DEFAULT ''",
  weather: "TEXT NOT NULL DEFAULT ''",
  food_shops: "TEXT NOT NULL DEFAULT ''",
  photos: "TEXT NOT NULL DEFAULT '[]'",
};
for (const [name, definition] of Object.entries(commentMigrations)) {
  if (!commentColumns.has(name)) db.exec(`ALTER TABLE comments ADD COLUMN ${name} ${definition}`);
}

// 兴趣点讨论同样支持模板、结构化补充信息与照片；旧库自动补列。
const poiCommentColumns = new Set(db.prepare('PRAGMA table_info(poi_comments)').all().map((column) => column.name));
const poiCommentMigrations = {
  template: "TEXT NOT NULL DEFAULT ''",
  cost: "TEXT NOT NULL DEFAULT ''",
  tip: "TEXT NOT NULL DEFAULT ''",
  duration: "TEXT NOT NULL DEFAULT ''",
  best_time: "TEXT NOT NULL DEFAULT ''",
  environment: "TEXT NOT NULL DEFAULT ''",
  crowd: "TEXT NOT NULL DEFAULT ''",
  photos: "TEXT NOT NULL DEFAULT '[]'",
};
for (const [name, definition] of Object.entries(poiCommentMigrations)) {
  if (!poiCommentColumns.has(name)) db.exec(`ALTER TABLE poi_comments ADD COLUMN ${name} ${definition}`);
}

const getMeta = db.prepare('SELECT value FROM meta WHERE key = ?');
const setMeta = db.prepare('INSERT INTO meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value');
const spotCount = db.prepare('SELECT COUNT(*) AS n FROM spots').get().n;

if (spotCount === 0) {
  console.log(`初始化数据库，写入 ${seedSpots.length} 个目的地与示例讨论 …`);
  const insertSpot = db.prepare(`
    INSERT INTO spots (id, name, category, province, city, county, address, lat, lng, summary,
      highlights, foods, best_time, duration, tips, tags, author, base_likes, featured, source, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  const insertComment = db.prepare(`
    INSERT INTO comments (id, spot_id, parent_id, author, content, base_likes, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `);

  const now = Date.now();
  db.exec('BEGIN');
  try {
    seedSpots.forEach((spot, index) => {
      insertSpot.run(
        spot.id, spot.name, spot.category, spot.province, spot.city, spot.county, spot.address,
        spot.lat, spot.lng, spot.summary, JSON.stringify(spot.highlights || []),
        JSON.stringify(spot.foods || []), spot.bestTime || '', spot.duration || '',
        spot.tips || '', JSON.stringify(spot.tags || []), spot.author || '拾味山河',
        spot.likes || 0, spot.featured ? 1 : 0, 'curated',
        new Date(now - index * 3_600_000).toISOString(),
      );
    });

    seedComments.forEach((comment, index) => {
      const topId = randomUUID();
      const topTime = new Date(now - (index + 1) * 7_300_000).toISOString();
      insertComment.run(topId, comment.spotId, null, comment.author, comment.content, comment.likes || 0, topTime);
      if (comment.reply) {
        insertComment.run(
          randomUUID(), comment.spotId, topId, comment.reply.author, comment.reply.content,
          Math.max(1, Math.round((comment.likes || 1) / 3)),
          new Date(Date.parse(topTime) + 2_600_000).toISOString(),
        );
      }
    });
    setMeta.run('seed_version', '1');
    db.exec('COMMIT');
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}

/* ------------------------------------------------------------------ */
/* 工具                                                                */
/* ------------------------------------------------------------------ */

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.geojson': 'application/geo+json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.txt': 'text/plain; charset=utf-8',
  '.md': 'text/plain; charset=utf-8',
};

const cleanText = (value, max = 300) =>
  String(value ?? '')
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, max);

const asStringArray = (value, maxItems = 6, maxLen = 80) =>
  (Array.isArray(value) ? value : [])
    .map((item) => cleanText(item, maxLen))
    .filter(Boolean)
    .slice(0, maxItems);

const nowISO = () => new Date().toISOString();

const sendJSON = (res, status, payload) => {
  const body = Buffer.from(JSON.stringify(payload));
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': body.length,
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
  });
  res.end(body);
};

const readBody = (req, limit = 96 * 1024) =>
  new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > limit) {
        reject(Object.assign(new Error('请求内容过大'), { status: 413 }));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (!chunks.length) return resolve({});
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')));
      } catch {
        reject(Object.assign(new Error('请求格式不是合法 JSON'), { status: 400 }));
      }
    });
    req.on('error', reject);
  });

/* 简单的内存限流：同一 IP 每分钟最多写 12 次。 */
const writeBuckets = new Map();
const allowWrite = (ip) => {
  const now = Date.now();
  const bucket = writeBuckets.get(ip) || [];
  const recent = bucket.filter((time) => now - time < 60_000);
  if (recent.length >= 12) return false;
  recent.push(now);
  writeBuckets.set(ip, recent);
  if (writeBuckets.size > 5_000) {
    for (const [key, times] of writeBuckets) {
      if (!times.some((time) => now - time < 60_000)) writeBuckets.delete(key);
    }
  }
  return true;
};

const getClientId = (value) => {
  const id = cleanText(value, 80);
  return /^[a-zA-Z0-9_-]{8,80}$/.test(id) ? id : null;
};

const spotSelect = `
  SELECT s.*,
    (SELECT COUNT(*) FROM comments c WHERE c.spot_id = s.id) AS comment_count,
    (SELECT COUNT(*) FROM spot_likes l WHERE l.spot_id = s.id) AS user_like_count
  FROM spots s
`;

const hydrateSpot = (row, likedIds = new Set()) => ({
  id: row.id,
  name: row.name,
  category: row.category,
  province: row.province,
  city: row.city,
  county: row.county,
  address: row.address,
  lat: row.lat,
  lng: row.lng,
  summary: row.summary,
  highlights: JSON.parse(row.highlights || '[]'),
  foods: JSON.parse(row.foods || '[]'),
  bestTime: row.best_time,
  duration: row.duration,
  tips: row.tips,
  tags: JSON.parse(row.tags || '[]'),
  author: row.author,
  likes: row.base_likes + row.user_like_count,
  featured: Boolean(row.featured),
  source: row.source,
  createdAt: row.created_at,
  commentCount: row.comment_count,
  liked: likedIds.has(row.id),
});

const hydrateComment = (row, likedIds = new Set()) => ({
  id: row.id,
  spotId: row.spot_id,
  parentId: row.parent_id,
  author: row.author,
  content: row.content,
  template: row.template || '',
  location: row.location || '',
  playTime: row.play_time || '',
  weather: row.weather || '',
  foodShops: row.food_shops || '',
  photos: (() => {
    try { return JSON.parse(row.photos || '[]'); } catch { return []; }
  })(),
  likes: row.base_likes + row.user_like_count,
  liked: likedIds.has(row.id),
  createdAt: row.created_at,
});

const hydratePoiComment = (row) => ({
  id: row.id,
  poiId: row.poi_id,
  author: row.author,
  content: row.content,
  base_likes: row.base_likes,
  likes: Number(row.base_likes || 0),
  createdAt: row.created_at,
  template: row.template || '',
  cost: row.cost || '',
  tip: row.tip || '',
  duration: row.duration || '',
  bestTime: row.best_time || '',
  environment: row.environment || '',
  crowd: row.crowd || '',
  photos: (() => {
    try {
      const parsed = JSON.parse(row.photos || '[]');
      return Array.isArray(parsed) ? parsed.filter(Boolean) : [];
    } catch { return []; }
  })(),
  targetType: 'poi',
  placeName: row.poi_name,
  placeCategory: row.poi_category || 'other',
  placeType: row.poi_type || '',
  province: row.province || '',
  city: row.city || '',
  lat: row.lat,
  lng: row.lng,
});

/* 兴趣点讨论按需校验：读取一次 pois.geojson 建立 id → 地点 索引。 */
let poiIndexPromise = null;
function loadPoiIndex() {
  if (!poiIndexPromise) {
    poiIndexPromise = readFile(path.join(PUBLIC, 'data', 'pois.geojson'), 'utf8')
      .then((raw) => {
        const geo = JSON.parse(raw);
        const index = new Map();
        for (const feature of geo.features || []) {
          const props = feature?.properties || {};
          const coords = feature?.geometry?.coordinates;
          if (!props.id || !props.name || !Array.isArray(coords)) continue;
          index.set(props.id, {
            id: props.id,
            name: props.name,
            category: props.category || 'other',
            typeCn: props.fclass_cn || props.fclass || '',
            province: props.province || '',
            city: props.city || '',
            lat: Number(coords[1]),
            lng: Number(coords[0]),
          });
        }
        return index;
      })
      .catch(() => new Map());
  }
  return poiIndexPromise;
}

const UPLOAD_URL_PATTERN = /^\/uploads\/[a-f0-9-]+\.(?:jpg|jpeg|png|webp)$/i;

function detectImageType(buffer) {
  if (buffer.length > 4 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) return 'jpg';
  if (buffer.length > 8 && buffer.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'png';
  if (buffer.length > 12 && buffer.subarray(0, 4).toString('ascii') === 'RIFF' && buffer.subarray(8, 12).toString('ascii') === 'WEBP') return 'webp';
  return null;
}

async function saveUploadedImages(images) {
  const urls = [];
  for (const image of (Array.isArray(images) ? images : []).slice(0, 4)) {
    const data = String(image?.data || '');
    const match = /^data:image\/(jpeg|jpg|png|webp);base64,([a-z0-9+/=\s]+)$/i.exec(data);
    if (!match) continue;
    const buffer = Buffer.from(match[2].replace(/\s+/g, ''), 'base64');
    if (!buffer.length || buffer.length > 2.5 * 1024 * 1024) continue;
    const detected = detectImageType(buffer);
    const claimed = match[1].toLowerCase() === 'jpeg' ? 'jpg' : match[1].toLowerCase();
    if (!detected || detected !== claimed) continue;
    const filename = `${randomUUID()}.${detected}`;
    await writeFile(path.join(UPLOADS, filename), buffer);
    urls.push(`/uploads/${filename}`);
  }
  return urls;
}

async function normalizePhotoUrls(values) {
  const urls = [];
  for (const value of asStringArray(values, 4, 200)) {
    if (!UPLOAD_URL_PATTERN.test(value)) continue;
    try {
      await access(path.join(UPLOADS, path.basename(value)));
      urls.push(value);
    } catch { /* 跳过不存在的图片 */ }
  }
  return urls;
}

/* ------------------------------------------------------------------ */
/* API 路由                                                            */
/* ------------------------------------------------------------------ */

async function handleApi(req, res, url) {
  const { pathname, searchParams } = url;
  const method = req.method;
  const ip = req.socket.remoteAddress || 'unknown';
  const clientId = getClientId(searchParams.get('clientId'));

  if (pathname === '/api/health') {
    return sendJSON(res, 200, { ok: true, time: nowISO(), spots: db.prepare('SELECT COUNT(*) n FROM spots').get().n });
  }

  if (pathname === '/api/stats') {
    const row = db.prepare(`
      SELECT
        (SELECT COUNT(*) FROM spots) AS spots,
        ((SELECT COUNT(*) FROM comments) + (SELECT COUNT(*) FROM poi_comments)) AS comments,
        (SELECT COUNT(DISTINCT province) FROM spots) AS provinces,
        (SELECT COUNT(DISTINCT province || city || county) FROM spots) AS regions
    `).get();
    return sendJSON(res, 200, { ...row, categories: 4 });
  }

  if (pathname === '/api/uploads' && method === 'POST') {
    if (!allowWrite(ip)) return sendJSON(res, 429, { error: '上传太频繁，请稍后再试' });
    const body = await readBody(req, 16 * 1024 * 1024);
    const urls = await saveUploadedImages(body.images);
    if (!urls.length) return sendJSON(res, 400, { error: '没有可用的图片，请选择 JPG、PNG 或 WebP 格式' });
    return sendJSON(res, 201, { urls });
  }

  if (pathname === '/api/spots' && method === 'GET') {
    const category = searchParams.get('category');
    const rows = db.prepare(`${spotSelect} ORDER BY s.featured DESC, s.base_likes DESC, s.created_at DESC`).all();
    const liked = clientId
      ? new Set(db.prepare('SELECT spot_id FROM spot_likes WHERE client_id = ?').all(clientId).map((item) => item.spot_id))
      : new Set();
    let items = rows.map((row) => hydrateSpot(row, liked));
    if (category && CATEGORIES.has(category)) items = items.filter((item) => item.category === category);
    return sendJSON(res, 200, { spots: items });
  }

  if (pathname === '/api/spots' && method === 'POST') {
    if (!allowWrite(ip)) return sendJSON(res, 429, { error: '操作太频繁，请稍后再试' });
    const body = await readBody(req);
    const name = cleanText(body.name, 40);
    const category = cleanText(body.category, 20);
    const lat = Number(body.lat);
    const lng = Number(body.lng);
    const summary = cleanText(body.summary, 300);
    if (name.length < 2) return sendJSON(res, 400, { error: '地点名称至少需要 2 个字' });
    if (!CATEGORIES.has(category)) return sendJSON(res, 400, { error: '请选择有效的地点类型' });
    if (!Number.isFinite(lat) || lat < 3 || lat > 54 || !Number.isFinite(lng) || lng < 73 || lng > 136) {
      return sendJSON(res, 400, { error: '请在中华人民共和国境内地图范围内选点' });
    }
    if (summary.length < 10) return sendJSON(res, 400, { error: '推荐理由至少写 10 个字，让后来的人更了解这里' });

    const id = `user-${Date.now().toString(36)}-${randomUUID().slice(0, 6)}`;
    const createdAt = nowISO();
    db.prepare(`
      INSERT INTO spots (id, name, category, province, city, county, address, lat, lng, summary,
        highlights, foods, best_time, duration, tips, tags, author, base_likes, featured, source, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '[]', '[]', ?, ?, ?, ?, ?, 0, 0, 'community', ?)
    `).run(
      id, name, category,
      cleanText(body.province, 30), cleanText(body.city, 30), cleanText(body.county, 30),
      cleanText(body.address, 80), lat, lng, summary,
      cleanText(body.bestTime, 40), cleanText(body.duration, 40), cleanText(body.tips, 160),
      JSON.stringify(asStringArray(body.tags, 4, 12)), cleanText(body.author, 20) || '匿名旅行者',
      createdAt,
    );
    const row = db.prepare(`${spotSelect} WHERE s.id = ?`).get(id);
    return sendJSON(res, 201, { spot: hydrateSpot(row) });
  }

  const poiCommentsMatch = pathname.match(/^\/api\/pois\/([a-zA-Z0-9_-]+)\/comments$/);
  if (poiCommentsMatch) {
    const poi = (await loadPoiIndex()).get(poiCommentsMatch[1]);
    if (!poi) return sendJSON(res, 404, { error: '没有找到这个兴趣点' });
    if (method === 'GET') {
      const comments = db.prepare('SELECT * FROM poi_comments WHERE poi_id = ? ORDER BY created_at ASC')
        .all(poi.id)
        .map(hydratePoiComment);
      return sendJSON(res, 200, { comments });
    }
    if (method === 'POST') {
      if (!allowWrite(ip)) return sendJSON(res, 429, { error: '说得太快啦，休息一分钟再来' });
      const body = await readBody(req, 64 * 1024);
      const content = cleanText(body.content, 500);
      const author = cleanText(body.author, 20) || '匿名旅行者';
      if (content.length < 2) return sendJSON(res, 400, { error: '讨论至少需要 2 个字' });
      const rawTemplate = cleanText(body.template, 20);
      const template = POI_COMMENT_TEMPLATES.has(rawTemplate) ? rawTemplate : '';
      const cost = cleanText(body.cost, 60);
      const tip = cleanText(body.tip, 80);
      const duration = cleanText(body.duration, 60);
      const bestTime = cleanText(body.bestTime, 60);
      const environment = cleanText(body.environment, 120);
      const crowd = cleanText(body.crowd, 80);
      const photos = await normalizePhotoUrls(body.photos);
      const id = randomUUID();
      db.prepare(`
        INSERT INTO poi_comments
          (id, poi_id, author, content, base_likes, poi_name, poi_category, poi_type, province, city, lat, lng,
           template, cost, tip, duration, best_time, environment, crowd, photos, created_at)
        VALUES (?, ?, ?, ?, 0, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        id, poi.id, author, content, poi.name, poi.category, poi.typeCn, poi.province, poi.city, poi.lat, poi.lng,
        template, cost, tip, duration, bestTime, environment, crowd, JSON.stringify(photos), nowISO(),
      );
      const row = db.prepare('SELECT * FROM poi_comments WHERE id = ?').get(id);
      return sendJSON(res, 201, { comment: hydratePoiComment(row) });
    }
    return sendJSON(res, 405, { error: '不支持的请求方法' });
  }

  const spotMatch = pathname.match(/^\/api\/spots\/([a-zA-Z0-9_-]+)$/);
  if (spotMatch && method === 'GET') {
    const row = db.prepare(`${spotSelect} WHERE s.id = ?`).get(spotMatch[1]);
    if (!row) return sendJSON(res, 404, { error: '没有找到这个地点' });
    const likedSpots = clientId
      ? new Set(db.prepare('SELECT spot_id FROM spot_likes WHERE client_id = ? AND spot_id = ?').all(clientId, row.id).map((item) => item.spot_id))
      : new Set();
    const likedComments = clientId
      ? new Set(db.prepare('SELECT comment_id FROM comment_likes WHERE client_id = ?').all(clientId).map((item) => item.comment_id))
      : new Set();
    const comments = db.prepare(`
      SELECT c.*,
        (SELECT COUNT(*) FROM comment_likes cl WHERE cl.comment_id = c.id) AS user_like_count
      FROM comments c
      WHERE c.spot_id = ?
      ORDER BY c.created_at ASC
    `).all(row.id).map((comment) => hydrateComment(comment, likedComments));
    return sendJSON(res, 200, { spot: hydrateSpot(row, likedSpots), comments });
  }

  const commentsMatch = pathname.match(/^\/api\/spots\/([a-zA-Z0-9_-]+)\/comments$/);
  if (commentsMatch) {
    const spot = db.prepare('SELECT id FROM spots WHERE id = ?').get(commentsMatch[1]);
    if (!spot) return sendJSON(res, 404, { error: '没有找到这个地点' });
    if (method === 'GET') {
      const likedComments = clientId
        ? new Set(db.prepare('SELECT comment_id FROM comment_likes WHERE client_id = ?').all(clientId).map((item) => item.comment_id))
        : new Set();
      const comments = db.prepare(`
        SELECT c.*,
          (SELECT COUNT(*) FROM comment_likes cl WHERE cl.comment_id = c.id) AS user_like_count
        FROM comments c WHERE c.spot_id = ? ORDER BY c.created_at ASC
      `).all(spot.id).map((comment) => hydrateComment(comment, likedComments));
      return sendJSON(res, 200, { comments });
    }
    if (method === 'POST') {
      if (!allowWrite(ip)) return sendJSON(res, 429, { error: '说得太快啦，休息一分钟再来' });
      const body = await readBody(req, 256 * 1024);
      const content = cleanText(body.content, 500);
      const author = cleanText(body.author, 20) || '匿名旅行者';
      const parentId = body.parentId ? cleanText(body.parentId, 80) : null;
      if (content.length < 2) return sendJSON(res, 400, { error: '评论至少需要 2 个字' });
      if (parentId) {
        const parent = db.prepare('SELECT id, spot_id, parent_id FROM comments WHERE id = ?').get(parentId);
        if (!parent || parent.spot_id !== spot.id) return sendJSON(res, 400, { error: '回复的评论不存在' });
        if (parent.parent_id) return sendJSON(res, 400, { error: '目前仅支持一级回复' });
      }
      const template = !parentId && COMMENT_TEMPLATES.has(cleanText(body.template, 30))
        ? cleanText(body.template, 30)
        : '';
      const location = parentId ? '' : cleanText(body.location, 80);
      const playTime = parentId ? '' : cleanText(body.playTime, 60);
      const weather = parentId ? '' : cleanText(body.weather, 60);
      const foodShops = parentId ? '' : cleanText(body.foodShops, 300);
      const photos = parentId ? [] : await normalizePhotoUrls(body.photos);
      const id = randomUUID();
      db.prepare(`
        INSERT INTO comments
          (id, spot_id, parent_id, author, content, base_likes, template, location, play_time, weather, food_shops, photos, created_at)
        VALUES (?, ?, ?, ?, ?, 0, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        id, spot.id, parentId, author, content,
        template, location, playTime, weather, foodShops, JSON.stringify(photos), nowISO(),
      );
      const row = db.prepare(`
        SELECT c.*, 0 AS user_like_count FROM comments c WHERE c.id = ?
      `).get(id);
      return sendJSON(res, 201, { comment: hydrateComment(row) });
    }
    return sendJSON(res, 405, { error: '不支持的请求方法' });
  }

  const spotLikeMatch = pathname.match(/^\/api\/spots\/([a-zA-Z0-9_-]+)\/like$/);
  if (spotLikeMatch && method === 'POST') {
    if (!allowWrite(ip)) return sendJSON(res, 429, { error: '操作太频繁，请稍后再试' });
    const body = await readBody(req, 4096);
    const id = getClientId(body.clientId);
    if (!id) return sendJSON(res, 400, { error: '缺少有效的客户端标识' });
    const spot = db.prepare('SELECT id, base_likes FROM spots WHERE id = ?').get(spotLikeMatch[1]);
    if (!spot) return sendJSON(res, 404, { error: '没有找到这个地点' });
    const existing = db.prepare('SELECT 1 FROM spot_likes WHERE spot_id = ? AND client_id = ?').get(spot.id, id);
    if (existing) {
      db.prepare('DELETE FROM spot_likes WHERE spot_id = ? AND client_id = ?').run(spot.id, id);
    } else {
      db.prepare('INSERT INTO spot_likes (spot_id, client_id, created_at) VALUES (?, ?, ?)').run(spot.id, id, nowISO());
    }
    const count = db.prepare('SELECT COUNT(*) n FROM spot_likes WHERE spot_id = ?').get(spot.id).n;
    return sendJSON(res, 200, { liked: !existing, likes: spot.base_likes + Number(count) });
  }

  const commentLikeMatch = pathname.match(/^\/api\/comments\/([a-fA-F0-9-]+)\/like$/);
  if (commentLikeMatch && method === 'POST') {
    if (!allowWrite(ip)) return sendJSON(res, 429, { error: '操作太频繁，请稍后再试' });
    const body = await readBody(req, 4096);
    const id = getClientId(body.clientId);
    if (!id) return sendJSON(res, 400, { error: '缺少有效的客户端标识' });
    const comment = db.prepare('SELECT id, base_likes FROM comments WHERE id = ?').get(commentLikeMatch[1]);
    if (!comment) return sendJSON(res, 404, { error: '没有找到这条评论' });
    const existing = db.prepare('SELECT 1 FROM comment_likes WHERE comment_id = ? AND client_id = ?').get(comment.id, id);
    if (existing) {
      db.prepare('DELETE FROM comment_likes WHERE comment_id = ? AND client_id = ?').run(comment.id, id);
    } else {
      db.prepare('INSERT INTO comment_likes (comment_id, client_id, created_at) VALUES (?, ?, ?)').run(comment.id, id, nowISO());
    }
    const count = db.prepare('SELECT COUNT(*) n FROM comment_likes WHERE comment_id = ?').get(comment.id).n;
    return sendJSON(res, 200, { liked: !existing, likes: comment.base_likes + Number(count) });
  }

  if (pathname === '/api/feed' && method === 'GET') {
    const rows = db.prepare(`
      SELECT c.*, s.name AS spot_name, s.category AS spot_category, s.province, s.city, s.county,
        (SELECT COUNT(*) FROM comment_likes cl WHERE cl.comment_id = c.id) AS user_like_count
      FROM comments c JOIN spots s ON s.id = c.spot_id
      WHERE c.parent_id IS NULL
      ORDER BY c.created_at DESC LIMIT 40
    `).all();
    const spotComments = rows.map((row) => ({
      ...hydrateComment(row),
      targetType: 'spot',
      spotName: row.spot_name,
      spotCategory: row.spot_category,
      province: row.province,
      city: row.city,
      county: row.county,
    }));
    const poiComments = db.prepare('SELECT * FROM poi_comments ORDER BY created_at DESC LIMIT 40')
      .all()
      .map(hydratePoiComment);
    const comments = [...spotComments, ...poiComments]
      .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt))
      .slice(0, 40);
    return sendJSON(res, 200, { comments });
  }

  return sendJSON(res, 404, { error: '接口不存在' });
}

/* ------------------------------------------------------------------ */
/* 静态文件                                                            */
/* ------------------------------------------------------------------ */

const gzipCache = new Map();
const MAX_CACHE_FILE = 6 * 1024 * 1024;

async function serveUpload(req, res, url) {
  let pathname;
  try { pathname = decodeURIComponent(url.pathname); } catch { res.writeHead(400).end('Bad Request'); return; }
  const filename = path.basename(pathname);
  if (!/^[a-f0-9-]+\.(?:jpg|jpeg|png|webp)$/i.test(filename)) {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }).end('404 · 图片不存在');
    return;
  }
  const filePath = path.join(UPLOADS, filename);
  let fileStat;
  try {
    fileStat = await stat(filePath);
    if (!fileStat.isFile()) throw new Error('not a file');
  } catch {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }).end('404 · 图片不存在');
    return;
  }
  const ext = path.extname(filename).toLowerCase();
  const headers = {
    'Content-Type': MIME[ext] || 'application/octet-stream',
    'Content-Length': fileStat.size,
    'Cache-Control': 'public, max-age=31536000, immutable',
    'X-Content-Type-Options': 'nosniff',
  };
  res.writeHead(200, headers);
  if (req.method === 'HEAD') return res.end();
  createReadStream(filePath).pipe(res);
}

async function serveStatic(req, res, url) {
  let pathname;
  try {
    pathname = decodeURIComponent(url.pathname);
  } catch {
    res.writeHead(400).end('Bad Request');
    return;
  }
  if (pathname.endsWith('/')) pathname += 'index.html';
  const filePath = path.resolve(PUBLIC, `.${pathname}`);
  if (!filePath.startsWith(PUBLIC + path.sep) && filePath !== PUBLIC) {
    res.writeHead(403).end('Forbidden');
    return;
  }

  let fileStat;
  try {
    fileStat = await stat(filePath);
    if (!fileStat.isFile()) throw new Error('not a file');
  } catch {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }).end('404 · 页面不存在');
    return;
  }

  const ext = path.extname(filePath).toLowerCase();
  const mime = MIME[ext] || 'application/octet-stream';
  // 地图数据会随重新构建而变化，必须让浏览器每次回源校验（ETag 命中时仍是 304，开销很小）。
  const cacheControl = pathname.startsWith('/data/')
    ? 'no-cache'
    : pathname.startsWith('/vendor/')
      ? 'public, max-age=604800'
      : ext === '.html' || ext === '.js' || ext === '.css'
        ? 'no-cache'
        : 'public, max-age=3600';
  const etag = `W/"${fileStat.size.toString(16)}-${fileStat.mtimeMs.toString(16)}"`;
  const headers = {
    'Content-Type': mime,
    'Cache-Control': cacheControl,
    ETag: etag,
    'X-Content-Type-Options': 'nosniff',
  };

  if (req.headers['if-none-match'] === etag) {
    res.writeHead(304, headers).end();
    return;
  }

  const compressible = /^(text\/|application\/(json|geo\+json|javascript)|image\/svg)/.test(mime);
  const acceptsGzip = /\bgzip\b/.test(req.headers['accept-encoding'] || '');

  if (compressible && acceptsGzip && fileStat.size > 1024) {
    const key = `${filePath}:${fileStat.mtimeMs}`;
    let cached = gzipCache.get(key);
    if (!cached) {
      const raw = await readFile(filePath);
      cached = await new Promise((resolve, reject) => {
        const gzip = createGzip({ level: 6 });
        const chunks = [];
        gzip.on('data', (chunk) => chunks.push(chunk));
        gzip.on('end', () => resolve(Buffer.concat(chunks)));
        gzip.on('error', reject);
        gzip.end(raw);
      });
      if (fileStat.size <= MAX_CACHE_FILE) {
        if (gzipCache.size > 80) gzipCache.clear();
        gzipCache.set(key, cached);
      }
    }
    res.writeHead(200, {
      ...headers,
      'Content-Encoding': 'gzip',
      'Content-Length': cached.length,
      Vary: 'Accept-Encoding',
    });
    if (req.method === 'HEAD') return res.end();
    return res.end(cached);
  }

  res.writeHead(200, { ...headers, 'Content-Length': fileStat.size });
  if (req.method === 'HEAD') return res.end();
  createReadStream(filePath).pipe(res);
}

/* ------------------------------------------------------------------ */
/* 服务                                                                */
/* ------------------------------------------------------------------ */

const server = http.createServer(async (req, res) => {
  const started = performance.now();
  let url;
  try {
    url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
  } catch {
    res.writeHead(400).end('Bad Request');
    return;
  }

  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  res.setHeader('Content-Security-Policy', [
    "default-src 'self'",
    "script-src 'self'",
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob: https://*.autonavi.com https://*.amap.com",
    "connect-src 'self'",
    "frame-src https://www.amap.com https://*.amap.com",
    "font-src 'self' data:",
    "base-uri 'self'",
    "form-action 'self'",
  ].join('; '));

  try {
    if (url.pathname.startsWith('/api/')) {
      await handleApi(req, res, url);
    } else if (url.pathname.startsWith('/uploads/')) {
      if (req.method === 'GET' || req.method === 'HEAD') await serveUpload(req, res, url);
      else res.writeHead(405, { Allow: 'GET, HEAD' }).end('Method Not Allowed');
    } else if (req.method === 'GET' || req.method === 'HEAD') {
      await serveStatic(req, res, url);
    } else {
      res.writeHead(405, { Allow: 'GET, HEAD' }).end('Method Not Allowed');
    }
  } catch (error) {
    const status = error.status || 500;
    if (status >= 500) console.error(`[${req.method} ${url.pathname}]`, error);
    if (!res.headersSent) sendJSON(res, status, { error: error.message || '服务器开小差了' });
    else res.end();
  } finally {
    if (url.pathname.startsWith('/api/')) {
      const ms = (performance.now() - started).toFixed(1);
      console.log(`${req.method} ${url.pathname} ${res.statusCode} ${ms}ms`);
    }
  }
});

server.on('error', (error) => {
  if (error.code === 'EADDRINUSE') {
    console.error(`\n端口 ${PORT} 已被占用。请关闭占用该端口的程序，或使用 PORT=其他端口 node server.mjs 启动。\n`);
  } else {
    console.error(error);
  }
  process.exit(1);
});

server.listen(PORT, HOST, () => {
  const nets = networkInterfaces();
  const addresses = [];
  for (const list of Object.values(nets)) {
    for (const net of list || []) {
      if (net.family === 'IPv4' && !net.internal) addresses.push(net.address);
    }
  }
  console.log('');
  console.log('  拾味山河 · 中国旅行必体验地图');
  console.log(`  本机访问   http://localhost:${PORT}`);
  for (const address of addresses) console.log(`  局域网访问 http://${address}:${PORT}`);
  console.log(`  数据库     ${DB_FILE}`);
  console.log(`  评论照片   ${UPLOADS}`);
  console.log('  按 Ctrl+C 停止服务');
  console.log('');
});

const shutdown = () => {
  console.log('\n正在关闭服务 …');
  server.close(() => {
    db.close();
    process.exit(0);
  });
  setTimeout(() => process.exit(0), 3000).unref();
};
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
