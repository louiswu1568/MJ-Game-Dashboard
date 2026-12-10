/**
 * 臺灣 16 張麻將核心規則引擎 (Taiwanese 16-Tile Mahjong Engine)
 * 支援完整 144 張牌、自動補花、吃/碰/明槓/暗槓/加槓、聽牌偵測、智慧出牌提示與臺灣台數計算。
 */
(function (global) {
  "use strict";

  const SUITS = ["w", "t", "s"]; // 萬, 筒, 條
  const NUM_CN = ["", "一", "二", "三", "四", "五", "六", "七", "八", "九"];
  const WIND_NAMES = ["東", "南", "西", "北"];
  const HONOR_MAP = {
    z1: { name: "東風", short: "東", color: "honor" },
    z2: { name: "南風", short: "南", color: "honor" },
    z3: { name: "西風", short: "西", color: "honor" },
    z4: { name: "北風", short: "北", color: "honor" },
    z5: { name: "紅中", short: "中", color: "red" },
    z6: { name: "青發", short: "發", color: "green" },
    z7: { name: "白板", short: "白", color: "blue" },
  };
  const FLOWER_MAP = {
    f1: { name: "春", seat: 0, group: "season" },
    f2: { name: "夏", seat: 1, group: "season" },
    f3: { name: "秋", seat: 2, group: "season" },
    f4: { name: "冬", seat: 3, group: "season" },
    f5: { name: "梅", seat: 0, group: "plant" },
    f6: { name: "蘭", seat: 1, group: "plant" },
    f7: { name: "竹", seat: 2, group: "plant" },
    f8: { name: "菊", seat: 3, group: "plant" },
  };

  const ALL_PLAYABLE_TYPES = [];
  for (const s of SUITS) {
    for (let n = 1; n <= 9; n++) ALL_PLAYABLE_TYPES.push(`${s}${n}`);
  }
  for (let n = 1; n <= 7; n++) ALL_PLAYABLE_TYPES.push(`z${n}`);

  const TILE_ORDER = {};
  ALL_PLAYABLE_TYPES.forEach((t, idx) => {
    TILE_ORDER[t] = idx;
  });
  for (let n = 1; n <= 8; n++) {
    TILE_ORDER[`f${n}`] = 100 + n;
  }

  function isFlower(code) {
    return typeof code === "string" && code.startsWith("f");
  }

  function isSuitTile(code) {
    return typeof code === "string" && (code[0] === "w" || code[0] === "t" || code[0] === "s");
  }

  function getTileName(code) {
    if (!code) return "";
    if (isFlower(code)) return FLOWER_MAP[code] ? `花牌 ${FLOWER_MAP[code].name}` : code;
    if (HONOR_MAP[code]) return HONOR_MAP[code].name;
    const suit = code[0];
    const num = parseInt(code[1], 10);
    const suitName = suit === "w" ? "萬" : suit === "t" ? "筒" : "條";
    return `${NUM_CN[num]}${suitName}`;
  }

  function getTileShort(code) {
    if (!code) return { top: "", bottom: "", suit: "" };
    if (isFlower(code)) {
      return { top: FLOWER_MAP[code].name, bottom: "花", suit: "flower" };
    }
    if (HONOR_MAP[code]) {
      return { top: HONOR_MAP[code].short, bottom: "", suit: HONOR_MAP[code].color };
    }
    const suit = code[0];
    const num = parseInt(code[1], 10);
    const suitName = suit === "w" ? "萬" : suit === "t" ? "筒" : "條";
    return { top: NUM_CN[num], bottom: suitName, suit };
  }

  function sortTiles(tiles) {
    return tiles.slice().sort((a, b) => (TILE_ORDER[a] ?? 999) - (TILE_ORDER[b] ?? 999));
  }

  function createDeck() {
    const deck = [];
    for (const t of ALL_PLAYABLE_TYPES) {
      for (let i = 0; i < 4; i++) deck.push(t);
    }
    for (let i = 1; i <= 8; i++) deck.push(`f${i}`);
    // Fisher-Yates shuffle
    for (let i = deck.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      const tmp = deck[i];
      deck[i] = deck[j];
      deck[j] = tmp;
    }
    return deck;
  }

  function countMap(tiles) {
    const map = {};
    for (const t of tiles) {
      map[t] = (map[t] || 0) + 1;
    }
    return map;
  }

  function canFormMelds(counts, remainingTiles) {
    if (remainingTiles === 0) return true;
    // Find first tile with count > 0 in canonical order
    let first = null;
    for (const t of ALL_PLAYABLE_TYPES) {
      if (counts[t] > 0) {
        first = t;
        break;
      }
    }
    if (!first) return true;

    // Try triplet (刻子)
    if (counts[first] >= 3) {
      counts[first] -= 3;
      if (canFormMelds(counts, remainingTiles - 3)) {
        counts[first] += 3;
        return true;
      }
      counts[first] += 3;
    }

    // Try sequence (順子) for suit tiles
    if (isSuitTile(first)) {
      const suit = first[0];
      const num = parseInt(first[1], 10);
      if (num <= 7) {
        const t2 = `${suit}${num + 1}`;
        const t3 = `${suit}${num + 2}`;
        if ((counts[t2] || 0) > 0 && (counts[t3] || 0) > 0) {
          counts[first] -= 1;
          counts[t2] -= 1;
          counts[t3] -= 1;
          if (canFormMelds(counts, remainingTiles - 3)) {
            counts[first] += 1;
            counts[t2] += 1;
            counts[t3] += 1;
            return true;
          }
          counts[first] += 1;
          counts[t2] += 1;
          counts[t3] += 1;
        }
      }
    }

    return false;
  }

  /**
   * 檢查臺灣麻將「哩咕哩咕」（八對半：門清 17 張中含 7 對 + 1 刻子）
   */
  function isLiguLigu(handTiles) {
    if (handTiles.length !== 17) return false;
    const counts = countMap(handTiles);
    let pairs = 0;
    let triplets = 0;
    for (const c of Object.values(counts)) {
      if (c === 2) pairs += 1;
      else if (c === 3) triplets += 1;
      else if (c === 4) pairs += 2;
      else return false;
    }
    return triplets === 1 && pairs === 7;
  }

  /**
   * 判斷是否符合臺灣 16 張麻將胡牌條件 (5 組面子 + 1 對將眼，或哩咕哩咕)
   */
  function canHu(handTiles, meldsCount) {
    const expectedLen = 17 - meldsCount * 3;
    if (handTiles.length !== expectedLen) return false;
    if (meldsCount === 0 && isLiguLigu(handTiles)) return true;

    const counts = countMap(handTiles);
    for (const t of Object.keys(counts)) {
      if (counts[t] >= 2) {
        counts[t] -= 2;
        if (canFormMelds(counts, handTiles.length - 2)) {
          return true;
        }
        counts[t] += 2;
      }
    }
    return false;
  }

  function extractMelds(counts, remainingTiles, acc) {
    if (remainingTiles === 0) return true;
    let first = null;
    for (const t of ALL_PLAYABLE_TYPES) {
      if (counts[t] > 0) {
        first = t;
        break;
      }
    }
    if (!first) return true;

    if (counts[first] >= 3) {
      counts[first] -= 3;
      acc.push([first, first, first]);
      if (extractMelds(counts, remainingTiles - 3, acc)) {
        counts[first] += 3;
        return true;
      }
      acc.pop();
      counts[first] += 3;
    }

    if (isSuitTile(first)) {
      const suit = first[0];
      const num = parseInt(first[1], 10);
      if (num <= 7) {
        const t2 = `${suit}${num + 1}`;
        const t3 = `${suit}${num + 2}`;
        if ((counts[t2] || 0) > 0 && (counts[t3] || 0) > 0) {
          counts[first] -= 1;
          counts[t2] -= 1;
          counts[t3] -= 1;
          acc.push([first, t2, t3]);
          if (extractMelds(counts, remainingTiles - 3, acc)) {
            counts[first] += 1;
            counts[t2] += 1;
            counts[t3] += 1;
            return true;
          }
          acc.pop();
          counts[first] += 1;
          counts[t2] += 1;
          counts[t3] += 1;
        }
      }
    }
    return false;
  }

  /**
   * 將胡牌手牌拆解成 [面子們..., 將眼] 供結算畫面圖解展示
   */
  function decomposeWinningHand(handTiles, meldsCount) {
    if (meldsCount === 0 && isLiguLigu(handTiles)) {
      const counts = countMap(handTiles);
      const groups = [];
      for (const t of ALL_PLAYABLE_TYPES) {
        const c = counts[t] || 0;
        if (c === 2) groups.push([t, t]);
        else if (c === 3) groups.push([t, t, t]);
        else if (c === 4) {
          groups.push([t, t]);
          groups.push([t, t]);
        }
      }
      return groups;
    }

    const counts = countMap(handTiles);
    for (const t of ALL_PLAYABLE_TYPES) {
      if ((counts[t] || 0) >= 2) {
        counts[t] -= 2;
        const sets = [];
        if (extractMelds(counts, handTiles.length - 2, sets)) {
          counts[t] += 2;
          sets.push([t, t]);
          return sets;
        }
        counts[t] += 2;
      }
    }
    return [sortTiles(handTiles)];
  }

  /**
   * 計算場上已出現與牌堆尚可能剩餘張數（透視小幫手）
   */
  function countRemainingTiles(tileCode, visibleTiles) {
    let seen = 0;
    for (const t of visibleTiles) {
      if (t === tileCode) seen++;
    }
    return { seen, remaining: Math.max(0, 4 - seen) };
  }

  /**
   * 取得所有聽牌張數 (16 張手牌加上哪一張可胡)
   */
  function getWaitingTiles(handTiles, meldsCount) {
    const expectedLen = 16 - meldsCount * 3;
    if (handTiles.length !== expectedLen) return [];
    const waits = [];
    for (const candidate of ALL_PLAYABLE_TYPES) {
      const testHand = handTiles.concat([candidate]);
      if (canHu(testHand, meldsCount)) {
        waits.push(candidate);
      }
    }
    return waits;
  }

  /**
   * 檢查能否吃牌 (僅限上家打出的萬/筒/條)
   * 回傳所有合法的吃牌組合，每組為 [handTile1, handTile2]
   */
  function getChiOptions(handTiles, discardTile) {
    if (!isSuitTile(discardTile)) return [];
    const suit = discardTile[0];
    const num = parseInt(discardTile[1], 10);
    const counts = countMap(handTiles);
    const options = [];

    const patterns = [
      [num - 2, num - 1],
      [num - 1, num + 1],
      [num + 1, num + 2],
    ];
    for (const [a, b] of patterns) {
      if (a >= 1 && a <= 9 && b >= 1 && b <= 9) {
        const ta = `${suit}${a}`;
        const tb = `${suit}${b}`;
        if ((counts[ta] || 0) > 0 && (counts[tb] || 0) > 0) {
          options.push([ta, tb]);
        }
      }
    }
    return options;
  }

  function canPong(handTiles, discardTile) {
    if (isFlower(discardTile)) return false;
    let c = 0;
    for (const t of handTiles) if (t === discardTile) c++;
    return c >= 2;
  }

  function canMingKong(handTiles, discardTile) {
    if (isFlower(discardTile)) return false;
    let c = 0;
    for (const t of handTiles) if (t === discardTile) c++;
    return c >= 3;
  }

  /**
   * 取得可暗槓的牌
   */
  function getAnKongOptions(handTiles) {
    const counts = countMap(handTiles);
    return Object.keys(counts).filter((t) => counts[t] === 4);
  }

  /**
   * 取得可加槓的牌 (已有碰牌且手中有第四張)
   */
  function getJiaKongOptions(handTiles, melds) {
    const handSet = new Set(handTiles);
    const opts = [];
    for (const m of melds) {
      if (m.type === "pong" && handSet.has(m.tiles[0])) {
        opts.push(m.tiles[0]);
      }
    }
    return opts;
  }

  /**
   * 評估手牌結構分數 (用於 AI 出牌與長輩智慧提示)
   */
  function evaluateHandScore(tiles) {
    const counts = countMap(tiles);
    let score = 0;
    for (const t of Object.keys(counts)) {
      const c = counts[t];
      if (c >= 3) score += 30;
      else if (c === 2) score += 12;
      if (isSuitTile(t)) {
        const s = t[0];
        const n = parseInt(t[1], 10);
        if (counts[`${s}${n + 1}`]) score += 7;
        if (counts[`${s}${n + 2}`]) score += 4;
        if (n >= 3 && n <= 7) score += 2; // 中張較好湊順子
      }
    }
    return score;
  }

  /**
   * 取得最佳出牌建議 (智慧提示 & AI 決策)
   */
  function getBestDiscardHint(handTiles, meldsCount) {
    const unique = Array.from(new Set(handTiles));
    let bestTile = unique[0];
    let bestWaits = [];
    let bestScore = -1;

    for (const candidate of unique) {
      const idx = handTiles.indexOf(candidate);
      const nextHand = handTiles.slice(0, idx).concat(handTiles.slice(idx + 1));
      const waits = getWaitingTiles(nextHand, meldsCount);
      if (waits.length > 0) {
        if (waits.length > bestWaits.length) {
          bestWaits = waits;
          bestTile = candidate;
        }
      } else if (bestWaits.length === 0) {
        const sc = evaluateHandScore(nextHand);
        if (sc > bestScore) {
          bestScore = sc;
          bestTile = candidate;
        }
      }
    }

    return {
      tile: bestTile,
      waits: bestWaits,
      reason: bestWaits.length > 0
        ? `打「${getTileName(bestTile)}」就能聽牌囉！(胡 ${bestWaits.map(getTileName).join("、")})`
        : `建議先打較孤單的「${getTileName(bestTile)}」`,
    };
  }

  /**
   * 臺灣 16 張麻將台數計算
   */
  function calculateTai(params) {
    const {
      handTiles,
      melds,
      flowers,
      winTile,
      isZimo,
      isDealer,
      dealerStreak,
      seatWind, // 0=東,1=南,2=西,3=北
      roundWind, // 0=東,1=南,2=西,3=北
      isKongWin,
      isLastTile,
    } = params;

    const items = [];
    const addTai = (name, tai) => {
      if (tai > 0) items.push({ name, tai });
    };

    // 莊家與連莊
    if (isDealer) {
      addTai("莊家", 1);
      if (dealerStreak > 0) {
        addTai(`連 ${dealerStreak} 拉 ${dealerStreak}`, dealerStreak * 2);
      }
    }

    // 門清與自摸
    const isMenQing = melds.every((m) => m.type === "ankong");
    if (isMenQing && isZimo) {
      addTai("門清一摸三", 3);
    } else {
      if (isMenQing) addTai("門清", 1);
      if (isZimo) addTai("自摸", 1);
    }

    if (isKongWin) addTai("槓上開花", 1);
    if (isLastTile) addTai(isZimo ? "海底撈月" : "河底撈魚", 1);

    // 花牌台數 (正花 + 花槓)
    let matchedFlowers = 0;
    let seasons = 0;
    let plants = 0;
    for (const f of flowers) {
      const info = FLOWER_MAP[f];
      if (!info) continue;
      if (info.seat === seatWind) matchedFlowers++;
      if (info.group === "season") seasons++;
      if (info.group === "plant") plants++;
    }
    if (seasons === 4) addTai("花槓（春夏秋冬）", 2);
    if (plants === 4) addTai("花槓（梅蘭竹菊）", 2);
    if (matchedFlowers > 0 && seasons < 4 && plants < 4) {
      addTai(`正花 ×${matchedFlowers}`, matchedFlowers);
    }

    // 收集所有牌做牌型分析
    const allTiles = handTiles.slice();
    for (const m of melds) {
      for (const t of m.tiles.slice(0, 3)) allTiles.push(t);
    }
    const allCounts = countMap(allTiles);

    // 三元牌 (中發白)
    let dragonTriplets = 0;
    let dragonPairs = 0;
    for (const d of ["z5", "z6", "z7"]) {
      if ((allCounts[d] || 0) >= 3) dragonTriplets++;
      else if ((allCounts[d] || 0) === 2) dragonPairs++;
    }
    if (dragonTriplets === 3) {
      addTai("大三元", 8);
    } else if (dragonTriplets === 2 && dragonPairs === 1) {
      addTai("小三元", 4);
    } else {
      if ((allCounts.z5 || 0) >= 3) addTai("紅中", 1);
      if ((allCounts.z6 || 0) >= 3) addTai("青發", 1);
      if ((allCounts.z7 || 0) >= 3) addTai("白板", 1);
    }

    // 圈風 / 門風刻
    const roundCode = `z${roundWind + 1}`;
    const seatCode = `z${seatWind + 1}`;
    if ((allCounts[roundCode] || 0) >= 3) addTai(`${WIND_NAMES[roundWind]}風圈`, 1);
    if ((allCounts[seatCode] || 0) >= 3) addTai(`${WIND_NAMES[seatWind]}風門`, 1);

    // 清一色 / 混一色
    const suitsPresent = new Set();
    let hasHonor = false;
    for (const t of allTiles) {
      if (isSuitTile(t)) suitsPresent.add(t[0]);
      else hasHonor = true;
    }
    if (suitsPresent.size === 1 && !hasHonor) {
      addTai("清一色", 8);
    } else if (suitsPresent.size === 1 && hasHonor) {
      addTai("混一色", 4);
    }

    // 碰碰胡 (所有明牌都不是吃，且手牌全為刻子+對子)
    const noChi = melds.every((m) => m.type !== "chi");
    if (noChi) {
      const hCounts = countMap(handTiles);
      const vals = Object.values(hCounts);
      const pairs = vals.filter((v) => v === 2).length;
      const othersValid = vals.every((v) => v === 2 || v === 3);
      if (pairs === 1 && othersValid) {
        addTai("碰碰胡", 4);
      }
    }

    // 哩咕哩咕（八對半）
    if (melds.length === 0 && isLiguLigu(handTiles)) {
      addTai("哩咕哩咕（八對半）", 8);
    }

    // 全求人（吃碰明槓 5 組，單吊胡別人打的牌）
    const openMelds = melds.filter((m) => m.type !== "ankong").length;
    if (openMelds === 5 && !isZimo) {
      addTai("全求人", 2);
    }

    // 獨聽（聽牌只有 1 種選擇：邊張/嵌張/單吊）
    const handWithoutWin = handTiles.slice();
    const wIdx = handWithoutWin.indexOf(winTile);
    if (wIdx >= 0) {
      handWithoutWin.splice(wIdx, 1);
      const waits = getWaitingTiles(handWithoutWin, melds.length);
      if (waits.length === 1) {
        addTai("獨聽（邊／嵌／單吊）", 1);
      }
    }

    // 平胡（無字、無花、無刻子、非自摸、非獨聽）
    const hasNoFlowers = flowers.length === 0;
    const hasNoHonors = allTiles.every((t) => isSuitTile(t));
    const allChiMelds = melds.every((m) => m.type === "chi");
    if (hasNoFlowers && hasNoHonors && allChiMelds && !isZimo) {
      const decomposed = decomposeWinningHand(handTiles, melds.length);
      const noTripletsInHand = decomposed.every((g) => g.length === 2 || g[0] !== g[1]);
      if (noTripletsInHand) {
        addTai("平胡", 2);
      }
    }

    // 若都沒算到特別台，至少給予 1 台鼓勵（雞胡/基本胡）
    if (items.length === 0) {
      addTai("基本胡牌", 1);
    }

    const totalTai = items.reduce((sum, it) => sum + it.tai, 0);
    return {
      items,
      totalTai,
      winTileName: getTileName(winTile),
    };
  }

  global.MahjongEngine = {
    WIND_NAMES,
    ALL_PLAYABLE_TYPES,
    isFlower,
    isSuitTile,
    getTileName,
    getTileShort,
    sortTiles,
    createDeck,
    canHu,
    isLiguLigu,
    decomposeWinningHand,
    countRemainingTiles,
    getWaitingTiles,
    getChiOptions,
    canPong,
    canMingKong,
    getAnKongOptions,
    getJiaKongOptions,
    getBestDiscardHint,
    calculateTai,
  };
})(window);
