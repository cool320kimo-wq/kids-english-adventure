// 單字探險島 — IndexedDB + localStorage 雙保險持久化與 JSON 備份還原

const DB_NAME = 'WordIslandDB';
const DB_VERSION = 1;
const STORE_NAME = 'appState';
const STATE_KEY = 'main';
const LS_KEY = 'wia_state_v1';

const VALID_EYE_LIMITS = new Set([10, 15, 20]);

export function getLocalDateString(date = new Date()) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function getDateDiffDays(fromDateStr, toDateStr) {
  if (!fromDateStr || !toDateStr) return null;
  const [y1, m1, d1] = fromDateStr.split('-').map(Number);
  const [y2, m2, d2] = toDateStr.split('-').map(Number);
  if (!y1 || !m1 || !d1 || !y2 || !m2 || !d2) return null;
  const t1 = Date.UTC(y1, m1 - 1, d1);
  const t2 = Date.UTC(y2, m2 - 1, d2);
  return Math.round((t2 - t1) / 86_400_000);
}

export function createDefaultState(now = new Date()) {
  const today = getLocalDateString(now);
  return {
    schemaVersion: 1,
    profile: {
      totalStars: 0,
      streakDays: 0,
      lastActiveDate: null,
      todayDate: today,
      todayPlayedSec: 0,
      sessionPlayedSec: 0,
      completedWarmups: 0,
    },
    settings: {
      eyeRestMinutes: 15,
      autoPlayAudio: true,
      defaultSpeed: 'normal',
    },
    levelProgress: {},
    srs: {},
    resumeSession: null,
  };
}

