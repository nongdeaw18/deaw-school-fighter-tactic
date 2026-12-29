/**
 * Turn-Based RPG Combat Engine (js/modes/turn-based.js)
 * - 1-4 Party members (with Pets, Weapons, Stones, Stands) vs Enemies / Bosses across Waves
 * - Speed-based Turn Queue
 * - 5 Commands: Attack, Skill (Stand), Item, Defend, Flee
 * - Status Effects: burn, poison, stun, chill, lifesteal
 * - Elemental Advantage & Stone Combos
 * - Sprite Sheet (xCuts/yCuts + Auto-Center) & Effects asset hooks
 */

import { byId, enabled, clone } from "../data.js";
import { sheetSequence } from "../sprite-effects.js";

export const ELEMENT_FX_MAP = {
  fire: "./assets/Effects/attack/fire.png",
  water: "./assets/Effects/attack/water.png",
  wind: "./assets/Effects/attack/wind.png",
  earth: "./assets/Effects/attack/earth.png",
  light: "./assets/Effects/attack/light.png",
  dark: "./assets/Effects/attack/dark.png",
  ice: "./assets/Effects/attack/water.png",
  lightning: "./assets/Effects/attack/light.png",
  neutral: "./assets/Effects/attack/light.png",
};

export const STATUS_META = {
  burn: { label: "เผาไหม้", icon: "🔥", color: "#f97316" },
  poison: { label: "พิษ", icon: "☠️", color: "#a855f7" },
  stun: { label: "สตั๊น", icon: "💫", color: "#facc15" },
  chill: { label: "หนาวสั่น", icon: "❄️", color: "#38bdf8" },
  shield: { label: "เกราะ", icon: "🛡️", color: "#60a5fa" },
};

const STRONG_AGAINST = {
  fire: "wind",
  wind: "earth",
  earth: "water",
  water: "fire",
  light: "dark",
  dark: "light",
};

export const DEFAULT_PARTY_TEMPLATES = [
  { id: "hero_1", name: "นักรบสมการ", standId: "math", pet: "./assets/Pets/dog.png", weaponId: "", weapon: "./assets/Weapons/sword-2.png", stoneId: "stone_fire", element: "fire", hp: 220, atk: 44, def: 16, speed: 120, lifesteal: 0.12, role: "พื้นราบ" },
  { id: "hero_2", name: "นักวิทย์สายฟ้า", standId: "science", pet: "./assets/Pets/cat.png", weaponId: "", weapon: "./assets/Weapons/mage-2.png", stoneId: "stone_water", element: "water", hp: 195, atk: 48, def: 14, speed: 132, lifesteal: 0, role: "ยิงไกล" },
  { id: "hero_3", name: "จอมเวทพู่กัน", standId: "art", pet: "./assets/Pets/bird.png", weaponId: "", weapon: "./assets/Weapons/archer-2.png", stoneId: "stone_wind", element: "wind", hp: 185, atk: 46, def: 13, speed: 142, lifesteal: 0, role: "อากาศ" },
  { id: "hero_4", name: "ผู้พิทักษ์สังคม", standId: "social", pet: "./assets/Pets/rabbit.png", weaponId: "", weapon: "./assets/Weapons/tank-2.png", stoneId: "stone_light", element: "light", hp: 260, atk: 34, def: 24, speed: 108, lifesteal: 0, role: "ป้องกัน" },
];

export function elementMultiplier(atkEl, defEl, settings = {}) {
  if (!atkEl || !defEl) return { mult: 1, tag: "" };
  const strong = Number(settings.strong || 1.3);
  const weak = Number(settings.weak || 0.7);
  if (STRONG_AGAINST[atkEl] === defEl) return { mult: strong, tag: "แพ้ธาตุ!" };
  if (STRONG_AGAINST[defEl] === atkEl) return { mult: weak, tag: "ต้านธาตุ" };
  return { mult: 1, tag: "" };
}

export function effectiveSpeed(unit) {
  const base = Number(unit.speed || 100);
  const chillMult = unit.statuses?.chill?.turns > 0 ? 0.65 : 1;
  return Math.max(10, Math.round(base * chillMult));
}

