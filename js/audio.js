// 單字探險島 — 三段速度離線音檔播放（1.0x / 0.75x / 0.5x）、Web Speech 備援、Web Audio 音效與 100% 本機跟讀錄音

let muted = false;
let audioCtx = null;
let sharedPlayer = null;
let activePlaybackToken = 0;

// 本機錄音狀態（僅存於記憶體 Blob / ObjectURL，絕不外傳）
let mediaRecorder = null;
let activeStream = null;
let recordedChunks = [];
let recordedBlobUrl = null;
let recordingPlaybackEl = null;
let recordingTimerId = null;
let activeRecognition = null;
let recordingFlag = false;

const MAX_RECORDING_MS = 8000;

function ensureAudioContext() {
  const Ctx = window.AudioContext || window.webkitAudioContext;
  if (!Ctx) return null;
  if (!audioCtx) {
    try {
      audioCtx = new Ctx();
    } catch {
      return null;
    }
  }
  if (audioCtx.state === 'suspended') {
    audioCtx.resume().catch(() => {});
  }
  return audioCtx;
}

function getSharedPlayer() {
  if (!sharedPlayer) {
    sharedPlayer = new Audio();
    sharedPlayer.preload = 'auto';
    sharedPlayer.playsInline = true;
  }
  return sharedPlayer;
}

export function unlockAudio() {
  ensureAudioContext();
  getSharedPlayer();
}

export function isMuted() {
  return muted;
}

export function setMuted(value) {
  muted = Boolean(value);
  if (muted) {
    stopAudio();
  }
}

export function stopAudio() {
  activePlaybackToken += 1;
  if (sharedPlayer) {
    try {
      sharedPlayer.pause();
      sharedPlayer.currentTime = 0;
    } catch {
      // 忽略
    }
  }
  if (recordingPlaybackEl) {
    try {
      recordingPlaybackEl.pause();
      recordingPlaybackEl.currentTime = 0;
    } catch {
      // 忽略
    }
  }
  if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
    try {
      window.speechSynthesis.cancel();
    } catch {
      // 忽略
    }
  }
}

function normalizeAudioUrl(url) {
  if (!url || typeof url !== 'string') return '';
  if (url.startsWith('./') || url.startsWith('/') || url.startsWith('http') || url.startsWith('blob:')) {
    return url;
  }
  return `./${url}`;
}

export function speakFallback(text, speed = 'normal') {
  if (muted || !text) return Promise.resolve(false);
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
    return Promise.resolve(false);
  }
  return new Promise((resolve) => {
    try {
      window.speechSynthesis.cancel();
      const utter = new SpeechSynthesisUtterance(text);
      utter.lang = 'en-US';
      utter.rate = speed === 'half' ? 0.5 : speed === 'slow' ? 0.72 : 0.95;
      utter.pitch = 1.02;

      const voices = window.speechSynthesis.getVoices?.() || [];
      const preferred =
        voices.find((v) => /samantha/i.test(v.name)) ||
        voices.find((v) => /^en[-_]US/i.test(v.lang)) ||
        voices.find((v) => /^en/i.test(v.lang));
      if (preferred) utter.voice = preferred;

      utter.onend = () => resolve(true);
      utter.onerror = () => resolve(false);
      window.speechSynthesis.speak(utter);
    } catch {
      resolve(false);
    }
  });
}

/**
 * 播放預生成 .m4a 音檔，失敗時自動降級至 Web Speech API。
 */
