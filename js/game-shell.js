/**
 * Deaw School Fighter — Tactical Turn-Based (Advance Wars Inspired)
 * Flow:
 *   1. Login Screen (with Admin Studio ⚙ button ONLY here)
 *   2. Army Setup & Stage Select (choose Ground / Ranged / Air units, Stand, Weapon, Stone)
 *   3. 16:9 Tactical Isometric Battle (8x5 uniform chessboard on courtyard, NO Admin button,
 *      Unit Info hidden until a unit is clicked, Move + Attack + End Turn + Enemy AI + Split-Screen Cutscene)
 */

import * as store from "./store.js?v=20261229c";
import { enabled, clone } from "./data.js?v=20261229a";
import {
  applyGlobalUiTheme,
  applyScreenUiConfig,
  applyBattleHudConfig,
} from "./ui-fx.js";
import {
  getStageTerrainGrid,
  getTerrainInfo,
  DEFAULT_GRID_QUAD,
  perspectivePoint,
  perspectiveCell,
  computeReachableTiles,
} from "./modes/terrain-map.js";
import { sliceSpriteSheet, hydrateSlicedImages } from "./sprite-slicer.js?v=20261229a";
import {
  getWeatherDef,
  pickRandomWeatherId,
  getWeatherBattleMod,
  buildWeatherOverlayHtml,
  attachFlashlightTracking,
} from "./modes/weather-fx.js?v=20261229b";
import { generateStageProps, SCHOOL_PROPS_REGISTRY, getAdjacentLiftableProp, getThrowRange } from "./modes/school-props.js?v=20261229c";

let timeOfDay = "day"; // "day" | "night"
const VISION_RADIUS_BY_CLASS = { archer: 4.0, mage: 3.2, fighter: 2.8, tank: 2.4 };
function getPropCoverBonus(unit) {
  if (!unit || !stageProps.length) return 0;
  let bonus = 0;
  for (const p of stageProps) {
    const d = Math.abs(p.r - unit.r) + Math.abs(p.c - unit.c);
    if (d <= 1) bonus = Math.max(bonus, p.liftable ? 1 : 3);
  }
  return bonus;
}

function getEnemyVisibilityAlpha(enemy) {
  if (!enemy || enemy.side !== "enemy" || gameMode === "pvp") return 1;
  const allies = units.filter((u) => u.side === "player" && u.hp > 0);
  if (!allies.length) return 1;
  let best = 0;
  for (const a of allies) {
    const d = Math.hypot(enemy.r - a.r, enemy.c - a.c);
    const vr = VISION_RADIUS_BY_CLASS[a.classId] || 2.8;
    if (d <= vr * 0.78) return 1;
    if (d <= vr) best = Math.max(best, 0.55);
  }
  return best;
}

let stageProps = [];
const propFramesCache = new Map();
async function loadPropSheetFrames(sheetUrl) {
  if (propFramesCache.has(sheetUrl)) return propFramesCache.get(sheetUrl);
  const frames = await new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => {
      try {
        const cw = Math.floor(img.naturalWidth / 5);
        const ch = Math.floor(img.naturalHeight / 2);
        const out = [];
        for (let r = 0; r < 2; r++) {
          for (let c = 0; c < 5; c++) {
            const cv = document.createElement("canvas");
            cv.width = cw; cv.height = ch;
            const ctx = cv.getContext("2d", { willReadFrequently: true });
            ctx.drawImage(img, c * cw, r * ch, cw, ch, 0, 0, cw, ch);
            const id = ctx.getImageData(0, 0, cw, ch);
            const d = id.data;
            for (let i = 0; i < d.length; i += 4) {
              if (d[i] > 235 && d[i + 1] > 235 && d[i + 2] > 235) d[i + 3] = 0;
            }
            ctx.putImageData(id, 0, 0);
            out.push(cv.toDataURL("image/png"));
          }
        }
        resolve(out);
      } catch { resolve([]); }
    };
    img.onerror = () => resolve([]);
    img.src = sheetUrl;
  });
  propFramesCache.set(sheetUrl, frames);
  return frames;
}
function getPropSpriteIdx(prop) {
  const sameGroup = SCHOOL_PROPS_REGISTRY.filter((p) => p.liftable === prop.liftable);
  const idx = sameGroup.findIndex((p) => p.id === prop.id);
  return idx >= 0 ? idx : 0;
}

const GAME_VERSION = "Ver. 1.0 Beta";
const verBadgeHtml = () => `<div class="game-ver-badge">${GAME_VERSION}</div>`;
const LEADERBOARD_KEY = "tb-tactical-leaderboard-v1";

const STAGE_BG_CYCLE = [
  "./assets/stages/001.jpeg",
  "./assets/stages/Gemini_Generated_Image%20(24).jpeg",
  "./assets/stages/Gemini_Generated_Image%20(25).jpeg",
  "./assets/stages/Gemini_Generated_Image%20(26).jpeg",
  "./assets/stages/Gemini_Generated_Image%20(27).jpeg",
  "./assets/stages/Gemini_Generated_Image%20(28).jpeg",
  "./assets/stages/Gemini_Generated_Image%20(29).jpeg",
  "./assets/stages/Gemini_Generated_Image%20(30).jpeg",
  "./assets/stages/Gemini_Generated_Image%20(31).jpeg",
  "./assets/stages/Gemini_Generated_Image%20(32).jpeg",
];
let currentStageNum = 1;
let lastBgIdx = -1;
function pickRandomStageNum() {
  let idx = Math.floor(Math.random() * STAGE_BG_CYCLE.length);
  if (STAGE_BG_CYCLE.length > 1 && idx === lastBgIdx) {
    idx = (idx + 1 + Math.floor(Math.random() * (STAGE_BG_CYCLE.length - 1))) % STAGE_BG_CYCLE.length;
  }
  lastBgIdx = idx;
  return idx + 1;
}

const BLANK_PX = "data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7";
let activeGuardianId = "";
let enemyBossSprite = "./assets/monsters/boss/1.png";
let demonLordOwnerId = "";
let petCooldown = 0;
const DEMON_LORD_SKILL_IMG = "./assets/monsters/boss/demon-lord-skill.png";

const BOSS_EFFECTS = [
  { id: "stun", icon: "💫", label: "สตั้น! (ติดมึนงง 1 เทิร์น)" },
  { id: "lifesteal", icon: "🩸", label: "ดูดเลือด! (ศัตรูฟื้นฟู HP)" },
  { id: "poison", icon: "☠️", label: "ติดพิษ! (ลดเลือด 2 เทิร์น)" },
  { id: "burn", icon: "🔥", label: "เผาไหม้! (ลดเลือด 2 เทิร์น)" },
  { id: "weaken", icon: "⬇️", label: "อ่อนแรง! (ATK ลดลง)" },
];

function applyBossStatusEffect(playerUnit, enemyUnit) {
  const eff = BOSS_EFFECTS[Math.floor(Math.random() * BOSS_EFFECTS.length)];
  const bDmg = Math.max(8, Math.round(14));
  playerUnit.hp = Math.max(0, playerUnit.hp - bDmg);
  syncUnitTroops(playerUnit);
  let extra = "";
  if (eff.id === "stun") {
    playerUnit.stunned = true;
  } else if (eff.id === "lifesteal" && enemyUnit.hp > 0) {
    const heal = Math.min(enemyUnit.maxHp - enemyUnit.hp, bDmg + 8);
    enemyUnit.hp += heal;
    syncUnitTroops(enemyUnit);
    extra = ` (+${heal} HP)`;
  } else if (eff.id === "poison") {
    playerUnit.poisonTurns = 2;
  } else if (eff.id === "burn") {
    playerUnit.burnTurns = 2;
  } else if (eff.id === "weaken") {
    playerUnit.atk = Math.max(10, Math.round((playerUnit.atk || 25) * 0.75));
  }
  return { eff, bDmg, extra };
}

const KRU_POWER_MAP = {
  thai: "./assets/effects/Kru%20power/thai.png",
  math: "./assets/effects/Kru%20power/math.png",
  science: "./assets/effects/Kru%20power/science.png",
  social: "./assets/effects/Kru%20power/social.jpeg",
  pe: "./assets/effects/Kru%20power/sport.png",
  art: "./assets/effects/Kru%20power/art.png",
  career: "./assets/effects/Kru%20power/vines.png",
  language: "./assets/effects/Kru%20power/eng.jpeg",
};

const FEET_FX_MAP = {
  fire: "./assets/effects/auras/fire.jpg",
  water: "./assets/effects/auras/water.jpg",
  wind: "./assets/effects/auras/wind.jpg",
  earth: "./assets/effects/auras/earth.jpg",
  light: "./assets/effects/auras/light.jpg",
  dark: "./assets/effects/auras/dark.jpg",
  absorption: "./assets/effects/feet/absorption.png",
};

const ATK_FX_MAP = {
  fire: "./assets/effects/attack/fire.png",
  water: "./assets/effects/attack/water.png",
  wind: "./assets/effects/attack/wind.png",
  earth: "./assets/effects/attack/earth.png",
  light: "./assets/effects/attack/light.png",
  dark: "./assets/effects/attack/dark.png",
};

const CLASS_FX_MAP = {
  tank: "./assets/effects/slash.png",
  fighter: "./assets/effects/slash.png",
  archer: "./assets/effects/shot.png",
  mage: "./assets/effects/magic.png",
  guardian: "./assets/effects/circuit.png",
};

const GUARDIAN_FX_MAP = {
  math: "./assets/effects/guardian/math.png",
  science: "./assets/effects/guardian/science.png",
  language: "./assets/effects/guardian/letters.png",
  art: "./assets/effects/guardian/rainbow.png",
  career: "./assets/effects/guardian/vines.png",
  thai: "./assets/effects/guardian/magic.png",
  social: "./assets/effects/guardian/impact.png",
  pe: "./assets/effects/guardian/fireball.png",
};

const fxFramesCache = new Map();
let fxFrameTick = 0;

function detectHorizontalFrameSlices(ctx, w, h, fallbackCols = 4) {
  const data = ctx.getImageData(0, 0, w, h).data;
  const colMax = new Float32Array(w);
  for (let x = 0; x < w; x++) {
    let sum = 0;
    for (let y = 0; y < h; y += 2) {
      const i = (y * w + x) * 4;
      const mx = Math.max(data[i], data[i + 1], data[i + 2]);
      if (data[i + 3] > 20 && mx > 24) sum += mx;
    }
    colMax[x] = sum / Math.max(1, h / 2);
  }
  // Find contiguous bright segments separated by dark gaps
  const segs = [];
  let inSeg = false;
  let start = 0;
  const thresh = 2.5;
  for (let x = 0; x < w; x++) {
    if (!inSeg && colMax[x] > thresh) { inSeg = true; start = x; }
    else if (inSeg && colMax[x] <= thresh) {
      if (x - start > Math.max(24, w * 0.05)) segs.push([start, x]);
      inSeg = false;
    }
  }
  if (inSeg && w - start > Math.max(24, w * 0.05)) segs.push([start, w]);
  if (segs.length >= 2 && segs.length <= 10) return segs;
  const fw = Math.floor(w / fallbackCols);
  return Array.from({ length: fallbackCols }, (_, i) => [i * fw, i === fallbackCols - 1 ? w : (i + 1) * fw]);
}

function sliceEffectSheet(url) {
  if (!url) return Promise.resolve([]);
  if (fxFramesCache.has(url)) {
    const cached = fxFramesCache.get(url);
    return cached instanceof Promise ? cached : Promise.resolve(cached);
  }
  const p = new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => {
      try {
        const w = img.naturalWidth || img.width;
        const h = img.naturalHeight || img.height;
        const c = document.createElement("canvas");
        c.width = w; c.height = h;
        const ctx = c.getContext("2d", { willReadFrequently: true });
        ctx.drawImage(img, 0, 0);
        const isAuraGrid = /\/auras\//.test(url);
        let frames = [];
        if (isAuraGrid) {
          const cols = 4, rows = 2;
          const cw = Math.floor(w / cols);
          const ch = Math.floor(h / rows);
          for (let r = 0; r < rows; r++) {
            for (let col = 0; col < cols; col++) {
              const fc = document.createElement("canvas");
              fc.width = cw; fc.height = ch;
              const fctx = fc.getContext("2d");
              fctx.drawImage(img, col * cw, r * ch, cw, ch, 0, 0, cw, ch);
              const id = fctx.getImageData(0, 0, cw, ch);
              const d = id.data;
              for (let i = 0; i < d.length; i += 4) {
                const mx = Math.max(d[i], d[i + 1], d[i + 2]);
                if (mx < 18) {
                  d[i + 3] = 0;
                } else if (mx < 64) {
                  d[i + 3] = Math.round(((mx - 18) / 46) * d[i + 3]);
                }
              }
              fctx.putImageData(id, 0, 0);
              frames.push(fc.toDataURL("image/png"));
            }
          }
        } else {
          const isFeet = /\/feet\//.test(url);
          const fallback = isFeet ? Math.max(4, Math.min(8, Math.round(w / h))) : 4;
          const slices = detectHorizontalFrameSlices(ctx, w, h, fallback);
          frames = slices.map(([x0, x1]) => {
            const sw = Math.max(1, x1 - x0);
            const fc = document.createElement("canvas");
            fc.width = sw; fc.height = h;
            const fctx = fc.getContext("2d");
            fctx.drawImage(img, x0, 0, sw, h, 0, 0, sw, h);
            const id = fctx.getImageData(0, 0, sw, h);
            const d = id.data;
            for (let i = 0; i < d.length; i += 4) {
              const mx = Math.max(d[i], d[i + 1], d[i + 2]);
              if (mx < 18) {
                d[i + 3] = 0;
              } else if (mx < 64) {
                d[i + 3] = Math.round(((mx - 18) / 46) * d[i + 3]);
              }
            }
            fctx.putImageData(id, 0, 0);
            return fc.toDataURL("image/png");
          });
        }
        fxFramesCache.set(url, frames);
        resolve(frames);
      } catch {
        fxFramesCache.set(url, []);
        resolve([]);
      }
    };
    img.onerror = () => {
      fxFramesCache.set(url, []);
      resolve([]);
    };
    img.src = url;
  });
  fxFramesCache.set(url, p);
  return p;
}

function getReadyFxFrames(url) {
  const v = fxFramesCache.get(url);
  return Array.isArray(v) ? v : null;
}

function preloadAllBattleEffects() {
  const urls = new Set([FEET_FX_MAP.absorption]);
  for (const u of units) {
    if (u.element && FEET_FX_MAP[u.element]) urls.add(FEET_FX_MAP[u.element]);
    if (u.element && ATK_FX_MAP[u.element]) urls.add(ATK_FX_MAP[u.element]);
    if (u.classId && CLASS_FX_MAP[u.classId]) urls.add(CLASS_FX_MAP[u.classId]);
  }
  for (const gid of (armyDraft.guardians || [])) {
    if (GUARDIAN_FX_MAP[gid]) urls.add(GUARDIAN_FX_MAP[gid]);
  }
  urls.forEach((u) => sliceEffectSheet(u));
}

function resolveEffectUrl(fallbackUrl, keyHint = "") {
  const sheets = Array.isArray(cfg?.spriteSheets) ? cfg.spriteSheets : [];
  if (sheets.length) {
    const key = String(keyHint || "").toLowerCase();
    const match = sheets.find((sh) => {
      if (!sh?.image || !String(sh.image).trim()) return false;
      const isUploaded = String(sh.image).startsWith("data:");
      if (!isUploaded) return false;
      const sid = String(sh.id || "").toLowerCase();
      const sname = String(sh.name || "").toLowerCase();
      const sel = String(sh.element || "").toLowerCase();
      if (key && (sid.includes(key) || sname.includes(key) || sel === key)) return true;
      return false;
    });
    if (match?.image) return match.image;
  }
  return fallbackUrl;
}

function spawnCutsceneFx(container, imgSrc, cls = "cs-fx-burst") {
  if (!container || !imgSrc) return;
  const resolvedSrc = resolveEffectUrl(imgSrc, String(imgSrc).split("/").pop()?.replace(/\.[^.]+$/, "") || "");
  sliceEffectSheet(resolvedSrc).then((frames) => {
    if (!container.isConnected) return;
    if (!frames || !frames.length) return;
    const img = document.createElement("img");
    img.className = cls;
    img.src = frames[0];
    img.alt = "";
    container.appendChild(img);
    let idx = 0;
    const stepMs = cls === "cs-fx-aura" ? 95 : 85;
    const iv = setInterval(() => {
      idx++;
      if (idx >= frames.length || !img.isConnected) {
        clearInterval(iv);
        img.remove();
        return;
      }
      img.src = frames[idx];
    }, stepMs);
  });
}

function getStandsList() {
  return enabled(cfg?.stands || []).map((s) => (s.id === "pe" ? { ...s, name: "ครูพละ" } : s));
}

const root = document.getElementById("app");
const ARMY_KEY = "tb-tactical-army-v1";
const PROFILE_KEY = "tb-tactical-profile-v1";

let cfg = null;
let profile = loadProfile();
const THAI_NICKNAMES = ["กอล์ฟ", "เบิร์ด", "ต้นกล้า", "ปาล์ม", "ฟลุ๊ค", "เจมส์", "นัท", "อาร์ม", "โอ๊ต", "แบงค์", "มิ้นท์", "ฟ้า", "แพรว", "บีม", "นนท์", "กาย", "เติ้ล", "บอส", "พีท", "ซัน"];
const randomThaiNick = () => THAI_NICKNAMES[Math.floor(Math.random() * THAI_NICKNAMES.length)];
let enemyLeaderName = `หัวหน้า${randomThaiNick()}`;
let playerName = (profile.name && profile.name !== "ผู้บัญชาการ") ? profile.name : randomThaiNick();
let pvpP2Name = "ผู้ท้าชิง (P2)";
let pvpBotMode = false;
let gameMode = "solo"; // "solo" | "pvp" | "boss"
let currentStage = null;
let selectedStageId = "";
let grid = null;
let gridRows = 5;
let gridCols = 8;
let stageQuad = DEFAULT_GRID_QUAD;
let stageMinScale = 0.62;
let stageMaxScale = 1.1;

let activeWeatherId = "rain";
let lastWeatherId = "";
let activeWeatherOpacity = 0.72;
let activeWeatherImage = "";
let activeWeatherModsEnabled = true;
let activeFlashlightNear = 155;
let activeFlashlightFar = 310;
let activeFlashlightDarkness = 0.88;

let turnNum = 1;
let turnSide = "player"; // "player" | "enemy"
let selectedCell = null;
let selectedUnitId = null; // Starts NULL so unit box stays hidden until a unit is clicked!
let actionMode = "move"; // "move" | "skill" | "item"
let activeBattleItem = null;
let battleBag = [];
let reachableMap = new Map();
let attackableKeys = new Set();
let attackApproachMap = new Map(); // enemyKey -> path (empty if already in range)
let previewPath = [];
let units = [];
let busy = false;
let animTimer = 0;

let armyDraft = loadArmy();

function loadProfile() {
  try {
    const raw = JSON.parse(localStorage.getItem(PROFILE_KEY) || "null");
    if (raw && typeof raw === "object") {
      raw.inventory ??= { juice: 2, snack: 2 };
      raw.loadout ??= ["juice", "snack"];
      raw.coins = Number.isFinite(raw.coins) ? raw.coins : 1200;
      raw.scores ??= { solo: 0, pvp: 0 };
      raw.wins ??= { solo: 0, pvp: 0 };
      return raw;
    }
  } catch {}
  return { name: "ผู้บัญชาการ", avatar: "", coins: 1200, inventory: { juice: 2, snack: 2 }, loadout: ["juice", "snack"], scores: { solo: 0, pvp: 0 }, wins: { solo: 0, pvp: 0 } };
}

function saveProfile() {
  profile.name = playerName;
  try { localStorage.setItem(PROFILE_KEY, JSON.stringify(profile)); } catch {}
  store.saveFirebasePlayer({
    username: playerName,
    avatar: profile.avatar || "",
    coins: profile.coins || 0,
    scores: profile.scores || { solo: 0, pvp: 0 },
    wins: profile.wins || { solo: 0, pvp: 0 },
  }).catch(() => {});
}

function loadLocalLeaderboard() {
  try {
    const raw = JSON.parse(localStorage.getItem(LEADERBOARD_KEY) || "null");
    if (Array.isArray(raw) && raw.length) return raw;
  } catch {}
  return [
    { username: "ประธานนักเรียน", avatar: "", scores: { solo: 950, pvp: 620 }, wins: { solo: 4, pvp: 3 } },
    { username: "หัวหน้าชมรมเคนโด้", avatar: "", scores: { solo: 780, pvp: 540 }, wins: { solo: 3, pvp: 2 } },
    { username: "อัจฉริยะห้องคิง", avatar: "", scores: { solo: 610, pvp: 410 }, wins: { solo: 2, pvp: 2 } },
  ];
}

function recordLeaderboardScore(modeKey, pts, didWin) {
  profile.scores ??= { solo: 0, pvp: 0 };
  profile.wins ??= { solo: 0, pvp: 0 };
  profile.scores[modeKey] = Number(profile.scores[modeKey] || 0) + pts;
  if (didWin) profile.wins[modeKey] = Number(profile.wins[modeKey] || 0) + 1;
  saveProfile();

  const list = loadLocalLeaderboard();
  const key = (playerName || "ผู้บัญชาการ").trim().toLowerCase();
  let entry = list.find((x) => String(x.username || "").trim().toLowerCase() === key);
  if (!entry) {
    entry = { username: playerName, avatar: profile.avatar || "", scores: { solo: 0, pvp: 0 }, wins: { solo: 0, pvp: 0 } };
    list.push(entry);
  }
  entry.username = playerName;
  if (profile.avatar) entry.avatar = profile.avatar;
  entry.scores ??= { solo: 0, pvp: 0 };
  entry.wins ??= { solo: 0, pvp: 0 };
  entry.scores[modeKey] = Math.max(Number(entry.scores[modeKey] || 0), Number(profile.scores[modeKey] || 0));
  if (didWin) entry.wins[modeKey] = Math.max(Number(entry.wins[modeKey] || 0), Number(profile.wins[modeKey] || 0));
  try { localStorage.setItem(LEADERBOARD_KEY, JSON.stringify(list)); } catch {}
}