export function computeTurnQueue(state) {
  const alive = [...state.party, ...state.enemies].filter((u) => !u.down);
  return alive
    .sort((a, b) => effectiveSpeed(b) - effectiveSpeed(a) || a.id.localeCompare(b.id))
    .map((u) => u.id);
}

export function findSpriteSheetForUnit(cfg, unit) {
  if (!cfg?.spriteSheets?.length) return null;
  if (unit.spriteSheetId) {
    const exact = cfg.spriteSheets.find((s) => s.id === unit.spriteSheetId && s.image);
    if (exact) return exact;
  }
  const rule = (cfg.spriteRules || []).find(
    (r) =>
      r.enabled !== false &&
      r.sheetId &&
      ((r.sourceType === "monster" && unit.side === "enemy" && (r.sourceId === "*" || r.sourceId === unit.sourceId)) ||
        (r.sourceType === "players" && unit.side === "player")),
  );
  if (rule) {
    const sh = cfg.spriteSheets.find((s) => s.id === rule.sheetId && s.image);
    if (sh) return { sheet: sh, rule, seq: sheetSequence(sh, rule) };
  }
  return null;
}

function resolveStandImage(cfg, standId) {
  const st = byId(cfg.stands, standId);
  if (st?.portrait) return st.portrait;
  if (st?.sprite) return st.sprite;
  const dir = standId === "career" ? "agriculture" : standId || "math";
  return `./assets/Stand/${dir}/1.png`;
}

function resolveMonsterImage(mon, idx) {
  if (mon?.portrait) return mon.portrait;
  if (mon?.sprite) return mon.sprite;
  const num = String((idx % 10) + 1).padStart(2, "0");
  return `./assets/Enemies/03-Mobs/03-Mobs/mob-${num}.png`;
}

function buildParty(cfg, customParty) {
  const stands = enabled(cfg.stands || []);
  const srcList = Array.isArray(customParty) && customParty.length ? customParty.slice(0, 4) : DEFAULT_PARTY_TEMPLATES;
  return srcList.map((tpl, i) => {
    const standObj = byId(cfg.stands, tpl.standId) || stands[i % Math.max(1, stands.length)] || {
      id: "math", name: "Stand", skill: "พลังโจมตี", type: "area", power: 48, color: "#facc15",
    };
    const img = tpl.image || resolveStandImage(cfg, standObj.id);
    const wItem = tpl.weaponId ? byId(cfg.items, tpl.weaponId) : null;
    const sItem = tpl.stoneId ? byId(cfg.items, tpl.stoneId) : null;
    const pItem = tpl.petId ? byId(cfg.items, tpl.petId) : null;
    const bonusAtk = Number(wItem?.atk || 0);
    const bonusDef = Number(wItem?.def || 0);
    const bonusHp = Number(pItem?.hp || 0);
    const bonusSpd = Number(pItem?.speed || 0);
    const resolvedEl = sItem?.stoneElement || sItem?.element || tpl.element || "fire";
    return {
      id: tpl.id || "hero_" + (i + 1),
      sourceId: tpl.id || standObj.id,
      name: tpl.name || standObj.name,
      role: tpl.role || ["พื้นราบ", "ยิงไกล", "อากาศ", "ป้องกัน"][i % 4],
      side: "player",
      image: img,
      petImage: pItem?.image || tpl.pet || "",
      weaponImage: wItem?.image || tpl.weapon || "",
      element: resolvedEl,
      stand: clone(standObj),
      hp: (tpl.hp || 200) + bonusHp,
      maxHp: (tpl.hp || 200) + bonusHp,
      energy: 50,
      maxEnergy: 100,
      atk: (tpl.atk || 42) + bonusAtk,
      def: (tpl.def || 15) + bonusDef,
      speed: (tpl.speed || 115) + bonusSpd,
      lifesteal: tpl.lifesteal || 0,
      defending: false,
      statuses: {},
      down: false,
      spriteSheetId: tpl.spriteSheetId || "",
    };
  });
}