export function playAudio({ url, speed = 'normal', fallbackText = '' } = {}) {
  if (muted) return Promise.resolve(false);
  stopAudio();
  const token = activePlaybackToken;
  const resolvedUrl = normalizeAudioUrl(url);

  if (!resolvedUrl) {
    return speakFallback(fallbackText, speed);
  }

  return new Promise((resolve) => {
    const player = getSharedPlayer();
    let settled = false;

    const finish = (ok) => {
      if (settled) return;
      settled = true;
      player.onended = null;
      player.onerror = null;
      resolve(ok);
    };

    const fallback = () => {
      if (settled || token !== activePlaybackToken) {
        finish(false);
        return;
      }
      settled = true;
      player.onended = null;
      player.onerror = null;
      speakFallback(fallbackText, speed).then(resolve);
    };

    player.onended = () => finish(true);
    player.onerror = () => fallback();

    try {
      player.src = resolvedUrl;
      player.preservesPitch = true;
      if ('webkitPreservesPitch' in player) {
        player.webkitPreservesPitch = true;
      }
      // 0.5x 音檔由 macOS say 最慢自然語速（55 wpm，約 1.80x 時長）生成，搭配微幅 0.90x 達精準 0.5x 且維持自然清晰音質
      player.playbackRate = speed === 'half' ? 0.9 : 1.0;
      const playPromise = player.play();
      if (playPromise && typeof playPromise.then === 'function') {
        playPromise.catch((err) => {
          if (token !== activePlaybackToken) {
            finish(false);
            return;
          }
          // 若為瀏覽器自動播放政策擋下（NotAllowedError），靜默結束不報錯
          if (err && err.name === 'NotAllowedError') {
            finish(false);
            return;
          }
          fallback();
        });
      }
    } catch {
      fallback();
    }
  });
}

/**
 * Web Audio API 輕快柔和合成音效（無外部音檔相依）。
 */
export function playSfx(type) {
  if (muted) return;
  const ctx = ensureAudioContext();
  if (!ctx) return;

  const now = ctx.currentTime;

  const playTone = (freq, startOffset, duration, wave = 'sine', peakGain = 0.14) => {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = wave;
    osc.frequency.setValueAtTime(freq, now + startOffset);
    gain.gain.setValueAtTime(0.0001, now + startOffset);
    gain.gain.exponentialRampToValueAtTime(peakGain, now + startOffset + 0.018);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + startOffset + duration);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now + startOffset);
    osc.stop(now + startOffset + duration + 0.02);
  };

  switch (type) {
    case 'tap':
      playTone(540, 0, 0.07, 'triangle', 0.08);
      break;
    case 'flip':
      playTone(460, 0, 0.06, 'sine', 0.08);
      playTone(620, 0.045, 0.07, 'sine', 0.07);
      break;
    case 'hint':
      playTone(660, 0, 0.12, 'sine', 0.1);
      playTone(880, 0.09, 0.16, 'sine', 0.1);
      break;
    case 'correct':
      playTone(523.25, 0, 0.12, 'triangle', 0.14); // C5
      playTone(659.25, 0.09, 0.14, 'triangle', 0.14); // E5
      playTone(783.99, 0.18, 0.22, 'triangle', 0.15); // G5
      break;
    case 'wrong':
      // 溫和柔和的提醒音，不刺耳
      playTone(330, 0, 0.13, 'sine', 0.09);
      playTone(293.66, 0.11, 0.16, 'sine', 0.09);
      break;
    case 'train':
      playTone(523.25, 0, 0.11, 'triangle', 0.13);
      playTone(659.25, 0.1, 0.11, 'triangle', 0.13);
      playTone(783.99, 0.2, 0.14, 'triangle', 0.14);
      playTone(1046.5, 0.32, 0.28, 'triangle', 0.16);
      break;
    case 'fanfare':
      playTone(523.25, 0, 0.13, 'triangle', 0.14);
      playTone(659.25, 0.11, 0.13, 'triangle', 0.14);
      playTone(783.99, 0.22, 0.13, 'triangle', 0.14);
      playTone(1046.5, 0.34, 0.36, 'triangle', 0.16);
      break;
    case 'record-start':
      playTone(587.33, 0, 0.1, 'sine', 0.09);
      playTone(880, 0.08, 0.12, 'sine', 0.09);
      break;
    case 'record-stop':
      playTone(659.25, 0, 0.09, 'sine', 0.08);
      playTone(523.25, 0.08, 0.12, 'sine', 0.08);
      break;
    default:
      break;
  }
}

// ============================================================
// 100% 本機跟讀錄音與回放（含可選寬容語音辨識彩蛋）
// ============================================================

