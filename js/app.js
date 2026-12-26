// 單字探險島 — 主控制器、事件委派、斷點續玩、護眼計時、家長區與 Service Worker 註冊

import * as T from './ui-templates.js';
import * as Storage from './storage.js';
import * as AudioEngine from './audio.js';
import * as SRS from './srs.js';
import * as Games from './games.js';

// ============================================================
// 應用程式核心狀態
// ============================================================

let curriculum = null;
let curriculumIndex = null;
let state = null;

let activeView = 'map'; // 'map' | 'island' | 'play' | 'parent'
let currentIslandId = null;

// 進行中的遊玩階段狀態
let playCtx = null;
let matchingFlipTimer = null;
let shakeResetTimer = null;
let autoPlayTimer = null;
let playTickCounter = 0;
let eyeTimerInterval = null;

// 家長區算術鎖與二次確認狀態
let parentGateAnswer = null;
let pendingConfirmAction = null;

// ============================================================
// DOM 快取輔助
// ============================================================

const $ = (id) => document.getElementById(id);

function formatMMSS(totalSec) {
  const safe = Math.max(0, Math.floor(Number(totalSec) || 0));
  const mins = String(Math.floor(safe / 60)).padStart(2, '0');
  const secs = String(safe % 60).padStart(2, '0');
  return `${mins}:${secs}`;
}

function showToast(message, type = 'info') {
  const container = $('toast-container');
  if (!container) return;
  const toast = document.createElement('div');
  toast.className = `toast toast-${type}`;
  toast.setAttribute('role', 'status');
  toast.innerHTML = T.escapeHtml(message);
  container.appendChild(toast);
  setTimeout(() => {
    toast.classList.add('is-leaving');
    setTimeout(() => toast.remove(), 260);
  }, 2800);
}

function setPlayFeedback(message = '', tone = '') {
  const el = $('play-feedback');
  if (!el) return;
  if (!message) {
    el.innerHTML = '';
    el.className = 'play-feedback';
    return;
  }
  el.className = `play-feedback ${tone ? `is-${tone}` : ''}`.trim();
  el.innerHTML = `<span>${T.escapeHtml(message)}</span>`;
}

function clearPlayTimers() {
  if (matchingFlipTimer) {
    clearTimeout(matchingFlipTimer);
    matchingFlipTimer = null;
  }
  if (shakeResetTimer) {
    clearTimeout(shakeResetTimer);
    shakeResetTimer = null;
  }
  if (autoPlayTimer) {
    clearTimeout(autoPlayTimer);
    autoPlayTimer = null;
  }
}

// ============================================================
// Service Worker 註冊與離線狀態顯示
// ============================================================

function updateOfflineBadge(status, label) {
  const badge = $('offline-badge');
  if (!badge) return;
  badge.dataset.status = status;
  badge.textContent = label;
}

const SW_CACHE_NAME = 'wia-cache-v3';
const EXPECTED_AUDIO_COUNT = 549;
const EXPECTED_TOTAL_CACHE_COUNT = 564;

function getActiveGradeId() {
  return Storage.getActiveGradeId(state);
}

function getActiveGradeBucket() {
  return Storage.getGradeBucket(state, getActiveGradeId());
}

function getGradeMeta(gradeId = getActiveGradeId()) {
  const gid = Storage.normalizeGradeId(gradeId);
  return (
    curriculumIndex?.gradesById?.get(gid) ||
    (gid === '1'
      ? {
          id: '1',
          grade: 1,
          label: '國小一年級（入門）',
          shortLabel: '一年級',
          badge: '🌱',
          subtitle: '基礎問候、顏色數字、可愛動物，輕鬆開口學英文！',
        }
      : {
          id: '4',
          grade: 4,
          label: '國小四年級（康軒主題）',
          shortLabel: '四年級',
          badge: '🚀',
          subtitle: '校園作息、居家城鎮、四季天氣，挑戰拼字與句型火車！',
        })
  );
}

function syncGradeSelectors(gradeId = getActiveGradeId()) {
  const gid = Storage.normalizeGradeId(gradeId);
  const mapSelect = $('select-grade');
  if (mapSelect && mapSelect.value !== gid) {
    mapSelect.value = gid;
  }
  const parentSelect = $('parent-select-grade');
  if (parentSelect && parentSelect.value !== gid) {
    parentSelect.value = gid;
  }
}

function switchGrade(targetGradeId) {
  if (!state) return;
  const prevGrade = getActiveGradeId();
  const nextGrade = Storage.normalizeGradeId(targetGradeId);

  if (prevGrade === nextGrade) {
    syncGradeSelectors(nextGrade);
    return;
  }

  AudioEngine.stopAudio();
  AudioEngine.clearRecording();
  clearPlayTimers();

  // 若正在遊玩中，先把進度安全存進原年級斷點
  if (activeView === 'play' && playCtx && !playCtx.completed) {
    persistResumeSession(true);
    playCtx = null;
  }

  Storage.setActiveGrade(state, nextGrade);
  currentIslandId = null;
  Storage.saveState(state);
  syncGradeSelectors(nextGrade);

  const meta = getGradeMeta(nextGrade);
  if (activeView === 'parent') {
    renderParentView();
  } else {
    closeAllModals();
    renderMapView();
  }
  showToast(`已切換至：${meta.badge} ${meta.label}`, 'info');
}

function normalizeSpeed(speed) {
  return speed === 'half' || speed === 'slow' ? speed : 'normal';
}

function getAudioUrlForSpeed(item, speed) {
  if (!item) return '';
  const s = normalizeSpeed(speed);
  if (s === 'half') return item.audioHalf || item.audioSlow || item.audioNormal || '';
  if (s === 'slow') return item.audioSlow || item.audioNormal || '';
  return item.audioNormal || '';
}

function syncAudioSpeedButtonsInDom(speed) {
  const cur = normalizeSpeed(speed);
  document.querySelectorAll('.btn-audio[data-speed], .btn-speed-pill[data-speed]').forEach((btn) => {
    const active = btn.dataset.speed === cur;
    btn.classList.toggle('is-active', active);
    btn.setAttribute('aria-pressed', active ? 'true' : 'false');
  });
}

async function checkDirectCacheStatus() {
  if (!('caches' in window)) return;
  try {
    const cache = await caches.open(SW_CACHE_NAME);
    const keys = await cache.keys();
    if (keys.length >= EXPECTED_AUDIO_COUNT) {
      updateOfflineBadge(navigator.onLine ? 'ready' : 'offline', navigator.onLine ? '離線已就緒' : '離線模式');
    } else if (keys.length > 0) {
      updateOfflineBadge('loading', `離線準備中 (${keys.length}/${EXPECTED_TOTAL_CACHE_COUNT})`);
    }
  } catch {
    // 忽略
  }
}

async function registerServiceWorker() {
  if (!('serviceWorker' in navigator)) {
    updateOfflineBadge('ready', '本機模式');
    return;
  }

  navigator.serviceWorker.addEventListener('message', (event) => {
    const data = event.data;
    if (!data || typeof data !== 'object') return;
    if (data.type === 'SW_CACHE_PROGRESS') {
      const pct = data.total > 0 ? Math.min(99, Math.round((data.cached / data.total) * 100)) : 50;
      updateOfflineBadge('loading', `離線快取 ${pct}%`);
    } else if (data.type === 'SW_CACHE_READY') {
      updateOfflineBadge(
        navigator.onLine ? 'ready' : 'offline',
        navigator.onLine ? '離線已就緒' : '離線模式'
      );
    } else if (data.type === 'SW_CACHE_STATUS') {
      if (data.audioReady || data.ready) {
        updateOfflineBadge(
          navigator.onLine ? 'ready' : 'offline',
          navigator.onLine ? '離線已就緒' : '離線模式'
        );
      }
    }
  });

  window.addEventListener('online', () => {
    updateOfflineBadge('ready', '離線已就緒');
  });
  window.addEventListener('offline', () => {
    updateOfflineBadge('offline', '離線模式');
  });

  try {
    const reg = await navigator.serviceWorker.register('./sw.js', { scope: './' });
    reg.update().catch(() => {});
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      checkDirectCacheStatus();
    });
    if (navigator.serviceWorker.controller) {
      navigator.serviceWorker.controller.postMessage({ type: 'CHECK_CACHE_STATUS' });
    } else if (reg.active) {
      reg.active.postMessage({ type: 'CHECK_CACHE_STATUS' });
    }
    checkDirectCacheStatus();
  } catch {
    updateOfflineBadge(navigator.onLine ? 'ready' : 'offline', navigator.onLine ? '線上模式' : '離線模式');
  }
}

