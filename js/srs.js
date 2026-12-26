// 單字探險島 — Leitner 4 盒間隔複習與今日錯題暖身演算法

export const DAY_MS = 86_400_000;

export const BOX_INTERVAL_DAYS = {
  1: 1,
  2: 3,
  3: 7,
  4: 14,
};

/**
 * 記錄單字或句型的答題結果，更新 Leitner 4 盒排程。
 * @param {Record<string, object>} srsMap
 * @param {{ itemId: string, itemType: 'word'|'sentence', isCorrect: boolean }} payload
 * @param {number} [now=Date.now()]
 */
export function recordAnswer(srsMap, { itemId, itemType, isCorrect }, now = Date.now()) {
  const existing = srsMap[itemId];

  if (!existing) {
    const created = isCorrect
      ? {
          itemId,
          itemType,
          box: 1,
          correctCount: 1,
          wrongCount: 0,
          needsWarmup: false,
          lastReviewedAt: now,
          lastWrongAt: null,
          nextReviewAt: now + BOX_INTERVAL_DAYS[1] * DAY_MS,
        }
      : {
          itemId,
          itemType,
          box: 1,
          correctCount: 0,
          wrongCount: 1,
          needsWarmup: true,
          lastReviewedAt: now,
          lastWrongAt: now,
          nextReviewAt: now,
        };
    srsMap[itemId] = created;
    return created;
  }

  if (isCorrect) {
    if (existing.needsWarmup) {
      existing.needsWarmup = false;
      existing.box = 1;
      existing.nextReviewAt = now + BOX_INTERVAL_DAYS[1] * DAY_MS;
    } else {
      const nextBox = Math.min(4, (existing.box || 1) + 1);
      existing.box = nextBox;
      existing.nextReviewAt = now + BOX_INTERVAL_DAYS[nextBox] * DAY_MS;
    }
    existing.correctCount = (existing.correctCount || 0) + 1;
    existing.lastReviewedAt = now;
  } else {
    existing.box = 1;
    existing.wrongCount = (existing.wrongCount || 0) + 1;
    existing.needsWarmup = true;
    existing.lastReviewedAt = now;
    existing.lastWrongAt = now;
    existing.nextReviewAt = now;
  }

  existing.itemType = itemType || existing.itemType;
  return existing;
}

/**
 * 取得今日待複習的錯題／到期題目（預設最多 5 題）。
 */
export function getDueWarmupItems(srsMap, now = Date.now(), maxCount = 5) {
  if (!srsMap || typeof srsMap !== 'object') return [];
  return Object.values(srsMap)
    .filter((rec) => rec && (rec.needsWarmup === true || rec.nextReviewAt <= now))
    .sort((a, b) => {
      const warmupDiff = (b.needsWarmup ? 1 : 0) - (a.needsWarmup ? 1 : 0);
      if (warmupDiff !== 0) return warmupDiff;
      const wrongDiff = (b.wrongCount || 0) - (a.wrongCount || 0);
      if (wrongDiff !== 0) return wrongDiff;
      return (a.nextReviewAt || 0) - (b.nextReviewAt || 0);
    })
    .slice(0, maxCount);
}

/**
 * 供家長區錯題本使用：篩選曾答錯或待暖身的項目並排行。
 */
export function getWrongItemsRanked(srsMap) {
  if (!srsMap || typeof srsMap !== 'object') return [];
  return Object.values(srsMap)
    .filter((rec) => rec && ((rec.wrongCount || 0) > 0 || rec.needsWarmup === true))
    .sort((a, b) => {
      const wrongDiff = (b.wrongCount || 0) - (a.wrongCount || 0);
      if (wrongDiff !== 0) return wrongDiff;
      return (b.lastWrongAt || 0) - (a.lastWrongAt || 0);
    });
}

/**
 * 測試輔助工具：將所有 SRS 時間戳記減去 deltaMs（等同模擬時間快轉 +N 天）。
 */
export function shiftAllTimestamps(srsMap, deltaMs) {
  if (!srsMap || typeof srsMap !== 'object' || !Number.isFinite(deltaMs)) return srsMap;
  for (const rec of Object.values(srsMap)) {
    if (!rec) continue;
    if (Number.isFinite(rec.lastReviewedAt)) rec.lastReviewedAt -= deltaMs;
    if (Number.isFinite(rec.nextReviewAt)) rec.nextReviewAt -= deltaMs;
    if (Number.isFinite(rec.lastWrongAt)) rec.lastWrongAt -= deltaMs;
  }
  return srsMap;
}

/**
 * 產生人類易讀的下次複習時間標籤（供家長區顯示）。
 */
export function formatNextReviewLabel(record, now = Date.now()) {
  if (!record) return '尚未學習';
  if (record.needsWarmup || record.nextReviewAt <= now) {
    return '今天待複習';
  }
  const daysLeft = Math.max(1, Math.ceil((record.nextReviewAt - now) / DAY_MS));
  return `${daysLeft} 天後複習`;
}
