/**
 * Tactical Grid & Terrain System (12x8 Advance Wars style)
 * รองรับภูมิประเทศ: ถนน, หญ้า, ป่า, ภูเขา, โคลน, น้ำ/ทะเล, ฐาน
 * ใช้ภาพ Tile จริงจาก C:\Daaw Dev\asset\Terrain\<type>.png
 */

export const GRID_COLS = 8;
export const GRID_ROWS = 5;

export const DEFAULT_GRID_QUAD = {
  top: { x: 60, y: 41.5 },
  right: { x: 92, y: 53.5 },
  bottom: { x: 43, y: 92 },
  left: { x: 16, y: 63 },
};

function bilerp(u, v, quad = DEFAULT_GRID_QUAD) {
  const tl = quad.left || DEFAULT_GRID_QUAD.left;
  const tr = quad.top || DEFAULT_GRID_QUAD.top;
  const bl = quad.bottom || DEFAULT_GRID_QUAD.bottom;
  const br = quad.right || DEFAULT_GRID_QUAD.right;
  const w00 = (1 - u) * (1 - v);
  const w10 = u * (1 - v);
  const w01 = (1 - u) * v;
  const w11 = u * v;
  return {
    x: w00 * tl.x + w10 * tr.x + w01 * bl.x + w11 * br.x,
    y: w00 * tl.y + w10 * tr.y + w01 * bl.y + w11 * br.y,
  };
}

export function perspectivePoint(rFrac, cFrac, cols = GRID_COLS, rows = GRID_ROWS, quad = DEFAULT_GRID_QUAD, minScale = 0.62, maxScale = 1.1) {
  const u = cFrac / Math.max(1, cols);
  const v = rFrac / Math.max(1, rows);
  const pt = bilerp(u, v, quad);
  const topY = quad.top?.y ?? DEFAULT_GRID_QUAD.top.y;
  const botY = quad.bottom?.y ?? DEFAULT_GRID_QUAD.bottom.y;
  const t = Math.max(0, Math.min(1, (pt.y - topY) / Math.max(1, botY - topY)));
  const scale = minScale + t * (maxScale - minScale);
  return { x: pt.x, y: pt.y, scale, z: Math.round(pt.y * 10) + 100 };
}

export function perspectiveCell(r, c, cols = GRID_COLS, rows = GRID_ROWS, quad = DEFAULT_GRID_QUAD, minScale = 0.74, maxScale = 1.2) {
  const p0 = bilerp(c / cols, r / rows, quad);
  const p1 = bilerp((c + 1) / cols, r / rows, quad);
  const p2 = bilerp((c + 1) / cols, (r + 1) / rows, quad);
  const p3 = bilerp(c / cols, (r + 1) / rows, quad);
  const center = perspectivePoint(r + 0.5, c + 0.5, cols, rows, quad, minScale, maxScale);
  // Inset slightly toward center for clean tile gap
  const shrink = 0.94;
  const corners = [p0, p1, p2, p3].map((p) => ({
    x: center.x + (p.x - center.x) * shrink,
    y: center.y + (p.y - center.y) * shrink,
  }));
  return { corners, cx: center.x, cy: center.y, scale: center.scale, z: center.z };
}

// Classic 2:1 Uniform Isometric Chessboard:
// Allies (left-bottom) -> Enemies (right-top), matching the courtyard tile perspective
export const ISO_TILE_W = 126;
export const ISO_TILE_H = 63;

export function isoProject(r, c, tileW = ISO_TILE_W, tileH = ISO_TILE_H, cols = GRID_COLS) {
  const x = (c + r) * (tileW / 2);
  const y = (cols - 1 - c + r) * (tileH / 2);
  return { x, y, cx: x + tileW / 2, cy: y + tileH / 2, z: (cols - 1 - c) + r + 1 };
}

export function isoBoardSize(tileW = ISO_TILE_W, tileH = ISO_TILE_H, cols = GRID_COLS, rows = GRID_ROWS) {
  return {
    width: (cols + rows) * (tileW / 2),
    height: (cols + rows) * (tileH / 2),
  };
}

/**
 * Dijkstra reachable tiles & shortest paths respecting terrain movement costs
 */
export function computeReachableTiles(grid, startR, startC, moveRange, moveType = "ground", blockedKeys = new Set()) {
  const rows = grid.length;
  const cols = grid[0]?.length || 0;
  const startKey = `${startR},${startC}`;
  const best = new Map([[startKey, { r: startR, c: startC, cost: 0, path: [{ r: startR, c: startC }] }]]);
  const queue = [{ r: startR, c: startC, cost: 0 }];
  const dirs = [[-1, 0], [1, 0], [0, -1], [0, 1]];

  while (queue.length) {
    queue.sort((a, b) => a.cost - b.cost);
    const cur = queue.shift();
    const curKey = `${cur.r},${cur.c}`;
    const curRec = best.get(curKey);
    if (!curRec || cur.cost > curRec.cost) continue;

    for (const [dr, dc] of dirs) {
      const nr = cur.r + dr;
      const nc = cur.c + dc;
      if (nr < 0 || nr >= rows || nc < 0 || nc >= cols) continue;
      const nKey = `${nr},${nc}`;
      if (blockedKeys.has(nKey)) continue;
      const tInfo = getTerrainInfo(grid[nr][nc].terrain);
      const stepCost = Number(tInfo.moveCost?.[moveType] ?? 1);
      if (stepCost >= 99) continue;
      const nextCost = cur.cost + stepCost;
      if (nextCost > moveRange) continue;
      const prev = best.get(nKey);
      if (!prev || nextCost < prev.cost) {
        best.set(nKey, {
          r: nr,
          c: nc,
          cost: nextCost,
          path: [...curRec.path, { r: nr, c: nc }],
        });
        queue.push({ r: nr, c: nc, cost: nextCost });
      }
    }
  }
  return best;
}