// ============================================================
// 頂部狀態列與 View 切換
// ============================================================

function renderHeaderStats() {
  const bucket = getActiveGradeBucket();
  const starsEl = $('stat-stars');
  const streakEl = $('stat-streak');
  const timerEl = $('stat-timer');
  if (starsEl) starsEl.textContent = String(bucket.totalStars || 0);
  if (streakEl) streakEl.textContent = String(state.profile.streakDays);
  if (timerEl) timerEl.textContent = formatMMSS(state.profile.sessionPlayedSec);
}

function showView(viewName) {
  activeView = viewName;
  const views = {
    map: $('view-map'),
    island: $('view-island'),
    play: $('view-play'),
    parent: $('view-parent'),
  };
  for (const [name, el] of Object.entries(views)) {
    if (el) el.hidden = name !== viewName;
  }
  window.scrollTo?.({ top: 0, behavior: 'instant' });
}

function closeAllModals() {
  for (const id of ['modal-reward', 'modal-eye-rest', 'modal-parent-gate', 'modal-confirm']) {
    const el = $(id);
    if (el) el.hidden = true;
  }
}

// ============================================================
// 主頁（地圖）、主題島與家長區渲染
// ============================================================

function buildResumeBannerMeta(session) {
  if (session.mode === 'warmup') {
    const total = Array.isArray(session.warmupQueue) ? session.warmupQueue.length : 0;
    const current = Math.min(session.questionIndex + 1, Math.max(1, total));
    return {
      islandName: '今日錯題暖身',
      levelTitle: '小怪獸複習挑戰',
      stageLabel: '錯題暖身',
      progressText: `第 ${current} / ${Math.max(1, total)} 題`,
    };
  }

  const island = curriculumIndex.islandsById.get(session.islandId);
  const level = curriculumIndex.levelsById.get(session.levelId);
  const wordCount = Array.isArray(level?.wordIds) ? level.wordIds.length : 5;
  const sentenceCount = Array.isArray(level?.sentenceIds) ? level.sentenceIds.length : 2;
  const stageCounts = [wordCount, wordCount, 1, wordCount, sentenceCount];
  const totalSteps = stageCounts.reduce((sum, n) => sum + n, 0);
  let stepIndex = 0;
  for (let s = 0; s < session.stageIndex && s < stageCounts.length; s += 1) {
    stepIndex += stageCounts[s];
  }
  stepIndex += session.questionIndex;

  return {
    islandName: island ? island.name : '單字探險島',
    levelTitle: level ? `第 ${level.order} 關・${level.title}` : '探險關卡',
    stageLabel: Games.STAGE_LABELS[session.stageIndex] || '探險中',
    progressText: `第 ${Math.min(totalSteps, stepIndex + 1)} / ${totalSteps} 步`,
  };
}

function buildWarmupBannerItems(gradeId = getActiveGradeId()) {
  const gid = Storage.normalizeGradeId(gradeId);
  const bucket = Storage.getGradeBucket(state, gid);
  const due = SRS.getDueWarmupItems(bucket.srs, Date.now(), 5);
  const items = [];
  for (const rec of due) {
    if (rec.itemType === 'sentence') {
      const sentence = curriculumIndex.sentencesById.get(rec.itemId);
      if (!sentence || Games.normalizeGradeKey(sentence.grade ?? '4') !== gid) continue;
      items.push({
        itemId: rec.itemId,
        itemType: 'sentence',
        label: sentence.en,
        zh: sentence.zh,
        wrongCount: rec.wrongCount,
      });
    } else {
      const word = curriculumIndex.wordsById.get(rec.itemId);
      if (!word || Games.normalizeGradeKey(word.grade ?? '4') !== gid) continue;
      items.push({
        itemId: rec.itemId,
        itemType: 'word',
        label: word.word,
        zh: word.zh,
        wrongCount: rec.wrongCount,
      });
    }
  }
  return items;
}

function renderMapView() {
  const gradeId = getActiveGradeId();
  const bucket = Storage.getGradeBucket(state, gradeId);
  const gradeMeta = getGradeMeta(gradeId);

  renderHeaderStats();
  syncGradeSelectors(gradeId);

  const heroSubtitleEl = $('map-hero-subtitle');
  if (heroSubtitleEl && gradeMeta?.subtitle) {
    heroSubtitleEl.textContent = `${gradeMeta.badge} ${gradeMeta.label}：${gradeMeta.subtitle}`;
  }

  // 斷點續玩橫幅（嚴格限定目前年級）
  const resumeEl = $('resume-banner');
  if (resumeEl) {
    const session = bucket.resumeSession;
    const resumeLevel = session?.levelId ? curriculumIndex.levelsById.get(session.levelId) : null;
    const levelMatchesGrade = Boolean(
      resumeLevel && Games.normalizeGradeKey(resumeLevel.grade ?? '4') === gradeId
    );
    const isValidResume =
      session &&
      session.active &&
      ((session.mode === 'level' && levelMatchesGrade) ||
        (session.mode === 'warmup' && Array.isArray(session.warmupQueue) && session.warmupQueue.length > 0));

    if (isValidResume) {
      resumeEl.innerHTML = T.renderResumeBanner(session, buildResumeBannerMeta(session));
      resumeEl.hidden = false;
    } else {
      resumeEl.innerHTML = '';
      resumeEl.hidden = true;
    }
  }

  // 今日錯題暖身橫幅（嚴格限定目前年級）
  const warmupEl = $('warmup-banner');
  if (warmupEl) {
    const dueItems = buildWarmupBannerItems(gradeId);
    if (dueItems.length > 0) {
      warmupEl.innerHTML = T.renderWarmupBanner(dueItems);
      warmupEl.hidden = false;
    } else {
      warmupEl.innerHTML = '';
      warmupEl.hidden = true;
    }
  }

  // 選定年級的 3 座主題島卡片
  const gridEl = $('island-grid');
  if (gridEl) {
    const gradeIslands = curriculumIndex.islandsByGrade.get(gradeId) || [];
    const summaries = Games.computeIslandSummaries(gradeIslands, bucket.levelProgress, gradeId);
    gridEl.innerHTML = T.renderIslandGrid(gradeIslands, summaries);
  }

  showView('map');
}

function renderIslandView(islandId) {
  const island = curriculumIndex.islandsById.get(islandId);
  if (!island) {
    renderMapView();
    return;
  }
  const islandGrade = Games.normalizeGradeKey(island.grade ?? '4');
  if (getActiveGradeId() !== islandGrade) {
    Storage.setActiveGrade(state, islandGrade);
    Storage.saveState(state);
    syncGradeSelectors(islandGrade);
  }

  const bucket = Storage.getGradeBucket(state, islandGrade);
  currentIslandId = islandId;
  renderHeaderStats();

  const gradeIslands = curriculumIndex.islandsByGrade.get(islandGrade) || [];
  const summaries = Games.computeIslandSummaries(gradeIslands, bucket.levelProgress, islandGrade);
  const levels = curriculumIndex.levelsByIsland.get(islandId) || [];
  const levelProgressMap = Games.computeLevelProgressMap(levels, bucket.levelProgress);

  const headerEl = $('island-detail-header');
  if (headerEl) {
    headerEl.innerHTML = T.renderIslandHeader(island, summaries[islandId]);
  }
  const listEl = $('level-list');
  if (listEl) {
    listEl.innerHTML = T.renderLevelList(island, levels, levelProgressMap);
  }

  showView('island');
}

