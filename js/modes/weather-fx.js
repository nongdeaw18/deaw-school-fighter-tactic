/**
 * DOM/CSS Weather & Vision System (Zero Canvas Drawing)
 * Supports:
 * - 6 core weathers: clear, rain, storm, windy, fog, sunset
 * - 5 special weathers: heatwave, blackout_static, frost, blood_moon, blossom
 * - 1 flashlight vision mode: flashlight (near + far radial cutouts)
 * - Custom PNG / GIF / WebP overlay image override from assets/weathers/ or assets/effects/
 */

export const WEATHER_CATALOG = [
  { id: "clear", icon: "☀️", name: "ปกติ / แดดใส", desc: "ไม่มีเอฟเฟกต์และไม่มีผลปรับค่าพลัง", defaultImage: "", mods: {} },
  { id: "rain", icon: "🌧️", name: "ฝนตก (ฤดูฝน)", desc: "ธาตุน้ำ +15% · ธาตุไฟ -15%", defaultImage: "./assets/weathers/rain.jpg", mods: { elementMult: { water: 1.15, fire: 0.85 } } },
  { id: "storm", icon: "⛈️", name: "พายุฝนฟ้าคะนอง", desc: "ธาตุน้ำ +15% · ธาตุไฟ -15% (ฝนหนัก + ฟ้าแลบ)", defaultImage: "./assets/weathers/rain.jpg", mods: { elementMult: { water: 1.15, fire: 0.85 } } },
  { id: "windy", icon: "🍃", name: "ลมแรง / ใบไม้ปลิว", desc: "ธาตุลม +15%", defaultImage: "", mods: { elementMult: { wind: 1.15 } } },
  { id: "fog", icon: "🌫️", name: "หมอกลงจัด", desc: "ลดความแม่นยำ -10% (โอกาสโจมตีพลาด)", defaultImage: "", mods: { missChance: 0.1 } },
  { id: "sunset", icon: "🌇", name: "แสงแดดเย็น / ฝุ่นระยิบ", desc: "แสงทองอบอุ่น (บรรยากาศฉาก)", defaultImage: "", mods: {} },
  { id: "heatwave", icon: "🔥", name: "แดดเปรี้ยง / ไอร้อน", desc: "ธาตุไฟ +15% · ธาตุน้ำ -15% · SP ฟื้น -5", defaultImage: "", mods: { elementMult: { fire: 1.15, water: 0.85 }, spDelta: -5 } },
  { id: "blackout_static", icon: "⚡", name: "ไฟกระชาก / ฟ้าผ่า", desc: "ธาตุแสง +15% · โอกาสติดสตั้น 10%", defaultImage: "", mods: { elementMult: { light: 1.15 }, stunChance: 0.1 } },
  { id: "frost", icon: "❄️", name: "หนาวจัด", desc: "ธาตุน้ำ +10% · เดินภาคพื้น -1 ช่อง (ขั้นต่ำ 2)", defaultImage: "", mods: { elementMult: { water: 1.1 }, groundMoveDelta: -1 } },
  { id: "blood_moon", icon: "🌑", name: "คืนจันทร์เลือด", desc: "ธาตุมืด +20% · ธาตุแสง -10% · บอส ATK +10%", defaultImage: "", mods: { elementMult: { dark: 1.2, light: 0.9 }, bossAtkMult: 1.1 } },
  { id: "blossom", icon: "🌸", name: "ดอกไม้ปลิว", desc: "ธาตุแสง +15% · ฟื้นฟูฝั่งเรา +5 HP/เทิร์น", defaultImage: "", mods: { elementMult: { light: 1.15 }, playerHealTurn: 5 } },
  { id: "flashlight", icon: "🔦", name: "โหมดไฟฉาย (ใกล้-ไกล)", desc: "มองเห็นชัดระยะใกล้ เห็นลางระยะไกล นอกระยะมืด", defaultImage: "", mods: { isFlashlight: true } },
];

export const WEATHER_MAP = Object.fromEntries(WEATHER_CATALOG.map((w) => [w.id, w]));

export function getWeatherDef(id) {
  return WEATHER_MAP[id] || WEATHER_MAP.clear;
}

export function pickRandomWeatherId(lastId = "") {
  const pool = WEATHER_CATALOG.filter((w) => w.id !== "clear");
  if (!pool.length) return "clear";
  let pick = pool[Math.floor(Math.random() * pool.length)];
  if (pool.length > 1 && pick.id === lastId) {
    pick = pool[(pool.indexOf(pick) + 1 + Math.floor(Math.random() * (pool.length - 1))) % pool.length];
  }
  return pick.id;
}

export function getWeatherBattleMod(weatherId, enabled = true) {
  if (!enabled) return {};
  return getWeatherDef(weatherId).mods || {};
}

