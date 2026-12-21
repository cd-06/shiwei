/* 拾味山河 · 前端应用
 * Leaflet 地图 + 行政区逐级下钻 + 地点标记 + 多人讨论
 * 无框架、无构建步骤，所有数据通过本地 API 与静态 GeoJSON 提供。
 */
(() => {
  'use strict';

  const CATEGORY = {
    sight: { label: '必去风景', short: '必去', glyph: '景', en: 'SIGHT', color: '#2f6b5e' },
    food: { label: '必吃味道', short: '必吃', glyph: '食', en: 'TASTE', color: '#c5563b' },
    experience: { label: '在地体验', short: '体验', glyph: '玩', en: 'EXPERIENCE', color: '#b17c2a' },
    night: { label: '夜市烟火', short: '夜市', glyph: '夜', en: 'NIGHT MARKET', color: '#6d4c68' },
  };
  const ALL_CATEGORIES = Object.keys(CATEGORY);
  const COMMENT_TEMPLATE_META = {
    food: {
      label: '宝藏美食',
      icon: 'i-utensils',
      hint: '把店名、必点、排队方式和适合的天气写清楚，别人更容易找到。',
      textPlaceholder: '这家店最值得点什么？有什么排队、点单或避坑技巧？',
      placeholders: {
        location: '店名 / 具体位置，例如：宽窄巷子旁的小店',
        playTime: '建议几点去 / 排队大概多久',
        weather: '适合什么天气去',
        foodShops: '店名、必点菜、人均，或附近同类宝藏店',
      },
    },
    itinerary: {
      label: '一日游复盘',
      icon: 'i-route',
      hint: '按实际顺序写路线和用时，方便别人直接照着走。',
      textPlaceholder: '把你的路线顺序、交通方式、实际用时和踩坑点写下来…',
      placeholders: {
        location: '路线覆盖的区域 / 起点和终点',
        playTime: '实际几点到几点 / 总共玩了多久',
        weather: '当天天气，或更适合的天气',
        foodShops: '路上吃到的宝藏店',
      },
    },
    photo: {
      label: '拍照机位',
      icon: 'i-camera',
      hint: '机位、光线、人少的时间，是大家最想知道的细节。',
      textPlaceholder: '机位怎么找、什么时间人少、怎么构图、用什么焦段…',
      placeholders: {
        location: '机位具体在哪里，例如：某座桥的西北角',
        playTime: '最佳光线时间 / 建议停留多久',
        weather: '晴天 / 雨后 / 云海 / 夜景',
        foodShops: '附近适合歇脚的店',
      },
    },
    tips: {
      label: '避坑攻略',
      icon: 'i-info',
      hint: '门票、预约、交通、排队，把容易踩的坑提前说清楚。',
      textPlaceholder: '有哪些一定要提前知道的事？门票、预约、交通、排队、避坑…',
      placeholders: {
        location: '在哪儿 / 从哪个门进',
        playTime: '建议预留多久',
        weather: '天气或季节提醒',
        foodShops: '附近值得吃的店',
      },
    },
  };
  const CHINA_BOUNDS = [[17.2, 73.0], [53.8, 135.2]];
  const POI_CATEGORY = {
    food: { label: '餐饮美食', short: '餐饮', glyph: '食', color: '#c5563b' },
    shopping: { label: '购物', short: '购物', glyph: '购', color: '#a06b3a' },
    sight: { label: '旅游景点', short: '景点', glyph: '景', color: '#2f6b5e' },
    hotel: { label: '酒店住宿', short: '住宿', glyph: '宿', color: '#4e6b82' },
    transport: { label: '交通', short: '交通', glyph: '行', color: '#6d4c68' },
    other: { label: '服务与其他', short: '其他', glyph: '点', color: '#8a948c' },
  };
  const PRIMARY_POI_CATEGORIES = ['food', 'shopping', 'sight', 'hotel', 'transport', 'other'];
  /* 地点讨论模板：选模板后只展示对应的补充信息，照片所有模板都可添加 */
  const POI_DISCUSS_FIELDS = {
    cost: { label: '人均消费', icon: 'i-coin', wide: false, max: 60, placeholder: '例如：人均 68 元 / 免费开放' },
    tip: { label: '省钱提示', icon: 'i-info', wide: true, max: 80, placeholder: '例如：工作日下午场有折扣，团购更划算' },
    duration: { label: '建议游玩时间', icon: 'i-clock', wide: false, max: 60, placeholder: '例如：1.5–2 小时足够' },
    bestTime: { label: '推荐时段', icon: 'i-sun', wide: false, max: 60, placeholder: '例如：早上 9 点前人少 / 傍晚光线最好' },
    environment: { label: '环境氛围', icon: 'i-leaf', wide: true, max: 120, placeholder: '例如：安静有庭院、靠窗位多 / 略嘈杂' },
    crowd: { label: '人流排队', icon: 'i-users', wide: false, max: 80, placeholder: '例如：周末排 40 分钟，工作日不用等' },
  };
  const POI_DISCUSS_TEMPLATE_ORDER = ['free', 'cost', 'time', 'environment', 'photo'];
  const POI_DISCUSS_TEMPLATES = {
    free: {
      label: '自由讨论',
      icon: 'i-message',
      hint: '不套模板也可以直接写，补充信息和照片都选填。',
      placeholder: '关于「{name}」，有什么想分享或想问的？',
      fields: [],
    },
    cost: {
      label: '消费参考',
      icon: 'i-coin',
      hint: '写清人均、花费和值不值，帮后来的人提前做好预算。',
      placeholder: '这次花了多少？值不值？把消费体验写具体一点…',
      fields: ['cost', 'tip'],
    },
    time: {
      label: '游玩时间',
      icon: 'i-clock',
      hint: '建议留多久、几点来最合适，别人安排行程时最需要。',
      placeholder: '逛完这里大概要多久？什么时段来体验最好？…',
      fields: ['duration', 'bestTime'],
    },
    environment: {
      label: '环境体验',
      icon: 'i-leaf',
      hint: '环境怎么样、人多不多、适合谁来，写下来更有参考价值。',
      placeholder: '这里的环境氛围如何？适合什么人、什么场景来？…',
      fields: ['environment', 'crowd'],
    },
    photo: {
      label: '晒图打卡',
      icon: 'i-camera',
      hint: '选几张照片发出来，顺手写一句拍摄位置或最佳光线。',
      placeholder: '晒晒你在这里拍到的照片，顺手说说在哪拍的、什么时候来最好…',
      fields: [],
    },
  };
  const POI_MIN_ZOOM = 6;
  const POI_CLUSTER_ZOOM = 12;
  const POI_LABEL_ZOOM = 12;
  const POI_LABEL_PRIORITY = { hotel: 0, sight: 1, shopping: 2, food: 3, transport: 4, other: 5 };
  // 这些名字只有类别、没有辨识度，不占用地图标签（圆点与弹窗仍保留）
  const POI_LABEL_SKIP_NAMES = new Set(['酒店', '宾馆', '旅馆', '饭店', '公共厕所', '公厕', '厕所']);
  // 同一大类里，旅行者更常找的类型优先标注（酒店、景点、商场、超市、书店、餐厅等）
  const POI_LABEL_CORE_TYPES = new Set([
    'hotel', 'hostel', 'attraction', 'museum', 'viewpoint', 'park', 'ruins', 'monument',
    'memorial', 'mall', 'department_store', 'market_place', 'supermarket', 'bookshop',
    'restaurant', 'cafe', 'fast_food', 'theatre', 'cinema', 'zoo', 'theme_park',
  ]);
  const MUNICIPALITIES = new Set(['北京市', '天津市', '上海市', '重庆市']);
  const $ = (selector, root = document) => root.querySelector(selector);
  const $$ = (selector, root = document) => Array.from(root.querySelectorAll(selector));
  const byId = (id) => document.getElementById(id);

  const ui = {};
  const state = {
    admin: null,
    adminEntries: [],
    adminByAdcode: new Map(),
    searchRegions: [],
    provinceFeatures: [],
    spots: [],
    spotById: new Map(),
    categories: new Set(ALL_CATEGORIES),
    toggles: { province: true, city: true, county: true },
    regionPath: [],
    selectedAdcode: null,
    autoProvince: null,
    currentSpotId: null,
    currentSpot: null,
    currentComments: [],
    replyTo: null,
    clientId: '',
    nickname: '',
    activeTab: 'explore',
    picking: false,
    pickHandler: null,
    searchActive: -1,
    searchItems: [],
    detailToken: 0,
    navToken: 0,
    geoRequestId: 0,
    autoRequestId: 0,
    geoProvince: null,
    geoCache: new Map(),
    basemap: 'standard',
    talkSeen: false,
    feedLoading: false,
    feedStale: true,
    markersShowAll: undefined,
    locating: false,
    lastFocus: null,
    autoTimer: null,
    trip: {
      ids: [],
      startTime: '09:00',
      mode: 'auto',
      startId: 'auto',
      durations: {},
    },
    tripItems: new Map(),
    tripPlan: null,
    commentTemplate: 'free',
    commentPhotos: [],
    pois: [],
    poiById: new Map(),
    poiStats: null,
    poiVisible: true,
    poiCategories: new Set(PRIMARY_POI_CATEGORIES),
    visiblePoiCount: 0,
    labelPoiCount: 0,
    poiLoadError: null,
    poiCommentCounts: new Map(),
    poiComments: new Map(),
    poiDiscuss: null,
    justPostedCommentId: null,
  };

  let map = null;
  let standardLayer = null;
  let satelliteLayer = null;
  let provinceLayer = null;
  let provinceLabelLayer = null;
  let cityLayer = null;
  let countyLayer = null;
  let markersLayer = null;
  let tripRouteLayer = null;
  let poiLayer = null;
  let poiLabelLayer = null;
  let poiRenderer = null;
  const poiMarkers = new Map();
  const markersById = new Map();
  let locateMarker = null;
  let tileErrorCount = 0;
  let tileWarningShown = false;
  let amapLoadTimer = null;

  /* ------------------------------------------------------------------ */
  /* 基础工具                                                            */
  /* ------------------------------------------------------------------ */

  function escapeHTML(value) {
    return String(value ?? '').replace(/[&<>"']/g, (character) => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
    }[character]));
  }

  const escapeAttr = escapeHTML;

  function safeStorageGet(key) {
    try { return window.localStorage.getItem(key); } catch { return null; }
  }

  function safeStorageSet(key, value) {
    try { window.localStorage.setItem(key, value); } catch { /* 忽略隐私模式限制 */ }
  }

  function formatNumber(value) {
    const number = Number(value) || 0;
    return new Intl.NumberFormat('zh-CN').format(number);
  }

  function formatCompact(value) {
    const number = Number(value) || 0;
    if (number >= 10000) return `${(number / 10000).toFixed(1).replace(/\.0$/, '')}万`;
    if (number >= 1000) return `${(number / 1000).toFixed(1).replace(/\.0$/, '')}k`;
    return String(number);
  }

  function formatTime(iso) {
    const date = new Date(iso);
    if (Number.isNaN(date.getTime())) return '';
    const now = new Date();
    const diff = now.getTime() - date.getTime();
    if (diff < 60 * 1000) return '刚刚';
    if (diff < 60 * 60 * 1000) return `${Math.max(1, Math.floor(diff / 60000))} 分钟前`;
    if (diff < 24 * 60 * 60 * 1000) return `${Math.floor(diff / 3600000)} 小时前`;
    if (diff < 7 * 24 * 60 * 60 * 1000) return `${Math.floor(diff / 86400000)} 天前`;
    const prefix = date.getFullYear() === now.getFullYear() ? '' : `${date.getFullYear()}年`;
    return `${prefix}${date.getMonth() + 1}月${date.getDate()}日`;
  }

  function avatarColor(name) {
    const palette = ['#2f6b5e', '#c5563b', '#b17c2a', '#6d4c68', '#4c6570', '#8a5a44', '#56724a', '#7a6240'];
    let hash = 0;
    for (const character of String(name || '旅')) hash = (hash * 31 + character.codePointAt(0)) % 9973;
    return palette[hash % palette.length];
  }

  function avatarInitial(name) {
    const characters = Array.from(String(name || '旅').trim());
    return escapeHTML(characters[0] || '旅');
  }

  function regionLabel(spot) {
    const values = [spot.province, spot.city, spot.county].filter(Boolean);
    return values.filter((value, index) => values.indexOf(value) === index).join(' · ');
  }

  function categoryOf(spot) {
    return CATEGORY[spot.category] || CATEGORY.sight;
  }

  function updateSpotInState(spot) {
    if (!spot?.id) return;
    state.spotById.set(spot.id, { ...(state.spotById.get(spot.id) || {}), ...spot });
    const index = state.spots.findIndex((item) => item.id === spot.id);
    if (index >= 0) state.spots[index] = { ...state.spots[index], ...spot };
  }

  function showToast(message, duration = 2800) {
    if (!ui.toast) return;
    window.clearTimeout(showToast.timer);
    ui.toast.textContent = message;
    ui.toast.hidden = false;
    ui.toast.style.animation = 'none';
    void ui.toast.offsetWidth;
    ui.toast.style.animation = '';
    showToast.timer = window.setTimeout(() => { ui.toast.hidden = true; }, duration);
  }

  function randomId() {
    if (window.crypto?.randomUUID) return window.crypto.randomUUID();
    return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
  }

  async function api(path, options = {}) {
    const fetchOptions = { ...options, headers: { ...(options.headers || {}) } };
    if (fetchOptions.body && !fetchOptions.headers['Content-Type']) {
      fetchOptions.headers['Content-Type'] = 'application/json';
    }
    let response;
    try {
      response = await fetch(path, fetchOptions);
    } catch {
      throw new Error('无法连接本地服务，请确认已双击 start.bat 启动');
    }
    let payload = null;
    try { payload = await response.json(); } catch { /* 非 JSON 响应 */ }
    if (!response.ok) throw new Error(payload?.error || `请求失败（${response.status}）`);
    return payload;
  }

  async function fetchData(path) {
    let response;
    try {
      response = await fetch(path);
    } catch {
      throw new Error('无法读取地图数据，请确认本地服务已启动');
    }
    if (!response.ok) throw new Error(`地图数据请求失败（${response.status}）`);
    return response.json();
  }

  function debounce(fn, wait) {
    let timer = null;
    return (...args) => {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => fn(...args), wait);
    };
  }

  /* ------------------------------------------------------------------ */
  /* 一日行程：选择、时长、交通与不回头排序                               */
  /* ------------------------------------------------------------------ */

  const TRIP_STORAGE_KEY = 'shiwei.trip.v1';
  const TRIP_MAX_STOPS = 8;
  const TRIP_MODES = ['auto', 'driving', 'transit', 'walking'];
  const TRANSPORT_META = {
    walking: { label: '步行', icon: 'i-walk', amap: 'walk' },
    transit: { label: '公交 / 地铁', icon: 'i-transit', amap: 'bus' },
    driving: { label: '驾车', icon: 'i-car', amap: 'car' },
  };

  /* 行程项统一格式：精选地点直接用 spot 对象；POI 与自定义点补齐同样的字段。 */
  const TRIP_VISIT_MINUTES = {
    mall: 90, department_store: 90, supermarket: 60, market_place: 60,
    school: 45, college: 45, university: 45, kindergarten: 30,
    hotel: 60, guesthouse: 60, hostel: 60, motel: 60,
    office: 30, office_building: 30, commercial: 30,
    railway_station: 20, bus_station: 20, station: 20, subway_entrance: 15,
    airport: 120, ferry_terminal: 30,
  };

  function isTripItemId(id) {
    return /^(poi|custom):/.test(String(id || ''));
  }

  function poiToTripItem(poi) {
    if (!poi) return null;
    const category = POI_CATEGORY[poi.category] || POI_CATEGORY.other;
    const visit = TRIP_VISIT_MINUTES[poi.fclass] || 90;
    return {
      id: `poi:${poi.id}`,
      poiId: poi.id,
      name: poi.name,
      lat: poi.lat,
      lng: poi.lng,
      province: poi.province || '',
      city: poi.city || '',
      county: '',
      category: poi.category,
      categoryLabel: category.label,
      fclass: poi.fclass || '',
      duration: formatDuration(visit),
      visitMinutes: visit,
      source: 'poi',
    };
  }

  function customToTripItem(name, lat, lng) {
    return {
      id: `custom:${randomId()}`,
      poiId: '',
      name,
      lat,
      lng,
      province: '',
      city: '',
      county: '',
      category: 'other',
      categoryLabel: '自定义地点',
      fclass: '',
      duration: formatDuration(90),
      visitMinutes: 90,
      source: 'custom',
    };
  }

  function tripItemFromSaved(item) {
    if (!item || typeof item !== 'object') return null;
    const id = String(item.id || '');
    const name = String(item.name || '').trim().slice(0, 60);
    const lat = Number(item.lat);
    const lng = Number(item.lng);
    const visit = Number(item.visitMinutes);
    if (!isTripItemId(id) || !name || !Number.isFinite(lat) || !Number.isFinite(lng)) return null;
    return {
      id,
      poiId: String(item.poiId || ''),
      name,
      lat,
      lng,
      province: String(item.province || ''),
      city: String(item.city || ''),
      county: String(item.county || ''),
      category: String(item.category || 'other'),
      categoryLabel: String(item.categoryLabel || '自定义地点'),
      fclass: String(item.fclass || ''),
      duration: String(item.duration || ''),
      visitMinutes: Number.isFinite(visit) && visit >= 15 && visit <= 720 ? visit : 90,
      source: id.startsWith('poi:') ? 'poi' : 'custom',
    };
  }

  function restoreTrip() {
    const raw = safeStorageGet(TRIP_STORAGE_KEY);
    if (!raw) return;
    let saved;
    try { saved = JSON.parse(raw); } catch { return; }
    state.tripItems = new Map();
    if (Array.isArray(saved?.items)) {
      for (const rawItem of saved.items.slice(0, TRIP_MAX_STOPS * 2)) {
        const item = tripItemFromSaved(rawItem);
        if (item) state.tripItems.set(item.id, item);
      }
    }
    const ids = Array.isArray(saved?.ids)
      ? [...new Set(saved.ids.map(String))]
        .filter((id) => state.spotById.has(id) || state.tripItems.has(id))
        .slice(0, TRIP_MAX_STOPS)
      : [];
    const durations = {};
    if (saved?.durations && typeof saved.durations === 'object') {
      for (const id of ids) {
        const minutes = Number(saved.durations[id]);
        if (Number.isFinite(minutes) && minutes >= 15 && minutes <= 720) durations[id] = Math.round(minutes);
      }
    }
    state.trip = {
      ids,
      startTime: /^\d{2}:\d{2}$/.test(saved?.startTime || '') ? saved.startTime : '09:00',
      mode: TRIP_MODES.includes(saved?.mode) ? saved.mode : 'auto',
      startId: ids.includes(saved?.startId) ? saved.startId : 'auto',
      durations,
    };
  }

  function saveTrip() {
    const items = state.trip.ids
      .filter((id) => state.tripItems.has(id))
      .map((id) => state.tripItems.get(id));
    safeStorageSet(TRIP_STORAGE_KEY, JSON.stringify({ ...state.trip, items }));
  }

  function tripSpots() {
    return state.trip.ids
      .map((id) => state.spotById.get(id) || state.tripItems.get(id))
      .filter(Boolean);
  }

  function parseClock(value) {
    const match = /^(\d{1,2}):(\d{2})$/.exec(String(value || ''));
    if (!match) return 9 * 60;
    const hours = Number(match[1]);
    const minutes = Number(match[2]);
    if (hours > 23 || minutes > 59) return 9 * 60;
    return hours * 60 + minutes;
  }

  function formatClock(totalMinutes) {
    const total = Math.round(Number(totalMinutes) || 0);
    const day = Math.floor(total / 1440);
    const minutes = ((total % 1440) + 1440) % 1440;
    const hours = Math.floor(minutes / 60);
    const mins = minutes % 60;
    const prefix = day <= 0 ? '' : day === 1 ? '次日 ' : `第${day + 1}天 `;
    return `${prefix}${String(hours).padStart(2, '0')}:${String(mins).padStart(2, '0')}`;
  }

  function roundToFive(minutes) {
    return Math.round((Number(minutes) || 0) / 5) * 5;
  }

  function formatDuration(minutes) {
    const total = Math.max(0, Math.round(Number(minutes) || 0));
    const hours = Math.floor(total / 60);
    const mins = total % 60;
    if (!hours) return `${mins} 分钟`;
    return `${hours} 小时${mins ? ` ${mins} 分` : ''}`;
  }

  function defaultVisitMinutes(spot) {
    if (Number.isFinite(spot?.visitMinutes)) {
      return Math.min(480, Math.max(15, roundToFive(spot.visitMinutes)));
    }
    const text = String(spot?.duration || '');
    if (/半天/.test(text)) return 240;
    if (/天/.test(text)) return 480;
    const numbers = [...text.matchAll(/\d+(?:\.\d+)?/g)]
      .map((match) => Number(match[0]))
      .filter((number) => number > 0 && number <= 24);
    if (!numbers.length) return 120;
    const value = numbers.length >= 2 ? (numbers[0] + numbers[1]) / 2 : numbers[0];
    const minutes = /分钟/.test(text) && !/小时/.test(text) ? value : value * 60;
    return Math.min(480, Math.max(30, roundToFive(minutes)));
  }

  function tripVisitMinutes(spot) {
    const override = Number(state.trip.durations[spot.id]);
    if (Number.isFinite(override) && override >= 15 && override <= 720) return Math.round(override);
    return defaultVisitMinutes(spot);
  }

  function haversineKm(a, b) {
    const toRadians = (degrees) => (degrees * Math.PI) / 180;
    const lat1 = toRadians(Number(a.lat));
    const lat2 = toRadians(Number(b.lat));
    const deltaLat = toRadians(Number(b.lat) - Number(a.lat));
    const deltaLng = toRadians(Number(b.lng) - Number(a.lng));
    const value = Math.sin(deltaLat / 2) ** 2
      + Math.cos(lat1) * Math.cos(lat2) * Math.sin(deltaLng / 2) ** 2;
    return 6371 * 2 * Math.asin(Math.min(1, Math.sqrt(value)));
  }

  function travelEstimate(a, b, requestedMode = state.trip.mode) {
    const straightKm = haversineKm(a, b);
    const km = Math.max(0.1, Math.round(straightKm * 1.3 * 10) / 10);
    const drivingMinutes = () => {
      const speed = km <= 10 ? 24 : km <= 50 ? 42 : 75;
      return km / speed * 60 + (km <= 10 ? 7 : 10);
    };
    const transitMinutes = () => {
      const speed = km <= 8 ? 16 : km <= 60 ? 38 : 110;
      const wait = km <= 8 ? 10 : km <= 60 ? 20 : 35;
      return km / speed * 60 + wait;
    };
    const walkingMinutes = () => km / 4.5 * 60;

    let mode = requestedMode;
    if (mode === 'auto') {
      if (km <= 1.2) mode = 'walking';
      else if (km > 90 && transitMinutes() < drivingMinutes()) mode = 'transit';
      else if (km <= 8 && transitMinutes() + 4 < drivingMinutes()) mode = 'transit';
      else mode = 'driving';
    }

    let minutes;
    if (mode === 'walking') minutes = walkingMinutes();
    else if (mode === 'transit') minutes = transitMinutes();
    else minutes = drivingMinutes();

    if (requestedMode === 'auto' && mode !== 'walking') {
      // 自动模式：短距离步行优先；公交只在明显更快时接管。
      if (km <= 1.2) minutes = walkingMinutes();
    }
    return {
      km,
      straightKm: Math.round(straightKm * 10) / 10,
      minutes: Math.max(5, roundToFive(minutes)),
      mode,
    };
  }

  function transportIconHTML(mode) {
    const meta = TRANSPORT_META[mode] || TRANSPORT_META.driving;
    return `<svg class="icon"><use href="#${meta.icon}"/></svg>`;
  }

  function amapLegURL(from, to, mode) {
    const point = (spot) => `${Number(spot.lng).toFixed(6)},${Number(spot.lat).toFixed(6)},${encodeURIComponent(spot.name)}`;
    const amapMode = TRANSPORT_META[mode]?.amap || 'car';
    return `https://uri.amap.com/navigation?from=${point(from)}&to=${point(to)}&mode=${amapMode}&policy=1&src=shiwei-trip&coordinate=gaode&callnative=0`;
  }

  function pathCost(order, matrix) {
    let cost = 0;
    for (let index = 1; index < order.length; index += 1) {
      const leg = matrix[order[index - 1]][order[index]];
      cost += leg.minutes + leg.km * 0.02;
    }
    return cost;
  }

  function nearestOrder(start, count, matrix) {
    const order = [start];
    const remaining = new Set(Array.from({ length: count }, (_, index) => index).filter((index) => index !== start));
    let current = start;
    while (remaining.size) {
      let next = -1;
      let best = Infinity;
      for (const candidate of remaining) {
        const leg = matrix[current][candidate];
        if (leg.minutes < best || (leg.minutes === best && leg.km < matrix[current][next]?.km)) {
          best = leg.minutes;
          next = candidate;
        }
      }
      order.push(next);
      remaining.delete(next);
      current = next;
    }
    return order;
  }

  function twoOpt(order, matrix) {
    let best = order.slice();
    let improved = true;
    while (improved) {
      improved = false;
      for (let i = 0; i < best.length - 2; i += 1) {
        for (let j = i + 2; j < best.length; j += 1) {
          const candidate = best.slice(0, i + 1)
            .concat(best.slice(i + 1, j + 1).reverse(), best.slice(j + 1));
          if (pathCost(candidate, matrix) + 0.01 < pathCost(best, matrix)) {
            best = candidate;
            improved = true;
          }
        }
      }
    }
    return best;
  }

  function optimizeTrip(spots, mode = state.trip.mode, startId = state.trip.startId) {
    if (spots.length < 2) return { spots: spots.slice(), legs: [] };
    const matrix = spots.map((from) => spots.map((to) => (
      from === to ? { minutes: 0, km: 0, mode: 'walking' } : travelEstimate(from, to, mode)
    )));
    const fixedStart = startId !== 'auto' ? spots.findIndex((spot) => spot.id === startId) : -1;
    const starts = fixedStart >= 0 ? [fixedStart] : spots.map((_, index) => index);
    let best = null;
    for (const start of starts) {
      const order = twoOpt(nearestOrder(start, spots.length, matrix), matrix);
      const cost = pathCost(order, matrix);
      if (!best || cost < best.cost) best = { order, cost };
    }
    const order = best?.order || spots.map((_, index) => index);
    const ordered = order.map((index) => spots[index]);
    const legs = order.slice(1).map((target, index) => ({
      from: spots[order[index]],
      to: spots[target],
      ...matrix[order[index]][target],
    }));
    return { spots: ordered, legs };
  }

  function buildTripPlan() {
    const spots = tripSpots();
    if (!spots.length) return null;
    const optimized = optimizeTrip(spots);
    const ordered = optimized.spots;
    const startMinutes = parseClock(state.trip.startTime);
    let cursor = startMinutes;
    let totalVisit = 0;
    let totalTravel = 0;
    const stops = [];
    const legs = [];

    for (let index = 0; index < ordered.length; index += 1) {
      const spot = ordered[index];
      const legBefore = index > 0 ? optimized.legs[index - 1] : null;
      if (legBefore) {
        cursor += legBefore.minutes;
        totalTravel += legBefore.minutes;
        legs.push({
          ...legBefore,
          from: ordered[index - 1],
          to: spot,
          departureMinutes: stops[index - 1].departure,
        });
      }
      const arrival = roundToFive(cursor);
      const visit = tripVisitMinutes(spot);
      const departure = roundToFive(arrival + visit);
      stops.push({ spot, arrival, departure, visit, legBefore });
      totalVisit += visit;
      cursor = departure;
    }
    for (let index = 0; index < legs.length; index += 1) {
      legs[index].arrivalMinutes = stops[index + 1].arrival;
    }

    const endMinutes = cursor;
    const totalMinutes = endMinutes - startMinutes;
    const warnings = [];
    const longSpots = ordered.filter((spot) => /天/.test(String(spot.duration || '')) && !/半天/.test(String(spot.duration || '')));
    if (totalMinutes > 600 || endMinutes > 21 * 60) {
      warnings.push(`总时长约 ${formatDuration(totalMinutes)}，预计 ${formatClock(endMinutes)} 结束；一日行程偏满，建议减少 1–2 站或拆成两天。`);
    }
    if (ordered.length >= 7) warnings.push('站点较多，实际排队和找路会拉长时间，建议控制在 4–6 站。');
    const crossCity = legs.some((leg) => leg.km > 80);
    const provinces = new Set(ordered.map((spot) => spot.province).filter(Boolean));
    if (crossCity || provinces.size > 1) {
      const notes = [];
      if (crossCity) notes.push(`最长一段约 ${Math.round(Math.max(...legs.map((leg) => leg.km)))} km`);
      if (provinces.size > 1) notes.push(`跨越 ${provinces.size} 个省级区域`);
      warnings.push(`${notes.join('、')}；建议优先高铁/自驾，并预留返程时间。`);
    }
    if (longSpots.length) {
      warnings.push(`「${longSpots[0].name}」原本建议游玩 ${longSpots[0].duration}，一日行程已按较短时长安排，请按需调整。`);
    }
    if (legs.some((leg) => leg.minutes >= 120)) warnings.push('存在单段超过 2 小时的路程，可能压缩实际游玩时间。');

    return {
      spots: ordered,
      stops,
      legs,
      startMinutes,
      endMinutes,
      totalMinutes,
      totalVisit,
      totalTravel,
      totalKm: legs.reduce((total, leg) => total + leg.km, 0),
      warnings: [...new Set(warnings)],
      mode: state.trip.mode,
    };
  }

  function durationOptions(selected) {
    const values = new Set([30, 45, 60, 90, 120, 150, 180, 240, 300, 360, 480]);
    const rounded = Math.min(720, Math.max(15, roundToFive(selected)));
    values.add(rounded);
    return [...values].sort((a, b) => a - b)
      .map((minutes) => `<option value="${minutes}" ${minutes === rounded ? 'selected' : ''}>${formatDuration(minutes)}</option>`)
      .join('');
  }

  function syncTripUI() {
    const count = state.trip.ids.length;
    if (ui.tripCountBadge) {
      ui.tripCountBadge.textContent = String(count);
      ui.tripCountBadge.hidden = count === 0;
    }
    if (ui.tabTripCount) ui.tabTripCount.textContent = count ? String(count) : '';
    if (ui.tripCountLabel) ui.tripCountLabel.textContent = `${count} 站`;
    ui.tripButton?.classList.toggle('has-items', count > 0);
    $$('[data-add-trip]').forEach((button) => {
      const id = button.dataset.addTrip;
      const inTrip = state.trip.ids.includes(id);
      const spot = state.spotById.get(id);
      button.classList.toggle('is-added', inTrip);
      button.innerHTML = `<svg class="icon"><use href="#i-${inTrip ? 'check' : 'plus'}"/></svg>`;
      button.setAttribute('aria-label', inTrip ? `从行程移除${spot?.name || '这个地点'}` : `将${spot?.name || '这个地点'}加入行程`);
      button.title = inTrip ? '从行程移除' : '加入行程';
    });
    $$('[data-poi-trip]').forEach((button) => {
      const poi = state.poiById.get(button.dataset.poiTrip);
      const inTrip = state.trip.ids.includes(`poi:${button.dataset.poiTrip}`);
      button.classList.toggle('is-added', inTrip);
      button.innerHTML = `<svg class="icon"><use href="#i-${inTrip ? 'check' : 'plus'}"/></svg>${inTrip ? '已加入行程' : '加入行程'}`;
      button.title = inTrip ? `从行程移除${poi?.name || '这个地点'}` : `将${poi?.name || '这个地点'}加入一日行程`;
    });
    $$('[data-poi-search-trip]').forEach((button) => {
      const inTrip = state.trip.ids.includes(`poi:${button.dataset.poiSearchTrip}`);
      button.classList.toggle('is-added', inTrip);
      button.textContent = inTrip ? '✓' : '+';
      button.title = inTrip ? '从行程移除' : '加入行程';
    });
    $$('.spot-card').forEach((card) => {
      card.classList.toggle('is-in-trip', state.trip.ids.includes(card.dataset.spotId));
    });
    const detailButton = ui.detailContent?.querySelector('[data-action="trip"]');
    if (detailButton && state.currentSpot) {
      const inTrip = state.trip.ids.includes(state.currentSpot.id);
      detailButton.classList.toggle('is-added', inTrip);
      detailButton.innerHTML = `<svg class="icon"><use href="#i-${inTrip ? 'check' : 'route'}"/></svg>${inTrip ? '已加入' : '加入行程'}`;
    }
  }

  function tripLegHTML(plan, index) {
    const leg = plan.legs[index];
    if (!leg) return '';
    const meta = TRANSPORT_META[leg.mode] || TRANSPORT_META.driving;
    return `
      <div class="trip-leg">
        <div class="trip-leg-icon">${transportIconHTML(leg.mode)}</div>
        <div class="trip-leg-body">
          <div class="trip-leg-main">
            <strong>${meta.label}</strong>
            <span>${leg.km.toFixed(1)} km · 约 ${leg.minutes} 分钟</span>
            <a class="trip-leg-nav" href="${escapeAttr(amapLegURL(leg.from, leg.to, leg.mode))}" target="_blank" rel="noopener noreferrer">导航<svg class="icon"><use href="#i-arrow-up-right"/></svg></a>
          </div>
          <div class="trip-leg-time">${formatClock(leg.departureMinutes)} → ${formatClock(leg.arrivalMinutes)}</div>
        </div>
      </div>`;
  }

  function renderTripPanel() {
    if (!ui.tripPlanner) return;
    const spots = tripSpots();
    const count = spots.length;
    if (ui.tripCountLabel) ui.tripCountLabel.textContent = `${count} 站`;
    if (!count) {
      ui.tripEmpty.hidden = false;
      ui.tripPlanner.hidden = true;
      state.tripPlan = null;
      return;
    }
    ui.tripEmpty.hidden = true;
    ui.tripPlanner.hidden = false;
    ui.tripStartTime.value = state.trip.startTime;
    ui.tripMode.value = state.trip.mode;
    renderTripStartPointOptions(spots);
    const plan = state.tripPlan || buildTripPlan();
    state.tripPlan = plan;

    const summary = `
      <div class="trip-summary-head">
        <div class="trip-summary-time"><span>出发</span><strong>${formatClock(plan.startMinutes)}</strong></div>
        <span class="trip-summary-arrow">→</span>
        <div class="trip-summary-time"><span>预计结束</span><strong>${formatClock(plan.endMinutes)}</strong></div>
      </div>
      <div class="trip-summary-stats">
        <span><b>${plan.spots.length}</b> 站</span>
        <span>游玩 <b>${formatDuration(plan.totalVisit)}</b></span>
        <span>路上 <b>${formatDuration(plan.totalTravel)}</b></span>
        ${plan.totalKm > 0 ? `<span>全程约 <b>${Math.round(plan.totalKm)} km</b></span>` : ''}
      </div>
      <div class="trip-summary-note"><svg class="icon"><use href="#i-route"/></svg>${plan.spots.length > 1 ? '已按不回头原则自动排序，减少折返' : '再加入一个地点，自动生成不回头路线'}</div>`;
    ui.tripSummary.innerHTML = summary;

    if (plan.warnings.length) {
      ui.tripWarnings.hidden = false;
      ui.tripWarnings.innerHTML = plan.warnings.map((warning) => `<div class="trip-warning-item"><svg class="icon"><use href="#i-info"/></svg>${escapeHTML(warning)}</div>`).join('');
    } else {
      ui.tripWarnings.hidden = true;
      ui.tripWarnings.innerHTML = '';
    }

    ui.tripTimeline.innerHTML = plan.stops.map((stop, index) => {
      const category = stop.spot.source ? { label: stop.spot.categoryLabel } : categoryOf(stop.spot);
      const hint = stop.spot.source
        ? `${escapeHTML(stop.spot.categoryLabel)} · 建议停留 ${escapeHTML(stop.spot.duration || '约 1.5 小时')}`
        : `地点推荐：${escapeHTML(stop.spot.duration || '约 2 小时')}${stop.spot.bestTime ? ` · 最佳 ${escapeHTML(stop.spot.bestTime)}` : ''}`;
      return `
        <article class="trip-stop" data-trip-stop="${escapeAttr(stop.spot.id)}">
          <div class="trip-order">${index + 1}</div>
          <div class="trip-stop-content">
            <div class="trip-stop-head">
              <button class="trip-stop-name" type="button" data-trip-open="${escapeAttr(stop.spot.id)}">${escapeHTML(stop.spot.name)}</button>
              <button class="trip-remove" type="button" data-trip-remove="${escapeAttr(stop.spot.id)}" aria-label="从行程移除${escapeAttr(stop.spot.name)}" title="移除">×</button>
            </div>
            <div class="trip-stop-meta">${category.label} · ${escapeHTML(regionLabel(stop.spot))}</div>
            <div class="trip-stop-row">
              <span class="trip-time"><svg class="icon"><use href="#i-clock"/></svg>${formatClock(stop.arrival)}–${formatClock(stop.departure)}</span>
              <label class="trip-duration">游玩
                <select data-trip-duration="${escapeAttr(stop.spot.id)}" aria-label="${escapeAttr(stop.spot.name)}游玩时长">${durationOptions(stop.visit)}</select>
              </label>
            </div>
            <div class="trip-stop-hint">${hint}</div>
          </div>
        </article>
        ${index < plan.stops.length - 1 ? tripLegHTML(plan, index) : ''}`;
    }).join('');

    if (plan.spots.length === 1) {
      ui.tripTimeline.insertAdjacentHTML('beforeend', '<div class="trip-single-hint"><svg class="icon"><use href="#i-plus"/></svg>再加入一个地点，就能比较路线顺序、估算路上的时间。</div>');
    }
  }

  function renderTripStartPointOptions(spots) {
    if (!ui.tripStartPoint) return;
    ui.tripStartPoint.innerHTML = `<option value="auto">自动选择（推荐）</option>${
      spots.map((spot) => `<option value="${escapeAttr(spot.id)}">${escapeHTML(spot.name)}</option>`).join('')
    }`;
    if (state.trip.startId !== 'auto' && !spots.some((spot) => spot.id === state.trip.startId)) {
      state.trip.startId = 'auto';
      saveTrip();
    }
    ui.tripStartPoint.value = state.trip.startId;
  }

  function renderTripRoute() {
    if (!map) return;
    if (tripRouteLayer) {
      map.removeLayer(tripRouteLayer);
      tripRouteLayer = null;
    }
    const plan = state.tripPlan || buildTripPlan();
    if (!plan || !plan.stops.length) return;
    const group = L.layerGroup();
    if (plan.stops.length > 1) {
      const points = plan.stops.map((stop) => [Number(stop.spot.lat), Number(stop.spot.lng)]);
      group.addLayer(L.polyline(points, {
        pane: 'tripPane',
        color: '#fffdf7',
        weight: 7,
        opacity: 0.8,
        lineCap: 'round',
        lineJoin: 'round',
        interactive: false,
      }));
      group.addLayer(L.polyline(points, {
        pane: 'tripPane',
        color: '#c5563b',
        weight: 2.8,
        opacity: 0.9,
        dashArray: '2 7',
        lineCap: 'round',
        lineJoin: 'round',
        interactive: false,
      }));
    }
    plan.stops.forEach((stop, index) => {
      const icon = L.divIcon({
        className: 'trip-number-wrap',
        html: `<div class="trip-number">${index + 1}</div>`,
        iconSize: [24, 24],
        iconAnchor: [12, 64],
      });
      group.addLayer(L.marker([Number(stop.spot.lat), Number(stop.spot.lng)], {
        icon,
        interactive: false,
        keyboard: false,
        pane: 'markerPane',
        zIndexOffset: 1100,
      }));
    });
    tripRouteLayer = group.addTo(map);
  }

  function fitTripRoute(options = {}) {
    const plan = state.tripPlan || buildTripPlan();
    if (!plan || !plan.stops.length) {
      showToast('先加入几个地点，才能规划路线');
      return;
    }
    if (plan.stops.length === 1) {
      map.flyTo([plan.stops[0].spot.lat, plan.stops[0].spot.lng], 12.8, { duration: 1 });
    } else {
      const bounds = L.latLngBounds(plan.stops.map((stop) => [stop.spot.lat, stop.spot.lng]));
      flyToBoundsOffset(bounds, { maxZoom: 12.5, duration: 1.05 });
    }
    if (options.closeSidebar && window.innerWidth <= 980) closeSidebar();
  }

  function refreshTrip(options = {}) {
    state.tripPlan = buildTripPlan();
    syncTripUI();
    renderTripPanel();
    if (options.markers) renderMarkers();
    renderTripRoute();
  }

  function toggleTripSpot(spotOrId, options = {}) {
    let spot = typeof spotOrId === 'string'
      ? state.spotById.get(spotOrId) || state.tripItems.get(spotOrId)
      : spotOrId;
    if (!spot) return;
    if (typeof spotOrId !== 'string' && (spot.source === 'poi' || spot.source === 'custom')) {
      state.tripItems.set(spot.id, spot);
    }
    const existing = state.trip.ids.indexOf(spot.id);
    if (existing >= 0) {
      state.trip.ids.splice(existing, 1);
      delete state.trip.durations[spot.id];
      if (state.trip.startId === spot.id) state.trip.startId = 'auto';
      saveTrip();
      refreshTrip({ markers: true });
      showToast(`已从行程移除「${spot.name}」`);
      return;
    }
    if (state.trip.ids.length >= TRIP_MAX_STOPS) {
      showToast(`一次最多安排 ${TRIP_MAX_STOPS} 个地点，建议一日控制在 4–6 站`);
      return;
    }
    state.trip.ids.push(spot.id);
    saveTrip();
    refreshTrip({ markers: true });
    showToast(`已加入行程 · 共 ${state.trip.ids.length} 站${options.silent ? '' : '，可在「行程规划」查看路线'}`);
  }

  function clearTrip(confirmFirst = true) {
    if (!state.trip.ids.length) return;
    if (confirmFirst && !window.confirm('清空当前行程？地点本身不会从地图上删除。')) return;
    state.trip.ids = [];
    state.trip.durations = {};
    state.trip.startId = 'auto';
    state.tripItems.clear();
    saveTrip();
    refreshTrip({ markers: true });
    showToast('行程已清空');
  }

  let tripPickHandler = null;

  function startTripPicking() {
    if (!map) return;
    if (tripPickHandler) {
      map.off('click', tripPickHandler);
      tripPickHandler = null;
    }
    showToast('请在地图上点击一个位置，再输入名称即可加入行程', 3600);
    if (window.innerWidth <= 980) closeSidebar();
    tripPickHandler = (event) => {
      map.off('click', tripPickHandler);
      tripPickHandler = null;
      const name = String(window.prompt('给这个地方起个名字（例如：某某写字楼 / 某某车站）', '') || '')
        .trim().slice(0, 40);
      if (!name) return;
      toggleTripSpot(customToTripItem(name, Number(event.latlng.lat), Number(event.latlng.lng)));
    };
    map.once('click', tripPickHandler);
  }

  /* ------------------------------------------------------------------ */
  /* 初始化                                                              */
  /* ------------------------------------------------------------------ */

  function cacheUI() {
    ui.map = byId('map');
    ui.mapUi = $('.map-ui');
    ui.sidebar = byId('sidebar');
    ui.mobileMenu = byId('mobile-menu');
    ui.sidebarClose = byId('sidebar-close');
    ui.scrim = byId('scrim');
    ui.talkButton = byId('talk-button');
    ui.talkDot = byId('talk-dot');
    ui.addSpotButton = byId('add-spot-button');
    ui.breadcrumb = byId('breadcrumb');
    ui.searchWrap = byId('search-wrap');
    ui.searchInput = byId('search-input');
    ui.searchClear = byId('search-clear');
    ui.searchResults = byId('search-results');
    ui.statProvinces = byId('stat-provinces');
    ui.statCities = byId('stat-cities');
    ui.statCounties = byId('stat-counties');
    ui.tabs = $$('.tab');
    ui.panels = $$('.tab-panel');
    ui.sidebarScroll = $('.sidebar-scroll');
    ui.tabSpotCount = byId('tab-spot-count');
    ui.exploreEyebrow = byId('explore-eyebrow');
    ui.exploreTitle = byId('explore-title');
    ui.spotCount = byId('spot-count');
    ui.spotList = byId('spot-list');
    ui.filterChips = Array.from(byId('filter-chips').querySelectorAll('.chip'));
    ui.regionCount = byId('region-count');
    ui.regionBack = byId('region-back');
    ui.regionCrumb = byId('region-crumb');
    ui.regionDesc = byId('region-desc');
    ui.regionList = byId('region-list');
    ui.talkRefresh = byId('talk-refresh');
    ui.talkList = byId('talk-list');
    ui.tripButton = byId('trip-button');
    ui.tripCountBadge = byId('trip-count-badge');
    ui.tabTripCount = byId('tab-trip-count');
    ui.tripCountLabel = byId('trip-count-label');
    ui.tripEmpty = byId('trip-empty');
    ui.tripPlanner = byId('trip-planner');
    ui.tripExplore = byId('trip-explore');
    ui.tripPick = byId('trip-pick');
    ui.tripStartTime = byId('trip-start-time');
    ui.tripMode = byId('trip-mode');
    ui.tripStartPoint = byId('trip-start-point');
    ui.tripSummary = byId('trip-summary');
    ui.tripWarnings = byId('trip-warnings');
    ui.tripTimeline = byId('trip-timeline');
    ui.tripFit = byId('trip-fit');
    ui.tripClear = byId('trip-clear');
    ui.mapStatus = $('.map-status');
    ui.statusRegion = byId('status-region');
    ui.statusLevel = byId('status-level');
    ui.statusHint = byId('status-hint');
    ui.legend = byId('legend');
    ui.legendItems = Array.from(byId('legend').querySelectorAll('.legend-item'));
    ui.zoomIn = byId('zoom-in');
    ui.zoomOut = byId('zoom-out');
    ui.locateButton = byId('locate-button');
    ui.resetButton = byId('reset-button');
    ui.layersButton = byId('layers-button');
    ui.layerPanel = byId('layer-panel');
    ui.layersClose = byId('layers-close');
    ui.toggleProvince = byId('toggle-province');
    ui.toggleCity = byId('toggle-city');
    ui.toggleCounty = byId('toggle-county');
    ui.togglePoi = byId('toggle-poi');
    ui.poiCategoryFilters = byId('poi-category-filters');
    ui.poiCityChips = byId('poi-city-chips');
    ui.poiCoverage = byId('poi-coverage');
    ui.layerCategories = byId('layer-categories');
    ui.detailPanel = byId('detail-panel');
    ui.detailFloatingClose = byId('detail-floating-close');
    ui.detailContent = byId('detail-content');
    ui.pickingBar = byId('picking-bar');
    ui.pickingCancel = byId('picking-cancel');
    ui.addModal = byId('add-modal');
    ui.addForm = byId('add-form');
    ui.addError = byId('add-error');
    ui.addSubmit = byId('add-submit');
    ui.addAuthor = byId('add-author');
    ui.addLat = byId('add-lat');
    ui.addLng = byId('add-lng');
    ui.pickOnMap = byId('pick-on-map');
    ui.aboutModal = byId('about-modal');
    ui.aboutAdmin = byId('about-admin');
    ui.aboutSpots = byId('about-spots');
    ui.aboutComments = byId('about-comments');
    ui.aboutButton = byId('about-button');
    ui.poiDiscussModal = byId('poi-discuss-modal');
    ui.poiDiscussTitle = byId('poi-discuss-title');
    ui.poiDiscussPlace = byId('poi-discuss-place');
    ui.poiDiscussBody = byId('poi-discuss-body');
    ui.toast = byId('toast');
    ui.amapButton = byId('amap-button');
    ui.amapEntry = byId('amap-entry');
    ui.amapModal = byId('amap-modal');
    ui.amapFrame = byId('amap-frame');
    ui.amapLoading = byId('amap-loading');
    ui.amapQueryLabel = byId('amap-query-label');
    ui.amapExternal = byId('amap-external');
  }

  function initClient() {
    let clientId = safeStorageGet('shiwei.clientId');
    if (!clientId || !/^[a-zA-Z0-9_-]{8,80}$/.test(clientId)) {
      clientId = `sw-${randomId()}`;
      safeStorageSet('shiwei.clientId', clientId);
    }
    state.clientId = clientId;
    state.nickname = (safeStorageGet('shiwei.nickname') || '').slice(0, 20);
  }

  function initMap() {
    if (!window.L) {
      ui.map.innerHTML = '<div style="padding:40px;font-family:sans-serif">地图组件加载失败，请刷新页面。</div>';
      throw new Error('Leaflet 未加载');
    }

    map = L.map(ui.map, {
      zoomControl: false,
      attributionControl: false,
      minZoom: 3,
      maxZoom: 18,
      zoomSnap: 0.25,
      zoomDelta: 0.5,
      wheelPxPerZoomLevel: 110,
      // 视野较宽时，过窄的 maxBounds 会把地图中心强行拉回，
      // 导致全国视图无法为左侧面板留出偏心空间；这里使用更宽的世界边界。
      maxBounds: [[-20.0, 30.0], [70.0, 190.0]],
      maxBoundsViscosity: 0.45,
      worldCopyJump: false,
      preferCanvas: false,
    });

    map.createPane('provincePane').style.zIndex = '404';
    map.createPane('cityPane').style.zIndex = '406';
    map.createPane('countyPane').style.zIndex = '408';
    map.createPane('tripPane').style.zIndex = '420';
    map.getPane('tripPane').style.pointerEvents = 'none';
    map.createPane('provinceLabelPane').style.zIndex = '450';
    map.getPane('provinceLabelPane').style.pointerEvents = 'none';
    map.createPane('poiPane').style.zIndex = '550';
    const poiLabelPane = map.createPane('poiLabelPane');
    poiLabelPane.style.zIndex = '560';
    poiLabelPane.style.pointerEvents = 'none';
    poiRenderer = L.canvas({ padding: 0.4, pane: 'poiPane' });

    standardLayer = L.tileLayer(
      'https://webrd0{s}.is.autonavi.com/appmaptile?lang=zh_cn&size=1&scale=1&style=7&x={x}&y={y}&z={z}',
      { subdomains: ['1', '2', '3', '4'], maxZoom: 18, minZoom: 3, attribution: '高德地图' },
    ).addTo(map);
    satelliteLayer = L.tileLayer(
      'https://webst0{s}.is.autonavi.com/appmaptile?style=6&x={x}&y={y}&z={z}',
      { subdomains: ['1', '2', '3', '4'], maxZoom: 18, minZoom: 3, attribution: '高德地图' },
    );
    standardLayer.on('tileerror', onTileError);
    satelliteLayer.on('tileerror', onTileError);

    L.control.attribution({ position: 'bottomright', prefix: false })
      .addTo(map)
      .addAttribution('边界 © DataV.GeoAtlas · 底图 © 高德地图 · 仅作旅行展示');

    map.setView([35.2, 104.2], 4);
    map.on('zoomend', handleMapZoom);
    map.on('moveend', handleMapMove);
    map.on('click', handleMapClick);
    map.on('locationfound', handleLocationFound);
    map.on('locationerror', handleLocationError);
    updateMapZoomClass();
  }

  function onTileError() {
    tileErrorCount += 1;
    if (tileErrorCount >= 6 && !tileWarningShown) {
      tileWarningShown = true;
      showToast('底图瓦片加载较慢；行政边界与地点标记仍可正常使用', 4200);
    }
  }

  /* ------------------------------------------------------------------ */
  /* 数据加载                                                            */
  /* ------------------------------------------------------------------ */

  async function loadAdminIndex() {
    const data = await fetchData('/data/admin-index.json');
    state.admin = data;
    buildAdminEntries();
    buildSearchRegions();
    buildAdminStats();
  }

  async function loadSpots() {
    const data = await api(`/api/spots?clientId=${encodeURIComponent(state.clientId)}`);
    state.spots = Array.isArray(data.spots) ? data.spots : [];
    state.spotById = new Map(state.spots.map((spot) => [spot.id, spot]));
    restoreTrip();
    if (ui.tabSpotCount) ui.tabSpotCount.textContent = state.spots.length;
    if (ui.aboutSpots) ui.aboutSpots.textContent = formatNumber(state.spots.length);
  }

  async function loadPois() {
    const [geojson, stats] = await Promise.all([
      fetchData('/data/pois.geojson'),
      fetchData('/data/poi-stats.json'),
    ]);
    state.poiStats = stats;
    state.pois = (geojson.features || [])
      .filter((feature) => feature?.geometry?.type === 'Point')
      .map((feature) => {
        const [lng, lat] = feature.geometry.coordinates;
        const properties = feature.properties || {};
        return {
          id: properties.id,
          name: properties.name,
          category: POI_CATEGORY[properties.category] ? properties.category : 'other',
          fclass: properties.fclass || '',
          typeCn: properties.fclass_cn || properties.fclass || '',
          province: properties.province || '',
          city: properties.city || '',
          lat: Number(lat),
          lng: Number(lng),
        };
      })
      .filter((poi) => poi.id && poi.name && Number.isFinite(poi.lat) && Number.isFinite(poi.lng));
    state.poiById = new Map(state.pois.map((poi) => [poi.id, poi]));
    state.poiLoadError = null;
    const aboutCoverage = byId('about-poi-coverage');
    const aboutCount = byId('about-poi-count');
    if (aboutCoverage) aboutCoverage.textContent = formatNumber(stats.coverageCount || 0);
    if (aboutCount) aboutCount.textContent = formatNumber(state.pois.length);
    syncPoiUI();
    renderPoiLayer();
    renderRegionPanel();
  }

  let poiRetryTimer = null;
  let poiRetryCount = 0;
  let poiRetrying = false;

  function updatePoiErrorUI() {
    if (!ui.poiCoverage) return;
    if (!state.poiLoadError) {
      ui.poiCoverage.classList.remove('is-error');
      return;
    }
    ui.poiCoverage.textContent = poiRetrying ? '正在重试…' : '加载失败，点击重试';
    ui.poiCoverage.title = state.poiLoadError;
    ui.poiCoverage.classList.add('is-error');
  }

  function markPoiLoadError(message) {
    state.poiLoadError = message || '兴趣点数据加载失败';
    updatePoiErrorUI();
    updateStatus();
  }

  function schedulePoiRetry(delay) {
    if (poiRetrying || poiRetryTimer || poiRetryCount >= 3) return;
    poiRetryTimer = window.setTimeout(async () => {
      poiRetryTimer = null;
      poiRetrying = true;
      poiRetryCount += 1;
      updatePoiErrorUI();
      try {
        await loadPois();
        poiRetrying = false;
        poiRetryCount = 0;
        updateStatus();
        showToast('兴趣点数据已加载，可继续查看名称与类型', 2600);
      } catch (error) {
        poiRetrying = false;
        markPoiLoadError(error?.message);
        schedulePoiRetry(1800);
      }
    }, delay);
  }

  function retryPoiLoadNow() {
    if (poiRetrying || !state.poiLoadError) return;
    window.clearTimeout(poiRetryTimer);
    poiRetryTimer = null;
    poiRetryCount = 0;
    schedulePoiRetry(20);
  }

  function syncPoiUI() {
    if (!ui.togglePoi) return;
    ui.togglePoi.checked = state.poiVisible;
    const stats = state.poiStats;
    if (ui.poiCoverage) {
      if (state.poiLoadError) {
        updatePoiErrorUI();
      } else {
        ui.poiCoverage.textContent = stats
          ? `${stats.coverageCount} 市州 · ${formatNumber(stats.imported)} 条`
          : '正在装载…';
        ui.poiCoverage.classList.remove('is-error');
        if (stats?.coverage?.length) {
          ui.poiCoverage.title = `覆盖：${stats.coverage.map((item) => item.region).join('、')}`;
        }
      }
    }
    if (ui.poiCategoryFilters) {
      $$('[data-poi-category]', ui.poiCategoryFilters).forEach((label) => {
        const category = label.dataset.poiCategory;
        const input = label.querySelector('input');
        if (input) input.checked = state.poiCategories.has(category);
        const count = stats?.categoryCounts?.[category];
        const countElement = label.querySelector('small');
        if (countElement) countElement.textContent = Number.isFinite(count) ? formatNumber(count) : '';
      });
    }
    renderPoiCityChips();
  }

  /* ------------------------------------------------------------------ */
  /* 兴趣点图层                                                          */
  /* ------------------------------------------------------------------ */

  const schedulePoiRender = debounce(() => renderPoiLayer(), 180);

  function poiRegionLabel(poi) {
    const values = [poi.province, poi.city].filter(Boolean);
    return values.filter((value, index) => values.indexOf(value) === index).join(' · ');
  }

  function poiPopupHTML(poi) {
    const category = POI_CATEGORY[poi.category] || POI_CATEGORY.other;
    const inTrip = state.trip.ids.includes(`poi:${poi.id}`);
    const discussCount = state.poiCommentCounts.get(poi.id) || 0;
    const typeCn = poiLabelType(poi);
    const amapUrl = `https://uri.amap.com/marker?position=${encodeURIComponent(`${poi.lng.toFixed(6)},${poi.lat.toFixed(6)}`)}&name=${encodeURIComponent(poi.name)}&src=shiwei-poi&coordinate=gaode&callnative=0`;
    return `
      <div class="poi-popup">
        <div class="poi-popup-top">
          <span class="poi-popup-badges">
            <span class="poi-popup-category" style="--poi:${category.color}">${category.label}</span>
            ${typeCn ? `<span class="poi-popup-type">${escapeHTML(typeCn)}</span>` : ''}
          </span>
          <span class="poi-popup-region">${escapeHTML(poiRegionLabel(poi))}</span>
        </div>
        <strong>${escapeHTML(poi.name)}</strong>
        <div class="poi-popup-actions">
          <a href="${escapeAttr(amapUrl)}" target="_blank" rel="noopener noreferrer">高德查看<svg class="icon"><use href="#i-arrow-up-right"/></svg></a>
          <span>历史 POI 快照</span>
        </div>
        <div class="poi-popup-buttons">
          <button type="button" class="poi-popup-trip${inTrip ? ' is-added' : ''}" data-poi-trip="${escapeAttr(poi.id)}" title="${inTrip ? '从行程移除' : '加入一日行程'}">
            <svg class="icon"><use href="#i-${inTrip ? 'check' : 'plus'}"/></svg>${inTrip ? '已加入行程' : '加入行程'}
          </button>
          <button type="button" class="poi-popup-discuss${discussCount ? ' has-comments' : ''}" data-poi-discuss="${escapeAttr(poi.id)}" title="${discussCount ? `${discussCount} 条讨论 · 点击查看或发表` : '发表讨论，看看其他人的经验'}">
            <svg class="icon"><use href="#i-message"/></svg>${discussCount ? `讨论 · ${discussCount}` : '发表讨论'}
          </button>
        </div>
      </div>`;
  }

  function renderPoiLayer() {
    if (!map || !poiRenderer) return;
    if (poiLayer) {
      map.removeLayer(poiLayer);
      poiLayer = null;
    }
    if (poiLabelLayer) {
      map.removeLayer(poiLabelLayer);
      poiLabelLayer = null;
    }
    poiMarkers.clear();
    state.labelPoiCount = 0;
    const zoom = map.getZoom();
    if (!state.poiVisible || zoom < POI_MIN_ZOOM || !state.pois.length) {
      state.visiblePoiCount = 0;
      updateStatus();
      return;
    }
    const bounds = map.getBounds().pad(0.12);
    const visible = state.pois.filter((poi) => (
      state.poiCategories.has(poi.category)
      && bounds.contains([poi.lat, poi.lng])
    ));
    state.visiblePoiCount = visible.length;
    if (!visible.length) {
      updateStatus();
      return;
    }
    poiLayer = L.layerGroup();
    const addPoiMarker = (poi) => {
      const category = POI_CATEGORY[poi.category] || POI_CATEGORY.other;
      const marker = L.circleMarker([poi.lat, poi.lng], {
        pane: 'poiPane',
        renderer: poiRenderer,
        radius: zoom >= 14 ? 5.2 : zoom >= 12 ? 4.5 : 4,
        color: '#fffdf7',
        weight: 1,
        opacity: 0.9,
        fillColor: category.color,
        fillOpacity: 0.88,
        bubblingMouseEvents: false,
      });
      marker.bindPopup(poiPopupHTML(poi), {
        className: 'poi-popup-wrap',
        maxWidth: 280,
        minWidth: 210,
        closeButton: true,
      });
      marker.bindTooltip(`${escapeHTML(poi.name)} · ${category.short}`, {
        className: 'poi-tooltip',
        direction: 'top',
        offset: [0, -5],
        opacity: 0.95,
      });
      marker.on('click', () => marker.setPopupContent(poiPopupHTML(poi)));
      marker.on('popupopen', () => refreshPoiCommentCount(poi));
      marker.addTo(poiLayer);
      poiMarkers.set(poi.id, marker);
    };

    if (zoom >= POI_CLUSTER_ZOOM) {
      visible.forEach(addPoiMarker);
    } else {
      // 按屏幕像素换算聚合格大小，保证相邻聚合球之间留出间距，避免互相压盖。
      const mapBounds = map.getBounds();
      const mapSize = map.getSize();
      const degPerPixel = (mapBounds.getNorth() - mapBounds.getSouth()) / Math.max(1, mapSize.y);
      const cell = Math.max(0.004, degPerPixel * 74);
      const groups = new Map();
      for (const poi of visible) {
        const key = `${Math.floor(poi.lat / cell)}:${Math.floor(poi.lng / cell)}`;
        if (!groups.has(key)) groups.set(key, []);
        groups.get(key).push(poi);
      }
      for (const group of groups.values()) {
        if (group.length === 1) {
          addPoiMarker(group[0]);
          continue;
        }
        const lat = group.reduce((sum, poi) => sum + poi.lat, 0) / group.length;
        const lng = group.reduce((sum, poi) => sum + poi.lng, 0) / group.length;
        const categoryCounts = new Map();
        for (const poi of group) categoryCounts.set(poi.category, (categoryCounts.get(poi.category) || 0) + 1);
        const dominant = [...categoryCounts.entries()].sort((a, b) => b[1] - a[1])[0][0];
        const color = (POI_CATEGORY[dominant] || POI_CATEGORY.other).color;
        const size = Math.min(42, Math.round(24 + Math.log2(group.length) * 3.2));
        const icon = L.divIcon({
          className: 'poi-cluster-wrap',
          html: `<div class="poi-cluster" style="--poi:${color};--cluster-size:${size}px"><span>${group.length}</span></div>`,
          iconSize: [size, size],
          iconAnchor: [size / 2, size / 2],
        });
        const marker = L.marker([lat, lng], {
          icon,
          pane: 'poiPane',
          keyboard: false,
          title: `${group.length} 个兴趣点`,
        });
        marker.bindTooltip(`${group.length} 个兴趣点 · 点击放大后可加入行程`, {
          className: 'poi-tooltip',
          direction: 'top',
          offset: [0, -4],
          opacity: 0.95,
        });
        marker.on('click', () => {
          map.flyTo([lat, lng], Math.min(16, zoom + 2), { duration: 0.7 });
        });
        marker.addTo(poiLayer);
      }
    }
    poiLayer.addTo(map);
    renderPoiLabels(visible, zoom);
    updateStatus();
  }

  /* ---------- POI 常驻标签：名称 + 类型，按优先级避让 ---------- */

  let poiMeasureCtx = null;
  function measureLabelText(text, font) {
    if (!poiMeasureCtx) poiMeasureCtx = document.createElement('canvas').getContext('2d');
    poiMeasureCtx.font = font;
    return poiMeasureCtx.measureText(text).width;
  }

  function poiLabelType(poi) {
    const type = poi.typeCn || '';
    return type && type !== poi.name ? type : '';
  }

  function poiLabelSize(poi) {
    const nameW = measureLabelText(poi.name, '600 12px "PingFang SC", "Microsoft YaHei", "Noto Sans SC", sans-serif');
    const type = poiLabelType(poi);
    const typeW = type ? measureLabelText(type, '500 10.5px "PingFang SC", "Microsoft YaHei", "Noto Sans SC", sans-serif') : 0;
    const width = Math.ceil(6 + 6 + 4 + nameW + (type ? 5 + 1 + 5 + typeW : 0) + 7 + 2);
    return { width: Math.min(208, Math.max(52, width)), height: 22 };
  }

  function poiLabelViewport() {
    const size = map.getSize();
    let left = 10;
    const sb = ui.sidebar?.getBoundingClientRect();
    if (window.innerWidth > 980 && sb && sb.width > 100 && sb.right > 40) left = Math.max(left, sb.right + 12);
    const narrow = window.innerWidth <= 980;
    return {
      left,
      top: narrow ? 74 : 82,
      right: size.x - (narrow ? 54 : 64),
      bottom: size.y - (narrow ? 88 : 66),
    };
  }

  function renderPoiLabels(visible, zoom) {
    state.labelPoiCount = 0;
    if (!visible.length || zoom < POI_LABEL_ZOOM) return;
    const view = poiLabelViewport();
    if (view.right - view.left < 150 || view.bottom - view.top < 120) return;

    const points = [];
    for (const poi of visible) {
      const pt = map.latLngToContainerPoint([poi.lat, poi.lng]);
      if (pt.x < view.left - 24 || pt.x > view.right + 24 || pt.y < view.top - 16 || pt.y > view.bottom + 16) continue;
      points.push({ poi, pt });
    }
    if (!points.length) return;

    const rank = (poi) => ((POI_LABEL_PRIORITY[poi.category] ?? 9) * 10 + (POI_LABEL_CORE_TYPES.has(poi.fclass) ? 0 : 1));
    const ordered = points.filter(({ poi }) => !POI_LABEL_SKIP_NAMES.has(poi.name)).sort((a, b) => (
      rank(a.poi) - rank(b.poi)
      || a.poi.name.length - b.poi.name.length
      || a.poi.id.localeCompare(b.poi.id)
    ));
    const placed = [];
    const gap = 3;
    const collides = (r, o) => !(r.x + r.w + gap <= o.x || o.x + o.w + gap <= r.x || r.y + r.h + gap <= o.y || o.y + o.h + gap <= r.y);

    const layer = L.layerGroup();
    let count = 0;
    for (const { poi, pt } of ordered) {
      const { width, height } = poiLabelSize(poi);
      const candidates = [
        [pt.x + 10, pt.y - height / 2, -10, height / 2],
        [pt.x - 10 - width, pt.y - height / 2, width + 10, height / 2],
        [pt.x - width / 2, pt.y - 10 - height, width / 2, height + 10],
        [pt.x - width / 2, pt.y + 10, width / 2, -10],
      ];
      let chosen = null;
      for (const [x, y, ax, ay] of candidates) {
        const rect = { x, y, w: width, h: height };
        if (x < view.left || y < view.top || x + width > view.right || y + height > view.bottom) continue;
        if (placed.some((other) => collides(rect, other))) continue;
        chosen = { x, y, ax, ay };
        break;
      }
      if (!chosen) continue;
      placed.push({ x: chosen.x, y: chosen.y, w: width, h: height });
      const category = POI_CATEGORY[poi.category] || POI_CATEGORY.other;
      const typeLabel = poiLabelType(poi);
      const tip = typeLabel ? `${poi.name} · ${typeLabel}（点击查看并加入行程）` : `${poi.name}（点击查看并加入行程）`;
      const typeHTML = typeLabel ? `<em>${escapeHTML(typeLabel)}</em>` : '';
      const icon = L.divIcon({
        className: 'poi-label-wrap',
        html: `<button type="button" class="poi-label" data-poi-label="${escapeAttr(poi.id)}" style="--poi:${category.color}" title="${escapeAttr(tip)}" aria-label="${escapeAttr(tip)}"><u></u><b>${escapeHTML(poi.name)}</b>${typeHTML}</button>`,
        iconSize: [width, height],
        iconAnchor: [chosen.ax, chosen.ay],
      });
      L.marker([poi.lat, poi.lng], {
        icon,
        pane: 'poiLabelPane',
        keyboard: false,
        interactive: true,
        zIndexOffset: 100 - rank(poi),
      }).addTo(layer);
      count += 1;
    }
    if (count) {
      poiLabelLayer = layer.addTo(map);
      state.labelPoiCount = count;
    }
  }

  /* ---------- 地点讨论：发表 + 查看，发布后可选择进入讨论广场 ---------- */

  async function fetchPoiComments(poiId) {
    const data = await api(`/api/pois/${encodeURIComponent(poiId)}/comments`);
    const comments = Array.isArray(data.comments) ? data.comments : [];
    state.poiComments.set(poiId, comments);
    state.poiCommentCounts.set(poiId, comments.length);
    return comments;
  }

  function updatePoiPopupDiscussButton(poiId) {
    const button = document.querySelector(`.poi-popup [data-poi-discuss="${CSS.escape(poiId)}"]`);
    if (!button) return;
    const count = state.poiCommentCounts.get(poiId) || 0;
    button.classList.toggle('has-comments', count > 0);
    button.title = count ? `${count} 条讨论 · 点击查看或发表` : '发表讨论，看看其他人的经验';
    button.innerHTML = `<svg class="icon"><use href="#i-message"/></svg>${count ? `讨论 · ${count}` : '发表讨论'}`;
  }

  function refreshPoiCommentCount(poi) {
    if (!poi) return;
    fetchPoiComments(poi.id)
      .then(() => {
        updatePoiPopupDiscussButton(poi.id);
        if (state.poiDiscuss && state.poiDiscuss.poi?.id === poi.id && !state.poiDiscuss.posted && !state.poiDiscuss.loading) {
          state.poiDiscuss.comments = state.poiComments.get(poi.id) || [];
          renderPoiDiscussModal();
        }
      })
      .catch(() => { /* 讨论数量加载失败不影响地图、行程与讨论发布 */ });
  }

  function poiDiscussPlaceHTML(poi) {
    const category = POI_CATEGORY[poi.category] || POI_CATEGORY.other;
    const typeCn = poiLabelType(poi);
    return `
      <span class="poi-discuss-badge" style="--poi:${category.color}"><i></i>${category.label}</span>
      ${typeCn ? `<span class="poi-discuss-type">${escapeHTML(typeCn)}</span>` : ''}
      ${poiRegionLabel(poi) ? `<span class="poi-discuss-region">${escapeHTML(poiRegionLabel(poi))}</span>` : ''}`;
  }

  function poiDiscussTemplateTagHTML(comment) {
    if (!comment?.template || comment.template === 'free') return '';
    const template = POI_DISCUSS_TEMPLATES[comment.template];
    if (!template) return '';
    return `<span class="comment-template-tag"><svg class="icon"><use href="#${template.icon}"/></svg>${template.label}</span>`;
  }

  function poiDiscussFactsPhotosHTML(comment) {
    if (!comment) return '';
    const facts = Object.entries(POI_DISCUSS_FIELDS)
      .map(([key, meta]) => ({ ...meta, value: comment[key] }))
      .filter((fact) => fact.value);
    const photos = Array.isArray(comment.photos) ? comment.photos.filter(Boolean) : [];
    if (!facts.length && !photos.length) return '';
    return `
      ${facts.length ? `<div class="comment-facts poi-discuss-facts">${facts.map((fact) => `
        <div class="comment-fact${fact.wide ? ' is-wide' : ''}">
          <span><svg class="icon"><use href="#${fact.icon}"/></svg>${fact.label}</span>
          <strong>${escapeHTML(fact.value)}</strong>
        </div>`).join('')}</div>` : ''}
      ${photos.length ? `<div class="comment-photos poi-discuss-photos">${photos.map((url, index) => `
        <a class="comment-photo" href="${escapeAttr(url)}" target="_blank" rel="noopener" aria-label="查看讨论照片 ${index + 1}">
          <img src="${escapeAttr(url)}" alt="讨论照片 ${index + 1}" loading="lazy" />
        </a>`).join('')}</div>` : ''}`;
  }

  function poiDiscussMetaHTML(comment) {
    const tag = poiDiscussTemplateTagHTML(comment);
    const extra = poiDiscussFactsPhotosHTML(comment);
    if (!tag && !extra) return '';
    return `<div class="poi-discuss-meta">${tag}${extra}</div>`;
  }

  function poiDiscussPhotoPreviewHTML() {
    const photos = state.poiDiscuss?.photos || [];
    return photos.map((photo, index) => `
      <div class="comment-photo-item">
        <img src="${escapeAttr(photo.dataUrl)}" alt="待发布照片 ${index + 1}" />
        <button type="button" data-poi-discuss-remove-photo="${index}" aria-label="移除照片 ${index + 1}" title="移除">×</button>
      </div>`).join('');
  }

  function renderPoiDiscussPhotoPreview() {
    const preview = byId('poi-discuss-photo-preview');
    if (preview) preview.innerHTML = poiDiscussPhotoPreviewHTML();
  }

  function poiDiscussTemplateBlockHTML(poi) {
    const templateId = POI_DISCUSS_TEMPLATES[state.poiDiscuss?.template] ? state.poiDiscuss.template : 'free';
    const template = POI_DISCUSS_TEMPLATES[templateId];
    const chips = POI_DISCUSS_TEMPLATE_ORDER.map((id) => {
      const meta = POI_DISCUSS_TEMPLATES[id];
      const active = id === templateId;
      return `
        <button class="template-chip ${active ? 'is-active' : ''}" type="button" data-poi-discuss-template="${id}" aria-pressed="${active}">
          <svg class="icon"><use href="#${meta.icon}"/></svg>${meta.label}
        </button>`;
    }).join('');
    const fields = Object.entries(POI_DISCUSS_FIELDS).map(([key, meta]) => {
      const visible = template.fields.includes(key);
      return `
        <label class="comment-field poi-discuss-field${meta.wide ? ' comment-field-wide' : ''}" data-poi-field="${key}"${visible ? '' : ' hidden'}>
          <span><svg class="icon"><use href="#${meta.icon}"/></svg>${meta.label}<em>选填</em></span>
          <input id="poi-discuss-field-${key}" name="${key}" maxlength="${meta.max}" placeholder="${escapeAttr(meta.placeholder)}" autocomplete="off" />
        </label>`;
    }).join('');
    const photos = state.poiDiscuss?.photos || [];
    return `
      <div class="poi-discuss-template-block">
        <div class="comment-template-head">
          <span>选个讨论模板</span>
          <small>选填 · 只展示相关补充项</small>
        </div>
        <div class="comment-template-chips" role="group" aria-label="讨论模板">${chips}</div>
        <p class="comment-template-hint" id="poi-discuss-template-hint">${escapeHTML(template.hint)}</p>
      </div>
      <div class="comment-extra-grid poi-discuss-fields" id="poi-discuss-fields"${template.fields.length ? '' : ' hidden'}>${fields}</div>
      <textarea class="comment-input" id="poi-discuss-content" name="content" maxlength="500" placeholder="${escapeAttr(template.placeholder.replace('{name}', poi.name))}"></textarea>
      <div class="poi-discuss-photo-tools">
        <button class="comment-photo-add${templateId === 'photo' ? ' is-highlight' : ''}" id="poi-discuss-photo-add" type="button">
          <svg class="icon"><use href="#i-camera"/></svg>添加照片<span>选填 · 最多 4 张</span>
        </button>
        <input type="file" id="poi-discuss-photo-input" accept="image/jpeg,image/png,image/webp,image/gif" multiple hidden />
        <span class="comment-photo-tip">${photos.length ? `已选 ${photos.length} 张` : '自动压缩'}</span>
      </div>
      <div class="comment-photo-preview" id="poi-discuss-photo-preview">${poiDiscussPhotoPreviewHTML()}</div>`;
  }

  function selectPoiDiscussTemplate(id) {
    const discuss = state.poiDiscuss;
    if (!discuss || discuss.posted) return;
    const templateId = POI_DISCUSS_TEMPLATES[id] ? id : 'free';
    discuss.template = templateId;
    const template = POI_DISCUSS_TEMPLATES[templateId];
    const form = byId('poi-discuss-form');
    if (!form) return;
    $$('[data-poi-discuss-template]', form).forEach((chip) => {
      const active = chip.dataset.poiDiscussTemplate === templateId;
      chip.classList.toggle('is-active', active);
      chip.setAttribute('aria-pressed', String(active));
    });
    const fieldsBox = byId('poi-discuss-fields');
    if (fieldsBox) fieldsBox.hidden = !template.fields.length;
    $$('.poi-discuss-field', form).forEach((field) => {
      field.hidden = !template.fields.includes(field.dataset.poiField);
    });
    const hint = byId('poi-discuss-template-hint');
    if (hint) hint.textContent = template.hint;
    const content = byId('poi-discuss-content');
    if (content) content.placeholder = template.placeholder.replace('{name}', discuss.poi?.name || '这里');
    const photoAdd = byId('poi-discuss-photo-add');
    if (photoAdd) photoAdd.classList.toggle('is-highlight', templateId === 'photo');
  }

  async function handlePoiDiscussPhotoFiles(input) {
    const discuss = state.poiDiscuss;
    if (!discuss || discuss.posted) return;
    const files = Array.from(input.files || []);
    input.value = '';
    if (!files.length) return;
    if (!Array.isArray(discuss.photos)) discuss.photos = [];
    const remaining = Math.max(0, 4 - discuss.photos.length);
    if (!remaining) {
      showToast('最多添加 4 张照片');
      return;
    }
    if (files.length > remaining) showToast(`最多 4 张照片，已保留前 ${remaining} 张`);
    for (const file of files.slice(0, remaining)) {
      try {
        const compressed = await compressImageFile(file);
        discuss.photos.push({ dataUrl: compressed, name: file.name.slice(0, 80) });
      } catch (error) {
        showToast(`「${file.name}」${error.message}`);
      }
    }
    renderPoiDiscussPhotoPreview();
    const tip = ui.poiDiscussBody?.querySelector('.poi-discuss-photo-tools .comment-photo-tip');
    if (tip) tip.textContent = discuss.photos.length ? `已选 ${discuss.photos.length} 张` : '自动压缩';
  }

  function poiDiscussItemHTML(comment) {
    return `
      <article class="poi-discuss-item">
        <div class="avatar" style="--avatar:${avatarColor(comment.author)}">${avatarInitial(comment.author)}</div>
        <div class="poi-discuss-item-main">
          <div class="poi-discuss-item-head">
            <span class="comment-author">${escapeHTML(comment.author)}</span>
            ${poiDiscussTemplateTagHTML(comment)}
            <time datetime="${escapeAttr(comment.createdAt)}">${formatTime(comment.createdAt)}</time>
          </div>
          <p class="poi-discuss-item-content">${escapeHTML(comment.content)}</p>
          ${poiDiscussFactsPhotosHTML(comment)}
        </div>
      </article>`;
  }

  function renderPoiDiscussModal() {
    const discuss = state.poiDiscuss;
    if (!ui.poiDiscussBody || !discuss?.poi) return;
    const poi = discuss.poi;
    ui.poiDiscussTitle.textContent = poi.name;
    ui.poiDiscussPlace.innerHTML = poiDiscussPlaceHTML(poi);

    if (discuss.loading) {
      ui.poiDiscussBody.innerHTML = '<div class="poi-discuss-loading">正在加载这里的讨论…</div>';
      return;
    }
    if (discuss.error) {
      ui.poiDiscussBody.innerHTML = `
        <div class="poi-discuss-error">
          <span>${escapeHTML(discuss.error)}</span>
          <button type="button" class="button-secondary" data-poi-discuss-retry>重新加载</button>
        </div>`;
      return;
    }
    if (discuss.posted) {
      const posted = discuss.posted;
      const total = discuss.comments?.length || 0;
      ui.poiDiscussBody.innerHTML = `
        <div class="poi-discuss-success">
          <div class="poi-discuss-success-mark"><svg class="icon"><use href="#i-check"/></svg></div>
          <h3>讨论已发布</h3>
          <p class="poi-discuss-success-sub">你的经验已经留在「${escapeHTML(poi.name)}」下${total > 1 ? `，和其他 ${total - 1} 条讨论放在一起` : ''}。之后点开这个地点的「发表讨论」也能看到。</p>
          <div class="poi-discuss-quote">
            <div class="avatar" style="--avatar:${avatarColor(posted.author)}">${avatarInitial(posted.author)}</div>
            <div class="poi-discuss-quote-main">
              <div class="poi-discuss-quote-head">
                <span class="comment-author">${escapeHTML(posted.author)}</span>
                ${poiDiscussTemplateTagHTML(posted)}
                <time datetime="${escapeAttr(posted.createdAt)}">${formatTime(posted.createdAt)}</time>
              </div>
              <p>${escapeHTML(posted.content)}</p>
              ${poiDiscussFactsPhotosHTML(posted)}
            </div>
          </div>
          <p class="poi-discuss-success-ask">要去「讨论广场」看看其他人的讨论吗？也可以先留在地图继续逛。</p>
          <div class="poi-discuss-success-actions">
            <button type="button" class="button-primary" data-poi-discuss-go-feed>去讨论广场看看<svg class="icon"><use href="#i-chevron-right"/></svg></button>
            <button type="button" class="button-secondary" data-poi-discuss-close>先留在地图</button>
          </div>
        </div>`;
      return;
    }

    const comments = Array.isArray(discuss.comments) ? discuss.comments : [];
    const nickname = state.nickname || '';
    if (!POI_DISCUSS_TEMPLATES[discuss.template]) discuss.template = 'free';
    if (!Array.isArray(discuss.photos)) discuss.photos = [];
    const listHTML = comments.length
      ? comments.slice().reverse().map(poiDiscussItemHTML).join('')
      : '<div class="poi-discuss-empty">还没有人在这里留下讨论。<br/>发布第一条，帮后来的人少踩一个坑。</div>';
    ui.poiDiscussBody.innerHTML = `
      <p class="poi-discuss-hint">选一个模板，按消费、游玩时间、环境等维度分享经验，也可以直接自由讨论、顺手晒图。</p>
      <form class="comment-form poi-discuss-form" id="poi-discuss-form" novalidate>
        <div class="comment-form-row">
          <div class="avatar" style="--avatar:${avatarColor(nickname || '旅')}">${avatarInitial(nickname || '旅')}</div>
          <input class="nickname-input" id="poi-discuss-author" name="author" maxlength="20" value="${escapeAttr(nickname)}" placeholder="你的昵称（选填）" aria-label="你的昵称" />
          <span class="comment-tip">无需登录</span>
        </div>
        ${poiDiscussTemplateBlockHTML(poi)}
        <p class="form-error" id="poi-discuss-error" role="alert" hidden></p>
        <div class="comment-form-foot">
          <span class="comment-tip">友善交流 · 尊重当地</span>
          <button class="comment-submit" id="poi-discuss-submit" type="submit"><svg class="icon"><use href="#i-send"/></svg>发布讨论</button>
        </div>
      </form>
      <div class="poi-discuss-list-head">
        <h3>其他人的讨论</h3>
        <span class="poi-discuss-count">${comments.length} 条讨论</span>
      </div>
      <div class="poi-discuss-list">${listHTML}</div>`;
  }

  function openPoiDiscuss(poi) {
    if (!poi || !ui.poiDiscussModal) return;
    map?.closePopup();
    state.poiDiscuss = { poi, loading: true, error: '', comments: [], posted: null, template: 'free', photos: [] };
    openModal(ui.poiDiscussModal);
    renderPoiDiscussModal();
    fetchPoiComments(poi.id)
      .then((comments) => {
        if (state.poiDiscuss?.poi?.id !== poi.id) return;
        state.poiDiscuss.loading = false;
        state.poiDiscuss.comments = comments;
        renderPoiDiscussModal();
        byId('poi-discuss-content')?.focus({ preventScroll: true });
      })
      .catch((error) => {
        if (state.poiDiscuss?.poi?.id !== poi.id) return;
        state.poiDiscuss.loading = false;
        state.poiDiscuss.error = error?.message || '讨论加载失败';
        renderPoiDiscussModal();
      });
  }

  function closePoiDiscussModal() {
    if (!ui.poiDiscussModal || ui.poiDiscussModal.hidden) return;
    closeModal(ui.poiDiscussModal);
    state.poiDiscuss = null;
  }

  async function submitPoiDiscuss() {
    const discuss = state.poiDiscuss;
    if (!discuss?.poi || discuss.loading) return;
    const form = byId('poi-discuss-form');
    if (!form) return;
    const authorInput = byId('poi-discuss-author');
    const contentInput = byId('poi-discuss-content');
    const errorBox = byId('poi-discuss-error');
    const submitButton = byId('poi-discuss-submit');
    const author = (authorInput?.value || '').trim().slice(0, 20);
    const content = (contentInput?.value || '').trim();
    if (errorBox) errorBox.hidden = true;
    if (content.length < 2) {
      if (errorBox) { errorBox.textContent = '至少写 2 个字，再说一点具体的吧'; errorBox.hidden = false; }
      contentInput?.focus();
      return;
    }
    if (content.length > 500) {
      if (errorBox) { errorBox.textContent = '讨论最多 500 个字'; errorBox.hidden = false; }
      return;
    }
    const templateId = POI_DISCUSS_TEMPLATES[discuss.template] ? discuss.template : 'free';
    const template = POI_DISCUSS_TEMPLATES[templateId];
    const extras = {};
    for (const key of template.fields) {
      const meta = POI_DISCUSS_FIELDS[key];
      const value = (byId(`poi-discuss-field-${key}`)?.value || '').trim();
      if (meta && value) extras[key] = value.slice(0, meta.max);
    }
    const photos = Array.isArray(discuss.photos) ? discuss.photos : [];
    const originalHTML = submitButton?.innerHTML || '';
    if (submitButton) {
      submitButton.disabled = true;
      submitButton.textContent = photos.length ? '上传照片…' : '发布中…';
    }
    try {
      let photoUrls = [];
      if (photos.length) {
        const upload = await api('/api/uploads', {
          method: 'POST',
          body: JSON.stringify({ images: photos.map((photo) => ({ name: photo.name, data: photo.dataUrl })) }),
        });
        photoUrls = upload.urls || [];
        if (submitButton) submitButton.textContent = '发布中…';
      }
      state.nickname = author;
      if (author) safeStorageSet('shiwei.nickname', author);
      const data = await api(`/api/pois/${encodeURIComponent(discuss.poi.id)}/comments`, {
        method: 'POST',
        body: JSON.stringify({
          author: author || '匿名旅行者',
          content,
          template: templateId === 'free' ? '' : templateId,
          ...extras,
          photos: photoUrls,
        }),
      });
      const comment = data.comment;
      const comments = [...(state.poiComments.get(discuss.poi.id) || []), comment];
      state.poiComments.set(discuss.poi.id, comments);
      state.poiCommentCounts.set(discuss.poi.id, comments.length);
      state.feedStale = true;
      state.justPostedCommentId = comment.id;
      state.poiDiscuss = { ...discuss, loading: false, error: '', comments, posted: comment, template: 'free', photos: [] };
      updatePoiPopupDiscussButton(discuss.poi.id);
      renderPoiDiscussModal();
    } catch (error) {
      if (errorBox) { errorBox.textContent = error?.message || '发布失败，请稍后再试'; errorBox.hidden = false; }
      if (submitButton) { submitButton.disabled = false; submitButton.innerHTML = originalHTML; }
    }
  }

  function goToTalkFromPoiDiscuss() {
    closePoiDiscussModal();
    openSidebar();
    switchTab('talk');
    loadFeed(true);
  }

  function focusSpotCommentForm() {
    const form = byId('comment-form');
    if (!form) return;
    form.scrollIntoView({ behavior: 'smooth', block: 'center' });
    window.setTimeout(() => byId('comment-content')?.focus({ preventScroll: true }), 300);
  }

  function openPoiPopup(poi) {
    if (!poi || !map) return;
    if (!state.poiVisible) {
      state.poiVisible = true;
      syncPoiUI();
      renderPoiLayer();
    }
    map.openPopup(poiPopupHTML(poi), [poi.lat, poi.lng], {
      className: 'poi-popup-wrap',
      maxWidth: 280,
      minWidth: 210,
      closeButton: true,
      autoPan: true,
    });
    refreshPoiCommentCount(poi);
  }

  function shortRegionName(name) {
    let short = String(name || '').replace(/特别行政区$/, '');
    short = short.replace(/(地区|盟|市|县|自治州|自治县|自治旗)$/, '');
    const ethnic = /(?:蒙古|回族|藏族|羌族|黎族|苗族|彝族|壮族|侗族|土家族|傣族|朝鲜族|哈萨克族|蒙古族|白族|哈尼族|傈僳族|布依族|瑶族|畲族|水族|仡佬族|满族|锡伯族|塔吉克族|怒族|独龙族|德昂族|保安族|撒拉族|东乡族|裕固族|达斡尔族|鄂温克族|鄂伦春族|赫哲族|门巴族|珞巴族|基诺族|毛南族|仫佬族|京族|高山族|拉祜族|佤族|布朗族|普米族|阿昌族|纳西族|景颇族)$/;
    while (ethnic.test(short) && short.replace(ethnic, '').length >= 2) short = short.replace(ethnic, '');
    return short;
  }

  function renderPoiCityChips() {
    if (!ui.poiCityChips) return;
    const coverage = state.poiStats?.coverage || [];
    if (!coverage.length) return;
    ui.poiCityChips.innerHTML = coverage.map((item) => (
      `<button type="button" class="poi-city-chip" data-poi-city="${escapeAttr(item.region)}" title="定位到${escapeAttr(item.region)}（${item.records} 条原始记录）">${escapeHTML(shortRegionName(item.region))}</button>`
    )).join('');
  }

  function focusPoiCity(city) {
    if (!map) return;
    const list = state.pois.filter((poi) => poi.city === city);
    if (!list.length) return;
    state.poiVisible = true;
    if (!state.poiCategories.size) state.poiCategories = new Set(PRIMARY_POI_CATEGORIES);
    state.navToken += 1;
    syncPoiUI();
    closeLayerPanel();
    const bounds = L.latLngBounds(list.map((poi) => [poi.lat, poi.lng]));
    const fitZoom = map.getBoundsZoom(bounds, false, L.point(96, 96));
    // 至少落到“单点 + 标签”层级，否则仍只看到聚合球
    const targetZoom = Math.min(13, Math.max(POI_LABEL_ZOOM, Math.round(fitZoom) + 0.4));
    // 用坐标中位数而不是包围盒中心：北京这类郊区面积很大的城市，
    // 包围盒中心落在山区，会飞到几乎没有 POI 的地方。
    const lats = list.map((poi) => poi.lat).sort((a, b) => a - b);
    const lngs = list.map((poi) => poi.lng).sort((a, b) => a - b);
    const mid = Math.floor(list.length / 2);
    const center = [lats[mid], lngs[mid]];
    map.flyTo(center, targetZoom, { duration: 0.9 });
    const labelNote = targetZoom >= POI_LABEL_ZOOM ? '，已标出名称与类型，点标签可加入行程' : '，继续放大会标出名称与类型';
    showToast(`已定位到${city} · ${list.length} 个兴趣点${labelNote}`, 3800);
  }

  function focusPoi(poiOrId) {
    const poi = typeof poiOrId === 'string' ? state.poiById.get(poiOrId) : poiOrId;
    if (!poi) return;
    state.poiVisible = true;
    state.poiCategories.add(poi.category);
    state.navToken += 1;
    state.autoRequestId += 1;
    state.geoRequestId += 1;
    state.regionPath = [];
    state.selectedAdcode = null;
    state.autoProvince = null;
    clearProvinceLayers();
    renderBreadcrumb();
    renderRegionPanel();
    updateSpotList();
    refreshAdminStyles();
    refreshLayerVisibility();
    updateStatus();
    syncPoiUI();
    map.flyTo([poi.lat, poi.lng], 15, { duration: 1.1 });
    window.setTimeout(() => {
      renderPoiLayer();
      map.openPopup(poiPopupHTML(poi), [poi.lat, poi.lng], {
        className: 'poi-popup-wrap',
        maxWidth: 280,
        minWidth: 210,
        closeButton: true,
        autoPan: true,
      });
      refreshPoiCommentCount(poi);
    }, 1300);
    if (window.innerWidth <= 980) closeSidebar();
  }

  async function loadChina() {
    const geo = await fetchData('/data/china.geojson');
    state.provinceFeatures = (geo.features || []).filter((feature) => feature.geometry);
    provinceLayer = L.geoJSON(geo, {
      pane: 'provincePane',
      smoothFactor: 0.8,
      style: (feature) => adminStyle(feature, 'province'),
      onEachFeature: (feature, layer) => bindAdminLayer(layer, 'province'),
    });
    provinceLayer.addTo(map);
    buildProvinceLabels();
    refreshAdminStyles();
  }

  function shortProvinceName(name) {
    return String(name || '')
      .replace(/特别行政区$/, '')
      .replace(/维吾尔自治区$/, '')
      .replace(/壮族自治区$/, '')
      .replace(/回族自治区$/, '')
      .replace(/自治区$/, '')
      .replace(/[省市]$/, '');
  }

  function buildProvinceLabels() {
    provinceLabelLayer = L.layerGroup();
    for (const feature of state.provinceFeatures) {
      const properties = feature.properties || {};
      if (!properties.name || properties.adcode === '100000_JD') continue;
      const center = properties.centroid || properties.center;
      if (!Array.isArray(center) || center.length !== 2) continue;
      const icon = L.divIcon({
        className: 'province-label-wrap',
        html: `<span>${escapeHTML(shortProvinceName(properties.name))}</span>`,
        iconSize: [0, 0],
        iconAnchor: [0, 0],
      });
      L.marker([center[1], center[0]], {
        icon,
        interactive: false,
        keyboard: false,
        pane: 'provinceLabelPane',
      }).addTo(provinceLabelLayer);
    }
    refreshLayerVisibility();
  }

  function buildAdminEntries() {
    const entries = [];
    for (const province of state.admin.provinces || []) {
      const provinceEntry = {
        ...province,
        path: [province],
        depth: 0,
      };
      entries.push(provinceEntry);
      for (const city of province.children || []) {
        const cityEntry = {
          ...city,
          path: [province, city],
          depth: 1,
        };
        entries.push(cityEntry);
        for (const county of city.children || []) {
          entries.push({
            ...county,
            path: [province, city, county],
            depth: 2,
          });
        }
      }
    }
    state.adminEntries = entries;
    state.adminByAdcode = new Map(entries.map((entry) => [String(entry.adcode), entry]));
  }

  function buildSearchRegions() {
    state.searchRegions = state.adminEntries
      .filter((entry) => entry.name && entry.adcode !== '100000_JD')
      .map((entry) => ({
        type: 'region',
        name: entry.name,
        adcode: String(entry.adcode),
        depth: entry.depth,
        center: entry.center,
        pathLabel: entry.path.map((node) => node.name).join(' / '),
        municipality: Boolean(entry.municipality),
      }));
  }

  function buildAdminStats() {
    if (!state.admin) return;
    const provinces = (state.admin.provinces || []).filter((province) => province.adcode !== '100000_JD' && province.name);
    let cities = 0;
    let districts = 0;
    let counties = 0;
    for (const province of state.admin.provinces || []) {
      for (const child of province.children || []) {
        if (child.level === 'city') cities += 1;
        if (child.level === 'district') districts += 1;
        counties += (child.children || []).length;
      }
    }
    const countyLevel = counties + districts;
    const total = (state.admin.provinces || []).length + cities + districts + counties;
    if (ui.statProvinces) ui.statProvinces.textContent = String(provinces.length);
    if (ui.statCities) ui.statCities.textContent = formatNumber(cities);
    if (ui.statCounties) ui.statCounties.textContent = formatNumber(countyLevel);
    if (ui.aboutAdmin) ui.aboutAdmin.textContent = formatNumber(total);
  }

  async function loadStats() {
    try {
      const stats = await api('/api/stats');
      if (ui.aboutComments) ui.aboutComments.textContent = formatNumber(stats.comments);
      if (ui.aboutSpots && stats.spots) ui.aboutSpots.textContent = formatNumber(stats.spots);
      if (stats.comments > 0 && !state.talkSeen && ui.talkDot) ui.talkDot.hidden = false;
    } catch {
      if (ui.aboutComments) ui.aboutComments.textContent = '—';
    }
  }

  /* ------------------------------------------------------------------ */
  /* 行政区边界渲染                                                      */
  /* ------------------------------------------------------------------ */

  function adminStyle(feature, level) {
    const properties = feature?.properties || {};
    const isSelected = state.selectedAdcode && String(properties.adcode) === String(state.selectedAdcode);
    if (isSelected) {
      return {
        color: '#c5563b',
        weight: 2.2,
        opacity: 1,
        fillColor: '#c5563b',
        fillOpacity: 0.1,
        dashArray: null,
        lineJoin: 'round',
      };
    }
    if (level === 'province') {
      const drilled = state.regionPath.length > 0;
      return {
        color: drilled ? '#87958a' : '#6e8172',
        weight: drilled ? 0.9 : 1.15,
        opacity: 0.9,
        fillColor: '#3e5a47',
        fillOpacity: drilled ? 0.014 : 0.032,
        dashArray: null,
        lineJoin: 'round',
      };
    }
    if (level === 'city') {
      return {
        color: '#9a8a6a',
        weight: 1,
        opacity: 0.82,
        fillColor: '#9a8a6a',
        fillOpacity: 0.012,
        dashArray: '4 5',
        lineJoin: 'round',
      };
    }
    return {
      color: '#b0a084',
      weight: 0.8,
      opacity: 0.72,
      fillColor: '#b0a084',
      fillOpacity: 0.008,
      dashArray: '2 4',
      lineJoin: 'round',
    };
  }

  function levelLabel(level) {
    return level === 'province' ? '省级' : level === 'city' ? '市级' : '区县';
  }

  function bindAdminLayer(layer, level) {
    const properties = layer.feature?.properties || {};
    if (!properties.name) return;
    const tooltip = `<strong>${escapeHTML(properties.name)}</strong><span>${levelLabel(level)} · 点击进入</span>`;
    layer.bindTooltip(tooltip, {
      className: 'admin-tooltip',
      sticky: true,
      direction: 'top',
      offset: [0, -4],
      opacity: 1,
    });
    layer.on('click', (event) => {
      if (state.picking) return;
      L.DomEvent.stopPropagation(event);
      navigateToAdcode(properties.adcode);
    });
    layer.on('mouseover', () => {
      if (state.picking) return;
      layer.setStyle({
        color: '#b24b33',
        weight: level === 'province' ? 1.9 : 1.6,
        opacity: 1,
        fillColor: '#c5563b',
        fillOpacity: level === 'province' ? 0.075 : 0.045,
      });
    });
    layer.on('mouseout', () => {
      layer.setStyle(adminStyle(layer.feature, level));
    });
  }

  function makeAdminLayer(geojson, level) {
    const pane = level === 'city' ? 'cityPane' : 'countyPane';
    return L.geoJSON(geojson, {
      pane,
      smoothFactor: 0.7,
      style: (feature) => adminStyle(feature, level),
      onEachFeature: (feature, layer) => bindAdminLayer(layer, level),
    });
  }

  function removeLayerFromMap(layer) {
    if (layer && map.hasLayer(layer)) map.removeLayer(layer);
  }

  function clearProvinceLayers() {
    removeLayerFromMap(cityLayer);
    removeLayerFromMap(countyLayer);
    cityLayer = null;
    countyLayer = null;
    state.geoProvince = null;
  }

  async function ensureProvinceLayers(province) {
    const adcode = String(province.adcode);
    if (state.geoProvince === adcode) return true;
    const requestId = ++state.geoRequestId;

    let dataPromise = state.geoCache.get(adcode);
    if (!dataPromise) {
      dataPromise = Promise.all([
        fetchRegionFile(`/data/provinces/${adcode}.json`),
        fetchRegionFile(`/data/counties/${adcode}.json`),
      ]);
      state.geoCache.set(adcode, dataPromise);
    }

    let cities;
    let counties;
    try {
      [cities, counties] = await dataPromise;
    } catch (error) {
      state.geoCache.delete(adcode);
      if (requestId === state.geoRequestId) showToast(error.message || '行政区边界加载失败');
      return false;
    }
    if (requestId !== state.geoRequestId) return false;

    removeLayerFromMap(cityLayer);
    removeLayerFromMap(countyLayer);
    cityLayer = cities?.features?.length ? makeAdminLayer(cities, 'city') : null;
    countyLayer = counties?.features?.length ? makeAdminLayer(counties, 'county') : null;
    state.geoProvince = adcode;
    refreshAdminStyles();
    refreshLayerVisibility();
    return true;
  }

  async function fetchRegionFile(path) {
    let response;
    try {
      response = await fetch(path);
    } catch {
      throw new Error('行政区边界读取失败，请检查本地服务');
    }
    if (response.status === 404) return null;
    if (!response.ok) throw new Error(`行政区边界请求失败（${response.status}）`);
    return response.json();
  }

  function refreshLayerVisibility() {
    if (!map) return;
    const zoom = map.getZoom();
    const selected = state.regionPath.length > 0;
    const auto = Boolean(state.autoProvince) && !selected;
    const addOrRemove = (layer, visible) => {
      if (!layer) return;
      if (visible && !map.hasLayer(layer)) layer.addTo(map);
      if (!visible && map.hasLayer(layer)) map.removeLayer(layer);
    };

    addOrRemove(provinceLayer, state.toggles.province);
    const showProvinceLabels = state.toggles.province && zoom < 6.4 && (zoom >= 4.2 || window.innerWidth > 980);
    addOrRemove(provinceLabelLayer, showProvinceLabels);
    addOrRemove(cityLayer, state.toggles.city && (selected || auto) && zoom >= 5.2);
    const countyVisible = state.toggles.county && Boolean(countyLayer) && (
      (selected && (state.regionPath.length >= 2 || zoom >= 7.8)) ||
      (auto && zoom >= 7.8)
    );
    addOrRemove(countyLayer, countyVisible);
  }

  function refreshAdminStyles() {
    const update = (layer, level) => {
      if (!layer) return;
      layer.eachLayer((child) => child.setStyle(adminStyle(child.feature, level)));
    };
    update(provinceLayer, 'province');
    update(cityLayer, 'city');
    update(countyLayer, 'county');
    if (state.selectedAdcode) {
      const selectedLayer = findAdminLayer(state.selectedAdcode);
      if (selectedLayer?.bringToFront) selectedLayer.bringToFront();
    }
  }

  function findAdminLayer(adcode) {
    const wanted = String(adcode);
    const scan = (layer) => {
      let found = null;
      if (!layer) return found;
      layer.eachLayer((child) => {
        if (String(child.feature?.properties?.adcode) === wanted) found = child;
      });
      return found;
    };
    return scan(provinceLayer) || scan(cityLayer) || scan(countyLayer);
  }

  /* ------------------------------------------------------------------ */
  /* 行政区导航                                                          */
  /* ------------------------------------------------------------------ */

  // 从搜索进入市/省级行政区时，如果该市已收录兴趣点，直接落到带名称与类型标签的视野
  function poiCoveredCityForPath(path) {
    if (!state.poiVisible || !state.pois.length || !state.poiStats) return null;
    const coverage = state.poiStats.coverage || [];
    const names = [];
    if (path.length >= 2 && path[1]) names.push(path[1].name);
    else if (path.length === 1 && path[0]) names.push(path[0].name);
    return names.find((name) => coverage.some((item) => item.region === name)) || null;
  }

  async function navigateToAdcode(adcode, options = {}) {
    const entry = state.adminByAdcode.get(String(adcode));
    if (!entry) {
      showToast('这个区域暂时没有更细的边界数据');
      return;
    }
    if (entry.adcode === '100000_JD') {
      showToast('南海诸岛是我国固有领土，本图暂不提供下级边界');
      return;
    }
    const token = ++state.navToken;
    state.regionPath = entry.path;
    state.selectedAdcode = String(entry.adcode);
    state.autoProvince = null;
    state.autoRequestId += 1;
    closeDetail();
    renderBreadcrumb();
    renderRegionPanel();
    updateSpotList();
    updateStatus();
    refreshAdminStyles();

    if (options.fromSearch) switchTab('regions');
    if (window.innerWidth <= 980) closeSidebar();

    const loaded = await ensureProvinceLayers(entry.path[0]);
    if (!loaded || token !== state.navToken) return;
    refreshLayerVisibility();
    refreshAdminStyles();
    updateStatus();
    // 搜索城市名进来时人通常是想看这里的地点；只对市/省级（depth<=1）生效，搜索区县仍按行政边界定位
    if (options.fromSearch && entry.depth <= 1) {
      const coveredCity = poiCoveredCityForPath(entry.path);
      if (coveredCity) {
        focusPoiCity(coveredCity);
        return;
      }
    }
    fitAdminEntry(entry);
  }

  function fitAdminEntry(entry) {
    const layer = findAdminLayer(entry.adcode);
    if (layer && layer.getBounds) {
      const bounds = layer.getBounds();
      if (bounds.isValid()) {
        flyToBoundsOffset(bounds, {
          maxZoom: entry.depth === 0 ? 7 : entry.depth === 1 ? 10 : 12.5,
          duration: 1.05,
        });
        return;
      }
    }
    const center = entry.center;
    if (Array.isArray(center) && center.length === 2) {
      const zoom = entry.depth === 0 ? 6 : entry.depth === 1 ? 9 : 11.5;
      map.flyTo([center[1], center[0]], zoom, { duration: 1 });
    } else {
      showToast('当前视角已定位到该区域');
    }
  }

  function viewportInsets() {
    const desktop = map.getSize().x > 980;
    return desktop
      ? { left: 430, right: 66, top: 86, bottom: 64 }
      : { left: 12, right: 12, top: 100, bottom: 80 };
  }

  function flyToBoundsOffset(bounds, options = {}) {
    // Leaflet 的 fitBounds 不会为左右不对称的留白偏移中心，
    // 这里手动计算缩放与中心，让目标落在侧栏之外的可视区域中央。
    const size = map.getSize();
    const { left, right, top, bottom } = viewportInsets();
    const maxZoom = options.maxZoom ?? 18;
    const zoom = Math.min(map.getBoundsZoom(bounds, false, L.point(left + right, top + bottom)), maxZoom);
    const projectedCenter = map.project(bounds.getCenter(), zoom);
    const desired = L.point(left + (size.x - left - right) / 2, top + (size.y - top - bottom) / 2);
    const offset = desired.subtract(L.point(size.x / 2, size.y / 2));
    const newCenter = map.unproject(projectedCenter.subtract(offset), zoom);
    if (options.animate === false) map.setView(newCenter, zoom, { animate: false });
    else map.flyTo(newCenter, zoom, { duration: options.duration ?? 1.05 });
  }

  function fitCountry(animate = true) {
    flyToBoundsOffset(L.latLngBounds(CHINA_BOUNDS), { maxZoom: 5.2, animate, duration: 1.1 });
  }

  function resetToCountry() {
    state.navToken += 1;
    state.autoRequestId += 1;
    state.geoRequestId += 1;
    state.regionPath = [];
    state.selectedAdcode = null;
    state.autoProvince = null;
    clearProvinceLayers();
    closeDetail();
    renderBreadcrumb();
    renderRegionPanel();
    updateSpotList();
    updateStatus();
    refreshAdminStyles();
    refreshLayerVisibility();
    fitCountry(true);
  }

  function goBackRegion() {
    const path = state.regionPath;
    if (!path.length) return;
    if (path.length === 1) resetToCountry();
    else if (path.length === 2) navigateToAdcode(path[0].adcode);
    else navigateToAdcode(path[1].adcode);
  }

  function renderBreadcrumb() {
    if (!ui.breadcrumb) return;
    const path = state.regionPath;
    let html = `
      <button class="crumb-item ${path.length === 0 ? 'is-current' : ''}" type="button" data-crumb-home ${path.length === 0 ? 'aria-current="page"' : ''}>
        <svg class="icon"><use href="#i-compass"/></svg>全国
      </button>`;
    for (const node of path) {
      html += '<span class="crumb-sep">/</span>';
      const isCurrent = node === path[path.length - 1];
      html += `
        <button class="crumb-item ${isCurrent ? 'is-current' : ''}" type="button" data-crumb-adcode="${escapeAttr(node.adcode)}" ${isCurrent ? 'aria-current="page"' : ''}>
          ${escapeHTML(node.name)}
        </button>`;
    }
    ui.breadcrumb.innerHTML = html;
    ui.breadcrumb.scrollLeft = ui.breadcrumb.scrollWidth;
  }

  // 行政区面板里的兴趣点入口：当前省/市已收录 POI 时，给出数量与一键标注按钮
  function regionPoiCalloutHTML() {
    if (!state.poiVisible || !state.pois.length || !state.poiStats) return '';
    const path = state.regionPath;
    if (!path.length) return '';
    const coverage = state.poiStats.coverage || [];
    const names = new Set();
    if (path.length >= 2 && path[1]) names.add(path[1].name);
    names.add(path[path.length - 1].name);
    const cities = coverage.map((item) => item.region).filter((name) => names.has(name));
    if (!cities.length) return '';
    return cities.map((city) => {
      const list = state.pois.filter((poi) => poi.city === city);
      if (!list.length) return '';
      const order = ['hotel', 'sight', 'shopping', 'food', 'transport', 'other'];
      const counts = new Map();
      for (const poi of list) counts.set(poi.category, (counts.get(poi.category) || 0) + 1);
      const parts = order.filter((key) => counts.get(key)).map((key) => `${POI_CATEGORY[key].short} ${counts.get(key)}`);
      return `
        <div class="region-poi-callout">
          <div class="region-poi-head">
            <span class="region-poi-badge">兴趣点</span>
            <strong>${escapeHTML(city)}已收录 ${formatNumber(list.length)} 个有名称地点</strong>
          </div>
          <p class="region-poi-desc">${escapeHTML(parts.join(' · '))}</p>
          <button type="button" class="region-poi-btn" data-poi-focus-city="${escapeAttr(city)}">
            在地图上标出名称与类型
            <svg class="icon"><use href="#i-chevron-right"/></svg>
          </button>
        </div>`;
    }).join('');
  }

  function renderRegionPanel() {
    if (!ui.regionList) return;
    if (!state.admin) {
      ui.regionList.innerHTML = '<div class="empty-state"><p>行政区划数据正在装载…</p></div>';
      return;
    }

    const path = state.regionPath;
    let listing = [];
    let description = '';
    let countLabel = '';
    let scopeKind = '';

    if (!path.length) {
      listing = (state.admin.provinces || []).filter((province) => province.name && province.adcode !== '100000_JD');
      description = `${listing.length} 个省级行政区 · 选择一处，开始逐级下钻到市、区县。`;
      countLabel = `${listing.length} 个`;
    } else if (path.length === 1) {
      const province = path[0];
      listing = province.children || [];
      const municipality = MUNICIPALITIES.has(province.name);
      description = municipality
        ? `${province.name} · ${listing.length} 个区县 · 点击进入，地图会同步放大。`
        : `${province.name} · ${listing.length} 个市 / 州 · 点击进入区县。`;
      countLabel = `${listing.length} 个`;
      scopeKind = municipality ? '区县' : '市 / 州';
    } else if (path.length === 2) {
      const node = path[1];
      if ((node.children || []).length) {
        listing = node.children;
        description = `${node.name} · ${listing.length} 个区县 · 点击继续下钻。`;
        countLabel = `${listing.length} 个`;
        scopeKind = '区县';
      } else {
        listing = path[0].children || [];
        description = `${node.name} 已选 · 这里没有更下一级边界，可点击相邻区域切换。`;
        countLabel = `${listing.length} 个`;
        scopeKind = MUNICIPALITIES.has(path[0].name) ? '区县' : '下级';
      }
    } else {
      const city = path[1];
      listing = city.children || [];
      description = `${city.name} · ${listing.length} 个区县 · 当前：${path[2].name}。`;
      countLabel = `${listing.length} 个`;
      scopeKind = '区县';
    }

    const activeAdcode = path.length ? String(path[path.length - 1].adcode) : null;
    const poiCallout = regionPoiCalloutHTML();
    ui.regionCrumb.textContent = path.length ? path.map((node) => node.name).join(' / ') : '全国';
    ui.regionDesc.textContent = description;
    ui.regionCount.textContent = countLabel;
    ui.regionBack.hidden = path.length === 0;

    if (!listing.length) {
      ui.regionList.innerHTML = poiCallout + `
        <div class="empty-state">
          <div class="empty-glyph">界</div>
          <h3>边界数据暂未覆盖</h3>
          <p>这里暂时没有更细的行政边界，<br/>但地点标记与讨论仍然可以正常使用。</p>
        </div>`;
      return;
    }

    const isProvinceListing = path.length === 0;
    ui.regionList.innerHTML = poiCallout + listing.map((node) => {
      const active = String(node.adcode) === activeAdcode ? 'is-active' : '';
      const municipality = MUNICIPALITIES.has(node.name);
      const municipalityBadge = isProvinceListing && municipality ? '<span class="region-municipality">直辖</span>' : '';
      let small;
      if (isProvinceListing) {
        small = `${(node.children || []).length} 个下级`;
      } else if ((node.children || []).length) {
        small = `${node.children.length} 个区县`;
      } else {
        small = scopeKind || (node.level === 'city' ? '市 / 州' : '区县');
      }
      return `
        <button class="region-chip ${active}" type="button" data-region-adcode="${escapeAttr(node.adcode)}" aria-label="进入${escapeAttr(node.name)}">
          <strong>${escapeHTML(node.name)}${municipalityBadge}</strong>
          <small>${escapeHTML(small)}</small>
          <span class="region-arrow"><svg class="icon"><use href="#i-chevron-right"/></svg></span>
        </button>`;
    }).join('');
  }

  /* ------------------------------------------------------------------ */
  /* 地图交互与视野                                                      */
  /* ------------------------------------------------------------------ */

  function handleMapZoom() {
    updateMapZoomClass();
    const showAll = map.getZoom() >= 5;
    if (state.markersShowAll !== showAll) {
      state.markersShowAll = showAll;
      renderMarkers();
    }
    refreshLayerVisibility();
    updateStatus();
    scheduleAutoLoad();
    schedulePoiRender();
  }

  function handleMapMove() {
    updateStatus();
    scheduleAutoLoad();
    schedulePoiRender();
  }

  function handleMapClick() {
    if (state.picking) return;
    hideSearchResults();
    closeLayerPanel();
  }

  function updateMapZoomClass() {
    if (!map) return;
    const zoom = map.getZoom();
    ui.map.classList.toggle('map--far', zoom < 5.5);
    ui.map.classList.toggle('map--paper', zoom < 4.6);
  }

  function updateStatus() {
    if (!map || !ui.statusRegion) return;
    const zoom = map.getZoom();
    const path = state.regionPath;
    const last = path[path.length - 1];
    let name = '全国视野';
    let level = '省级';
    let hint = '点击省份进入下一级 · 滚轮可缩放';

    if (last) {
      name = last.name;
      if (path.length === 1) {
        level = MUNICIPALITIES.has(path[0].name) ? '区县' : '省级';
        hint = `已进入${path[0].name} · 点击边界继续下钻`;
      } else if (path.length === 2) {
        level = path[1].municipality ? '区县' : '市级';
        hint = `${last.name} · 继续放大可查看区县与道路`;
      } else {
        level = '县级';
        hint = `${last.name} · 继续放大进入道路级`;
      }
      if (zoom >= 13) hint = `${last.name} · 已进入道路与街道细节`;
      else if (zoom >= 7.8 && path.length < 3) hint = `${last.name} · 县级边界已显示，继续放大看道路`;
    } else if (state.autoProvince) {
      const autoEntry = state.adminByAdcode.get(String(state.autoProvince));
      name = autoEntry?.name || '当前视野';
      level = zoom >= 7.8 ? '县级' : '市级';
      hint = zoom >= 7.8 ? '县级边界已自动显示 · 继续放大看道路' : '市级边界已自动显示 · 点击城市下钻';
    } else if (zoom >= 13) {
      level = '道路级';
      hint = '已进入道路级 · 街道与路名随底图显示';
    } else if (zoom >= 7.8) {
      level = '县级';
      hint = '放大到县级视野 · 滚轮继续查看道路';
    } else if (zoom >= 5.4) {
      level = '市级';
      hint = '市级边界已显示 · 点击城市进入区县';
    } else {
      hint = '点击省份进入下一级 · 放大显示全部地点';
    }

    if (state.poiLoadError) {
      hint += ' · 兴趣点数据未加载，可在图层面板重试';
    } else if (!state.poiVisible) {
      hint += ' · 兴趣点图层已关闭（图层 → 显示兴趣点）';
    } else if (state.visiblePoiCount) {
      hint += ` · 周边 ${formatNumber(state.visiblePoiCount)} 个兴趣点`;
      if (state.labelPoiCount) hint += `，已标出 ${formatNumber(state.labelPoiCount)} 个名称`;
      else if (zoom < POI_LABEL_ZOOM) hint += '，继续放大看名称与类型';
    } else if (state.pois.length && zoom < POI_MIN_ZOOM) {
      hint += ' · 放大地图看兴趣点';
    } else if (state.pois.length && zoom >= POI_MIN_ZOOM) {
      hint += state.poiCategories.size ? ' · 当前视野没有已选类别的兴趣点' : ' · 未勾选任何兴趣点类别';
    }
    ui.statusRegion.textContent = name;
    ui.statusLevel.textContent = zoom >= 13 ? '道路级' : level;
    ui.statusHint.textContent = hint;
  }

  const scheduleAutoLoad = debounce(() => { autoLoadForViewport(); }, 320);

  async function autoLoadForViewport() {
    if (!map || state.picking || state.regionPath.length) return;
    const zoom = map.getZoom();
    if (zoom < 5.6) {
      if (state.autoProvince) clearAutoLayers();
      return;
    }
    const center = map.getCenter();
    const feature = state.provinceFeatures.find((item) => pointInFeature(center.lng, center.lat, item.geometry));
    if (!feature) {
      if (state.autoProvince) clearAutoLayers();
      return;
    }
    const adcode = String(feature.properties.adcode);
    if (adcode === '100000_JD') return;
    if (state.autoProvince === adcode) {
      refreshLayerVisibility();
      return;
    }
    const entry = state.adminByAdcode.get(adcode);
    if (!entry) return;
    const requestId = ++state.autoRequestId;
    const loaded = await ensureProvinceLayers(entry.path[0]);
    if (!loaded || requestId !== state.autoRequestId || state.regionPath.length) return;
    state.autoProvince = adcode;
    state.selectedAdcode = null;
    refreshAdminStyles();
    refreshLayerVisibility();
    updateStatus();
  }

  function clearAutoLayers() {
    state.autoProvince = null;
    state.autoRequestId += 1;
    state.geoRequestId += 1;
    removeLayerFromMap(cityLayer);
    removeLayerFromMap(countyLayer);
    cityLayer = null;
    countyLayer = null;
    state.geoProvince = null;
    refreshAdminStyles();
    refreshLayerVisibility();
    updateStatus();
  }

  function pointInRing(lng, lat, ring) {
    let inside = false;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i, i += 1) {
      const xi = ring[i][0];
      const yi = ring[i][1];
      const xj = ring[j][0];
      const yj = ring[j][1];
      const intersects = ((yi > lat) !== (yj > lat)) &&
        (lng < ((xj - xi) * (lat - yi)) / ((yj - yi) || Number.EPSILON) + xi);
      if (intersects) inside = !inside;
    }
    return inside;
  }

  function pointInPolygon(lng, lat, polygon) {
    if (!polygon.length) return false;
    if (!pointInRing(lng, lat, polygon[0])) return false;
    for (let i = 1; i < polygon.length; i += 1) {
      if (pointInRing(lng, lat, polygon[i])) return false;
    }
    return true;
  }

  function pointInFeature(lng, lat, geometry) {
    if (!geometry) return false;
    if (geometry.type === 'Polygon') return pointInPolygon(lng, lat, geometry.coordinates);
    if (geometry.type === 'MultiPolygon') {
      return geometry.coordinates.some((polygon) => pointInPolygon(lng, lat, polygon));
    }
    return false;
  }

  /* ------------------------------------------------------------------ */
  /* 地点标记与列表                                                      */
  /* ------------------------------------------------------------------ */

  function getRegionContext(path = state.regionPath) {
    if (!path.length) return { province: null, city: null, county: null };
    const province = path[0];
    let city = null;
    let county = null;
    if (path.length === 2) {
      const node = path[1];
      if (node.municipality) county = node.name;
      else if (node.level === 'city') city = node.name;
      else county = node.name;
    } else if (path.length >= 3) {
      city = path[1].name;
      county = path[2].name;
    }
    return { province: province.name, city, county };
  }

  function spotMatchesRegion(spot, context = getRegionContext()) {
    if (context.province && spot.province !== context.province) return false;
    if (context.city && spot.city !== context.city) return false;
    if (context.county && spot.county !== context.county) return false;
    return true;
  }

  function updateSpotList() {
    if (!ui.spotList) return;
    if (!state.spots.length) {
      ui.spotList.innerHTML = '<div class="empty-state"><div class="empty-glyph">味</div><h3>正在装载目的地…</h3><p>如果长时间没有出现，请确认本地服务已启动。</p></div>';
      ui.spotCount.textContent = '0 个地点';
      return;
    }
    const path = state.regionPath;
    const context = getRegionContext();
    const inRegion = state.spots.filter((spot) => spotMatchesRegion(spot, context));
    const filtered = inRegion.filter((spot) => state.categories.has(spot.category));
    const sorted = filtered.slice().sort((a, b) => {
      if (Boolean(b.featured) !== Boolean(a.featured)) return Number(b.featured) - Number(a.featured);
      return (b.likes || 0) - (a.likes || 0);
    });

    ui.spotCount.innerHTML = `<strong>${sorted.length}</strong> 个地点`;
    if (ui.tabSpotCount) ui.tabSpotCount.textContent = state.spots.length;
    ui.exploreEyebrow.textContent = path.length ? 'LOCAL PICKS · 在地清单' : "EDITOR'S PICKS · 编辑精选";
    ui.exploreTitle.textContent = path.length ? `${path[path.length - 1].name}的清单` : '值得专程去';

    if (!sorted.length) {
      const categoryLimited = inRegion.length > 0;
      ui.spotList.innerHTML = `
        <div class="empty-state">
          <div class="empty-glyph">${categoryLimited ? '味' : '启'}</div>
          <h3>${categoryLimited ? '这个类型还没有推荐' : '这里还没有人标记'}</h3>
          <p>${categoryLimited ? '换个类型看看，或者把你心里的那家店加进来。' : '成为第一个在这里留下坐标的旅行者，<br/>让后来的人有迹可循。'}</p>
          <button class="button-primary" type="button" data-action="add-here">标记这里<svg class="icon"><use href="#i-plus"/></svg></button>
        </div>`;
      return;
    }

    ui.spotList.innerHTML = sorted.map((spot) => spotCardHTML(spot)).join('');
    markActiveSpotCard(false);
    syncTripUI();
  }

  function markActiveSpotCard(scroll = false) {
    const cards = $$('.spot-card', ui.spotList);
    let activeCard = null;
    for (const card of cards) {
      const active = Boolean(state.currentSpotId) && card.dataset.spotId === state.currentSpotId;
      card.classList.toggle('is-active', active);
      if (active) activeCard = card;
    }
    if (activeCard && scroll) activeCard.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }

  function spotCardHTML(spot) {
    const category = categoryOf(spot);
    const tag = Array.isArray(spot.tags) && spot.tags.length ? spot.tags[0] : '';
    const inTrip = state.trip.ids.includes(spot.id);
    return `
      <div class="spot-card ${spot.featured ? 'is-featured' : ''} ${inTrip ? 'is-in-trip' : ''}" role="button" tabindex="0" style="--cat:${category.color}" data-spot-id="${escapeAttr(spot.id)}" aria-label="查看${escapeAttr(spot.name)}">
        <div class="spot-thumb">
          <span class="spot-thumb-glyph">${category.glyph}</span>
          <span class="spot-thumb-label">${category.short}</span>
          <button class="spot-thumb-add ${inTrip ? 'is-added' : ''}" type="button" data-add-trip="${escapeAttr(spot.id)}" aria-label="${inTrip ? '从行程移除' : '加入行程'}${escapeAttr(spot.name)}" title="${inTrip ? '从行程移除' : '加入行程'}">
            <svg class="icon"><use href="#i-${inTrip ? 'check' : 'plus'}"/></svg>
          </button>
        </div>
        <div class="spot-body">
          <div class="spot-topline">
            <span class="spot-cat">${category.label}</span>
            <span class="spot-likes"><svg class="icon"><use href="#i-heart"/></svg>${formatCompact(spot.likes)}</span>
          </div>
          <h3 class="spot-name">${escapeHTML(spot.name)}</h3>
          <div class="spot-region"><svg class="icon"><use href="#i-pin"/></svg>${escapeHTML(regionLabel(spot))}</div>
          <p class="spot-summary">${escapeHTML(spot.summary)}</p>
          <div class="spot-bottomline">
            ${spot.featured ? '<span class="spot-featured"><svg class="icon"><use href="#i-sparkle"/></svg>编辑精选</span>' : ''}
            ${spot.commentCount ? `<span class="spot-comments"><svg class="icon"><use href="#i-message"/></svg>${spot.commentCount} 条讨论</span>` : ''}
            ${tag ? `<span class="spot-tag-inline">${escapeHTML(tag)}</span>` : ''}
          </div>
        </div>
      </div>`;
  }

  function renderMarkers() {
    if (!map) return;
    if (markersLayer) {
      map.removeLayer(markersLayer);
      markersLayer = null;
    }
    markersById.clear();
    const showAll = map.getZoom() >= 5;
    state.markersShowAll = showAll;
    const tripIds = new Set(state.trip.ids);
    const categorySpots = state.spots.filter((spot) => state.categories.has(spot.category) || tripIds.has(spot.id));
    const lowZoomLimit = window.innerWidth <= 980 ? 8 : 12;
    let visibleSpots;
    if (showAll) {
      visibleSpots = categorySpots;
    } else {
      const featured = categorySpots
        .filter((spot) => spot.featured && !tripIds.has(spot.id))
        .sort((a, b) => (b.likes || 0) - (a.likes || 0))
        .slice(0, lowZoomLimit);
      const inTrip = categorySpots.filter((spot) => tripIds.has(spot.id));
      const visibleIds = new Set([...featured, ...inTrip].map((spot) => spot.id));
      visibleSpots = categorySpots.filter((spot) => visibleIds.has(spot.id));
    }
    markersLayer = L.layerGroup();
    for (const spot of visibleSpots) {
      const category = categoryOf(spot);
      const selected = state.currentSpotId === spot.id;
      const inTrip = tripIds.has(spot.id);
      const icon = L.divIcon({
        className: 'spot-marker-wrap',
        html: `<div class="spot-marker ${selected ? 'is-selected' : ''} ${spot.featured ? 'is-featured' : ''} ${inTrip ? 'is-in-trip' : ''}" style="--pin:${category.color}">
          <span class="pin-pulse"></span>
          <div class="spot-pin"><span>${category.glyph}</span></div>
        </div>`,
        iconSize: [38, 44],
        iconAnchor: [19, 41],
        tooltipAnchor: [0, -36],
      });
      const marker = L.marker([spot.lat, spot.lng], {
        icon,
        riseOnHover: true,
        keyboard: true,
        title: spot.name,
        alt: spot.name,
      });
      marker.bindTooltip(`<strong>${escapeHTML(spot.name)}</strong><small>${escapeHTML(regionLabel(spot))}</small>`, {
        className: 'spot-tooltip',
        direction: 'top',
        offset: [0, -34],
        opacity: 1,
      });
      marker.on('click', (event) => {
        if (state.picking) return;
        L.DomEvent.stopPropagation(event);
        openSpot(spot.id);
      });
      marker.addTo(markersLayer);
      markersById.set(spot.id, marker);
    }
    if (visibleSpots.length) markersLayer.addTo(map);
    setSelectedMarker(state.currentSpotId);
  }

  function setSelectedMarker(spotId) {
    markersById.forEach((marker, id) => {
      const element = marker.getElement();
      if (!element) return;
      const inner = element.querySelector('.spot-marker');
      if (!inner) return;
      const isSelected = id === spotId;
      inner.classList.toggle('is-selected', isSelected);
      marker.setZIndexOffset(isSelected ? 1000 : 0);
    });
  }

  /* ------------------------------------------------------------------ */
  /* 筛选                                                                */
  /* ------------------------------------------------------------------ */

  function applyCategories() {
    syncCategoryUI();
    renderMarkers();
    updateSpotList();
  }

  function syncCategoryUI() {
    const allActive = state.categories.size === ALL_CATEGORIES.length;
    ui.filterChips.forEach((chip) => {
      const category = chip.dataset.category;
      const active = category === 'all' ? allActive : (state.categories.size === 1 && state.categories.has(category));
      chip.classList.toggle('is-active', active);
    });
    ui.legendItems.forEach((item) => {
      item.classList.toggle('is-off', !state.categories.has(item.dataset.category));
    });
    $$('.category-check', ui.layerCategories).forEach((label) => {
      const input = label.querySelector('input');
      if (input) input.checked = state.categories.has(label.dataset.category);
    });
  }

  function setOnlyCategory(category) {
    state.categories = category === 'all' ? new Set(ALL_CATEGORIES) : new Set([category]);
    applyCategories();
  }

  function toggleCategory(category) {
    if (state.categories.has(category)) state.categories.delete(category);
    else state.categories.add(category);
    applyCategories();
  }

  function setBasemap(kind) {
    if (!map || kind === state.basemap) return;
    if (kind === 'satellite') {
      if (map.hasLayer(standardLayer)) map.removeLayer(standardLayer);
      satelliteLayer.addTo(map);
      document.body.classList.add('is-satellite');
      showToast('已切换为卫星影像 · 路网标注会减少', 2200);
    } else {
      if (map.hasLayer(satelliteLayer)) map.removeLayer(satelliteLayer);
      standardLayer.addTo(map);
      document.body.classList.remove('is-satellite');
      showToast('已切换为标准路网 · 放大可查看街道名', 2200);
    }
    state.basemap = kind;
  }

  /* ------------------------------------------------------------------ */
  /* 搜索                                                                */
  /* ------------------------------------------------------------------ */

  function queryTokens(query) {
    return query.toLowerCase().split(/\s+/).map((token) => token.trim()).filter(Boolean);
  }

  function matchScore(name, haystack, tokens, query) {
    if (!tokens.every((token) => haystack.includes(token))) return Infinity;
    const lowerName = name.toLowerCase();
    if (lowerName === query) return 0;
    if (lowerName.startsWith(query)) return 1;
    if (lowerName.includes(query)) return 2;
    return 3;
  }

  function performSearch(query) {
    const normalized = query.trim().toLowerCase();
    if (!normalized) {
      hideSearchResults();
      return;
    }
    const tokens = queryTokens(normalized);

    const spotMatches = state.spots
      .map((spot) => {
        const haystack = `${spot.name} ${spot.province} ${spot.city} ${spot.county} ${spot.address} ${spot.summary} ${(spot.tags || []).join(' ')}`.toLowerCase();
        return { spot, score: matchScore(spot.name, haystack, tokens, normalized) };
      })
      .filter((item) => Number.isFinite(item.score))
      .sort((a, b) => a.score - b.score || (b.spot.likes || 0) - (a.spot.likes || 0))
      .slice(0, 6);

    const poiMatches = state.pois
      .map((poi) => {
        const category = POI_CATEGORY[poi.category] || POI_CATEGORY.other;
        const haystack = `${poi.name} ${poi.province} ${poi.city} ${category.label} ${poi.fclass}`.toLowerCase();
        return { poi, score: matchScore(poi.name, haystack, tokens, normalized) };
      })
      .filter((item) => Number.isFinite(item.score))
      .sort((a, b) => a.score - b.score || a.poi.name.length - b.poi.name.length)
      .slice(0, 6);

    const regionMatches = state.searchRegions
      .map((region) => {
        const haystack = `${region.name} ${region.pathLabel} ${region.adcode}`.toLowerCase();
        return { region, score: matchScore(region.name, haystack, tokens, normalized) };
      })
      .filter((item) => Number.isFinite(item.score))
      .sort((a, b) => a.score - b.score || a.region.depth - b.region.depth || a.region.name.length - b.region.name.length)
      .slice(0, 8);

    const items = [];
    let html = '';
    if (spotMatches.length) {
      html += '<div class="search-group-label">目的地</div>';
      for (const { spot } of spotMatches) {
        const category = categoryOf(spot);
        const item = { type: 'spot', id: spot.id };
        items.push(item);
        html += `
          <button class="search-result" type="button" data-search-type="spot" data-search-id="${escapeAttr(spot.id)}">
            <span class="search-result-icon ${spot.category}">${category.glyph}</span>
            <span class="search-result-text"><strong>${escapeHTML(spot.name)}</strong><small>${escapeHTML(regionLabel(spot))} · ${category.label}</small></span>
            <span class="search-result-go"><svg class="icon"><use href="#i-chevron-right"/></svg></span>
          </button>`;
      }
    }
    if (poiMatches.length) {
      html += '<div class="search-group-label">兴趣点</div>';
      for (const { poi } of poiMatches) {
        const category = POI_CATEGORY[poi.category] || POI_CATEGORY.other;
        items.push({ type: 'poi', id: poi.id });
        html += `
          <button class="search-result" type="button" data-search-type="poi" data-search-id="${escapeAttr(poi.id)}">
            <span class="search-result-icon poi-${poi.category}">${category.glyph}</span>
            <span class="search-result-text"><strong>${escapeHTML(poi.name)}</strong><small>${escapeHTML(poiRegionLabel(poi))} · ${category.label}</small></span>
            <span class="search-result-add" role="button" tabindex="0" data-poi-search-trip="${escapeAttr(poi.id)}" aria-label="将${escapeAttr(poi.name)}加入行程" title="加入行程">+</span>
            <span class="search-result-go"><svg class="icon"><use href="#i-chevron-right"/></svg></span>
          </button>`;
      }
    }
    if (regionMatches.length) {
      html += '<div class="search-group-label">行政区划</div>';
      for (const { region } of regionMatches) {
        const badge = region.depth === 0 ? '省' : region.depth === 1 ? '市' : '县';
        items.push({ type: 'region', adcode: region.adcode });
        html += `
          <button class="search-result" type="button" data-search-type="region" data-search-id="${escapeAttr(region.adcode)}">
            <span class="search-result-icon">${badge}</span>
            <span class="search-result-text"><strong>${escapeHTML(region.name)}</strong><small>${escapeHTML(region.pathLabel)}</small></span>
            <span class="search-result-go"><svg class="icon"><use href="#i-chevron-right"/></svg></span>
          </button>`;
      }
    }
    if (!items.length) {
      html = `<div class="search-empty">没有找到“${escapeHTML(query)}”<br/><span>试试省份、城市、区县或地点名</span></div>`;
    }
    state.searchItems = items;
    state.searchActive = items.length ? 0 : -1;
    ui.searchResults.innerHTML = html;
    ui.searchResults.hidden = false;
    ui.searchInput.setAttribute('aria-expanded', 'true');
    markSearchActive();
  }

  function markSearchActive() {
    const results = $$('.search-result', ui.searchResults);
    results.forEach((result, index) => {
      const active = index === state.searchActive;
      result.classList.toggle('is-active', active);
      if (active) result.scrollIntoView({ block: 'nearest' });
    });
  }

  function moveSearchActive(direction) {
    if (!state.searchItems.length) return;
    state.searchActive = (state.searchActive + direction + state.searchItems.length) % state.searchItems.length;
    markSearchActive();
  }

  function hideSearchResults() {
    if (!ui.searchResults) return;
    ui.searchResults.hidden = true;
    ui.searchInput?.setAttribute('aria-expanded', 'false');
  }

  function clearSearch() {
    if (!ui.searchInput) return;
    ui.searchInput.value = '';
    ui.searchClear.hidden = true;
    hideSearchResults();
    state.searchItems = [];
    state.searchActive = -1;
  }

  function openSearchItem(item) {
    if (!item) return;
    if (item.type === 'spot') openSpot(item.id);
    else if (item.type === 'region') navigateToAdcode(item.adcode, { fromSearch: true });
    else if (item.type === 'poi') focusPoi(item.id);
  }

  /* ------------------------------------------------------------------ */
  /* 地点详情                                                            */
  /* ------------------------------------------------------------------ */

  async function openSpot(id, options = {}) {
    if (!id) return;
    const token = ++state.detailToken;
    state.currentSpotId = id;
    state.currentComments = [];
    state.replyTo = null;
    state.commentTemplate = 'free';
    state.commentPhotos = [];
    ui.detailPanel.hidden = false;
    ui.mapUi.classList.add('detail-open');
    ui.detailContent.innerHTML = detailLoadingHTML();
    ui.detailContent.scrollTop = 0;
    updateURLSpot(id);
    setSelectedMarker(id);
    markActiveSpotCard(false);
    if (window.innerWidth <= 980) closeSidebar();

    try {
      const data = await api(`/api/spots/${encodeURIComponent(id)}?clientId=${encodeURIComponent(state.clientId)}`);
      if (token !== state.detailToken) return;
      state.currentSpot = data.spot;
      state.currentComments = data.comments || [];
      state.spotById.set(data.spot.id, data.spot);
      const index = state.spots.findIndex((spot) => spot.id === data.spot.id);
      if (index >= 0) state.spots[index] = { ...state.spots[index], ...data.spot };
      renderDetail(data.spot, state.currentComments);
      setSelectedMarker(id);
      if (options.fly !== false) flyToSpot(data.spot);
    } catch (error) {
      if (token !== state.detailToken) return;
      ui.detailContent.innerHTML = detailErrorHTML(error.message);
      showToast(error.message);
    }
  }

  function detailLoadingHTML() {
    return `
      <div class="detail-loading">
        <div class="detail-skeleton-cover"></div>
        <button class="cover-button" type="button" data-action="close" aria-label="关闭" style="position:absolute;top:16px;right:16px;z-index:5;background:rgba(20,33,26,.25)">
          <svg class="icon"><use href="#i-close"/></svg>
        </button>
        <div class="detail-skeleton-line w40"></div>
        <div class="detail-skeleton-line w85"></div>
        <div class="detail-skeleton-line w60"></div>
        <div class="detail-skeleton-line w85"></div>
      </div>`;
  }

  function detailErrorHTML(message) {
    return `
      <div class="detail-loading">
        <button class="icon-button" type="button" data-action="close" aria-label="关闭" style="position:absolute;top:14px;right:14px">
          <svg class="icon"><use href="#i-close"/></svg>
        </button>
        <div class="empty-state" style="margin-top:24px">
          <div class="empty-glyph">!</div>
          <h3>地点暂时无法打开</h3>
          <p>${escapeHTML(message)}</p>
          <button class="button-primary" type="button" data-action="close">关闭</button>
        </div>
      </div>`;
  }

  function flyToSpot(spot) {
    if (!map || !Number.isFinite(spot.lat) || !Number.isFinite(spot.lng)) return;
    const zoom = Math.min(Math.max(map.getZoom(), 12.2), 14.5);
    map.flyTo([spot.lat, spot.lng], zoom, { duration: 1.1 });
  }

  function closeDetail() {
    state.detailToken += 1;
    state.currentSpotId = null;
    state.currentSpot = null;
    state.currentComments = [];
    state.replyTo = null;
    if (!ui.detailPanel) return;
    ui.detailPanel.hidden = true;
    ui.mapUi.classList.remove('detail-open');
    setSelectedMarker(null);
    markActiveSpotCard(false);
    updateURLSpot(null);
  }

  function updateURLSpot(id) {
    try {
      const url = new URL(window.location.href);
      if (id) url.searchParams.set('spot', id);
      else url.searchParams.delete('spot');
      url.searchParams.delete('clientId');
      window.history.replaceState({}, '', url.toString());
    } catch { /* 忽略 file:// 等场景 */ }
  }

  function detailActionButtons(spot) {
    const amapUrl = `https://uri.amap.com/marker?position=${encodeURIComponent(`${Number(spot.lng).toFixed(6)},${Number(spot.lat).toFixed(6)}`)}&name=${encodeURIComponent(spot.name)}&src=shiwei-shanhe&coordinate=gaode&callnative=0`;
    const inTrip = state.trip.ids.includes(spot.id);
    return `
      <button class="like-button ${spot.liked ? 'is-liked' : ''}" type="button" data-action="like-spot">
        <svg class="icon"><use href="#i-heart"/></svg>
        <span class="like-label">${spot.liked ? '已想去' : '想去'}</span>
        <span class="like-count">${formatCompact(spot.likes)}</span>
      </button>
      <button class="detail-action icon-only" type="button" data-action="share" aria-label="复制分享链接" title="复制分享链接">
        <svg class="icon"><use href="#i-share"/></svg>
      </button>
      <button class="detail-action ${inTrip ? 'is-added' : ''}" type="button" data-action="trip" title="${inTrip ? '从一日行程移除' : '加入一日行程'}">
        <svg class="icon"><use href="#i-${inTrip ? 'check' : 'route'}"/></svg>${inTrip ? '已加入' : '加入行程'}
      </button>
      <button class="detail-action" type="button" data-action="amap" title="在高德详图中查看路网">
        <svg class="icon"><use href="#i-map"/></svg>详图
      </button>
      <button class="detail-action" type="button" data-action="discuss" title="写一条讨论">
        <svg class="icon"><use href="#i-message"/></svg>讨论
      </button>
      <a class="detail-action nav" href="${escapeAttr(amapUrl)}" target="_blank" rel="noopener noreferrer">
        高德导航<svg class="icon"><use href="#i-arrow-up-right"/></svg>
      </a>`;
  }

  function renderDetail(spot, comments) {
    const category = categoryOf(spot);
    ui.detailPanel.style.setProperty('--cat', category.color);
    const highlights = Array.isArray(spot.highlights) ? spot.highlights.filter(Boolean) : [];
    const foods = Array.isArray(spot.foods) ? spot.foods.filter(Boolean) : [];
    const tags = Array.isArray(spot.tags) ? spot.tags.filter(Boolean) : [];
    const infoItems = [];
    if (spot.bestTime) infoItems.push(['最佳时节', spot.bestTime]);
    if (spot.duration) infoItems.push(['建议停留', spot.duration]);
    const address = spot.address || regionLabel(spot);

    ui.detailContent.innerHTML = `
      <div class="detail-cover" style="--cat:${category.color}">
        <div class="cover-glyph">${category.glyph}</div>
        <div class="cover-top">
          <span class="cover-cat"><span class="dot"></span>${category.label}</span>
          <div class="cover-actions">
            <button class="cover-button" type="button" data-action="share" aria-label="分享" title="分享这个地点">
              <svg class="icon"><use href="#i-share"/></svg>
            </button>
            <button class="cover-button" type="button" data-action="close" aria-label="关闭详情" title="关闭">
              <svg class="icon"><use href="#i-close"/></svg>
            </button>
          </div>
        </div>
        <div class="cover-bottom">
          <div class="cover-kicker">${category.en} · ${escapeHTML(spot.province || 'CHINA')}</div>
          <h2 class="cover-title">${escapeHTML(spot.name)}</h2>
          <div class="cover-region"><svg class="icon"><use href="#i-pin"/></svg>${escapeHTML(regionLabel(spot))}</div>
        </div>
      </div>
      <div class="detail-body">
        <div class="detail-actions">${detailActionButtons(spot)}</div>
        <p class="detail-address"><svg class="icon"><use href="#i-pin"/></svg><span>${escapeHTML(address)}</span></p>

        <section class="detail-section">
          <p class="section-kicker">WHY IT MATTERS</p>
          <h3>为什么值得</h3>
          <p class="why-text">${escapeHTML(spot.summary)}</p>
        </section>

        ${highlights.length ? `
          <section class="detail-section">
            <p class="section-kicker">MUST DO</p>
            <h3>一定要体验</h3>
            <ol class="highlight-list">
              ${highlights.map((item, index) => `
                <li class="highlight-item">
                  <span class="highlight-number">${String(index + 1).padStart(2, '0')}</span>
                  <span class="highlight-text">${escapeHTML(item)}</span>
                </li>`).join('')}
            </ol>
          </section>` : ''}

        ${foods.length ? `
          <section class="detail-section">
            <p class="section-kicker">MUST TASTE</p>
            <h3>别错过这些味道</h3>
            <div class="food-chips">
              ${foods.map((food) => `<span class="food-chip"><svg class="icon"><use href="#i-utensils"/></svg>${escapeHTML(food)}</span>`).join('')}
            </div>
          </section>` : ''}

        ${infoItems.length ? `
          <section class="detail-section">
            <p class="section-kicker">PLAN AHEAD</p>
            <h3>出发前知道</h3>
            <div class="info-grid">
              ${infoItems.map(([label, value]) => `<div class="info-cell"><span>${escapeHTML(label)}</span><strong>${escapeHTML(value)}</strong></div>`).join('')}
            </div>
          </section>` : ''}

        ${spot.tips ? `
          <section class="detail-section">
            <div class="tips-box"><svg class="icon"><use href="#i-info"/></svg><span>${escapeHTML(spot.tips)}</span></div>
          </section>` : ''}

        ${tags.length ? `<div class="tag-row">${tags.map((tag) => `<span class="tag">#${escapeHTML(tag)}</span>`).join('')}</div>` : ''}
        ${spot.source === 'community' ? `<div class="community-badge"><svg class="icon"><use href="#i-sparkle"/></svg>由旅行者 ${escapeHTML(spot.author || '匿名')} 标记</div>` : ''}

        <section class="discussion">
          <div class="discussion-head">
            <div><p class="section-kicker">TRAVELERS' NOTES</p><h3>旅行者讨论</h3></div>
            <span class="discussion-count" id="discussion-count">${state.currentComments.length} 条讨论</span>
          </div>
          ${commentFormHTML()}
          <div class="comments" id="comments-list">${commentsHTML(state.currentComments)}</div>
        </section>
      </div>`;
  }

  function commentFormHTML() {
    const nickname = state.nickname || '';
    const selected = COMMENT_TEMPLATE_META[state.commentTemplate];
    const templates = [
      ['free', '自由讨论', 'i-message'],
      ...Object.entries(COMMENT_TEMPLATE_META).map(([id, meta]) => [id, meta.label, meta.icon]),
    ];
    const defaultPlaceholders = {
      location: '例如：宽窄巷子旁的小店 / 某个入口',
      playTime: '例如：10:00–12:00 / 2 小时',
      weather: '例如：晴天、雨后、秋天',
      foodShops: '店名、必点、人均或位置',
    };
    const placeholders = { ...defaultPlaceholders, ...(selected?.placeholders || {}) };
    return `
      <form class="comment-form" id="comment-form">
        <div class="comment-form-row">
          <div class="avatar" style="--avatar:${avatarColor(nickname || '旅')}">${avatarInitial(nickname || '旅')}</div>
          <input class="nickname-input" id="comment-author" name="author" maxlength="20" value="${escapeAttr(nickname)}" placeholder="你的昵称（选填）" aria-label="你的昵称" />
          <span class="comment-tip">无需登录</span>
        </div>
        <div class="reply-bar" id="reply-bar" hidden>
          <span>回复 <strong id="reply-target"></strong></span>
          <button type="button" data-action="cancel-reply" aria-label="取消回复">取消</button>
        </div>
        <div class="comment-extras" id="comment-extras">
          <div class="comment-template-block">
            <div class="comment-template-head">
              <span>选个讨论模板</span>
              <small>选填 · 所有补充项都可跳过</small>
            </div>
            <div class="comment-template-chips" role="group" aria-label="讨论模板">
              ${templates.map(([id, label, icon]) => `
                <button class="template-chip ${state.commentTemplate === id ? 'is-active' : ''}" type="button" data-comment-template="${id}" aria-pressed="${state.commentTemplate === id}">
                  <svg class="icon"><use href="#${icon}"/></svg>${label}
                </button>`).join('')}
            </div>
            <p class="comment-template-hint" id="comment-template-hint">${selected ? escapeHTML(selected.hint) : '自由讨论：不套模板也可以直接写，下面的补充信息完全选填。'}</p>
          </div>
          <details class="comment-extra" id="comment-extra" ${selected ? 'open' : ''}>
            <summary>补充地点 / 时间 / 天气 / 美食 <span>选填</span><svg class="icon"><use href="#i-chevron-down"/></svg></summary>
            <div class="comment-extra-grid">
              <label class="comment-field"><span><svg class="icon"><use href="#i-pin"/></svg>地点</span><input id="comment-location" maxlength="80" placeholder="${escapeAttr(placeholders.location)}" /></label>
              <label class="comment-field"><span><svg class="icon"><use href="#i-clock"/></svg>游玩时间</span><input id="comment-play-time" maxlength="60" placeholder="${escapeAttr(placeholders.playTime)}" /></label>
              <label class="comment-field"><span><svg class="icon"><use href="#i-sun"/></svg>建议天气</span><input id="comment-weather" maxlength="60" placeholder="${escapeAttr(placeholders.weather)}" /></label>
              <label class="comment-field comment-field-wide"><span><svg class="icon"><use href="#i-utensils"/></svg>宝藏美食店面</span><textarea id="comment-food-shops" rows="2" maxlength="300" placeholder="${escapeAttr(placeholders.foodShops)}"></textarea></label>
            </div>
          </details>
          <div class="comment-photo-tools">
            <button class="comment-photo-add" id="comment-photo-add" type="button">
              <svg class="icon"><use href="#i-camera"/></svg>添加照片<span>选填</span>
            </button>
            <input type="file" id="comment-photo-input" accept="image/jpeg,image/png,image/webp,image/gif" multiple hidden />
            <span class="comment-photo-tip">最多 4 张 · 自动压缩</span>
          </div>
          <div class="comment-photo-preview" id="comment-photo-preview"></div>
        </div>
        <textarea class="comment-input" id="comment-content" name="content" maxlength="500" placeholder="${escapeAttr(selected?.textPlaceholder || '分享一个只有你知道的细节，或问一个具体的问题…')}"></textarea>
        <div class="comment-form-foot">
          <span class="comment-tip">友善交流 · 尊重当地</span>
          <button class="comment-submit" type="submit"><svg class="icon"><use href="#i-send"/></svg>发布讨论</button>
        </div>
      </form>`;
  }

  function commentPhotoPreviewHTML() {
    return state.commentPhotos.map((photo, index) => `
      <div class="comment-photo-item">
        <img src="${escapeAttr(photo.dataUrl)}" alt="待发布照片 ${index + 1}" />
        <button type="button" data-remove-photo="${index}" aria-label="移除照片 ${index + 1}" title="移除">×</button>
      </div>`).join('');
  }

  function renderCommentPhotoPreview() {
    const preview = byId('comment-photo-preview');
    if (preview) preview.innerHTML = commentPhotoPreviewHTML();
  }

  function selectCommentTemplate(id) {
    const meta = COMMENT_TEMPLATE_META[id];
    state.commentTemplate = meta ? id : 'free';
    const form = byId('comment-form');
    if (!form) return;
    $$('.template-chip', form).forEach((chip) => {
      const active = chip.dataset.commentTemplate === state.commentTemplate;
      chip.classList.toggle('is-active', active);
      chip.setAttribute('aria-pressed', String(active));
    });
    const selected = COMMENT_TEMPLATE_META[state.commentTemplate];
    const hint = byId('comment-template-hint');
    if (hint) hint.textContent = selected ? selected.hint : '自由讨论：不套模板也可以直接写，下面的补充信息完全选填。';
    const content = byId('comment-content');
    if (content) content.placeholder = selected?.textPlaceholder || '分享一个只有你知道的细节，或问一个具体的问题…';
    const defaults = {
      location: '例如：宽窄巷子旁的小店 / 某个入口',
      playTime: '例如：10:00–12:00 / 2 小时',
      weather: '例如：晴天、雨后、秋天',
      foodShops: '店名、必点、人均或位置',
    };
    const placeholders = { ...defaults, ...(selected?.placeholders || {}) };
    const fields = {
      'comment-location': placeholders.location,
      'comment-play-time': placeholders.playTime,
      'comment-weather': placeholders.weather,
      'comment-food-shops': placeholders.foodShops,
    };
    for (const [fieldId, placeholder] of Object.entries(fields)) {
      const element = byId(fieldId);
      if (element) element.placeholder = placeholder;
    }
    const details = byId('comment-extra');
    if (details && selected) details.open = true;
  }

  function commentItemHTML(comment, replies = [], nested = false) {
    const liked = comment.liked ? 'is-liked' : '';
    const template = COMMENT_TEMPLATE_META[comment.template];
    const facts = [];
    if (comment.location) facts.push({ icon: 'i-pin', label: '地点', value: comment.location });
    if (comment.playTime) facts.push({ icon: 'i-clock', label: '游玩时间', value: comment.playTime });
    if (comment.weather) facts.push({ icon: 'i-sun', label: '建议天气', value: comment.weather });
    if (comment.foodShops) facts.push({ icon: 'i-utensils', label: '宝藏美食', value: comment.foodShops, wide: true });
    const photos = Array.isArray(comment.photos) ? comment.photos.filter(Boolean) : [];
    return `
      <article class="comment" data-comment-id="${escapeAttr(comment.id)}">
        <div class="comment-main">
          <div class="avatar" style="--avatar:${avatarColor(comment.author)}">${avatarInitial(comment.author)}</div>
          <div class="comment-body">
            <div class="comment-head">
              <span class="comment-author">${escapeHTML(comment.author)}</span>
              <time class="comment-time" datetime="${escapeAttr(comment.createdAt)}">${formatTime(comment.createdAt)}</time>
              ${template ? `<span class="comment-template-tag"><svg class="icon"><use href="#${template.icon}"/></svg>${template.label}</span>` : ''}
            </div>
            <p class="comment-text">${escapeHTML(comment.content)}</p>
            ${facts.length ? `<div class="comment-facts">${facts.map((fact) => `
              <div class="comment-fact ${fact.wide ? 'is-wide' : ''}">
                <span><svg class="icon"><use href="#${fact.icon}"/></svg>${fact.label}</span>
                <strong>${escapeHTML(fact.value)}</strong>
              </div>`).join('')}</div>` : ''}
            ${photos.length ? `<div class="comment-photos">${photos.map((url, index) => `
              <a class="comment-photo" href="${escapeAttr(url)}" target="_blank" rel="noopener" aria-label="查看旅行者照片 ${index + 1}">
                <img src="${escapeAttr(url)}" alt="旅行者照片 ${index + 1}" loading="lazy" />
              </a>`).join('')}</div>` : ''}
            <div class="comment-actions">
              <button class="comment-action ${liked}" type="button" data-action="like-comment" data-id="${escapeAttr(comment.id)}" aria-label="赞同这条评论">
                <svg class="icon"><use href="#i-heart"/></svg><span>${formatCompact(comment.likes)}</span>
              </button>
              ${nested ? '' : `<button class="comment-action" type="button" data-action="reply-comment" data-id="${escapeAttr(comment.id)}" data-author="${escapeAttr(comment.author)}">回复</button>`}
            </div>
          </div>
        </div>
        ${replies.length ? `<div class="comment-replies">${replies.map((reply) => commentItemHTML(reply, [], true)).join('')}</div>` : ''}
      </article>`;
  }

  function commentsHTML(comments) {
    if (!comments.length) {
      return '<div class="comments-empty">还没有人在这里留下笔记。<br/>关于这个地方，你有什么想说的？</div>';
    }
    const topLevel = comments.filter((comment) => !comment.parentId).sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
    const repliesByParent = new Map();
    for (const comment of comments) {
      if (!comment.parentId) continue;
      if (!repliesByParent.has(comment.parentId)) repliesByParent.set(comment.parentId, []);
      repliesByParent.get(comment.parentId).push(comment);
    }
    for (const replies of repliesByParent.values()) {
      replies.sort((a, b) => new Date(a.createdAt) - new Date(b.createdAt));
    }
    return topLevel.map((comment) => commentItemHTML(comment, repliesByParent.get(comment.id) || [])).join('');
  }

  function updateCommentsUI() {
    const list = byId('comments-list');
    if (list) list.innerHTML = commentsHTML(state.currentComments);
    const count = byId('discussion-count');
    if (count) count.textContent = `${state.currentComments.length} 条讨论`;
  }

  function showReplyBar(commentId, author) {
    state.replyTo = { id: commentId, author };
    const bar = byId('reply-bar');
    const target = byId('reply-target');
    if (bar) bar.hidden = false;
    if (target) target.textContent = author;
    const extras = byId('comment-extras');
    if (extras) extras.hidden = true;
    byId('comment-content')?.focus();
  }

  function hideReplyBar() {
    state.replyTo = null;
    const bar = byId('reply-bar');
    if (bar) bar.hidden = true;
    const extras = byId('comment-extras');
    if (extras) extras.hidden = false;
  }

  function readFileAsDataURL(file) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result || ''));
      reader.onerror = () => reject(new Error('图片读取失败'));
      reader.readAsDataURL(file);
    });
  }

  function loadImageElement(src) {
    return new Promise((resolve, reject) => {
      const image = new Image();
      image.onload = () => resolve(image);
      image.onerror = () => reject(new Error('图片格式无法识别'));
      image.src = src;
    });
  }

  async function compressImageFile(file) {
    if (!file.type.startsWith('image/')) throw new Error('请选择图片文件');
    if (file.size > 20 * 1024 * 1024) throw new Error('单张图片不能超过 20 MB');
    const dataUrl = await readFileAsDataURL(file);
    const image = await loadImageElement(dataUrl);
    const maxSide = 1400;
    const scale = Math.min(1, maxSide / Math.max(image.naturalWidth || image.width, image.naturalHeight || image.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round((image.naturalWidth || image.width) * scale));
    canvas.height = Math.max(1, Math.round((image.naturalHeight || image.height) * scale));
    const context = canvas.getContext('2d');
    context.fillStyle = '#fff';
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    let quality = 0.82;
    let output = canvas.toDataURL('image/jpeg', quality);
    while (output.length > 2.9 * 1024 * 1024 && quality > 0.45) {
      quality -= 0.1;
      output = canvas.toDataURL('image/jpeg', quality);
    }
    return output;
  }

  async function handleCommentPhotoFiles(input) {
    const files = Array.from(input.files || []);
    input.value = '';
    if (!files.length) return;
    const remaining = Math.max(0, 4 - state.commentPhotos.length);
    if (!remaining) {
      showToast('最多添加 4 张照片');
      return;
    }
    if (files.length > remaining) showToast(`最多 4 张照片，已保留前 ${remaining} 张`);
    for (const file of files.slice(0, remaining)) {
      try {
        const compressed = await compressImageFile(file);
        state.commentPhotos.push({ dataUrl: compressed, name: file.name.slice(0, 80) });
      } catch (error) {
        showToast(`「${file.name}」${error.message}`);
      }
    }
    renderCommentPhotoPreview();
  }

  function resetCommentDraft() {
    state.commentTemplate = 'free';
    state.commentPhotos = [];
    for (const id of ['comment-location', 'comment-play-time', 'comment-weather', 'comment-food-shops', 'comment-content']) {
      const field = byId(id);
      if (field) field.value = '';
    }
    const details = byId('comment-extra');
    if (details) details.open = false;
    renderCommentPhotoPreview();
    selectCommentTemplate('free');
  }

  async function submitComment() {
    if (!state.currentSpot) return;
    const form = byId('comment-form');
    if (!form) return;
    const authorInput = byId('comment-author');
    const contentInput = byId('comment-content');
    const author = (authorInput?.value || '').trim().slice(0, 20);
    const content = (contentInput?.value || '').trim();
    if (content.length < 2) {
      showToast('至少写 2 个字，再说一点具体的吧');
      contentInput?.focus();
      return;
    }
    if (content.length > 500) {
      showToast('评论最多 500 个字');
      return;
    }
    state.nickname = author;
    safeStorageSet('shiwei.nickname', author);
    const isReply = Boolean(state.replyTo);
    const structured = {
      template: isReply || state.commentTemplate === 'free' ? '' : state.commentTemplate,
      location: isReply ? '' : (byId('comment-location')?.value || '').trim().slice(0, 80),
      playTime: isReply ? '' : (byId('comment-play-time')?.value || '').trim().slice(0, 60),
      weather: isReply ? '' : (byId('comment-weather')?.value || '').trim().slice(0, 60),
      foodShops: isReply ? '' : (byId('comment-food-shops')?.value || '').trim().slice(0, 300),
    };
    const photos = isReply ? [] : state.commentPhotos;
    const submitButton = form.querySelector('.comment-submit');
    const originalButton = submitButton?.innerHTML || '';
    if (submitButton) submitButton.disabled = true;
    try {
      let photoUrls = [];
      if (photos.length) {
        if (submitButton) submitButton.textContent = '上传照片…';
        const upload = await api('/api/uploads', {
          method: 'POST',
          body: JSON.stringify({ images: photos.map((photo) => ({ name: photo.name, data: photo.dataUrl })) }),
        });
        photoUrls = upload.urls || [];
      }
      if (submitButton) submitButton.textContent = '发布中…';
      const data = await api(`/api/spots/${encodeURIComponent(state.currentSpot.id)}/comments`, {
        method: 'POST',
        body: JSON.stringify({
          author: author || '匿名旅行者',
          content,
          parentId: state.replyTo?.id || null,
          clientId: state.clientId,
          ...structured,
          photos: photoUrls,
        }),
      });
      state.currentComments.push(data.comment);
      state.currentSpot.commentCount = (state.currentSpot.commentCount || 0) + 1;
      updateSpotInState(state.currentSpot);
      updateCommentsUI();
      hideReplyBar();
      if (contentInput) contentInput.value = '';
      if (!isReply) resetCommentDraft();
      state.feedStale = true;
      showToast(`讨论已发布${photoUrls.length ? ` · 含 ${photoUrls.length} 张照片` : ''}，谢谢你留下经验`);
    } catch (error) {
      showToast(error.message);
    } finally {
      if (submitButton) {
        submitButton.disabled = false;
        submitButton.innerHTML = originalButton;
      }
    }
  }

  async function toggleSpotLike() {
    if (!state.currentSpot) return;
    const spot = state.currentSpot;
    try {
      const data = await api(`/api/spots/${encodeURIComponent(spot.id)}/like`, {
        method: 'POST',
        body: JSON.stringify({ clientId: state.clientId }),
      });
      spot.liked = data.liked;
      spot.likes = data.likes;
      updateSpotInState(spot);
      const button = ui.detailContent.querySelector('[data-action="like-spot"]');
      if (button) {
        button.classList.toggle('is-liked', data.liked);
        const label = button.querySelector('.like-label');
        const count = button.querySelector('.like-count');
        if (label) label.textContent = data.liked ? '已想去' : '想去';
        if (count) count.textContent = formatCompact(data.likes);
      }
      showToast(data.liked ? '已加入想去清单' : '已从想去清单移除', 1600);
    } catch (error) {
      showToast(error.message);
    }
  }

  async function toggleCommentLike(commentId) {
    const comment = state.currentComments.find((item) => item.id === commentId);
    if (!comment) return;
    try {
      const data = await api(`/api/comments/${encodeURIComponent(commentId)}/like`, {
        method: 'POST',
        body: JSON.stringify({ clientId: state.clientId }),
      });
      comment.liked = data.liked;
      comment.likes = data.likes;
      const button = Array.from(ui.detailContent.querySelectorAll('[data-action="like-comment"]'))
        .find((item) => item.dataset.id === commentId);
      if (button) {
        button.classList.toggle('is-liked', data.liked);
        const count = button.querySelector('span');
        if (count) count.textContent = formatCompact(data.likes);
      }
    } catch (error) {
      showToast(error.message);
    }
  }

  async function copySpotLink() {
    if (!state.currentSpot) return;
    const url = new URL(window.location.href);
    url.searchParams.set('spot', state.currentSpot.id);
    url.searchParams.delete('clientId');
    const text = url.toString();
    try {
      await navigator.clipboard.writeText(text);
      showToast('分享链接已复制');
    } catch {
      const textarea = document.createElement('textarea');
      textarea.value = text;
      textarea.style.position = 'fixed';
      textarea.style.opacity = '0';
      document.body.appendChild(textarea);
      textarea.select();
      try {
        document.execCommand('copy');
        showToast('分享链接已复制');
      } catch {
        showToast('复制失败，请从地址栏复制链接');
      }
      textarea.remove();
    }
  }

  /* ------------------------------------------------------------------ */
  /* 高德路网详图（嵌入高德地图网页）                                     */
  /* ------------------------------------------------------------------ */

  function amapRegeoURL(lng, lat, name) {
    return `https://ditu.amap.com/regeo?lng=${encodeURIComponent(lng)}&lat=${encodeURIComponent(lat)}&name=${encodeURIComponent(name || '')}`;
  }

  function openAmapModal(url, label) {
    if (!ui.amapModal) return;
    const targetURL = url || 'https://ditu.amap.com/';
    openModal(ui.amapModal);
    closeLayerPanel();
    hideSearchResults();
    ui.amapQueryLabel.textContent = label ? `${label} · 高德路网详图` : '当前视野 · 高德路网详图';
    ui.amapExternal.href = targetURL;
    ui.amapLoading.classList.remove('is-hidden');
    ui.amapFrame.src = targetURL;

    window.clearTimeout(amapLoadTimer);
    amapLoadTimer = window.setTimeout(() => {
      if (ui.amapModal.hidden) return;
      ui.amapLoading.classList.add('is-hidden');
      showToast('高德网页加载较慢，可点击右上角“新窗口打开”', 3600);
    }, 12000);
  }

  function openAmapForSpot(spot) {
    if (!spot) {
      openAmapForCurrent();
      return;
    }
    const lng = Number(spot.lng);
    const lat = Number(spot.lat);
    if (Number.isFinite(lng) && Number.isFinite(lat)) {
      openAmapModal(amapRegeoURL(lng.toFixed(6), lat.toFixed(6), spot.name), spot.name);
    } else {
      openAmapModal('https://ditu.amap.com/', spot.name);
    }
  }

  function openAmapForCurrent() {
    if (state.currentSpot) {
      openAmapForSpot(state.currentSpot);
      return;
    }
    const last = state.regionPath[state.regionPath.length - 1];
    if (last && Array.isArray(last.center)) {
      openAmapModal(
        amapRegeoURL(Number(last.center[0]).toFixed(6), Number(last.center[1]).toFixed(6), last.name),
        last.name,
      );
      return;
    }
    openAmapModal('https://ditu.amap.com/', '全国视野');
  }

  function closeAmapModal() {
    if (!ui.amapModal || ui.amapModal.hidden) return;
    window.clearTimeout(amapLoadTimer);
    closeModal(ui.amapModal);
    ui.amapFrame.src = 'about:blank';
    ui.amapLoading.classList.remove('is-hidden');
  }

  /* ------------------------------------------------------------------ */
  /* 讨论广场                                                            */
  /* ------------------------------------------------------------------ */

  async function loadFeed(force = false) {
    if (!state.feedStale && !force && Date.now() - (state.feedLoadedAt || 0) < 60_000) return;
    if (state.feedLoading) return;
    state.feedLoading = true;
    ui.talkRefresh.classList.add('is-loading');
    ui.talkList.innerHTML = '<div class="talk-loading"></div><div class="talk-loading"></div><div class="talk-loading"></div>';
    try {
      const data = await api('/api/feed');
      const comments = data.comments || [];
      const freshId = state.justPostedCommentId;
      if (!comments.length) {
        ui.talkList.innerHTML = '<div class="empty-state"><div class="empty-glyph">聊</div><h3>还没有讨论</h3><p>打开一个地点，成为第一个留下笔记的人。</p></div>';
      } else {
        ui.talkList.innerHTML = comments.map((comment) => {
          let placeButton;
          if (comment.targetType === 'poi') {
            const category = POI_CATEGORY[comment.placeCategory] || POI_CATEGORY.other;
            const type = comment.placeType && comment.placeType !== comment.placeName ? comment.placeType : '';
            placeButton = `
              <button class="talk-spot" type="button" data-poi-feed-id="${escapeAttr(comment.poiId)}" title="在地图上查看「${escapeAttr(comment.placeName)}」">
                <span class="poi-dot ${escapeAttr(comment.placeCategory)}" style="--poi:${category.color}"></span>
                <span class="talk-place-name">${escapeHTML(comment.placeName)}</span>
                ${type ? `<span class="talk-poi-type">${escapeHTML(type)}</span>` : ''}
                <svg class="icon" style="width:9px;height:9px;flex:none"><use href="#i-chevron-right"/></svg>
              </button>`;
          } else {
            placeButton = `
              <button class="talk-spot" type="button" data-spot-id="${escapeAttr(comment.spotId)}">
                <span class="chip-dot ${escapeAttr(comment.spotCategory)}" style="width:5px;height:5px"></span>
                ${escapeHTML(comment.spotName)}
                <svg class="icon" style="width:9px;height:9px"><use href="#i-chevron-right"/></svg>
              </button>`;
          }
          const fresh = freshId && comment.id === freshId ? ' is-fresh' : '';
          return `
            <div class="talk-card${fresh}" data-talk-id="${escapeAttr(comment.id)}">
              <div class="talk-head">
                <div class="avatar" style="--avatar:${avatarColor(comment.author)}">${avatarInitial(comment.author)}</div>
                <span class="talk-author">${escapeHTML(comment.author)}</span>
                <time class="talk-time">${formatTime(comment.createdAt)}</time>
              </div>
              <p class="talk-content">${escapeHTML(comment.content)}</p>
              ${comment.targetType === 'poi' ? poiDiscussMetaHTML(comment) : ''}
              <div class="talk-foot">
                ${placeButton}
                <span class="talk-likes"><svg class="icon"><use href="#i-heart"/></svg>${formatCompact(comment.likes || 0)}</span>
              </div>
            </div>`;
        }).join('');
        if (freshId) {
          window.requestAnimationFrame(() => {
            ui.talkList.querySelector(`[data-talk-id="${CSS.escape(freshId)}"]`)?.scrollIntoView({ block: 'center', behavior: 'smooth' });
          });
          state.justPostedCommentId = null;
        }
      }
      state.feedLoadedAt = Date.now();
      state.feedStale = false;
      ui.talkDot.hidden = true;
      state.talkSeen = true;
    } catch (error) {
      ui.talkList.innerHTML = `<div class="empty-state"><div class="empty-glyph">!</div><h3>讨论暂时无法加载</h3><p>${escapeHTML(error.message)}</p></div>`;
    } finally {
      state.feedLoading = false;
      ui.talkRefresh.classList.remove('is-loading');
    }
  }

  /* ------------------------------------------------------------------ */
  /* 侧栏、Tab 与图层                                                     */
  /* ------------------------------------------------------------------ */

  function switchTab(tab) {
    state.activeTab = tab;
    ui.tabs.forEach((button) => {
      const active = button.dataset.tab === tab;
      button.classList.toggle('is-active', active);
      button.setAttribute('aria-selected', String(active));
    });
    ui.panels.forEach((panel) => {
      panel.hidden = panel.dataset.panel !== tab;
    });
    if (tab === 'talk') loadFeed();
    if (tab === 'regions') renderRegionPanel();
    if (tab === 'explore') updateSpotList();
    if (tab === 'trip' || tab === 'explore') {
      window.requestAnimationFrame(() => scrollToTabPanel(tab));
    }
    if (tab === 'trip') {
      state.tripPlan = buildTripPlan();
      renderTripPanel();
      syncTripUI();
      if (state.trip.ids.length >= 2) {
        window.setTimeout(() => fitTripRoute({ closeSidebar: false }), 120);
      }
    }
  }

  function scrollToTabPanel(tab) {
    const panel = ui.panels.find((item) => item.dataset.panel === tab);
    if (!panel || !ui.sidebarScroll) return;
    const scrollRect = ui.sidebarScroll.getBoundingClientRect();
    const panelRect = panel.getBoundingClientRect();
    // 手机上为固定的关闭按钮留出上方空间，同时让标签栏保持可见。
    const reservedTop = window.innerWidth <= 980 ? 96 : 48;
    const target = ui.sidebarScroll.scrollTop + panelRect.top - scrollRect.top - reservedTop;
    ui.sidebarScroll.scrollTo({ top: Math.max(0, target), behavior: 'smooth' });
  }

  function openSidebar() {
    if (window.innerWidth > 980) return;
    ui.sidebar.classList.add('is-open');
    ui.scrim.hidden = false;
    ui.mobileMenu.setAttribute('aria-expanded', 'true');
  }

  function closeSidebar() {
    ui.sidebar.classList.remove('is-open');
    if (ui.scrim) ui.scrim.hidden = true;
    if (ui.mobileMenu) ui.mobileMenu.setAttribute('aria-expanded', 'false');
  }

  function toggleLayerPanel(force) {
    const shouldOpen = typeof force === 'boolean' ? force : ui.layerPanel.hidden;
    ui.layerPanel.hidden = !shouldOpen;
    ui.layersButton.classList.toggle('is-active', shouldOpen);
    ui.layersButton.setAttribute('aria-expanded', String(shouldOpen));
    if (shouldOpen) hideSearchResults();
  }

  function closeLayerPanel() {
    if (!ui.layerPanel || ui.layerPanel.hidden) return;
    ui.layerPanel.hidden = true;
    ui.layersButton.classList.remove('is-active');
    ui.layersButton.setAttribute('aria-expanded', 'false');
  }

  /* ------------------------------------------------------------------ */
  /* 添加地点                                                            */
  /* ------------------------------------------------------------------ */

  function openAddModal(prefill = {}) {
    closeDetail();
    closeSidebar();
    const form = ui.addForm;
    form.reset();
    ui.addError.hidden = true;
    ui.addAuthor.value = state.nickname || '';
    const context = getRegionContext();
    if (context.province) form.elements.province.value = context.province;
    if (context.city) form.elements.city.value = context.city;
    if (context.county) form.elements.county.value = context.county;

    const selectedEntry = state.selectedAdcode ? state.adminByAdcode.get(String(state.selectedAdcode)) : null;
    const center = prefill.lat && prefill.lng
      ? [prefill.lng, prefill.lat]
      : (Array.isArray(selectedEntry?.center) ? selectedEntry.center : [map.getCenter().lng, map.getCenter().lat]);
    ui.addLng.value = Number(center[0]).toFixed(6);
    ui.addLat.value = Number(center[1]).toFixed(6);
    if (prefill.category) {
      const input = form.querySelector(`input[name="category"][value="${prefill.category}"]`);
      if (input) input.checked = true;
    }
    ui.addModal.hidden = false;
    setTimeout(() => form.elements.name?.focus(), 60);
  }

  function closeAddModal() {
    if (ui.addModal.hidden) return;
    cancelPicking(true);
    ui.addModal.hidden = true;
  }

  function setPickingUI(active) {
    state.picking = active;
    document.body.classList.toggle('is-picking', active);
    ui.pickingBar.hidden = !active;
    if (active) {
      ui.addModal.hidden = true;
      closeSidebar();
      closeLayerPanel();
    }
  }

  function cancelPicking(silent = false) {
    if (!state.picking && ui.addModal.hidden) return;
    if (state.pickHandler) {
      map.off('click', state.pickHandler);
      state.pickHandler = null;
    }
    const wasPicking = state.picking;
    state.picking = false;
    document.body.classList.remove('is-picking');
    ui.pickingBar.hidden = true;
    if (wasPicking) {
      ui.addModal.hidden = false;
      if (!silent) showToast('已取消选点');
    }
  }

  function startPicking() {
    if (!map) return;
    setPickingUI(true);
    if (state.pickHandler) map.off('click', state.pickHandler);
    state.pickHandler = (event) => {
      if (!state.picking) return;
      map.off('click', state.pickHandler);
      state.pickHandler = null;
      ui.addLat.value = Number(event.latlng.lat).toFixed(6);
      ui.addLng.value = Number(event.latlng.lng).toFixed(6);
      state.picking = false;
      document.body.classList.remove('is-picking');
      ui.pickingBar.hidden = true;
      ui.addModal.hidden = false;
      showToast('坐标已选好，补充信息后即可发布');
      setTimeout(() => ui.addForm.elements.name?.focus(), 60);
    };
    map.once('click', state.pickHandler);
  }

  async function submitAddSpot(event) {
    event.preventDefault();
    const form = ui.addForm;
    const data = new FormData(form);
    const name = String(data.get('name') || '').trim();
    const summary = String(data.get('summary') || '').trim();
    const lat = Number(data.get('lat'));
    const lng = Number(data.get('lng'));
    const category = String(data.get('category') || 'sight');
    if (name.length < 2) {
      showFormError('地点名称至少需要 2 个字。');
      return;
    }
    if (summary.length < 10) {
      showFormError('推荐理由至少写 10 个字，让后来的人更了解这里。');
      return;
    }
    if (!Number.isFinite(lat) || lat < 3 || lat > 54 || !Number.isFinite(lng) || lng < 73 || lng > 136) {
      showFormError('请填写有效的经纬度，或在地图上点选一个位置。');
      return;
    }
    const tags = String(data.get('tags') || '')
      .split(/[,，、]/)
      .map((tag) => tag.trim())
      .filter(Boolean)
      .slice(0, 4);
    const payload = {
      name,
      category,
      province: String(data.get('province') || '').trim(),
      city: String(data.get('city') || '').trim(),
      county: String(data.get('county') || '').trim(),
      address: String(data.get('address') || '').trim(),
      lat,
      lng,
      summary,
      bestTime: String(data.get('bestTime') || '').trim(),
      duration: String(data.get('duration') || '').trim(),
      tags,
      author: String(data.get('author') || '').trim(),
    };
    const originalText = ui.addSubmit.innerHTML;
    ui.addSubmit.disabled = true;
    ui.addSubmit.textContent = '正在发布…';
    ui.addError.hidden = true;
    try {
      const result = await api('/api/spots', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      const spot = result.spot;
      state.spots.unshift(spot);
      state.spotById.set(spot.id, spot);
      ui.addModal.hidden = true;
      if (!spotMatchesRegion(spot)) {
        state.regionPath = [];
        state.selectedAdcode = null;
        state.autoProvince = null;
        clearProvinceLayers();
        renderBreadcrumb();
        renderRegionPanel();
        refreshAdminStyles();
        fitCountry(false);
      }
      renderMarkers();
      updateSpotList();
      switchTab('explore');
      showToast('已发布，谢谢你为后来的人点亮一个坐标');
      openSpot(spot.id);
    } catch (error) {
      showFormError(error.message);
    } finally {
      ui.addSubmit.disabled = false;
      ui.addSubmit.innerHTML = originalText;
    }
  }

  function showFormError(message) {
    ui.addError.textContent = message;
    ui.addError.hidden = false;
    ui.addError.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }

  /* ------------------------------------------------------------------ */
  /* 定位、弹窗与快捷键                                                   */
  /* ------------------------------------------------------------------ */

  function handleLocationFound(event) {
    state.locating = false;
    ui.locateButton.classList.remove('is-loading');
    if (locateMarker) map.removeLayer(locateMarker);
    const icon = L.divIcon({
      className: 'locate-dot',
      html: '<div class="locate-dot-ring"></div><div class="locate-dot-inner"></div>',
      iconSize: [18, 18],
      iconAnchor: [9, 9],
    });
    locateMarker = L.marker(event.latlng, { icon, interactive: false }).addTo(map);
    map.flyTo(event.latlng, Math.max(map.getZoom(), 12), { duration: 1 });
    showToast('已定位到你的位置，仅在本机显示');
  }

  function handleLocationError() {
    state.locating = false;
    ui.locateButton.classList.remove('is-loading');
    showToast('无法获取位置，请检查浏览器的定位权限');
  }

  function locateMe() {
    if (!map || state.locating) return;
    state.locating = true;
    ui.locateButton.classList.add('is-loading');
    map.locate({ setView: false, enableHighAccuracy: true, timeout: 9000 });
  }

  function openModal(modal) {
    state.lastFocus = document.activeElement;
    modal.hidden = false;
  }

  function closeModal(modal) {
    if (!modal || modal.hidden) return;
    if (modal === ui.addModal) {
      cancelPicking(true);
    }
    if (modal === ui.amapModal) {
      window.clearTimeout(amapLoadTimer);
      ui.amapFrame.src = 'about:blank';
      ui.amapLoading.classList.remove('is-hidden');
    }
    modal.hidden = true;
    if (state.lastFocus && typeof state.lastFocus.focus === 'function') {
      state.lastFocus.focus({ preventScroll: true });
    }
  }

  function handleKeydown(event) {
    if (event.isComposing) return;
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
      event.preventDefault();
      openSidebar();
      ui.searchInput?.focus();
      ui.searchInput?.select();
      return;
    }
    if (event.key === 'Escape') {
      if (state.picking) { cancelPicking(); return; }
      if (ui.poiDiscussModal && !ui.poiDiscussModal.hidden) { closePoiDiscussModal(); return; }
      if (ui.amapModal && !ui.amapModal.hidden) { closeAmapModal(); return; }
      if (!ui.addModal.hidden) { closeModal(ui.addModal); return; }
      if (!ui.aboutModal.hidden) { closeModal(ui.aboutModal); return; }
      if (!ui.layerPanel.hidden) { closeLayerPanel(); return; }
      if (!ui.searchResults.hidden) { hideSearchResults(); return; }
      if (!ui.detailPanel.hidden) { closeDetail(); return; }
      if (window.innerWidth <= 980 && ui.sidebar.classList.contains('is-open')) { closeSidebar(); return; }
    }
    const tag = document.activeElement?.tagName;
    const editing = tag === 'INPUT' || tag === 'TEXTAREA' || document.activeElement?.isContentEditable;
    if (event.key === '/' && !editing) {
      event.preventDefault();
      openSidebar();
      ui.searchInput?.focus();
    }
  }

  /* ------------------------------------------------------------------ */
  /* 事件绑定                                                            */
  /* ------------------------------------------------------------------ */

  function bindEvents() {
    ui.tabs.forEach((button) => button.addEventListener('click', () => switchTab(button.dataset.tab)));
    ui.filterChips.forEach((chip) => chip.addEventListener('click', () => setOnlyCategory(chip.dataset.category)));
    ui.legendItems.forEach((item) => item.addEventListener('click', () => toggleCategory(item.dataset.category)));

    ui.spotList.addEventListener('click', (event) => {
      const addTripButton = event.target.closest('[data-add-trip]');
      if (addTripButton) {
        event.preventDefault();
        event.stopPropagation();
        toggleTripSpot(addTripButton.dataset.addTrip);
        return;
      }
      const addButton = event.target.closest('[data-action="add-here"]');
      if (addButton) { openAddModal(); return; }
      const card = event.target.closest('[data-spot-id]');
      if (card) openSpot(card.dataset.spotId);
    });

    ui.spotList.addEventListener('keydown', (event) => {
      if (event.key !== 'Enter' && event.key !== ' ') return;
      if (event.target.closest('button, input, select, textarea')) return;
      const card = event.target.closest('[data-spot-id]');
      if (!card) return;
      event.preventDefault();
      openSpot(card.dataset.spotId);
    });

    ui.talkList.addEventListener('click', (event) => {
      const poiButton = event.target.closest('[data-poi-feed-id]');
      if (poiButton) { focusPoi(poiButton.dataset.poiFeedId); return; }
      const spotButton = event.target.closest('[data-spot-id]');
      if (spotButton) openSpot(spotButton.dataset.spotId);
    });

    ui.regionList.addEventListener('click', (event) => {
      const poiFocus = event.target.closest('[data-poi-focus-city]');
      if (poiFocus) {
        event.preventDefault();
        event.stopPropagation();
        focusPoiCity(poiFocus.dataset.poiFocusCity);
        return;
      }
      const button = event.target.closest('[data-region-adcode]');
      if (button) navigateToAdcode(button.dataset.regionAdcode);
    });

    ui.regionBack.addEventListener('click', goBackRegion);

    ui.breadcrumb.addEventListener('click', (event) => {
      if (event.target.closest('[data-crumb-home]')) { resetToCountry(); return; }
      const button = event.target.closest('[data-crumb-adcode]');
      if (button) navigateToAdcode(button.dataset.crumbAdcode);
    });

    ui.searchInput.addEventListener('input', debounce(() => {
      const value = ui.searchInput.value;
      ui.searchClear.hidden = !value;
      if (value.trim()) performSearch(value);
      else hideSearchResults();
    }, 100));
    ui.searchInput.addEventListener('focus', () => {
      if (ui.searchInput.value.trim()) performSearch(ui.searchInput.value);
    });
    ui.searchInput.addEventListener('keydown', (event) => {
      if (event.key === 'ArrowDown') { event.preventDefault(); moveSearchActive(1); }
      else if (event.key === 'ArrowUp') { event.preventDefault(); moveSearchActive(-1); }
      else if (event.key === 'Enter') {
        if (state.searchActive >= 0 && state.searchItems[state.searchActive]) {
          event.preventDefault();
          const item = state.searchItems[state.searchActive];
          clearSearch();
          openSearchItem(item);
        }
      } else if (event.key === 'Escape') {
        hideSearchResults();
        ui.searchInput.blur();
      }
    });
    ui.searchClear.addEventListener('click', () => {
      clearSearch();
      ui.searchInput.focus();
    });
    ui.searchResults.addEventListener('click', (event) => {
      const result = event.target.closest('[data-search-type]');
      if (!result) return;
      const type = result.dataset.searchType;
      const item = type === 'spot'
        ? { type: 'spot', id: result.dataset.searchId }
        : type === 'poi'
          ? { type: 'poi', id: result.dataset.searchId }
          : { type: 'region', adcode: result.dataset.searchId };
      clearSearch();
      openSearchItem(item);
    });

    ui.talkButton.addEventListener('click', () => {
      openSidebar();
      switchTab('talk');
      ui.talkDot.hidden = true;
      state.talkSeen = true;
    });
    ui.talkRefresh.addEventListener('click', () => loadFeed(true));

    ui.tripButton.addEventListener('click', () => {
      openSidebar();
      switchTab('trip');
    });
    ui.tripExplore.addEventListener('click', () => switchTab('explore'));
    ui.tripPick.addEventListener('click', startTripPicking);
    ui.tripStartTime.addEventListener('change', () => {
      state.trip.startTime = /^\d{2}:\d{2}$/.test(ui.tripStartTime.value) ? ui.tripStartTime.value : '09:00';
      saveTrip();
      refreshTrip();
    });
    ui.tripMode.addEventListener('change', () => {
      state.trip.mode = TRIP_MODES.includes(ui.tripMode.value) ? ui.tripMode.value : 'auto';
      saveTrip();
      refreshTrip();
    });
    ui.tripStartPoint.addEventListener('change', () => {
      state.trip.startId = ui.tripStartPoint.value || 'auto';
      saveTrip();
      refreshTrip();
    });
    ui.tripTimeline.addEventListener('click', (event) => {
      const removeButton = event.target.closest('[data-trip-remove]');
      if (removeButton) {
        toggleTripSpot(removeButton.dataset.tripRemove);
        return;
      }
      const openButton = event.target.closest('[data-trip-open]');
      if (openButton) {
        const id = openButton.dataset.tripOpen;
        const item = state.tripItems.get(id);
        if (item?.source === 'poi' && item.poiId) focusPoi(item.poiId);
        else if (item?.source === 'custom') map.flyTo([item.lat, item.lng], 15, { duration: 0.9 });
        else openSpot(id);
        if (window.innerWidth <= 980) closeSidebar();
      }
    });
    ui.tripTimeline.addEventListener('change', (event) => {
      const select = event.target.closest('[data-trip-duration]');
      if (!select) return;
      const minutes = Number(select.value);
      if (!Number.isFinite(minutes) || minutes < 15 || minutes > 720) return;
      state.trip.durations[select.dataset.tripDuration] = Math.round(minutes);
      saveTrip();
      refreshTrip();
    });
    ui.tripFit.addEventListener('click', () => fitTripRoute({ closeSidebar: true }));
    ui.tripClear.addEventListener('click', () => clearTrip());

    ui.addSpotButton.addEventListener('click', () => openAddModal());
    ui.aboutButton.addEventListener('click', () => openModal(ui.aboutModal));
    ui.amapButton.addEventListener('click', openAmapForCurrent);
    ui.amapEntry.addEventListener('click', openAmapForCurrent);
    ui.amapFrame.addEventListener('load', () => {
      if (!ui.amapModal.hidden && /^https:\/\/[^/]*amap\.com\//.test(ui.amapFrame.src)) {
        window.clearTimeout(amapLoadTimer);
        ui.amapLoading.classList.add('is-hidden');
      }
    });

    ui.mobileMenu.addEventListener('click', () => {
      if (ui.sidebar.classList.contains('is-open')) closeSidebar();
      else openSidebar();
    });
    ui.sidebarClose.addEventListener('click', closeSidebar);
    ui.scrim.addEventListener('click', closeSidebar);

    ui.zoomIn.addEventListener('click', () => map.zoomIn());
    ui.zoomOut.addEventListener('click', () => map.zoomOut());
    ui.resetButton.addEventListener('click', resetToCountry);
    ui.locateButton.addEventListener('click', locateMe);
    ui.layersButton.addEventListener('click', () => toggleLayerPanel());
    ui.layersClose.addEventListener('click', closeLayerPanel);

    ui.toggleProvince.addEventListener('change', () => {
      state.toggles.province = ui.toggleProvince.checked;
      refreshLayerVisibility();
    });
    ui.toggleCity.addEventListener('change', () => {
      state.toggles.city = ui.toggleCity.checked;
      refreshLayerVisibility();
    });
    ui.toggleCounty.addEventListener('change', () => {
      state.toggles.county = ui.toggleCounty.checked;
      refreshLayerVisibility();
    });
    ui.togglePoi.addEventListener('change', () => {
      state.poiVisible = ui.togglePoi.checked;
      renderPoiLayer();
      renderRegionPanel();
    });
    ui.poiCoverage?.addEventListener('click', () => retryPoiLoadNow());
    ui.poiCityChips?.addEventListener('click', (event) => {
      const chip = event.target.closest('[data-poi-city]');
      if (chip) focusPoiCity(chip.dataset.poiCity);
    });
    ui.poiCategoryFilters.addEventListener('change', (event) => {
      const input = event.target.closest('input[type="checkbox"]');
      if (!input) return;
      const label = input.closest('[data-poi-category]');
      if (!label) return;
      const category = label.dataset.poiCategory;
      if (input.checked) state.poiCategories.add(category);
      else state.poiCategories.delete(category);
      syncPoiUI();
      renderPoiLayer();
    });
    $$('input[name="basemap"]').forEach((input) => {
      input.addEventListener('change', () => {
        if (input.checked) setBasemap(input.value);
      });
    });
    ui.layerCategories.addEventListener('change', (event) => {
      const input = event.target.closest('input[type="checkbox"]');
      if (!input) return;
      const label = input.closest('[data-category]');
      if (label) toggleCategory(label.dataset.category);
    });

    ui.pickOnMap.addEventListener('click', startPicking);
    ui.pickingCancel.addEventListener('click', () => cancelPicking());
    ui.addForm.addEventListener('submit', submitAddSpot);
    $$('[data-close-modal]').forEach((button) => {
      button.addEventListener('click', () => {
        const modal = byId(button.dataset.closeModal);
        if (modal) closeModal(modal);
      });
    });
    ui.poiDiscussModal?.addEventListener('click', (event) => {
      const templateButton = event.target.closest('[data-poi-discuss-template]');
      if (templateButton) { selectPoiDiscussTemplate(templateButton.dataset.poiDiscussTemplate); return; }
      if (event.target.closest('#poi-discuss-photo-add')) {
        byId('poi-discuss-photo-input')?.click();
        return;
      }
      const removePhoto = event.target.closest('[data-poi-discuss-remove-photo]');
      if (removePhoto) {
        const index = Number(removePhoto.dataset.poiDiscussRemovePhoto);
        const photos = state.poiDiscuss?.photos;
        if (Array.isArray(photos) && Number.isInteger(index) && index >= 0) {
          photos.splice(index, 1);
          renderPoiDiscussPhotoPreview();
          const tip = ui.poiDiscussBody?.querySelector('.poi-discuss-photo-tools .comment-photo-tip');
          if (tip) tip.textContent = photos.length ? `已选 ${photos.length} 张` : '自动压缩';
        }
        return;
      }
      if (event.target.closest('[data-poi-discuss-close]')) { closePoiDiscussModal(); return; }
      if (event.target.closest('[data-poi-discuss-go-feed]')) { goToTalkFromPoiDiscuss(); return; }
      if (event.target.closest('[data-poi-discuss-retry]') && state.poiDiscuss?.poi) openPoiDiscuss(state.poiDiscuss.poi);
    });
    ui.poiDiscussModal?.addEventListener('change', (event) => {
      if (event.target.id === 'poi-discuss-photo-input') handlePoiDiscussPhotoFiles(event.target);
    });
    ui.poiDiscussModal?.addEventListener('submit', (event) => {
      if (event.target.id === 'poi-discuss-form') {
        event.preventDefault();
        submitPoiDiscuss();
      }
    });
    ui.poiDiscussModal?.addEventListener('keydown', (event) => {
      if ((event.ctrlKey || event.metaKey) && event.key === 'Enter' && event.target.id === 'poi-discuss-content') {
        event.preventDefault();
        byId('poi-discuss-form')?.requestSubmit();
      }
    });

    ui.detailFloatingClose.addEventListener('click', closeDetail);

    ui.detailContent.addEventListener('click', (event) => {
      const templateButton = event.target.closest('[data-comment-template]');
      if (templateButton) {
        selectCommentTemplate(templateButton.dataset.commentTemplate);
        return;
      }
      if (event.target.closest('#comment-photo-add')) {
        byId('comment-photo-input')?.click();
        return;
      }
      const removePhotoButton = event.target.closest('[data-remove-photo]');
      if (removePhotoButton) {
        const index = Number(removePhotoButton.dataset.removePhoto);
        if (Number.isInteger(index) && index >= 0) {
          state.commentPhotos.splice(index, 1);
          renderCommentPhotoPreview();
        }
        return;
      }
      const actionButton = event.target.closest('[data-action]');
      if (!actionButton) return;
      const action = actionButton.dataset.action;
      if (action === 'close') closeDetail();
      else if (action === 'share') copySpotLink();
      else if (action === 'amap') openAmapForSpot(state.currentSpot);
      else if (action === 'discuss') focusSpotCommentForm();
      else if (action === 'trip') toggleTripSpot(state.currentSpot);
      else if (action === 'like-spot') toggleSpotLike();
      else if (action === 'like-comment') toggleCommentLike(actionButton.dataset.id);
      else if (action === 'reply-comment') showReplyBar(actionButton.dataset.id, actionButton.dataset.author);
      else if (action === 'cancel-reply') hideReplyBar();
    });

    ui.detailContent.addEventListener('submit', (event) => {
      if (event.target.id === 'comment-form') {
        event.preventDefault();
        submitComment();
      }
    });

    ui.detailContent.addEventListener('change', (event) => {
      if (event.target.id === 'comment-photo-input') handleCommentPhotoFiles(event.target);
    });

    ui.detailContent.addEventListener('keydown', (event) => {
      if ((event.ctrlKey || event.metaKey) && event.key === 'Enter' && event.target.id === 'comment-content') {
        event.preventDefault();
        byId('comment-form')?.requestSubmit();
      }
    });

    document.addEventListener('click', (event) => {
      const poiLabel = event.target.closest('[data-poi-label]');
      if (poiLabel) {
        event.preventDefault();
        event.stopPropagation();
        openPoiPopup(state.poiById.get(poiLabel.dataset.poiLabel));
        return;
      }
      const poiButton = event.target.closest('[data-poi-trip]');
      if (poiButton) {
        const item = poiToTripItem(state.poiById.get(poiButton.dataset.poiTrip));
        if (item) toggleTripSpot(item);
        return;
      }
      const poiDiscussButton = event.target.closest('[data-poi-discuss]');
      if (poiDiscussButton) {
        event.preventDefault();
        event.stopPropagation();
        openPoiDiscuss(state.poiById.get(poiDiscussButton.dataset.poiDiscuss));
        return;
      }
      const searchTripButton = event.target.closest('[data-poi-search-trip]');
      if (searchTripButton) {
        event.preventDefault();
        event.stopPropagation();
        const item = poiToTripItem(state.poiById.get(searchTripButton.dataset.poiSearchTrip));
        if (item) toggleTripSpot(item);
      }
    }, true);

    ui.searchResults.addEventListener('keydown', (event) => {
      if (event.key !== 'Enter' && event.key !== ' ') return;
      const button = event.target.closest('[data-poi-search-trip]');
      if (!button) return;
      event.preventDefault();
      const item = poiToTripItem(state.poiById.get(button.dataset.poiSearchTrip));
      if (item) toggleTripSpot(item);
    });

    document.addEventListener('click', (event) => {
      if (!ui.searchWrap.contains(event.target)) hideSearchResults();
      if (!ui.layerPanel.contains(event.target) && !event.target.closest('#layers-button')) closeLayerPanel();
    });

    document.addEventListener('keydown', handleKeydown);

    window.addEventListener('resize', debounce(() => {
      if (window.innerWidth > 980) closeSidebar();
      updateMapZoomClass();
      refreshLayerVisibility();
    }, 160));
  }

  /* ------------------------------------------------------------------ */
  /* 启动                                                                */
  /* ------------------------------------------------------------------ */

  function showSkeletons() {
    ui.spotList.innerHTML = '<div class="skeleton-card"></div><div class="skeleton-card"></div><div class="skeleton-card"></div><div class="skeleton-card"></div>';
    ui.regionList.innerHTML = '<div class="skeleton-card" style="height:53px"></div><div class="skeleton-card" style="height:53px"></div><div class="skeleton-card" style="height:53px"></div><div class="skeleton-card" style="height:53px"></div>';
    ui.talkList.innerHTML = '<div class="talk-loading"></div>';
    ui.spotCount.textContent = '装载中';
    ui.regionCount.textContent = '—';
  }

  async function boot() {
    cacheUI();
    initClient();
    initMap();
    bindEvents();
    showSkeletons();
    renderBreadcrumb();
    updateStatus();

    const results = await Promise.allSettled([
      loadAdminIndex(),
      loadSpots(),
      loadChina(),
      loadPois(),
    ]);

    const [adminResult, spotsResult, chinaResult, poiResult] = results;

    if (adminResult.status === 'fulfilled') {
      renderBreadcrumb();
      renderRegionPanel();
      buildAdminStats();
    } else {
      ui.regionList.innerHTML = `<div class="empty-state"><div class="empty-glyph">界</div><h3>行政区划数据未加载</h3><p>${escapeHTML(adminResult.reason?.message || '请刷新页面重试')}</p></div>`;
      console.error(adminResult.reason);
    }

    if (spotsResult.status === 'fulfilled') {
      updateSpotList();
      renderMarkers();
      syncCategoryUI();
      state.tripPlan = buildTripPlan();
      syncTripUI();
      renderTripPanel();
      renderTripRoute();
    } else {
      ui.spotList.innerHTML = `<div class="empty-state"><div class="empty-glyph">!</div><h3>目的地暂时无法加载</h3><p>${escapeHTML(spotsResult.reason?.message || '请确认本地服务已启动')}。</p><p style="margin-top:8px">Windows 用户可双击 <strong>start.bat</strong> 启动服务后再刷新。</p></div>`;
      ui.spotCount.textContent = '未连接';
      console.error(spotsResult.reason);
    }

    if (chinaResult.status === 'fulfilled') {
      fitCountry(false);
      renderPoiLayer();
    } else {
      console.error(chinaResult.reason);
      showToast('省级边界加载失败，底图与地点仍可使用', 4000);
    }

    if (poiResult.status === 'rejected') {
      console.error(poiResult.reason);
      markPoiLoadError(poiResult.reason?.message);
      schedulePoiRetry(1500);
    }

    updateStatus();
    loadStats();

    const params = new URLSearchParams(window.location.search);
    const deepSpot = params.get('spot');
    if (deepSpot) {
      openSpot(deepSpot, { fly: true });
    }

    if (ui.talkDot && state.spots.length) {
      // 统计接口返回后再决定是否显示红点；这里先保持隐藏，避免误导。
      ui.talkDot.hidden = true;
    }
  }

  window.addEventListener('DOMContentLoaded', boot);
})();
