/**
 * 單字探險島（Word Island Adventure）
 * 純 HTML 模板函式模組（無狀態、無 DOM 操作、無外部依賴）
 * 嚴格遵守 spec.md 第 5、6 節之 DOM ID、data-action 與函式簽名契約。
 */

const VOWEL_SET = new Set(["a", "e", "i", "o", "u"]);

function isVowelChar(ch) {
  return typeof ch === "string" && VOWEL_SET.has(ch.toLowerCase());
}

function safeColor(value, fallback) {
  if (typeof value === "string" && /^#[0-9a-fA-F]{3,8}$/.test(value.trim())) {
    return value.trim();
  }
  return fallback;
}

function renderStarsInline(earned, total = 3) {
  const safeEarned = Math.max(0, Math.min(total, Number(earned) || 0));
  let html = "";
  for (let i = 1; i <= total; i += 1) {
    const filled = i <= safeEarned;
    html += `<span class="star-icon ${filled ? "is-filled" : "is-empty"}" aria-hidden="true">${filled ? "★" : "☆"}</span>`;
  }
  return `<span class="stars-row" aria-label="獲得 ${safeEarned} 顆星，滿分 ${total} 顆星">${html}</span>`;
}

function renderAudioButtons(
  audioNormal,
  audioSlow,
  audioHalf,
  fallbackText,
  labelNormal = "1.0x 聽發音",
  labelSlow = "0.75x 慢速",
  labelHalf = "0.5x 超慢速",
  activeSpeed = "normal"
) {
  const normalUrl = escapeHtml(audioNormal || "");
  const slowUrl = escapeHtml(audioSlow || "");
  const halfUrl = escapeHtml(audioHalf || "");
  const fallback = escapeHtml(fallbackText || "");
  const cur = activeSpeed === "half" || activeSpeed === "slow" ? activeSpeed : "normal";
  return `
    <div class="audio-btn-group" role="group" aria-label="發音速度選擇">
      <button
        type="button"
        class="btn btn-audio btn-audio--normal ${cur === "normal" ? "is-active" : ""}"
        data-action="play-audio"
        data-audio-url="${normalUrl}"
        data-speed="normal"
        data-fallback-text="${fallback}"
        aria-pressed="${cur === "normal" ? "true" : "false"}"
      >
        <span class="btn-icon" aria-hidden="true">🔊</span>
        <span>${escapeHtml(labelNormal)}</span>
      </button>
      <button
        type="button"
        class="btn btn-audio btn-audio--slow ${cur === "slow" ? "is-active" : ""}"
        data-action="play-audio"
        data-audio-url="${slowUrl}"
        data-speed="slow"
        data-fallback-text="${fallback}"
        aria-pressed="${cur === "slow" ? "true" : "false"}"
      >
        <span class="btn-icon" aria-hidden="true">🐢</span>
        <span>${escapeHtml(labelSlow)}</span>
      </button>
      <button
        type="button"
        class="btn btn-audio btn-audio--half ${cur === "half" ? "is-active" : ""}"
        data-action="play-audio"
        data-audio-url="${halfUrl}"
        data-speed="half"
        data-fallback-text="${fallback}"
        aria-pressed="${cur === "half" ? "true" : "false"}"
      >
        <span class="btn-icon" aria-hidden="true">🐌</span>
        <span>${escapeHtml(labelHalf)}</span>
      </button>
    </div>
  `;
}

/**
 * 1. escapeHtml(str)
 * 將 &, <, >, ", ' 跳脫為 HTML entities，回傳安全字串。
 */