export function normalizeState(raw, now = new Date()) {
  const base = createDefaultState(now);
  if (!raw || typeof raw !== 'object') return base;

  const today = getLocalDateString(now);
  const rawProfile = raw.profile && typeof raw.profile === 'object' ? raw.profile : {};
  const rawSettings = raw.settings && typeof raw.settings === 'object' ? raw.settings : {};

  const eyeRestMinutes = VALID_EYE_LIMITS.has(Number(rawSettings.eyeRestMinutes))
    ? Number(rawSettings.eyeRestMinutes)
    : 15;

  const profile = {
    totalStars: Number.isFinite(rawProfile.totalStars) && rawProfile.totalStars >= 0
      ? Math.floor(rawProfile.totalStars)
      : 0,
    streakDays: Number.isFinite(rawProfile.streakDays) && rawProfile.streakDays >= 0
      ? Math.floor(rawProfile.streakDays)
      : 0,
    lastActiveDate: typeof rawProfile.lastActiveDate === 'string' ? rawProfile.lastActiveDate : null,
    todayDate: typeof rawProfile.todayDate === 'string' ? rawProfile.todayDate : today,
    todayPlayedSec: Number.isFinite(rawProfile.todayPlayedSec) && rawProfile.todayPlayedSec >= 0
      ? Math.floor(rawProfile.todayPlayedSec)
      : 0,
    sessionPlayedSec: Number.isFinite(rawProfile.sessionPlayedSec) && rawProfile.sessionPlayedSec >= 0
      ? Math.floor(rawProfile.sessionPlayedSec)
      : 0,
    completedWarmups: Number.isFinite(rawProfile.completedWarmups) && rawProfile.completedWarmups >= 0
      ? Math.floor(rawProfile.completedWarmups)
      : 0,
  };

  if (profile.todayDate !== today) {
    profile.todayDate = today;
    profile.todayPlayedSec = 0;
    profile.sessionPlayedSec = 0;
  }

  const validSpeeds = new Set(['normal', 'slow', 'half']);
  const settings = {
    eyeRestMinutes,
    autoPlayAudio: typeof rawSettings.autoPlayAudio === 'boolean' ? rawSettings.autoPlayAudio : true,
    defaultSpeed: validSpeeds.has(rawSettings.defaultSpeed) ? rawSettings.defaultSpeed : 'normal',
  };

  const levelProgress = {};
  if (raw.levelProgress && typeof raw.levelProgress === 'object' && !Array.isArray(raw.levelProgress)) {
    for (const [levelId, entry] of Object.entries(raw.levelProgress)) {
      if (!entry || typeof entry !== 'object') continue;
      levelProgress[levelId] = {
        completed: Boolean(entry.completed),
        bestStars: Math.max(0, Math.min(3, Math.floor(Number(entry.bestStars) || 0))),
        bestAccuracy: Math.max(0, Math.min(100, Math.round(Number(entry.bestAccuracy) || 0))),
        attempts: Math.max(0, Math.floor(Number(entry.attempts) || 0)),
        lastPlayedAt: Number.isFinite(entry.lastPlayedAt) ? entry.lastPlayedAt : 0,
      };
    }
  }

  const srs = {};
  if (raw.srs && typeof raw.srs === 'object' && !Array.isArray(raw.srs)) {
    for (const [itemId, rec] of Object.entries(raw.srs)) {
      if (!rec || typeof rec !== 'object') continue;
      const itemType = rec.itemType === 'sentence' ? 'sentence' : 'word';
      const box = Math.max(1, Math.min(4, Math.floor(Number(rec.box) || 1)));
      srs[itemId] = {
        itemId: typeof rec.itemId === 'string' ? rec.itemId : itemId,
        itemType,
        box,
        correctCount: Math.max(0, Math.floor(Number(rec.correctCount) || 0)),
        wrongCount: Math.max(0, Math.floor(Number(rec.wrongCount) || 0)),
        needsWarmup: Boolean(rec.needsWarmup),
        lastReviewedAt: Number.isFinite(rec.lastReviewedAt) ? rec.lastReviewedAt : Date.now(),
        lastWrongAt: Number.isFinite(rec.lastWrongAt) ? rec.lastWrongAt : null,
        nextReviewAt: Number.isFinite(rec.nextReviewAt) ? rec.nextReviewAt : Date.now(),
      };
    }
  }

  let resumeSession = null;
  if (raw.resumeSession && typeof raw.resumeSession === 'object' && raw.resumeSession.active) {
    const rs = raw.resumeSession;
    resumeSession = {
      active: true,
      mode: rs.mode === 'warmup' ? 'warmup' : 'level',
      islandId: typeof rs.islandId === 'string' ? rs.islandId : null,
      levelId: typeof rs.levelId === 'string' ? rs.levelId : null,
      stageIndex: Math.max(0, Math.min(4, Math.floor(Number(rs.stageIndex) || 0))),
      questionIndex: Math.max(0, Math.floor(Number(rs.questionIndex) || 0)),
      totalCorrect: Math.max(0, Math.floor(Number(rs.totalCorrect) || 0)),
      totalGraded: Math.max(0, Math.floor(Number(rs.totalGraded) || 0)),
      wrongItemIds: Array.isArray(rs.wrongItemIds)
        ? rs.wrongItemIds.filter((id) => typeof id === 'string')
        : [],
      ...(Array.isArray(rs.warmupQueue) ? { warmupQueue: rs.warmupQueue } : {}),
      updatedAt: Number.isFinite(rs.updatedAt) ? rs.updatedAt : Date.now(),
    };
  }

  return {
    schemaVersion: 1,
    profile,
    settings,
    levelProgress,
    srs,
    resumeSession,
  };
}

export function touchDailyActivity(state, now = new Date()) {
  const today = getLocalDateString(now);
  if (state.profile.todayDate !== today) {
    state.profile.todayDate = today;
    state.profile.todayPlayedSec = 0;
    state.profile.sessionPlayedSec = 0;
  }

  const last = state.profile.lastActiveDate;
  if (!last) {
    state.profile.streakDays = 1;
    state.profile.lastActiveDate = today;
  } else if (last !== today) {
    const diff = getDateDiffDays(last, today);
    if (diff === 1) {
      state.profile.streakDays = Math.max(1, state.profile.streakDays + 1);
    } else if (diff === null || diff > 1) {
      state.profile.streakDays = 1;
    }
    state.profile.lastActiveDate = today;
  } else if (state.profile.streakDays === 0) {
    state.profile.streakDays = 1;
  }
  return state;
}

function openDatabase() {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB unavailable'));
      return;
    }
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME);
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error('Failed to open IndexedDB'));
  });
}

async function readFromIndexedDB() {
  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readonly');
    const store = tx.objectStore(STORE_NAME);
    const req = store.get(STATE_KEY);
    req.onsuccess = () => resolve(req.result ?? null);
    req.onerror = () => reject(req.error);
    tx.oncomplete = () => db.close();
  });
}