function renderParentView() {
  const gradeId = getActiveGradeId();
  const bucket = Storage.getGradeBucket(state, gradeId);
  const gradeMeta = getGradeMeta(gradeId);
  renderHeaderStats();

  const stats = Games.computeParentStats(curriculumIndex, bucket, state.profile, gradeId);

  const now = Date.now();
  const wrongItems = SRS.getWrongItemsRanked(bucket.srs)
    .map((rec) => {
      const item =
        rec.itemType === 'sentence'
          ? curriculumIndex.sentencesById.get(rec.itemId)
          : curriculumIndex.wordsById.get(rec.itemId);
      if (!item || Games.normalizeGradeKey(item.grade ?? '4') !== gradeId) return null;
      return {
        itemId: rec.itemId,
        itemType: rec.itemType,
        text: rec.itemType === 'sentence' ? item.en : item.word,
        zh: item.zh,
        emoji: item.emoji,
        wrongCount: rec.wrongCount,
        box: rec.box,
        nextReviewLabel: SRS.formatNextReviewLabel(rec, now),
        audioNormal: item.audioNormal,
        audioSlow: item.audioSlow,
        audioHalf: item.audioHalf,
      };
    })
    .filter(Boolean);

  const container = $('parent-content');
  if (container) {
    container.innerHTML = T.renderParentView(
      stats,
      wrongItems,
      {
        eyeRestMinutes: state.settings.eyeRestMinutes,
        selectedGrade: gradeId,
      },
      gradeMeta
    );
  }

  syncGradeSelectors(gradeId);
  showView('parent');
}

// ============================================================
// 遊玩引擎（5 關卡階段 + 錯題暖身）
// ============================================================

function getCurrentQuestionDescriptor() {
  if (!playCtx) return null;
  if (playCtx.mode === 'warmup') {
    const entry = playCtx.warmupEntries[playCtx.questionIndex];
    if (!entry) return null;
    return {
      stageType: entry.stageType,
      question: entry.question,
    };
  }
  const stageQuestions = playCtx.stages[playCtx.stageIndex];
  if (!stageQuestions) return null;
  const question = stageQuestions[playCtx.questionIndex];
  if (!question) return null;
  return {
    stageType: Games.STAGE_TYPES[playCtx.stageIndex],
    question,
  };
}

function initCurrentQuestionState() {
  AudioEngine.stopAudio();
  AudioEngine.clearRecording();
  clearPlayTimers();
  setPlayFeedback('');

  const desc = getCurrentQuestionDescriptor();
  if (!desc) return;

  switch (desc.stageType) {
    case 'flashcard':
      playCtx.qState = Games.createFlashcardState(AudioEngine.isMicSupported());
      break;
    case 'listening':
      playCtx.qState = Games.createListeningState();
      break;
    case 'matching':
      playCtx.qState = Games.createMatchingState();
      break;
    case 'spelling':
      playCtx.qState = Games.createSpellingState(desc.question.target);
      break;
    case 'sentence':
      playCtx.qState = Games.createSentenceState(desc.question.target);
      break;
    default:
      playCtx.qState = {};
      break;
  }
}

function getNextPosition(ctx) {
  if (ctx.mode === 'warmup') {
    const nextQ = ctx.questionIndex + 1;
    if (nextQ < ctx.warmupEntries.length) {
      return { done: false, stageIndex: 0, questionIndex: nextQ };
    }
    return { done: true, stageIndex: 0, questionIndex: ctx.questionIndex };
  }

  const stageLen = ctx.stages[ctx.stageIndex]?.length || 0;
  if (ctx.questionIndex + 1 < stageLen) {
    return { done: false, stageIndex: ctx.stageIndex, questionIndex: ctx.questionIndex + 1 };
  }
  if (ctx.stageIndex + 1 < ctx.stages.length) {
    return { done: false, stageIndex: ctx.stageIndex + 1, questionIndex: 0 };
  }
  return { done: true, stageIndex: ctx.stageIndex, questionIndex: ctx.questionIndex };
}

function persistResumeSession(useNextIfSolved = false) {
  if (!playCtx || playCtx.completed) return;

  let stageIndex = playCtx.stageIndex;
  let questionIndex = playCtx.questionIndex;

  if (useNextIfSolved && playCtx.qState?.solved) {
    const next = getNextPosition(playCtx);
    if (!next.done) {
      stageIndex = next.stageIndex;
      questionIndex = next.questionIndex;
    }
  }

  const bucket = Storage.getGradeBucket(state, playCtx.gradeId);
  bucket.resumeSession = {
    active: true,
    mode: playCtx.mode,
    islandId: playCtx.islandId,
    levelId: playCtx.levelId,
    stageIndex,
    questionIndex,
    totalCorrect: playCtx.totalCorrect,
    totalGraded: playCtx.totalGraded,
    wrongItemIds: [...playCtx.wrongItemIds],
    ...(playCtx.mode === 'warmup' ? { warmupQueue: playCtx.warmupQueue } : {}),
    updatedAt: Date.now(),
  };

  Storage.saveState(state);
}

function scheduleAutoPlayCurrentQuestion() {
  if (!state.settings.autoPlayAudio || !playCtx) return;
  const desc = getCurrentQuestionDescriptor();
  if (!desc) return;

  let audioUrl = '';
  let fallbackText = '';
  const speed = normalizeSpeed(state.settings.defaultSpeed);

  if (desc.stageType === 'flashcard') {
    audioUrl = getAudioUrlForSpeed(desc.question.word, speed);
    fallbackText = desc.question.word.word;
  } else if (desc.stageType === 'listening') {
    audioUrl = getAudioUrlForSpeed(desc.question.target, speed);
    fallbackText = desc.question.target.word;
  } else if (desc.stageType === 'spelling') {
    audioUrl = getAudioUrlForSpeed(desc.question.target, speed);
    fallbackText = desc.question.target.word;
  } else if (desc.stageType === 'sentence') {
    audioUrl = getAudioUrlForSpeed(desc.question.target, speed);
    fallbackText = desc.question.target.en;
  } else {
    return;
  }

  if (autoPlayTimer) clearTimeout(autoPlayTimer);
  autoPlayTimer = setTimeout(() => {
    AudioEngine.playAudio({ url: audioUrl, speed, fallbackText });
  }, 180);
}

function renderPlayView() {
  if (!playCtx) return;
  const desc = getCurrentQuestionDescriptor();
  if (!desc) return;

  renderHeaderStats();

  // 頂部進度列
  const topbarEl = $('play-topbar');
  if (topbarEl) {
    let headerState;
    if (playCtx.mode === 'warmup') {
      const stageLabelMap = {
        listening: '聽音暖身',
        spelling: '拼字暖身',
        sentence: '句型暖身',
      };
      headerState = {
        mode: 'warmup',
        title: '今日錯題暖身',
        stageIndex: 0,
        stageLabel: stageLabelMap[desc.stageType] || '錯題暖身',
        stages: ['錯題暖身'],
        stepIndex: playCtx.questionIndex,
        totalSteps: playCtx.warmupEntries.length,
      };
    } else {
      const { stepIndex, totalSteps } = Games.computeLevelStepProgress(
        playCtx.stages,
        playCtx.stageIndex,
        playCtx.questionIndex
      );
      headerState = {
        mode: 'level',
        title: playCtx.title,
        stageIndex: playCtx.stageIndex,
        stageLabel: Games.STAGE_LABELS[playCtx.stageIndex],
        stages: Games.STAGE_LABELS,
        stepIndex,
        totalSteps,
      };
    }
    topbarEl.innerHTML = T.renderPlayHeader(headerState);
  }

  // 主題題目區
  const stageBodyEl = $('play-stage-body');
  if (stageBodyEl) {
    const viewState = {
      ...(playCtx.qState || {}),
      activeSpeed: normalizeSpeed(state.settings.defaultSpeed),
    };
    switch (desc.stageType) {
      case 'flashcard':
        stageBodyEl.innerHTML = T.renderStageFlashcard(desc.question, viewState);
        break;
      case 'listening':
        stageBodyEl.innerHTML = T.renderStageListening(desc.question, viewState);
        break;
      case 'matching':
        stageBodyEl.innerHTML = T.renderStageMatching(desc.question, viewState);
        break;
      case 'spelling':
        stageBodyEl.innerHTML = T.renderStageSpelling(desc.question, viewState);
        break;
      case 'sentence':
        stageBodyEl.innerHTML = T.renderStageSentence(desc.question, viewState);
        break;
      default:
        stageBodyEl.innerHTML = '';
        break;
    }
  }

  showView('play');
}