function spawnEnemyWave(cfg, stage, waveNum, totalWaves, testTarget = null) {
  if (testTarget && testTarget.id) {
    const isBoss = testTarget.type === "boss";
    const found = isBoss
      ? byId(cfg.bosses, testTarget.id) || (cfg.bosses || [])[0]
      : byId(cfg.monsters, testTarget.id) || (cfg.monsters || [])[0];
    if (found) {
      const hp = Math.max(80, Math.round(Number(found.hp || 140) * (isBoss ? 1.5 : 1.1)));
      return [{
        id: `test_${found.id}_1`,
        sourceId: found.id,
        name: (isBoss ? "👑 " : "🧪 ") + (found.name || found.id),
        side: "enemy",
        isBoss,
        image: found.portrait || found.sprite || resolveMonsterImage(found, 0),
        element: found.element || "fire",
        hp,
        maxHp: hp,
        atk: Math.max(12, Number(found.atk || 24)),
        def: Number(found.def || 10),
        speed: Number(found.speed || 100),
        abilities: Array.isArray(found.abilities) ? found.abilities : [],
        defending: false,
        statuses: {},
        down: false,
        spriteSheetId: found.spriteSheetId || "",
      }];
    }
  }
  const pool = enabled(cfg.monsters || []);
  const diff = Number(stage?.difficulty || 1);
  const isBossWave = waveNum >= totalWaves;
  const count = isBossWave ? Math.min(3, Math.max(2, Number(stage?.monsterSpawnCount || 3))) : Math.min(4, Math.max(2, Number(stage?.monsterSpawnCount || 3)));
  const enemies = [];

  for (let i = 0; i < count; i++) {
    const isBoss = isBossWave && i === 0;
    const bossData = isBoss ? byId(cfg.bosses, stage?.boss) || (cfg.bosses || [])[0] : null;
    const baseMon = pool[(waveNum + i) % Math.max(1, pool.length)] || {
      id: "mob_1", name: "มอนสเตอร์", hp: 90, atk: 20, def: 8, speed: 95, element: "earth",
    };
    const hp = Math.round(((bossData?.hp || baseMon.hp || 95) * (isBoss ? 1.55 : 0.95)) * (0.85 + diff * 0.25 + waveNum * 0.12));
    const atk = Math.round(((bossData?.atk || baseMon.atk || 20) * (isBoss ? 1.3 : 1)) * (0.85 + diff * 0.18));
    const el = bossData?.element || baseMon.element || ["fire", "water", "wind", "earth"][i % 4];
    const abils = Array.isArray(baseMon.abilities) ? baseMon.abilities : [];

    enemies.push({
      id: `enemy_w${waveNum}_${i + 1}`,
      sourceId: bossData?.id || baseMon.id,
      name: bossData ? `👑 ${bossData.name}` : baseMon.name,
      side: "enemy",
      isBoss,
      image: bossData?.portrait || bossData?.sprite || resolveMonsterImage(baseMon, waveNum + i),
      element: el,
      hp,
      maxHp: hp,
      atk,
      def: Math.round((bossData?.def || baseMon.def || 8) * (0.9 + diff * 0.1)),
      speed: Number(bossData?.speed || baseMon.speed || 95) + (isBoss ? 15 : i * 6),
      abilities: abils,
      defending: false,
      statuses: {},
      down: false,
      spriteSheetId: bossData?.spriteSheetId || baseMon.spriteSheetId || "",
    });
  }
  return enemies;
}

