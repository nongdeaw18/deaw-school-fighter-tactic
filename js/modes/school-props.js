/**
 * School Barricade Props Registry & Helpers (js/modes/school-props.js)
 * - 20 School Props (10 liftable, 10 heavy/unliftable)
 * - Ready for Phase 2 imageUrl imports (uses clean isometric placeholder until uploaded)
 * - Safe-zone random spawn + BFS pathfinding connectivity check
 * - Per-class throw ranges: tank(4) > fighter(3) > mage(2) > archer(1)
 */

export const THROW_RANGE_BY_CLASS = {
  tank: 4,
  fighter: 3,
  mage: 2,
  archer: 1,
};

export const SCHOOL_PROPS_REGISTRY = [
  // --- 10 Liftable Props (liftable: true) ---
  { id: "prop_chair", name: "เก้าอี้นักเรียน", liftable: true, obstacle: true, imageUrl: "", throwDamage: 24, hp: 30, icon: "🪑", color: "#b45309" },
  { id: "prop_desk", name: "โต๊ะเรียนเดี่ยว", liftable: true, obstacle: true, imageUrl: "", throwDamage: 32, hp: 40, icon: "🪵", color: "#92400e" },
  { id: "prop_trashbin", name: "ถังขยะพลาสติก", liftable: true, obstacle: true, imageUrl: "", throwDamage: 18, hp: 20, icon: "🗑️", color: "#0284c7" },
  { id: "prop_cone", name: "กรวยจราจรสีส้ม", liftable: true, obstacle: true, imageUrl: "", throwDamage: 16, hp: 18, icon: "🚧", color: "#ea580c" },
  { id: "prop_cardboard", name: "กองกล่องลังกระดาษ", liftable: true, obstacle: true, imageUrl: "", throwDamage: 20, hp: 22, icon: "📦", color: "#a16207" },
  { id: "prop_stool", name: "เก้าอี้ยาวพลาสติกโรงอาหาร", liftable: true, obstacle: true, imageUrl: "", throwDamage: 26, hp: 32, icon: "🪑", color: "#0f766e" },
  { id: "prop_small_pot", name: "กระถางต้นไม้ขนาดเล็ก", liftable: true, obstacle: true, imageUrl: "", throwDamage: 28, hp: 28, icon: "🪴", color: "#15803d" },
  { id: "prop_books", name: "กองสมุด/หนังสือเก่ามัดเชือก", liftable: true, obstacle: true, imageUrl: "", throwDamage: 22, hp: 25, icon: "📚", color: "#4338ca" },
  { id: "prop_wet_sign", name: "ป้ายเตือนระวังพื้นเปียก", liftable: true, obstacle: true, imageUrl: "", throwDamage: 18, hp: 20, icon: "⚠️", color: "#ca8a04" },
  { id: "prop_tire", name: "ยางรถยนต์เก่า", liftable: true, obstacle: true, imageUrl: "", throwDamage: 30, hp: 38, icon: "🛞", color: "#334155" },

  // --- 10 Heavy / Unliftable Props (liftable: false) ---
  { id: "prop_desk_stack", name: "กองโต๊ะ+เก้าอี้ซ้อนสุมกัน", liftable: false, obstacle: true, imageUrl: "", throwDamage: 0, hp: 999, icon: "🧱", color: "#78350f" },
  { id: "prop_filing_cab", name: "ตู้เหล็กเก็บเอกสาร 2 บาน", liftable: false, obstacle: true, imageUrl: "", throwDamage: 0, hp: 999, icon: "🗄️", color: "#475569" },
  { id: "prop_locker", name: "ตู้ล็อกเกอร์นักเรียน", liftable: false, obstacle: true, imageUrl: "", throwDamage: 0, hp: 999, icon: "🚪", color: "#334155" },
  { id: "prop_notice_board", name: "บอร์ดประชาสัมพันธ์ไม้ใหญ่", liftable: false, obstacle: true, imageUrl: "", throwDamage: 0, hp: 999, icon: "📋", color: "#7c2d12" },
  { id: "prop_whiteboard", name: "กระดานไวท์บอร์ดมีล้อ", liftable: false, obstacle: true, imageUrl: "", throwDamage: 0, hp: 999, icon: "⬜", color: "#64748b" },
  { id: "prop_canteen_table", name: "โต๊ะยาวโรงอาหาร", liftable: false, obstacle: true, imageUrl: "", throwDamage: 0, hp: 999, icon: "🟫", color: "#713f12" },
  { id: "prop_concrete_pot", name: "กระถางปูนต้นไม้ใหญ่", liftable: false, obstacle: true, imageUrl: "", throwDamage: 0, hp: 999, icon: "🌳", color: "#166534" },
  { id: "prop_water_cooler", name: "ตู้กดน้ำดื่มสแตนเลส", liftable: false, obstacle: true, imageUrl: "", throwDamage: 0, hp: 999, icon: "🚰", color: "#0369a1" },
  { id: "prop_shoe_rack", name: "ชั้นวางรองเท้านักเรียน", liftable: false, obstacle: true, imageUrl: "", throwDamage: 0, hp: 999, icon: "🪜", color: "#57534e" },
  { id: "prop_steel_fence", name: "รั้วเหล็กกั้นทางโรงเรียน", liftable: false, obstacle: true, imageUrl: "", throwDamage: 0, hp: 999, icon: "🚧", color: "#1e293b" },
];

