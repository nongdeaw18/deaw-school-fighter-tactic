/**
 * 6-Genre Core Preset System + Independent Feature Toggles + Asset Folder Mapping
 */

export const GAME_GENRES = [
  {
    id: "brawler",
    label: "1. เดินวิ่งต่อสู้ / Wave (Brawler)",
    shortLabel: "Brawler / Wave",
    icon: "⚔️",
    description: "เดินต่อสู้อิสระ 8 ทิศทาง ปะทะศัตรูเป็น Wave พร้อมบอส",
    viewMode: "2.5d",
    camera: { mode: "follow", zoom: 1.0, lockY: false },
    physics: { gravity: 1.0, windDirection: "side", windStrength: 35 },
    toggles: {
      enableWind: false,
      enableJump: true,
      enableThrow: true,
      enableWeather: true,
      enableDrop: true,
    },
    hudButtons: ["hudJoy", "hudAttack", "hudJump", "hudStand", "hudRally", "hudQuick1", "hudQuick2"],
  },
  {
    id: "runner",
    label: "2. วิ่งเก็บของ (Runner)",
    shortLabel: "Runner",
    icon: "🏃",
    description: "วิ่งตะลุยด้านข้าง กระโดดหลบสิ่งกีดขวางและเก็บไอเทม",
    viewMode: "2d",
    camera: { mode: "side_scroll", zoom: 1.05, lockY: true },
    physics: { gravity: 1.45, windDirection: "right", windStrength: 45 },
    toggles: {
      enableWind: false,
      enableJump: true,
      enableThrow: false,
      enableWeather: true,
      enableDrop: true,
    },
    hudButtons: ["hudJump", "hudSlide", "hudDash"],
  },
  {
    id: "turn_based",
    label: "3. สลับเทิร์น (Turn-Based)",
    shortLabel: "Turn-Based",
    icon: "🎲",
    description: "ต่อสู้แบบสลับเทิร์น เลือกคำสั่งโจมตี ป้องกัน ใช้ Stand หรือไอเทม",
    viewMode: "2.5d",
    camera: { mode: "fixed_arena", zoom: 1.0, lockY: true },
    physics: { gravity: 0.3, windDirection: "none", windStrength: 0 },
    toggles: {
      enableWind: false,
      enableJump: false,
      enableThrow: false,
      enableWeather: true,
      enableDrop: true,
    },
    hudButtons: ["hudSkill", "hudItem", "hudExit", "hudEndTurn"],
  },
  {
    id: "tower_defense",
    label: "4. ตั้งฐานกันศัตรู (Tower Defense)",
    shortLabel: "Tower Defense",
    icon: "🏰",
    description: "วางป้อมและ Stand ป้องกันฐานจากคลื่นศัตรูที่บุกเข้ามา",
    viewMode: "2.5d",
    camera: { mode: "tactical", zoom: 0.95, lockY: false },
    physics: { gravity: 0.3, windDirection: "none", windStrength: 0 },
    toggles: {
      enableWind: false,
      enableJump: false,
      enableThrow: false,
      enableWeather: true,
      enableDrop: true,
    },
    hudButtons: ["hudBuildTower", "hudUpgradeTower", "hudStand"],
  },
  {
    id: "base_assault",
    label: "5. ปล่อยทัพตีฐาน (Base Assault)",
    shortLabel: "Base Assault",
    icon: "🚀",
    description: "ปล่อยยูนิตและ Stand เดินเลนบุกทำลายฐานทัพศัตรู",
    viewMode: "2d",
    camera: { mode: "lane_pan", zoom: 1.0, lockY: true },
    physics: { gravity: 1.0, windDirection: "none", windStrength: 0 },
    toggles: {
      enableWind: false,
      enableJump: false,
      enableThrow: false,
      enableWeather: true,
      enableDrop: true,
    },
    hudButtons: ["hudSummon1", "hudSummon2", "hudSummon3", "hudStand"],
  },
  {
    id: "artillery",
    label: "6. ยิงข้ามฝั่งวิถีโค้ง (Artillery)",
    shortLabel: "Artillery",
    icon: "🎯",
    description: "ปรับมุมและแรงยิงวิถีโค้งข้ามฝั่ง คำนวณแรงลมและแรงโน้มถ่วง",
    viewMode: "2d",
    camera: { mode: "artillery_pan", zoom: 0.95, lockY: false },
    physics: { gravity: 1.25, windDirection: "side", windStrength: 85 },
    toggles: {
      enableWind: true,
      enableJump: false,
      enableThrow: true,
      enableWeather: true,
      enableDrop: true,
    },
    hudButtons: ["hudAimUp", "hudAimDown", "hudArtilleryFire", "hudStand"],
  },
];