function startLevel(levelId, resumeData = null) {
  const level = curriculumIndex.levelsById.get(levelId);
  if (!level) {
    showToast('找不到這個關卡喔！', 'warning');
    return;
  }

  const levelGrade = Games.normalizeGradeKey(
    level.grade ?? curriculumIndex.islandsById.get(level.islandId)?.grade ?? getActiveGradeId()
  );
  if (getActiveGradeId() !== levelGrade) {
    Storage.setActiveGrade(state, levelGrade);
    syncGradeSelectors(levelGrade);
  }

  closeAllModals();
  currentIslandId = level.islandId;
  Storage.touchDailyActivity(state);

  const stages = Games.buildLevelStages(level, curriculumIndex);
  const safeStageIdx = resumeData
    ? Math.max(0, Math.min(stages.length - 1, resumeData.stageIndex || 0))
    : 0;
  const maxQ = Math.max(0, (stages[safeStageIdx]?.length || 1) - 1);
  const safeQIdx = resumeData
    ? Math.max(0, Math.min(maxQ, resumeData.questionIndex || 0))
    : 0;

  playCtx = {
    mode: 'level',
    gradeId: levelGrade,
    islandId: level.islandId,
    levelId: level.id,
    title: `第 ${level.order} 關・${level.title}`,
    stages,
    stageIndex: safeStageIdx,
    questionIndex: safeQIdx,
    totalCorrect: resumeData ? resumeData.totalCorrect || 0 : 0,
    totalGraded: resumeData ? resumeData.totalGraded || 0 : 0,
    wrongItemIds: resumeData && Array.isArray(resumeData.wrongItemIds) ? [...resumeData.wrongItemIds] : [],
    qState: null,
    completed: false,
  };

  initCurrentQuestionState();
  persistResumeSession(false);
  renderPlayView();
  scheduleAutoPlayCurrentQuestion();
}

function startWarmup(resumeData = null) {
  const gradeId = getActiveGradeId();
  const bucket = Storage.getGradeBucket(state, gradeId);
  let warmupQueue;
  if (resumeData && Array.isArray(resumeData.warmupQueue) && resumeData.warmupQueue.length > 0) {
    warmupQueue = resumeData.warmupQueue;
  } else {
    const dueRecords = SRS.getDueWarmupItems(bucket.srs, Date.now(), 5);
    warmupQueue = Games.buildWarmupQueue(dueRecords, curriculumIndex, gradeId);
  }

  if (!warmupQueue || warmupQueue.length === 0) {
    showToast('今天沒有待複習的錯題，去島嶼探險吧！', 'info');
    return;
  }

  const warmupEntries = warmupQueue
    .map((item, idx) => Games.buildWarmupQuestionEntry(item, curriculumIndex, idx, warmupQueue.length))
    .filter(Boolean);

  if (warmupEntries.length === 0) {
    showToast('題目資料載入異常，請回到地圖重試。', 'warning');
    return;
  }

  closeAllModals();
  Storage.touchDailyActivity(state);

  const safeQIdx = resumeData
    ? Math.max(0, Math.min(warmupEntries.length - 1, resumeData.questionIndex || 0))
    : 0;

  playCtx = {
    mode: 'warmup',
    gradeId,
    islandId: null,
    levelId: null,
    title: '今日錯題暖身',
    warmupQueue,
    warmupEntries,
    stageIndex: 0,
    questionIndex: safeQIdx,
    totalCorrect: resumeData ? resumeData.totalCorrect || 0 : 0,
    totalGraded: resumeData ? resumeData.totalGraded || 0 : 0,
    wrongItemIds: resumeData && Array.isArray(resumeData.wrongItemIds) ? [...resumeData.wrongItemIds] : [],
    qState: null,
    completed: false,
  };

  initCurrentQuestionState();
  persistResumeSession(false);
  renderPlayView();
  scheduleAutoPlayCurrentQuestion();
}

function advancePlay() {
  if (!playCtx) return;
  const next = getNextPosition(playCtx);
  if (next.done) {
    finishPlaySession();
    return;
  }

  playCtx.stageIndex = next.stageIndex;
  playCtx.questionIndex = next.questionIndex;
  initCurrentQuestionState();
  persistResumeSession(false);
  renderPlayView();
  scheduleAutoPlayCurrentQuestion();
}

function finishPlaySession() {
  if (!playCtx || playCtx.completed) return;
  playCtx.completed = true;
  AudioEngine.stopAudio();
  AudioEngine.clearRecording();
  clearPlayTimers();

  const playGradeId = Storage.normalizeGradeId(playCtx.gradeId ?? getActiveGradeId());
  const bucket = Storage.getGradeBucket(state, playGradeId);
  const { accuracy, stars } = Games.calculateStars(playCtx.totalCorrect, playCtx.totalGraded);
  let earnedStars = 0;
  let badgeUnlocked = null;
  let nextLevelId = null;

  if (playCtx.mode === 'level') {
    const island = curriculumIndex.islandsById.get(playCtx.islandId);
    const gradeIslands = curriculumIndex.islandsByGrade.get(playGradeId) || [];
    const summariesBefore = Games.computeIslandSummaries(gradeIslands, bucket.levelProgress, playGradeId);
    const hadBadgeBefore = Boolean(island && summariesBefore[island.id]?.badgeUnlocked);

    const prev = bucket.levelProgress[playCtx.levelId] || {
      completed: false,
      bestStars: 0,
      bestAccuracy: 0,
      attempts: 0,
      lastPlayedAt: 0,
    };

    const starGain = Math.max(0, stars - prev.bestStars);
    earnedStars = starGain;
    bucket.totalStars += starGain;

    bucket.levelProgress[playCtx.levelId] = {
      completed: true,
      bestStars: Math.max(prev.bestStars, stars),
      bestAccuracy: Math.max(prev.bestAccuracy, accuracy),
      attempts: prev.attempts + 1,
      lastPlayedAt: Date.now(),
    };

    const summariesAfter = Games.computeIslandSummaries(gradeIslands, bucket.levelProgress, playGradeId);
    if (island && !hadBadgeBefore && summariesAfter[island.id]?.badgeUnlocked) {
      badgeUnlocked = {
        name: island.badgeName,
        emoji: island.badgeEmoji,
      };
    }

    nextLevelId = Games.getNextLevelId(curriculumIndex, playCtx.levelId);
  } else {
    // 暖身模式：固定給予星等獎勵鼓勵複習
    earnedStars = stars;
    bucket.totalStars += earnedStars;
    bucket.completedWarmups += 1;
  }

  bucket.resumeSession = null;
  Storage.touchDailyActivity(state);
  Storage.saveState(state);
  renderHeaderStats();

  AudioEngine.playSfx('fanfare');

  const modal = $('modal-reward');
  const body = $('modal-reward-body');
  if (modal && body) {
    body.innerHTML = T.renderRewardModal({
      mode: playCtx.mode,
      title: playCtx.title,
      stars,
      accuracy,
      earnedStars,
      islandId: playCtx.islandId,
      levelId: playCtx.levelId,
      nextLevelId,
      badgeUnlocked,
    });
    modal.hidden = false;
  }
}

