/**
 * 臺灣 16 張麻將擬真向量牌面產生器 (Authentic Taiwanese Mahjong SVG Renderer)
 * 筒子 (1~9筒) 繪製真實圓餅排列，條子 (1~9條) 繪製真實竹節與一索鳥，白板繪製傳統藍框。
 */
(function (global) {
  "use strict";

  const C_RED = "#c62828";
  const C_GREEN = "#1b7a3d";
  const C_BLUE = "#164e96";
  const C_INK = "#111827";
  const C_GOLD = "#d97706";

  // 繪製單顆擬真筒子 (外圈 + 內環 + 中心點)
  function dotSvg(cx, cy, r, color) {
    const inner = (r * 0.56).toFixed(1);
    const core = (r * 0.24).toFixed(1);
    return (
      `<circle cx="${cx}" cy="${cy}" r="${r}" fill="${color}" stroke="#ffffff" stroke-width="0.8"/>` +
      `<circle cx="${cx}" cy="${cy}" r="${inner}" fill="none" stroke="#ffffff" stroke-width="1.6"/>` +
      `<circle cx="${cx}" cy="${cy}" r="${core}" fill="#ffffff"/>`
    );
  }

  // 一筒：大花餅
  function renderT1() {
    let petals = "";
    for (let i = 0; i < 8; i++) {
      const ang = (i * Math.PI) / 4;
      const px = (50 + Math.cos(ang) * 19).toFixed(1);
      const py = (70 + Math.sin(ang) * 19).toFixed(1);
      petals += `<circle cx="${px}" cy="${py}" r="5.5" fill="${i % 2 === 0 ? C_GREEN : C_BLUE}"/>`;
    }
    return (
      `<circle cx="50" cy="70" r="32" fill="${C_BLUE}" stroke="${C_GREEN}" stroke-width="3"/>` +
      `<circle cx="50" cy="70" r="25" fill="#fffdf5"/>` +
      petals +
      `<circle cx="50" cy="70" r="12" fill="${C_RED}" stroke="#fffdf5" stroke-width="2"/>` +
      `<circle cx="50" cy="70" r="4.5" fill="#fffdf5"/>`
    );
  }

  function renderDots(num) {
    switch (num) {
      case 1:
        return renderT1();
      case 2:
        return dotSvg(50, 42, 18, C_GREEN) + dotSvg(50, 98, 18, C_BLUE);
      case 3:
        return (
          dotSvg(28, 34, 14, C_BLUE) +
          dotSvg(50, 70, 14, C_RED) +
          dotSvg(72, 106, 14, C_GREEN)
        );
      case 4:
        return (
          dotSvg(30, 42, 15, C_BLUE) +
          dotSvg(70, 42, 15, C_GREEN) +
          dotSvg(30, 98, 15, C_GREEN) +
          dotSvg(70, 98, 15, C_BLUE)
        );
      case 5:
        return (
          dotSvg(28, 36, 13.5, C_BLUE) +
          dotSvg(72, 36, 13.5, C_GREEN) +
          dotSvg(50, 70, 13.5, C_RED) +
          dotSvg(28, 104, 13.5, C_GREEN) +
          dotSvg(72, 104, 13.5, C_BLUE)
        );
      case 6:
        return (
          dotSvg(30, 32, 13, C_GREEN) +
          dotSvg(70, 32, 13, C_GREEN) +
          dotSvg(30, 74, 13, C_RED) +
          dotSvg(70, 74, 13, C_RED) +
          dotSvg(30, 108, 13, C_RED) +
          dotSvg(70, 108, 13, C_RED)
        );
      case 7:
        return (
          dotSvg(26, 26, 11.5, C_GREEN) +
          dotSvg(50, 40, 11.5, C_GREEN) +
          dotSvg(74, 54, 11.5, C_GREEN) +
          dotSvg(30, 84, 12, C_RED) +
          dotSvg(70, 84, 12, C_RED) +
          dotSvg(30, 112, 12, C_RED) +
          dotSvg(70, 112, 12, C_RED)
        );
      case 8:
        return (
          dotSvg(30, 26, 11.5, C_BLUE) +
          dotSvg(70, 26, 11.5, C_BLUE) +
          dotSvg(30, 55, 11.5, C_BLUE) +
          dotSvg(70, 55, 11.5, C_BLUE) +
          dotSvg(30, 85, 11.5, C_BLUE) +
          dotSvg(70, 85, 11.5, C_BLUE) +
          dotSvg(30, 114, 11.5, C_BLUE) +
          dotSvg(70, 114, 11.5, C_BLUE)
        );
      case 9:
        return (
          dotSvg(24, 30, 11, C_RED) +
          dotSvg(50, 30, 11, C_RED) +
          dotSvg(76, 30, 11, C_RED) +
          dotSvg(24, 70, 11, C_BLUE) +
          dotSvg(50, 70, 11, C_BLUE) +
          dotSvg(76, 70, 11, C_BLUE) +
          dotSvg(24, 110, 11, C_GREEN) +
          dotSvg(50, 110, 11, C_GREEN) +
          dotSvg(76, 110, 11, C_GREEN)
        );
      default:
        return "";
    }
  }

  // 繪製單根擬真竹節 (條子)
  function stickSvg(x, y, w, h, color, angle) {
    const cx = x + w / 2;
    const cy = y + h / 2;
    const midY = (y + h / 2).toFixed(1);
    const tf = angle ? ` transform="rotate(${angle} ${cx} ${cy})"` : "";
    return (
      `<g${tf}>` +
      `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${(w / 2).toFixed(1)}" fill="${color}"/>` +
      `<line x1="${x + 1.5}" y1="${midY}" x2="${x + w - 1.5}" y2="${midY}" stroke="#ffffff" stroke-width="2.2"/>` +
      `<line x1="${cx}" y1="${y + 4}" x2="${cx}" y2="${y + h - 4}" stroke="#ffffff" stroke-width="1.3" stroke-opacity="0.7"/>` +
      `</g>`
    );
  }

  // 一條：經典小鳥 / 孔雀造型
  function renderS1() {
    return (
      // 尾羽
      `<path d="M50 86 L24 118 L38 118 L50 96 L62 118 L76 118 Z" fill="${C_GREEN}"/>` +
      `<path d="M50 92 L40 120 L60 120 Z" fill="${C_RED}"/>` +
      // 身體與翅膀
      `<ellipse cx="50" cy="70" rx="22" ry="26" fill="${C_GREEN}"/>` +
      `<ellipse cx="50" cy="74" rx="13" ry="16" fill="${C_RED}"/>` +
      `<path d="M28 66 Q50 56 72 66" fill="none" stroke="#fffdf5" stroke-width="2.5"/>` +
      // 頭部與冠羽
      `<circle cx="50" cy="36" r="13" fill="${C_GREEN}"/>` +
      `<path d="M44 24 L50 14 L56 24" fill="${C_RED}"/>` +
      // 眼睛與鳥喙
      `<circle cx="45" cy="34" r="2.8" fill="#ffffff"/>` +
      `<circle cx="45" cy="34" r="1.4" fill="${C_INK}"/>` +
      `<polygon points="59,34 72,38 59,42" fill="${C_GOLD}"/>`
    );
  }

  function renderBamboo(num) {
    switch (num) {
      case 1:
        return renderS1();
      case 2:
        return stickSvg(43, 20, 14, 44, C_BLUE) + stickSvg(43, 76, 14, 44, C_GREEN);
      case 3:
        return (
          stickSvg(43, 18, 14, 44, C_BLUE) +
          stickSvg(24, 76, 14, 44, C_GREEN) +
          stickSvg(62, 76, 14, 44, C_GREEN)
        );
      case 4:
        return (
          stickSvg(24, 20, 14, 44, C_BLUE) +
          stickSvg(62, 20, 14, 44, C_GREEN) +
          stickSvg(24, 76, 14, 44, C_GREEN) +
          stickSvg(62, 76, 14, 44, C_BLUE)
        );
      case 5:
        return (
          stickSvg(18, 20, 13, 44, C_GREEN) +
          stickSvg(69, 20, 13, 44, C_BLUE) +
          stickSvg(43.5, 48, 13, 44, C_RED) +
          stickSvg(18, 76, 13, 44, C_BLUE) +
          stickSvg(69, 76, 13, 44, C_GREEN)
        );
      case 6:
        return (
          stickSvg(18, 20, 13, 44, C_GREEN) +
          stickSvg(43.5, 20, 13, 44, C_GREEN) +
          stickSvg(69, 20, 13, 44, C_GREEN) +
          stickSvg(18, 76, 13, 44, C_BLUE) +
          stickSvg(43.5, 76, 13, 44, C_BLUE) +
          stickSvg(69, 76, 13, 44, C_BLUE)
        );
      case 7:
        return (
          stickSvg(44, 14, 12, 34, C_RED) +
          stickSvg(18, 54, 12, 34, C_GREEN) +
          stickSvg(44, 54, 12, 34, C_BLUE) +
          stickSvg(70, 54, 12, 34, C_GREEN) +
          stickSvg(18, 94, 12, 34, C_GREEN) +
          stickSvg(44, 94, 12, 34, C_BLUE) +
          stickSvg(70, 94, 12, 34, C_GREEN)
        );
      case 8:
        return (
          stickSvg(18, 18, 12, 42, C_GREEN) +
          stickSvg(70, 18, 12, 42, C_GREEN) +
          stickSvg(35, 22, 11, 38, C_GREEN, 24) +
          stickSvg(54, 22, 11, 38, C_GREEN, -24) +
          stickSvg(18, 80, 12, 42, C_BLUE) +
          stickSvg(70, 80, 12, 42, C_BLUE) +
          stickSvg(35, 80, 11, 38, C_BLUE, -24) +
          stickSvg(54, 80, 11, 38, C_BLUE, 24)
        );
      case 9:
        return (
          stickSvg(18, 14, 12, 34, C_RED) +
          stickSvg(44, 14, 12, 34, C_BLUE) +
          stickSvg(70, 14, 12, 34, C_GREEN) +
          stickSvg(18, 53, 12, 34, C_RED) +
          stickSvg(44, 53, 12, 34, C_BLUE) +
          stickSvg(70, 53, 12, 34, C_GREEN) +
          stickSvg(18, 92, 12, 34, C_RED) +
          stickSvg(44, 92, 12, 34, C_BLUE) +
          stickSvg(70, 92, 12, 34, C_GREEN)
        );
      default:
        return "";
    }
  }

  function renderWan(num) {
    const cn = ["", "一", "二", "三", "四", "五", "六", "七", "八", "九"][num] || "";
    return (
      `<text x="50" y="54" text-anchor="middle" font-size="44" font-weight="900" fill="${C_INK}" font-family="Noto Serif TC, PMingLiU, serif">${cn}</text>` +
      `<text x="50" y="114" text-anchor="middle" font-size="48" font-weight="900" fill="${C_RED}" font-family="Noto Serif TC, PMingLiU, serif">萬</text>`
    );
  }

  function renderHonor(code) {
    if (code === "z7") {
      // 白板：經典藍框白板
      return (
        `<rect x="14" y="16" width="72" height="108" rx="8" fill="none" stroke="${C_BLUE}" stroke-width="6"/>` +
        `<rect x="23" y="25" width="54" height="90" rx="4" fill="none" stroke="${C_BLUE}" stroke-width="2" stroke-dasharray="6 4"/>`
      );
    }
    const map = {
      z1: { ch: "東", color: C_INK },
      z2: { ch: "南", color: C_INK },
      z3: { ch: "西", color: C_INK },
      z4: { ch: "北", color: C_INK },
      z5: { ch: "中", color: C_RED },
      z6: { ch: "發", color: C_GREEN },
    };
    const item = map[code];
    if (!item) return "";
    return `<text x="50" y="92" text-anchor="middle" font-size="66" font-weight="900" fill="${item.color}" font-family="Noto Serif TC, PMingLiU, serif">${item.ch}</text>`;
  }

  function renderFlower(code) {
    const map = {
      f1: { ch: "春", num: "1", color: C_RED },
      f2: { ch: "夏", num: "2", color: C_RED },
      f3: { ch: "秋", num: "3", color: C_RED },
      f4: { ch: "冬", num: "4", color: C_RED },
      f5: { ch: "梅", num: "1", color: C_BLUE },
      f6: { ch: "蘭", num: "2", color: C_BLUE },
      f7: { ch: "竹", num: "3", color: C_BLUE },
      f8: { ch: "菊", num: "4", color: C_BLUE },
    };
    const item = map[code];
    if (!item) return "";
    return (
      `<text x="24" y="34" text-anchor="middle" font-size="24" font-weight="900" fill="${item.color}">${item.num}</text>` +
      `<text x="52" y="98" text-anchor="middle" font-size="56" font-weight="900" fill="${item.color}" font-family="Noto Serif TC, PMingLiU, serif">${item.ch}</text>`
    );
  }

  function getTileSvgHtml(code) {
    if (!code) return "";
    let body = "";
    const suit = code[0];
    const num = parseInt(code[1], 10);
    if (suit === "t") body = renderDots(num);
    else if (suit === "s") body = renderBamboo(num);
    else if (suit === "w") body = renderWan(num);
    else if (suit === "z") body = renderHonor(code);
    else if (suit === "f") body = renderFlower(code);

    return `<svg class="tile-svg" viewBox="0 0 100 140" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">${body}</svg>`;
  }

  global.MahjongTileSVG = {
    getTileSvgHtml,
  };
})(window);