export const TERRAIN_TYPES = {
  grass: {
    id: "grass",
    name: "หญ้า / พื้นราบ",
    short: "หญ้า",
    icon: "🌿",
    image: "./assets/Terrain/grass.png",
    fallbackBg: "#4d7c3f",
    defBonus: 1,
    healPerTurn: 0,
    moveCost: { ground: 1, ranged: 1, air: 1 },
  },
  road: {
    id: "road",
    name: "ถนน",
    short: "ถนน",
    icon: "🛣️",
    image: "./assets/Terrain/road.png",
    fallbackBg: "#64748b",
    defBonus: 0,
    healPerTurn: 0,
    moveCost: { ground: 1, ranged: 1, air: 1 },
  },
  forest: {
    id: "forest",
    name: "ป่า / ต้นไม้",
    short: "ป่า",
    icon: "🌲",
    image: "./assets/Terrain/forest.png",
    fallbackBg: "#2e5e32",
    defBonus: 2,
    healPerTurn: 0,
    moveCost: { ground: 2, ranged: 2, air: 1 },
  },
  mountain: {
    id: "mountain",
    name: "ภูเขา",
    short: "ภูเขา",
    icon: "⛰️",
    image: "./assets/Terrain/mountain.png",
    fallbackBg: "#785a3c",
    defBonus: 3,
    healPerTurn: 0,
    moveCost: { ground: 3, ranged: 99, air: 1 },
  },
  mud: {
    id: "mud",
    name: "โคลน / บึง",
    short: "โคลน",
    icon: "🟤",
    image: "./assets/Terrain/mud.png",
    fallbackBg: "#5c4033",
    defBonus: 0,
    healPerTurn: 0,
    moveCost: { ground: 2, ranged: 3, air: 1 },
  },
  water: {
    id: "water",
    name: "น้ำ / ทะเล",
    short: "ทะเล",
    icon: "🌊",
    image: "./assets/Terrain/water.png",
    fallbackBg: "#1d6fa5",
    defBonus: 0,
    healPerTurn: 0,
    moveCost: { ground: 99, ranged: 99, air: 1 },
  },
  base: {
    id: "base",
    name: "ฐานบัญชาการ",
    short: "ฐาน",
    icon: "🏫",
    image: "./assets/Terrain/base.png",
    fallbackBg: "#92400e",
    defBonus: 3,
    healPerTurn: 15,
    moveCost: { ground: 1, ranged: 1, air: 1 },
  },
};

const LEGEND = {
  G: "grass",
  R: "road",
  F: "forest",
  M: "mountain",
  D: "mud",
  W: "water",
  B: "base",
};

function buildDynamicGrid(rows, cols, baseRows) {
  const out = [];
  for (let r = 0; r < rows; r++) {
    const line = baseRows[r % baseRows.length].trim().split(/\s+/);
    const rowArr = [];
    for (let c = 0; c < cols; c++) {
      const code = line[c % line.length] || "G";
      rowArr.push({ r, c, terrain: LEGEND[code] || "grass" });
    }
    out.push(rowArr);
  }
  return out;
}

// Default 8x5 courtyard tactical map (Road, Grass, Forest, Mountain, Mud, Water, Base)
const DEFAULT_MAP_ROWS = [
  "G G F G G F G G",
  "G R R G G R R G",
  "B R R G G R R B",
  "G R D G G D R G",
  "G G G M M G G G",
];

const COAST_MAP_ROWS = [
  "W W G G G G W W",
  "G R R G G R R G",
  "B R R F F R R B",
  "G R D G G D R G",
  "W G G W W G G W",
];

const MOUNTAIN_MAP_ROWS = [
  "M G F G G F G M",
  "G R R M M R R G",
  "B R R G G R R B",
  "G R D G G D R G",
  "M G G F F G G M",
];

export function getStageTerrainGrid(stage, customGrid = null) {
  const rows = Math.max(3, Math.min(12, Number(stage?.gridRows || GRID_ROWS)));
  const cols = Math.max(4, Math.min(14, Number(stage?.gridCols || GRID_COLS)));
  if (Array.isArray(customGrid) && customGrid.length === rows && customGrid[0]?.length === cols) {
    return customGrid;
  }
  const id = String(stage?.id || "").toLowerCase();
  const theme = String(stage?.theme || "").toLowerCase();
  if (theme === "roof" || id.includes("s6") || id.includes("s3")) {
    return buildDynamicGrid(rows, cols, MOUNTAIN_MAP_ROWS);
  }
  if (theme === "basketball" || id.includes("s2") || id.includes("s5")) {
    return buildDynamicGrid(rows, cols, COAST_MAP_ROWS);
  }
  return buildDynamicGrid(rows, cols, DEFAULT_MAP_ROWS);
}

export function getTerrainInfo(terrainId) {
  return TERRAIN_TYPES[terrainId] || TERRAIN_TYPES.grass;
}