// ============================================================
// 5 種題型互動處理器
// ============================================================

async function handleToggleRecord() {
  if (!playCtx) return;
  const desc = getCurrentQuestionDescriptor();
  if (!desc || desc.stageType !== 'flashcard') return;

  if (AudioEngine.isRecording()) {
    AudioEngine.stopRecording();
    return;
  }

  const targetWord = desc.question.word.word;
  playCtx.qState.isRecording = true;
  playCtx.qState.encourageText = '錄音中... 請大聲念出來，念完再點一次停止！';
  renderPlayView();

  const res = await AudioEngine.startRecording({
    targetWord,
    onComplete: ({ hasRecording, speechMatch }) => {
      if (!playCtx || getCurrentQuestionDescriptor()?.stageType !== 'flashcard') return;
      playCtx.qState.isRecording = false;
      playCtx.qState.hasRecording = hasRecording;
      playCtx.qState.speechMatch = speechMatch;
      if (speechMatch === 'matched') {
        playCtx.qState.encourageText = '念得超標準！可以點「聽我的聲音」聽聽看喔！';
        AudioEngine.playSfx('correct');
      } else if (hasRecording) {
        playCtx.qState.encourageText = '聲音好清楚！太棒了！可以點「聽我的聲音」聽聽看喔！';
      } else {
        playCtx.qState.encourageText = '大聲念出來最棒了！準備好就點下方按鈕前進吧！';
      }
      renderPlayView();
    },
  });

  if (!res.ok) {
    playCtx.qState.isRecording = false;
    playCtx.qState.micSupported = res.reason !== 'unsupported';
    playCtx.qState.speechMatch = 'unsupported';
    playCtx.qState.encourageText = res.message;
    renderPlayView();
  }
}

function handleChooseListening(wordId) {
  if (!playCtx || !wordId) return;
  const desc = getCurrentQuestionDescriptor();
  if (!desc || desc.stageType !== 'listening' || playCtx.qState.solved) return;

  const target = desc.question.target;
  const isCorrect = wordId === target.id;

  if (!playCtx.qState.firstAttemptRecorded) {
    const bucket = Storage.getGradeBucket(state, playCtx.gradeId);
    playCtx.qState.firstAttemptRecorded = true;
    playCtx.totalGraded += 1;
    SRS.recordAnswer(bucket.srs, {
      itemId: target.id,
      itemType: 'word',
      isCorrect,
    });
    if (isCorrect) {
      playCtx.totalCorrect += 1;
    } else if (!playCtx.wrongItemIds.includes(target.id)) {
      playCtx.wrongItemIds.push(target.id);
    }
    Storage.saveState(state);
  }

  playCtx.qState.selectedId = wordId;

  if (isCorrect) {
    playCtx.qState.solved = true;
    AudioEngine.playSfx('correct');
    setPlayFeedback(`太棒了！就是 ${target.word}（${target.zh}）！`, 'success');
    persistResumeSession(true);
    renderPlayView();
  } else {
    if (!playCtx.qState.wrongIds.includes(wordId)) {
      playCtx.qState.wrongIds.push(wordId);
    }
    AudioEngine.playSfx('wrong');
    setPlayFeedback('再仔細聽一次發音，換一張圖卡試試看喔！', 'hint');
    renderPlayView();
    const retrySpeed = normalizeSpeed(state.settings.defaultSpeed);
    AudioEngine.playAudio({
      url: getAudioUrlForSpeed(target, retrySpeed),
      speed: retrySpeed,
      fallbackText: target.word,
    });
  }
}

function handleFlipCard(cardId) {
  if (!playCtx || !cardId) return;
  const desc = getCurrentQuestionDescriptor();
  if (!desc || desc.stageType !== 'matching') return;

  const qState = playCtx.qState;
  if (qState.solved || qState.lockInput) return;

  const card = desc.question.cards.find((c) => c.cardId === cardId);
  if (!card) return;
  if (qState.flippedIds.includes(cardId) || qState.matchedPairIds.includes(card.pairId)) return;

  // 每次翻牌依使用者選定的語速自動播放該單字發音
  const wordItem = curriculumIndex.wordsById.get(card.pairId);
  AudioEngine.playSfx('flip');
  if (wordItem) {
    const flipSpeed = normalizeSpeed(state.settings.defaultSpeed);
    AudioEngine.playAudio({
      url: getAudioUrlForSpeed(wordItem, flipSpeed),
      speed: flipSpeed,
      fallbackText: wordItem.word,
    });
  }

  qState.flippedIds.push(cardId);
  renderPlayView();

  if (qState.flippedIds.length < 2) return;

  const [firstId, secondId] = qState.flippedIds;
  const firstCard = desc.question.cards.find((c) => c.cardId === firstId);
  const secondCard = desc.question.cards.find((c) => c.cardId === secondId);

  if (firstCard && secondCard && firstCard.pairId === secondCard.pairId) {
    qState.matchedPairIds.push(firstCard.pairId);
    qState.flippedIds = [];
    qState.mismatchIds = [];
    AudioEngine.playSfx('correct');

    if (qState.matchedPairIds.length >= desc.question.totalPairs) {
      qState.solved = true;
      playCtx.totalGraded += 1;
      if (qState.mismatchCount <= 2) {
        playCtx.totalCorrect += 1;
      }
      setPlayFeedback('全部配對成功！你的記憶力超強！', 'success');
      persistResumeSession(true);
    } else {
      setPlayFeedback(`配對成功！${firstCard.word} = ${firstCard.zh}`, 'success');
    }
    renderPlayView();
  } else {
    qState.lockInput = true;
    qState.mismatchIds = [firstId, secondId];
    qState.mismatchCount += 1;

    // 單一單字在翻牌錯 ≥2 次記錄該字 SRS 答錯
    const bucket = Storage.getGradeBucket(state, playCtx.gradeId);
    const involvedWordIds = [firstCard?.pairId, secondCard?.pairId].filter(Boolean);
    let srsChanged = false;
    for (const wid of involvedWordIds) {
      qState.wrongByWord[wid] = (qState.wrongByWord[wid] || 0) + 1;
      if (qState.wrongByWord[wid] >= 2 && !qState.markedWrongWords[wid]) {
        qState.markedWrongWords[wid] = true;
        SRS.recordAnswer(bucket.srs, {
          itemId: wid,
          itemType: 'word',
          isCorrect: false,
        });
        if (!playCtx.wrongItemIds.includes(wid)) {
          playCtx.wrongItemIds.push(wid);
        }
        srsChanged = true;
      }
    }
    if (srsChanged) Storage.saveState(state);

    AudioEngine.playSfx('wrong');
    setPlayFeedback('這兩張不一樣喔，記住它們的位置再試一次！', 'hint');
    renderPlayView();

    const activePlayCtxRef = playCtx;
    matchingFlipTimer = setTimeout(() => {
      matchingFlipTimer = null;
      if (playCtx !== activePlayCtxRef || !playCtx.qState) return;
      playCtx.qState.flippedIds = [];
      playCtx.qState.mismatchIds = [];
      playCtx.qState.lockInput = false;
      renderPlayView();
    }, 700);
  }
}