async function getMergedLeaderboardRows() {
  let remote = [];
  let fbRows = [];
  try { remote = (await store.leaderboard()) || []; } catch {}
  try { fbRows = (await store.fetchFirebasePlayers()) || []; } catch {}
  const local = loadLocalLeaderboard();
  const mergedMap = new Map();
  for (const row of [...local, ...remote, ...fbRows]) {
    const k = String(row.username || "").trim().toLowerCase();
    if (!k) continue;
    const prev = mergedMap.get(k);
    if (!prev) {
      mergedMap.set(k, {
        username: row.username,
        avatar: row.avatar || "",
        scores: { solo: Number(row.scores?.solo || row.scores?.wave || 0), pvp: Number(row.scores?.pvp || 0) },
        wins: { solo: Number(row.wins?.solo || 0), pvp: Number(row.wins?.pvp || 0) },
      });
    } else {
      prev.scores.solo = Math.max(prev.scores.solo, Number(row.scores?.solo || row.scores?.wave || 0));
      prev.scores.pvp = Math.max(prev.scores.pvp, Number(row.scores?.pvp || 0));
      prev.wins.solo = Math.max(prev.wins.solo, Number(row.wins?.solo || 0));
      prev.wins.pvp = Math.max(prev.wins.pvp, Number(row.wins?.pvp || 0));
      if (!prev.avatar && row.avatar) prev.avatar = row.avatar;
    }
  }
  const curKey = (playerName || "ผู้บัญชาการ").trim().toLowerCase();
  if (!mergedMap.has(curKey)) {
    mergedMap.set(curKey, {
      username: playerName,
      avatar: profile.avatar || "",
      scores: { solo: Number(profile.scores?.solo || 0), pvp: Number(profile.scores?.pvp || 0) },
      wins: { solo: Number(profile.wins?.solo || 0), pvp: Number(profile.wins?.pvp || 0) },
    });
  }
  return { rows: [...mergedMap.values()], curKey };
}

function renderLeaderboardRowsHtml(allRows, curKey, activeTab) {
  const scoreOf = (r) => activeTab === "total" ? (r.scores.solo + r.scores.pvp) : Number(r.scores[activeTab] || 0);
  const winsOf = (r) => activeTab === "total" ? (r.wins.solo + r.wins.pvp) : Number(r.wins[activeTab] || 0);
  const sorted = [...allRows].sort((a, b) => scoreOf(b) - scoreOf(a));
  return sorted.map((r, idx) => {
    const medal = idx === 0 ? "🥇" : idx === 1 ? "🥈" : idx === 2 ? "🥉" : `#${idx + 1}`;
    const isMe = String(r.username || "").trim().toLowerCase() === curKey;
    return `
      <div style="display:flex;align-items:center;gap:8px;padding:6px 10px;border-radius:9px;background:${isMe ? "rgba(250,204,21,0.22)" : "rgba(15,23,42,0.82)"};border:1.5px solid ${isMe ? "#facc15" : "rgba(148,163,184,0.28)"};">
        <span style="width:28px;text-align:center;font-weight:900;font-size:14px;color:#fde047;">${medal}</span>
        <img src="${r.avatar ? esc(r.avatar) : "./assets/characters/player/tank-avatar.png"}" style="width:28px;height:28px;border-radius:7px;object-fit:contain;border:1.5px solid #94a3b8;background:#1e293b;" alt="">
        <div style="flex:1;min-width:0;text-align:left;">
          <div style="font-weight:800;font-size:12px;color:${isMe ? "#fde047" : "#f8fafc"};white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${esc(r.username)}${isMe ? " (คุณ)" : ""}</div>
          <div style="font-size:10px;color:#94a3b8;">ชนะ ${winsOf(r)} ครั้ง</div>
        </div>
        <strong style="font-size:13px;color:#4ade80;">${scoreOf(r).toLocaleString("en-US")}</strong>
      </div>
    `;
  }).join("");
}

async function openLeaderboardModal(defaultTab = "solo") {
  const vp = root.querySelector(".vp-16x9") || root;
  vp.querySelector("#tac-leaderboard-modal")?.remove();
  const { rows: allRows, curKey } = await getMergedLeaderboardRows();
  let activeTab = defaultTab;

  const bg = document.createElement("div");
  bg.className = "tac-confirm-bg";
  bg.id = "tac-leaderboard-modal";
  vp.appendChild(bg);
  bg.querySelectorAll("img[data-pet-thumb]").forEach((imgEl) => {
    const src = imgEl.getAttribute("src");
    if (!src || src.startsWith("data:")) return;
    const loader = new Image();
    loader.crossOrigin = "anonymous";
    loader.onload = () => {
      try {
        const cw = Math.floor(loader.naturalWidth / 8);
        const ch = Math.floor(loader.naturalHeight / 10);
        const cv = document.createElement("canvas");
        cv.width = cw; cv.height = ch;
        cv.getContext("2d").drawImage(loader, 0, 0, cw, ch, 0, 0, cw, ch);
        imgEl.src = cv.toDataURL("image/png");
      } catch {}
    };
    loader.src = src;
  });

  const renderBoard = () => {
    bg.innerHTML = `
      <div class="army-panel" style="width:min(92%,560px);max-height:86%;padding:16px 20px;" data-ui-win="popup">
        <div class="army-header">
          <div>
            <h2>🏆 ตารางอันดับ (Leaderboard)</h2>
            <small>${store.getFirebaseUrl() ? "🔥 เชื่อมต่อ Firebase แล้ว" : "💾 โหมดออฟไลน์ (Local)"}</small>
          </div>
          <button type="button" id="close-lb-btn" class="tac-confirm-btn cancel" style="width:92px;height:34px;font-size:13px;">ปิด</button>
        </div>
        <div style="display:flex;gap:8px;margin:6px 0 10px;">
          <button type="button" class="shop-tab ${activeTab === "solo" ? "active" : ""}" data-lb-tab="solo">⚔️ เล่นคนเดียว</button>
          <button type="button" class="shop-tab ${activeTab === "pvp" ? "active" : ""}" data-lb-tab="pvp">🆚 ประลอง PVP</button>
          <button type="button" class="shop-tab ${activeTab === "total" ? "active" : ""}" data-lb-tab="total">👑 คะแนนรวม</button>
        </div>
        <div style="flex:1;overflow-y:auto;display:flex;flex-direction:column;gap:6px;padding-right:4px;">
          ${renderLeaderboardRowsHtml(allRows, curKey, activeTab)}
        </div>
      </div>
    `;
    bg.querySelector("#close-lb-btn").onclick = () => bg.remove();
    bg.querySelectorAll("[data-lb-tab]").forEach((t) => {
      t.onclick = () => { activeTab = t.dataset.lbTab; renderBoard(); };
    });
  };
  renderBoard();
}

function loadArmy() {
  try {
    const raw = JSON.parse(localStorage.getItem(ARMY_KEY) || "null");
    if (raw && !Array.isArray(raw) && raw.classes) {
      return raw;
    }
  } catch {}
  return {
    classes: {
      tank: { count: 5, element: "earth" },
      archer: { count: 5, element: "wind" },
      mage: { count: 4, element: "fire" },
      fighter: { count: 6, element: "water" },
    },
    guardians: ["math", "science"],
  };
}

function saveArmy() {
  try { localStorage.setItem(ARMY_KEY, JSON.stringify(armyDraft)); } catch {}
}

