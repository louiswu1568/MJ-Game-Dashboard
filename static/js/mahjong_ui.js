/**
 * 樂齡臺灣 16 張麻將 — 互動介面與遊戲主流程控制器
 */
(function () {
  "use strict";

  const E = window.MahjongEngine;
  const A = window.MahjongAudio;
  const X = window.MahjongExtras;

  const IRON_WALL_LIMIT = 16; // 臺灣麻將海底保留 16 張 (8 墩) 流局
  let PLAYER_NAMES = X ? X.getPlayerNames() : ["媽媽", "王伯伯", "陳阿姨", "林阿公"];
  // 每個座位目前坐的是哪位角色 (0=媽媽固定坐下方, 1=王伯伯, 2=陳阿姨, 3=林阿公，開新局抓風時會洗牌換座位)
  let SEAT_CHARACTERS = [0, 1, 2, 3];

  function getSeatName(seatIdx) {
    return PLAYER_NAMES[SEAT_CHARACTERS[seatIdx]] || PLAYER_NAMES[seatIdx];
  }

  function getSeatVoiceId(seatIdx) {
    return SEAT_CHARACTERS[seatIdx];
  }

  function shuffleSeatsAndDrawDealer() {
    // 抓風抽座位：3 位牌友隨機換座位（下家/對家/上家），並抽東風莊家
    const aiChars = [1, 2, 3];
    for (let i = aiChars.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      const tmp = aiChars[i];
      aiChars[i] = aiChars[j];
      aiChars[j] = tmp;
    }
    SEAT_CHARACTERS = [0, aiChars[0], aiChars[1], aiChars[2]];
    state.dealer = Math.floor(Math.random() * 4);
    state.dealerStreak = 0;
    state.roundWind = 0;
    state.roundNumber = 1;

    // 同步更新畫面上的頭像對應到新座位
    const defaultAvatars = [
      "/static/img/avatar_mom.jpg",
      "/static/img/avatar_wang.jpg",
      "/static/img/avatar_chen.svg",
      "/static/img/avatar_lin.svg",
    ];
    let savedAvatars = defaultAvatars;
    try {
      const custom = JSON.parse(localStorage.getItem("mj_custom_avatars") || "null");
      if (Array.isArray(custom) && custom.length === 4) savedAvatars = custom;
    } catch (_e) {
      // Ignore
    }
    for (let seat = 0; seat < 4; seat++) {
      const img = $(`avatar-${seat}`);
      if (img) img.src = savedAvatars[SEAT_CHARACTERS[seat]] || defaultAvatars[SEAT_CHARACTERS[seat]];
    }
  }

  const state = {
    deck: [],
    players: [],
    discards: [], // { tile, from }
    currentTurn: 0,
    dealer: 0,
    dealerStreak: 0,
    roundWind: 0, // 0=東,1=南,2=西,3=北
    roundNumber: 1,
    phase: "idle", // player_discard | wait_claim | ai_turn | ended
    selectedIndex: -1,
    newlyDrawnIndex: -1,
    hintEnabled: true,
    autoPlayTenpai: false,
    slowMode: true,
    fontXL: false,
    difficulty: localStorage.getItem("mj_difficulty") || "easy",
    score: 10000,
    aiTimer: null,
    lastDiscard: null,
    isKongDraw: false,
    brainStats: { date: "", games: 0, wins: 0 },
  };

  // DOM helpers
  const $ = (id) => document.getElementById(id);

  function loadBrainStats() {
    const today = new Date().toISOString().slice(0, 10);
    try {
      const saved = JSON.parse(localStorage.getItem("mj_brain_stats") || "{}");
      if (saved.date === today) {
        state.brainStats = saved;
      } else {
        state.brainStats = { date: today, games: 0, wins: 0 };
      }
      const savedScore = parseInt(localStorage.getItem("mj_score") || "10000", 10);
      if (!Number.isNaN(savedScore) && savedScore > 0) state.score = savedScore;
    } catch (_e) {
      state.brainStats = { date: today, games: 0, wins: 0 };
    }
    updateTopBar();
  }

  function saveBrainStats() {
    try {
      localStorage.setItem("mj_brain_stats", JSON.stringify(state.brainStats));
      localStorage.setItem("mj_score", String(state.score));
    } catch (_e) {
      // Ignore storage errors
    }
    updateTopBar();
  }

  function setAnnounce(text, speakIt) {
    $("announce-banner").textContent = text;
    if (speakIt) A.speak(text, true);
  }

  function createTileEl(code, isSmall) {
    const info = E.getTileShort(code);
    const el = document.createElement("div");
    el.className = `${isSmall ? "tile-small" : "tile-hand"} suit-${info.suit}`;
    if (window.MahjongTileSVG) {
      el.innerHTML = window.MahjongTileSVG.getTileSvgHtml(code);
    } else {
      const top = document.createElement("span");
      top.className = "t-top";
      top.textContent = info.top;
      el.appendChild(top);
    }
    el.title = E.getTileName(code);
    el.setAttribute("aria-label", E.getTileName(code));
    return el;
  }

  function updateTopBar() {
    $("round-info").textContent = `🀄 ${E.WIND_NAMES[state.roundWind]}風圈 · 第 ${state.roundNumber} 局`;
    const remain = Math.max(0, state.deck.length - IRON_WALL_LIMIT);
    $("wall-info").textContent = `剩餘：${remain} 張`;
    $("score-info").textContent = `💰 籌碼：${state.score.toLocaleString()}`;
    $("brain-stats").textContent = `🧠 今日：${state.brainStats.games} 局 · 胡 ${state.brainStats.wins} 次`;
  }

  function renderBadges() {
    for (let i = 0; i < 4; i++) {
      const p = state.players[i];
      if (!p) continue;
      const badge = $(`badge-${i}`);
      badge.classList.toggle("is-turn", state.currentTurn === i && state.phase !== "ended");
      const windStr = E.WIND_NAMES[p.seatWind] + "風";
      const dealerTag = i === state.dealer ? " · 莊家" : "";
      const nameEl = $(`name-${i}`);
      if (nameEl) {
        nameEl.textContent = `${getSeatName(i)}（${windStr}${dealerTag}）`;
      }
      if (i > 0) {
        $(`sub-${i}`).textContent = `手牌 ${p.hand.length} 張 · 花 ${p.flowers.length}`;
      }
    }
  }

  function renderMelds() {
    for (let i = 0; i < 4; i++) {
      const p = state.players[i];
      const container = $(`melds-${i}`);
      container.innerHTML = "";
      if (!p) continue;
      for (const m of p.melds) {
        const grp = document.createElement("div");
        grp.className = "meld-group";
        for (const t of m.tiles) {
          grp.appendChild(createTileEl(t, true));
        }
        container.appendChild(grp);
      }
      if (p.flowers.length > 0) {
        const fgrp = document.createElement("div");
        fgrp.className = "meld-group";
        for (const f of p.flowers) {
          fgrp.appendChild(createTileEl(f, true));
        }
        container.appendChild(fgrp);
      }
    }
  }

  function renderDiscards() {
    const grid = $("discard-grid");
    grid.innerHTML = "";
    state.discards.forEach((d, idx) => {
      const el = createTileEl(d.tile, true);
      if (idx === state.discards.length - 1) {
        el.classList.add("latest-discard");
      }
      grid.appendChild(el);
    });
    grid.scrollTop = grid.scrollHeight;
  }

  function renderPlayerHand() {
    const p = state.players[0];
    const handEl = $("player-hand");
    handEl.innerHTML = "";
    if (!p) return;

    let hintTile = null;
    if (state.hintEnabled && state.phase === "player_discard") {
      const hint = E.getBestDiscardHint(p.hand, p.melds.length);
      hintTile = hint.tile;
      $("tenpai-banner").textContent = `💡 ${hint.reason}`;
    } else if (state.phase !== "ended") {
      const waits = E.getWaitingTiles(p.hand, p.melds.length);
      if (waits.length > 0) {
        $("tenpai-banner").textContent = `✨ 聽牌囉！胡：${waits.map(E.getTileName).join("、")}`;
      } else {
        $("tenpai-banner").textContent = state.phase === "player_discard"
          ? "點一下麻將選牌，再點一下即可打出！"
          : "請稍候，輪到其他牌友出牌…";
      }
    }

    let hintMarked = false;
    p.hand.forEach((code, idx) => {
      const tileEl = createTileEl(code, false);
      if (idx === state.newlyDrawnIndex) tileEl.classList.add("newly-drawn");
      if (idx === state.selectedIndex) tileEl.classList.add("selected");
      if (hintTile && code === hintTile && !hintMarked && state.phase === "player_discard") {
        tileEl.classList.add("hint-tile");
        hintMarked = true;
      }
      tileEl.addEventListener("click", () => onPlayerTileClick(idx));
      handEl.appendChild(tileEl);
    });
  }

  function saveGameState() {
    if (state.phase === "ended" || !state.players.length) {
      try { localStorage.removeItem("mj_saved_round"); } catch (_e) { /* ignore */ }
      return;
    }
    try {
      const snap = {
        deck: state.deck,
        players: state.players,
        discards: state.discards,
        currentTurn: state.currentTurn,
        dealer: state.dealer,
        dealerStreak: state.dealerStreak,
        roundWind: state.roundWind,
        roundNumber: state.roundNumber,
      };
      localStorage.setItem("mj_saved_round", JSON.stringify(snap));
    } catch (_e) {
      // Ignore storage errors
    }
  }

  function restoreGameState() {
    try {
      const raw = localStorage.getItem("mj_saved_round");
      if (!raw) return false;
      const snap = JSON.parse(raw);
      if (!snap || !Array.isArray(snap.players) || snap.players.length !== 4) return false;
      state.deck = snap.deck || [];
      state.players = snap.players;
      state.discards = snap.discards || [];
      state.currentTurn = snap.currentTurn || 0;
      state.dealer = snap.dealer || 0;
      state.dealerStreak = snap.dealerStreak || 0;
      state.roundWind = snap.roundWind || 0;
      state.roundNumber = snap.roundNumber || 1;
      renderAll();
      if (state.currentTurn === 0 && state.players[0].hand.length % 3 === 2) {
        beginPlayerDiscardPhase(false);
      } else {
        state.phase = "ai_turn";
        setAnnounce("已自動恢復上一手牌局，繼續開打！", false);
        scheduleAiTurn(true);
      }
      return true;
    } catch (_e) {
      return false;
    }
  }

  function renderAll() {
    updateTopBar();
    renderBadges();
    renderMelds();
    renderDiscards();
    renderPlayerHand();
    saveGameState();
  }

  function clearActionBar() {
    const bar = $("action-bar");
    bar.innerHTML = "";
    bar.classList.remove("visible");
  }

  function showActionBar(buttons) {
    const bar = $("action-bar");
    bar.innerHTML = "";
    if (!buttons || buttons.length === 0) {
      bar.classList.remove("visible");
      return;
    }
    for (const b of buttons) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = `btn-action ${b.cls}`;
      btn.textContent = b.label;
      btn.addEventListener("click", b.onClick);
      bar.appendChild(btn);
    }
    bar.classList.add("visible");
  }

  function drawFromWall(fromTail) {
    if (state.deck.length <= IRON_WALL_LIMIT) return null;
    return fromTail ? state.deck.pop() : state.deck.shift();
  }

  function replaceFlowersForPlayer(playerIdx) {
    const p = state.players[playerIdx];
    let replaced = 0;
    let i = 0;
    while (i < p.hand.length) {
      if (E.isFlower(p.hand[i])) {
        const flower = p.hand.splice(i, 1)[0];
        p.flowers.push(flower);
        const replacement = drawFromWall(true);
        if (replacement) {
          p.hand.push(replacement);
        }
        replaced++;
      } else {
        i++;
      }
    }
    return replaced;
  }

  function startNewRound() {
    if (state.aiTimer) clearTimeout(state.aiTimer);
    $("result-modal").classList.remove("open");
    clearActionBar();

    // 若籌碼歸零，自動免費補滿讓長輩開心玩
    if (state.score < 1000) {
      state.score = 10000;
    }

    state.phase = "dealing";
    state.deck = E.createDeck();
    state.discards = [];
    state.selectedIndex = -1;
    state.newlyDrawnIndex = -1;
    state.lastDiscard = null;
    state.isKongDraw = false;
    state.players = [0, 1, 2, 3].map((i) => ({
      id: i,
      name: getSeatName(i),
      seatWind: (i - state.dealer + 4) % 4,
      hand: [],
      melds: [],
      flowers: [],
    }));

    // 先準備好每人完整手牌（每人 16 張，莊家 17 張）
    const targetHands = [[], [], [], []];
    for (let r = 0; r < 16; r++) {
      for (let i = 0; i < 4; i++) {
        targetHands[i].push(state.deck.shift());
      }
    }
    targetHands[state.dealer].push(state.deck.shift());

    // 階段一：洗牌動畫 + 清脆洗牌聲 (0.95秒)
    renderBadges();
    renderMelds();
    renderDiscards();
    $("player-hand").innerHTML = "";
    const grid = $("discard-grid");
    grid.innerHTML =
      '<div class="shuffle-stage">' +
      '<div class="shuffle-tiles-row">' +
      '<div class="shuffle-tile-back"></div><div class="shuffle-tile-back"></div>' +
      '<div class="shuffle-tile-back"></div><div class="shuffle-tile-back"></div>' +
      '<div class="shuffle-tile-back"></div><div class="shuffle-tile-back"></div>' +
      "</div></div>";
    setAnnounce("🀄 洗牌中…嘩啦嘩啦！", false);
    if (A.playShuffleSound) A.playShuffleSound();

    // 階段二：臺灣麻將四張四張依序發牌動畫 (4 輪 × 240ms)
    setTimeout(() => {
      grid.innerHTML = "";
      setAnnounce("🀄 開始發牌！四張四張抓牌…", false);
      let wave = 0;
      const dealWave = () => {
        wave += 1;
        for (let i = 0; i < 4; i++) {
          const chunk = targetHands[i].splice(0, 4);
          state.players[i].hand.push(...chunk);
        }
        A.playTileClick();
        renderBadges();
        const handEl = $("player-hand");
        handEl.innerHTML = "";
        state.players[0].hand.forEach((code) => {
          const el = createTileEl(code, false);
          el.classList.add("deal-in");
          handEl.appendChild(el);
        });

        if (wave < 4) {
          setTimeout(dealWave, 240);
        } else {
          // 補發莊家第 17 張，並完成補花與理牌
          if (targetHands[state.dealer].length > 0) {
            state.players[state.dealer].hand.push(targetHands[state.dealer].shift());
          }
          for (let i = 0; i < 4; i++) {
            replaceFlowersForPlayer(i);
            state.players[i].hand = E.sortTiles(state.players[i].hand);
          }

          state.currentTurn = state.dealer;
          state.brainStats.games += 1;
          if (X) X.recordDailyMetric(1, 0, 0);
          saveBrainStats();
          renderAll();

          if (state.currentTurn === 0) {
            beginPlayerDiscardPhase(false);
          } else {
            state.phase = "ai_turn";
            setAnnounce(`開局！輪到 ${getSeatName(state.currentTurn)}（東風莊家）出牌`, true);
            scheduleAiTurn(true);
          }
        }
      };
      dealWave();
    }, 950);
  }

  function beginPlayerDiscardPhase(justDrew) {
    const p = state.players[0];
    state.phase = "player_discard";
    state.selectedIndex = -1;
    if (!justDrew) state.newlyDrawnIndex = -1;

    const actions = [];
    // 檢查自摸胡牌
    if (E.canHu(p.hand, p.melds.length)) {
      actions.push({
        label: "🎉 自摸胡牌！",
        cls: "btn-hu",
        onClick: () => finishRoundWithWin(0, p.hand[p.hand.length - 1], true),
      });
    }
    // 檢查暗槓
    const anKongs = E.getAnKongOptions(p.hand);
    for (const kt of anKongs) {
      actions.push({
        label: `暗槓 ${E.getTileName(kt)}`,
        cls: "btn-kong",
        onClick: () => executePlayerSelfKong("ankong", kt),
      });
    }
    // 檢查加槓
    const jiaKongs = E.getJiaKongOptions(p.hand, p.melds);
    for (const kt of jiaKongs) {
      actions.push({
        label: `加槓 ${E.getTileName(kt)}`,
        cls: "btn-kong",
        onClick: () => executePlayerSelfKong("jiakong", kt),
      });
    }

    if (actions.length > 0) {
      A.playActionChime();
      showActionBar(actions);
      setAnnounce("媽媽，輪到妳囉！可以自摸或槓牌喔！", true);
    } else {
      clearActionBar();
      const drawnName = justDrew && state.newlyDrawnIndex >= 0
        ? `${PLAYER_NAMES[0]}摸到「${E.getTileName(p.hand[state.newlyDrawnIndex])}」，換妳出牌囉`
        : `${PLAYER_NAMES[0]}，換妳出牌囉！`;
      setAnnounce(drawnName, true);

      // 聽牌自動摸打：若開啟且目前處於聽牌狀態，自動打出剛摸進的非胡張
      if (state.autoPlayTenpai && justDrew && state.newlyDrawnIndex >= 0) {
        const handWithoutDrawn = p.hand.slice(0, state.newlyDrawnIndex);
        if (E.getWaitingTiles(handWithoutDrawn, p.melds.length).length > 0) {
          const autoIdx = state.newlyDrawnIndex;
          setTimeout(() => {
            if (state.phase === "player_discard") discardPlayerTile(autoIdx);
          }, 850);
        }
      }
    }
    renderAll();
  }

  function executePlayerSelfKong(type, tileCode) {
    const p = state.players[0];
    if (type === "ankong") {
      let removed = 0;
      p.hand = p.hand.filter((t) => {
        if (t === tileCode && removed < 4) {
          removed++;
          return false;
        }
        return true;
      });
      p.melds.push({ type: "ankong", tiles: [tileCode, tileCode, tileCode, tileCode] });
    } else {
      const idx = p.hand.indexOf(tileCode);
      if (idx >= 0) p.hand.splice(idx, 1);
      const meld = p.melds.find((m) => m.type === "pong" && m.tiles[0] === tileCode);
      if (meld) {
        meld.type = "kong";
        meld.tiles.push(tileCode);
      }
    }
    A.playActionChime();
    A.speak(`槓！${E.getTileName(tileCode)}`, true);
    state.isKongDraw = true;
    drawForPlayer(0, true);
  }

  function onPlayerTileClick(idx) {
    if (state.phase !== "player_discard") return;
    const p = state.players[0];
    const code = p.hand[idx];
    if (!code) return;

    if (state.selectedIndex === idx) {
      // 第二下點同一張牌 -> 打出！
      const tip = $("tile-remain-tip");
      if (tip) tip.classList.remove("visible");
      discardPlayerTile(idx);
    } else {
      // 第一下點牌 -> 彈起預覽 + 語音朗讀牌名 + 透視外面剩幾張 + 顯示「打出這張牌」按鈕
      state.selectedIndex = idx;
      A.playTileClick();
      A.speak(E.getTileName(code), true, 0);
      renderPlayerHand();

      // 透視小幫手：計算場上已出現與可能剩餘張數
      const visibleTiles = p.hand.concat(state.discards.map((d) => d.tile));
      state.players.forEach((pl) => pl.melds.forEach((m) => m.tiles.forEach((t) => visibleTiles.push(t))));
      const info = E.countRemainingTiles(code, visibleTiles);
      const tip = $("tile-remain-tip");
      if (tip) {
        tip.textContent = `🔍 「${E.getTileName(code)}」場上與手中已有 ${info.seen} 張，外面最多剩 ${info.remaining} 張`;
        tip.classList.add("visible");
      }

      // 保留自摸/槓按鈕，並加上明確的「打出這張牌」按鈕
      const actions = [];
      if (E.canHu(p.hand, p.melds.length)) {
        actions.push({
          label: "🎉 自摸胡牌！",
          cls: "btn-hu",
          onClick: () => finishRoundWithWin(0, p.hand[p.hand.length - 1], true),
        });
      }
      actions.push({
        label: `打出「${E.getTileName(code)}」`,
        cls: "btn-discard-confirm",
        onClick: () => discardPlayerTile(idx),
      });
      showActionBar(actions);
    }
  }

  function discardPlayerTile(idx) {
    const p = state.players[0];
    const [tile] = p.hand.splice(idx, 1);
    p.hand = E.sortTiles(p.hand);
    state.selectedIndex = -1;
    state.newlyDrawnIndex = -1;
    state.isKongDraw = false;
    clearActionBar();

    A.playTileClick();
    state.discards.push({ tile, from: 0 });
    state.lastDiscard = { tile, from: 0 };
    renderAll();

    handleAfterDiscard(0, tile);
  }

  function drawForPlayer(playerIdx, fromTail) {
    const drawn = drawFromWall(fromTail);
    if (!drawn) {
      finishRoundDraw();
      return;
    }
    const p = state.players[playerIdx];
    p.hand.push(drawn);

    // 補花迴圈
    let flowerCount = 0;
    while (E.isFlower(p.hand[p.hand.length - 1])) {
      const f = p.hand.pop();
      p.flowers.push(f);
      flowerCount++;
      const rep = drawFromWall(true);
      if (!rep) {
        finishRoundDraw();
        return;
      }
      p.hand.push(rep);
    }

    if (flowerCount > 0 && playerIdx === 0) {
      A.speak("補花！", false);
    }

    if (playerIdx === 0) {
      const lastTile = p.hand.pop();
      p.hand = E.sortTiles(p.hand);
      p.hand.push(lastTile);
      state.newlyDrawnIndex = p.hand.length - 1;
      beginPlayerDiscardPhase(true);
    } else {
      p.hand = E.sortTiles(p.hand);
      state.phase = "ai_turn";
      renderAll();
      scheduleAiTurn(false);
    }
  }

  function handleAfterDiscard(fromIdx, tile) {
    // 旁觀牌友做出活潑頭像表情動畫與語音反應
    if (X && X.reactToDiscard) {
      X.reactToDiscard(fromIdx, tile);
    }

    // 1. 檢查其他家是否可胡 (優先順序：下家 -> 對家 -> 上家)
    for (let offset = 1; offset <= 3; offset++) {
      const idx = (fromIdx + offset) % 4;
      const p = state.players[idx];
      if (E.canHu(p.hand.concat([tile]), p.melds.length)) {
        if (idx === 0) {
          promptPlayerClaim(fromIdx, tile, true);
          return;
        } else {
          // AI 胡牌
          p.hand.push(tile);
          finishRoundWithWin(idx, tile, false);
          return;
        }
      }
    }

    // 2. 若不是玩家打的牌，檢查玩家能否 碰 / 明槓 / 吃
    if (fromIdx !== 0) {
      const p0 = state.players[0];
      const canP = E.canPong(p0.hand, tile);
      const canK = E.canMingKong(p0.hand, tile);
      const chiOpts = fromIdx === 3 ? E.getChiOptions(p0.hand, tile) : [];
      if (canP || canK || chiOpts.length > 0) {
        promptPlayerClaim(fromIdx, tile, false);
        return;
      }
    }

    // 3. 檢查 AI 碰牌 (依難易度調整：輕鬆 20%、標準 55%、高手 85%)
    const pongChance = state.difficulty === "easy" ? 0.2 : state.difficulty === "hard" ? 0.85 : 0.55;
    for (let offset = 1; offset <= 3; offset++) {
      const idx = (fromIdx + offset) % 4;
      if (idx === 0) continue;
      const p = state.players[idx];
      if (E.canPong(p.hand, tile) && Math.random() < pongChance) {
        executeAiPong(idx, tile);
        return;
      }
    }

    // 4. 輪到下一家摸牌
    advanceToNextTurn((fromIdx + 1) % 4);
  }

  function promptPlayerClaim(fromIdx, tile, canHuNow) {
    const p0 = state.players[0];
    state.phase = "wait_claim";
    const actions = [];
    const tileName = E.getTileName(tile);

    if (canHuNow) {
      actions.push({
        label: `🎉 胡「${tileName}」！`,
        cls: "btn-hu",
        onClick: () => {
          clearActionBar();
          p0.hand.push(tile);
          finishRoundWithWin(0, tile, false);
        },
      });
    }

    if (E.canMingKong(p0.hand, tile)) {
      actions.push({
        label: `槓 ${tileName}`,
        cls: "btn-kong",
        onClick: () => executePlayerClaim("kong", tile, [tile, tile, tile]),
      });
    }

    if (E.canPong(p0.hand, tile)) {
      actions.push({
        label: `碰 ${tileName}`,
        cls: "btn-pong",
        onClick: () => executePlayerClaim("pong", tile, [tile, tile]),
      });
    }

    if (fromIdx === 3) {
      const chiOpts = E.getChiOptions(p0.hand, tile);
      for (const pair of chiOpts) {
        const combo = E.sortTiles([pair[0], pair[1], tile]);
        const labelText = combo.map((t) => E.getTileShort(t).top).join("") + E.getTileShort(tile).bottom;
        actions.push({
          label: `吃 (${labelText})`,
          cls: "btn-chi",
          onClick: () => executePlayerClaim("chi", tile, pair),
        });
      }
    }

    actions.push({
      label: "過",
      cls: "btn-pass",
      onClick: () => {
        clearActionBar();
        advanceToNextTurn((fromIdx + 1) % 4);
      },
    });

    A.playActionChime();
    const promptMsg = canHuNow
      ? `${PLAYER_NAMES[fromIdx]} 打出「${tileName}」，可以胡牌喔！`
      : `${PLAYER_NAMES[fromIdx]} 打出「${tileName}」，要吃或碰嗎？`;
    setAnnounce(promptMsg, true);
    showActionBar(actions);
  }

  function executePlayerClaim(type, discardTile, removeFromHand) {
    clearActionBar();
    const p0 = state.players[0];
    for (const r of removeFromHand) {
      const idx = p0.hand.indexOf(r);
      if (idx >= 0) p0.hand.splice(idx, 1);
    }
    // 從棄牌河移除最後一張
    state.discards.pop();
    const meldTiles = E.sortTiles(removeFromHand.concat([discardTile]));
    p0.melds.push({ type, tiles: meldTiles });
    p0.hand = E.sortTiles(p0.hand);
    state.currentTurn = 0;

    const spoken = type === "chi" ? "吃！" : type === "pong" ? "碰！" : "槓！";
    A.playActionChime();
    A.speak(`${spoken}${E.getTileName(discardTile)}`, true, 0);
    if (X) {
      X.triggerActionFX(spoken);
      X.showSpeechBubble(0, type === "pong" ? "這張我要碰！真水喔！" : type === "chi" ? "吃進來剛剛好！" : "槓上開花來囉！");
    }

    if (type === "kong") {
      state.isKongDraw = true;
      drawForPlayer(0, true);
    } else {
      beginPlayerDiscardPhase(false);
    }
  }

  function executeAiPong(aiIdx, tile) {
    const p = state.players[aiIdx];
    let removed = 0;
    p.hand = p.hand.filter((t) => {
      if (t === tile && removed < 2) {
        removed++;
        return false;
      }
      return true;
    });
    state.discards.pop();
    p.melds.push({ type: "pong", tiles: [tile, tile, tile] });
    state.currentTurn = aiIdx;
    state.phase = "ai_turn";
    setAnnounce(`${PLAYER_NAMES[aiIdx]} 碰了「${E.getTileName(tile)}」！`, true);
    if (X) {
      X.triggerActionFX("碰！");
      X.showSpeechBubble(aiIdx, "這張我要碰！歹勢啦～");
    }
    renderAll();
    scheduleAiTurn(true);
  }

  function advanceToNextTurn(nextIdx) {
    state.currentTurn = nextIdx;
    state.isKongDraw = false;
    drawForPlayer(nextIdx, false);
  }

  function scheduleAiTurn(skipWinCheck) {
    const delay = state.slowMode ? 750 : 450;
    state.aiTimer = setTimeout(() => {
      const idx = state.currentTurn;
      const p = state.players[idx];
      if (!p || state.phase !== "ai_turn") return;

      // AI 檢查自摸
      if (!skipWinCheck && E.canHu(p.hand, p.melds.length)) {
        finishRoundWithWin(idx, p.hand[p.hand.length - 1], true);
        return;
      }

      // AI 選擇要打出的牌 (輕鬆模式偶爾隨機出牌，讓媽媽更容易胡牌)
      let discardIdx = 0;
      if (state.difficulty === "easy" && Math.random() < 0.35) {
        discardIdx = Math.floor(Math.random() * p.hand.length);
      } else {
        const hint = E.getBestDiscardHint(p.hand, p.melds.length);
        discardIdx = p.hand.indexOf(hint.tile);
        if (discardIdx < 0) discardIdx = 0;
      }
      const [tile] = p.hand.splice(discardIdx, 1);
      p.hand = E.sortTiles(p.hand);

      A.playTileClick();
      state.discards.push({ tile, from: idx });
      state.lastDiscard = { tile, from: idx };
      setAnnounce(`${getSeatName(idx)} 打出「${E.getTileName(tile)}」`, false);
      if (X) {
        X.showDiscardSpotlight(getSeatName(idx), tile, createTileEl);
        // 讓正在出牌的這位牌友（王伯伯／陳阿姨／林阿公）頭像也同步做活潑出牌動作
        const av = $(`avatar-${idx}`);
        if (av) {
          av.classList.remove("anim-happy");
          void av.offsetWidth;
          av.classList.add("anim-happy");
          setTimeout(() => av.classList.remove("anim-happy"), 1200);
        }
      }
      renderAll();

      // 等該位牌友用自己的真實聲音完整唸出牌名後，再換下一家（絕不被搶斷）
      Promise.resolve(A.speak(E.getTileName(tile), true, getSeatVoiceId(idx))).then(() => {
        if (state.phase === "ai_turn") {
          handleAfterDiscard(idx, tile);
        }
      });
    }, delay);
  }

  function finishRoundWithWin(winnerIdx, winTile, isZimo) {
    state.phase = "ended";
    clearActionBar();
    renderAll();

    const winner = state.players[winnerIdx];
    const isLastTile = state.deck.length <= IRON_WALL_LIMIT;
    const taiResult = E.calculateTai({
      handTiles: winner.hand,
      melds: winner.melds,
      flowers: winner.flowers,
      winTile,
      isZimo,
      isDealer: winnerIdx === state.dealer,
      dealerStreak: state.dealerStreak,
      seatWind: winner.seatWind,
      roundWind: state.roundWind,
      isKongWin: state.isKongDraw,
      isLastTile,
    });

    const points = (3 + taiResult.totalTai) * 100;
    if (winnerIdx === 0) {
      state.score += isZimo ? points * 3 : points;
      state.brainStats.wins += 1;
      if (X) {
        X.recordDailyMetric(0, 1, 0);
        X.triggerActionFX(isZimo ? "自摸！" : "胡牌！");
        X.showSpeechBubble(0, "哈哈！今天手氣真好！");
      }
      A.playWinFanfare();
      $("result-title").textContent = isZimo ? `🎉 恭喜${PLAYER_NAMES[0]}自摸胡牌！` : `🎉 恭喜${PLAYER_NAMES[0]}胡牌了！`;
      $("result-subtitle").textContent = `胡牌張：「${taiResult.winTileName}」 · ${PLAYER_NAMES[0]}今天頭腦很靈活喔！👏`;
      A.speak(`哇！恭喜${PLAYER_NAMES[0]}${isZimo ? "自摸" : ""}胡牌！總共 ${taiResult.totalTai} 台，太厲害了！`, true, 0);
    } else {
      state.score = Math.max(0, state.score - points);
      if (X) {
        X.triggerActionFX("胡牌！");
        X.showSpeechBubble(winnerIdx, "承讓承讓，下一把換妳胡！");
      }
      $("result-title").textContent = `🀄 ${PLAYER_NAMES[winnerIdx]} ${isZimo ? "自摸" : "胡牌"}`;
      $("result-subtitle").textContent = `胡牌張：「${taiResult.winTileName}」 · 沒關係，下一把換${PLAYER_NAMES[0]}胡大牌！`;
      A.speak(`${PLAYER_NAMES[winnerIdx]}胡牌，總共 ${taiResult.totalTai} 台`, true, winnerIdx);
    }

    // 渲染胡牌牌型分組圖解 (已吃碰槓 + 手牌拆解的 5 組面子與 1 對將眼)
    const groupsEl = $("result-hand-groups");
    if (groupsEl) {
      groupsEl.innerHTML = "";
      const allGroups = winner.melds.map((m) => m.tiles).concat(E.decomposeWinningHand(winner.hand, winner.melds.length));
      for (const grp of allGroups) {
        const gEl = document.createElement("div");
        gEl.className = "result-group";
        for (const t of grp) gEl.appendChild(createTileEl(t, true));
        groupsEl.appendChild(gEl);
      }
    }

    // 連莊或換莊邏輯
    if (winnerIdx === state.dealer) {
      state.dealerStreak += 1;
    } else {
      state.dealer = (state.dealer + 1) % 4;
      state.dealerStreak = 0;
      if (state.dealer === 0) {
        state.roundWind = (state.roundWind + 1) % 4;
      }
    }
    state.roundNumber += 1;
    saveBrainStats();

    const listEl = $("result-tai-list");
    listEl.innerHTML = "";
    for (const item of taiResult.items) {
      const li = document.createElement("li");
      li.innerHTML = `<span>${item.name}</span><span>+${item.tai} 台</span>`;
      listEl.appendChild(li);
    }
    $("result-total").textContent = `總計：${taiResult.totalTai} 台（${winnerIdx === 0 ? "+" : "-"}${points} 分）`;
    $("result-modal").classList.add("open");
  }

  function finishRoundDraw() {
    state.phase = "ended";
    clearActionBar();
    renderAll();

    // 流局（臭莊）莊家連莊
    state.dealerStreak += 1;
    state.roundNumber += 1;
    $("result-title").textContent = "🤝 流局（臭莊）";
    $("result-subtitle").textContent = "海底保留 16 張牌，本局和局，莊家連莊！";
    $("result-tai-list").innerHTML = "<li><span>動腦健腦獎勵</span><span>繼續加油 👏</span></li>";
    $("result-total").textContent = "準備好就再玩一局吧！";
    A.speak("海底流局，大家打得很好，我們再玩一局！", true);
    $("result-modal").classList.add("open");
  }

  // LINE 商家授權驗證機制
  async function verifyAuthToken(passkey) {
    try {
      const res = await fetch("/api/auth/verify", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ passkey }),
      });
      const data = await res.json();
      if (res.ok && data.authenticated) {
        localStorage.setItem("mj_auth_token", passkey);
        $("auth-modal").classList.remove("open");
        return true;
      }
      $("auth-error-msg").textContent = data.message || "通行密鑰無效或已過期";
      return false;
    } catch (_e) {
      $("auth-error-msg").textContent = "連線驗證失敗，請稍後再試";
      return false;
    }
  }

  async function initAuthAndStart() {
    const requireAuth = document.body.dataset.requireAuth === "true";
    const isLocal = ["localhost", "127.0.0.1"].includes(window.location.hostname);

    if (!requireAuth || isLocal) {
      if (!restoreGameState()) startNewRound();
      return;
    }

    const params = new URLSearchParams(window.location.search);
    const urlToken = params.get("auth");
    if (urlToken) {
      const ok = await verifyAuthToken(urlToken);
      if (ok) {
        window.history.replaceState({}, document.title, window.location.pathname);
        startNewRound();
        return;
      }
    }

    const savedToken = localStorage.getItem("mj_auth_token");
    if (savedToken) {
      const ok = await verifyAuthToken(savedToken);
      if (ok) {
        startNewRound();
        return;
      }
    }

    $("auth-modal").classList.add("open");
  }

  function populateVoiceSelect() {
    const sel = $("voice-select");
    if (!sel) return;
    const voices = A.getAvailableVoices();
    const current = A.getSelectedVoice();
    sel.innerHTML = "";
    if (voices.length === 0) {
      const opt = document.createElement("option");
      opt.textContent = "系統預設臺灣國語";
      sel.appendChild(opt);
      return;
    }
    for (const v of voices) {
      const opt = document.createElement("option");
      opt.value = v.voiceURI;
      opt.textContent = `${v.name} (${v.lang})`;
      if (current && v.voiceURI === current.voiceURI) opt.selected = true;
      sel.appendChild(opt);
    }
  }

  function bindEvents() {
    $("btn-voice").addEventListener("click", () => {
      const next = !A.isVoiceEnabled();
      A.setVoiceEnabled(next);
      $("btn-voice").textContent = next ? "🔊 語音開" : "🔇 語音關";
      $("btn-voice").classList.toggle("active", next);
      $("toggle-voice-modal").textContent = next ? "已開啟" : "已關閉";
    });

    $("btn-hint").addEventListener("click", () => {
      state.hintEnabled = !state.hintEnabled;
      $("btn-hint").textContent = state.hintEnabled ? "💡 提示開" : "💡 提示關";
      $("btn-hint").classList.toggle("active", state.hintEnabled);
      renderPlayerHand();
    });

    $("btn-auto-play").addEventListener("click", () => {
      state.autoPlayTenpai = !state.autoPlayTenpai;
      $("btn-auto-play").textContent = state.autoPlayTenpai ? "🤖 聽牌代打開" : "🤖 聽牌代打關";
      $("btn-auto-play").classList.toggle("active", state.autoPlayTenpai);
    });

    $("btn-new-game").addEventListener("click", () => {
      try { localStorage.removeItem("mj_saved_round"); } catch (_e) { /* ignore */ }
      shuffleSeatsAndDrawDealer();
      const dealerName = getSeatName(state.dealer);
      startNewRound();
      setAnnounce(`🎲 重新抓風抽座位完成！本局由「${dealerName}」當東風莊家！`, true);
    });
    $("btn-next-round").addEventListener("click", () => startNewRound());
    $("btn-close-rest").addEventListener("click", () => $("rest-modal").classList.remove("open"));
    $("btn-weekly-report").addEventListener("click", () => {
      if (X) X.openWeeklyReport();
    });

    $("btn-settings").addEventListener("click", () => {
      populateVoiceSelect();
      $("difficulty-select").value = state.difficulty;
      $("voice-preset-select").value = A.getVoicePreset();
      if (X) {
        X.renderCustomPlayersEditor((updatedNames) => {
          PLAYER_NAMES = updatedNames;
          renderBadges();
        });
      }
      $("settings-modal").classList.add("open");
    });
    $("btn-close-settings").addEventListener("click", () => $("settings-modal").classList.remove("open"));

    $("difficulty-select").addEventListener("change", (ev) => {
      state.difficulty = ev.target.value;
      try {
        localStorage.setItem("mj_difficulty", state.difficulty);
      } catch (_e) {
        // Ignore
      }
    });

    $("voice-preset-select").addEventListener("change", (ev) => {
      A.setVoicePreset(ev.target.value);
      A.speak("媽媽您好，這是新的聲音風格，聽起來舒服嗎？", true, 0);
    });

    $("voice-select").addEventListener("change", (ev) => {
      A.setPreferredVoice(ev.target.value);
      A.speak("媽媽您好，我們一起來打麻將吧！", true, 0);
    });

    $("btn-test-voice").addEventListener("click", () => {
      A.speak("媽媽您好，今天手氣很好喔，祝您自摸胡大牌！", true, 0);
    });

    $("toggle-font-size").addEventListener("click", () => {
      state.fontXL = !state.fontXL;
      document.body.classList.toggle("font-xl", state.fontXL);
      $("toggle-font-size").textContent = state.fontXL ? "目前：特大字體" : "目前：大字體";
      updateResponsiveLayout();
    });

    $("toggle-speed").addEventListener("click", () => {
      state.slowMode = !state.slowMode;
      $("toggle-speed").textContent = state.slowMode ? "目前：慢速（適合長輩）" : "目前：標準速度";
    });

    $("toggle-voice-modal").addEventListener("click", () => $("btn-voice").click());

    $("btn-vault-lock").addEventListener("click", () => {
      try { localStorage.removeItem("mj_auth_token"); } catch (_e) { /* ignore */ }
      $("auth-passkey-input").value = "";
      $("auth-error-msg").textContent = "";
      $("auth-modal").classList.add("open");
    });

    $("btn-auth-submit").addEventListener("click", async () => {
      const val = $("auth-passkey-input").value.trim();
      if (!val) {
        $("auth-error-msg").textContent = "請輸入通行密鑰";
        return;
      }
      const ok = await verifyAuthToken(val);
      if (ok) startNewRound();
    });
  }

  // 響應式動態版面計算引擎（涵蓋 iPhone 16e 橫屏 ~390px 高 ～ 紅米 Pad SE 8.7 / 小米平板 4）
  function updateResponsiveLayout() {
    const vv = window.visualViewport;
    const vw = vv ? vv.width : window.innerWidth;
    const vh = vv ? vv.height : window.innerHeight;
    const root = document.documentElement;
    const isPhoneLandscape = vh <= 460 && vw > vh;

    // 確保 17 張手牌在任何手機與平板單排完整呈現不裁切、不重疊
    const scaleBoost = state.fontXL && !isPhoneLandscape ? 1.07 : 1.0;
    const maxTileWByWidth = Math.floor((vw - (isPhoneLandscape ? 52 : 48)) / 18.2);
    const maxTileHByHeight = Math.floor(vh * (isPhoneLandscape ? 0.145 : 0.175));
    const minTileW = isPhoneLandscape ? 26 : 36;
    const minTileH = isPhoneLandscape ? 38 : 52;
    const tileW = Math.max(minTileW, Math.min(76, Math.floor(maxTileWByWidth * scaleBoost)));
    const tileH = Math.max(minTileH, Math.min(110, Math.min(Math.floor(tileW * 1.44), maxTileHByHeight)));
    const finalTileW = Math.max(minTileW, Math.min(tileW, Math.floor(tileH / 1.38)));

    // 依可視高度動態計算頭像與棄牌大小，絕不擠壓或重疊
    const avatarSide = isPhoneLandscape
      ? Math.max(36, Math.min(54, Math.floor(vh * 0.13)))
      : Math.max(58, Math.min(130, Math.floor(vh * 0.165)));
    const avatarTop = isPhoneLandscape
      ? Math.max(30, Math.min(42, Math.floor(vh * 0.10)))
      : Math.max(46, Math.min(102, Math.floor(vh * 0.115)));
    const avatarMom = isPhoneLandscape
      ? Math.max(32, Math.min(44, Math.floor(vh * 0.105)))
      : Math.max(50, Math.min(108, Math.floor(vh * 0.125)));

    root.style.setProperty("--tile-w", `${finalTileW}px`);
    root.style.setProperty("--tile-h", `${tileH}px`);
    root.style.setProperty("--avatar-side", `${avatarSide}px`);
    root.style.setProperty("--avatar-top", `${avatarTop}px`);
    root.style.setProperty("--avatar-mom", `${avatarMom}px`);
    if (isPhoneLandscape) {
      root.style.setProperty("--discard-w", "22px");
      root.style.setProperty("--discard-h", "30px");
    } else {
      root.style.removeProperty("--discard-w");
      root.style.removeProperty("--discard-h");
    }
  }

  document.addEventListener("DOMContentLoaded", () => {
    updateResponsiveLayout();
    window.addEventListener("resize", updateResponsiveLayout);
    window.addEventListener("orientationchange", updateResponsiveLayout);
    if (window.visualViewport) {
      window.visualViewport.addEventListener("resize", updateResponsiveLayout);
    }
    if (X) {
      X.applyCustomAvatarsToDOM();
      X.startEyeCareTimer();
    }
    loadBrainStats();
    bindEvents();
    initAuthAndStart();
  });
})();
