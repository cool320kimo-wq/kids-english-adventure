// 單字探險島 — IndexedDB + localStorage 雙保險持久化（v2 雙年級獨立 + v1 100% 自動遷移）

const DB_NAME = 'WordIslandDB';
const DB_VERSION = 1;
const STORE_NAME = 'appState';
const STATE_KEY = 'main';
const LS_KEY = 'wia_state_v1';

export const SUPPORTED_GRADES = ['1', '4'];
export const DEFAULT_GRADE = '4';

const VALID_EYE_LIMITS = new Set([10, 15, 20]);
const VALID_SPEEDS = new Set(['normal', 'slow', 'half']);

export function normalizeGradeId(gradeId) {
  return String(gradeId) === '1' ? '1' : DEFAULT_GRADE;
}

export function createEmptyGradeBucket() {
  return {
    totalStars: 0,
    completedWarmups: 0,
    levelProgress: {},
    srs: {},
    resumeSession: null,
  };
}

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

function normalizeLevelProgress(rawMap) {
  const levelProgress = {};
  if (rawMap && typeof rawMap === 'object' && !Array.isArray(rawMap)) {
    for (const [levelId, entry] of Object.entries(rawMap)) {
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
  return levelProgress;
}

function normalizeSrsMap(rawMap) {
  const srs = {};
  if (rawMap && typeof rawMap === 'object' && !Array.isArray(rawMap)) {
    for (const [itemId, rec] of Object.entries(rawMap)) {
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
  return srs;
}

function normalizeResumeSession(rawSession) {
  if (!rawSession || typeof rawSession !== 'object' || !rawSession.active) {
    return null;
  }
  const rs = rawSession;
  return {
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

function normalizeGradeBucket(rawBucket) {
  if (!rawBucket || typeof rawBucket !== 'object' || Array.isArray(rawBucket)) {
    return createEmptyGradeBucket();
  }
  return {
    totalStars:
      Number.isFinite(rawBucket.totalStars) && rawBucket.totalStars >= 0
        ? Math.floor(rawBucket.totalStars)
        : 0,
    completedWarmups:
      Number.isFinite(rawBucket.completedWarmups) && rawBucket.completedWarmups >= 0
        ? Math.floor(rawBucket.completedWarmups)
        : 0,
    levelProgress: normalizeLevelProgress(rawBucket.levelProgress),
    srs: normalizeSrsMap(rawBucket.srs),
    resumeSession: normalizeResumeSession(rawBucket.resumeSession),
  };
}

export function createDefaultState(now = new Date()) {
  const today = getLocalDateString(now);
  return {
    schemaVersion: 2,
    activeGrade: DEFAULT_GRADE,
    profile: {
      streakDays: 0,
      lastActiveDate: null,
      todayDate: today,
      todayPlayedSec: 0,
      sessionPlayedSec: 0,
    },
    settings: {
      eyeRestMinutes: 15,
      autoPlayAudio: true,
      defaultSpeed: 'normal',
      selectedGrade: DEFAULT_GRADE,
    },
    grades: {
      '1': createEmptyGradeBucket(),
      '4': createEmptyGradeBucket(),
    },
  };
}

export function getActiveGradeId(state) {
  return normalizeGradeId(state?.settings?.selectedGrade ?? state?.activeGrade ?? DEFAULT_GRADE);
}

export function setActiveGrade(state, gradeId) {
  const gid = normalizeGradeId(gradeId);
  if (!state.settings || typeof state.settings !== 'object') {
    state.settings = {
      eyeRestMinutes: 15,
      autoPlayAudio: true,
      defaultSpeed: 'normal',
      selectedGrade: gid,
    };
  }
  state.settings.selectedGrade = gid;
  state.activeGrade = gid;
  if (!state.grades || typeof state.grades !== 'object') {
    state.grades = {
      '1': createEmptyGradeBucket(),
      '4': createEmptyGradeBucket(),
    };
  }
  if (!state.grades[gid]) {
    state.grades[gid] = createEmptyGradeBucket();
  }
  return gid;
}

export function getGradeBucket(state, gradeId) {
  const gid =
    gradeId !== undefined && gradeId !== null
      ? normalizeGradeId(gradeId)
      : getActiveGradeId(state);
  if (!state.grades || typeof state.grades !== 'object') {
    state.grades = {
      '1': createEmptyGradeBucket(),
      '4': createEmptyGradeBucket(),
    };
  }
  if (!state.grades[gid]) {
    state.grades[gid] = createEmptyGradeBucket();
  }
  return state.grades[gid];
}

export function resetGradeProgress(state, gradeId) {
  const gid =
    gradeId !== undefined && gradeId !== null
      ? normalizeGradeId(gradeId)
      : getActiveGradeId(state);
  if (!state.grades || typeof state.grades !== 'object') {
    state.grades = {
      '1': createEmptyGradeBucket(),
      '4': createEmptyGradeBucket(),
    };
  }
  state.grades[gid] = createEmptyGradeBucket();
  return state;
}

export function normalizeState(raw, now = new Date()) {
  const base = createDefaultState(now);
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return base;

  const today = getLocalDateString(now);
  const rawProfile = raw.profile && typeof raw.profile === 'object' ? raw.profile : {};
  const rawSettings = raw.settings && typeof raw.settings === 'object' ? raw.settings : {};

  const eyeRestMinutes = VALID_EYE_LIMITS.has(Number(rawSettings.eyeRestMinutes))
    ? Number(rawSettings.eyeRestMinutes)
    : 15;

  const profile = {
    streakDays:
      Number.isFinite(rawProfile.streakDays) && rawProfile.streakDays >= 0
        ? Math.floor(rawProfile.streakDays)
        : 0,
    lastActiveDate: typeof rawProfile.lastActiveDate === 'string' ? rawProfile.lastActiveDate : null,
    todayDate: typeof rawProfile.todayDate === 'string' ? rawProfile.todayDate : today,
    todayPlayedSec:
      Number.isFinite(rawProfile.todayPlayedSec) && rawProfile.todayPlayedSec >= 0
        ? Math.floor(rawProfile.todayPlayedSec)
        : 0,
    sessionPlayedSec:
      Number.isFinite(rawProfile.sessionPlayedSec) && rawProfile.sessionPlayedSec >= 0
        ? Math.floor(rawProfile.sessionPlayedSec)
        : 0,
  };

  if (profile.todayDate !== today) {
    profile.todayDate = today;
    profile.todayPlayedSec = 0;
    profile.sessionPlayedSec = 0;
  }

  const hasV2Grades = Boolean(raw.grades && typeof raw.grades === 'object' && !Array.isArray(raw.grades));
  const isLegacyV1 = !hasV2Grades || raw.schemaVersion === 1;

  const selectedGrade = normalizeGradeId(
    rawSettings.selectedGrade ?? raw.activeGrade ?? DEFAULT_GRADE
  );

  const settings = {
    eyeRestMinutes,
    autoPlayAudio: typeof rawSettings.autoPlayAudio === 'boolean' ? rawSettings.autoPlayAudio : true,
    defaultSpeed: VALID_SPEEDS.has(rawSettings.defaultSpeed) ? rawSettings.defaultSpeed : 'normal',
    selectedGrade,
  };

  let grades;
  if (isLegacyV1) {
    // v1 舊版資料 100% 無縫遷移至四年級 bucket，同時建立乾淨的一年級 bucket
    grades = {
      '1': createEmptyGradeBucket(),
      '4': normalizeGradeBucket({
        totalStars: rawProfile.totalStars,
        completedWarmups: rawProfile.completedWarmups,
        levelProgress: raw.levelProgress,
        srs: raw.srs,
        resumeSession: raw.resumeSession,
      }),
    };
  } else {
    grades = {
      '1': normalizeGradeBucket(raw.grades['1']),
      '4': normalizeGradeBucket(raw.grades['4']),
    };
  }

  return {
    schemaVersion: 2,
    activeGrade: selectedGrade,
    profile,
    settings,
    grades,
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
    if (typeof window === 'undefined' || !window.localStorage) return null;
    const raw = window.localStorage.getItem(LS_KEY);
    if (!raw) return null;
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

function writeToLocalStorage(state) {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return;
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
  const wasLegacy = Boolean(chosen && (chosen.schemaVersion !== 2 || !chosen.grades));
  const normalized = normalizeState(chosen);

  if (wasLegacy) {
    writeToLocalStorage(normalized);
    writeToIndexedDB(normalized).catch(() => {});
  } else {
    if (!idbState && lsState) {
      writeToIndexedDB(normalized).catch(() => {});
    }
    if (!lsState && idbState) {
      writeToLocalStorage(normalized);
    }
  }

  return normalized;
}

export async function saveState(state) {
  const activeGrade = getActiveGradeId(state);
  if (state && typeof state === 'object') {
    state.activeGrade = activeGrade;
    if (state.settings && typeof state.settings === 'object') {
      state.settings.selectedGrade = activeGrade;
    }
  }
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
  const normalized = normalizeState(state);
  return {
    schemaVersion: 2,
    app: 'word-island-adventure',
    exportedAt: new Date().toISOString(),
    state: JSON.parse(JSON.stringify(normalized)),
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

function validateSrsEntries(srsObj, labelPrefix = '') {
  if (!srsObj || typeof srsObj !== 'object' || Array.isArray(srsObj)) {
    return `${labelPrefix}缺少有效的 srs 複習資料。`;
  }
  for (const [id, rec] of Object.entries(srsObj)) {
    if (!rec || typeof rec !== 'object' || Array.isArray(rec)) {
      return `${labelPrefix}錯題與複習紀錄 ${id} 格式毀損。`;
    }
    if (rec.itemType !== 'word' && rec.itemType !== 'sentence') {
      return `${labelPrefix}複習紀錄 ${id} 的題型無效。`;
    }
    const box = Number(rec.box);
    if (!Number.isInteger(box) || box < 1 || box > 4) {
      return `${labelPrefix}複習紀錄 ${id} 的 Leitner 盒號無效。`;
    }
  }
  return null;
}

export function validateBackupPayload(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { ok: false, error: '備份檔格式不正確（根層級必須為 JSON 物件）。' };
  }
  if (raw.schemaVersion !== 1 && raw.schemaVersion !== 2) {
    return { ok: false, error: '不支援的備份檔版本（需為 schemaVersion: 1 或 2）。' };
  }

  const candidate = raw.state;
  if (!candidate || typeof candidate !== 'object' || Array.isArray(candidate)) {
    return { ok: false, error: '備份檔缺少 state 學習進度資料。' };
  }

  // v1 備份檔驗證並自動遷移為 v2
  if (raw.schemaVersion === 1) {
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
    const srsErr = validateSrsEntries(candidate.srs);
    if (srsErr) return { ok: false, error: srsErr };

    return { ok: true, state: normalizeState(candidate), sourceVersion: 1 };
  }

  // v2 備份檔驗證
  if (candidate.schemaVersion !== 2) {
    return { ok: false, error: '學習資料版本不符，無法還原。' };
  }
  for (const key of ['profile', 'settings', 'grades']) {
    if (!candidate[key] || typeof candidate[key] !== 'object' || Array.isArray(candidate[key])) {
      return { ok: false, error: `備份檔缺少必要欄位：${key}。` };
    }
  }
  if (!VALID_EYE_LIMITS.has(Number(candidate.settings.eyeRestMinutes))) {
    return { ok: false, error: '備份檔的護眼時間設定不在允許範圍（10/15/20 分鐘）。' };
  }

  for (const gid of SUPPORTED_GRADES) {
    const bucket = candidate.grades[gid];
    if (bucket === undefined) continue;
    if (!bucket || typeof bucket !== 'object' || Array.isArray(bucket)) {
      return { ok: false, error: `年級 ${gid} 的進度資料格式錯誤。` };
    }
    if (
      bucket.totalStars !== undefined &&
      (typeof bucket.totalStars !== 'number' || !Number.isFinite(bucket.totalStars))
    ) {
      return { ok: false, error: `年級 ${gid} 的星星數欄位格式錯誤。` };
    }
    if (
      bucket.levelProgress !== undefined &&
      (!bucket.levelProgress || typeof bucket.levelProgress !== 'object' || Array.isArray(bucket.levelProgress))
    ) {
      return { ok: false, error: `年級 ${gid} 的關卡進度欄位格式錯誤。` };
    }
    if (bucket.srs !== undefined) {
      const srsErr = validateSrsEntries(bucket.srs, `年級 ${gid} `);
      if (srsErr) return { ok: false, error: srsErr };
    }
  }

  return { ok: true, state: normalizeState(candidate), sourceVersion: 2 };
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
  return { ok: true, state: check.state, sourceVersion: check.sourceVersion };
}

export const importBackupJson = importBackupJsonText;