export function hasOpenPath(rows, cols, blockedSet, startKey, endKey) {
  if (!startKey || !endKey) return true;
  if (blockedSet.has(startKey) || blockedSet.has(endKey)) return false;
  const q = [startKey];
  const seen = new Set([startKey]);
  while (q.length) {
    const cur = q.shift();
    if (cur === endKey) return true;
    const [r, c] = cur.split(",").map(Number);
    for (const [dr, dc] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nr = r + dr, nc = c + dc;
      if (nr < 0 || nr >= rows || nc < 0 || nc >= cols) continue;
      const k = `${nr},${nc}`;
      if (seen.has(k) || blockedSet.has(k)) continue;
      seen.add(k);
      q.push(k);
    }
  }
  return false;
}

export function generateStageProps(rows, cols, safeKeys = new Set(), opts = {}) {
  const minCount = Math.max(0, Number(opts.min ?? 4));
  const maxCount = Math.max(minCount, Number(opts.max ?? 8));
  const targetCount = minCount + Math.floor(Math.random() * (maxCount - minCount + 1));
  const startKey = opts.startKey || "";
  const endKey = opts.endKey || "";

  const liftPool = SCHOOL_PROPS_REGISTRY.filter((p) => p.liftable);
  const heavyPool = SCHOOL_PROPS_REGISTRY.filter((p) => !p.liftable);

  const candidates = [];
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const k = `${r},${c}`;
      if (!safeKeys.has(k)) candidates.push([r, c, k]);
    }
  }
  for (let i = candidates.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [candidates[i], candidates[j]] = [candidates[j], candidates[i]];
  }

  const placed = [];
  const blocked = new Set();
  for (const [r, c, k] of candidates) {
    if (placed.length >= targetCount) break;
    blocked.add(k);
    if (startKey && endKey && !hasOpenPath(rows, cols, blocked, startKey, endKey)) {
      blocked.delete(k);
      continue;
    }
    const wantLiftable = placed.length % 2 === 0;
    const pool = wantLiftable ? liftPool : heavyPool;
    const tpl = pool[Math.floor(Math.random() * pool.length)];
    placed.push({
      uid: `prop_${placed.length}_${r}_${c}`,
      ...tpl,
      r,
      c,
    });
  }
  return placed;
}

export function getAdjacentLiftableProp(unit, props = []) {
  if (!unit) return null;
  return props.find((p) => p.liftable && Math.abs(p.r - unit.r) + Math.abs(p.c - unit.c) === 1) || null;
}

export function getThrowRange(unit, customRanges = {}) {
  const cls = unit?.classId || "mage";
  return Number(customRanges[cls] ?? THROW_RANGE_BY_CLASS[cls] ?? 2);
}
