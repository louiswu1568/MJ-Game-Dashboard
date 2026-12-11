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

  let currentVoiceSource = null;
  let currentVoiceGain = null;
  let isAudioPlaying = false;
  const audioBufferCache = new Map();

  function stopCurrentAudio() {
    if (currentVoiceSource && currentVoiceGain && audioCtx) {
      try {
        const now = audioCtx.currentTime;
        const srcToStop = currentVoiceSource;
        const gainToFade = currentVoiceGain;
        // 採樣級 20ms 柔順淡出後再停止，從物理上徹底根除切斷爆音
        gainToFade.gain.cancelScheduledValues(now);
        gainToFade.gain.setValueAtTime(Math.max(0.0001, gainToFade.gain.value), now);
        gainToFade.gain.linearRampToValueAtTime(0.0001, now + 0.02);
        srcToStop.stop(now + 0.025);
      } catch (_e) {
        // Ignore already stopped
      }
    }
    currentVoiceSource = null;
    currentVoiceGain = null;
    isAudioPlaying = false;
  }

  /**
   * 播放真實人聲語音（統一走 Web Audio API AudioBufferSourceNode + Master Limiter）
   * - 所有語音與音效共用同一條音訊管線，起音 15ms 淡入、中斷 20ms 淡出，徹底杜絕爆音
   */
  function speak(text, priority, speakerIdx) {
    if (!voiceEnabled || !text) return Promise.resolve();
    const spk = typeof speakerIdx === "number" ? speakerIdx : 0;

    if (!priority && isAudioPlaying) return Promise.resolve();

    const ctx = getAudioContext();
    if (!ctx) return Promise.resolve();

    stopCurrentAudio();
    isAudioPlaying = true;

    return new Promise((resolve) => {
      let settled = false;
      const done = () => {
        if (settled) return;
        settled = true;
        resolve();
      };
      const guardTimer = setTimeout(() => {
        isAudioPlaying = false;
        done();
      }, 4500);

      const playDecodedBuffer = (audioBuf) => {
        try {
          const now = ctx.currentTime + 0.015;
          const src = ctx.createBufferSource();
          const gain = ctx.createGain();
          src.buffer = audioBuf;
          // 15ms 柔順淡入 + 尾端 15ms 柔順淡出
          const dur = audioBuf.duration || 0.5;
          gain.gain.setValueAtTime(0.0001, now);
          gain.gain.linearRampToValueAtTime(0.85, now + Math.min(0.015, dur * 0.2));
          if (dur > 0.04) {
            gain.gain.setValueAtTime(0.85, now + dur - 0.015);
            gain.gain.linearRampToValueAtTime(0.0001, now + dur);
          }
          src.connect(gain);
          gain.connect(getSfxDestination(ctx));

          currentVoiceSource = src;
          currentVoiceGain = gain;

          src.onended = () => {
            clearTimeout(guardTimer);
            if (currentVoiceSource === src) {
              currentVoiceSource = null;
              currentVoiceGain = null;
              isAudioPlaying = false;
            }
            done();
          };
          src.start(now);
        } catch (_e) {
          clearTimeout(guardTimer);
          isAudioPlaying = false;
          done();
        }
      };

      const cacheKey = `${spk}|${voicePreset}|${text}`;
      if (audioBufferCache.has(cacheKey)) {
        playDecodedBuffer(audioBufferCache.get(cacheKey));
        return;
      }

      const url = `/api/tts?text=${encodeURIComponent(text)}&speaker=${spk}&preset=${encodeURIComponent(voicePreset)}&v=5`;
      fetch(url)
        .then((resp) => (resp.ok && resp.status === 200 ? resp.arrayBuffer() : null))
        .then((arrBuf) => {
          if (!arrBuf || arrBuf.byteLength === 0) {
            clearTimeout(guardTimer);
            isAudioPlaying = false;
            done();
            return;
          }
          ctx.decodeAudioData(
            arrBuf.slice(0),
            (decoded) => {
              audioBufferCache.set(cacheKey, decoded);
              playDecodedBuffer(decoded);
            },
            () => {
              clearTimeout(guardTimer);
              isAudioPlaying = false;
              done();
            }
          );
        })
        .catch(() => {
          clearTimeout(guardTimer);
          isAudioPlaying = false;
          done();
        });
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