export function getBattleItems(cfg) {
  const consumables = enabled(cfg.items || []).filter((it) =>
    ["consumable", "coop", "throwable"].includes(it.category),
  );
  if (consumables.length) {
    return consumables.slice(0, 8).map((it) => ({
      id: it.id,
      name: it.name,
      image: it.image || "./assets/Items/energy-drink.png",
      kind: it.category === "throwable" ? "damage" : "heal",
      power: Number(it.power || 75),
      qty: 3,
    }));
  }
  return [
    { id: "school_milk", name: "นมฟื้นพลัง", image: "./assets/Items/school-milk.png", kind: "heal", power: 85, qty: 4 },
    { id: "energy_drink", name: "เครื่องดื่มชูกำลัง", image: "./assets/Items/energy-drink.png", kind: "energy", power: 50, qty: 3 },
    { id: "ice_pop", name: "ไอติมคลายสถานะ", image: "./assets/Items/ice-pop.png", kind: "cleanse", power: 45, qty: 3 },
    { id: "brick_throw", name: "ก้อนอิฐขว้าง", image: "./assets/Items/brick.png", kind: "damage", power: 65, qty: 3 },
  ];
}

export function createTurnBattle(cfg, stageId, options = {}) {
  const stages = enabled(cfg.stages || []);
  const stage = byId(stages, stageId) || stages[0] || {
    id: "s1", name: "ด่านที่ 1", waves: 3, difficulty: 1, background: "./assets/Stages/05-Stages/yard.png",
  };
  const totalWaves = options.testTarget ? 1 : Math.max(1, Math.min(5, Number(stage.waves || 3)));
  const party = buildParty(cfg, options.party);
  const enemies = spawnEnemyWave(cfg, stage, 1, totalWaves, options.testTarget || null);
  const state = {
    cfg,
    stage: clone(stage),
    stageBg: stage.background || `./assets/Stages/05-Stages/${stage.theme || "yard"}.png`,
    wave: 1,
    totalWaves,
    round: 1,
    party,
    enemies,
    items: getBattleItems(cfg),
    queue: [],
    qIdx: 0,
    activeId: null,
    selectedEnemyId: enemies[0]?.id || null,
    selectedAllyId: party[0]?.id || null,
    ended: false,
    outcome: null, // "victory" | "defeat" | "fled"
    rewards: { exp: 0, coins: 0, drops: [] },
    log: `⚔️ เริ่มการต่อสู้! ${stage.name} (Wave 1/${totalWaves})`,
  };
  state.queue = computeTurnQueue(state);
  state.activeId = state.queue[0] || null;
  return state;
}

export function getUnit(state, id) {
  return [...state.party, ...state.enemies].find((u) => u.id === id) || null;
}

export function getActiveUnit(state) {
  return getUnit(state, state.activeId);
}

function applyDamage(state, attacker, target, rawPower, opts = {}, events = []) {
  const { mult, tag } = elementMultiplier(opts.element || attacker.element, target.element, state.cfg?.settings);
  let comboBonus = 1;
  let comboTag = "";

  // Elemental Combo from Stones & active statuses
  const atkEl = opts.element || attacker.element;
  if (atkEl === "fire" && target.statuses?.poison?.turns > 0) {
    comboBonus = 1.35;
    comboTag = "💥 คอมโบไฟ+พิษ!";
  } else if (atkEl === "water" && target.statuses?.burn?.turns > 0) {
    comboBonus = 1.25;
    comboTag = "💨 คอมโบไอน้ำ!";
    target.statuses.chill = { turns: 2 };
  } else if (atkEl === "wind" && target.statuses?.burn?.turns > 0) {
    comboBonus = 1.3;
    comboTag = "🌪️ พายุเพลิง!";
  }

  const defReduce = Math.max(0.35, 1 - (target.def || 0) / 140);
  const defendMult = target.defending ? 0.5 : 1;
  const shieldMult = target.statuses?.shield?.turns > 0 ? 0.72 : 1;
  const dmg = Math.max(5, Math.round(rawPower * mult * comboBonus * defReduce * defendMult * shieldMult));

  target.hp = Math.max(0, target.hp - dmg);
  events.push({
    type: "fx",
    targetId: target.id,
    image: ELEMENT_FX_MAP[atkEl] || ELEMENT_FX_MAP.neutral,
  });
  events.push({
    type: "float",
    targetId: target.id,
    text: `-${dmg}${tag ? " " + tag : ""}`,
    color: mult > 1 ? "#facc15" : "#ef4444",
  });
  if (comboTag) {
    events.push({ type: "float", targetId: target.id, text: comboTag, color: "#fb923c" });
  }

  // Lifesteal
  const ls = Number(opts.lifesteal ?? attacker.lifesteal ?? 0);
  if (ls > 0 && !attacker.down) {
    const heal = Math.max(4, Math.round(dmg * ls));
    attacker.hp = Math.min(attacker.maxHp, attacker.hp + heal);
    events.push({ type: "float", targetId: attacker.id, text: `+${heal} 🩸`, color: "#4ade80" });
  }

  // Apply status chance
  if (opts.status && !target.down && Math.random() < (opts.statusChance ?? 0.45)) {
    target.statuses[opts.status] = { turns: opts.statusTurns || 2, power: Math.max(8, Math.round(attacker.atk * 0.3)) };
    const meta = STATUS_META[opts.status];
    if (meta) {
      events.push({ type: "float", targetId: target.id, text: `${meta.icon} ${meta.label}!`, color: meta.color });
    }
  }

  if (target.hp <= 0) {
    target.down = true;
    if (target.side === "enemy") {
      state.rewards.exp += target.isBoss ? 120 : 35;
      state.rewards.coins += target.isBoss ? 180 : 35;
    }
  }
  return dmg;
}

