// 單字探險島 — 5 種關卡出題引擎、錯題暖身出題與星等／解鎖計算

export const STAGE_LABELS = [
  '新字閃卡',
  '聽音選圖',
  '翻牌配對',
  '拼字積木',
  '句型火車',
];

export const STAGE_TYPES = [
  'flashcard',
  'listening',
  'matching',
  'spelling',
  'sentence',
];

const VOWELS = new Set(['a', 'e', 'i', 'o', 'u']);

export function shuffle(items) {
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

/**
 * 洗牌並盡量確保順序與原始陣列不同（避免拼字或句型積木一開始就已排好）。
 */
export function shuffleDistinct(items, getKey = (x) => x) {
  if (items.length <= 1) return [...items];
  const originalKeys = items.map(getKey);
  const uniqueCount = new Set(originalKeys).size;
  if (uniqueCount <= 1) return [...items];

  for (let attempt = 0; attempt < 8; attempt += 1) {
    const candidate = shuffle(items);
    const sameOrder = candidate.every((item, idx) => getKey(item) === originalKeys[idx]);
    if (!sameOrder) return candidate;
  }
  // 最後保底：左移一格
  return [...items.slice(1), items[0]];
}

export function createCurriculumIndex(curriculum) {
  const islandsById = new Map();
  const levelsById = new Map();
  const wordsById = new Map();
  const sentencesById = new Map();
  const wordsByIsland = new Map();
  const levelsByIsland = new Map();

  for (const island of curriculum.islands || []) {
    islandsById.set(island.id, island);
    wordsByIsland.set(island.id, []);
    levelsByIsland.set(island.id, []);
  }

  for (const level of curriculum.levels || []) {
    levelsById.set(level.id, level);
    if (!levelsByIsland.has(level.islandId)) {
      levelsByIsland.set(level.islandId, []);
    }
    levelsByIsland.get(level.islandId).push(level);
  }
  for (const list of levelsByIsland.values()) {
    list.sort((a, b) => a.order - b.order);
  }

  for (const word of curriculum.words || []) {
    wordsById.set(word.id, word);
    if (!wordsByIsland.has(word.islandId)) {
      wordsByIsland.set(word.islandId, []);
    }
    wordsByIsland.get(word.islandId).push(word);
  }

  for (const sentence of curriculum.sentences || []) {
    sentencesById.set(sentence.id, sentence);
  }

  return {
    islandsById,
    levelsById,
    wordsById,
    sentencesById,
    wordsByIsland,
    levelsByIsland,
    allWords: curriculum.words || [],
    allSentences: curriculum.sentences || [],
  };
}

export function buildSingleListeningQuestion(targetWord, index, qIndex = 0, total = 1) {
  const islandPool = index.wordsByIsland.get(targetWord.islandId) || [];
  const usedIds = new Set([targetWord.id]);
  const usedEmojis = new Set([targetWord.emoji]);
  const distractors = [];

  const pickFrom = (pool) => {
    for (const candidate of shuffle(pool)) {
      if (distractors.length >= 3) break;
      if (usedIds.has(candidate.id) || usedEmojis.has(candidate.emoji)) continue;
      usedIds.add(candidate.id);
      usedEmojis.add(candidate.emoji);
      distractors.push(candidate);
    }
  };

  pickFrom(islandPool);
  if (distractors.length < 3) {
    pickFrom(index.allWords);
  }

  return {
    target: targetWord,
    options: shuffle([targetWord, ...distractors]),
    index: qIndex,
    total,
  };
}

export function buildMatchingQuestion(words) {
  const chosen = shuffle(words).slice(0, Math.min(4, words.length));
  const cards = [];
  for (const w of chosen) {
    cards.push({
      cardId: `img-${w.id}`,
      pairId: w.id,
      kind: 'image',
      emoji: w.emoji,
      word: w.word,
      zh: w.zh,
    });
    cards.push({
      cardId: `word-${w.id}`,
      pairId: w.id,
      kind: 'word',
      emoji: w.emoji,
      word: w.word,
      zh: w.zh,
    });
  }
  return {
    cards: shuffle(cards),
    totalPairs: chosen.length,
  };
}

/**
 * 建立單一關卡全部 5 個階段的題目陣列。
 */
export function buildLevelStages(level, index) {
  const levelWords = (level.wordIds || [])
    .map((id) => index.wordsById.get(id))
    .filter(Boolean);
  const levelSentences = (level.sentenceIds || [])
    .map((id) => index.sentencesById.get(id))
    .filter(Boolean);

  // Stage 0: 新字閃卡（5 題）
  const stageFlashcard = levelWords.map((word, idx) => ({
    word,
    index: idx,
    total: levelWords.length,
  }));

  // Stage 1: 聽音選圖（5 題洗牌）
  const listeningWords = shuffle(levelWords);
  const stageListening = listeningWords.map((word, idx) =>
    buildSingleListeningQuestion(word, index, idx, listeningWords.length)
  );

  // Stage 2: 翻牌配對（1 局，4 組 8 張牌）
  const stageMatching = [buildMatchingQuestion(levelWords)];

  // Stage 3: 拼字積木（5 題洗牌）
  const spellingWords = shuffle(levelWords);
  const stageSpelling = spellingWords.map((word, idx) => ({
    target: word,
    index: idx,
    total: spellingWords.length,
  }));

  // Stage 4: 句型火車（2 題）
  const stageSentence = levelSentences.map((sentence, idx) => ({
    target: sentence,
    index: idx,
    total: levelSentences.length,
  }));

  return [
    stageFlashcard,
    stageListening,
    stageMatching,
    stageSpelling,
    stageSentence,
  ];
}

/**
 * 依據今日到期 SRS 紀錄建立錯題暖身佇列（3–5 題混合單字與句型）。
 */
export function buildWarmupQueue(dueRecords, index) {
  const queue = [];
  let wordCounter = 0;

  for (const rec of dueRecords) {
    if (rec.itemType === 'sentence' && index.sentencesById.has(rec.itemId)) {
      queue.push({
        itemId: rec.itemId,
        itemType: 'sentence',
        stageType: 'sentence',
      });
    } else if (rec.itemType === 'word' && index.wordsById.has(rec.itemId)) {
      const stageType = wordCounter % 2 === 0 ? 'listening' : 'spelling';
      wordCounter += 1;
      queue.push({
        itemId: rec.itemId,
        itemType: 'word',
        stageType,
      });
    }
  }
  return queue;
}

export function buildWarmupQuestionEntry(queueItem, index, qIndex, total) {
  if (queueItem.stageType === 'sentence') {
    const sentence = index.sentencesById.get(queueItem.itemId);
    if (!sentence) return null;
    return {
      stageType: 'sentence',
      question: {
        target: sentence,
        index: qIndex,
        total,
      },
    };
  }

  const word = index.wordsById.get(queueItem.itemId);
  if (!word) return null;

  if (queueItem.stageType === 'spelling') {
    return {
      stageType: 'spelling',
      question: {
        target: word,
        index: qIndex,
        total,
      },
    };
  }

  return {
    stageType: 'listening',
    question: buildSingleListeningQuestion(word, index, qIndex, total),
  };
}

// ============================================================
// 各階段互動狀態建構與純操作函式
// ============================================================

export function createFlashcardState(micSupported) {
  return {
    isRecording: false,
    hasRecording: false,
    micSupported: Boolean(micSupported),
    speechMatch: 'idle',
    encourageText: '先聽聽看發音，再按麥克風大聲跟著念一遍喔！',
  };
}

export function createListeningState() {
  return {
    solved: false,
    selectedId: null,
    wrongIds: [],
    firstAttemptRecorded: false,
  };
}

export function createMatchingState() {
  return {
    flippedIds: [],
    matchedPairIds: [],
    mismatchIds: [],
    solved: false,
    lockInput: false,
    mismatchCount: 0,
    wrongByWord: {},
    markedWrongWords: {},
  };
}

export function createSpellingState(wordItem) {
  const chars = Array.from(wordItem.word);
  const slots = [];
  const rawTiles = [];

  chars.forEach((char, idx) => {
    const isSpace = char === ' ' || char === '-';
    if (isSpace) {
      slots.push({
        index: idx,
        char,
        tileId: null,
        isSpace: true,
        fixed: true,
      });
    } else {
      slots.push({
        index: idx,
        char: null,
        tileId: null,
        isSpace: false,
        fixed: false,
      });
      rawTiles.push({
        tileId: `tile-${idx}`,
        char,
        isVowel: VOWELS.has(char.toLowerCase()),
        used: false,
      });
    }
  });

  const tiles = shuffleDistinct(rawTiles, (t) => t.char.toLowerCase());

  return {
    slots,
    tiles,
    hintShown: false,
    solved: false,
    shakeError: false,
    firstAttemptRecorded: false,
  };
}

export function pickSpellingTile(state, tileId) {
  if (state.solved) return false;
  const tile = state.tiles.find((t) => t.tileId === tileId && !t.used);
  if (!tile) return false;
  const emptySlot = state.slots.find((s) => !s.fixed && s.char === null);
  if (!emptySlot) return false;

  tile.used = true;
  emptySlot.char = tile.char;
  emptySlot.tileId = tile.tileId;
  state.shakeError = false;
  return true;
}

export function removeSpellingSlot(state, slotIndex) {
  if (state.solved) return false;
  const slot = state.slots.find((s) => s.index === slotIndex);
  if (!slot || slot.fixed || slot.tileId === null) return false;

  const tile = state.tiles.find((t) => t.tileId === slot.tileId);
  if (tile) tile.used = false;
  slot.char = null;
  slot.tileId = null;
  state.shakeError = false;
  return true;
}

export function clearSpellingSlots(state) {
  if (state.solved) return false;
  for (const slot of state.slots) {
    if (!slot.fixed) {
      slot.char = null;
      slot.tileId = null;
    }
  }
  for (const tile of state.tiles) {
    tile.used = false;
  }
  state.shakeError = false;
  return true;
}

export function applySpellingHint(question, state) {
  if (state.solved) return false;
  const targetChars = Array.from(question.target.word);

  // 找第一個尚未填入正確字母的非固定槽位
  let targetSlot = null;
  for (let i = 0; i < state.slots.length; i += 1) {
    const slot = state.slots[i];
    if (slot.fixed) continue;
    const expected = targetChars[i];
    if (!slot.char || slot.char.toLowerCase() !== expected.toLowerCase()) {
      targetSlot = slot;
      break;
    }
  }
  if (!targetSlot) return false;

  const expectedChar = targetChars[targetSlot.index];

  // 若該格原本放了錯的字母，先退回
  if (targetSlot.tileId) {
    const prevTile = state.tiles.find((t) => t.tileId === targetSlot.tileId);
    if (prevTile) prevTile.used = false;
    targetSlot.char = null;
    targetSlot.tileId = null;
  }

  // 先從未使用的積木中找正確字母
  let chosenTile = state.tiles.find(
    (t) => !t.used && t.char.toLowerCase() === expectedChar.toLowerCase()
  );

  // 若正確字母被誤放在後面的槽位，把它搬過來
  if (!chosenTile) {
    for (let j = targetSlot.index + 1; j < state.slots.length; j += 1) {
      const laterSlot = state.slots[j];
      if (laterSlot.fixed || !laterSlot.tileId) continue;
      if (laterSlot.char && laterSlot.char.toLowerCase() === expectedChar.toLowerCase()) {
        chosenTile = state.tiles.find((t) => t.tileId === laterSlot.tileId);
        laterSlot.char = null;
        laterSlot.tileId = null;
        if (chosenTile) chosenTile.used = false;
        break;
      }
    }
  }

  if (!chosenTile) return false;

  chosenTile.used = true;
  targetSlot.char = chosenTile.char;
  targetSlot.tileId = chosenTile.tileId;
  state.hintShown = true;
  state.shakeError = false;
  return true;
}

export function isSpellingComplete(state) {
  return state.slots.every((s) => s.fixed || s.char !== null);
}

export function checkSpellingAnswer(question, state) {
  const assembled = state.slots.map((s) => s.char || '').join('');
  return assembled.toLowerCase() === question.target.word.toLowerCase();
}

export function createSentenceState(sentenceItem) {
  const rawTokens = (sentenceItem.tokens || []).map((text, idx) => ({
    tokenId: `tok-${idx}`,
    text,
    used: false,
  }));

  const placed = rawTokens.map((_, slotIndex) => ({
    slotIndex,
    tokenId: null,
    text: null,
  }));

  const tokens = shuffleDistinct(rawTokens, (t) => t.text);

  return {
    placed,
    tokens,
    solved: false,
    shakeError: false,
    firstAttemptRecorded: false,
  };
}

export function pickSentenceToken(state, tokenId) {
  if (state.solved) return false;
  const token = state.tokens.find((t) => t.tokenId === tokenId && !t.used);
  if (!token) return false;
  const emptyCar = state.placed.find((p) => p.tokenId === null);
  if (!emptyCar) return false;

  token.used = true;
  emptyCar.tokenId = token.tokenId;
  emptyCar.text = token.text;
  state.shakeError = false;
  return true;
}

export function removeSentenceSlot(state, slotIndex) {
  if (state.solved) return false;
  const car = state.placed.find((p) => p.slotIndex === slotIndex);
  if (!car || car.tokenId === null) return false;

  const token = state.tokens.find((t) => t.tokenId === car.tokenId);
  if (token) token.used = false;
  car.tokenId = null;
  car.text = null;
  state.shakeError = false;
  return true;
}

export function clearSentenceSlots(state) {
  if (state.solved) return false;
  for (const car of state.placed) {
    car.tokenId = null;
    car.text = null;
  }
  for (const token of state.tokens) {
    token.used = false;
  }
  state.shakeError = false;
  return true;
}

export function isSentenceComplete(state) {
  return state.placed.every((p) => p.tokenId !== null);
}

export function checkSentenceAnswer(question, state) {
  const assembled = state.placed.map((p) => p.text || '').join(' ');
  return assembled === question.target.en;
}

// ============================================================
// 進度、星等與島嶼摘要計算
// ============================================================

export function computeLevelStepProgress(stages, stageIndex, questionIndex) {
  let totalSteps = 0;
  let stepIndex = 0;
  for (let s = 0; s < stages.length; s += 1) {
    const len = stages[s].length;
    if (s < stageIndex) {
      stepIndex += len;
    } else if (s === stageIndex) {
      stepIndex += Math.min(questionIndex, Math.max(0, len - 1));
    }
    totalSteps += len;
  }
  return { stepIndex, totalSteps };
}

export function calculateStars(totalCorrect, totalGraded) {
  const accuracy =
    totalGraded > 0 ? Math.round((totalCorrect / totalGraded) * 100) : 100;
  const stars = accuracy >= 90 ? 3 : accuracy >= 75 ? 2 : 1;
  return { accuracy, stars };
}

export function computeIslandSummaries(curriculum, levelProgress) {
  const summaries = {};
  for (const island of curriculum.islands || []) {
    const levelIds = island.levelIds || [];
    let completedLevels = 0;
    let stars = 0;
    for (const lid of levelIds) {
      const lp = levelProgress[lid];
      if (lp && lp.completed) {
        completedLevels += 1;
      }
      if (lp && Number.isFinite(lp.bestStars)) {
        stars += lp.bestStars;
      }
    }
    const totalLevels = levelIds.length;
    summaries[island.id] = {
      completedLevels,
      totalLevels,
      stars,
      maxStars: totalLevels * 3,
      badgeUnlocked: totalLevels > 0 && completedLevels >= totalLevels,
    };
  }
  return summaries;
}

export function computeLevelProgressMap(levels, levelProgress) {
  const sorted = [...levels].sort((a, b) => a.order - b.order);
  const result = {};

  for (let i = 0; i < sorted.length; i += 1) {
    const lv = sorted[i];
    const lp = levelProgress[lv.id];
    const prevLv = i > 0 ? sorted[i - 1] : null;
    const prevCompleted = prevLv ? Boolean(levelProgress[prevLv.id]?.completed) : true;
    const unlocked = lv.order === 1 || prevCompleted || Boolean(lp?.completed);

    result[lv.id] = {
      unlocked,
      completed: Boolean(lp?.completed),
      bestStars: lp ? lp.bestStars : 0,
      bestAccuracy: lp ? lp.bestAccuracy : 0,
    };
  }
  return result;
}

export function getNextLevelId(index, levelId) {
  const current = index.levelsById.get(levelId);
  if (!current) return null;
  const islandLevels = index.levelsByIsland.get(current.islandId) || [];
  const next = islandLevels.find((lv) => lv.order === current.order + 1);
  return next ? next.id : null;
}