export const GENRE_PRESETS = Object.fromEntries(
  GAME_GENRES.map((g) => [g.id, g]),
);

export const FEATURE_TOGGLE_KEYS = [
  { key: "enableWind", stageKey: "allowWind", label: "🌬️ แรงลม (Wind Physics)" },
  { key: "enableJump", stageKey: "allowJump", label: "⬆️ กระโดด (Jump)" },
  { key: "enableThrow", stageKey: "allowThrow", label: "🪨 หยิบโยน / ยิงวิถี (Throw)" },
  { key: "enableWeather", stageKey: "allowWeather", label: "🌦️ สภาพอากาศ (Weather)" },
  { key: "enableDrop", stageKey: "allowDrop", label: "🎁 ไอเทมดรอป (Item Drop)" },
];

export function getGenrePreset(genreId) {
  return GENRE_PRESETS[genreId] || GENRE_PRESETS.brawler;
}

export function resolveMatchGenre(cfg, stage) {
  const g = stage?.gameGenre || cfg?.settings?.gameGenre || "brawler";
  return GENRE_PRESETS[g] ? g : "brawler";
}

export function applyGenrePresetToDraft(target, genreId, isStage = false) {
  const preset = getGenrePreset(genreId);
  target.gameGenre = preset.id;
  target.viewMode = preset.viewMode;
  target.gravity = preset.physics.gravity;
  target.windDirection = preset.physics.windDirection;
  target.windStrength = preset.physics.windStrength;
  target.cameraMode = preset.camera.mode;
  target.cameraZoom = preset.camera.zoom;
  if (isStage) {
    target.allowWind = preset.toggles.enableWind;
    target.allowJump = preset.toggles.enableJump;
    target.allowThrow = preset.toggles.enableThrow;
    target.allowWeather = preset.toggles.enableWeather;
    target.allowDrop = preset.toggles.enableDrop;
  } else {
    target.enableWind = preset.toggles.enableWind;
    target.enableJump = preset.toggles.enableJump;
    target.enableThrow = preset.toggles.enableThrow;
    target.enableWeather = preset.toggles.enableWeather;
    target.enableDrop = preset.toggles.enableDrop;
  }
  return preset;
}

export const ASSET_FOLDERS = [
  "Effects",
  "Enemies",
  "Items",
  "monster",
  "Pets",
  "Stages",
  "Stand",
  "Stones",
  "Weapons",
  "Players",
];

export const ADMIN_GROUP_ASSET_FOLDERS = {
  monsters: ["Enemies", "monster"],
  bosses: ["Enemies", "monster"],
  stands: ["Stand"],
  stages: ["Stages"],
  items: ["Items", "Weapons", "Stones", "Pets"],
  spriteSheets: ["Effects", "Stand", "Enemies", "monster", "Weapons"],
  spriteRules: ["Effects"],
  weathers: ["Effects", "Stages"],
  overlays: ["Effects", "Items", "Stand"],
  looks: ["Players", "Stand", "Enemies"],
  classes: ["Players", "Weapons", "Stand"],
  uiConfig: ["Items", "Effects", "Stages", "Stand", "Stones"],
  settings: ["Stages", "Items", "Stand", "Effects"],
};