function rollStageDrops(state) {
  const pool = enabled(state.cfg.items || []).filter((it) => ["consumable", "stone", "material", "weapon"].includes(it.category));
  const drops = [];
  const count = 2 + Math.floor(Math.random() * 2);
  for (let i = 0; i < count; i++) {
    const it = pool[Math.floor(Math.random() * pool.length)];
    if (it) {
      drops.push({ id: it.id, name: it.name, image: it.image || "./assets/Items/medal.png", qty: 1 });
    }
  }
  if (!drops.length) {
    drops.push({ id: "medal", name: "เหรียญชัยชนะ", image: "./assets/Items/medal.png", qty: 1 });
  }
  state.rewards.drops = drops;
}

export function advanceTurn(state) {
  const events = [];
  if (state.ended) return events;

  // Check defeat
  if (state.party.every((p) => p.down)) {
    state.ended = true;
    state.outcome = "defeat";
    state.log = "💀 ทีมของคุณพ่ายแพ้...";
    return events;
  }

  // Check wave clear / victory
  if (state.enemies.every((e) => e.down)) {
    if (state.wave >= state.totalWaves) {
      state.ended = true;
      state.outcome = "victory";
      state.rewards.coins += 120;
      state.rewards.exp += 90;
      rollStageDrops(state);
      state.log = `🏆 ชนะด่าน ${state.stage.name}!`;
      return events;
    }
    state.wave++;
    state.enemies = spawnEnemyWave(state.cfg, state.stage, state.wave, state.totalWaves);
    state.selectedEnemyId = state.enemies[0]?.id || null;
    state.queue = computeTurnQueue(state);
    state.qIdx = 0;
    state.activeId = state.queue[0] || null;
    state.log = `🌊 เข้าสู่ Wave ${state.wave}/${state.totalWaves}${state.wave === state.totalWaves ? " (บอสปรากฏตัว!)" : ""}`;
    events.push({ type: "wave", wave: state.wave });
    return events;
  }

  // Move to next living unit in queue
  let safety = 0;
  while (safety < 20) {
    state.qIdx++;
    if (state.qIdx >= state.queue.length) {
      state.queue = computeTurnQueue(state);
      state.qIdx = 0;
      state.round++;
    }
    const next = getUnit(state, state.queue[state.qIdx]);
    if (next && !next.down) {
      state.activeId = next.id;
      next.defending = false;

      // Process start-of-turn DoT statuses (burn / poison)
      for (const stKey of ["burn", "poison"]) {
        const stObj = next.statuses?.[stKey];
        if (stObj && stObj.turns > 0) {
          const dot = Math.max(6, Number(stObj.power || 12));
          next.hp = Math.max(0, next.hp - dot);
          stObj.turns--;
          if (stObj.turns <= 0) delete next.statuses[stKey];
          events.push({ type: "float", targetId: next.id, text: `-${dot} ${STATUS_META[stKey].icon}`, color: STATUS_META[stKey].color });
          if (next.hp <= 0) next.down = true;
        }
      }
      // Tick down chill / shield
      for (const stKey of ["chill", "shield"]) {
        if (next.statuses?.[stKey]?.turns > 0) {
          next.statuses[stKey].turns--;
          if (next.statuses[stKey].turns <= 0) delete next.statuses[stKey];
        }
      }

      if (next.down) {
        safety++;
        continue;
      }

      // Check Stun (skip turn!)
      if (next.statuses?.stun?.turns > 0) {
        next.statuses.stun.turns--;
        if (next.statuses.stun.turns <= 0) delete next.statuses.stun;
        events.push({ type: "float", targetId: next.id, text: "💫 ติดสตั๊น! ข้ามเทิร์น", color: "#facc15" });
        state.log = `💫 ${next.name} ติดสตั๊น ข้ามเทิร์น!`;
        safety++;
        continue;
      }

      // Keep selected target valid
      if (!getUnit(state, state.selectedEnemyId) || getUnit(state, state.selectedEnemyId).down) {
        state.selectedEnemyId = state.enemies.find((e) => !e.down)?.id || null;
      }
      state.log = next.side === "player"
        ? `⚡ เทิร์นของ ${next.name} — เลือกคำสั่ง!`
        : `⏳ เทิร์นของ ${next.name}...`;
      return events;
    }
    safety++;
  }
  return events;
}