async function writeToIndexedDB(state) {
  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    const store = tx.objectStore(STORE_NAME);
    store.put(state, STATE_KEY);
    tx.oncomplete = () => {
      db.close();
      resolve();
    };
    tx.onerror = () => {
      db.close();
      reject(tx.error);
    };
  });
}

function readFromLocalStorage() {
  try {
    const raw = window.localStorage.getItem(LS_KEY);
    if (!raw) return null;
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

function writeToLocalStorage(state) {
  try {
    window.localStorage.setItem(LS_KEY, JSON.stringify(state));
  } catch {
    // 忽略私密瀏覽或空間不足例外
  }
}

export async function loadState() {
  let idbState = null;
  try {
    idbState = await readFromIndexedDB();
  } catch {
    idbState = null;
  }

  const lsState = readFromLocalStorage();
  const chosen = idbState || lsState;
  const normalized = normalizeState(chosen);

  if (!idbState && lsState) {
    writeToIndexedDB(normalized).catch(() => {});
  }
  if (!lsState && idbState) {
    writeToLocalStorage(normalized);
  }

  return normalized;
}

export async function saveState(state) {
  const clone = JSON.parse(JSON.stringify(state));
  writeToLocalStorage(clone);
  try {
    await writeToIndexedDB(clone);
  } catch {
    // localStorage 已完成備援保存
  }
  return clone;
}

export async function resetState() {
  const fresh = createDefaultState();
  await saveState(fresh);
  return fresh;
}

export function createBackupPayload(state) {
  return {
    schemaVersion: 1,
    app: 'word-island-adventure',
    exportedAt: new Date().toISOString(),
    state: JSON.parse(JSON.stringify(state)),
  };
}

export function downloadBackupJson(state) {
  const payload = createBackupPayload(state);
  const json = JSON.stringify(payload, null, 2);
  const blob = new Blob([json], { type: 'application/json;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const filename = `word-island-backup-${getLocalDateString()}.json`;

  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  anchor.rel = 'noopener';
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  return filename;
}

export function validateBackupPayload(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { ok: false, error: '備份檔格式不正確（根層級必須為 JSON 物件）。' };
  }
  if (raw.schemaVersion !== 1) {
    return { ok: false, error: '不支援的備份檔版本（需為 schemaVersion: 1）。' };
  }

  const candidate = raw.state;
  if (!candidate || typeof candidate !== 'object' || Array.isArray(candidate)) {
    return { ok: false, error: '備份檔缺少 state 學習進度資料。' };
  }
  if (candidate.schemaVersion !== 1) {
    return { ok: false, error: '學習資料版本不符，無法還原。' };
  }

  const requiredObjects = ['profile', 'settings', 'levelProgress', 'srs'];
  for (const key of requiredObjects) {
    if (!candidate[key] || typeof candidate[key] !== 'object' || Array.isArray(candidate[key])) {
      return { ok: false, error: `備份檔缺少必要欄位：${key}。` };
    }
  }

  if (typeof candidate.profile.totalStars !== 'number' || !Number.isFinite(candidate.profile.totalStars)) {
    return { ok: false, error: '備份檔的星星數欄位格式錯誤。' };
  }

  if (!VALID_EYE_LIMITS.has(Number(candidate.settings.eyeRestMinutes))) {
    return { ok: false, error: '備份檔的護眼時間設定不在允許範圍（10/15/20 分鐘）。' };
  }

  for (const [id, rec] of Object.entries(candidate.srs)) {
    if (!rec || typeof rec !== 'object' || Array.isArray(rec)) {
      return { ok: false, error: `錯題與複習紀錄 ${id} 格式毀損。` };
    }
    if (rec.itemType !== 'word' && rec.itemType !== 'sentence') {
      return { ok: false, error: `複習紀錄 ${id} 的題型無效。` };
    }
    const box = Number(rec.box);
    if (!Number.isInteger(box) || box < 1 || box > 4) {
      return { ok: false, error: `複習紀錄 ${id} 的 Leitner 盒號無效。` };
    }
  }

  return { ok: true, state: normalizeState(candidate) };
}

export async function importBackupJsonText(jsonText) {
  let parsed;
  try {
    parsed = JSON.parse(jsonText);
  } catch {
    return { ok: false, error: '檔案不是有效的 JSON 格式，未覆寫現有進度。' };
  }

  const check = validateBackupPayload(parsed);
  if (!check.ok) {
    return check;
  }

  await saveState(check.state);
  return { ok: true, state: check.state };
}