export function isMicSupported() {
  return Boolean(
    typeof navigator !== 'undefined' &&
      navigator.mediaDevices &&
      typeof navigator.mediaDevices.getUserMedia === 'function' &&
      typeof window !== 'undefined' &&
      typeof window.MediaRecorder === 'function'
  );
}

export function isRecording() {
  return recordingFlag;
}

export function hasRecording() {
  return Boolean(recordedBlobUrl);
}

function pickSupportedMimeType() {
  if (typeof window === 'undefined' || typeof window.MediaRecorder !== 'function') return '';
  if (typeof window.MediaRecorder.isTypeSupported !== 'function') return '';
  const candidates = [
    'audio/mp4', // iPadOS Safari 首選
    'audio/webm;codecs=opus',
    'audio/webm',
    'audio/ogg',
  ];
  for (const mime of candidates) {
    try {
      if (window.MediaRecorder.isTypeSupported(mime)) return mime;
    } catch {
      // 忽略
    }
  }
  return '';
}

function stopActiveStream() {
  if (activeStream) {
    try {
      activeStream.getTracks().forEach((track) => track.stop());
    } catch {
      // 忽略
    }
    activeStream = null;
  }
}

function stopSpeechRecognition() {
  if (activeRecognition) {
    try {
      activeRecognition.onresult = null;
      activeRecognition.onerror = null;
      activeRecognition.onend = null;
      activeRecognition.stop();
    } catch {
      // 忽略
    }
    activeRecognition = null;
  }
}

