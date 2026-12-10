/**
 * 樂齡麻將真人自然語音與音效模組 (Natural Human-like Voice + Web Audio API)
 * 自動挑選裝置上最接近真人的臺灣國語自然語音 (Google 國語臺灣 / HsiaoChen / 美佳 / Meijia 等)，
 * 並支援於設定頁切換喜愛的真人語音與試聽。
 */
(function (global) {
  "use strict";

  let voiceEnabled = true;
  let sfxEnabled = true;
  let audioCtx = null;
  let masterLimiter = null;
  let selectedVoice = null;
  let availableZhVoices = [];
  let voicePreset = localStorage.getItem("mj_voice_preset") || "warm_female";

  const VOICE_PRESETS = {
    warm_female:   { label: "👩 溫柔女聲（親切陪伴）", rate: 0.90, pitch: 1.05 },
    bright_auntie: { label: "😊 活潑阿姨（熱情牌友）", rate: 0.98, pitch: 1.18 },
    steady_uncle:  { label: "👴 沉穩伯伯（低沉清晰）", rate: 0.88, pitch: 0.78 },
    slow_care:     { label: "🐢 超慢清晰（長輩專享）", rate: 0.74, pitch: 1.00 },
  };

  function getVoicePreset() {
    return voicePreset;
  }

  function setVoicePreset(presetKey) {
    if (VOICE_PRESETS[presetKey]) {
      voicePreset = presetKey;
      try {
        localStorage.setItem("mj_voice_preset", presetKey);
      } catch (_e) {
        // Ignore
      }
    }
  }

  // 優先挑選最自然、最像真人的臺灣國語發音 (排除生硬機械音)
  const PREFERRED_KEYWORDS = [
    "hsiaochen",   // Microsoft HsiaoChen Online (Natural) - Taiwan
    "hsiaoyu",     // Microsoft HsiaoYu Online (Natural) - Taiwan
    "yunjhe",      // Microsoft YunJhe Online (Natural) - Taiwan
    "google 國語", // Android Chrome / Desktop Chrome 高品質真人感語音
    "google mandarin",
    "meijia",      // macOS / iOS 臺灣美佳 (Enhanced / Premium)
    "美佳",
    "natural",
    "online",
    "enhanced",
    "premium",
  ];

  function scoreVoice(v) {
    const name = (v.name || "").toLowerCase();
    const lang = (v.lang || "").toLowerCase();
    let score = 0;

    if (lang === "zh-tw" || lang === "zh_tw") score += 100;
    else if (lang.startsWith("zh")) score += 40;
    else return -1;

    PREFERRED_KEYWORDS.forEach((kw, idx) => {
      if (name.includes(kw)) {
        score += 60 - idx * 3;
      }
    });

    // 避免舊式生硬合成音
    if (name.includes("compact") || name.includes("espeak")) score -= 40;
    return score;
  }

  function refreshVoices() {
    if (!global.speechSynthesis) return;
    const all = global.speechSynthesis.getVoices() || [];
    const zh = all
      .map((v) => ({ voice: v, score: scoreVoice(v) }))
      .filter((item) => item.score > 0)
      .sort((a, b) => b.score - a.score);

    availableZhVoices = zh.map((item) => item.voice);

    const savedURI = localStorage.getItem("mj_preferred_voice") || "";
    if (savedURI) {
      const found = availableZhVoices.find((v) => v.voiceURI === savedURI);
      if (found) {
        selectedVoice = found;
        return;
      }
    }
    if (availableZhVoices.length > 0) {
      selectedVoice = availableZhVoices[0];
    }
  }

  if (global.speechSynthesis) {
    refreshVoices();
    global.speechSynthesis.onvoiceschanged = refreshVoices;
  }

  function getAvailableVoices() {
    if (availableZhVoices.length === 0) refreshVoices();
    return availableZhVoices;
  }

  function getSelectedVoice() {
    if (!selectedVoice) refreshVoices();
    return selectedVoice;
  }

  function setPreferredVoice(voiceURI) {
    const found = availableZhVoices.find((v) => v.voiceURI === voiceURI);
    if (found) {
      selectedVoice = found;
      try {
        localStorage.setItem("mj_preferred_voice", voiceURI);
      } catch (_e) {
        // Ignore
      }
    }
  }

  function getAudioContext() {
    if (!audioCtx) {
      const Ctx = global.AudioContext || global.webkitAudioContext;
      if (Ctx) {
        audioCtx = new Ctx();
        if (audioCtx.createDynamicsCompressor) {
          masterLimiter = audioCtx.createDynamicsCompressor();
          masterLimiter.threshold.value = -12;
          masterLimiter.knee.value = 10;
          masterLimiter.ratio.value = 12;
          masterLimiter.attack.value = 0.003;
          masterLimiter.release.value = 0.15;
          masterLimiter.connect(audioCtx.destination);
        }
      }
    }
    if (audioCtx && audioCtx.state === "suspended") {
      audioCtx.resume().catch(() => {});
    }
    return audioCtx;
  }

  function getSfxDestination(ctx) {
    return masterLimiter || ctx.destination;
  }

  function playTileClick() {
    if (!sfxEnabled) return;
    const ctx = getAudioContext();
    if (!ctx) return;
    try {
      // 15ms 前瞻延遲，避免行動裝置 AudioContext 剛喚醒時產生緩衝區爆音
      const now = ctx.currentTime + 0.015;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "triangle";
      osc.frequency.setValueAtTime(560, now);
      osc.frequency.exponentialRampToValueAtTime(190, now + 0.055);
      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.linearRampToValueAtTime(0.13, now + 0.008);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.065);
      osc.connect(gain);
      gain.connect(getSfxDestination(ctx));
      osc.start(now);
      osc.stop(now + 0.072);
    } catch (_e) {
      // Ignore
    }
  }

  function playShuffleSound() {
    if (!sfxEnabled) return;
    for (let i = 0; i < 7; i++) {
      setTimeout(() => playTileClick(), i * 115);
    }
  }

  function playActionChime() {
    if (!sfxEnabled) return;
    const ctx = getAudioContext();
    if (!ctx) return;
    try {
      const now = ctx.currentTime + 0.015;
      [523.25, 659.25].forEach((freq, i) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        const t0 = now + i * 0.09;
        osc.type = "sine";
        osc.frequency.setValueAtTime(freq, t0);
        gain.gain.setValueAtTime(0.0001, t0);
        gain.gain.linearRampToValueAtTime(0.12, t0 + 0.012);
        gain.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.19);
        osc.connect(gain);
        gain.connect(getSfxDestination(ctx));
        osc.start(t0);
        osc.stop(t0 + 0.2);
      });
    } catch (_e) {
      // Ignore
    }
  }

  function playReactionSfx(mood) {
    if (!sfxEnabled) return;
    const ctx = getAudioContext();
    if (!ctx) return;
    try {
      const now = ctx.currentTime + 0.015;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "sine";
      if (mood === "shock") {
        osc.frequency.setValueAtTime(380, now);
        osc.frequency.exponentialRampToValueAtTime(620, now + 0.14);
      } else if (mood === "cheer") {
        osc.frequency.setValueAtTime(587.33, now);
        osc.frequency.setValueAtTime(880, now + 0.08);
      } else if (mood === "think") {
        osc.frequency.setValueAtTime(440, now);
        osc.frequency.exponentialRampToValueAtTime(360, now + 0.16);
      } else {
        osc.frequency.setValueAtTime(523.25, now);
        osc.frequency.exponentialRampToValueAtTime(783.99, now + 0.12);
      }
      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.linearRampToValueAtTime(0.10, now + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.2);
      osc.connect(gain);
      gain.connect(getSfxDestination(ctx));
      osc.start(now);
      osc.stop(now + 0.21);
    } catch (_e) {
      // Ignore
    }
  }

  function playWinFanfare() {
    if (!sfxEnabled) return;
    const ctx = getAudioContext();
    if (!ctx) return;
    try {
      const now = ctx.currentTime + 0.015;
      const notes = [523.25, 659.25, 783.99, 1046.5];
      notes.forEach((freq, i) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        const t0 = now + i * 0.12;
        osc.type = "triangle";
        osc.frequency.setValueAtTime(freq, t0);
        gain.gain.setValueAtTime(0.0001, t0);
        gain.gain.linearRampToValueAtTime(0.14, t0 + 0.015);
        gain.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.35);
        osc.connect(gain);
        gain.connect(getSfxDestination(ctx));
        osc.start(t0);
        osc.stop(t0 + 0.36);
      });
    } catch (_e) {
      // Ignore
    }
  }

  // 為四位不同角色自動配對最貼近真實性別與年齡的裝置語音
  function pickVoiceForSpeaker(speakerIdx) {
    const voices = getAvailableVoices();
    if (!voices.length) return getSelectedVoice();

    const findByKw = (kws) =>
      voices.find((v) => {
        const n = (v.name || "").toLowerCase();
        return kws.some((k) => n.includes(k));
      });

    if (speakerIdx === 1) {
      // 王伯伯：優先找男聲（YunJhe / Yunjian / Yunxi / Kangkang / Eddy / Reed / Male）
      return findByKw(["yunjhe", "yunjian", "yunxi", "kangkang", "eddy", "reed", "male", "男"]) || voices[1 % voices.length];
    }
    if (speakerIdx === 2) {
      // 陳阿姨：優先找活潑女聲（HsiaoYu / Tingting / Meijia / Google 國語）
      return findByKw(["hsiaoyu", "tingting", "google 國語", "meijia", "美佳"]) || voices[2 % voices.length];
    }
    if (speakerIdx === 3) {
      // 林阿公：優先找低沉阿公男聲（Grandpa / YunJhe / Rocko / Eddy / Male）
      return findByKw(["grandpa", "rocko", "yunjhe", "yunjian", "kangkang", "eddy", "male", "男"]) || voices[3 % voices.length];
    }
    // 0 = 媽媽：使用使用者在設定挑選的主語音（溫柔臺灣女聲）
    return getSelectedVoice();
  }

  let currentAudioEl = null;
  let isAudioPlaying = false;
  const audioBlobUrlCache = new Map();

  function stopCurrentAudio() {
    if (currentAudioEl) {
      try {
        currentAudioEl.volume = 0;
        currentAudioEl.pause();
        currentAudioEl.currentTime = 0;
      } catch (_e) {
        // Ignore
      }
      currentAudioEl = null;
    }
    isAudioPlaying = false;
    if (global.speechSynthesis) {
      try { global.speechSynthesis.cancel(); } catch (_e) { /* ignore */ }
    }
  }

  /**
   * 播放真實人聲語音（嚴格單聲道防重疊機制，回傳 Promise 於播完時 resolve）
   * - priority=true（重要事件：吃/碰/槓/胡/點牌/報牌）：立即打斷前一句並播放
   * - priority=false（牌友閒聊）：若目前正有人在說話則略過，絕不重疊
   */
  function speak(text, priority, speakerIdx) {
    if (!voiceEnabled || !text) return Promise.resolve();
    const spk = typeof speakerIdx === "number" ? speakerIdx : 0;

    // 防止重疊：若非高優先權且目前正有人說話，直接略過
    if (!priority && isAudioPlaying) return Promise.resolve();

    stopCurrentAudio();
    isAudioPlaying = true;

    return new Promise((resolve) => {
      let settled = false;
      const done = () => {
        if (settled) return;
        settled = true;
        resolve();
      };
      // 安全逾時：避免網路延遲卡住牌局節奏
      const guardTimer = setTimeout(() => {
        isAudioPlaying = false;
        done();
      }, 4000);

      try {
        const cacheKey = `${spk}|${voicePreset}|${text}`;
        const url = `/api/tts?text=${encodeURIComponent(text)}&speaker=${spk}&preset=${encodeURIComponent(voicePreset)}&v=4`;

        const playFromSrc = (srcUrl) => {
          const audio = new Audio(srcUrl);
          // 保留 -2.5dB 動態餘裕，徹底防止平板喇叭削波爆音
          audio.volume = 0.78;
          currentAudioEl = audio;
          const finish = () => {
            clearTimeout(guardTimer);
            if (currentAudioEl === audio) {
              currentAudioEl = null;
              isAudioPlaying = false;
            }
            done();
          };
          audio.onended = finish;
          audio.onerror = finish;
          audio.play().catch(finish);
        };

        if (audioBlobUrlCache.has(cacheKey)) {
          playFromSrc(audioBlobUrlCache.get(cacheKey));
        } else {
          fetch(url)
            .then((resp) => (resp.ok && resp.status === 200 ? resp.blob() : null))
            .then((blob) => {
              if (!blob || blob.size === 0) {
                clearTimeout(guardTimer);
                isAudioPlaying = false;
                done();
                return;
              }
              const objUrl = URL.createObjectURL(blob);
              audioBlobUrlCache.set(cacheKey, objUrl);
              playFromSrc(objUrl);
            })
            .catch(() => {
              clearTimeout(guardTimer);
              isAudioPlaying = false;
              done();
            });
        }
      } catch (_e) {
        clearTimeout(guardTimer);
        isAudioPlaying = false;
        done();
      }
    });
  }

  function speakFallback(text, priority, speakerIdx) {
    if (!voiceEnabled || !text || !global.speechSynthesis) return;
    try {
      if (priority) global.speechSynthesis.cancel();
      const utter = new SpeechSynthesisUtterance(text);
      utter.lang = "zh-TW";
      const v = pickVoiceForSpeaker(speakerIdx || 0);
      if (v) utter.voice = v;
      utter.pitch = 1.0;
      utter.rate = 0.92;
      utter.volume = 1.0;
      global.speechSynthesis.speak(utter);
    } catch (_e) {
      // Ignore
    }
  }

  function setVoiceEnabled(val) {
    voiceEnabled = Boolean(val);
    if (!voiceEnabled && global.speechSynthesis) {
      global.speechSynthesis.cancel();
    }
  }

  function isVoiceEnabled() {
    return voiceEnabled;
  }

  function setSfxEnabled(val) {
    sfxEnabled = Boolean(val);
  }

  global.MahjongAudio = {
    playTileClick,
    playShuffleSound,
    playActionChime,
    playReactionSfx,
    playWinFanfare,
    speak,
    setVoiceEnabled,
    isVoiceEnabled,
    setSfxEnabled,
    getAvailableVoices,
    getSelectedVoice,
    setPreferredVoice,
    getVoicePreset,
    setVoicePreset,
    VOICE_PRESETS,
  };
})(window);