function handleSpellingCheck() {
  if (!playCtx) return;
  const desc = getCurrentQuestionDescriptor();
  if (!desc || desc.stageType !== 'spelling' || playCtx.qState.solved) return;

  if (!Games.isSpellingComplete(playCtx.qState)) {
    AudioEngine.playSfx('wrong');
    setPlayFeedback('還有空格還沒填滿字母喔！', 'hint');
    return;
  }

  const target = desc.question.target;
  const isCorrect = Games.checkSpellingAnswer(desc.question, playCtx.qState);

  if (!playCtx.qState.firstAttemptRecorded) {
    const bucket = Storage.getGradeBucket(state, playCtx.gradeId);
    playCtx.qState.firstAttemptRecorded = true;
    playCtx.totalGraded += 1;
    SRS.recordAnswer(bucket.srs, {
      itemId: target.id,
      itemType: 'word',
      isCorrect,
    });
    if (isCorrect) {
      playCtx.totalCorrect += 1;
    } else if (!playCtx.wrongItemIds.includes(target.id)) {
      playCtx.wrongItemIds.push(target.id);
    }
    Storage.saveState(state);
  }

  if (isCorrect) {
    playCtx.qState.solved = true;
    playCtx.qState.shakeError = false;
    AudioEngine.playSfx('correct');
    setPlayFeedback(`拼對了！${target.word}（${target.zh}）超厲害！`, 'success');
    persistResumeSession(true);
    renderPlayView();
    setTimeout(() => {
      const sp = normalizeSpeed(state.settings.defaultSpeed);
      AudioEngine.playAudio({
        url: getAudioUrlForSpeed(target, sp),
        speed: sp,
        fallbackText: target.word,
      });
    }, 240);
  } else {
    playCtx.qState.shakeError = true;
    AudioEngine.playSfx('wrong');
    setPlayFeedback('差一點點！可以點已填入的字母退回，或按「💡 提示」幫忙喔！', 'hint');
    renderPlayView();
    if (shakeResetTimer) clearTimeout(shakeResetTimer);
    const ref = playCtx;
    shakeResetTimer = setTimeout(() => {
      if (playCtx === ref && playCtx.qState) {
        playCtx.qState.shakeError = false;
      }
    }, 360);
  }
}

function handleSentenceCheck() {
  if (!playCtx) return;
  const desc = getCurrentQuestionDescriptor();
  if (!desc || desc.stageType !== 'sentence' || playCtx.qState.solved) return;

  if (!Games.isSentenceComplete(playCtx.qState)) {
    AudioEngine.playSfx('wrong');
    setPlayFeedback('還有空車廂還沒放進字詞積木喔！', 'hint');
    return;
  }

  const target = desc.question.target;
  const isCorrect = Games.checkSentenceAnswer(desc.question, playCtx.qState);

  if (!playCtx.qState.firstAttemptRecorded) {
    const bucket = Storage.getGradeBucket(state, playCtx.gradeId);
    playCtx.qState.firstAttemptRecorded = true;
    playCtx.totalGraded += 1;
    SRS.recordAnswer(bucket.srs, {
      itemId: target.id,
      itemType: 'sentence',
      isCorrect,
    });
    if (isCorrect) {
      playCtx.totalCorrect += 1;
    } else if (!playCtx.wrongItemIds.includes(target.id)) {
      playCtx.wrongItemIds.push(target.id);
    }
    Storage.saveState(state);
  }

  if (isCorrect) {
    playCtx.qState.solved = true;
    playCtx.qState.shakeError = false;
    AudioEngine.playSfx('train');
    setPlayFeedback(`嗚嗚！小火車出發囉！${target.en}`, 'success');
    persistResumeSession(true);
    renderPlayView();
    setTimeout(() => {
      const sp = normalizeSpeed(state.settings.defaultSpeed);
      AudioEngine.playAudio({
        url: getAudioUrlForSpeed(target, sp),
        speed: sp,
        fallbackText: target.en,
      });
    }, 280);
  } else {
    playCtx.qState.shakeError = true;
    AudioEngine.playSfx('wrong');
    setPlayFeedback('車廂順序差一點點喔！再聽一次例句，點車廂調整看看吧！', 'hint');
    renderPlayView();
    const sp = normalizeSpeed(state.settings.defaultSpeed);
    AudioEngine.playAudio({
      url: getAudioUrlForSpeed(target, sp),
      speed: sp,
      fallbackText: target.en,
    });
    if (shakeResetTimer) clearTimeout(shakeResetTimer);
    const ref = playCtx;
    shakeResetTimer = setTimeout(() => {
      if (playCtx === ref && playCtx.qState) {
        playCtx.qState.shakeError = false;
      }
    }, 360);
  }
}

// ============================================================
// 15 分鐘護眼計時器與 Modal
// ============================================================

function openEyeRestModal() {
  AudioEngine.stopAudio();
  const modal = $('modal-eye-rest');
  const body = $('modal-eye-rest-body');
  if (!modal || !body) return;
  const minutesPlayed = Math.max(
    1,
    Math.round((state.profile.sessionPlayedSec || state.settings.eyeRestMinutes * 60) / 60)
  );
  body.innerHTML = T.renderEyeRestModal(minutesPlayed);
  modal.hidden = false;
}

function startEyeRestTimer() {
  if (eyeTimerInterval) clearInterval(eyeTimerInterval);
  eyeTimerInterval = setInterval(() => {
    if (!state) return;
    if (document.visibilityState !== 'visible') return;

    const eyeModal = $('modal-eye-rest');
    const gateModal = $('modal-parent-gate');
    const parentView = $('view-parent');
    if ((eyeModal && !eyeModal.hidden) || (gateModal && !gateModal.hidden) || (parentView && !parentView.hidden)) {
      return;
    }

    state.profile.todayPlayedSec += 1;
    state.profile.sessionPlayedSec += 1;
    playTickCounter += 1;

    const timerEl = $('stat-timer');
    if (timerEl) {
      timerEl.textContent = formatMMSS(state.profile.sessionPlayedSec);
    }

    const limitSec = (state.settings.eyeRestMinutes || 15) * 60;
    if (state.profile.sessionPlayedSec >= limitSec) {
      Storage.saveState(state);
      openEyeRestModal();
      return;
    }

    if (playTickCounter % 10 === 0) {
      Storage.saveState(state);
    }
  }, 1000);
}

// ============================================================
// 家長算術門鎖與二次確認 Modal
// ============================================================

function openParentGate() {
  AudioEngine.stopAudio();
  AudioEngine.clearRecording();

  const useMultiply = Math.random() >= 0.5;
  let a;
  let b;
  let op;
  let opLabel;
  let opWord;

  if (useMultiply) {
    a = 3 + Math.floor(Math.random() * 7); // 3..9
    b = 4 + Math.floor(Math.random() * 6); // 4..9
    op = '*';
    opLabel = '×';
    opWord = '乘';
    parentGateAnswer = a * b;
  } else {
    a = 12 + Math.floor(Math.random() * 28); // 12..39
    b = 11 + Math.floor(Math.random() * 19); // 11..29
    op = '+';
    opLabel = '+';
    opWord = '加';
    parentGateAnswer = a + b;
  }

  const questionEl = $('parent-gate-question');
  const inputEl = $('parent-gate-input');
  const errorEl = $('parent-gate-error');
  const modal = $('modal-parent-gate');

  if (questionEl) {
    questionEl.textContent = `${a} ${opLabel} ${b} = ?`;
    questionEl.dataset.questionA = String(a);
    questionEl.dataset.questionB = String(b);
    questionEl.dataset.questionOp = op;
    questionEl.setAttribute('aria-label', `家長驗證題：${a} ${opWord} ${b} 等於多少？`);
  }
  if (inputEl) inputEl.value = '';
  if (errorEl) {
    errorEl.textContent = '';
    errorEl.hidden = true;
  }
  if (modal) modal.hidden = false;
  if (inputEl) {
    setTimeout(() => inputEl.focus(), 50);
  }
}