function cleanWordForCompare(str) {
  return String(str || '')
    .toLowerCase()
    .replace(/[^a-z\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function editDistance(a, b) {
  const m = a.length;
  const n = b.length;
  const dp = Array.from({ length: m + 1 }, () => new Array(n + 1).fill(0));
  for (let i = 0; i <= m; i += 1) dp[i][0] = i;
  for (let j = 0; j <= n; j += 1) dp[0][j] = j;
  for (let i = 1; i <= m; i += 1) {
    for (let j = 1; j <= n; j += 1) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      dp[i][j] = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + cost);
    }
  }
  return dp[m][n];
}

function isTolerantSpeechMatch(transcript, targetWord) {
  const cleanTarget = cleanWordForCompare(targetWord);
  const cleanText = cleanWordForCompare(transcript);
  if (!cleanTarget || !cleanText) return false;
  if (cleanText.includes(cleanTarget)) return true;
  const words = cleanText.split(' ');
  const maxDist = cleanTarget.length >= 5 ? 2 : cleanTarget.length >= 4 ? 1 : 0;
  return words.some((w) => editDistance(w, cleanTarget) <= maxDist);
}

export function clearRecording() {
  if (recordingTimerId) {
    clearTimeout(recordingTimerId);
    recordingTimerId = null;
  }
  stopSpeechRecognition();
  if (mediaRecorder && recordingFlag) {
    try {
      mediaRecorder.onstop = null;
      mediaRecorder.stop();
    } catch {
      // 忽略
    }
  }
  mediaRecorder = null;
  recordingFlag = false;
  recordedChunks = [];
  stopActiveStream();

  if (recordingPlaybackEl) {
    try {
      recordingPlaybackEl.pause();
      recordingPlaybackEl.src = '';
    } catch {
      // 忽略
    }
    recordingPlaybackEl = null;
  }
  if (recordedBlobUrl) {
    try {
      URL.revokeObjectURL(recordedBlobUrl);
    } catch {
      // 忽略
    }
    recordedBlobUrl = null;
  }
}

/**
 * 開始本機錄音。若無麥克風或拒絕權限，回傳 { ok: false, reason } 且絕不拋出未捕捉錯誤。
 */
export async function startRecording({ targetWord = '', onComplete } = {}) {
  if (!isMicSupported()) {
    return {
      ok: false,
      reason: 'unsupported',
      message: '這台裝置目前不支援麥克風錄音，沒關係！直接大聲跟著念就很棒喔！',
    };
  }

  stopAudio();
  clearRecording();

  let stream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: true });
  } catch {
    return {
      ok: false,
      reason: 'denied',
      message: '未開啟麥克風權限也沒關係！大聲念完就可以點下面按鈕前進喔！',
    };
  }

  activeStream = stream;
  recordedChunks = [];

  const mimeType = pickSupportedMimeType();
  try {
    mediaRecorder = mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream);
  } catch {
    try {
      mediaRecorder = new MediaRecorder(stream);
    } catch {
      stopActiveStream();
      return {
        ok: false,
        reason: 'init-failed',
        message: '錄音功能暫時無法啟動，直接大聲跟著念一遍也很棒喔！',
      };
    }
  }

  // 可選彩蛋：若瀏覽器支援 SpeechRecognition，於錄音同時寬容辨識，失敗完全靜默
  let speechMatch = 'unsupported';
  const SpeechRec = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (SpeechRec && targetWord) {
    try {
      const rec = new SpeechRec();
      rec.lang = 'en-US';
      rec.interimResults = false;
      rec.maxAlternatives = 3;
      speechMatch = 'idle';
      rec.onresult = (event) => {
        const alts = event.results?.[0];
        if (!alts) return;
        for (let i = 0; i < alts.length; i += 1) {
          if (isTolerantSpeechMatch(alts[i].transcript, targetWord)) {
            speechMatch = 'matched';
            break;
          }
        }
        if (speechMatch !== 'matched') {
          speechMatch = 'try-again';
        }
      };
      rec.onerror = () => {
        // 離線或無權限時靜默忽略，絕不顯示錯誤
      };
      rec.start();
      activeRecognition = rec;
    } catch {
      speechMatch = 'unsupported';
    }
  }

  mediaRecorder.ondataavailable = (event) => {
    if (event.data && event.data.size > 0) {
      recordedChunks.push(event.data);
    }
  };

  mediaRecorder.onstop = () => {
    if (recordingTimerId) {
      clearTimeout(recordingTimerId);
      recordingTimerId = null;
    }
    recordingFlag = false;
    stopSpeechRecognition();
    stopActiveStream();

    const finalMime = mediaRecorder?.mimeType || mimeType || 'audio/mp4';
    if (recordedChunks.length > 0) {
      const blob = new Blob(recordedChunks, { type: finalMime });
      if (recordedBlobUrl) {
        URL.revokeObjectURL(recordedBlobUrl);
      }
      recordedBlobUrl = URL.createObjectURL(blob);
    }

    playSfx('record-stop');
    if (typeof onComplete === 'function') {
      onComplete({
        hasRecording: Boolean(recordedBlobUrl),
        speechMatch,
      });
    }
  };

  try {
    mediaRecorder.start();
    recordingFlag = true;
    playSfx('record-start');
    recordingTimerId = setTimeout(() => {
      if (recordingFlag) {
        stopRecording();
      }
    }, MAX_RECORDING_MS);
    return { ok: true };
  } catch {
    clearRecording();
    return {
      ok: false,
      reason: 'start-failed',
      message: '錄音未能開始，別擔心！直接大聲跟著念就很棒喔！',
    };
  }
}

export function stopRecording() {
  if (!mediaRecorder || !recordingFlag) return false;
  if (recordingTimerId) {
    clearTimeout(recordingTimerId);
    recordingTimerId = null;
  }
  try {
    mediaRecorder.stop();
    return true;
  } catch {
    recordingFlag = false;
    stopActiveStream();
    return false;
  }
}

export function playRecording() {
  if (!recordedBlobUrl || muted) return Promise.resolve(false);
  stopAudio();
  return new Promise((resolve) => {
    try {
      const el = new Audio(recordedBlobUrl);
      el.playsInline = true;
      recordingPlaybackEl = el;
      el.onended = () => resolve(true);
      el.onerror = () => resolve(false);
      const p = el.play();
      if (p && typeof p.catch === 'function') {
        p.catch(() => resolve(false));
      }
    } catch {
      resolve(false);
    }
  });
}