export function escapeHtml(str) {
  if (str === null || str === undefined) {
    return "";
  }
  return String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/**
 * 2. renderResumeBanner(session, meta)
 * meta: { islandName, levelTitle, stageLabel, progressText }
 */
export function renderResumeBanner(session, meta = {}) {
  const islandName = escapeHtml(meta.islandName || (session && session.mode === "warmup" ? "今日錯題暖身" : "探險島"));
  const levelTitle = escapeHtml(meta.levelTitle || "");
  const stageLabel = escapeHtml(meta.stageLabel || "");
  const progressText = escapeHtml(meta.progressText || "");

  const breadcrumb = [islandName, levelTitle, stageLabel].filter(Boolean).join("・");

  return `
    <div class="action-banner action-banner--resume" role="region" aria-label="繼續上次進度">
      <div class="action-banner__left">
        <div class="action-banner__icon" aria-hidden="true">🧭</div>
        <div class="action-banner__text">
          <div class="action-banner__eyebrow">上次冒險還沒結束喔！</div>
          <div class="action-banner__title">
            上次玩到：<strong>${breadcrumb}</strong>
            ${progressText ? `<span class="action-banner__meta">（${progressText}）</span>` : ""}
          </div>
        </div>
      </div>
      <div class="action-banner__actions">
        <button type="button" class="btn btn-primary" data-action="resume-session">
          <span aria-hidden="true">🚀</span>
          <span>繼續上次進度</span>
        </button>
        <button type="button" class="btn btn-soft" data-action="discard-session">
          <span>重新選擇</span>
        </button>
      </div>
    </div>
  `;
}

/**
 * 3. renderWarmupBanner(dueItems)
 * dueItems: Array<{ itemId, itemType, label, zh, wrongCount }>
 */
export function renderWarmupBanner(dueItems = []) {
  const list = Array.isArray(dueItems) ? dueItems : [];
  const count = list.length;
  const chips = list.slice(0, 5).map((item) => {
    const label = escapeHtml(item.label || "");
    const zh = escapeHtml(item.zh || "");
    const typeEmoji = item.itemType === "sentence" ? "🚂" : "🔤";
    return `
      <span class="warmup-chip">
        <span aria-hidden="true">${typeEmoji}</span>
        <strong>${label}</strong>
        ${zh ? `<span class="warmup-chip__zh">${zh}</span>` : ""}
      </span>
    `;
  }).join("");

  return `
    <div class="action-banner action-banner--warmup" role="region" aria-label="今日錯題暖身">
      <div class="action-banner__left">
        <div class="action-banner__icon action-banner__icon--warmup" aria-hidden="true">👾</div>
        <div class="action-banner__text">
          <div class="action-banner__eyebrow">開玩前 2 分鐘記憶暖身</div>
          <div class="action-banner__title">
            有 <strong>${count} 題</strong>小怪獸單字等你來暖身！打敗它們就能拿到獎勵星星喔！
          </div>
          ${chips ? `<div class="warmup-chips">${chips}</div>` : ""}
        </div>
      </div>
      <div class="action-banner__actions">
        <button type="button" class="btn btn-warmup btn-lg" data-action="start-warmup">
          <span aria-hidden="true">⚡</span>
          <span>開始今日暖身</span>
        </button>
      </div>
    </div>
  `;
}

/**
 * 4. renderIslandGrid(islands, islandSummaries)
 */
export function renderIslandGrid(islands = [], islandSummaries = {}) {
  const list = Array.isArray(islands) ? islands : [];
  if (list.length === 0) {
    return `<div class="empty-state">目前沒有載入主題島資料，請重新整理頁面。</div>`;
  }

  return list.map((island) => {
    const summary = islandSummaries[island.id] || {
      completedLevels: 0,
      totalLevels: Array.isArray(island.levelIds) ? island.levelIds.length : 5,
      stars: 0,
      maxStars: (Array.isArray(island.levelIds) ? island.levelIds.length : 5) * 3,
      badgeUnlocked: false
    };

    const totalLevels = Math.max(1, Number(summary.totalLevels) || 5);
    const completedLevels = Math.max(0, Math.min(totalLevels, Number(summary.completedLevels) || 0));
    const stars = Math.max(0, Number(summary.stars) || 0);
    const maxStars = Math.max(1, Number(summary.maxStars) || totalLevels * 3);
    const pct = Math.round((completedLevels / totalLevels) * 100);

    const themeColor = safeColor(island.themeColor, "#3B82F6");
    const accentColor = safeColor(island.accentColor, "#F59E0B");
    const islandId = escapeHtml(island.id);
    const orderNum = Number(island.order) || 1;

    return `
      <article
        class="island-card ${summary.badgeUnlocked ? "is-mastered" : ""}"
        style="--island-theme: ${themeColor}; --island-accent: ${accentColor};"
        data-action="open-island"
        data-island-id="${islandId}"
      >
        <div class="island-card__banner">
          <span class="island-card__order">第 ${orderNum} 座島</span>
          <span class="island-card__badge ${summary.badgeUnlocked ? "is-unlocked" : "is-locked"}">
            <span aria-hidden="true">${summary.badgeUnlocked ? escapeHtml(island.badgeEmoji || "🏅") : "🔒"}</span>
            <span>${escapeHtml(island.badgeName || "島嶼徽章")}</span>
          </span>
        </div>

        <div class="island-card__hero">
          <div class="island-card__emoji" aria-hidden="true">${escapeHtml(island.emoji || "🏝️")}</div>
          <h2 class="island-card__name">${escapeHtml(island.name)}</h2>
          <p class="island-card__subtitle">${escapeHtml(island.subtitle)}</p>
        </div>

        <div class="island-card__progress">
          <div class="island-card__progress-meta">
            <span>已破關 <strong>${completedLevels} / ${totalLevels}</strong> 關</span>
            <span class="island-card__stars">⭐ <strong>${stars}</strong> / ${maxStars}</span>
          </div>
          <div class="progress-bar" role="progressbar" aria-valuenow="${pct}" aria-valuemin="0" aria-valuemax="100">
            <div class="progress-bar__fill" style="width: ${pct}%"></div>
          </div>
        </div>

        <div class="island-card__footer">
          <button type="button" class="btn btn-island-go" data-action="open-island" data-island-id="${islandId}">
            <span>${completedLevels > 0 ? "繼續登島探險" : "登島出發！"}</span>
            <span aria-hidden="true">➡️</span>
          </button>
        </div>
      </article>
    `;
  }).join("");
}

/**
 * 5. renderIslandHeader(island, summary)
 */
export function renderIslandHeader(island, summary = {}) {
  const themeColor = safeColor(island && island.themeColor, "#3B82F6");
  const accentColor = safeColor(island && island.accentColor, "#F59E0B");
  const completedLevels = Number(summary.completedLevels) || 0;
  const totalLevels = Number(summary.totalLevels) || 5;
  const stars = Number(summary.stars) || 0;
  const maxStars = Number(summary.maxStars) || totalLevels * 3;
  const badgeUnlocked = Boolean(summary.badgeUnlocked);

  return `
    <div class="island-header" style="--island-theme: ${themeColor}; --island-accent: ${accentColor};">
      <div class="island-header__nav">
        <button type="button" class="btn btn-soft" data-action="go-home">
          <span aria-hidden="true">⬅️</span>
          <span>回到探險地圖</span>
        </button>
        <div class="island-header__badge ${badgeUnlocked ? "is-unlocked" : "is-locked"}">
          <span aria-hidden="true">${badgeUnlocked ? escapeHtml(island.badgeEmoji || "🏅") : "🔒"}</span>
          <span>${badgeUnlocked ? `已獲得 ${escapeHtml(island.badgeName)}` : `破完 ${totalLevels} 關解鎖「${escapeHtml(island.badgeName)}」`}</span>
        </div>
      </div>

      <div class="island-header__body">
        <div class="island-header__emoji" aria-hidden="true">${escapeHtml(island.emoji || "🏝️")}</div>
        <div class="island-header__info">
          <h1 class="island-header__title">${escapeHtml(island.name)}</h1>
          <p class="island-header__subtitle">${escapeHtml(island.subtitle)}</p>
        </div>
        <div class="island-header__stats">
          <div class="island-stat-chip">
            <span class="island-stat-chip__label">完成關卡</span>
            <strong class="island-stat-chip__val">${completedLevels} / ${totalLevels}</strong>
          </div>
          <div class="island-stat-chip island-stat-chip--star">
            <span class="island-stat-chip__label">島嶼星星</span>
            <strong class="island-stat-chip__val">⭐ ${stars} / ${maxStars}</strong>
          </div>
        </div>
      </div>
    </div>
  `;
}

/**
 * 6. renderLevelList(island, levels, levelProgressMap)
 */
export function renderLevelList(island, levels = [], levelProgressMap = {}) {
  const themeColor = safeColor(island && island.themeColor, "#3B82F6");
  const accentColor = safeColor(island && island.accentColor, "#F59E0B");
  const list = Array.isArray(levels) ? levels : [];

  const itemsHtml = list.map((level, idx) => {
    const progress = levelProgressMap[level.id] || {
      unlocked: idx === 0,
      completed: false,
      bestStars: 0,
      bestAccuracy: 0
    };
    const unlocked = Boolean(progress.unlocked);
    const completed = Boolean(progress.completed);
    const bestStars = Number(progress.bestStars) || 0;
    const bestAccuracy = Number(progress.bestAccuracy) || 0;
    const levelId = escapeHtml(level.id);
    const orderNum = Number(level.order) || idx + 1;
    const wordCount = Array.isArray(level.wordIds) ? level.wordIds.length : 5;
    const sentenceCount = Array.isArray(level.sentenceIds) ? level.sentenceIds.length : 2;

    if (!unlocked) {
      return `
        <div class="level-node is-locked">
          <div class="level-node__pin" aria-hidden="true">🔒</div>
          <button type="button" class="level-card level-card--locked" disabled aria-label="第 ${orderNum} 關 ${escapeHtml(level.title)} 尚未解鎖">
            <div class="level-card__top">
              <span class="level-card__num">第 ${orderNum} 關</span>
              <span class="level-card__lock-pill">🔒 完成上一關解鎖</span>
            </div>
            <div class="level-card__main">
              <span class="level-card__emoji" aria-hidden="true">${escapeHtml(level.emoji || "⭐")}</span>
              <div class="level-card__text">
                <h3 class="level-card__title">${escapeHtml(level.title)}</h3>
                <p class="level-card__meta">${wordCount} 個單字・${sentenceCount} 個句型</p>
              </div>
            </div>
          </button>
        </div>
      `;
    }

    return `
      <div class="level-node ${completed ? "is-completed" : "is-next"}">
        <div class="level-node__pin" aria-hidden="true">${completed ? "✓" : orderNum}</div>
        <button
          type="button"
          class="level-card ${completed ? "is-completed" : "is-available"}"
          data-action="start-level"
          data-level-id="${levelId}"
        >
          <div class="level-card__top">
            <span class="level-card__num">第 ${orderNum} 關</span>
            <div class="level-card__stars">${renderStarsInline(bestStars, 3)}</div>
          </div>
          <div class="level-card__main">
            <span class="level-card__emoji" aria-hidden="true">${escapeHtml(level.emoji || "⭐")}</span>
            <div class="level-card__text">
              <h3 class="level-card__title">${escapeHtml(level.title)}</h3>
              <p class="level-card__meta">
                ${wordCount} 個單字・${sentenceCount} 個句型
                ${completed ? `・最高正確率 ${bestAccuracy}%` : ""}
              </p>
            </div>
            <span class="level-card__cta">${completed ? "再玩一次 🔁" : "開始闖關 🚀"}</span>
          </div>
        </button>
      </div>
    `;
  }).join("");

  return `
    <div class="level-path" style="--island-theme: ${themeColor}; --island-accent: ${accentColor};">
      ${itemsHtml}
    </div>
  `;
}

/**
 * 7. renderPlayHeader(playHeaderState)
 * playHeaderState: { mode, title, stageIndex, stageLabel, stages, stepIndex, totalSteps }
 */
export function renderPlayHeader(playHeaderState = {}) {
  const mode = playHeaderState.mode === "warmup" ? "warmup" : "level";
  const title = escapeHtml(playHeaderState.title || "");
  const stageIndex = Number(playHeaderState.stageIndex) || 0;
  const stageLabel = escapeHtml(playHeaderState.stageLabel || "");
  const stages = Array.isArray(playHeaderState.stages) && playHeaderState.stages.length > 0
    ? playHeaderState.stages
    : ["新字閃卡", "聽音選圖", "翻牌配對", "拼字積木", "句型火車"];
  const totalSteps = Math.max(1, Number(playHeaderState.totalSteps) || 1);
  const rawStep = Number(playHeaderState.stepIndex) || 0;
  const displayStep = Math.max(1, Math.min(totalSteps, rawStep + 1));
  const pct = Math.max(4, Math.min(100, Math.round((displayStep / totalSteps) * 100)));

  const stagePillsHtml = mode === "warmup"
    ? `<span class="stage-pill is-warmup is-active">⚡ 今日錯題暖身${stageLabel ? `・${stageLabel}` : ""}</span>`
    : stages.map((label, idx) => {
        let stateCls = "is-upcoming";
        if (idx < stageIndex) stateCls = "is-done";
        else if (idx === stageIndex) stateCls = "is-active";
        return `
          <span class="stage-pill ${stateCls}">
            <span class="stage-pill__num">${idx < stageIndex ? "✓" : idx + 1}</span>
            <span class="stage-pill__label">${escapeHtml(label)}</span>
          </span>
        `;
      }).join("");

  return `
    <div class="play-header">
      <div class="play-header__row">
        <button type="button" class="btn btn-soft btn-pause" data-action="pause-and-exit">
          <span aria-hidden="true">⏸️</span>
          <span>暫停返回</span>
        </button>

        <div class="play-header__center">
          <div class="play-header__title-line">
            <span class="play-header__title">${title}</span>
            <span class="play-header__counter">進度 ${displayStep} / ${totalSteps}</span>
          </div>
          <div class="stage-pills" aria-label="關卡階段">${stagePillsHtml}</div>
        </div>
      </div>

      <div class="play-progress-track" role="progressbar" aria-valuenow="${pct}" aria-valuemin="0" aria-valuemax="100">
        <div class="play-progress-track__fill" style="width: ${pct}%"></div>
      </div>
    </div>
  `;
}

/**
 * 8. renderStageFlashcard(question, state)
 * question: { word: WordItem, index, total }
 * state: { isRecording, hasRecording, micSupported, speechMatch, encourageText }
 */
export function renderStageFlashcard(question, state = {}) {
  const word = (question && question.word) || {};
  const index = Number(question && question.index) || 0;
  const total = Math.max(1, Number(question && question.total) || 5);
  const isRecording = Boolean(state.isRecording);
  const hasRecording = Boolean(state.hasRecording);
  const micSupported = state.micSupported !== false;
  const speechMatch = state.speechMatch || "idle";
  const encourageText = state.encourageText || "";

  const isLast = index + 1 >= total;

  let statusContent = "";
  if (isRecording) {
    statusContent = `
      <div class="rec-wave" aria-hidden="true">
        <span></span><span></span><span></span><span></span><span></span>
      </div>
      <p class="rec-status__text is-recording">正在錄音中…請大聲念出 <strong>${escapeHtml(word.word)}</strong>！</p>
    `;
  } else if (speechMatch === "matched") {
    statusContent = `
      <p class="rec-status__text is-matched">🌟 發音小達人！${escapeHtml(encourageText || "念得超級標準，太厲害了！")}</p>
    `;
  } else if (hasRecording) {
    statusContent = `
      <p class="rec-status__text is-recorded">🎉 ${escapeHtml(encourageText || "聲音好清楚！點「聽我的聲音」聽聽看吧！")}</p>
    `;
  } else if (!micSupported) {
    statusContent = `
      <p class="rec-status__text is-gentle">💡 ${escapeHtml(encourageText || "目前未開啟麥克風也沒關係，跟著聲音大聲念兩遍就能前進喔！")}</p>
    `;
  } else if (speechMatch === "try-again") {
    statusContent = `
      <p class="rec-status__text is-gentle">💪 ${escapeHtml(encourageText || "勇敢開口最棒了！想再試一次或直接前進都可以喔！")}</p>
    `;
  } else {
    statusContent = `
      <p class="rec-status__text">🎤 ${escapeHtml(encourageText || "先聽發音，再按錄音鍵大聲念念看！")}</p>
    `;
  }

  return `
    <div class="stage-card stage-card--flashcard">
      <div class="stage-badge-row">
        <span class="stage-tag">✨ 新字閃卡＋開口跟讀</span>
        <span class="stage-count">第 ${index + 1} / ${total} 個單字</span>
      </div>

      <div class="flashcard-grid">
        <div class="flashcard-visual">
          <div class="flashcard-emoji" aria-hidden="true">${escapeHtml(word.emoji || "📘")}</div>
          <div class="flashcard-word">${escapeHtml(word.word || "")}</div>
          ${word.phonics ? `<div class="flashcard-phonics">音節：<strong>${escapeHtml(word.phonics)}</strong></div>` : ""}
          <div class="flashcard-zh">${escapeHtml(word.zh || "")}</div>
          ${word.category ? `<span class="flashcard-cat">${escapeHtml(word.category)}</span>` : ""}
        </div>

        <div class="flashcard-controls">
          <div class="control-panel">
            <div class="control-panel__label">第一步：聽聽看怎麼念（可切三段語速）</div>
            ${renderAudioButtons(word.audioNormal, word.audioSlow, word.audioHalf, word.word, "1.0x 常速", "0.75x 慢速", "0.5x 超慢速", state.activeSpeed)}
          </div>

          <div class="control-panel control-panel--record">
            <div class="control-panel__label">
              <span>第二步：換你大聲念！</span>
              <span class="privacy-pill">🔒 聲音僅留在本機</span>
            </div>

            <div class="record-btn-row">
              <button
                type="button"
                class="btn btn-record ${isRecording ? "is-recording" : ""}"
                data-action="toggle-record"
                data-recording="${isRecording ? "true" : "false"}"
                ${!micSupported ? "disabled" : ""}
              >
                <span class="btn-icon" aria-hidden="true">${isRecording ? "⏹️" : "🎙️"}</span>
                <span>${isRecording ? "停止錄音" : (hasRecording ? "再念一次" : "按一下開始錄音")}</span>
              </button>

              <button
                type="button"
                class="btn btn-playback"
                data-action="play-recording"
                ${hasRecording && !isRecording ? "" : "disabled"}
              >
                <span class="btn-icon" aria-hidden="true">🎧</span>
                <span>聽我的聲音</span>
              </button>
            </div>

            <div id="rec-status" class="rec-status ${isRecording ? "is-recording" : ""}" aria-live="polite">
              ${statusContent}
            </div>
          </div>

          <div class="flashcard-next-wrap">
            <button type="button" class="btn btn-success btn-xl" data-action="flashcard-next">
              <span>${isLast ? "我念得不錯，開始闖關！" : "我念得不錯，下一個！"}</span>
              <span aria-hidden="true">${isLast ? "🚀" : "➡️"}</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  `;
}

/**
 * 9. renderStageListening(question, state)
 * question: { target: WordItem, options: WordItem[], index, total }
 * state: { solved, selectedId, wrongIds }
 */
export function renderStageListening(question, state = {}) {
  const target = (question && question.target) || {};
  const options = Array.isArray(question && question.options) ? question.options : [];
  const index = Number(question && question.index) || 0;
  const total = Math.max(1, Number(question && question.total) || 5);
  const solved = Boolean(state.solved);
  const selectedId = state.selectedId || null;
  const wrongIds = Array.isArray(state.wrongIds) ? state.wrongIds : [];

  const optionsHtml = options.map((opt) => {
    const isCorrectCard = solved && opt.id === target.id;
    const isWrongCard = wrongIds.includes(opt.id);
    const isSelected = selectedId === opt.id;

    const classes = ["listen-card"];
    if (isCorrectCard) classes.push("is-correct");
    if (isWrongCard) classes.push("is-wrong");
    if (isSelected) classes.push("is-selected");

    return `
      <button
        type="button"
        class="${classes.join(" ")}"
        data-action="choose-listening"
        data-word-id="${escapeHtml(opt.id)}"
        ${solved || isWrongCard ? "disabled" : ""}
      >
        <span class="listen-card__emoji" aria-hidden="true">${escapeHtml(opt.emoji || "❓")}</span>
        <span class="listen-card__zh">${escapeHtml(opt.zh || "")}</span>
        ${isCorrectCard ? `<span class="listen-card__reveal">${escapeHtml(opt.word || "")}</span>` : ""}
        ${isCorrectCard ? `<span class="listen-card__mark" aria-hidden="true">✅</span>` : ""}
        ${isWrongCard ? `<span class="listen-card__mark" aria-hidden="true">💭</span>` : ""}
      </button>
    `;
  }).join("");

  return `
    <div class="stage-card stage-card--listening">
      <div class="stage-badge-row">
        <span class="stage-tag">👂 聽音選圖</span>
        <span class="stage-count">第 ${index + 1} / ${total} 題</span>
      </div>

      <div class="listening-prompt">
        <h2 class="stage-instruction">仔細聽英文發音，選出正確的圖卡！</h2>
        ${renderAudioButtons(target.audioNormal, target.audioSlow, target.audioHalf, target.word, "1.0x 再聽一次", "0.75x 慢速", "0.5x 超慢速", state.activeSpeed)}
      </div>

      <div class="listening-grid" role="group" aria-label="圖卡選項">
        ${optionsHtml}
      </div>

      ${solved ? `
        <div class="stage-next-bar">
          <div class="stage-next-bar__msg">🎉 答對了！<strong>${escapeHtml(target.word || "")}</strong> 就是「${escapeHtml(target.zh || "")}」！</div>
          <button type="button" class="btn btn-success btn-lg" data-action="next-question">
            <span>下一題</span>
            <span aria-hidden="true">➡️</span>
          </button>
        </div>
      ` : ""}
    </div>
  `;
}

/**
 * 10. renderStageMatching(question, state)
 * question: { cards: Array<{ cardId, pairId, kind, emoji, word, zh }>, totalPairs }
 * state: { flippedIds, matchedPairIds, mismatchIds, solved }
 */
export function renderStageMatching(question, state = {}) {
  const cards = Array.isArray(question && question.cards) ? question.cards : [];
  const totalPairs = Math.max(1, Number(question && question.totalPairs) || 4);
  const flippedIds = Array.isArray(state.flippedIds) ? state.flippedIds : [];
  const matchedPairIds = Array.isArray(state.matchedPairIds) ? state.matchedPairIds : [];
  const mismatchIds = Array.isArray(state.mismatchIds) ? state.mismatchIds : [];
  const solved = Boolean(state.solved);

  const matchedCount = matchedPairIds.length;

  const cardsHtml = cards.map((card) => {
    const isMatched = matchedPairIds.includes(card.pairId);
    const isFlipped = isMatched || flippedIds.includes(card.cardId);
    const isWrong = mismatchIds.includes(card.cardId);

    const classes = ["match-card"];
    if (isFlipped) classes.push("is-flipped");
    if (isMatched) classes.push("is-matched");
    if (isWrong) classes.push("is-wrong");

    const backFace = card.kind === "image"
      ? `
        <span class="match-card__emoji" aria-hidden="true">${escapeHtml(card.emoji || "⭐")}</span>
        <span class="match-card__zh">${escapeHtml(card.zh || "")}</span>
      `
      : `
        <span class="match-card__word">${escapeHtml(card.word || "")}</span>
        <span class="match-card__sound-hint" aria-hidden="true">🔊</span>
      `;

    return `
      <button
        type="button"
        class="${classes.join(" ")}"
        data-action="flip-card"
        data-card-id="${escapeHtml(card.cardId)}"
        aria-pressed="${isFlipped ? "true" : "false"}"
        ${isMatched ? "disabled" : ""}
      >
        <span class="match-card__inner">
          <span class="match-card__face match-card__front" aria-hidden="${isFlipped ? "true" : "false"}">
            <span class="match-card__front-icon" aria-hidden="true">🏝️</span>
            <span class="match-card__front-q">?</span>
          </span>
          <span class="match-card__face match-card__back match-card__back--${card.kind === "image" ? "image" : "word"}">
            ${backFace}
          </span>
        </span>
      </button>
    `;
  }).join("");

  const activeSpeed = state.activeSpeed === "half" || state.activeSpeed === "slow" ? state.activeSpeed : "normal";
  return `
    <div class="stage-card stage-card--matching">
      <div class="stage-badge-row">
        <span class="stage-tag">🃏 翻牌配對</span>
        <div class="speed-pill-group" role="group" aria-label="翻牌發音速度">
          <button type="button" class="btn-speed-pill ${activeSpeed === "normal" ? "is-active" : ""}" data-action="set-speed" data-speed="normal" aria-pressed="${activeSpeed === "normal" ? "true" : "false"}">🔊 1.0x</button>
          <button type="button" class="btn-speed-pill ${activeSpeed === "slow" ? "is-active" : ""}" data-action="set-speed" data-speed="slow" aria-pressed="${activeSpeed === "slow" ? "true" : "false"}">🐢 0.75x</button>
          <button type="button" class="btn-speed-pill ${activeSpeed === "half" ? "is-active" : ""}" data-action="set-speed" data-speed="half" aria-pressed="${activeSpeed === "half" ? "true" : "false"}">🐌 0.5x</button>
        </div>
        <span class="stage-count">已配對 ${matchedCount} / ${totalPairs} 組</span>
      </div>

      <h2 class="stage-instruction">翻開兩張卡片，把「圖示中文」和「英文單字」配成一對！</h2>

      <div class="matching-grid" role="group" aria-label="翻牌配對卡片區">
        ${cardsHtml}
      </div>

      ${solved ? `
        <div class="stage-next-bar">
          <div class="stage-next-bar__msg">🌟 超強記憶力！${totalPairs} 組全部配對成功！</div>
          <button type="button" class="btn btn-success btn-lg" data-action="next-question">
            <span>前往下一階段</span>
            <span aria-hidden="true">➡️</span>
          </button>
        </div>
      ` : ""}
    </div>
  `;
}

/**
 * 11. renderStageSpelling(question, state)
 * question: { target: WordItem, index, total }
 * state: { slots, tiles, hintShown, solved, shakeError }
 */
export function renderStageSpelling(question, state = {}) {
  const target = (question && question.target) || {};
  const index = Number(question && question.index) || 0;
  const total = Math.max(1, Number(question && question.total) || 5);
  const slots = Array.isArray(state.slots) ? state.slots : [];
  const tiles = Array.isArray(state.tiles) ? state.tiles : [];
  const hintShown = Boolean(state.hintShown);
  const solved = Boolean(state.solved);
  const shakeError = Boolean(state.shakeError);

  const allFilled = slots.length > 0 && slots.every((s) => s.isSpace || (s.char !== null && s.char !== ""));

  const slotsHtml = slots.map((slot) => {
    if (slot.isSpace) {
      return `<span class="spell-slot spell-slot--space" aria-hidden="true"></span>`;
    }
    const filled = slot.char !== null && slot.char !== undefined && slot.char !== "";
    if (!filled) {
      return `<span class="spell-slot is-empty" aria-label="空格 ${Number(slot.index) + 1}"></span>`;
    }
    const vowelCls = isVowelChar(slot.char) ? "tile-vowel" : "tile-consonant";
    if (slot.fixed || solved) {
      return `<span class="spell-slot is-filled is-fixed ${vowelCls}">${escapeHtml(slot.char)}</span>`;
    }
    return `
      <button
        type="button"
        class="spell-slot is-filled ${vowelCls}"
        data-action="remove-letter"
        data-slot-index="${Number(slot.index)}"
        aria-label="移出字母 ${escapeHtml(slot.char)}"
      >${escapeHtml(slot.char)}</button>
    `;
  }).join("");

  const tilesHtml = tiles.map((tile) => {
    const vowelCls = tile.isVowel ? "tile-vowel" : "tile-consonant";
    const usedCls = tile.used ? "is-used" : "";
    return `
      <button
        type="button"
        class="letter-tile ${vowelCls} ${usedCls}"
        data-action="pick-letter"
        data-tile-id="${escapeHtml(tile.tileId)}"
        ${tile.used || solved ? "disabled" : ""}
      >${escapeHtml(tile.char)}</button>
    `;
  }).join("");

  return `
    <div class="stage-card stage-card--spelling">
      <div class="stage-badge-row">
        <span class="stage-tag">🔤 Phonics 拼字積木</span>
        <span class="stage-count">第 ${index + 1} / ${total} 題</span>
      </div>

      <div class="spelling-clue">
        <div class="spelling-clue__visual">
          <span class="spelling-clue__emoji" aria-hidden="true">${escapeHtml(target.emoji || "✏️")}</span>
          <div class="spelling-clue__text">
            <div class="spelling-clue__zh">${escapeHtml(target.zh || "")}</div>
            ${(hintShown || solved) && target.phonics
              ? `<div class="spelling-clue__phonics">💡 音節提示：<strong>${escapeHtml(target.phonics)}</strong></div>`
              : `<div class="spelling-clue__hint">點擊下方字母積木，拼出正確單字！</div>`}
          </div>
        </div>
        ${renderAudioButtons(target.audioNormal, target.audioSlow, target.audioHalf, target.word, "1.0x 聽發音", "0.75x 慢速", "0.5x 超慢速", state.activeSpeed)}
      </div>

      <div class="phonics-legend" aria-label="母音與子音顏色說明">
        <span class="legend-dot legend-dot--vowel">橘色：母音 (a, e, i, o, u)</span>
        <span class="legend-dot legend-dot--consonant">藍色：子音</span>
      </div>

      <div class="spelling-slots ${shakeError ? "is-shake" : ""} ${solved ? "is-solved" : ""}" role="group" aria-label="拼字空格">
        ${slotsHtml}
      </div>

      <div class="spelling-tiles" role="group" aria-label="字母積木區">
        ${tilesHtml}
      </div>

      ${solved ? `
        <div class="stage-next-bar">
          <div class="stage-next-bar__msg">🌟 拼字成功！<strong>${escapeHtml(target.word || "")}</strong>（${escapeHtml(target.phonics || "")}）</div>
          <button type="button" class="btn btn-success btn-lg" data-action="next-question">
            <span>下一題</span>
            <span aria-hidden="true">➡️</span>
          </button>
        </div>
      ` : `
        <div class="stage-action-bar">
          <button type="button" class="btn btn-hint" data-action="spelling-hint">
            <span aria-hidden="true">💡</span>
            <span>提示字母</span>
          </button>
          <button type="button" class="btn btn-soft" data-action="spelling-clear">
            <span aria-hidden="true">🔄</span>
            <span>清除</span>
          </button>
          <button type="button" class="btn btn-primary btn-lg ${allFilled ? "is-ready" : ""}" data-action="spelling-check">
            <span aria-hidden="true">✨</span>
            <span>檢查拼字</span>
          </button>
        </div>
      `}
    </div>
  `;
}

/**
 * 12. renderStageSentence(question, state)
 * question: { target: SentenceItem, index, total }
 * state: { placed, tokens, solved, shakeError }
 */
export function renderStageSentence(question, state = {}) {
  const target = (question && question.target) || {};
  const index = Number(question && question.index) || 0;
  const total = Math.max(1, Number(question && question.total) || 2);
  const placed = Array.isArray(state.placed) ? state.placed : [];
  const tokens = Array.isArray(state.tokens) ? state.tokens : [];
  const solved = Boolean(state.solved);
  const shakeError = Boolean(state.shakeError);

  const allPlaced = placed.length > 0 && placed.every((p) => p.text !== null && p.text !== "");

  const carsHtml = placed.map((slot) => {
    const hasToken = slot.text !== null && slot.text !== undefined && slot.text !== "";
    if (!hasToken) {
      return `
        <div class="train-car is-empty" aria-label="第 ${Number(slot.slotIndex) + 1} 節空車廂">
          <span class="train-car__coupler" aria-hidden="true"></span>
          <span class="train-car__body">
            <span class="train-car__placeholder">${Number(slot.slotIndex) + 1}</span>
          </span>
          <span class="train-car__wheels" aria-hidden="true"><span></span><span></span></span>
        </div>
      `;
    }

    if (solved) {
      return `
        <div class="train-car is-filled is-solved">
          <span class="train-car__coupler" aria-hidden="true"></span>
          <span class="train-car__body">
            <span class="train-car__text">${escapeHtml(slot.text)}</span>
          </span>
          <span class="train-car__wheels" aria-hidden="true"><span></span><span></span></span>
        </div>
      `;
    }

    return `
      <button
        type="button"
        class="train-car is-filled"
        data-action="remove-token"
        data-slot-index="${Number(slot.slotIndex)}"
        aria-label="移出詞塊 ${escapeHtml(slot.text)}"
      >
        <span class="train-car__coupler" aria-hidden="true"></span>
        <span class="train-car__body">
          <span class="train-car__text">${escapeHtml(slot.text)}</span>
        </span>
        <span class="train-car__wheels" aria-hidden="true"><span></span><span></span></span>
      </button>
    `;
  }).join("");

  const tokensHtml = tokens.map((tok) => `
    <button
      type="button"
      class="token-tile ${tok.used ? "is-used" : ""}"
      data-action="pick-token"
      data-token-id="${escapeHtml(tok.tokenId)}"
      ${tok.used || solved ? "disabled" : ""}
    >${escapeHtml(tok.text)}</button>
  `).join("");

  return `
    <div class="stage-card stage-card--sentence">
      <div class="stage-badge-row">
        <span class="stage-tag">🚂 句型火車</span>
        <span class="stage-count">第 ${index + 1} / ${total} 句</span>
      </div>

      <div class="sentence-clue">
        <div class="sentence-clue__visual">
          <span class="sentence-clue__emoji" aria-hidden="true">${escapeHtml(target.emoji || "💬")}</span>
          <div class="sentence-clue__text">
            <div class="sentence-clue__label">照順序把詞塊放上火車車廂：</div>
            <div class="sentence-clue__zh">${escapeHtml(target.zh || "")}</div>
          </div>
        </div>
        ${renderAudioButtons(target.audioNormal, target.audioSlow, target.audioHalf, target.en, "1.0x 整句", "0.75x 慢速", "0.5x 超慢速", state.activeSpeed)}
      </div>

      <div class="train-scene ${solved ? "is-departing" : ""} ${shakeError ? "is-shake" : ""}">
        <div class="train-consist" role="group" aria-label="句型火車車廂">
          <div class="train-engine" aria-hidden="true">
            <span class="train-engine__steam">☁️</span>
            <span class="train-engine__chimney"></span>
            <span class="train-engine__body">🚂</span>
            <span class="train-engine__wheels"><span></span><span></span></span>
          </div>
          ${carsHtml}
        </div>
        <div class="train-track" aria-hidden="true"></div>
      </div>

      <div class="sentence-tokens" role="group" aria-label="字詞積木區">
        ${tokensHtml}
      </div>

      ${solved ? `
        <div class="stage-next-bar stage-next-bar--train">
          <div class="stage-next-bar__msg">🚂 嘟嘟！火車順利出發：<strong>${escapeHtml(target.en || "")}</strong></div>
          <button type="button" class="btn btn-success btn-lg" data-action="next-question">
            <span>前往下一站</span>
            <span aria-hidden="true">➡️</span>
          </button>
        </div>
      ` : `
        <div class="stage-action-bar">
          <button type="button" class="btn btn-soft" data-action="sentence-clear">
            <span aria-hidden="true">🔄</span>
            <span>重新排列</span>
          </button>
          <button type="button" class="btn btn-primary btn-lg ${allPlaced ? "is-ready" : ""}" data-action="sentence-check">
            <span aria-hidden="true">🚂</span>
            <span>啟動小火車！</span>
          </button>
        </div>
      `}
    </div>
  `;
}

/**
 * 13. renderRewardModal(result)
 * result: { mode, title, stars, accuracy, earnedStars, islandId, levelId, nextLevelId, badgeUnlocked }
 */
export function renderRewardModal(result = {}) {
  const mode = result.mode === "warmup" ? "warmup" : "level";
  const title = escapeHtml(result.title || (mode === "warmup" ? "今日錯題暖身完成！" : "關卡過關！"));
  const stars = Math.max(1, Math.min(3, Number(result.stars) || 1));
  const accuracy = Math.max(0, Math.min(100, Math.round(Number(result.accuracy) || 0)));
  const earnedStars = Math.max(0, Number(result.earnedStars) || 0);
  const islandId = escapeHtml(result.islandId || "");
  const levelId = escapeHtml(result.levelId || "");
  const nextLevelId = result.nextLevelId ? escapeHtml(result.nextLevelId) : "";
  const badge = result.badgeUnlocked || null;

  let praise = "完成探險！你超勇敢！";
  if (stars === 3) praise = "太神啦！你是英文探險滿分小達人！";
  else if (stars === 2) praise = "表現好棒！離滿分只差一點點囉！";

  let starBurstHtml = "";
  for (let i = 1; i <= 3; i += 1) {
    const active = i <= stars;
    starBurstHtml += `
      <span class="reward-star ${active ? "is-earned" : "is-unearned"} reward-star--${i}" aria-hidden="true">
        ${active ? "⭐" : "☆"}
      </span>
    `;
  }

  return `
    <div class="reward-content">
      <div class="reward-confetti" aria-hidden="true">
        <span>🎉</span><span>✨</span><span>🌟</span><span>🎈</span>
      </div>

      <div class="reward-eyebrow">${mode === "warmup" ? "⚡ 記憶暖身大成功" : "🏆 闖關大成功"}</div>
      <h2 class="reward-title">${title}</h2>

      <div class="reward-stars" aria-label="獲得 ${stars} 顆星">
        ${starBurstHtml}
      </div>

      <p class="reward-praise">${praise}</p>

      <div class="reward-metrics">
        <div class="reward-metric">
          <span class="reward-metric__label">首次答對率</span>
          <strong class="reward-metric__val">${accuracy}%</strong>
        </div>
        <div class="reward-metric">
          <span class="reward-metric__label">新增星星</span>
          <strong class="reward-metric__val">+${earnedStars} ⭐</strong>
        </div>
      </div>

      ${badge ? `
        <div class="reward-badge-unlock">
          <span class="reward-badge-unlock__emoji" aria-hidden="true">${escapeHtml(badge.emoji || "🏅")}</span>
          <div>
            <div class="reward-badge-unlock__eyebrow">🎊 恭喜解鎖島嶼徽章！</div>
            <strong class="reward-badge-unlock__name">${escapeHtml(badge.name || "")}</strong>
          </div>
        </div>
      ` : ""}

      <div class="reward-actions">
        ${nextLevelId ? `
          <button type="button" class="btn btn-primary btn-lg" data-action="next-level" data-level-id="${nextLevelId}">
            <span aria-hidden="true">🚀</span>
            <span>挑戰下一關</span>
          </button>
        ` : ""}
        ${mode === "level" ? `
          <button type="button" class="btn btn-secondary" data-action="replay-level" data-level-id="${levelId}">
            <span aria-hidden="true">🔁</span>
            <span>再玩一次</span>
          </button>
          <button type="button" class="btn btn-soft" data-action="go-island" data-island-id="${islandId}">
            <span aria-hidden="true">🏝️</span>
            <span>回到本島關卡</span>
          </button>
        ` : ""}
        <button type="button" class="btn btn-ghost" data-action="go-home">
          <span aria-hidden="true">🗺️</span>
          <span>回到探險地圖</span>
        </button>
      </div>
    </div>
  `;
}

/**
 * 14. renderEyeRestModal(minutesPlayed)
 */
export function renderEyeRestModal(minutesPlayed = 15) {
  const mins = Math.max(1, Math.round(Number(minutesPlayed) || 15));
  return `
    <div class="eye-rest-content">
      <div class="eye-rest-illustration" aria-hidden="true">🌿🦉👀</div>
      <div class="eye-rest-eyebrow">護眼小提醒</div>
      <h2 class="eye-rest-title">已經專心探險 ${mins} 分鐘囉！</h2>
      <p class="eye-rest-desc">
        讓眼睛休息一下，才能在探險島看得更清楚、學得更厲害喔！
      </p>

      <ul class="eye-rest-tips">
        <li>🌳 看看窗外遠方 20 秒，放鬆眼睛</li>
        <li>💧 站起來喝一口溫水、伸個大懶腰</li>
        <li>😌 輕輕眨眨眼睛 10 次</li>
      </ul>

      <div class="eye-rest-actions">
        <button type="button" class="btn btn-primary btn-lg" data-action="resume-from-eye-rest">
          <span aria-hidden="true">✨</span>
          <span>休息好了，繼續探險</span>
        </button>
        <button type="button" class="btn btn-soft btn-lg" data-action="finish-for-today">
          <span aria-hidden="true">🏡</span>
          <span>今天先到這裡</span>
        </button>
      </div>
    </div>
  `;
}

/**
 * 15. renderParentView(stats, wrongItems, settings, gradeMeta)
 */
export function renderParentView(stats = {}, wrongItems = [], settings = {}, gradeMeta = null) {
  const selectedGrade = String(gradeMeta?.id ?? settings.selectedGrade ?? stats.gradeId ?? "4") === "1" ? "1" : "4";
  const defaultMeta = selectedGrade === "1"
    ? { id: "1", label: "國小一年級（入門）", shortLabel: "一年級", badge: "🌱" }
    : { id: "4", label: "國小四年級（康軒主題）", shortLabel: "四年級", badge: "🚀" };
  const activeMeta = {
    id: selectedGrade,
    label: gradeMeta?.label || defaultMeta.label,
    shortLabel: gradeMeta?.shortLabel || defaultMeta.shortLabel,
    badge: gradeMeta?.badge || defaultMeta.badge,
  };

  const completedLevels = Number(stats.completedLevels) || 0;
  const totalLevels = Number(stats.totalLevels) || (selectedGrade === "1" ? 12 : 15);
  const totalStars = Number(stats.totalStars) || 0;
  const masteredItems = Number(stats.masteredItems) || 0;
  const totalItems = Number(stats.totalItems) || (selectedGrade === "1" ? 78 : 105);
  const todayMinutes = Number(stats.todayMinutes) || 0;
  const streakDays = Number(stats.streakDays) || 0;
  const currentEyeLimit = Number(settings.eyeRestMinutes) || 15;

  const limitOptions = [10, 15, 20].map((m) => `
    <button
      type="button"
      class="btn btn-chip ${currentEyeLimit === m ? "is-active" : ""}"
      data-action="set-eye-limit"
      data-minutes="${m}"
      aria-pressed="${currentEyeLimit === m ? "true" : "false"}"
    >${m} 分鐘</button>
  `).join("");

  const list = Array.isArray(wrongItems) ? wrongItems : [];
  const wrongRowsHtml = list.length === 0
    ? `
      <div class="parent-empty-wrong">
        <span aria-hidden="true">🎉</span>
        <p>太棒了！目前沒有待加強的錯題紀錄。</p>
      </div>
    `
    : list.map((item) => {
        const typeLabel = item.itemType === "sentence" ? "句型" : "單字";
        const boxNum = Math.max(1, Math.min(4, Number(item.box) || 1));
        return `
          <div class="wrong-row">
            <div class="wrong-row__main">
              <span class="wrong-row__emoji" aria-hidden="true">${escapeHtml(item.emoji || "📘")}</span>
              <div class="wrong-row__text">
                <div class="wrong-row__title">
                  <span class="wrong-row__type">${typeLabel}</span>
                  <strong>${escapeHtml(item.text || "")}</strong>
                </div>
                <div class="wrong-row__zh">${escapeHtml(item.zh || "")}</div>
              </div>
            </div>
            <div class="wrong-row__meta">
              <span class="wrong-badge wrong-badge--count">錯 ${Number(item.wrongCount) || 0} 次</span>
              <span class="wrong-badge wrong-badge--box">Box ${boxNum}</span>
              <span class="wrong-badge wrong-badge--due">${escapeHtml(item.nextReviewLabel || "待複習")}</span>
              <div class="wrong-row__audio-group" role="group" aria-label="錯題三段速度試聽">
                <button
                  type="button"
                  class="btn btn-mini-audio"
                  data-action="play-audio"
                  data-audio-url="${escapeHtml(item.audioNormal || "")}"
                  data-speed="normal"
                  data-fallback-text="${escapeHtml(item.text || "")}"
                  aria-label="1.0 倍速試聽 ${escapeHtml(item.text || "")}"
                >🔊 1.0x</button>
                <button
                  type="button"
                  class="btn btn-mini-audio btn-mini-audio--slow"
                  data-action="play-audio"
                  data-audio-url="${escapeHtml(item.audioSlow || "")}"
                  data-speed="slow"
                  data-fallback-text="${escapeHtml(item.text || "")}"
                  aria-label="0.75 倍速試聽 ${escapeHtml(item.text || "")}"
                >🐢 0.75x</button>
                <button
                  type="button"
                  class="btn btn-mini-audio btn-mini-audio--half"
                  data-action="play-audio"
                  data-audio-url="${escapeHtml(item.audioHalf || "")}"
                  data-speed="half"
                  data-fallback-text="${escapeHtml(item.text || "")}"
                  aria-label="0.5 倍速試聽 ${escapeHtml(item.text || "")}"
                >🐌 0.5x</button>
              </div>
            </div>
          </div>
        `;
      }).join("");

  return `
    <div class="parent-dashboard">
      <div class="parent-header">
        <div>
          <div class="parent-header__top-row">
            <span class="parent-header__eyebrow">🛡️ 家長管理與學習報表</span>
            <span class="parent-grade-pill">${escapeHtml(activeMeta.badge)} 目前檢視：${escapeHtml(activeMeta.label)}</span>
          </div>
          <h1 class="parent-header__title">單字探險島・學習總覽</h1>
        </div>
        <div class="parent-header__actions">
          <div class="grade-picker grade-picker--inline">
            <label for="parent-select-grade" class="sr-only">切換檢視年級</label>
            <select
              id="parent-select-grade"
              class="grade-select grade-select--parent"
              aria-label="切換檢視年級"
              data-action="change-grade"
            >
              <option value="1" ${selectedGrade === "1" ? "selected" : ""}>🌱 國小一年級（入門）</option>
              <option value="4" ${selectedGrade === "4" ? "selected" : ""}>🚀 國小四年級（康軒主題）</option>
            </select>
          </div>
          <button type="button" class="btn btn-soft" data-action="go-home">
            <span aria-hidden="true">⬅️</span>
            <span>返回探險地圖</span>
          </button>
        </div>
      </div>

      <section class="parent-section" aria-label="學習統計數據">
        <h2 class="parent-section__title">📊 學習進度總覽（${escapeHtml(activeMeta.shortLabel)}）</h2>
        <div class="parent-stats-grid">
          <div class="parent-stat-card">
            <span class="parent-stat-card__label">完成關卡</span>
            <strong class="parent-stat-card__val">${completedLevels} / ${totalLevels}</strong>
          </div>
          <div class="parent-stat-card">
            <span class="parent-stat-card__label">累積星星</span>
            <strong class="parent-stat-card__val">⭐ ${totalStars}</strong>
          </div>
          <div class="parent-stat-card">
            <span class="parent-stat-card__label">已精熟字句</span>
            <strong class="parent-stat-card__val">${masteredItems} / ${totalItems}</strong>
          </div>
          <div class="parent-stat-card">
            <span class="parent-stat-card__label">今日學習</span>
            <strong class="parent-stat-card__val">${todayMinutes} 分鐘</strong>
          </div>
          <div class="parent-stat-card">
            <span class="parent-stat-card__label">連續天數</span>
            <strong class="parent-stat-card__val">🔥 ${streakDays} 天</strong>
          </div>
        </div>
      </section>

      <section class="parent-section" aria-label="護眼休息設定">
        <div class="parent-setting-row">
          <div>
            <h2 class="parent-section__title">👀 護眼休息提醒門檻</h2>
            <p class="parent-section__desc">每累計遊玩達設定時間，自動彈出溫和護眼休息畫面。</p>
          </div>
          <div class="chip-group" role="group" aria-label="選擇護眼時間">
            ${limitOptions}
          </div>
        </div>
      </section>

      <section class="parent-section" aria-label="錯題本與間隔複習排行">
        <div class="parent-section__head">
          <div>
            <h2 class="parent-section__title">📝 錯題本與 Leitner 複習清單（${escapeHtml(activeMeta.shortLabel)}）</h2>
            <p class="parent-section__desc">答錯的字句會自動降回 Box 1，並於下次開玩前安排 3–5 題暖身複習。</p>
          </div>
          <span class="parent-count-pill">共 ${list.length} 筆紀錄</span>
        </div>
        <div id="parent-wrong-list" class="parent-wrong-list">
          ${wrongRowsHtml}
        </div>
      </section>

      <section class="parent-section parent-section--backup" aria-label="本機資料備份與還原">
        <h2 class="parent-section__title">💾 學習進度備份與管理（100% 離線本機儲存）</h2>
        <p class="parent-section__desc">所有年級的進度與錯題皆存於本機 iPad，可隨時匯出全部年級的 JSON 備份檔，或匯入備份檔還原（同時相容舊版 v1 與新版 v2）。</p>
        <div class="parent-backup-actions">
          <button id="btn-export-json" type="button" class="btn btn-primary" data-action="export-backup">
            <span aria-hidden="true">📥</span>
            <span>匯出全部年級進度 (JSON)</span>
          </button>
          <button id="btn-import-json" type="button" class="btn btn-secondary" data-action="trigger-import">
            <span aria-hidden="true">📤</span>
            <span>匯入備份還原</span>
          </button>
          <button id="btn-reset-grade" type="button" class="btn btn-soft" data-action="reset-grade-data">
            <span aria-hidden="true">🧹</span>
            <span>清除${escapeHtml(activeMeta.shortLabel)}進度</span>
          </button>
          <button id="btn-reset-all" type="button" class="btn btn-danger-outline" data-action="reset-all-data">
            <span aria-hidden="true">🗑️</span>
            <span>清除全部年級進度</span>
          </button>
        </div>
      </section>
    </div>
  `;
}