function handleParentGateSubmit(event) {
  event.preventDefault();
  const inputEl = $('parent-gate-input');
  const errorEl = $('parent-gate-error');
  const modal = $('modal-parent-gate');
  if (!inputEl) return;

  const entered = Number.parseInt(String(inputEl.value).trim(), 10);
  if (Number.isNaN(entered) || entered !== parentGateAnswer) {
    if (errorEl) {
      errorEl.textContent = '答案不太對喔，請再算一次！';
      errorEl.hidden = false;
    }
    AudioEngine.playSfx('wrong');
    inputEl.select?.();
    inputEl.focus();
    return;
  }

  if (modal) modal.hidden = true;
  if (activeView === 'play' && playCtx && !playCtx.completed) {
    persistResumeSession(true);
  }
  renderParentView();
}

function openConfirmModal(title, message, actionKey) {
  pendingConfirmAction = actionKey;
  const titleEl = $('modal-confirm-title');
  const msgEl = $('modal-confirm-message');
  const modal = $('modal-confirm');
  if (titleEl) titleEl.textContent = title;
  if (msgEl) msgEl.textContent = message;
  if (modal) modal.hidden = false;
}

async function handleConfirmOk() {
  const modal = $('modal-confirm');
  if (modal) modal.hidden = true;
  const action = pendingConfirmAction;
  pendingConfirmAction = null;

  if (action === 'reset-grade-data') {
    const gradeId = getActiveGradeId();
    const meta = getGradeMeta(gradeId);
    Storage.resetGradeProgress(state, gradeId);
    await Storage.saveState(state);
    if (playCtx && playCtx.gradeId === gradeId) {
      playCtx = null;
    }
    renderHeaderStats();
    showToast(`已清除「${meta.shortLabel}」學習進度與錯題，其他年級不受影響！`, 'info');
    if (activeView === 'parent') {
      renderParentView();
    } else {
      renderMapView();
    }
  } else if (action === 'reset-all-data') {
    state = await Storage.resetState();
    Storage.touchDailyActivity(state);
    await Storage.saveState(state);
    playCtx = null;
    syncGradeSelectors(getActiveGradeId());
    renderHeaderStats();
    showToast('已清除全部年級學習紀錄，準備重新啟航！', 'info');
    if (activeView === 'parent') {
      renderParentView();
    } else {
      renderMapView();
    }
  }
}

async function handleImportJsonFile(event) {
  const input = event.target;
  const file = input?.files?.[0];
  if (!file) return;

  try {
    const text = await file.text();
    const result = await Storage.importBackupJsonText(text);
    if (!result.ok) {
      showToast(`匯入失敗：${result.error}`, 'error');
      return;
    }
    state = result.state;
    playCtx = null;
    syncGradeSelectors(getActiveGradeId());
    renderHeaderStats();
    renderParentView();
    showToast(
      result.sourceVersion === 1
        ? '舊版 v1 備份已自動遷移至四年級並還原成功！'
        : '備份還原成功！所有年級星等與錯題紀錄已恢復。',
      'success'
    );
  } catch {
    showToast('讀取備份檔案失敗，請確認檔案未毀損。', 'error');
  } finally {
    input.value = '';
  }
}

// ============================================================
// 全域點擊事件委派（覆蓋 spec.md 全部 35 個 data-action）
// ============================================================

function handleGlobalClick(event) {
  const target = event.target.closest('[data-action]');
  if (!target || target.disabled) return;

  AudioEngine.unlockAudio();
  const action = target.dataset.action;

  switch (action) {
    case 'go-home': {
      AudioEngine.stopAudio();
      AudioEngine.clearRecording();
      clearPlayTimers();
      if (activeView === 'play' && playCtx && !playCtx.completed) {
        persistResumeSession(true);
      }
      closeAllModals();
      renderMapView();
      break;
    }

    case 'go-island': {
      AudioEngine.stopAudio();
      AudioEngine.clearRecording();
      clearPlayTimers();
      closeAllModals();
      const islandId = target.dataset.islandId || currentIslandId || playCtx?.islandId;
      if (islandId) {
        renderIslandView(islandId);
      } else {
        renderMapView();
      }
      break;
    }

    case 'open-island': {
      const islandId = target.dataset.islandId;
      if (islandId) {
        AudioEngine.playSfx('tap');
        renderIslandView(islandId);
      }
      break;
    }

    case 'start-level':
    case 'next-level':
    case 'replay-level': {
      const levelId = target.dataset.levelId;
      if (levelId) {
        AudioEngine.playSfx('tap');
        startLevel(levelId);
      }
      break;
    }

    case 'resume-session': {
      const bucket = getActiveGradeBucket();
      if (!bucket.resumeSession || !bucket.resumeSession.active) return;
      AudioEngine.playSfx('tap');
      if (bucket.resumeSession.mode === 'warmup') {
        startWarmup(bucket.resumeSession);
      } else if (bucket.resumeSession.levelId) {
        startLevel(bucket.resumeSession.levelId, bucket.resumeSession);
      }
      break;
    }

    case 'discard-session': {
      const bucket = getActiveGradeBucket();
      bucket.resumeSession = null;
      Storage.saveState(state);
      renderMapView();
      showToast('已清除上次斷點，可以自由選擇關卡喔！', 'info');
      break;
    }

    case 'select-grade': {
      if (target.dataset.grade) {
        AudioEngine.playSfx('tap');
        switchGrade(target.dataset.grade);
      }
      break;
    }

    case 'start-warmup': {
      AudioEngine.playSfx('tap');
      startWarmup();
      break;
    }

    case 'pause-and-exit': {
      AudioEngine.stopAudio();
      AudioEngine.clearRecording();
      clearPlayTimers();
      const savedMode = playCtx?.mode;
      const savedIslandId = playCtx?.islandId;
      if (playCtx && !playCtx.completed) {
        persistResumeSession(true);
      }
      showToast('已自動存檔，下次可以繼續玩喔！', 'info');
      if (savedMode === 'level' && savedIslandId) {
        renderIslandView(savedIslandId);
      } else {
        renderMapView();
      }
      break;
    }

    case 'play-audio': {
      const url = target.dataset.audioUrl || '';
      const speed = normalizeSpeed(target.dataset.speed);
      const fallbackText = target.dataset.fallbackText || '';
      if (state.settings.defaultSpeed !== speed) {
        state.settings.defaultSpeed = speed;
        Storage.saveState(state);
      }
      syncAudioSpeedButtonsInDom(speed);
      AudioEngine.playAudio({ url, speed, fallbackText });
      break;
    }

    case 'set-speed': {
      const speed = normalizeSpeed(target.dataset.speed);
      state.settings.defaultSpeed = speed;
      Storage.saveState(state);
      syncAudioSpeedButtonsInDom(speed);
      AudioEngine.playSfx('tap');
      const speedNames = { normal: '1.0x 常速', slow: '0.75x 慢速', half: '0.5x 超慢速' };
      showToast(`已切換發音速度：${speedNames[speed]}`, 'info');
      break;
    }

    case 'toggle-record': {
      handleToggleRecord();
      break;
    }

    case 'play-recording': {
      AudioEngine.playRecording();
      break;
    }

    case 'flashcard-next': {
      AudioEngine.playSfx('tap');
      advancePlay();
      break;
    }

    case 'choose-listening': {
      handleChooseListening(target.dataset.wordId);
      break;
    }

    case 'flip-card': {
      handleFlipCard(target.dataset.cardId);
      break;
    }

    case 'pick-letter': {
      if (!playCtx || getCurrentQuestionDescriptor()?.stageType !== 'spelling') return;
      if (Games.pickSpellingTile(playCtx.qState, target.dataset.tileId)) {
        AudioEngine.playSfx('tap');
        setPlayFeedback('');
        renderPlayView();
      }
      break;
    }

    case 'remove-letter': {
      if (!playCtx || getCurrentQuestionDescriptor()?.stageType !== 'spelling') return;
      const slotIdx = Number.parseInt(target.dataset.slotIndex, 10);
      if (Games.removeSpellingSlot(playCtx.qState, slotIdx)) {
        AudioEngine.playSfx('tap');
        setPlayFeedback('');
        renderPlayView();
      }
      break;
    }

    case 'spelling-hint': {
      if (!playCtx) return;
      const desc = getCurrentQuestionDescriptor();
      if (!desc || desc.stageType !== 'spelling') return;
      if (Games.applySpellingHint(desc.question, playCtx.qState)) {
        AudioEngine.playSfx('hint');
        setPlayFeedback('小燈泡幫你放好一個正確字母囉！', 'info');
        renderPlayView();
      }
      break;
    }

    case 'spelling-clear': {
      if (!playCtx || getCurrentQuestionDescriptor()?.stageType !== 'spelling') return;
      if (Games.clearSpellingSlots(playCtx.qState)) {
        AudioEngine.playSfx('tap');
        setPlayFeedback('');
        renderPlayView();
      }
      break;
    }

    case 'spelling-check': {
      handleSpellingCheck();
      break;
    }

    case 'pick-token': {
      if (!playCtx || getCurrentQuestionDescriptor()?.stageType !== 'sentence') return;
      if (Games.pickSentenceToken(playCtx.qState, target.dataset.tokenId)) {
        AudioEngine.playSfx('tap');
        setPlayFeedback('');
        renderPlayView();
      }
      break;
    }

    case 'remove-token': {
      if (!playCtx || getCurrentQuestionDescriptor()?.stageType !== 'sentence') return;
      const slotIdx = Number.parseInt(target.dataset.slotIndex, 10);
      if (Games.removeSentenceSlot(playCtx.qState, slotIdx)) {
        AudioEngine.playSfx('tap');
        setPlayFeedback('');
        renderPlayView();
      }
      break;
    }

    case 'sentence-clear': {
      if (!playCtx || getCurrentQuestionDescriptor()?.stageType !== 'sentence') return;
      if (Games.clearSentenceSlots(playCtx.qState)) {
        AudioEngine.playSfx('tap');
        setPlayFeedback('');
        renderPlayView();
      }
      break;
    }

    case 'sentence-check': {
      handleSentenceCheck();
      break;
    }

    case 'next-question': {
      AudioEngine.playSfx('tap');
      advancePlay();
      break;
    }

    case 'resume-from-eye-rest': {
      state.profile.sessionPlayedSec = 0;
      Storage.saveState(state);
      renderHeaderStats();
      const modal = $('modal-eye-rest');
      if (modal) modal.hidden = true;
      showToast('眼睛充好電了，繼續探險吧！', 'success');
      break;
    }

    case 'finish-for-today': {
      state.profile.sessionPlayedSec = 0;
      if (activeView === 'play' && playCtx && !playCtx.completed) {
        persistResumeSession(true);
      } else {
        Storage.saveState(state);
      }
      AudioEngine.stopAudio();
      AudioEngine.clearRecording();
      clearPlayTimers();
      closeAllModals();
      renderMapView();
      showToast('今天表現很棒，明天再來探險喔！', 'success');
      break;
    }

    case 'open-parent-gate': {
      openParentGate();
      break;
    }

    case 'close-parent-gate': {
      const modal = $('modal-parent-gate');
      if (modal) modal.hidden = true;
      break;
    }

    case 'set-eye-limit': {
      const mins = Number.parseInt(target.dataset.minutes, 10);
      if ([10, 15, 20].includes(mins)) {
        state.settings.eyeRestMinutes = mins;
        Storage.saveState(state);
        renderParentView();
        showToast(`護眼提醒已設定為每 ${mins} 分鐘。`, 'success');
      }
      break;
    }

    case 'export-backup': {
      const filename = Storage.downloadBackupJson(state);
      showToast(`已匯出備份檔：${filename}`, 'success');
      break;
    }

    case 'trigger-import': {
      const input = $('input-import-json');
      if (input) {
        input.value = '';
        input.click();
      }
      break;
    }

    case 'reset-grade-data': {
      const meta = getGradeMeta(getActiveGradeId());
      openConfirmModal(
        `確定要清除「${meta.shortLabel}」進度嗎？`,
        `這只會清除「${meta.label}」的星星、通關紀錄、斷點與錯題本，另一個年級的進度與連續天數將完整保留。`,
        'reset-grade-data'
      );
      break;
    }

    case 'reset-all-data': {
      openConfirmModal(
        '確定要清除全部年級學習進度嗎？',
        '這會清除一年級與四年級的所有星星、通關紀錄、錯題本與連續天數，建議先匯出 JSON 備份喔！',
        'reset-all-data'
      );
      break;
    }

    case 'confirm-ok': {
      handleConfirmOk();
      break;
    }

    case 'confirm-cancel': {
      pendingConfirmAction = null;
      const modal = $('modal-confirm');
      if (modal) modal.hidden = true;
      break;
    }

    default:
      break;
  }
}