const esc = (s) =>
  String(s ?? "").replace(
    /[&<>"']/g,
    (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c],
  );

const MAX_ARMY_TROOPS = 20;

const ELEMENTS = {
  "": { id: "", name: "ไร้ธาตุ", icon: "⚪", color: "#94a3b8", beats: "" },
  fire: { id: "fire", name: "ไฟ", icon: "🔥", color: "#ef4444", beats: "wind" },
  wind: { id: "wind", name: "ลม", icon: "🌪️", color: "#22c55e", beats: "earth" },
  earth: { id: "earth", name: "ดิน", icon: "🪨", color: "#eab308", beats: "water" },
  water: { id: "water", name: "น้ำ", icon: "💧", color: "#38bdf8", beats: "fire" },
  light: { id: "light", name: "แสง", icon: "☀️", color: "#fde047", beats: "dark" },
  dark: { id: "dark", name: "มืด", icon: "🌑", color: "#a855f7", beats: "light" },
};

function getElementalMultiplier(atkEl, defEl) {
  if (!atkEl || !defEl) return { mult: 1, tag: "neutral", label: "" };
  const a = ELEMENTS[atkEl];
  const d = ELEMENTS[defEl];
  if (!a || !d) return { mult: 1, tag: "neutral", label: "" };
  if (a.beats === defEl) {
    return { mult: 1.3, tag: "adv", label: `${a.icon} ${a.name} ชนะทาง ${d.icon} ${d.name} (+30% ดาเมจ)` };
  }
  if (d.beats === atkEl) {
    return { mult: 0.8, tag: "dis", label: `${a.icon} ${a.name} แพ้ทาง ${d.icon} ${d.name} (-20% ดาเมจ)` };
  }
  return { mult: 1, tag: "neutral", label: `${a.icon} ${a.name} vs ${d.icon} ${d.name} (ปกติ)` };
}

const PREFIX_TO_LOOK_ID = { tank: "junior-boy", acher: "junior-girl", fighter: "senior-boy", mage: "senior-girl" };
function getCustomLookOverride(prefix) {
  const lookId = PREFIX_TO_LOOK_ID[prefix];
  if (!lookId) return null;
  const lk = (cfg?.looks || []).find((x) => x.id === lookId);
  if (!lk?.sprite) return null;
  const s = String(lk.sprite);
  if (/junior-boy-custom\.png/i.test(s)) return null;
  const isDefault = s.includes(`/assets/characters/player/${prefix}%20idle.png`) || s.includes(`/assets/characters/player/${prefix} idle.png`);
  return !isDefault ? lk : null;
}

function playerPoseUrl(prefix, pose) {
  const custom = getCustomLookOverride(prefix);
  if (custom?.sprite) return custom.sprite;
  return `./assets/characters/player/${encodeURIComponent(`${prefix} ${pose}.png`)}`;
}
function monsterPoseUrl(prefix, pose) {
  return `./assets/monsters/${encodeURIComponent(`${prefix} ${pose}.png`)}`;
}
const PLAYER_8X10_SHEETS = {
  tank: "./assets/characters/player/sheets/tank-sheet-8x10.png",
  acher: "./assets/characters/player/sheets/archer-sheet-8x10.png",
  mage: "./assets/characters/player/sheets/mage-sheet-8x10.png",
  fighter: "./assets/characters/player/sheets/fighter-sheet-8x10.png",
};
const MON1_SHEETS = {
  tank: "./assets/monsters/sheets-8x10/mob-mohawk.png",
  archer: "./assets/monsters/sheets-8x10/mob-ponytail-girl.png",
  mage: "./assets/monsters/sheets-8x10/mob-green-jacket.png",
  fighter: "./assets/monsters/sheets-8x10/mob-muaythai.png",
  eg0: "./assets/monsters/sheets-8x10/mob-red-jacket.png",
  eg1: "./assets/monsters/sheets-8x10/mob-purple-vest.png",
};

const CORE_CLASSES = [
  {
    id: "tank",
    name: "นักรบ (ม.ต้น ชาย)",
    enemyName: "มอนสเตอร์นักรบ",
    moveType: "ground",
    roleLabel: "🛡️ นักรบ",
    moveRange: 3,
    atkRange: 1,
    hpPerTroop: 26,
    baseAtk: 28,
    skillName: "ตั้งโล่ยั่วยุ",
    playerPrefix: "tank",
    playerDir: "math",
    enemyDir: "mob-01",
  },
  {
    id: "archer",
    name: "ธนู (ม.ต้น หญิง)",
    enemyName: "มอนสเตอร์ธนู",
    moveType: "ranged",
    roleLabel: "🏹 ธนู",
    moveRange: 3,
    atkRange: 3,
    hpPerTroop: 18,
    baseAtk: 34,
    skillName: "ศรเจาะเกราะ",
    playerPrefix: "acher",
    playerDir: "science",
    enemyDir: "mob-02",
  },
  {
    id: "mage",
    name: "นักเวท (ม.ปลาย หญิง)",
    enemyName: "มอนสเตอร์นักเวท",
    moveType: "ranged",
    roleLabel: "🔮 นักเวท",
    moveRange: 3,
    atkRange: 2,
    hpPerTroop: 17,
    baseAtk: 38,
    skillName: "เวทธาตุทะลุเกราะ",
    playerPrefix: "mage",
    playerDir: "art",
    enemyDir: "mini",
  },
  {
    id: "fighter",
    name: "นักสู้ (ม.ปลาย ชาย)",
    enemyName: "มอนสเตอร์นักสู้",
    moveType: "ground",
    roleLabel: "⚔️ นักสู้",
    moveRange: 4,
    atkRange: 1,
    hpPerTroop: 22,
    baseAtk: 42,
    skillName: "พุ่งคอมโบ",
    playerPrefix: "fighter",
    playerDir: "pe",
    enemyDir: "mob-01",
  },
];

/* ========================= FULLSCREEN HELPER ========================= */
function tryEnterFullscreen() {
  const isGH = typeof location !== "undefined" && /github\.io$/i.test(location.hostname);
  const isTouch = typeof window !== "undefined" && window.matchMedia?.("(pointer: coarse)").matches;
  if (!isGH && !isTouch) return;
  try {
    if (!document.fullscreenElement && document.documentElement.requestFullscreen) {
      document.documentElement.requestFullscreen().catch(() => {});
    }
    if (screen.orientation?.lock) {
      screen.orientation.lock("landscape").catch(() => {});
    }
  } catch {}
}

/* ========================= STEP 1: LOGIN ========================= */
function renderLogin() {
  clearInterval(animTimer);
  const defaultAvatar = "./assets/characters/player/tank-avatar.png";
  const isCustomAvatar = Boolean(profile.avatar && profile.avatar.startsWith("data:"));
  let lbTab = "solo";
  const fbConnected = Boolean(store.getFirebaseUrl());
  const customLogo = cfg?.settings?.gameLogo || "./assets/branding/game-logo.png";
  const showLogo = cfg?.settings?.showLogo !== false && Boolean(customLogo);
  root.innerHTML = `
    <div class="vp-outer">
      <div class="vp-16x9">
        <img class="tac-stage-bg" src="./assets/stages/001.jpeg" alt="" onerror="this.src='./assets/stages/001.jpeg'">
        ${verBadgeHtml()}
        <button type="button" id="btn-toggle-fs" class="login-fs-btn" title="เต็มหน้าจอ" aria-label="เต็มหน้าจอ">⛶</button>
        <a href="admin.html" class="login-gear" data-ui-btn="btnDashboard" title="Admin Studio" aria-label="Admin Studio">⚙</a>
        <div class="login-overlay">
          ${showLogo ? `
            <div class="login-logo-wrap">
              <img class="login-logo-img" src="${esc(customLogo)}" alt="Logo">
            </div>
          ` : `
            <div class="login-title-banner" role="heading" aria-level="1">
              <span class="login-title-text">นักสู้โรงเรียนเดียวแทกติก</span>
            </div>
          `}
          <div class="login-split" style="${showLogo ? "max-height:76%;" : "max-height:80%;"}">
            <form class="login-box" id="tb-login-form" data-ui-win="login">
              <div class="login-card-inner">
                <div class="login-avatar-row">
                  <img class="login-avatar-preview" id="login-avatar-preview" src="${isCustomAvatar ? esc(profile.avatar) : esc(defaultAvatar)}" style="object-fit:contain;" alt="Avatar">
                  <label class="login-upload-lbl ui13-btn ui13-upload" style="width:168px;height:46px;display:inline-flex;align-items:center;justify-content:center;" title="อัปโหลดรูปโปรไฟล์">อัปโหลดรูปภาพ
                    <input type="file" id="login-avatar-input" accept="image/*" hidden>
                  </label>
                </div>
                <input id="tb-player-name" maxlength="24" value="${esc(playerName)}" placeholder="ชื่อเล่น (เว้นว่าง = ผู้เยี่ยมชม Guest)">
                <input id="tb-player-pass" type="password" maxlength="32" value="${esc(profile.pass || "")}" placeholder="รหัสผ่าน (ไม่บังคับ — เพื่อใช้ไอดีเดิม)" style="margin-top:4px;font-size:12px;">
                <div class="mode-pick-row">
                  <button type="button" class="login-play-btn ui13-btn ui13-play" style="height:46px;flex:1;" data-pick-mode="solo" data-ui-btn="btnPlayGame" title="เข้าเล่นเกม">เข้าเล่นเกม</button>
                  <button type="button" class="mode-pick-btn ui13-btn ui13-pvpbattle" style="height:46px;flex:1;" data-pick-mode="pvp" title="ประลอง PVP">ประลอง PVP</button>
                </div>
              </div>
            </form>
            <section class="login-leaderboard" id="login-leaderboard-panel" aria-label="Leaderboard">
              <div class="login-lb-head">
                <h2>🏆 ตารางอันดับ</h2>
                <span style="font-size:10px;font-weight:800;color:${fbConnected ? "#4ade80" : "#cbd5e1"};">${fbConnected ? "🔥 Firebase" : "💾 Local"}</span>
              </div>
              <div class="login-lb-tabs">
                <button type="button" class="shop-tab ui13-btn ui13-solo active" style="flex:1;height:36px;" data-inline-lb="solo" title="โซโล่">โซโล่</button>
                <button type="button" class="shop-tab ui13-btn ui13-pvp" style="flex:1;height:36px;" data-inline-lb="pvp" title="PVP">PVP</button>
                <button type="button" class="shop-tab ui13-btn ui13-all" style="flex:1;height:36px;" data-inline-lb="total" title="รวม">รวม</button>
              </div>
              <div class="login-lb-list" id="login-lb-list">กำลังโหลด...</div>
            </section>
          </div>
        </div>
      </div>
    </div>
  `;
  applyGlobalUiTheme(cfg?.uiConfig);
  applyScreenUiConfig(root, "login", cfg);
  hydrateSlicedImages(root, cfg);

  root.querySelector("#btn-toggle-fs")?.addEventListener("click", () => {
    try {
      if (!document.fullscreenElement) {
        document.documentElement.requestFullscreen?.().catch(() => {});
        screen.orientation?.lock?.("landscape").catch(() => {});
      } else {
        document.exitFullscreen?.().catch(() => {});
      }
    } catch {}
  });

  const refreshInlineLb = async () => {
    const listEl = root.querySelector("#login-lb-list");
    if (!listEl) return;
    const { rows, curKey } = await getMergedLeaderboardRows();
    listEl.innerHTML = renderLeaderboardRowsHtml(rows, curKey, lbTab);
  };
  refreshInlineLb();
  root.querySelectorAll("[data-inline-lb]").forEach((btn) => {
    btn.onclick = () => {
      lbTab = btn.dataset.inlineLb;
      root.querySelectorAll("[data-inline-lb]").forEach((b) => b.classList.toggle("active", b === btn));
      refreshInlineLb();
    };
  });

  root.querySelectorAll("[data-pick-mode]").forEach((btn) => {
    btn.onclick = () => {
      tryEnterFullscreen();
      gameMode = btn.dataset.pickMode;
      const rawName = root.querySelector("#tb-player-name")?.value.trim() || "";
      const rawPass = root.querySelector("#tb-player-pass")?.value.trim() || "";
      playerName = rawName || `Guest-${randomThaiNick()}`;
      profile.pass = rawPass;
      profile.isGuest = !rawName && !rawPass;
      saveProfile();
      renderArmySetup();
    };
  });

  root.querySelector("#login-avatar-input").onchange = (ev) => {
    const f = ev.target.files?.[0];
    if (!f) return;
    const fr = new FileReader();
    fr.onload = () => {
      profile.avatar = String(fr.result || "");
      saveProfile();
      const prev = root.querySelector("#login-avatar-preview");
      if (prev) prev.src = profile.avatar;
    };
    fr.readAsDataURL(f);
  };

  root.querySelector("#tb-login-form").onsubmit = (ev) => {
    ev.preventDefault();
    playerName = root.querySelector("#tb-player-name").value.trim() || "ผู้บัญชาการ";
    saveProfile();
    renderArmySetup();
  };
}

function standPreviewImg(stands, standId) {
  const st = stands.find((s) => s.id === standId);
  if (st?.portrait && !/\/teachers\/[a-z]+\.png$/i.test(st.portrait)) return st.portrait;
  if (st?.sprite && !/\/teachers\/[a-z]+\.png$/i.test(st.sprite)) return st.sprite;
  const kruMap = { career: "vines", agriculture: "vines", art: "art", computer: "computer", language: "language", math: "math", pe: "Sport", science: "science", social: "social", thai: "thai" };
  const dir = kruMap[standId] || standId || "math";
  return `./assets/teachers/Kru/${dir}/1.png`;
}

/* =================== SCREEN 2: ARMY SETUP & GUARDIANS =================== */
function getTotalTroops() {
  return CORE_CLASSES.reduce((sum, cls) => sum + Number(armyDraft.classes?.[cls.id]?.count || 0), 0);
}

function renderArmySetup() {
  clearInterval(animTimer);
  const stages = enabled(cfg.stages || []);
  if (!selectedStageId && stages.length) selectedStageId = stages[0].id;
  const stands = enabled(cfg.stands || []);
  armyDraft.classes ??= { tank: { count: 5, element: "earth" }, archer: { count: 5, element: "wind" }, mage: { count: 4, element: "fire" }, fighter: { count: 6, element: "water" } };
  armyDraft.guardians ??= [];
  const totalTroops = getTotalTroops();
  const elKeys = Object.keys(ELEMENTS).filter((k) => k);

  root.innerHTML = `
    <div class="vp-outer">
      <div class="vp-16x9">
        <img class="tac-stage-bg" src="./assets/stages/001.jpeg" alt="" onerror="this.src='./assets/stages/001.jpeg'">
        <div class="army-overlay">
          <section class="army-panel" data-ui-win="lobby">
            <div class="army-head">
              <div style="display:flex;align-items:center;gap:8px;">
                <h2 style="margin:0;color:#fde68a;font-size:14px;">🎖️ จัดทัพ 4 อาชีพหลัก (${esc(playerName)})</h2>
                <small style="color:#94a3b8;font-size:11px;">รวมไม่เกิน 20 ตัว</small>
              </div>
              <div style="display:flex;align-items:center;gap:6px;">
                <span class="army-quota-pill ${totalTroops >= MAX_ARMY_TROOPS ? "full" : ""}" id="army-quota-pill">
                  กำลังพล: <b id="army-quota-val">${totalTroops}</b> / ${MAX_ARMY_TROOPS}
                </span>
                <button type="button" id="army-back-login" class="ui13-btn ui20-back" style="width:96px;height:36px;" title="กลับล็อกอิน">กลับ</button>
              </div>
            </div>

            <div class="army-body">
              <div class="army-grid">
                ${CORE_CLASSES.map((cls) => {
                  const slot = armyDraft.classes[cls.id] || { count: 0, element: "" };
                  const count = Number(slot.count || 0);
                  const elObj = ELEMENTS[slot.element || ""] || ELEMENTS[""];
                  const clsCfg = (cfg.classes || []).find((c) => c.id === cls.id);
                  const previewUrl = clsCfg?.portrait || clsCfg?.sprite || playerPoseUrl(cls.playerPrefix, "idle");
                  return `
                    <div class="army-slot ${count <= 0 ? "off" : ""}" data-cls-id="${cls.id}">
                      <div class="army-preview-col">
                        <div class="army-preview-box">
                          <img class="army-preview-img" src="${BLANK_PX}" data-slice-src="${esc(previewUrl)}" alt="">
                        </div>
                        <div style="font-size:10px;font-weight:800;color:${elObj.color};">${elObj.icon} ${elObj.name}</div>
                        <div class="army-stat-line" style="font-size:9.5px;line-height:1.2;">เดิน ${cls.moveRange} · ตี ${cls.atkRange}<br>HP ${cls.hpPerTroop} · ATK ${cls.baseAtk}</div>
                      </div>
                      <div class="army-fields" style="display:flex;flex-direction:column;gap:4px;">
                        <div style="display:flex;justify-content:space-between;align-items:center;gap:4px;">
                          <b style="color:#fde68a;font-size:12px;">${esc(cls.name)}</b>
                          <small style="color:#7dd3fc;font-size:10px;">✦ ${esc(cls.skillName)}</small>
                        </div>
                        <div class="army-slider-row">
                          <button type="button" class="army-step-btn" data-step-cls="${cls.id}" data-delta="-1">−</button>
                          <span class="army-qty-box">${count}</span>
                          <button type="button" class="army-step-btn" data-step-cls="${cls.id}" data-delta="1">+</button>
                          <small style="color:#94a3b8;font-size:10.5px;">ตัว</small>
                        </div>
                        <div class="army-el-toggles">
                          ${elKeys.map((k) => {
                            const e = ELEMENTS[k];
                            const active = (slot.element || "") === k;
                            return `<button type="button" class="army-el-btn ${active ? "active" : ""}" data-el-toggle="${cls.id}" data-el-val="${k}">${e.icon} ${e.name}</button>`;
                          }).join("")}
                        </div>
                      </div>
                    </div>
                  `;
                }).join("")}
              </div>
            </div>

            <div class="army-foot" style="justify-content:center;gap:18px;position:relative;">
              <small style="color:#fef3c7;font-size:12.5px;font-weight:900;background:rgba(15,23,42,0.82);padding:4px 14px;border-radius:999px;border:1px solid rgba(250,204,21,0.5);">กำลังพลที่เลือก ${totalTroops}/${MAX_ARMY_TROOPS} ตัว</small>
              <button type="button" id="btn-to-guardians" class="ui13-btn ui13-next" style="width:126px;height:44px;" title="ถัดไป: เลือกผู้พิทักษ์">ถัดไป</button>
            </div>
          </section>
        </div>
      </div>
    </div>
  `;

  applyGlobalUiTheme(cfg?.uiConfig);
  applyScreenUiConfig(root, "lobby", cfg);
  hydrateSlicedImages(root, cfg);

  const setClassCount = (clsId, nextVal) => {
    const cur = Number(armyDraft.classes[clsId]?.count || 0);
    const others = getTotalTroops() - cur;
    const clamped = Math.max(0, Math.min(MAX_ARMY_TROOPS - others, nextVal));
    armyDraft.classes[clsId].count = clamped;
    saveArmy();
    renderArmySetup();
  };

  root.querySelectorAll("[data-step-cls]").forEach((btn) => {
    btn.onclick = () => {
      const id = btn.dataset.stepCls;
      setClassCount(id, Number(armyDraft.classes[id]?.count || 0) + Number(btn.dataset.delta || 0));
    };
  });
  root.querySelectorAll("[data-el-toggle]").forEach((btn) => {
    btn.onclick = () => {
      const id = btn.dataset.elToggle;
      const val = btn.dataset.elVal;
      armyDraft.classes[id].element = armyDraft.classes[id].element === val ? "" : val;
      saveArmy();
      renderArmySetup();
    };
  });

  root.querySelector("#army-back-login").onclick = () => renderLogin();
  root.querySelector("#btn-to-guardians").onclick = () => {
    if (getTotalTroops() <= 0) {
      armyDraft.classes.tank.count = 5;
      saveArmy();
    }
    renderGuardianSelect();
  };
}

/* =================== STEP 3: GUARDIAN SELECT (MAX 2) =================== */
function renderGuardianSelect() {
  clearInterval(animTimer);
  const stands = getStandsList();
  armyDraft.guardians ??= [];

  root.innerHTML = `
    <div class="vp-outer">
      <div class="vp-16x9">
        <img class="tac-stage-bg" src="./assets/stages/001.jpeg" alt="" onerror="this.src='./assets/stages/001.jpeg'">
        <div class="army-overlay">
          <section class="army-panel" data-ui-win="lobby">
            <div class="army-head">
              <div style="display:flex;align-items:center;gap:8px;">
                <h2 style="margin:0;color:#fde68a;font-size:14px;">🛡️ เลือกครูผู้พิทักษ์ (สูงสุด 2 คน)</h2>
                <small style="color:#94a3b8;font-size:11px;">ไม่นับรวมโควตา 20 ตัว</small>
              </div>
              <div style="display:flex;align-items:center;gap:6px;">
                <span class="army-quota-pill">เลือกแล้ว <b>${armyDraft.guardians.length}</b> / 2 คน</span>
                <button type="button" id="guard-back-army" class="ui13-btn ui20-back" style="width:96px;height:36px;" title="กลับจัดทัพ">กลับ</button>
              </div>
            </div>

            <div class="army-body">
              <div class="guardian-grid" style="grid-template-columns:repeat(4,1fr);gap:6px;">
                ${stands.slice(0, 8).map((st) => {
                  const isPicked = armyDraft.guardians.includes(st.id);
                  const img = standPreviewImg(stands, st.id);
                  return `
                    <div class="guardian-card ${isPicked ? "selected" : ""}" data-guard-id="${esc(st.id)}" style="padding:5px;">
                      <img src="${BLANK_PX}" data-slice-src="${esc(img)}" alt="" style="width:46px;height:46px;">
                      <b style="color:#f8fafc;font-size:11px;">${esc(st.name)}</b>
                      <small style="color:#7dd3fc;font-size:9.5px;">✦ ${esc(st.skill || "ผู้พิทักษ์")}</small>
                    </div>
                  `;
                }).join("")}
              </div>
            </div>

            <div class="army-foot" style="justify-content:center;gap:18px;">
              <small style="color:#fef3c7;font-size:12px;font-weight:900;background:rgba(15,23,42,0.82);padding:4px 14px;border-radius:999px;border:1px solid rgba(250,204,21,0.5);">กำลังพล ${getTotalTroops()}/${MAX_ARMY_TROOPS} ตัว · ผู้พิทักษ์ ${armyDraft.guardians.length}/2 คน</small>
              <button type="button" id="btn-to-shop" class="ui13-btn ui13-next" style="width:126px;height:44px;" title="ถัดไป: เลือกไอเทม">ถัดไป</button>
            </div>
          </section>
        </div>
      </div>
    </div>
  `;

  applyGlobalUiTheme(cfg?.uiConfig);
  applyScreenUiConfig(root, "lobby", cfg);
  hydrateSlicedImages(root, cfg);

  root.querySelectorAll("[data-guard-id]").forEach((card) => {
    card.onclick = () => {
      const gid = card.dataset.guardId;
      const idx = armyDraft.guardians.indexOf(gid);
      if (idx >= 0) armyDraft.guardians.splice(idx, 1);
      else if (armyDraft.guardians.length < 2) armyDraft.guardians.push(gid);
      else {
        armyDraft.guardians.shift();
        armyDraft.guardians.push(gid);
      }
      saveArmy();
      renderGuardianSelect();
    };
  });
  root.querySelector("#guard-back-army").onclick = renderArmySetup;
  root.querySelector("#btn-to-shop").onclick = renderItemShop;
}

/* =================== STEP 4: CO-OP SHOP (ITEMS / STONES / PETS) =================== */
const COOP_ITEMS = [
  { id: "medal", name: "เหรียญกล้าหาญ", kind: "buff", effect: "atk", power: 15, price: 120, desc: "เสริมพลังโจมตี +15", image: "./assets/items/medal.png" },
  { id: "school-badge", name: "เข็มกลัดเกียรติยศ", kind: "buff", effect: "def", power: 2, price: 120, desc: "เสริมพลังป้องกัน +2", image: "./assets/items/school-badge.png" },
  { id: "school-stamp", name: "ตราประทับกันธาตุ", kind: "buff", effect: "ward", power: 25, price: 150, desc: "ลดดาเมจธาตุ 25%", image: "./assets/items/school-stamp.png" },
  { id: "school-book", name: "ตำราเรียนลับ", kind: "buff", effect: "sp", power: 30, price: 100, desc: "ฟื้นฟู SP +30", image: "./assets/items/school-book.png" },
  { id: "energy-drink", name: "เครื่องดื่มชูกำลัง", kind: "battle", effect: "heal", power: 55, price: 80, desc: "ฟื้นฟู HP +55", image: "./assets/items/energy-drink.png" },
  { id: "school-milk", name: "นมโรงเรียน", kind: "battle", effect: "cleanse", power: 40, price: 70, desc: "ฟื้นฟู HP +40 & ล้างสถานะ", image: "./assets/items/school-milk.png" },
  { id: "ice-pop", name: "ไอติมแท่ง", kind: "battle", effect: "heal", power: 35, price: 65, desc: "ฟื้นฟู HP +35", image: "./assets/items/ice-pop.png" },
  { id: "brick", name: "ก้อนอิฐ", kind: "battle", effect: "dmg", power: 45, price: 90, desc: "ปาใส่ศัตรู 45 ดาเมจ", image: "./assets/items/brick.png" },
  { id: "water-balloon", name: "ลูกโป่งน้ำ", kind: "battle", effect: "dmg", power: 35, price: 75, desc: "ปาใส่ศัตรู 35 ดาเมจ", image: "./assets/items/water-balloon.png" },
];

const STONE_TIERS = [
  { tier: 0, name: "เศษมณีกากๆ", price: 60, atk: 2, hp: 5 },
  { tier: 1, name: "มณีธรรมดา", price: 140, atk: 6, hp: 15 },
  { tier: 2, name: "มณีหายาก", price: 260, atk: 12, hp: 30 },
  { tier: 3, name: "มณีชั้นเลิศ", price: 450, atk: 20, hp: 50 },
];

const PET_CATALOG = [
  { id: "dog", name: "เจ้าตูบผู้พิทักษ์", price: 180, mode: "atk", power: 22, heal: 10, desc: "กัดซ้ำ +22 ดาเมจ & ฮีล +10", image: "./assets/pets/dog.png" },
  { id: "cat", name: "เหมียวนินจา", price: 220, mode: "atk", power: 28, heal: 0, desc: "ข่วนไว +28 ดาเมจ", image: "./assets/pets/cat.png" },
  { id: "bird", name: "นกน้อยสอดแนม", price: 200, mode: "sp", power: 18, sp: 25, desc: "โฉบ +18 ดาเมจ & SP +25", image: "./assets/pets/bird.png" },
  { id: "rabbit", name: "กระต่ายสายฟ้า", price: 240, mode: "heal", power: 35, desc: "ฟื้นฟู HP +35 ทั้งทีม", image: "./assets/pets/rabbit.png" },
  { id: "turtle", name: "เต่าเกราะเหล็ก", price: 210, mode: "shield", power: 30, desc: "เพิ่มเกราะลดดาเมจ 30%", image: "./assets/pets/turtle.png" },
  { id: "monkey", name: "จ๋อจอมป่วน", price: 230, mode: "weaken", power: 24, desc: "ปา 24 ดาเมจ & ลด ATK ศัตรู", image: "./assets/pets/monkey.png" },
];

let shopTab = "items"; // "items" | "stones" | "pets"
let shopStoneTargetCls = "tank";

function stoneImgUrl(elKey, tier) {
  const el = ["fire", "wind", "earth", "water", "light", "dark"].includes(elKey) ? elKey : "neutral";
  if (el === "neutral") return `./assets/stones/neutral-${tier === 1 ? 0 : tier}.png`;
  return `./assets/stones/stone-${el}-${tier}.png`;
}

function renderItemShop() {
  clearInterval(animTimer);
  profile.inventory ??= {};
  profile.loadout = (profile.loadout || []).slice(0, 5);
  profile.pets ??= ["dog"];
  profile.equippedPet ??= profile.pets[0] || "dog";
  profile.moneyLv = Math.max(1, Math.min(99, Number(profile.moneyLv || 1)));
  profile.petLevels ??= {};
  profile.itemLevels ??= {};
  const moneyUpCost = 40 + profile.moneyLv * 10;
  const targetClsSlot = armyDraft.classes?.[shopStoneTargetCls] || { element: "fire", stoneTier: -1 };
  const targetEl = targetClsSlot.element || "fire";

  root.innerHTML = `
    <div class="vp-outer">
      <div class="vp-16x9">
        <img class="tac-stage-bg" src="./assets/stages/001.jpeg" alt="" onerror="this.src='./assets/stages/001.jpeg'">
        <div class="army-overlay">
          <section class="army-panel" data-ui-win="shop">
            <div class="army-head">
              <div>
                <h2 style="margin:0;color:#fde68a;font-size:15px;">🛒 สหกรณ์โรงเรียน (${esc(playerName)})</h2>
                <small style="color:#94a3b8;font-size:10.5px;">เลือกซื้อไอเทม (พกได้ 5 ชิ้น), หินธาตุติดตัวละคร และสัตว์เลี้ยงช่วยสู้</small>
              </div>
              <div style="display:flex;align-items:center;gap:6px;">
                <span style="display:inline-flex;align-items:center;justify-content:center;min-width:92px;height:30px;padding:0 12px 0 26px;background:url('./assets/ui/frames/pill-money.png') center / 100% 100% no-repeat;font-weight:900;font-size:12px;color:#fef3c7;text-shadow:0 1px 2px #000;">${profile.coins}</span>
                <button type="button" id="btn-up-money" class="stage-pill" style="padding:3px 9px;font-size:10.5px;background:#b45309;color:#fff;border-color:#fde047;" ${profile.moneyLv >= 99 || profile.coins < moneyUpCost ? "disabled" : ""}>🔨 ตีบวก Money Lv.${profile.moneyLv}/99 (${moneyUpCost}💰)</button>
                <button type="button" id="shop-back-army" class="ui13-btn ui20-back" style="width:96px;height:36px;" title="กลับ">กลับ</button>
              </div>
            </div>

            <div class="army-body">
              <div class="shop-tabs">
                <button type="button" class="ui13-btn ui13-item ${shopTab === "items" ? "active" : ""}" style="width:124px;height:42px;" data-shop-tab="items" title="ไอเทม (${profile.loadout.length}/5)">ไอเทม</button>
                <button type="button" class="ui13-btn ui20-stone ${shopTab === "stones" ? "active" : ""}" style="width:124px;height:42px;" data-shop-tab="stones" title="หินธาตุ">หินธาตุ</button>
                <button type="button" class="ui13-btn ui13-pet ${shopTab === "pets" ? "active" : ""}" style="width:124px;height:42px;" data-shop-tab="pets" title="สัตว์เลี้ยง">สัตว์เลี้ยง</button>
              </div>

              ${shopTab === "items" ? `
                <div class="shop-grid">
                  ${COOP_ITEMS.map((it) => {
                    const qty = Number(profile.inventory[it.id] || 0);
                    const inBag = profile.loadout.includes(it.id);
                    const iLv = Math.max(1, Math.min(99, Number(profile.itemLevels[it.id] || 1)));
                    const upCost = 35 + iLv * 12;
                    return `
                      <div class="shop-card ${inBag ? "equipped" : ""}">
                        <img src="${esc(it.image)}" alt="" onerror="this.src='./assets/items/energy-drink.png'">
                        <b style="color:#fde68a;font-size:11px;">${esc(it.name)} ${qty > 0 ? `(Lv.${iLv})` : ""}</b>
                        <small style="color:#7dd3fc;font-size:9.5px;">${it.kind === "buff" ? "✨เสริมพลัง" : "⚔️ต่อสู้"} · ${esc(it.desc)}${iLv > 1 ? ` (+${(iLv - 1) * 5})` : ""}</small>
                        <small style="color:#cbd5e1;font-size:10px;">${qty > 0 ? `ตีบวก ${upCost} 💰` : `${it.price} 💰`} · คลัง: <b style="color:#4ade80;">${qty}</b></small>
                        <div style="display:flex;gap:4px;width:100%;margin-top:3px;">
                          ${qty > 0
                            ? `<button type="button" class="stage-pill" style="flex:1;padding:3px;font-size:10px;background:#b45309;color:#fff;border-color:#fde047;" data-up-item="${esc(it.id)}" data-cost="${upCost}" ${iLv >= 99 || profile.coins < upCost ? "disabled" : ""}>🔨 ตีบวก</button>`
                            : `<button type="button" class="stage-pill" style="flex:1;padding:3px;font-size:10.5px;" data-buy-item="${esc(it.id)}" data-price="${it.price}" ${profile.coins < it.price ? "disabled" : ""}>ซื้อ</button>`
                          }
                          <button type="button" class="stage-pill ${inBag ? "selected" : ""}" style="flex:1;padding:3px;font-size:10.5px;" data-toggle-bag="${esc(it.id)}" ${qty <= 0 ? "disabled" : ""}>${inBag ? "✅ พก" : "พก"}</button>
                        </div>
                      </div>
                    `;
                  }).join("")}
                </div>
              ` : shopTab === "stones" ? `
                <div style="display:flex;gap:5px;flex-wrap:wrap;margin-bottom:8px;">
                  ${CORE_CLASSES.map((c) => {
                    const st = armyDraft.classes?.[c.id]?.stoneTier;
                    const tierLbl = st >= 0 ? STONE_TIERS[st]?.name : "ยังไม่ติดหิน";
                    return `<button type="button" class="shop-tab-btn ${shopStoneTargetCls === c.id ? "active" : ""}" data-stone-cls="${c.id}">${esc(c.roleLabel)} (${tierLbl})</button>`;
                  }).join("")}
                </div>
                <div class="shop-grid">
                  ${STONE_TIERS.map((st) => {
                    const img = stoneImgUrl(targetEl, st.tier);
                    const equipped = targetClsSlot.stoneTier === st.tier;
                    return `
                      <div class="shop-card ${equipped ? "equipped" : ""}">
                        <img src="${esc(img)}" alt="">
                        <b style="color:#fde68a;font-size:12px;">${esc(st.name)}</b>
                        <small style="color:#7dd3fc;font-size:10px;">ATK +${st.atk} · HP +${st.hp}</small>
                        <small style="color:#94a3b8;font-size:10px;">ราคา ${st.price} 💰</small>
                        <button type="button" class="stage-pill ${equipped ? "selected" : ""}" style="width:100%;padding:4px;margin-top:4px;font-size:11px;" data-buy-stone="${st.tier}" ${profile.coins < st.price || equipped ? "disabled" : ""}>
                          ${equipped ? "✅ ติดตัวละครแล้ว" : "ซื้อติดตัวละคร"}
                        </button>
                      </div>
                    `;
                  }).join("")}
                </div>
              ` : `
                <div class="shop-grid">
                  ${PET_CATALOG.map((p) => {
                    const owned = profile.pets.includes(p.id);
                    const eq = profile.equippedPet === p.id;
                    const pLv = Math.max(1, Math.min(99, Number(profile.petLevels[p.id] || 1)));
                    const pUpCost = 50 + pLv * 15;
                    return `
                      <div class="shop-card ${eq ? "equipped" : ""}">
                        <img src="${esc(p.image)}" alt="" data-pet-thumb="1" style="width:64px;height:64px;object-fit:cover;object-position:0 0;border-radius:8px;">
                        <b style="color:#fde68a;font-size:11.5px;">${esc(p.name)} (Lv.${pLv}/99)</b>
                        <small style="color:#7dd3fc;font-size:9.5px;">${esc(p.desc)}${pLv > 1 ? ` (+${(pLv - 1) * 4})` : ""}</small>
                        <small style="color:#94a3b8;font-size:10px;">${owned ? `ตีบวก ${pUpCost} 💰` : `ราคา ${p.price} 💰`}</small>
                        <div style="display:flex;gap:4px;width:100%;margin-top:4px;">
                          <button type="button" class="stage-pill ${eq ? "selected" : ""}" style="flex:1;padding:4px;font-size:10.5px;" data-pet-act="${p.id}" ${!owned && profile.coins < p.price ? "disabled" : ""}>
                            ${eq ? "✅ ใช้งาน" : owned ? "เลือกใช้" : `ซื้อ ${p.price}💰`}
                          </button>
                          ${owned ? `<button type="button" class="stage-pill" style="padding:4px 7px;font-size:10px;background:#b45309;color:#fff;border-color:#fde047;" data-up-pet="${p.id}" data-cost="${pUpCost}" ${pLv >= 99 || profile.coins < pUpCost ? "disabled" : ""}>🔨 ตีบวก</button>` : ""}
                        </div>
                      </div>
                    `;
                  }).join("")}
                </div>
              `}
            </div>

            <div class="army-foot" style="justify-content:center;gap:18px;">
              <small style="color:#fef3c7;font-size:12px;font-weight:900;background:rgba(15,23,42,0.82);padding:4px 14px;border-radius:999px;border:1px solid rgba(250,204,21,0.5);">ไอเทม: <b style="color:#4ade80;">${profile.loadout.length}/5</b> · สัตว์เลี้ยง: <b style="color:#fde68a;">${esc(PET_CATALOG.find((x) => x.id === profile.equippedPet)?.name || "ไม่มี")}</b></small>
              <button type="button" id="btn-to-stages" class="ui13-btn ui20-battle" style="width:144px;height:48px;" title="ลงสนามต่อสู้">ลงสนามต่อสู้</button>
            </div>
          </section>
        </div>
      </div>
    </div>
  `;

  applyGlobalUiTheme(cfg?.uiConfig);
  applyScreenUiConfig(root, "shop", cfg);
  root.querySelectorAll("img[data-pet-thumb]").forEach((imgEl) => {
    const src = imgEl.getAttribute("src");
    if (!src || src.startsWith("data:")) return;
    const loader = new Image();
    loader.crossOrigin = "anonymous";
    loader.onload = () => {
      try {
        const cw = Math.floor(loader.naturalWidth / 8);
        const ch = Math.floor(loader.naturalHeight / 10);
        const cv = document.createElement("canvas");
        cv.width = cw; cv.height = ch;
        cv.getContext("2d").drawImage(loader, 0, 0, cw, ch, 0, 0, cw, ch);
        imgEl.src = cv.toDataURL("image/png");
      } catch {}
    };
    loader.src = src;
  });

  root.querySelector("#shop-back-army").onclick = renderGuardianSelect;
  root.querySelector("#btn-up-money")?.addEventListener("click", () => {
    if (profile.moneyLv >= 99 || profile.coins < moneyUpCost) return;
    profile.coins -= moneyUpCost;
    profile.moneyLv++;
    saveProfile();
    renderItemShop();
  });
  root.querySelector("#btn-to-stages").onclick = () => {
    saveProfile();
    const stages = enabled(cfg.stages || []);
    const picked = stages.length ? stages[Math.floor(Math.random() * stages.length)] : null;
    openBattle(picked?.id || "s1", pickRandomStageNum());
  };
  root.querySelectorAll("[data-shop-tab]").forEach((b) => {
    b.onclick = () => { shopTab = b.dataset.shopTab; renderItemShop(); };
  });
  root.querySelectorAll("[data-stone-cls]").forEach((b) => {
    b.onclick = () => { shopStoneTargetCls = b.dataset.stoneCls; renderItemShop(); };
  });
  root.querySelectorAll("[data-buy-stone]").forEach((b) => {
    b.onclick = () => {
      const tier = Number(b.dataset.buyStone);
      const st = STONE_TIERS[tier];
      if (!st || profile.coins < st.price) return;
      profile.coins -= st.price;
      armyDraft.classes[shopStoneTargetCls].stoneTier = tier;
      saveArmy();
      saveProfile();
      renderItemShop();
    };
  });
  root.querySelectorAll("[data-pet-act]").forEach((b) => {
    b.onclick = () => {
      const pid = b.dataset.petAct;
      const p = PET_CATALOG.find((x) => x.id === pid);
      if (!p) return;
      if (!profile.pets.includes(pid)) {
        if (profile.coins < p.price) return;
        profile.coins -= p.price;
        profile.pets.push(pid);
      }
      profile.equippedPet = pid;
      saveProfile();
      renderItemShop();
    };
  });
  root.querySelectorAll("[data-up-pet]").forEach((b) => {
    b.onclick = () => {
      const pid = b.dataset.upPet;
      const cost = Number(b.dataset.cost || 65);
      const cur = Number(profile.petLevels[pid] || 1);
      if (cur >= 99 || profile.coins < cost) return;
      profile.coins -= cost;
      profile.petLevels[pid] = cur + 1;
      saveProfile();
      renderItemShop();
    };
  });
  root.querySelectorAll("[data-up-item]").forEach((b) => {
    b.onclick = () => {
      const id = b.dataset.upItem;
      const cost = Number(b.dataset.cost || 45);
      const cur = Number(profile.itemLevels[id] || 1);
      if (cur >= 99 || profile.coins < cost) return;
      profile.coins -= cost;
      profile.itemLevels[id] = cur + 1;
      saveProfile();
      renderItemShop();
    };
  });
  root.querySelectorAll("[data-buy-item]").forEach((btn) => {
    btn.onclick = () => {
      const id = btn.dataset.buyItem;
      const price = Number(btn.dataset.price || 100);
      if (profile.coins < price) return;
      profile.coins -= price;
      profile.inventory[id] = Number(profile.inventory[id] || 0) + 1;
      if (!profile.loadout.includes(id) && profile.loadout.length < 5) {
        profile.loadout.push(id);
      }
      saveProfile();
      renderItemShop();
    };
  });
  root.querySelectorAll("[data-toggle-bag]").forEach((btn) => {
    btn.onclick = () => {
      const id = btn.dataset.toggleBag;
      const idx = profile.loadout.indexOf(id);
      if (idx >= 0) profile.loadout.splice(idx, 1);
      else if (profile.loadout.length < 5) profile.loadout.push(id);
      saveProfile();
      renderItemShop();
    };
  });
}

/* =================== STEP 4: STAGE SELECT =================== */
function renderStageSelect() {
  clearInterval(animTimer);
  const stages = enabled(cfg.stages || []);
  if (!selectedStageId && stages.length) selectedStageId = stages[0].id;

  root.innerHTML = `
    <div class="vp-outer">
      <div class="vp-16x9">
        <img class="tac-stage-bg" src="./assets/stages/001.jpeg" alt="" onerror="this.src='./assets/stages/001.jpeg'">
        <div class="army-overlay">
          <section class="army-panel" data-ui-win="lobby">
            <div class="army-head">
              <div>
                <h2 style="margin:0;color:#fde68a;font-size:18px;">🗺️ เลือกด่าน / สนามรบ</h2>
                <small style="color:#94a3b8;">ตรวจสอบสนาม ศัตรู และรางวัลก่อนเคลื่อนทัพ</small>
              </div>
              <button type="button" id="stage-back-shop" class="stage-pill">← กลับร้านค้าไอเทม</button>
            </div>

            <div class="army-body">
              <div class="stage-card-grid">
                ${stages
                  .map((st, i) => {
                    const bg = st.background || `./assets/Stages/05-Stages/${st.theme || "yard"}.png`;
                    const isSel = st.id === selectedStageId;
                    return `
                      <button type="button" class="stage-pick-card ${isSel ? "selected" : ""}" data-pick-stage="${esc(st.id)}">
                        <img src="${esc(bg)}" alt="" onerror="this.src='./assets/stages/001.jpeg'">
                        <div class="stage-pick-meta">
                          <div style="font-weight:900;font-size:14px;color:#fde68a;">${i + 1}. ${esc(st.name)}</div>
                          <div style="font-size:11px;color:#cbd5e1;margin-top:3px;">
                            ศัตรู: ${Number(st.monsterSpawnCount || 3)} หน่วย · ความยาก: ${Number(st.difficulty || 1)}x · รางวัล: ~${150 * Number(st.difficulty || 1)} 💰
                          </div>
                        </div>
                      </button>
                    `;
                  })
                  .join("")}
              </div>
            </div>

            <div class="army-foot">
              <small style="color:#94a3b8;">ด่านที่เลือก: <b style="color:#fde68a;">${esc((stages.find((s) => s.id === selectedStageId) || stages[0])?.name || "")}</b></small>
              <button type="button" id="btn-deploy-battle" class="tac-endturn-btn" style="padding:8px 24px;font-size:15px;background:linear-gradient(180deg,#16a34a,#15803d);border-color:#86efac;">
                ▶ เข้าสู่สนามต่อสู้!
              </button>
            </div>
          </section>
        </div>
      </div>
    </div>
  `;

  applyGlobalUiTheme(cfg?.uiConfig);
  applyScreenUiConfig(root, "lobby", cfg);

  root.querySelector("#stage-back-shop").onclick = renderItemShop;
  root.querySelectorAll("[data-pick-stage]").forEach((btn) => {
    btn.onclick = () => {
      selectedStageId = btn.dataset.pickStage;
      renderStageSelect();
    };
  });
  root.querySelector("#btn-deploy-battle").onclick = () => openBattle(selectedStageId);
}

/* ==================== SCREEN 3: TACTICAL BATTLE ==================== */
function syncUnitTroops(u) {
  if (!u) return;
  if (u.hp <= 0) {
    u.troops = 0;
    return;
  }
  if (!u.isGuardian && u.maxTroops > 0) {
    u.troops = Math.max(1, Math.ceil((u.hp / Math.max(1, u.maxHp)) * u.maxTroops));
    u.atk = Math.max(10, Math.round((u.baseAtk || 30) * (0.4 + 0.6 * (u.troops / u.maxTroops))));
  }
}

function buildBattleUnits() {
  const allySpawnsByClass = { tank: [1, 2], fighter: [3, 2], archer: [0, 0], mage: [4, 0] };
  const enemySpawnsByClass = {
    tank: [1, Math.max(4, gridCols - 3)],
    fighter: [3, Math.max(4, gridCols - 3)],
    archer: [0, Math.max(5, gridCols - 1)],
    mage: [4, Math.max(5, gridCols - 1)],
  };
  const enemyGuardianSpawns = [[2, Math.max(4, gridCols - 2)], [2, Math.max(5, gridCols - 1)]];

  const list = [];
  CORE_CLASSES.forEach((cls) => {
    const slot = armyDraft.classes?.[cls.id] || { count: 0, element: "" };
    const count = Number(slot.count || 0);
    if (count <= 0) return;
    const [r, c] = allySpawnsByClass[cls.id] || [0, 0];
    const stBonus = slot.stoneTier >= 0 ? STONE_TIERS[slot.stoneTier] : null;
    const hp = count * cls.hpPerTroop + Number(stBonus?.hp || 0);
    const totalAtk = cls.baseAtk + Number(stBonus?.atk || 0);
    const poseFrames = {
      idle: playerPoseUrl(cls.playerPrefix, "idle"),
      walk: [playerPoseUrl(cls.playerPrefix, "walk"), playerPoseUrl(cls.playerPrefix, "run")],
      dash: playerPoseUrl(cls.playerPrefix, "dash"),
      attack: playerPoseUrl(cls.playerPrefix, "attack"),
      hurt: playerPoseUrl(cls.playerPrefix, "hurt"),
      jump: playerPoseUrl(cls.playerPrefix, "jump"),
    };
    list.push({
      id: "p_" + cls.id,
      classId: cls.id,
      name: cls.name,
      skillName: cls.skillName,
      side: "player",
      moveType: cls.moveType,
      roleLabel: cls.roleLabel,
      element: slot.element || "",
      moveRange: cls.moveRange,
      atkRange: cls.atkRange,
      baseAtk: totalAtk,
      atk: totalAtk,
      hp,
      maxHp: hp,
      troops: count,
      maxTroops: count,
      isGuardian: false,
      sp: 60,
      maxSp: 100,
      r: Math.min(gridRows - 1, r),
      c: Math.min(gridCols - 1, c),
      facing: 1,
      moved: false,
      acted: false,
      playerPrefix: cls.playerPrefix,
      poseFrames,
      frames: [BLANK_PX],
      slicedReady: false,
      frameIdx: 0,
      isWalking: false,
    });
  });

  const isPvp = gameMode === "pvp";
  const eSquad = isPvp
    ? { tank: 5, archer: 5, mage: 4, fighter: 6 }
    : (currentStage?.enemySquad || { tank: 5, archer: 5, mage: 4, fighter: 6 });
  const eEls = currentStage?.enemyElements || { tank: "earth", archer: "wind", mage: "fire", fighter: "water" };
  CORE_CLASSES.forEach((cls) => {
    const count = Number(eSquad[cls.id] || 0);
    if (count <= 0) return;
    const [r, c] = enemySpawnsByClass[cls.id] || [0, gridCols - 1];
    const hp = count * cls.hpPerTroop;
    const atkVal = isPvp ? cls.baseAtk : Math.round(cls.baseAtk * 0.85);
    list.push({
      id: "e_" + cls.id,
      classId: cls.id,
      name: isPvp ? `P2 · ${cls.name}` : cls.enemyName,
      skillName: cls.skillName,
      side: "enemy",
      moveType: cls.moveType,
      roleLabel: cls.roleLabel,
      element: eEls[cls.id] || "",
      moveRange: cls.moveRange,
      atkRange: cls.atkRange,
      baseAtk: atkVal,
      atk: atkVal,
      hp,
      maxHp: hp,
      troops: count,
      maxTroops: count,
      isGuardian: false,
      sp: isPvp ? 60 : 40,
      maxSp: 100,
      r: Math.min(gridRows - 1, r),
      c: Math.min(gridCols - 1, c),
      facing: -1,
      moved: false,
      acted: false,
      playerPrefix: isPvp ? cls.playerPrefix : "",
      mon1Sheet: isPvp ? "" : (MON1_SHEETS[cls.id] || ""),
      monsterPrefix: isPvp ? "" : "m1",
      frames: [BLANK_PX],
      slicedReady: false,
      frameIdx: 0,
      isWalking: false,
    });
  });

  const eGuards = Array.isArray(currentStage?.enemyGuardians) ? currentStage.enemyGuardians : ["rider", "thug"];
  eGuards.slice(0, 2).forEach((egId, gi) => {
    const mObj = [...(cfg.monsters || []), ...(cfg.bosses || [])].find((m) => m.id === egId);
    const [r, c] = enemyGuardianSpawns[gi % enemyGuardianSpawns.length];
    const isLordBoss = !isPvp && gi === 0;
    const bossHp = 220 + Math.floor(Math.random() * 101); // 220-320
    const bossAtk = 42 + Math.floor(Math.random() * 17); // 42-58
    const bossMove = 3 + Math.floor(Math.random() * 2);   // 3-4
    const bossDef = 3 + Math.floor(Math.random() * 4);    // 3-6
    list.push({
      id: isLordBoss ? "boss_lord" : "eg_" + egId + "_" + gi,
      classId: "guardian",
      name: isLordBoss ? "👑 จอมมารครูใหญ่" : `😈 ${mObj?.name || "ผู้พิทักษ์ศัตรู"}`,
      skillName: isLordBoss ? "คลื่นอำนาจทมิฬ" : "ท่าไม้ตายศัตรู",
      side: "enemy",
      moveType: "ground",
      roleLabel: isLordBoss ? "👑 บอสใหญ่" : "👑 ผู้พิทักษ์",
      element: isLordBoss ? "dark" : (mObj?.element || (gi === 0 ? "dark" : "fire")),
      moveRange: isLordBoss ? bossMove : 3,
      atkRange: isLordBoss ? 2 : 1,
      baseAtk: isLordBoss ? bossAtk : 38,
      atk: isLordBoss ? bossAtk : 38,
      def: isLordBoss ? bossDef : 2,
      hp: isLordBoss ? bossHp : 150,
      maxHp: isLordBoss ? bossHp : 150,
      troops: isLordBoss ? bossHp : 150,
      maxTroops: isLordBoss ? bossHp : 150,
      isGuardian: true,
      isBoss: isLordBoss,
      sp: isLordBoss ? 80 : 40,
      maxSp: 100,
      r: Math.min(gridRows - 1, r),
      c: Math.min(gridCols - 1, c),
      facing: -1,
      moved: false,
      acted: false,
      customBossSprites: (mObj?.sprite && String(mObj.sprite).startsWith("data:")) ? null : (isLordBoss ? {
        idle: "./assets/monsters/boss/lord-idle.png",
        walk: "./assets/monsters/boss/lord-walk.png",
        action: "./assets/monsters/boss/lord-action.png",
      } : null),
      rawSheetUrl: (mObj?.sprite && String(mObj.sprite).startsWith("data:")) ? mObj.sprite : "",
      mon1Sheet: (isLordBoss || (mObj?.sprite && String(mObj.sprite).startsWith("data:"))) ? "" : (gi === 0 ? MON1_SHEETS.eg0 : MON1_SHEETS.eg1),
      monsterPrefix: (isLordBoss || (mObj?.sprite && String(mObj.sprite).startsWith("data:"))) ? "" : "m1",
      frames: [BLANK_PX],
      slicedReady: false,
      frameIdx: 0,
      isWalking: false,
    });
  });
  return list;
}

async function assign8x10Frames(u, sheetUrl) {
  const res = await sliceSpriteSheet(sheetUrl, cfg, { cols: 8, rows: 10 });
  const f = res.frames || [];
  if (f.length < 56) return false;
  u.slicedIdle = f.slice(0, 8);
  u.slicedWalk = f.slice(8, 16);
  u.slicedRun = f.slice(16, 24);
  u.slicedAttack = f.slice(24, 32);
  u.slicedSkill = f.slice(32, 40);
  u.slicedHurt = f.slice(40, 48);
  u.slicedDead = f.slice(48, 56);
  u.slicedJump = f.slice(56, 64);
  u.slicedDash = f.slice(64, 72);
  u.slicedGuard = f.slice(72, 80);
  u.frames = u.slicedIdle;
  u.poseFrames = {
    idle: u.slicedIdle[0],
    walk: u.slicedWalk[0] || u.slicedIdle[0],
    run: u.slicedRun[0] || u.slicedIdle[0],
    attack: u.slicedAttack[3] || u.slicedAttack[0],
    skill: u.slicedSkill[3] || u.slicedSkill[0] || u.slicedAttack[0],
    hurt: u.slicedHurt[2] || u.slicedHurt[0],
    dead: u.slicedDead[6] || u.slicedDead[4] || u.slicedDead[0] || u.slicedHurt[0],
    jump: u.slicedJump[2] || u.slicedJump[0] || u.slicedIdle[0],
    dash: u.slicedDash[2] || u.slicedDash[0] || u.slicedRun[0],
    guard: u.slicedGuard[2] || u.slicedGuard[0] || u.slicedIdle[0],
  };
  u.slicedReady = true;
  const img = root.querySelector(`[data-unit-img="${u.id}"]`);
  if (img && u.frames[0]) img.src = u.frames[0];
  return true;
}

async function prepareUnitSprites(u) {
  if (!u || u.slicedReady) return;
  if (u.isBoss) {
    const ok = await assign8x10Frames(u, "./assets/bosses/sheets-8x10/demon-lord.png");
    if (ok) return;
  }
  if (u.playerPrefix && PLAYER_8X10_SHEETS[u.playerPrefix] && !getCustomLookOverride(u.playerPrefix)?.sprite) {
    const ok = await assign8x10Frames(u, PLAYER_8X10_SHEETS[u.playerPrefix]);
    if (ok) return;
  }
  if (u.customBossSprites) {
    const [idleRes, walkRes, actRes] = await Promise.all([
      sliceSpriteSheet(u.customBossSprites.idle, cfg, { cols: 4, rows: 1 }),
      sliceSpriteSheet(u.customBossSprites.walk, cfg, { cols: 4, rows: 1 }),
      sliceSpriteSheet(u.customBossSprites.action, cfg, { cols: 4, rows: 1 }),
    ]);
    u.slicedIdle = idleRes.frames?.length ? idleRes.frames : [BLANK_PX];
    u.slicedWalk = walkRes.frames?.length ? walkRes.frames : u.slicedIdle;
    u.slicedAttack = actRes.frames?.length ? actRes.frames.slice(0, 3) : u.slicedIdle;
    u.slicedHurt = actRes.frames?.[3] ? [actRes.frames[3]] : u.slicedIdle;
    u.frames = u.slicedIdle;
    u.poseFrames = {
      idle: u.slicedIdle[0],
      attack: actRes.frames?.[1] || u.slicedIdle[0],
      hurt: actRes.frames?.[3] || u.slicedIdle[0],
      dead: actRes.frames?.[3] || u.slicedIdle[0],
    };
    u.slicedReady = true;
    const img = root.querySelector(`[data-unit-img="${u.id}"]`);
    if (img && u.frames[0]) img.src = u.frames[0];
    return;
  }
  if (u.mon1Sheet) {
    if (u.mon1Sheet.startsWith("./")) {
      const ok = await assign8x10Frames(u, u.mon1Sheet);
      if (ok) return;
    }
    const url = `./assets/monsters/mon1/${encodeURIComponent(u.mon1Sheet)}`;
    const res = await sliceSpriteSheet(url, cfg, { cols: 8, rows: 7 });
    const f = res.frames;
    if (f.length >= 48) {
      // 8x7 (56-pose): 0=idle, 1=walk, 2=run, 3=attack, 4=jump, 5=hurt, 6=dead
      u.slicedIdle = f.slice(0, 8);
      u.slicedWalk = f.slice(8, 16);
      u.slicedRun = f.slice(16, 24);
      u.slicedAttack = f.slice(24, 32);
      u.slicedJump = f.slice(32, 40);
      u.slicedHurt = f.slice(40, 48);
      u.slicedDead = f.slice(48, 56);
      u.frames = u.slicedIdle;
      u.poseFrames = {
        idle: u.slicedIdle[0],
        attack: u.slicedAttack[3] || u.slicedAttack[0],
        hurt: u.slicedHurt[2] || u.slicedHurt[0],
        dead: u.slicedDead[4] || u.slicedDead[0] || u.slicedHurt[0],
      };
      u.slicedReady = true;
      const img = root.querySelector(`[data-unit-img="${u.id}"]`);
      if (img && u.frames[0]) img.src = u.frames[0];
      return;
    }
  }
  if (u.playerPrefix || u.monsterPrefix) {
    const customLook = u.playerPrefix ? getCustomLookOverride(u.playerPrefix) : null;
    if (customLook?.sprite) {
      const res = await sliceSpriteSheet(customLook.sprite, cfg, {
        cols: Number(customLook.cols || 4),
        rows: Number(customLook.rows || 1),
      });
      u.slicedIdle = res.frames?.length ? res.frames : [customLook.sprite];
      u.slicedWalk = u.slicedIdle;
      u.slicedAttack = u.slicedIdle;
      u.slicedHurt = u.slicedIdle;
      u.frames = u.slicedIdle;
      u.poseFrames = {
        idle: u.slicedIdle[0],
        attack: u.slicedIdle[Math.min(1, u.slicedIdle.length - 1)] || u.slicedIdle[0],
        hurt: u.slicedIdle[Math.min(2, u.slicedIdle.length - 1)] || u.slicedIdle[0],
      };
      u.slicedReady = true;
      const img = root.querySelector(`[data-unit-img="${u.id}"]`);
      if (img && u.frames[0]) img.src = u.frames[0];
      return;
    }
    const mk = u.playerPrefix ? (p) => playerPoseUrl(u.playerPrefix, p) : (p) => monsterPoseUrl(u.monsterPrefix, p);
    const walkPose = u.playerPrefix ? "walk" : "run";
    const gridHint = u.playerPrefix ? { cols: 6, rows: 4 } : null;
    const [idleRes, walkRes, atkRes, hurtRes] = await Promise.all([
      sliceSpriteSheet(mk("idle"), cfg, gridHint),
      sliceSpriteSheet(mk(walkPose), cfg, gridHint),
      sliceSpriteSheet(mk("attack"), cfg, gridHint),
      sliceSpriteSheet(mk("hurt"), cfg, gridHint),
    ]);
    u.slicedIdle = idleRes.frames.length ? idleRes.frames : walkRes.frames;
    u.slicedWalk = walkRes.frames.length ? walkRes.frames : u.slicedIdle;
    u.slicedAttack = atkRes.frames.length ? atkRes.frames : u.slicedIdle;
    u.slicedHurt = hurtRes.frames.length ? hurtRes.frames : u.slicedIdle;
    u.frames = u.slicedIdle;
    u.poseFrames = {
      idle: u.slicedIdle[0],
      attack: u.slicedAttack[Math.min(2, u.slicedAttack.length - 1)] || u.slicedAttack[0],
      hurt: u.slicedHurt[Math.min(2, u.slicedHurt.length - 1)] || u.slicedHurt[0],
    };
  } else if (u.rawSheetUrl || (u.frames?.[0] && !String(u.frames[0]).startsWith("data:"))) {
    const sheetUrl = u.rawSheetUrl || u.frames[0];
    const res = await sliceSpriteSheet(sheetUrl, cfg);
    if (res.frames.length > 1) {
      u.frames = res.frames;
      u.slicedIdle = res.frames;
      u.slicedWalk = res.frames;
      u.poseFrames = {
        idle: res.frames[0],
        attack: res.frames[Math.min(3, res.frames.length - 1)],
        hurt: res.frames[Math.min(4, res.frames.length - 1)],
      };
    } else if (res.frames.length === 1) {
      u.frames[0] = res.frames[0];
      u.poseFrames = {
        idle: u.frames[0],
        attack: u.frames[Math.min(3, u.frames.length - 1)] || u.frames[0],
        hurt: u.frames[Math.min(4, u.frames.length - 1)] || u.frames[0],
      };
    }
  }
  u.slicedReady = true;
  const img = root.querySelector(`[data-unit-img="${u.id}"]`);
  if (img && u.frames[0]) img.src = u.frames[0];
}

function startSpriteLoop() {
  clearInterval(animTimer);
  animTimer = setInterval(() => {
    fxFrameTick++;
    for (const u of units) {
      if (u.hp <= 0) continue;
      const seq = u.isWalking && u.slicedWalk?.length ? u.slicedWalk : (u.slicedIdle?.length ? u.slicedIdle : u.frames);
      if (!seq?.length) continue;
      u.frameIdx = (u.frameIdx + 1) % seq.length;
      const img = root.querySelector(`[data-unit-img="${u.id}"]`);
      if (img) img.src = seq[u.frameIdx];
    }
    root.querySelectorAll(".tac-feet-fx[data-fx-url]").forEach((el) => {
      const url = el.dataset.fxUrl;
      const frames = getReadyFxFrames(url);
      if (frames && frames.length) {
        el.src = frames[fxFrameTick % frames.length];
        el.style.visibility = "visible";
      }
    });
  }, 150);
}

function openBattle(stageId, stageNum = null) {
  currentStageNum = stageNum ? Math.max(1, Math.min(10, Number(stageNum))) : pickRandomStageNum();
  const stages = enabled(cfg.stages || []);
  currentStage = stages.find((s) => s.id === stageId) || stages[0] || {
    id: "s1", name: "ลานหน้าเสาธง", theme: "yard", background: "./assets/stages/001.jpeg",
  };
  gridCols = Math.max(4, Math.min(14, Number(currentStage.gridCols || 8)));
  gridRows = Math.max(3, Math.min(10, Number(currentStage.gridRows || 5)));
  currentStage._bg =
    currentStage.background && String(currentStage.background).startsWith("data:")
      ? currentStage.background
      : (STAGE_BG_CYCLE[(currentStageNum - 1) % STAGE_BG_CYCLE.length] || "./assets/stages/001.jpeg");
  lastBgIdx = (currentStageNum - 1) % STAGE_BG_CYCLE.length;
  stageQuad = currentStage.gridQuad || DEFAULT_GRID_QUAD;
  stageMinScale = Number(currentStage.minScale ?? 0.62);
  stageMaxScale = Number(currentStage.maxScale ?? 1.1);

  grid = getStageTerrainGrid(currentStage, currentStage.terrainGrid || null);
  turnNum = 1;
  turnSide = "player";
  activeGuardianId = "";
  petCooldown = 0;
  enemyBossSprite = `./assets/monsters/boss/${Math.floor(Math.random() * 8) + 1}.png`;
  units = buildBattleUnits();
  const safeKeys = new Set(units.map((u) => `${u.r},${u.c}`));
  stageProps = generateStageProps(gridRows, gridCols, safeKeys, { min: 4, max: 7 });
  Promise.all([
    loadPropSheetFrames("./assets/props/liftable-5x2.png"),
    loadPropSheetFrames("./assets/props/heavy-5x2.png"),
  ]).then(() => { if (root.querySelector("#tac-iso-board")) renderMap(); });
  const isLocalPreview = typeof location !== "undefined" && (location.hostname === "127.0.0.1" || location.hostname === "localhost");
  activeWeatherId = isLocalPreview
    ? pickRandomWeatherId("clear")
    : (turnNum === 1 && currentStageNum <= 1 ? "clear" : (typeof window !== "undefined" && !window.__dsfFirstBattleDone ? (window.__dsfFirstBattleDone = true, "clear") : pickRandomWeatherId(lastWeatherId)));
  lastWeatherId = activeWeatherId;
  timeOfDay = currentStageNum <= 1 ? "day" : (Math.random() < 0.5 ? "night" : "day");
  if (timeOfDay === "night") {
    for (const u of units) {
      if (u.side === "enemy") {
        u.atk = Math.round(Number(u.atk || 20) * 1.2); // +20% monster ATK at night
      }
    }
  }
  activeWeatherOpacity = Number(currentStage.weatherOpacity ?? 0.72);
  activeWeatherImage = String(currentStage.weatherImage || "");
  activeWeatherModsEnabled = currentStage.weatherModifiersEnabled !== false;
  activeFlashlightNear = Number(currentStage.flashlightNear ?? 155);
  activeFlashlightFar = Number(currentStage.flashlightFar ?? 310);
  activeFlashlightDarkness = Number(currentStage.flashlightDarkness ?? 0.88);
  const wModInit = getWeatherBattleMod(activeWeatherId, activeWeatherModsEnabled);
  if (wModInit.groundMoveDelta) {
    for (const u of units) {
      if (u.moveType === "ground") {
        u.moveRange = Math.max(2, Number(u.moveRange || 3) + wModInit.groundMoveDelta);
      }
    }
  }
  preloadAllBattleEffects();
  const firstEnemy = units.find((u) => u.id === "boss_lord" && u.hp > 0) || units.find((u) => u.side === "enemy" && u.hp > 0);
  demonLordOwnerId = firstEnemy?.id || "";
  Promise.all(units.map(prepareUnitSprites)).then(() => {
    const leaderImgEl = root.querySelector(".tac-player-avatar[data-leader-fallback]");
    const p0 = units.find((x) => x.side === "player" && x.frames?.[0] && x.frames[0] !== BLANK_PX);
    if (leaderImgEl && p0) leaderImgEl.src = p0.frames[0];
  });
  battleBag = (profile.loadout || [])
    .slice(0, 5)
    .map((id) => {
      const qty = Number(profile.inventory?.[id] || 0);
      const it = COOP_ITEMS.find((x) => x.id === id) || (cfg.items || []).find((x) => x.id === id);
      if (!it || qty <= 0) return null;
      return {
        id: it.id,
        name: it.name,
        category: it.kind || it.category,
        effect: it.effect || "heal",
        power: Number(it.power || 50),
        qty,
        image: it.image || `./assets/items/${it.iconKey || "energy-drink"}.png`,
      };
    })
    .filter(Boolean);
  selectedUnitId = null;
  selectedCell = null;
  actionMode = "move";
  activeBattleItem = null;
  reachableMap = new Map();
  attackableKeys = new Set();
  attackApproachMap = new Map();
  previewPath = [];
  busy = false;
  renderMap();
  showTurnBanner(`🗺️ ด่านที่ ${currentStageNum} / 10 · เทิร์นฝ่ายเรา ${turnNum}`, false);
  startSpriteLoop();
}

function showTurnBanner(text, isEnemy = false) {
  const vp = root.querySelector("#vp-16x9");
  if (!vp) return;
  vp.querySelectorAll(".tac-turn-toast").forEach((el) => el.remove());
  const el = document.createElement("div");
  el.className = `tac-turn-toast ${isEnemy ? "enemy" : ""}`;
  el.textContent = text;
  vp.appendChild(el);
  setTimeout(() => el.remove(), 1500);
}

function askCombatConfirm(attacker, target, isSkill) {
  return new Promise((resolve) => {
    const vp = root.querySelector("#vp-16x9");
    if (!vp) return resolve(false);
    vp.querySelector("#tac-attack-confirm")?.remove();
    const elRes = getElementalMultiplier(attacker.element, target.element);
    const bg = document.createElement("div");
    bg.className = "tac-confirm-bg";
    bg.id = "tac-attack-confirm";
    bg.innerHTML = `
      <div class="tac-confirm-card">
        <h3 style="margin:0 0 4px;color:#fde68a;">${isSkill ? "💡 ยืนยันการใช้สกิล?" : "⚔️ ยืนยันการโจมตี?"}</h3>
        <div style="font-size:13px;color:#cbd5e1;">${esc(attacker.name)} → ${esc(target.name)}</div>
        ${elRes.label ? `<div class="tac-el-callout ${elRes.tag}">${esc(elRes.label)}</div>` : ""}
        <div class="tac-confirm-vs">
          <img src="${esc(attacker.frames[0])}" alt="">
          <span style="font-size:22px;font-weight:900;color:#facc15;">VS</span>
          <img src="${esc(target.frames[0])}" alt="" style="transform:scaleX(-1);">
        </div>
        <div class="tac-confirm-actions">
          <button type="button" id="confirm-atk-go" class="tac-confirm-btn go" aria-label="โจมตีเลย">⚔️ โจมตีเลย</button>
          <button type="button" id="confirm-atk-cancel" class="tac-confirm-btn cancel" aria-label="คิดดูก่อน">↩️ คิดดูก่อน</button>
        </div>
      </div>
    `;
    vp.appendChild(bg);
  bg.querySelectorAll("img[data-pet-thumb]").forEach((imgEl) => {
    const src = imgEl.getAttribute("src");
    if (!src || src.startsWith("data:")) return;
    const loader = new Image();
    loader.crossOrigin = "anonymous";
    loader.onload = () => {
      try {
        const cw = Math.floor(loader.naturalWidth / 8);
        const ch = Math.floor(loader.naturalHeight / 10);
        const cv = document.createElement("canvas");
        cv.width = cw; cv.height = ch;
        cv.getContext("2d").drawImage(loader, 0, 0, cw, ch, 0, 0, cw, ch);
        imgEl.src = cv.toDataURL("image/png");
      } catch {}
    };
    loader.src = src;
  });
    const done = (ok) => { bg.remove(); resolve(ok); };
    bg.querySelector("#confirm-atk-go").onclick = () => done(true);
    bg.querySelector("#confirm-atk-cancel").onclick = () => done(false);
  });
}

function openExitConfirm() {
  const vp = root.querySelector("#vp-16x9");
  if (!vp) return;
  vp.querySelector("#tac-exit-confirm")?.remove();
  const bg = document.createElement("div");
  bg.className = "tac-confirm-bg";
  bg.id = "tac-exit-confirm";
  bg.innerHTML = `
    <div class="tac-confirm-card">
      <h3 style="margin:0 0 8px;color:#fde68a;">🚪 ออกจากเกม?</h3>
      <p style="margin:0 0 12px;font-size:13px;color:#cbd5e1;">ต้องการออกจากการต่อสู้กลับไปหน้าจัดทัพ/เมนูหลักหรือไม่?</p>
      <div class="tac-confirm-actions">
        <button type="button" id="confirm-exit-go" class="tac-confirm-btn cancel">ออกจากเกม</button>
        <button type="button" id="confirm-exit-cancel" class="tac-confirm-btn go">เล่นต่อ</button>
      </div>
    </div>
  `;
  vp.appendChild(bg);
  bg.querySelectorAll("img[data-pet-thumb]").forEach((imgEl) => {
    const src = imgEl.getAttribute("src");
    if (!src || src.startsWith("data:")) return;
    const loader = new Image();
    loader.crossOrigin = "anonymous";
    loader.onload = () => {
      try {
        const cw = Math.floor(loader.naturalWidth / 8);
        const ch = Math.floor(loader.naturalHeight / 10);
        const cv = document.createElement("canvas");
        cv.width = cw; cv.height = ch;
        cv.getContext("2d").drawImage(loader, 0, 0, cw, ch, 0, 0, cw, ch);
        imgEl.src = cv.toDataURL("image/png");
      } catch {}
    };
    loader.src = src;
  });
  bg.querySelector("#confirm-exit-go").onclick = () => { bg.remove(); renderArmySetup(); };
  bg.querySelector("#confirm-exit-cancel").onclick = () => bg.remove();
}

function computeAttackRange(u, bonusRange = 0) {
  const set = new Set();
  const rng = (u.atkRange || 1) + bonusRange;
  for (let r = 0; r < gridRows; r++) {
    for (let c = 0; c < gridCols; c++) {
      const d = Math.abs(r - u.r) + Math.abs(c - u.c);
      if (d >= 1 && d <= rng) set.add(`${r},${c}`);
    }
  }
  return set;
}

function computeHighlightsForSelected() {
  reachableMap = new Map();
  attackableKeys = new Set();
  attackApproachMap = new Map();
  previewPath = [];
  const activeSide = gameMode === "pvp" && !pvpBotMode ? turnSide : "player";
  const oppSide = activeSide === "player" ? "enemy" : "player";
  const u = units.find((x) => x.id === selectedUnitId && x.hp > 0);
  if (!u || u.side !== activeSide || u.acted || turnSide !== activeSide) return;

  const bonusRange = actionMode === "skill" ? 1 : 0;
  const rng = (u.atkRange || 1) + bonusRange;

  if (!u.moved) {
    const blocked = new Set(units.filter((o) => (o.hp > 0 || o.side === "player") && o.id !== u.id).map((o) => `${o.r},${o.c}`));
    for (const p of stageProps) blocked.add(`${p.r},${p.c}`);
    reachableMap = computeReachableTiles(grid, u.r, u.c, u.moveRange, u.moveType, blocked);
  }

  // Always show unit's attack range tiles (1/2/3 tiles) when selected or after moving
  for (const k of computeAttackRange(u, bonusRange)) {
    attackableKeys.add(k);
  }
  // Also allow Move+Attack on opponents reachable by walking + attacking on same turn
  const livingEnemies = units.filter((e) => e.side === oppSide && e.hp > 0);
  for (const en of livingEnemies) {
    const eKey = `${en.r},${en.c}`;
    const curDist = Math.abs(en.r - u.r) + Math.abs(en.c - u.c);
    if (curDist >= 1 && curDist <= rng) {
      attackableKeys.add(eKey);
      attackApproachMap.set(eKey, []);
    } else if (!u.moved) {
      let bestPath = null;
      for (const rec of reachableMap.values()) {
        const d = Math.abs(en.r - rec.r) + Math.abs(en.c - rec.c);
        if (d >= 1 && d <= rng && (!bestPath || rec.path.length < bestPath.length)) {
          bestPath = rec.path;
        }
      }
      if (bestPath) {
        attackableKeys.add(eKey);
        attackApproachMap.set(eKey, bestPath);
      }
    }
  }
}

function fitIsoBoard() {}

function renderTerrainPill() {}

function selectUnit(u, mode = "move") {
  const canSelectTurn = turnSide === "player" || (gameMode === "pvp" && !pvpBotMode && turnSide === "enemy");
  if (busy || !canSelectTurn) return;
  if (!u || u.hp <= 0) {
    selectedUnitId = null;
    computeHighlightsForSelected();
    renderMap();
    return;
  }
  selectedUnitId = u.id;
  selectedCell = grid[u.r][u.c];
  actionMode = mode;
  computeHighlightsForSelected();
  renderMap();
}

async function walkUnitAlongPath(unit, path, keepSelectedAfter = false) {
  if (!path || path.length < 2) return;
  unit._prevR = unit.r;
  unit._prevC = unit.c;
  unit._prevFacing = unit.facing;
  busy = true;
  unit.isWalking = true;
  reachableMap = new Map();
  previewPath = [];

  for (let i = 1; i < path.length; i++) {
    const prev = path[i - 1];
    const next = path[i];
    const pPt = perspectivePoint(prev.r + 0.5, prev.c + 0.5, gridCols, gridRows, stageQuad, stageMinScale, stageMaxScale);
    const nPt = perspectivePoint(next.r + 0.5, next.c + 0.5, gridCols, gridRows, stageQuad, stageMinScale, stageMaxScale);
    if (Math.abs(nPt.x - pPt.x) > 0.2) unit.facing = nPt.x > pPt.x ? 1 : -1;
    const uEl = root.querySelector(`[data-unit-id="${unit.id}"]`);
    const img = uEl?.querySelector("img");
    if (img) img.classList.toggle("flip", unit.facing < 0);

    const stepMs = 210;
    const t0 = performance.now();
    await new Promise((resolve) => {
      function tick(now) {
        const k = Math.min(1, (now - t0) / stepMs);
        const rCur = prev.r + (next.r - prev.r) * k;
        const cCur = prev.c + (next.c - prev.c) * k;
        const curPt = perspectivePoint(rCur + 0.5, cCur + 0.5, gridCols, gridRows, stageQuad, stageMinScale, stageMaxScale);
        if (uEl) {
          uEl.style.left = `${curPt.x}%`;
          uEl.style.top = `${curPt.y}%`;
          uEl.style.zIndex = String(curPt.z);
          uEl.style.transform = `translate(-50%, -88%) scale(${curPt.scale.toFixed(3)})`;
        }
        if (k < 1) requestAnimationFrame(tick);
        else resolve();
      }
      requestAnimationFrame(tick);
    });
    unit.r = next.r;
    unit.c = next.c;
  }

  unit.isWalking = false;
  unit.moved = true;
  busy = false;
  // Player special ability: walking next to a fallen ally revives them at 50% HP!
  if (unit.side === "player") {
    for (const ally of units) {
      if (ally.side === "player" && ally.hp <= 0 && ally.id !== unit.id) {
        const d = Math.abs(ally.r - unit.r) + Math.abs(ally.c - unit.c);
        if (d <= 1) {
          ally.hp = Math.max(1, Math.round(ally.maxHp * 0.5));
          ally.acted = true;
          ally.moved = true;
          ally._justRevivedAt = Date.now();
          syncUnitTroops(ally);
          showTurnBanner(`💚 ${unit.name} ชุบชีวิต ${ally.name} (+50% HP)!`, false);
        }
      }
    }
  }
  if (!keepSelectedAfter && unit.side === "player") {
    const rngKeys = computeAttackRange(unit, 0);
    const hasEnemyInRange = units.some((e) => e.side === "enemy" && e.hp > 0 && rngKeys.has(`${e.r},${e.c}`));
    if (!hasEnemyInRange) { unit.acted = true; selectedUnitId = null; }
  }
  if (!keepSelectedAfter) {
    computeHighlightsForSelected();
    renderMap();
  }
}

function buildStars(n) {
  const f = Math.max(0, Math.min(5, Number(n || 0)));
  return "★".repeat(f) + "☆".repeat(5 - f);
}
function renderSegs(hp, maxHp) {
  const lit = Math.ceil((Math.max(0, hp) / Math.max(1, maxHp)) * 10);
  return Array.from({ length: 10 }, (_, i) => `<div class="cs-seg ${i < lit ? "on" : ""}"></div>`).join("");
}

async function playCombatCutscene(attacker, defender, isSkill) {
  const vp = root.querySelector("#vp-16x9");
  if (!vp) return;
  const stageBg = currentStage._bg || currentStage.background || "./assets/stages/001.jpeg";
  const leftUnit = attacker.side === "player" ? attacker : defender;
  const rightUnit = attacker.side === "enemy" ? attacker : defender;
  const leftDef = getTerrainInfo(grid[leftUnit.r][leftUnit.c].terrain).defBonus;
  const rightDef = getTerrainInfo(grid[rightUnit.r][rightUnit.c].terrain).defBonus;
  const guardId = activeGuardianId || "";
  const guardObj = guardId ? getStandsList().find((s) => s.id === guardId) : null;
  const guardImg = guardObj ? standPreviewImg(getStandsList(), guardObj.id) : "";
  const kruPowerUrl = guardObj ? (KRU_POWER_MAP[guardObj.id] || KRU_POWER_MAP.math) : "";
  const activeEnemy = attacker.side === "enemy" ? attacker : defender;
  const hasDemonLord = Boolean(activeEnemy && activeEnemy.id === demonLordOwnerId);

  const overlay = document.createElement("div");
  overlay.className = "cutscene-backdrop";
  overlay.id = "combat-cutscene";
  vp.querySelector("#weather-fx-layer")?.classList.add("is-cutscene");
  overlay.innerHTML = `
    <div class="cutscene-frame">
      <div class="cs-side left">
        <img class="cs-bg" src="${esc(stageBg)}" alt="">
        <div class="cs-hud">
          <img class="cs-portrait" src="${esc(leftUnit.frames[0])}" alt="">
          <div class="cs-stats">
            <div class="cs-seg-bar" id="cs-bar-left">${renderSegs(leftUnit.hp, leftUnit.maxHp)}</div>
            <div class="cs-num-row"><span class="cs-big-hp" id="cs-hp-left">${leftUnit.hp}</span><div class="cs-def-box">DEF <span class="cs-def-stars">${buildStars(leftDef)}</span></div></div>
          </div>
        </div>
        ${guardObj ? `<img class="cs-guardian-back ${defender.side === "player" ? "guard-front" : ""}" id="cs-guardian-back" src="${BLANK_PX}" alt="${esc(guardObj.name)}">` : ""}
        <img class="cs-actor ${guardObj ? "with-guardian" : ""}" id="cs-actor-left" src="${esc(leftUnit.frames[0])}" alt="">
      </div>
      <div class="cs-divider"></div>
      <div class="cs-side right">
        <img class="cs-bg" src="${esc(stageBg)}" alt="">
        <div class="cs-hud">
          <img class="cs-portrait" src="${esc(rightUnit.frames[0])}" alt="">
          <div class="cs-stats">
            <div class="cs-seg-bar" id="cs-bar-right">${renderSegs(rightUnit.hp, rightUnit.maxHp)}</div>
            <div class="cs-num-row"><span class="cs-big-hp" id="cs-hp-right">${rightUnit.hp}</span><div class="cs-def-box">DEF <span class="cs-def-stars">${buildStars(rightDef)}</span></div></div>
          </div>
        </div>
        ${hasDemonLord ? `<img class="cs-enemy-guardian-back" id="cs-enemy-guardian-back" src="${BLANK_PX}" data-slice-src="${esc(enemyBossSprite)}" alt="ผู้พิทักษ์ศัตรู">` : ""}
        <img class="cs-actor ${hasDemonLord ? "with-guardian" : ""}" id="cs-actor-right" src="${esc(rightUnit.frames[0])}" alt="">
      </div>
      <div class="cs-banner" id="cs-banner">⚔️ ${esc(attacker.name)} ${isSkill ? "ใช้สกิล" : "โจมตี"} ${esc(defender.name)}!</div>
    </div>
  `;
  vp.appendChild(overlay);
  hydrateSlicedImages(overlay, cfg);

  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const playRow = async (el, frames, stepMs = 55) => {
    if (!el || !Array.isArray(frames) || !frames.length) return;
    for (let i = 0; i < frames.length; i++) {
      el.src = frames[i];
      await wait(stepMs);
    }
  };
  const GUARDIAN_SHEET_FILE = {
    thai: "./assets/teachers/stands/sheets-8x10/thai.png",
    math: "./assets/teachers/stands/sheets-8x10/math.png",
    science: "./assets/teachers/stands/science.png",
    social: "./assets/teachers/stands/sheets-8x10/social.png",
    pe: "./assets/teachers/stands/sheets-8x10/sport.png",
    art: "./assets/teachers/stands/sheets-8x10/art.png",
    career: "./assets/teachers/stands/sheets-8x10/career.png",
    language: "./assets/teachers/stands/sheets-8x10/eng.png",
    computer: "./assets/teachers/stands/sheets-8x10/computer.png",
  };
  const loadGuardianFrames = async (gid) => {
    if (!gid) return null;
    const isSci = gid === "science";
    const url = GUARDIAN_SHEET_FILE[gid] || `./assets/teachers/stands/sheets-8x10/${gid}.png`;
    const rows = isSci ? 7 : 10;
    const res = await sliceSpriteSheet(url, cfg, { cols: 8, rows });
    const f = res.frames || [];
    if (f.length < 48) return null;
    return {
      idle: f.slice(0, 8),
      attack: f.slice(24, 32),   // Row 4
      skill: f.slice(32, 40),    // Row 5
      hurt: f.slice(40, 48),     // Row 6
      dead: f.slice(48, 56),     // Row 7
      guard: rows >= 10 ? f.slice(72, 80) : f.slice(0, 8), // Row 10
    };
  };
  const gFrames = guardObj ? await loadGuardianFrames(guardObj.id) : null;
  const gBackEl = overlay.querySelector("#cs-guardian-back");
  if (gBackEl && gFrames?.idle?.[0]) {
    gBackEl.removeAttribute("data-slice-src");
    gBackEl.src = gFrames.idle[0];
  }
  await wait(240);

  const atkSide = attacker.side === "player" ? "left" : "right";
  const defSide = defender.side === "player" ? "left" : "right";
  const defBonus = defender.side === "player" ? leftDef : rightDef;
  const elRes = getElementalMultiplier(attacker.element, defender.element);
  const wMod = getWeatherBattleMod(activeWeatherId, activeWeatherModsEnabled);
  const wElMult = attacker.element && wMod.elementMult?.[attacker.element] ? wMod.elementMult[attacker.element] : 1;
  const wBossMult = attacker.isBoss && wMod.bossAtkMult ? wMod.bossAtkMult : 1;
  const isMiss = wMod.missChance ? Math.random() < wMod.missChance : false;
  const raw = isMiss ? 0 : Math.round((isSkill ? attacker.atk * 1.45 : attacker.atk) * elRes.mult * wElMult * wBossMult);
  if (isSkill) attacker.sp = Math.max(0, attacker.sp - 30);
  else attacker.sp = Math.min(attacker.maxSp, attacker.sp + 20);
  const effectiveDef = attacker.classId === "mage" ? Math.floor(defBonus * 0.5) : defBonus;
  const guardBlock = defender.side === "player" && guardObj ? 0.65 : 1;
  const dmg = isMiss ? 0 : Math.max(6, Math.round((raw - effectiveDef * 4) * guardBlock));
  const prevHp = defender.hp;
  defender.hp = Math.max(0, defender.hp - dmg);
  let wStunNote = "";
  if (!isMiss && wMod.stunChance && defender.hp > 0 && Math.random() < wMod.stunChance) {
    defender.stunned = true;
    wStunNote = " ⚡สตั้น!";
  }
  syncUnitTroops(defender);

  const atkEl = overlay.querySelector(`#cs-actor-${atkSide}`);
  const defEl = overlay.querySelector(`#cs-actor-${defSide}`);
  const atkSideEl = overlay.querySelector(`.cs-side.${atkSide}`);
  const defSideEl = overlay.querySelector(`.cs-side.${defSide}`);

  // Row 5 (Skill) or Row 4 (Attack) for attacker
  const atkSeq = isSkill && attacker.slicedSkill?.length
    ? attacker.slicedSkill
    : (attacker.slicedAttack?.length ? attacker.slicedAttack : [attacker.poseFrames?.attack || attacker.frames[0]]);
  atkEl.classList.add("lunge-atk");
  if (isSkill || attacker.element) {
    const auraSrc = ATK_FX_MAP[attacker.element] || CLASS_FX_MAP[attacker.classId] || "./assets/effects/impact.png";
    spawnCutsceneFx(atkSideEl, auraSrc, "cs-fx-aura");
  }
  // If defender is guarded by Stand/Guardian, show Row 10 (Guard) pose
  if (guardBlock < 1 && defEl && defender.slicedGuard?.length) {
    defEl.src = defender.slicedGuard[2] || defender.slicedGuard[0];
  }
  if (guardBlock < 1 && gBackEl && gFrames?.guard?.length) {
    gBackEl.src = gFrames.guard[2] || gFrames.guard[0];
  }
  await playRow(atkEl, atkSeq, 48);

  const elBurst = ATK_FX_MAP[attacker.element] || "";
  const clsBurst = CLASS_FX_MAP[attacker.classId] || "./assets/effects/impact.png";
  if (elBurst) spawnCutsceneFx(defSideEl, elBurst, "cs-fx-burst");
  if (clsBurst) spawnCutsceneFx(defSideEl, clsBurst, "cs-fx-burst");
  const tagText = elRes.tag === "adv" ? " ชนะธาตุ!" : elRes.tag === "dis" ? " แพ้ธาตุ" : "";
  const wElNote = wElMult > 1 ? ` 🌦️+${Math.round((wElMult - 1) * 100)}%` : wElMult < 1 ? ` 🌦️${Math.round((wElMult - 1) * 100)}%` : "";
  const shieldNote = guardBlock < 1 ? " 🛡️ป้องกัน 35%!" : "";
  defSideEl.insertAdjacentHTML("beforeend", `<div class="cs-hit-badge">${isMiss ? "MISS! หมอกบังตา" : `HIT! -${dmg}${tagText}${wElNote}${shieldNote}${wStunNote}`}</div>`);
  overlay.querySelector(`#cs-bar-${defSide}`).innerHTML = renderSegs(defender.hp, defender.maxHp);
  overlay.querySelector(`#cs-hp-${defSide}`).textContent = String(defender.hp);
  overlay.querySelector("#cs-banner").textContent = isMiss
    ? `🌫️ ${attacker.name} โจมตี ${defender.name} พลาด! (หมอกลดความแม่นยำ -10%)`
    : `💥 ${attacker.name} โจมตี ${defender.name} ลดเลือด -${dmg} (${prevHp} → ${defender.hp})${shieldNote}${tagText}${wElNote}${wStunNote}`;

  if (defender.hp <= 0) {
    // Row 7 (KO / Fallen down)
    const koSeq = defender.slicedDead?.length ? defender.slicedDead : [defender.poseFrames?.dead || defender.poseFrames?.hurt || defender.frames[0]];
    defEl.classList.add("hit-react");
    await playRow(defEl, koSeq, 58);
    defEl.classList.remove("hit-react");
  } else {
    if (guardBlock < 1 && defender.slicedGuard?.length) {
      await playRow(defEl, defender.slicedGuard, 42);
    } else if (defender.slicedHurt?.length) {
      defEl.classList.add("hit-react");
      await playRow(defEl, defender.slicedHurt, 42);
      defEl.classList.remove("hit-react");
    } else {
      if (defender.poseFrames?.hurt) defEl.src = defender.poseFrames.hurt;
      defEl.classList.add("hit-react");
      await wait(420);
      defEl.classList.remove("hit-react");
    }
    defEl.src = defender.frames[0];
  }

  atkEl.classList.remove("lunge-atk");
  atkEl.src = attacker.frames[0];

  // Hit #2: Guardian attacks from behind using Row 4 (Attack) + Row 5 (Skill) TWICE!
  if (attacker.side === "player" && guardObj && defender.hp > 0) {
    await wait(160);
    const gEl = overlay.querySelector("#cs-guardian-back");
    const gDmg = Math.max(12, Math.round(Number(guardObj.power || 42) * 0.75 * elRes.mult));
    const midHp = defender.hp;
    defender.hp = Math.max(0, defender.hp - gDmg);
    syncUnitTroops(defender);
    gEl?.classList.add("lunge-atk");
    const gFxUrl = GUARDIAN_FX_MAP[guardObj.id] || "./assets/effects/guardian/impact.png";
    if (gEl && gFrames?.attack?.length) {
      await playRow(gEl, gFrames.attack, 42);
    }
    // Cast Skill (Row 5) twice!
    const slicedKruFx = kruPowerUrl ? await sliceEffectSheet(kruPowerUrl) : [];
    for (let cast = 1; cast <= 2; cast++) {
      spawnCutsceneFx(defSideEl, gFxUrl, "cs-fx-burst");
      if (slicedKruFx.length) {
        const fxImg = document.createElement("img");
        fxImg.className = "cs-kru-power";
        fxImg.src = slicedKruFx[(cast - 1) % slicedKruFx.length];
        defSideEl?.appendChild(fxImg);
        setTimeout(() => fxImg.remove(), 680);
      }
      if (gEl && gFrames?.skill?.length) {
        await playRow(gEl, gFrames.skill, 42);
      } else {
        await wait(240);
      }
    }
    defSideEl.insertAdjacentHTML("beforeend", `<div class="cs-hit-badge" style="top:28%;">ผู้พิทักษ์! -${gDmg}</div>`);
    overlay.querySelector(`#cs-bar-${defSide}`).innerHTML = renderSegs(defender.hp, defender.maxHp);
    overlay.querySelector(`#cs-hp-${defSide}`).textContent = String(defender.hp);
    overlay.querySelector("#cs-banner").textContent = `🛡️ ${guardObj.name} โจมตีซ้ำ! ลดเลือด -${gDmg} (${midHp} → ${defender.hp})`;

    if (defender.hp <= 0) {
      // Row 7 (KO)
      const koSeq = defender.slicedDead?.length ? defender.slicedDead : [defender.poseFrames?.dead || defender.poseFrames?.hurt || defender.frames[0]];
      defEl.classList.add("hit-react");
      await playRow(defEl, koSeq, 60);
      defEl.classList.remove("hit-react");
    } else {
      defEl.classList.add("hit-react");
      if (defender.slicedHurt?.length) await playRow(defEl, defender.slicedHurt, 42);
      else {
        if (defender.poseFrames?.hurt) defEl.src = defender.poseFrames.hurt;
        await wait(420);
      }
      defEl.classList.remove("hit-react");
      defEl.src = defender.frames[0];
    }
    gEl?.classList.remove("lunge-atk");
    if (gEl && gFrames?.idle?.[0]) gEl.src = gFrames.idle[0];
  }

  // Enemy Boss Guardian always assists enemy attacks & counterattacks with a random status effect!
  const triggerBossAssist = async (targetPlayer, sourceEnemy, pSideKey, eSideKey) => {
    if (!targetPlayer || targetPlayer.hp <= 0) return;
    await wait(200);
    const bEl = overlay.querySelector("#cs-enemy-guardian-back");
    if (bEl) {
      const skillRes = await sliceSpriteSheet(DEMON_LORD_SKILL_IMG, cfg);
      if (skillRes.frames[0]) bEl.src = skillRes.frames[0];
      bEl.classList.add("lunge-atk");
    }
    await wait(150);
    const { eff, bDmg, extra } = applyBossStatusEffect(targetPlayer, sourceEnemy);
    const pActor = overlay.querySelector(`#cs-actor-${pSideKey}`);
    const pSideEl = overlay.querySelector(`.cs-side.${pSideKey}`);
    if (targetPlayer.poseFrames?.hurt && pActor) pActor.src = targetPlayer.poseFrames.hurt;
    pActor?.classList.add("hit-react");
    spawnCutsceneFx(pSideEl, ATK_FX_MAP[sourceEnemy?.element] || "./assets/effects/guardian/fireball.png", "cs-fx-burst");
    pSideEl?.insertAdjacentHTML("beforeend", `<div class="cs-hit-badge" style="top:26%;font-size:26px;">${eff.icon} ${eff.label.split("!")[0]} -${bDmg}</div>`);
    overlay.querySelector(`#cs-bar-${pSideKey}`).innerHTML = renderSegs(targetPlayer.hp, targetPlayer.maxHp);
    overlay.querySelector(`#cs-hp-${pSideKey}`).textContent = String(targetPlayer.hp);
    if (eff.id === "lifesteal") {
      overlay.querySelector(`#cs-bar-${eSideKey}`).innerHTML = renderSegs(sourceEnemy.hp, sourceEnemy.maxHp);
      overlay.querySelector(`#cs-hp-${eSideKey}`).textContent = String(sourceEnemy.hp);
    }
    overlay.querySelector("#cs-banner").textContent = `😈 ผู้พิทักษ์ศัตรู: ${eff.icon} ${eff.label}${extra} (-${bDmg})`;
    await wait(640);
    bEl?.classList.remove("lunge-atk");
    pActor?.classList.remove("hit-react");
    if (pActor) pActor.src = targetPlayer.frames[0];
  };

  if (hasDemonLord && attacker.side === "enemy" && defender.hp > 0) {
    await triggerBossAssist(defender, attacker, defSide, atkSide);
    const liveEn = units.filter((u) => u.side === "enemy" && u.hp > 0);
    if (liveEn.length) {
      const idx = liveEn.findIndex((u) => u.id === demonLordOwnerId);
      demonLordOwnerId = liveEn[(idx + 1) % liveEn.length].id;
    }
  }

  const dist = Math.abs(attacker.r - defender.r) + Math.abs(attacker.c - defender.c);
  if (defender.hp > 0 && dist <= (defender.atkRange || 1)) {
    await wait(220);
    const gEl = overlay.querySelector("#cs-guardian-back");
    if (attacker.side === "player" && guardObj && gEl) {
      gEl.classList.add("guard-front");
      if (gFrames?.guard?.length) gEl.src = gFrames.guard[2] || gFrames.guard[0];
    }
    const atkDefBonus = attacker.side === "player" ? leftDef : rightDef;
    const cElRes = getElementalMultiplier(defender.element, attacker.element);
    const cBlock = attacker.side === "player" && guardObj ? 0.65 : 1;
    const cDmg = Math.max(5, Math.round((Math.round(defender.atk * 0.8 * cElRes.mult) - atkDefBonus * 3) * cBlock));
    const prevAtk = attacker.hp;
    attacker.hp = Math.max(0, attacker.hp - cDmg);
    syncUnitTroops(attacker);
    defEl.classList.add("lunge-atk");
    if (defender.element) {
      spawnCutsceneFx(defSideEl, ATK_FX_MAP[defender.element] || CLASS_FX_MAP[defender.classId], "cs-fx-aura");
    }
    if (cBlock < 1 && atkEl && attacker.slicedGuard?.length) {
      atkEl.src = attacker.slicedGuard[2] || attacker.slicedGuard[0];
    }
    const cAtkSeq = defender.slicedAttack?.length ? defender.slicedAttack : [defender.poseFrames?.attack || defender.frames[0]];
    await playRow(defEl, cAtkSeq, 48);
    const cElBurst = ATK_FX_MAP[defender.element] || "";
    const cClsBurst = CLASS_FX_MAP[defender.classId] || "./assets/effects/impact.png";
    if (cElBurst) spawnCutsceneFx(atkSideEl, cElBurst, "cs-fx-burst");
    if (cClsBurst) spawnCutsceneFx(atkSideEl, cClsBurst, "cs-fx-burst");
    const cNote = cBlock < 1 ? " 🛡️กัน 35%!" : "";
    atkSideEl.insertAdjacentHTML("beforeend", `<div class="cs-hit-badge">สวนกลับ! -${cDmg}${cNote}</div>`);
    overlay.querySelector(`#cs-bar-${atkSide}`).innerHTML = renderSegs(attacker.hp, attacker.maxHp);
    overlay.querySelector(`#cs-hp-${atkSide}`).textContent = String(attacker.hp);
    overlay.querySelector("#cs-banner").textContent = `⚡ ${defender.name} สวนกลับ ${attacker.name} ลดเลือด -${cDmg} (${prevAtk} → ${attacker.hp})${cNote}`;
    if (attacker.hp <= 0) {
      const koSeq = attacker.slicedDead?.length ? attacker.slicedDead : [attacker.poseFrames?.dead || attacker.poseFrames?.hurt || attacker.frames[0]];
      atkEl.classList.add("hit-react");
      await playRow(atkEl, koSeq, 58);
      atkEl.classList.remove("hit-react");
    } else if (cBlock < 1 && attacker.slicedGuard?.length) {
      await playRow(atkEl, attacker.slicedGuard, 42);
    } else {
      atkEl.classList.add("hit-react");
      if (attacker.slicedHurt?.length) await playRow(atkEl, attacker.slicedHurt, 42);
      else {
        if (attacker.poseFrames?.hurt) atkEl.src = attacker.poseFrames.hurt;
        await wait(420);
      }
      atkEl.classList.remove("hit-react");
    }
    defEl.classList.remove("lunge-atk");
    defEl.src = defender.frames[0];
    if (hasDemonLord && defender.side === "enemy" && attacker.hp > 0) {
      await triggerBossAssist(attacker, defender, atkSide, defSide);
      const liveEn = units.filter((u) => u.side === "enemy" && u.hp > 0);
      if (liveEn.length) {
        const idx = liveEn.findIndex((u) => u.id === demonLordOwnerId);
        demonLordOwnerId = liveEn[(idx + 1) % liveEn.length].id;
      }
    }
  } else {
    await wait(360);
  }
  overlay.remove();
  vp.querySelector("#weather-fx-layer")?.classList.remove("is-cutscene");
}

async function performEngageWindup(attacker, target) {
  const atkEl = root.querySelector(`[data-unit-id="${attacker.id}"]`);
  const atkImg = atkEl?.querySelector("img");
  if (atkEl) {
    const face = target.c >= attacker.c ? 1 : -1;
    attacker.facing = face;
    if (atkImg) {
      atkImg.classList.toggle("flip", face < 0);
      atkImg.src = attacker.poseFrames?.attack || attacker.frames[Math.min(3, attacker.frames.length - 1)] || attacker.frames[0];
    }
    atkEl.classList.add(face >= 0 ? "engage-right" : "engage-left");
  }
  await new Promise((r) => setTimeout(r, 340));
  if (atkEl) {
    atkEl.classList.remove("engage-right", "engage-left");
    if (atkImg) atkImg.src = attacker.frames[0];
  }
}

async function performTileStrike(attacker, target, isSkill) {
  if (busy || !attacker || !target || target.hp <= 0) return;
  const confirmed = await askCombatConfirm(attacker, target, isSkill);
  if (!confirmed) {
    if (attacker.moved && !attacker.acted && attacker._prevR !== undefined && attacker._prevC !== undefined) {
      attacker.r = attacker._prevR;
      attacker.c = attacker._prevC;
      attacker.facing = attacker._prevFacing ?? attacker.facing;
      attacker.moved = false;
      selectedUnitId = attacker.id;
      selectedCell = grid[attacker.r]?.[attacker.c] || null;
      computeHighlightsForSelected();
      renderMap();
    }
    return;
  }

  // Phase 1: Walk step-by-step along path
  const approachPath = attackApproachMap.get(`${target.r},${target.c}`);
  if (Array.isArray(approachPath) && approachPath.length > 1) {
    await walkUnitAlongPath(attacker, approachPath, true);
  }
  // Phase 2: Engage / Windup on board before cutscene
  busy = true;
  await performEngageWindup(attacker, target);
  // Phase 3: Cutscene (unchanged!)
  attacker.acted = true;
  await playCombatCutscene(attacker, target, isSkill);
  busy = false;
  selectedUnitId = null;
  actionMode = "move";
  computeHighlightsForSelected();
  renderMap();
  checkBattleEnd();
}

function showKruPowerSplash(guardObj) {
  const vp = root.querySelector("#vp-16x9");
  if (!vp || !guardObj) return;
  vp.querySelector("#tac-kru-splash")?.remove();
  const img = standPreviewImg(getStandsList(), guardObj.id);
  const fx = KRU_POWER_MAP[guardObj.id] || KRU_POWER_MAP.math;
  const el = document.createElement("div");
  el.className = "tac-kru-splash";
  el.id = "tac-kru-splash";
  el.innerHTML = `
    <div class="tac-kru-splash-inner">
      <img class="tac-kru-splash-teacher" src="${BLANK_PX}" data-slice-src="${esc(img)}" alt="${esc(guardObj.name)}">
      <img class="tac-kru-splash-fx" src="${BLANK_PX}" alt="">
    </div>
  `;
  vp.appendChild(el);
  hydrateSlicedImages(el, cfg);
  const fxEl = el.querySelector(".tac-kru-splash-fx");
  const tEl = el.querySelector(".tac-kru-splash-teacher");
  // Slice FX sheet to remove black box background & animate single frames
  sliceEffectSheet(fx).then((frames) => {
    if (!fxEl || !frames?.length) return;
    let i = 0;
    fxEl.src = frames[0];
    const tm = setInterval(() => {
      if (!el.isConnected) { clearInterval(tm); return; }
      i = (i + 1) % frames.length;
      fxEl.src = frames[i];
    }, 110);
  });
  // Animate teacher Row 5 (skill) from 8x10 sheet if available
  const isSci = guardObj.id === "science";
  const gMap = { pe: "sport", language: "eng" };
  const tFile = gMap[guardObj.id] || guardObj.id;
  const tUrl = isSci ? "./assets/teachers/stands/science.png" : `./assets/teachers/stands/sheets-8x10/${tFile}.png`;
  sliceSpriteSheet(tUrl, cfg, { cols: 8, rows: isSci ? 7 : 10 }).then((res) => {
    const skillRow = (res.frames || []).slice(32, 40);
    if (!tEl || !skillRow.length) return;
    tEl.removeAttribute("data-slice-src");
    let ti = 0;
    tEl.src = skillRow[0];
    const ttm = setInterval(() => {
      if (!el.isConnected) { clearInterval(ttm); return; }
      ti = (ti + 1) % skillRow.length;
      tEl.src = skillRow[ti];
    }, 95);
  });
  setTimeout(() => el.remove(), 1100);
}

function openGuardianOrSkillModal(userUnit) {
  const vp = root.querySelector("#vp-16x9");
  if (!vp || !userUnit) return;
  vp.querySelector("#tac-battle-guardians")?.remove();
  const stands = getStandsList();
  const picks = (armyDraft.guardians || []).slice(0, 2).map((gid) => stands.find((s) => s.id === gid)).filter(Boolean);

  const bg = document.createElement("div");
  bg.className = "tac-confirm-bg";
  bg.id = "tac-battle-guardians";
  bg.innerHTML = `
    <div class="tac-confirm-card" style="width:min(92%,460px);" data-ui-win="popup">
      <h3 style="margin:0 0 6px;color:#fde68a;">🛡️ เลือกผู้พิทักษ์หนุนหลัง (${esc(userUnit.name)})</h3>
      <div class="shop-grid" style="grid-template-columns:repeat(auto-fit,minmax(130px,1fr));margin:10px 0;">
        ${picks.map((st) => {
          const isActive = activeGuardianId === st.id;
          const img = standPreviewImg(stands, st.id);
          return `
            <button type="button" class="shop-card ${isActive ? "equipped" : ""}" style="cursor:pointer;" data-summon-guard="${esc(st.id)}">
              <img src="${BLANK_PX}" data-slice-src="${esc(img)}" alt="">
              <b style="color:#fde68a;">${esc(st.name)}</b>
              <small style="color:#7dd3fc;">${isActive ? "⏹️ กดเพื่อหยุดอัญเชิญ" : `✦ ใช้พลัง (${esc(st.skill || "ผู้พิทักษ์")})`}</small>
            </button>
          `;
        }).join("")}
      </div>
      <div style="display:flex;gap:8px;justify-content:center;">
        <button type="button" id="use-class-skill-btn" class="tac-confirm-btn go" style="width:auto;padding:0 14px;" ${userUnit.sp >= 30 ? "" : "disabled"}>⚡ สกิลอาชีพ (${esc(userUnit.skillName)})</button>
        <button type="button" id="close-guard-btn" class="tac-confirm-btn cancel" style="width:100px;">ปิด</button>
      </div>
    </div>
  `;
  vp.appendChild(bg);
  bg.querySelectorAll("img[data-pet-thumb]").forEach((imgEl) => {
    const src = imgEl.getAttribute("src");
    if (!src || src.startsWith("data:")) return;
    const loader = new Image();
    loader.crossOrigin = "anonymous";
    loader.onload = () => {
      try {
        const cw = Math.floor(loader.naturalWidth / 8);
        const ch = Math.floor(loader.naturalHeight / 10);
        const cv = document.createElement("canvas");
        cv.width = cw; cv.height = ch;
        cv.getContext("2d").drawImage(loader, 0, 0, cw, ch, 0, 0, cw, ch);
        imgEl.src = cv.toDataURL("image/png");
      } catch {}
    };
    loader.src = src;
  });
  hydrateSlicedImages(bg, cfg);
  bg.querySelector("#close-guard-btn").onclick = () => bg.remove();
  bg.querySelector("#use-class-skill-btn").onclick = () => {
    bg.remove();
    actionMode = "skill";
    computeHighlightsForSelected();
    renderMap();
  };
  bg.querySelectorAll("[data-summon-guard]").forEach((btn) => {
    btn.onclick = () => {
      const gid = btn.dataset.summonGuard;
      const stObj = stands.find((s) => s.id === gid);
      bg.remove();
      if (!stObj) return;
      activeGuardianId = activeGuardianId === gid ? "" : gid;
      renderMap();
      if (activeGuardianId) {
        const unitEl = root.querySelector(`[data-unit-id="${esc(userUnit.id)}"]`);
        if (unitEl) {
          unitEl.classList.add("summoning");
          setTimeout(() => unitEl.classList.remove("summoning"), 1000);
        }
        showKruPowerSplash(stObj);
      }
    };
  });
}

function openBattlePetPicker(userUnit) {
  const vp = root.querySelector("#vp-16x9");
  if (!vp || petCooldown > 0) return;
  const actor = userUnit || units.find((u) => u.side === "player" && u.hp > 0);
  if (!actor) return;
  vp.querySelector("#tac-battle-pets")?.remove();
  const ownedPets = (profile.pets || ["dog"]).map((id) => PET_CATALOG.find((p) => p.id === id)).filter(Boolean);
  const bg = document.createElement("div");
  bg.className = "tac-confirm-bg";
  bg.id = "tac-battle-pets";
  bg.innerHTML = `
    <div class="tac-confirm-card" style="width:min(92%,460px);" data-ui-win="popup">
      <h3 style="margin:0 0 6px;color:#fde68a;">🐾 สัตว์เลี้ยงช่วยสู้ (สุ่มจิกกัด / ช่วยทีม)</h3>
      <div class="shop-grid" style="grid-template-columns:repeat(auto-fit,minmax(120px,1fr));margin:10px 0;">
        ${ownedPets.map((p) => {
          const pLv = Math.max(1, Number(profile.petLevels?.[p.id] || 1));
          const bonus = (pLv - 1) * 4;
          return `
            <button type="button" class="shop-card ${profile.equippedPet === p.id ? "equipped" : ""}" style="cursor:pointer;" data-use-pet="${p.id}">
              <img src="${esc(p.image)}" data-pet-thumb="1" alt="" style="width:64px;height:64px;object-fit:contain;border-radius:8px;">
              <b style="color:#fde68a;font-size:11px;">${esc(p.name)} (Lv.${pLv})</b>
              <small style="color:#7dd3fc;font-size:9.5px;">${esc(p.desc)}${bonus ? ` (+${bonus})` : ""}</small>
            </button>
          `;
        }).join("")}
      </div>
      <button type="button" id="close-pet-btn" class="tac-confirm-btn cancel" style="width:120px;">ปิด</button>
    </div>
  `;
  vp.appendChild(bg);
  bg.querySelectorAll("img[data-pet-thumb]").forEach((imgEl) => {
    const src = imgEl.getAttribute("src");
    if (!src || src.startsWith("data:")) return;
    const loader = new Image();
    loader.crossOrigin = "anonymous";
    loader.onload = () => {
      try {
        const cw = Math.floor(loader.naturalWidth / 8);
        const ch = Math.floor(loader.naturalHeight / 10);
        const cv = document.createElement("canvas");
        cv.width = cw; cv.height = ch;
        cv.getContext("2d").drawImage(loader, 0, 0, cw, ch, 0, 0, cw, ch);
        imgEl.src = cv.toDataURL("image/png");
      } catch {}
    };
    loader.src = src;
  });
  bg.querySelector("#close-pet-btn").onclick = () => bg.remove();
  bg.querySelectorAll("[data-use-pet]").forEach((btn) => {
    btn.onclick = () => {
      const p = PET_CATALOG.find((x) => x.id === btn.dataset.usePet);
      bg.remove();
      if (!p) return;
      profile.equippedPet = p.id;
      const pLv = Math.max(1, Number(profile.petLevels?.[p.id] || 1));
      const pwr = p.power + (pLv - 1) * 4;
      petCooldown = 2;
      if (p.mode === "heal") {
        units.filter((u) => u.side === "player" && u.hp > 0).forEach((u) => {
          u.hp = Math.min(u.maxHp, u.hp + pwr);
          syncUnitTroops(u);
        });
      } else if (p.mode === "shield") {
        actor.wardPct = (actor.wardPct || 0) + 30;
      } else {
        const liveEnemies = units.filter((e) => e.side === "enemy" && e.hp > 0);
        const rndEnemy = liveEnemies[Math.floor(Math.random() * liveEnemies.length)];
        if (rndEnemy) {
          rndEnemy.hp = Math.max(0, rndEnemy.hp - pwr);
          syncUnitTroops(rndEnemy);
        }
        if (p.heal) { actor.hp = Math.min(actor.maxHp, actor.hp + p.heal); syncUnitTroops(actor); }
        if (p.sp) actor.sp = Math.min(actor.maxSp, actor.sp + p.sp);
      }
      renderMap();
      showTurnBanner(`🐾 ${p.name} (Lv.${pLv}): จิกกัดช่วยสู้! (CD 2 เทิร์น)`, false);
      checkBattleEnd();
    };
  });
}

function openBattleItemPicker(userUnit) {
  const vp = root.querySelector("#vp-16x9");
  if (!vp || !userUnit) return;
  vp.querySelector("#tac-battle-items")?.remove();
  const bg = document.createElement("div");
  bg.className = "tac-confirm-bg";
  bg.id = "tac-battle-items";
  bg.innerHTML = `
    <div class="tac-confirm-card" style="width:min(92%,460px);" data-ui-win="popup">
      <h3 style="margin:0 0 6px;color:#fde68a;">🧪 เลือกไอเทมในกระเป๋า (${esc(userUnit.name)})</h3>
      <div class="shop-grid" style="grid-template-columns:repeat(auto-fill,minmax(120px,1fr));margin:10px 0;">
        ${battleBag.length
          ? battleBag.map((it) => `
              <button type="button" class="shop-card" style="cursor:pointer;" data-use-bag="${esc(it.id)}" ${it.qty <= 0 ? "disabled" : ""}>
                <img src="${esc(it.image)}" alt="" onerror="this.src='./assets/items/energy-drink.png'">
                <b style="color:#fde68a;">${esc(it.name)}</b>
                <small style="color:#4ade80;">เหลือ ${it.qty}</small>
              </button>
            `).join("")
          : `<div style="grid-column:1/-1;padding:16px;color:#94a3b8;">ไม่มีไอเทมในกระเป๋า</div>`}
      </div>
      <button type="button" id="close-bag-btn" class="tac-confirm-btn cancel" style="width:120px;">ปิด</button>
    </div>
  `;
  vp.appendChild(bg);
  bg.querySelectorAll("img[data-pet-thumb]").forEach((imgEl) => {
    const src = imgEl.getAttribute("src");
    if (!src || src.startsWith("data:")) return;
    const loader = new Image();
    loader.crossOrigin = "anonymous";
    loader.onload = () => {
      try {
        const cw = Math.floor(loader.naturalWidth / 8);
        const ch = Math.floor(loader.naturalHeight / 10);
        const cv = document.createElement("canvas");
        cv.width = cw; cv.height = ch;
        cv.getContext("2d").drawImage(loader, 0, 0, cw, ch, 0, 0, cw, ch);
        imgEl.src = cv.toDataURL("image/png");
      } catch {}
    };
    loader.src = src;
  });
  bg.querySelector("#close-bag-btn").onclick = () => bg.remove();
  bg.querySelectorAll("[data-use-bag]").forEach((btn) => {
    btn.onclick = () => {
      const item = battleBag.find((x) => x.id === btn.dataset.useBag && x.qty > 0);
      bg.remove();
      if (!item) return;
      item.qty--;
      profile.inventory[item.id] = Math.max(0, Number(profile.inventory[item.id] || 0) - 1);
      saveProfile();
      if (item.category === "throwable") {
        const tgt = units.find((e) => e.side === "enemy" && e.hp > 0);
        if (tgt) tgt.hp = Math.max(0, tgt.hp - Math.max(25, item.power));
      } else {
        const heal = Math.max(35, Math.round(item.power * 0.4));
        userUnit.hp = Math.min(userUnit.maxHp, userUnit.hp + heal);
        userUnit.sp = Math.min(userUnit.maxSp, userUnit.sp + 25);
      }
      userUnit.acted = true;
      selectedUnitId = null;
      computeHighlightsForSelected();
      renderMap();
      checkBattleEnd();
    };
  });
}

async function runEnemyTurn() {
  if (busy) return;
  turnSide = "enemy";
  selectedUnitId = null;
  reachableMap = new Map();
  attackableKeys = new Set();
  renderMap();
  showTurnBanner(`เทิร์นศัตรู ${turnNum}`, true);
  await new Promise((r) => setTimeout(r, 950));

  const aliveEnemies = units.filter((u) => u.side === "enemy" && u.hp > 0);
  for (const en of aliveEnemies) {
    const aliveAllies = units.filter((u) => u.side === "player" && u.hp > 0);
    if (!aliveAllies.length) break;
    const nearest = aliveAllies.sort((a, b) => (Math.abs(a.r - en.r) + Math.abs(a.c - en.c)) - (Math.abs(b.r - en.r) + Math.abs(b.c - en.c)))[0];
    const blocked = new Set(units.filter((o) => o.hp > 0 && o.id !== en.id).map((o) => `${o.r},${o.c}`));
    const reach = computeReachableTiles(grid, en.r, en.c, en.moveRange, en.moveType, blocked);
    let bestTile = null;
    let bestDist = Math.abs(nearest.r - en.r) + Math.abs(nearest.c - en.c);
    for (const rec of reach.values()) {
      const d = Math.abs(nearest.r - rec.r) + Math.abs(nearest.c - rec.c);
      if (d < bestDist && d >= 1) {
        bestDist = d;
        bestTile = rec;
      }
    }
    if (bestTile && bestTile.path.length > 1) {
      await walkUnitAlongPath(en, bestTile.path);
    }
    const afterDist = Math.abs(nearest.r - en.r) + Math.abs(nearest.c - en.c);
    if (afterDist <= (en.atkRange || 1) && nearest.hp > 0) {
      busy = true;
      await playCombatCutscene(en, nearest, false);
      busy = false;
      renderMap();
    }
    if (checkBattleEnd()) return;
  }

  turnNum++;
  turnSide = "player";
  if (petCooldown > 0) petCooldown--;
  const turnWMod = getWeatherBattleMod(activeWeatherId, activeWeatherModsEnabled);
  for (const u of units) {
    u.acted = false;
    u.moved = false;
    if (u.side === "player" && u.hp > 0) {
      if (turnWMod.playerHealTurn) {
        u.hp = Math.min(u.maxHp, u.hp + turnWMod.playerHealTurn);
        syncUnitTroops(u);
      }
      if (turnWMod.spDelta) {
        u.sp = Math.max(0, Math.min(u.maxSp, Number(u.sp || 0) + turnWMod.spDelta));
      }
      if (u.poisonTurns > 0) {
        u.hp = Math.max(1, u.hp - 10);
        u.poisonTurns--;
        syncUnitTroops(u);
      }
      if (u.burnTurns > 0) {
        u.hp = Math.max(1, u.hp - 12);
        u.burnTurns--;
        syncUnitTroops(u);
      }
      if (u.stunned) {
        u.acted = true;
        u.moved = true;
        u.stunned = false;
      }
    }
  }
  renderMap();
  showTurnBanner(`เทิร์นฝ่ายเรา ${turnNum}`, false);
}

async function handleEndTurn() {
  if (busy) return;
  if (gameMode === "pvp" && !pvpBotMode) {
    if (turnSide === "player") {
      turnSide = "enemy";
      selectedUnitId = null;
      reachableMap = new Map();
      attackableKeys = new Set();
      for (const u of units) {
        if (u.side === "enemy" && u.hp > 0) {
          u.acted = false;
          u.moved = false;
        }
      }
      renderMap();
      showTurnBanner(`🆚 เทิร์น ${pvpP2Name} (Turn ${turnNum})`, true);
      return;
    }
    // P2 ends turn -> back to P1
    turnNum++;
    turnSide = "player";
    selectedUnitId = null;
    reachableMap = new Map();
    attackableKeys = new Set();
    if (petCooldown > 0) petCooldown--;
    for (const u of units) {
      u.acted = false;
      u.moved = false;
    }
    renderMap();
    showTurnBanner(`⚔️ เทิร์น ${playerName} (Turn ${turnNum})`, false);
    return;
  }
  await runEnemyTurn();
}

function checkBattleEnd() {
  const alliesLeft = units.some((u) => u.side === "player" && u.hp > 0);
  const enemiesLeft = units.some((u) => u.side === "enemy" && u.hp > 0);
  if (alliesLeft && enemiesLeft) return false;
  const vp = root.querySelector("#vp-16x9");
  if (!vp) return true;
  const win = alliesLeft && !enemiesLeft;
  const enemiesDefeated = units.filter((u) => u.side === "enemy" && u.hp <= 0).length;
  const modeKey = gameMode === "pvp" ? "pvp" : "solo";
  const earnedPts = win ? (150 + enemiesDefeated * 30 + (gameMode === "pvp" ? 100 : 0)) : (enemiesDefeated * 15 + 10);
  recordLeaderboardScore(modeKey, earnedPts, win);

  if (win) {
    const moneyLv = Math.max(1, Number(profile.moneyLv || 1));
    const rewardCoins = 150 + (moneyLv - 1) * 30;
    profile.coins = Number(profile.coins || 0) + rewardCoins;
    saveProfile();
  }
  const nextStageNum = (currentStageNum % 10) + 1;
  const modal = document.createElement("div");
  modal.className = "cutscene-backdrop";
  modal.innerHTML = `
    <div class="login-box" data-ui-win="result">
      <h1>${win ? (gameMode === "pvp" ? `🏆 ${esc(playerName)} ชนะ PVP!` : `🏆 ชนะด่านที่ ${currentStageNum}!`) : (gameMode === "pvp" ? `🏆 ${esc(pvpP2Name)} ชนะ PVP!` : "💀 พ่ายแพ้")}</h1>
      <p style="font-weight:700;">จบการรบใน Turn ${turnNum} · +${earnedPts} คะแนน${win ? " · +150 💰" : ""}</p>
      <div style="display:flex;gap:8px;justify-content:center;flex-wrap:wrap;">
        ${win && gameMode !== "pvp" ? `<button type="button" id="res-next-stage" class="login-play-btn" style="background:#16a34a;">▶ ด่านที่ ${nextStageNum} / 10</button>` : ""}
        <button type="button" id="res-retry" class="login-play-btn">🔄 เล่นอีกครั้ง</button>
        <button type="button" id="res-lb" class="login-play-btn" style="background:#b45309;">🏆 ตารางอันดับ</button>
        <button type="button" id="res-army" class="login-play-btn" style="background:#1d4ed8;">🎖️ จัดทัพใหม่</button>
      </div>
    </div>
  `;
  vp.appendChild(modal);
  applyScreenUiConfig(modal, "result", cfg);
  modal.querySelector("#res-next-stage")?.addEventListener("click", () => {
    const stages = enabled(cfg.stages || []);
    const nextRandNum = pickRandomStageNum();
    const nextObj = stages.length ? stages[Math.floor(Math.random() * stages.length)] : null;
    openBattle(nextObj?.id || currentStage.id, nextRandNum);
  });
  modal.querySelector("#res-retry").onclick = () => openBattle(currentStage.id, pickRandomStageNum());
  modal.querySelector("#res-lb").onclick = () => openLeaderboardModal(modeKey);
  modal.querySelector("#res-army").onclick = renderArmySetup;
  return true;
}

function renderMap() {
  const stageBg = currentStage._bg || currentStage.background || "./assets/stages/001.jpeg";
  const pathKeys = new Set(previewPath.map((p) => `${p.r},${p.c}`));
  const activeSide = gameMode === "pvp" && !pvpBotMode ? turnSide : "player";
  const oppSide = activeSide === "player" ? "enemy" : "player";
  const selUnit = selectedUnitId ? units.find((u) => u.id === selectedUnitId && u.hp > 0) : null;
  const canAct = !busy && turnSide === activeSide && selUnit && selUnit.side === activeSide && !selUnit.acted;
  const alivePlayers = units.filter((u) => u.side === "player" && u.hp > 0);

  let endArrowHtml = "";
  const polysHtml = grid
    .flat()
    .map((cell) => {
      const cellGeo = perspectiveCell(cell.r, cell.c, gridCols, gridRows, stageQuad, stageMinScale, stageMaxScale);
      const pts = cellGeo.corners.map((p) => `${(p.x * 10).toFixed(1)},${(p.y * 5.625).toFixed(1)}`).join(" ");
      const key = `${cell.r},${cell.c}`;
      const isReach = reachableMap.has(key) && !(selUnit && selUnit.r === cell.r && selUnit.c === cell.c);
      const isAtk = attackableKeys.has(key);
      const isPath = pathKeys.has(key);
      const isEndPath = previewPath.length > 1 && previewPath[previewPath.length - 1].r === cell.r && previewPath[previewPath.length - 1].c === cell.c;
      if (isEndPath) {
        endArrowHtml = `<span class="tac-path-arrow" style="left:${cellGeo.cx}%;top:${cellGeo.cy}%;">➤</span>`;
      }
      return `<polygon class="tile-poly ${isReach ? "reachable" : ""} ${isAtk ? "attackable" : ""} ${isPath ? "path-step" : ""}" data-r="${cell.r}" data-c="${cell.c}" points="${pts}" stroke-linejoin="round"/>`;
    })
    .join("");

  let feetAurasHtml = "";
  const unitsHtml = units
    .filter((u) => u.hp > 0 || u.side === "player")
    .map((u) => {
      const pt = perspectivePoint(u.r + 0.5, u.c + 0.5, gridCols, gridRows, stageQuad, stageMinScale, stageMaxScale);
      const isSel = selectedUnitId === u.id;
      const elInfo = u.element ? ELEMENTS[u.element] : null;
      const hpPct = Math.max(0, Math.min(100, Math.round((u.hp / Math.max(1, u.maxHp)) * 100)));
      const isMyTeam = u.side === activeSide;
      const hpCls = u.hp <= 0 ? "hp-black" : (isMyTeam ? "hp-green" : "hp-red");
      const statusIco = u.hp <= 0 ? "💀" : u.stunned ? "💫" : u.poisonTurns > 0 ? "☠️" : u.burnTurns > 0 ? "🔥" : "";
      const visAlpha = u.side === "enemy" ? getEnemyVisibilityAlpha(u) : 1;
      const feetFxUrl = u.hp > 0 && u.element && visAlpha > 0 ? resolveEffectUrl(FEET_FX_MAP[u.element] || "", u.element) : "";
      const reviveFxUrl = u.hp > 0 && visAlpha > 0 && u._justRevivedAt && Date.now() - u._justRevivedAt < 1800 ? resolveEffectUrl(FEET_FX_MAP.absorption, "absorption") : "";
      if (feetFxUrl) {
        const ready = getReadyFxFrames(feetFxUrl);
        const fSrc = ready?.length ? ready[fxFrameTick % ready.length] : BLANK_PX;
        feetAurasHtml += `<img class="tac-feet-fx" data-fx-url="${esc(feetFxUrl)}" src="${fSrc}" alt="" style="left:${pt.x}%;top:${pt.y.toFixed(2)}%;opacity:${visAlpha};transform:translate(-50%,-50%) scale(${pt.scale.toFixed(3)});visibility:${ready?.length ? "visible" : "hidden"};">`;
      }
      if (reviveFxUrl) {
        const readyR = getReadyFxFrames(reviveFxUrl);
        const rSrc = readyR?.length ? readyR[fxFrameTick % readyR.length] : BLANK_PX;
        feetAurasHtml += `<img class="tac-feet-fx" data-fx-url="${esc(reviveFxUrl)}" src="${rSrc}" alt="" style="left:${pt.x}%;top:${(pt.y + 0.6).toFixed(2)}%;opacity:${visAlpha};transform:translate(-50%,-50%) scale(${pt.scale.toFixed(3)});visibility:${readyR?.length ? "visible" : "hidden"};">`;
      }
      return `
        <div class="tac-unit ${u.side} ${isSel ? "selected" : ""} ${u.acted ? "acted" : ""} ${u.hp <= 0 ? "fallen" : ""}"
             data-unit-id="${esc(u.id)}"
             style="left:${pt.x}%;top:${pt.y}%;z-index:${pt.z};opacity:${visAlpha};transition:opacity 0.25s ease;pointer-events:${visAlpha > 0 ? "auto" : "none"};transform:translate(-50%,-88%) scale(${pt.scale.toFixed(3)});">
          ${statusIco ? `<span class="tac-unit-status-ico">${statusIco}</span>` : ""}
          <div class="tac-unit-hp-bar"><div class="tac-unit-hp-fill ${hpCls}" style="width:${hpPct}%"></div></div>
          <div class="tac-unit-ring" data-pick-unit="${esc(u.id)}"></div>
          <img class="tac-unit-sprite ${u.facing < 0 ? "flip" : ""}"
               data-unit-img="${esc(u.id)}"
               src="${esc(u.hp <= 0 ? (u.poseFrames?.dead || u.slicedDead?.[6] || u.slicedHurt?.[2] || u.frames[0]) : (u.frames[u.frameIdx] || u.frames[0]))}"
               alt="${esc(u.name)}">
          <span class="tac-unit-role">${esc(u.roleLabel)}</span>
        </div>
      `;
    })
    .join("");

  const uHpPct = selUnit ? Math.round((selUnit.hp / selUnit.maxHp) * 100) : 0;
  const uSpPct = selUnit ? Math.round((selUnit.sp / selUnit.maxSp) * 100) : 0;
  const totalTeamHp = alivePlayers.reduce((sum, p) => sum + Math.max(0, p.hp), 0);
  const totalTeamMaxHp = Math.max(1, units.filter((u) => u.side === "player").reduce((sum, p) => sum + p.maxHp, 0));
  const totalHpPct = Math.max(0, Math.round((totalTeamHp / totalTeamMaxHp) * 100));
  const isCustomAvatar = Boolean(profile.avatar && profile.avatar.startsWith("data:"));
  const p0Frame = alivePlayers[0]?.frames?.[0];
  const leaderImg = isCustomAvatar ? profile.avatar : (p0Frame && p0Frame !== BLANK_PX ? p0Frame : BLANK_PX);

  const hasFallenAlly = units.some((u) => u.side === "player" && u.hp <= 0);

  root.innerHTML = `
    <div class="vp-outer">
      <div class="vp-16x9" id="vp-16x9">
        <img class="tac-stage-bg" src="${esc(stageBg)}" alt="" onerror="this.src='./assets/stages/001.jpeg'">
        ${hasFallenAlly ? `<div class="tac-ally-sos-toast">🆘 เพื่อนเจ็บ วิ่งมาช่วยเร็ว!</div>` : ""}

        <!-- Top-Left: Ornate Player Display Frame (player-display-frame.png) -->
        <div class="tac-player-tl">
          <img class="tac-player-avatar" ${isCustomAvatar ? "" : 'data-leader-fallback="1"'} src="${esc(leaderImg)}" alt="">
          <img class="tac-player-frame-bg" src="./assets/ui/ui-banner-wood.webp" alt="">
          <div class="tac-player-name">${esc(playerName)}</div>
          <div class="tac-total-hp-bar">
            <div class="tac-total-hp-fill ${totalHpPct < 30 ? "low" : ""}" style="width:${totalHpPct}%"></div>
            <div class="tac-player-totalhp">${totalTeamHp} / ${totalTeamMaxHp}</div>
          </div>
        </div>

        <!-- Bottom-Right: Compact Selected Unit Skill + Item + Pet Bar -->
        ${!selUnit && activeGuardianId ? (() => {
          const guardObj = getStandsList().find((s) => s.id === activeGuardianId);
          const guardImg = guardObj ? standPreviewImg(getStandsList(), guardObj.id) : "";
          return guardObj ? `
            <div class="tac-guard-chip" style="right:8px;bottom:8px;left:auto;">
              <img src="${BLANK_PX}" data-slice-src="${esc(guardImg)}" alt="">
              <span>🛡️ ${esc(guardObj.name)}</span>
              <button type="button" class="tac-guard-dismiss" id="btn-dismiss-guardian" title="หยุดอัญเชิญ">✕</button>
            </div>
          ` : "";
        })() : ""}
        <div class="tac-hud-unit-bl ${selUnit ? "" : "hidden"}" data-ui-win="popup">
          ${selUnit ? (() => {
            const guardObj = activeGuardianId ? getStandsList().find((s) => s.id === activeGuardianId) : null;
            const guardImg = guardObj ? standPreviewImg(getStandsList(), guardObj.id) : "";
            const coverBonus = getPropCoverBonus(selUnit);
            const uDef = Number(selUnit.def || 0) + getTerrainInfo(grid[selUnit.r][selUnit.c].terrain).defBonus + coverBonus;
            const uEl = ELEMENTS[selUnit.element || ""] || ELEMENTS[""];
            return `
            ${guardObj ? `
              <div class="tac-guard-chip">
                <img src="${BLANK_PX}" data-slice-src="${esc(guardImg)}" alt="">
                <span>🛡️ ${esc(guardObj.name)}</span>
                <button type="button" class="tac-guard-dismiss" id="btn-dismiss-guardian" title="หยุดอัญเชิญ">✕</button>
              </div>
            ` : ""}
            <img class="tac-info-portrait" src="${esc(selUnit.frames[0])}" alt="">
            <div class="tac-info-bars">
              <div class="tac-info-title">${esc(selUnit.name)}</div>
              <div class="tac-info-stat-pill">⚔️${selUnit.atk} · 🛡️${uDef}${coverBonus ? ` (+${coverBonus})` : ""} · ${uEl.icon}${uEl.name}</div>
              <div class="tac-info-bar-row"><span>❤️</span><div class="tac-info-bar"><div class="tac-info-bar-hp" style="width:${uHpPct}%"></div></div></div>
              <div class="tac-info-bar-row"><span>⚡</span><div class="tac-info-bar"><div class="tac-info-bar-sp" style="width:${uSpPct}%"></div></div></div>
            </div>
            ${selUnit.side === "player" ? `
              <button type="button" id="cmd-skill" class="tac-confirm-btn tac-btn-skill ${actionMode === "skill" ? "active-glow" : ""}" style="width:auto;min-width:58px;height:36px;padding:0 10px;font-size:11px;" data-ui-btn="hudSkill" title="${esc(selUnit.skillName || "ผู้พิทักษ์ / สกิล")}" aria-label="สกิล" ${canAct ? "" : "disabled"}>✦ สกิล</button>
              <button type="button" id="cmd-item" class="tac-confirm-btn tac-btn-item" style="width:auto;min-width:58px;height:36px;padding:0 10px;font-size:11px;" data-ui-btn="hudItem" title="ไอเทม" aria-label="ไอเทม" ${canAct ? "" : "disabled"}>🧪 ไอเทม</button>
            ` : ""}
          `;
          })() : ""}
        </div>

        <!-- Far-Right Above Unit Info: Pet Button (Lift/Throw paused; Cover DEF active) -->
        <button type="button" id="cmd-pet" class="tac-pet-btn" title="สัตว์เลี้ยงช่วยสู้" ${turnSide === "player" && !busy && petCooldown <= 0 ? "" : "disabled"}>
          🐾 สัตว์เลี้ยง${petCooldown > 0 ? ` (${petCooldown})` : ""}
        </button>

        <!-- Top-Right: Enemy Total HP Bar + Exit Image Button -->
        <div class="tac-hud-topright" style="display:flex;align-items:center;gap:8px;">
          ${(() => {
            const eUnits = units.filter((u) => u.side === "enemy");
            const eHp = eUnits.reduce((s, x) => s + Math.max(0, x.hp), 0);
            const eMax = Math.max(1, eUnits.reduce((s, x) => s + Math.max(1, x.maxHp), 0));
            const ePct = Math.round((eHp / eMax) * 100);
            return `
              <div style="min-width:114px;padding:5px 10px;background:url('./assets/ui/frames/bar-dark.png') center / 100% 100% no-repeat;border:none;filter:drop-shadow(0 4px 10px rgba(0,0,0,0.65));">
                <div style="display:flex;justify-content:space-between;font-size:10px;font-weight:900;color:#fecaca;margin-bottom:3px;">
                  <span>😈 ${esc(enemyLeaderName)}</span><span>${eHp} / ${eMax}</span>
                </div>
                <div style="height:6px;border-radius:999px;background:#0f172a;overflow:hidden;">
                  <div style="height:100%;width:${ePct}%;background:linear-gradient(90deg,#dc2626,#f87171);transition:width 0.25s ease;"></div>
                </div>
              </div>
            `;
          })()}
          ${gameMode === "pvp" ? `<button type="button" id="btn-pvp-bot" style="padding:5px 10px;border-radius:999px;border:1.5px solid #fde047;background:rgba(15,23,42,0.88);color:#fde047;font-size:11px;font-weight:800;cursor:pointer;">🆚 ${turnSide === "player" ? "P1" : "P2"} · 🤖 บอท: ${pvpBotMode ? "เปิด" : "ปิด"}</button>` : ""}
          <button type="button" id="btn-exit-game" class="ui13-btn ui20-exit" style="width:124px;height:42px;" data-ui-btn="hudExit" title="ออกจากเกม" aria-label="ออกจากเกม">ออกจากเกม</button>
        </div>

        <!-- Center: 4-Corner Perspective Grid Inside Courtyard Quad -->
        <main class="tac-stage-area">
          <div class="tac-iso-board" id="tac-iso-board">
            <svg class="tac-iso-svg" viewBox="0 0 1000 562.5" preserveAspectRatio="none" aria-hidden="true">
              ${polysHtml}
            </svg>
            ${endArrowHtml}
            ${feetAurasHtml}
            ${stageProps.map((p) => {
              const pt = perspectivePoint(p.r + 0.5, p.c + 0.5, gridCols, gridRows, stageQuad, stageMinScale, stageMaxScale);
              const sheetUrl = p.liftable ? "./assets/props/liftable-5x2.png" : "./assets/props/heavy-5x2.png";
              const frames = propFramesCache.get(sheetUrl);
              const src = frames?.[getPropSpriteIdx(p)] || BLANK_PX;
              return `<div class="tac-prop" data-prop-uid="${esc(p.uid)}" title="${esc(p.name)}" style="left:${pt.x}%;top:${pt.y}%;z-index:${pt.z};transform:translate(-50%,-82%) scale(${pt.scale.toFixed(3)});"><img src="${src}" alt="${esc(p.name)}"></div>`;
            }).join("")}
            ${unitsHtml}
          </div>
        </main>

        <!-- Layer 1: GPU-accelerated Foreground Overlay + Weather -->
        <div class="wf-layer-root" aria-hidden="true">
          <img class="wf-foreground-img" src="./assets/foreground/${["fg_01_mango_bougainvillea.png","fg_02_school_fence_pole.png","fg_03_thai_street_flags.png"][(currentStageNum - 1) % 3]}" alt="" decoding="async" style="opacity:0.88;">
        </div>
        <!-- DOM/CSS Weather & Vision Layer (pointer-events: none, zero canvas) -->
        ${buildWeatherOverlayHtml({
          weatherId: activeWeatherId,
          opacity: activeWeatherOpacity,
          image: activeWeatherImage,
          flashlightNear: activeFlashlightNear,
          flashlightFar: activeFlashlightFar,
          flashlightDarkness: activeFlashlightDarkness,
        })}
        ${(() => {
          const wDef = getWeatherDef(activeWeatherId);
          const tip = activeWeatherModsEnabled ? wDef.desc : `${wDef.name} (ปิดผลบัฟ/ดีบัฟแล้ว)`;
          return `<div class="weather-badge-pill" title="${esc(tip)}">${timeOfDay === "night" ? "🌙 กลางคืน (มอน+20%)" : "☀️ กลางวัน"} · ${wDef.icon} ${esc(wDef.name)}</div>`;
        })()}

        <!-- Bottom-Right: End Turn Image Button -->
        <div class="tac-hud-bottomright">
          <button type="button" id="btn-end-turn" class="tac-confirm-btn tac-btn-endturn" style="width:auto;min-width:128px;height:42px;padding:0 18px;font-size:14px;" data-ui-btn="hudEndTurn" title="จบเทิร์น" aria-label="จบเทิร์น" ${turnSide === activeSide && !busy ? "" : "disabled"}>⏭ จบเทิร์น</button>
        </div>
      </div>
    </div>
  `;

  applyGlobalUiTheme(cfg?.uiConfig);
  applyBattleHudConfig(root, cfg, "turn_based");
  hydrateSlicedImages(root, cfg);
  fitIsoBoard();
  const vpEl = root.querySelector("#vp-16x9");
  if (vpEl && activeWeatherId === "flashlight") {
    const focusU = selUnit || alivePlayers[0];
    const focusPt = focusU ? perspectivePoint(focusU.r + 0.5, focusU.c + 0.5, gridCols, gridRows, stageQuad, stageMinScale, stageMaxScale) : { x: 35, y: 60 };
    attachFlashlightTracking(vpEl, focusPt);
  }

  root.querySelector("#btn-exit-game").onclick = openExitConfirm;
  root.querySelector("#btn-end-turn").onclick = handleEndTurn;
  root.querySelector("#btn-pvp-bot")?.addEventListener("click", () => {
    pvpBotMode = !pvpBotMode;
    renderMap();
    if (pvpBotMode && turnSide === "enemy" && !busy) runEnemyTurn();
  });
  root.querySelector("#btn-dismiss-guardian")?.addEventListener("click", (ev) => {
    ev.stopPropagation();
    activeGuardianId = "";
    renderMap();
  });
  root.querySelector("#cmd-item")?.addEventListener("click", () => openBattleItemPicker(selUnit));
  root.querySelector("#cmd-pet")?.addEventListener("click", () => openBattlePetPicker(selUnit));
  root.querySelector("#btn-prop-act")?.addEventListener("click", () => {
    if (!selUnit || selUnit.side !== "player" || selUnit.hp <= 0) return;
    if (selUnit.holdingProp) {
      const prop = selUnit.holdingProp;
      const tr = getThrowRange(selUnit);
      const enemies = units
        .filter((u) => u.side === "enemy" && u.hp > 0 && Math.abs(u.r - selUnit.r) + Math.abs(u.c - selUnit.c) <= tr)
        .sort((a, b) => (Math.abs(a.r - selUnit.r) + Math.abs(a.c - selUnit.c)) - (Math.abs(b.r - selUnit.r) + Math.abs(b.c - selUnit.c)));
      selUnit.holdingProp = null;
      if (enemies.length) {
        const tgt = enemies[0];
        const dmg = Number(prop.throwDamage || 22);
        tgt.hp = Math.max(0, tgt.hp - dmg);
        syncUnitTroops(tgt);
        showTurnBanner(`💨 โยน${prop.name} โดน ${tgt.name} (-${dmg} HP)!`, false);
        checkBattleEnd();
      } else {
        const nr = Math.max(0, Math.min(gridRows - 1, selUnit.r));
        const nc = Math.max(0, Math.min(gridCols - 1, selUnit.c + 1));
        stageProps.push({ ...prop, r: nr, c: nc });
        showTurnBanner(`วาง${prop.name} ขวางทางแล้ว (+1 DEF)`, false);
      }
      renderMap();
    } else {
      const adj = getAdjacentLiftableProp(selUnit, stageProps);
      if (!adj) return;
      stageProps = stageProps.filter((p) => p.uid !== adj.uid);
      selUnit.holdingProp = adj;
      showTurnBanner(`ยก${adj.name} แล้ว! (ระยะโยน ${getThrowRange(selUnit)} ช่อง)`, false);
      renderMap();
    }
  });

  root.querySelector("#cmd-skill")?.addEventListener("click", () => {
    openGuardianOrSkillModal(selUnit);
  });

  root.querySelectorAll("[data-pick-unit]").forEach((el) => {
    el.onclick = (ev) => {
      ev.stopPropagation();
      const u = units.find((x) => x.id === el.dataset.pickUnit && x.hp > 0);
      if (!u) return;
      renderTerrainPill(grid[u.r][u.c], u);
      if (u.side === oppSide && selUnit && !selUnit.acted && attackableKeys.has(`${u.r},${u.c}`)) {
        performTileStrike(selUnit, u, actionMode === "skill");
        return;
      }
      selectUnit(u, "move");
    };
  });

  root.querySelectorAll(".tile-poly[data-r]").forEach((el) => {
    const r = Number(el.dataset.r);
    const c = Number(el.dataset.c);
    const key = `${r},${c}`;
    el.onmouseenter = () => {
      const occ = units.find((u) => u.hp > 0 && u.r === r && u.c === c);
      renderTerrainPill(grid[r][c], occ);
      if (selectedUnitId && actionMode === "move" && reachableMap.has(key)) {
        previewPath = reachableMap.get(key).path;
        root.querySelectorAll(".tile-poly.path-step").forEach((s) => s.classList.remove("path-step"));
        previewPath.forEach((step) => {
          root.querySelector(`.tile-poly[data-r="${step.r}"][data-c="${step.c}"]`)?.classList.add("path-step");
        });
      }
    };
    el.onclick = () => {
      if (busy || turnSide !== activeSide) return;
      const unitHere = units.find((u) => u.hp > 0 && u.r === r && u.c === c);
      if (unitHere && unitHere.side === oppSide && selUnit && !selUnit.acted && attackableKeys.has(key)) {
        performTileStrike(selUnit, unitHere, actionMode === "skill");
        return;
      }
      if (unitHere && unitHere.side === activeSide) {
        selectUnit(unitHere, "move");
        return;
      }
      if (selUnit && actionMode === "move" && reachableMap.has(key)) {
        const destPath = reachableMap.get(key).path;
        const vp = root.querySelector("#vp-16x9");
        if (!vp) { walkUnitAlongPath(selUnit, destPath); return; }
        vp.querySelector("#tac-move-confirm")?.remove();
        const bg = document.createElement("div");
        bg.className = "tac-confirm-bg";
        bg.id = "tac-move-confirm";
        bg.innerHTML = `
          <div class="tac-confirm-card" data-ui-win="popup" style="width:min(88%,320px);text-align:center;">
            <h3 style="margin:0 0 6px;color:#fde68a;">👣 ยืนยันการเดิน?</h3>
            <p style="margin:0 0 12px;font-size:13px;color:#e2e8f0;">ให้ <b>${esc(selUnit.name)}</b> เดินไปที่ช่อง (${r + 1}, ${c + 1}) ไหม?</p>
            <div style="display:flex;gap:10px;justify-content:center;">
              <button type="button" id="mv-go" class="tac-confirm-btn go">ยืนยันเดิน</button>
              <button type="button" id="mv-no" class="tac-confirm-btn cancel">ยกเลิก</button>
            </div>
          </div>
        `;
        vp.appendChild(bg);
        bg.querySelector("#mv-go").onclick = () => { bg.remove(); walkUnitAlongPath(selUnit, destPath); };
        bg.querySelector("#mv-no").onclick = () => bg.remove();
        return;
      }
      // Clicked empty ground: hide Unit Info panel cleanly!
      selectedCell = grid[r][c];
      selectedUnitId = null;
      computeHighlightsForSelected();
      renderMap();
    };
  });
}

window.addEventListener("resize", fitIsoBoard);

(async () => {
  try {
    cfg = await store.loadConfig();
  } catch {
    cfg = { stages: [], stands: [], items: [] };
  }
  const params = new URLSearchParams(location.search);
  const testId = params.get("testId");
  if (testId) {
    openBattle(testId);
  } else {
    renderLogin();
  }
})();