export function performPlayerAction(state, action) {
  const events = [];
  const actor = getActiveUnit(state);
  if (!actor || actor.side !== "player" || state.ended) return events;

  if (action.type === "flee") {
    state.ended = true;
    state.outcome = "fled";
    state.log = "🏃 ถอยทัพออกจากฉากต่อสู้แล้ว";
    return events;
  }

  if (action.type === "defend") {
    actor.defending = true;
    actor.energy = Math.min(actor.maxEnergy, actor.energy + 30);
    actor.statuses.shield = { turns: 1 };
    events.push({ type: "float", targetId: actor.id, text: "🛡️ ป้องกัน +30 EN", color: "#38bdf8" });
    state.log = `🛡️ ${actor.name} ตั้งการ์ดป้องกัน ลดดาเมจ 50%`;
    events.push(...advanceTurn(state));
    return events;
  }

  if (action.type === "attack") {
    const target = getUnit(state, action.targetId || state.selectedEnemyId) || state.enemies.find((e) => !e.down);
    if (!target || target.down) return events;
    events.push({ type: "lunge", actorId: actor.id, targetId: target.id });
    const statusByEl = { fire: "burn", water: "chill", earth: "stun", dark: "poison" }[actor.element];
    const dmg = applyDamage(state, actor, target, actor.atk * 1.15, {
      element: actor.element,
      status: statusByEl,
      statusChance: 0.35,
    }, events);
    actor.energy = Math.min(actor.maxEnergy, actor.energy + 22);
    state.log = `⚔️ ${actor.name} โจมตี ${target.name} (${dmg} DMG)`;
    events.push(...advanceTurn(state));
    return events;
  }

  if (action.type === "skill") {
    const st = actor.stand || { name: "Stand", skill: "พลังพิเศษ", type: "area", power: 50 };
    if (actor.energy < 40) {
      state.log = `⚠️ พลังงานของ ${actor.name} ไม่พอใช้สกิล (ต้องการ 40 EN)`;
      return events;
    }
    actor.energy = Math.max(0, actor.energy - 40);
    events.push({ type: "stand_cast", actorId: actor.id, stand: st });

    if (st.type === "heal" || st.id === "social") {
      const allies = state.party.filter((p) => !p.down);
      const healAmt = Math.max(45, Math.round(Number(st.power || 45) * 1.4));
      for (const al of allies) {
        al.hp = Math.min(al.maxHp, al.hp + healAmt);
        events.push({ type: "fx", targetId: al.id, image: ELEMENT_FX_MAP.light });
        events.push({ type: "float", targetId: al.id, text: `+${healAmt} 💚`, color: "#4ade80" });
      }
      state.log = `✦ ${actor.name} ใช้ ${st.skill} ฮีลทั้งทีม +${healAmt}!`;
    } else if (st.type === "shield" || st.id === "career") {
      for (const al of state.party.filter((p) => !p.down)) {
        al.statuses.shield = { turns: 2 };
        events.push({ type: "float", targetId: al.id, text: "🛡️ เกราะ 2 เทิร์น", color: "#60a5fa" });
      }
      state.log = `✦ ${actor.name} ใช้ ${st.skill} กางเกราะทั้งทีม!`;
    } else {
      const aliveEnemies = state.enemies.filter((e) => !e.down);
      const isStun = st.type === "stun" || st.id === "thai";
      const power = Math.max(actor.atk * 1.4, Number(st.power || 50) * 1.35);
      for (const en of aliveEnemies) {
        applyDamage(state, actor, en, power, {
          element: actor.element,
          status: isStun ? "stun" : actor.element === "fire" ? "burn" : "poison",
          statusChance: isStun ? 0.65 : 0.45,
          lifesteal: Math.max(actor.lifesteal, 0.15),
        }, events);
      }
      state.log = `✦ ${actor.name} เรียก ${st.name} ใช้สกิล ${st.skill}!`;
    }
    events.push(...advanceTurn(state));
    return events;
  }

  if (action.type === "item") {
    const item = state.items.find((it) => it.id === action.itemId && it.qty > 0);
    if (!item) return events;
    item.qty--;
    if (item.kind === "damage") {
      const target = getUnit(state, action.targetId || state.selectedEnemyId) || state.enemies.find((e) => !e.down);
      if (target && !target.down) {
        applyDamage(state, actor, target, item.power, { element: "earth", status: "stun", statusChance: 0.4 }, events);
        state.log = `🧪 ${actor.name} ใช้ ${item.name} ใส่ ${target.name}!`;
      }
    } else {
      const ally = getUnit(state, action.targetId || state.selectedAllyId || actor.id) || actor;
      if (item.kind === "energy") {
        ally.energy = Math.min(ally.maxEnergy, ally.energy + item.power);
        events.push({ type: "float", targetId: ally.id, text: `+${item.power} ⚡`, color: "#38bdf8" });
      } else {
        ally.hp = Math.min(ally.maxHp, ally.hp + item.power);
        if (item.kind === "cleanse") ally.statuses = {};
        events.push({ type: "fx", targetId: ally.id, image: ELEMENT_FX_MAP.light });
        events.push({ type: "float", targetId: ally.id, text: `+${item.power} 💚`, color: "#4ade80" });
      }
      state.log = `🧪 ${actor.name} ใช้ ${item.name} ให้ ${ally.name}!`;
    }
    events.push(...advanceTurn(state));
    return events;
  }

  return events;
}

export function performEnemyTurn(state) {
  const events = [];
  const actor = getActiveUnit(state);
  if (!actor || actor.side !== "enemy" || state.ended) return events;

  const aliveParty = state.party.filter((p) => !p.down);
  if (!aliveParty.length) return advanceTurn(state);
  const target = aliveParty[Math.floor(Math.random() * aliveParty.length)];

  events.push({ type: "lunge", actorId: actor.id, targetId: target.id });
  const statusPick = actor.abilities?.includes("poison")
    ? "poison"
    : actor.abilities?.includes("stun")
      ? "stun"
      : actor.abilities?.includes("slow")
        ? "chill"
        : actor.element === "fire"
          ? "burn"
          : null;
  const dmg = applyDamage(state, actor, target, actor.atk * (actor.isBoss ? 1.25 : 1.0), {
    element: actor.element,
    status: statusPick,
    statusChance: actor.isBoss ? 0.4 : 0.22,
  }, events);
  state.log = `💥 ${actor.name} โจมตี ${target.name} (${dmg} DMG)`;
  events.push(...advanceTurn(state));
  return events;
}