function handleGlobalChange(event) {
  const selectEl = event.target?.closest?.('select[data-action="change-grade"]');
  if (!selectEl) return;
  AudioEngine.unlockAudio();
  AudioEngine.playSfx('tap');
  switchGrade(selectEl.value);
}

// ============================================================
// 測試除錯介面（window.__WIA_DEBUG__，依 spec.md §3.3）
// ============================================================

function exposeDebugInterface() {
  window.__WIA_DEBUG__ = {
    getState() {
      return state ? JSON.parse(JSON.stringify(state)) : null;
    },
    setGrade(gradeId) {
      if (!state) return null;
      switchGrade(gradeId);
      return getActiveGradeId();
    },
    fastForwardDays(days) {
      if (!state) return 0;
      const numDays = Number(days);
      if (!Number.isFinite(numDays)) return 0;
      const deltaMs = numDays * SRS.DAY_MS;
      for (const gid of Storage.SUPPORTED_GRADES) {
        const bucket = Storage.getGradeBucket(state, gid);
        SRS.shiftAllTimestamps(bucket.srs, deltaMs);
      }
      Storage.saveState(state);
      if (activeView === 'map') {
        renderMapView();
      } else if (activeView === 'parent') {
        renderParentView();
      }
      return SRS.getDueWarmupItems(getActiveGradeBucket().srs, Date.now(), 5).length;
    },
    triggerEyeRestNow() {
      if (!state) return;
      state.profile.sessionPlayedSec = (state.settings.eyeRestMinutes || 15) * 60;
      Storage.saveState(state);
      renderHeaderStats();
      openEyeRestModal();
    },
  };
}

// ============================================================
// 啟動流程
// ============================================================

async function init() {
  registerServiceWorker();

  try {
    const response = await fetch('./data/curriculum.json');
    if (!response.ok) {
      throw new Error(`HTTP ${response.status}`);
    }
    curriculum = await response.json();
    curriculumIndex = Games.createCurriculumIndex(curriculum);
  } catch (err) {
    console.error('[WIA] 題庫載入失敗:', err);
    showToast('題庫載入失敗，請重新整理頁面。', 'error');
    return;
  }

  state = await Storage.loadState();
  Storage.touchDailyActivity(state);
  await Storage.saveState(state);

  // 事件綁定
  document.addEventListener('pointerdown', () => AudioEngine.unlockAudio(), { once: true });
  document.addEventListener('click', handleGlobalClick);
  document.addEventListener('change', handleGlobalChange);

  const gateForm = $('parent-gate-form');
  if (gateForm) {
    gateForm.addEventListener('submit', handleParentGateSubmit);
  }

  const importInput = $('input-import-json');
  if (importInput) {
    importInput.addEventListener('change', handleImportJsonFile);
  }

  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') {
      const gate = $('modal-parent-gate');
      const confirmModal = $('modal-confirm');
      if (gate && !gate.hidden) gate.hidden = true;
      if (confirmModal && !confirmModal.hidden) {
        pendingConfirmAction = null;
        confirmModal.hidden = true;
      }
    }
  });

  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden' && state) {
      Storage.saveState(state);
    }
  });

  exposeDebugInterface();
  startEyeRestTimer();
  renderMapView();
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', init);
} else {
  init();
}