export function buildWeatherOverlayHtml(opts = {}) {
  const weatherId = opts.weatherId || "clear";
  const def = getWeatherDef(weatherId);
  const opacity = Math.max(0, Math.min(1, Number(opts.opacity ?? 0.72)));
  const customImage = String(opts.image || def.defaultImage || "").trim();
  const nearR = Math.max(70, Math.min(320, Number(opts.flashlightNear ?? 155)));
  const farR = Math.max(nearR + 40, Math.min(520, Number(opts.flashlightFar ?? 310)));
  const darkness = Math.max(0.35, Math.min(0.96, Number(opts.flashlightDarkness ?? 0.88)));

  if (weatherId === "clear" && !customImage) {
    return `<div class="weather-fx-layer weather-clear" id="weather-fx-layer" style="opacity:0;" aria-hidden="true"></div>`;
  }

  let inner = "";
  if (customImage) {
    const safeUrl = customImage.replace(/"/g, "&quot;");
    const extraCls = weatherId === "storm" ? "wf-scroll-storm" : weatherId === "rain" ? "wf-scroll-rain" : "wf-scroll-soft";
    inner += `<div class="wf-custom-img ${extraCls}" style="background-image:url(&quot;${safeUrl}&quot;);"></div>`;
  }

  if (weatherId === "rain" || weatherId === "storm") {
    inner += `<div class="wf-tint wf-tint-rain"></div>`;
    if (!customImage) {
      inner += `<div class="wf-rain-streaks ${weatherId === "storm" ? "heavy" : ""}"></div>`;
    }
    if (weatherId === "storm") {
      inner += `<div class="wf-lightning-flash"></div>`;
    }
  } else if (weatherId === "windy" || weatherId === "blossom" || weatherId === "frost") {
    const count = weatherId === "frost" ? 18 : 12;
    const glyph = weatherId === "blossom" ? "🌸" : weatherId === "frost" ? "❄️" : "🍃";
    for (let i = 0; i < count; i++) {
      const top = (i * 19 + 7) % 92;
      const delay = (i * 0.43).toFixed(2);
      const dur = (weatherId === "windy" ? 3.2 + (i % 4) * 0.7 : 5.4 + (i % 5) * 0.9).toFixed(2);
      const sz = (weatherId === "frost" ? 10 + (i % 4) * 3 : 14 + (i % 4) * 4);
      inner += `<span class="wf-particle wf-${weatherId}" style="top:${top}%;font-size:${sz}px;animation-delay:-${delay}s;animation-duration:${dur}s;">${glyph}</span>`;
    }
    if (weatherId === "frost") inner += `<div class="wf-tint wf-tint-frost"></div>`;
    if (weatherId === "blossom") inner += `<div class="wf-tint wf-tint-blossom"></div>`;
  } else if (weatherId === "fog") {
    inner += `<div class="wf-fog-band wf-fog-1"></div><div class="wf-fog-band wf-fog-2"></div>`;
  } else if (weatherId === "sunset") {
    inner += `<div class="wf-tint wf-tint-sunset"></div>`;
    for (let i = 0; i < 14; i++) {
      const left = (i * 23 + 9) % 94;
      const top = (i * 31 + 11) % 86;
      const delay = (i * 0.55).toFixed(2);
      const dur = (4.5 + (i % 4) * 1.1).toFixed(2);
      inner += `<span class="wf-dust" style="left:${left}%;top:${top}%;animation-delay:-${delay}s;animation-duration:${dur}s;"></span>`;
    }
  } else if (weatherId === "heatwave") {
    inner += `<div class="wf-tint wf-tint-heat"></div><div class="wf-heat-shimmer"></div>`;
  } else if (weatherId === "blackout_static") {
    inner += `<div class="wf-tint wf-tint-blackout"></div><div class="wf-static-flash"></div>`;
  } else if (weatherId === "blood_moon") {
    inner += `<div class="wf-tint wf-tint-blood"></div><div class="wf-fog-band wf-fog-blood"></div>`;
  } else if (weatherId === "flashlight") {
    inner += `<div class="wf-flashlight-mask" id="wf-flashlight-mask"
      style="--fx-x:35%;--fx-y:60%;--fx-far-x:60%;--fx-far-y:48%;--near-r:${nearR}px;--far-r:${farR}px;--dark:${darkness};"></div>`;
  }

  return `<div class="weather-fx-layer weather-${weatherId}" id="weather-fx-layer" data-weather-id="${weatherId}" style="--wf-opacity:${opacity};opacity:${opacity};" aria-hidden="true">${inner}</div>`;
}

export function attachFlashlightTracking(container, nearPct = null) {
  const mask = container?.querySelector("#wf-flashlight-mask");
  if (!mask) return;
  if (nearPct && Number.isFinite(nearPct.x) && Number.isFinite(nearPct.y)) {
    mask.style.setProperty("--fx-x", `${nearPct.x.toFixed(1)}%`);
    mask.style.setProperty("--fx-y", `${nearPct.y.toFixed(1)}%`);
  }
  const updatePtr = (clientX, clientY) => {
    const rect = container.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    const px = Math.max(0, Math.min(100, ((clientX - rect.left) / rect.width) * 100));
    const py = Math.max(0, Math.min(100, ((clientY - rect.top) / rect.height) * 100));
    mask.style.setProperty("--fx-far-x", `${px.toFixed(1)}%`);
    mask.style.setProperty("--fx-far-y", `${py.toFixed(1)}%`);
  };
  container.addEventListener("pointermove", (ev) => updatePtr(ev.clientX, ev.clientY), { passive: true });
  container.addEventListener("touchmove", (ev) => {
    const t = ev.touches?.[0];
    if (t) updatePtr(t.clientX, t.clientY);
  }, { passive: true });
}
