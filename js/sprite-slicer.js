/**
 * Sprite Sheet Slicer & Auto-Detector
 * Cuts sprite sheets into individual bottom-center aligned character frames
 * using Admin Studio grid config (cols/rows/xCuts/yCuts/autoCenter) or
 * automatic alpha-channel row/column band detection.
 */

const sheetCache = new Map(); // cacheKey -> Promise<{ frames: string[], cols: number, rows: number }>

function findConfigForUrl(url, cfg) {
  if (!cfg || !url) return null;
  const clean = decodeURIComponent(String(url)).toLowerCase();
  const pools = [
    ...(cfg.classes || []),
    ...(cfg.stands || []),
    ...(cfg.looks || []),
    ...(cfg.monsters || []),
    ...(cfg.bosses || []),
  ];
  for (const item of pools) {
    if (!item) continue;
    const candidates = [item.sprite, item.portrait, item.image, item.poseIdle, item.poseWalk, item.poseAttack]
      .filter(Boolean)
      .map((s) => decodeURIComponent(String(s)).toLowerCase());
    if (candidates.some((c) => c === clean || clean.endsWith(c) || c.endsWith(clean))) {
      return item;
    }
  }
  return null;
}

function loadImgElement(url) {
  return new Promise((resolve) => {
    const im = new Image();
    im.crossOrigin = "anonymous";
    im.onload = () => resolve(im);
    im.onerror = () => resolve(null);
    im.src = url;
  });
}

function findInkBands(flags, minGap = 8, minSpan = 14) {
  const bands = [];
  let start = -1;
  let gap = 0;
  for (let i = 0; i < flags.length; i++) {
    if (flags[i]) {
      if (start < 0) start = i;
      gap = 0;
    } else if (start >= 0) {
      gap++;
      if (gap > minGap) {
        const end = i - gap;
        if (end - start + 1 >= minSpan) bands.push([start, end]);
        start = -1;
        gap = 0;
      }
    }
  }
  if (start >= 0) {
    const end = flags.length - 1 - gap;
    if (end - start + 1 >= minSpan) bands.push([start, end]);
  }
  return bands;
}

function trimAlphaBox(data, imgW, sx, sy, sw, sh) {
  let minX = sx + sw;
  let minY = sy + sh;
  let maxX = sx - 1;
  let maxY = sy - 1;
  for (let y = sy; y < sy + sh; y++) {
    const rowOff = y * imgW * 4;
    for (let x = sx; x < sx + sw; x++) {
      if (data[rowOff + x * 4 + 3] > 16) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }
  if (maxX < minX || maxY < minY) return null;
  return { x: minX, y: minY, w: maxX - minX + 1, h: maxY - minY + 1 };
}

function detectCellsAuto(img, itemCfg) {
  const W = img.naturalWidth || img.width;
  const H = img.naturalHeight || img.height;
  const cv = document.createElement("canvas");
  cv.width = W;
  cv.height = H;
  const ctx = cv.getContext("2d", { willReadFrequently: true });
  ctx.drawImage(img, 0, 0);
  const imgData = ctx.getImageData(0, 0, W, H);
  const { data } = imgData;
  if (data[3] > 200 && data[0] > 240 && data[1] > 240 && data[2] > 240) {
    for (let i = 0; i < data.length; i += 4) {
      if (data[i] > 238 && data[i + 1] > 238 && data[i + 2] > 238) data[i + 3] = 0;
    }
    ctx.putImageData(imgData, 0, 0);
  }

  // If Admin Studio saved explicit cuts or cols/rows, use them directly
  if (itemCfg && (Array.isArray(itemCfg.xCuts) || (Number(itemCfg.cols) > 1 || Number(itemCfg.rows) > 1))) {
    const cols = Math.max(1, Number(itemCfg.cols || (itemCfg.xCuts?.length ? itemCfg.xCuts.length - 1 : 1)));
    const rows = Math.max(1, Number(itemCfg.rows || (itemCfg.yCuts?.length ? itemCfg.yCuts.length - 1 : 1)));
    const xCuts = Array.isArray(itemCfg.xCuts) && itemCfg.xCuts.length === cols + 1
      ? itemCfg.xCuts
      : Array.from({ length: cols + 1 }, (_, i) => Math.round((i * W) / cols));
    const yCuts = Array.isArray(itemCfg.yCuts) && itemCfg.yCuts.length === rows + 1
      ? itemCfg.yCuts
      : Array.from({ length: rows + 1 }, (_, i) => Math.round((i * H) / rows));
    const cells = [];
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const sx = xCuts[c];
        const sy = yCuts[r];
        const sw = Math.max(1, xCuts[c + 1] - sx);
        const sh = Math.max(1, yCuts[r + 1] - sy);
        const box = trimAlphaBox(data, W, sx, sy, sw, sh);
        if (box) cells.push(box);
      }
    }
    if (cells.length) return { cv, cells, cols, rows };
  }

  // Auto-detect: scan horizontal rows of opaque pixels
  const rowFlags = new Uint8Array(H);
  for (let y = 0; y < H; y++) {
    const off = y * W * 4;
    for (let x = 0; x < W; x += 2) {
      if (data[off + x * 4 + 3] > 16) {
        rowFlags[y] = 1;
        break;
      }
    }
  }
  const yBands = findInkBands(rowFlags, Math.max(6, Math.round(H * 0.008)), Math.max(20, Math.round(H * 0.05)));
  if (!yBands.length) {
    return { cv, cells: [{ x: 0, y: 0, w: W, h: H }], cols: 1, rows: 1 };
  }

  const cells = [];
  let maxCols = 1;
  for (const [y0, y1] of yBands) {
    const colFlags = new Uint8Array(W);
    for (let x = 0; x < W; x++) {
      for (let y = y0; y <= y1; y += 2) {
        if (data[(y * W + x) * 4 + 3] > 16) {
          colFlags[x] = 1;
          break;
        }
      }
    }
    const xBands = findInkBands(colFlags, Math.max(6, Math.round(W * 0.006)), Math.max(16, Math.round(W * 0.025)));
    if (xBands.length > maxCols) maxCols = xBands.length;
    for (const [x0, x1] of xBands) {
      const box = trimAlphaBox(data, W, x0, y0, x1 - x0 + 1, y1 - y0 + 1);
      if (box && box.w >= 16 && box.h >= 16) cells.push(box);
    }
  }

  if (!cells.length) {
    const full = trimAlphaBox(data, W, 0, 0, W, H) || { x: 0, y: 0, w: W, h: H };
    return { cv, cells: [full], cols: 1, rows: 1 };
  }
  return { cv, cells, cols: maxCols, rows: yBands.length };
}

function renderCellToDataUrl(srcCanvas, box, outW = 160, outH = 180) {
  const out = document.createElement("canvas");
  out.width = outW;
  out.height = outH;
  const ctx = out.getContext("2d");
  const padX = 10;
  const padTop = 8;
  const padBottom = 6;
  const maxW = outW - padX * 2;
  const maxH = outH - padTop - padBottom;
  const scale = Math.min(maxW / box.w, maxH / box.h);
  const dw = Math.max(1, Math.round(box.w * scale));
  const dh = Math.max(1, Math.round(box.h * scale));
  const dx = Math.round((outW - dw) / 2);
  const dy = Math.round(outH - padBottom - dh); // Bottom-Center foot anchor!
  ctx.drawImage(srcCanvas, box.x, box.y, box.w, box.h, dx, dy, dw, dh);
  return out.toDataURL("image/png");
}

function getBuiltinGridForUrl(url) {
  const s = decodeURIComponent(String(url || ""));
  if (/assets\/characters\/player\//i.test(s)) return { cols: 6, rows: 4 };
  if (/assets\/monsters\/mon1\//i.test(s)) return { cols: 8, rows: 7 };
  if (/assets\/monsters\/boss\/lord-(idle|walk|action)\.png/i.test(s)) return { cols: 4, rows: 1 };
  return null;
}

export function sliceSpriteSheet(url, cfg = null, overrideGrid = null) {
  if (!url) return Promise.resolve({ frames: [], cols: 1, rows: 1 });
  const isData = String(url).startsWith("data:");
  if (isData && !(overrideGrid && (overrideGrid.cols > 1 || overrideGrid.rows > 1))) {
    return Promise.resolve({ frames: [url], cols: 1, rows: 1 });
  }
  const effectiveOverride = overrideGrid || getBuiltinGridForUrl(url);
  const key = effectiveOverride ? `${url}::${effectiveOverride.cols}x${effectiveOverride.rows}` : String(url);
  if (sheetCache.has(key)) return sheetCache.get(key);

  const prom = (async () => {
    const im = await loadImgElement(url);
    if (!im) return { frames: [url], cols: 1, rows: 1 };
    const itemCfg = effectiveOverride || findConfigForUrl(url, cfg);
    try {
      const { cv, cells, cols, rows } = detectCellsAuto(im, itemCfg);
      const frames = cells.map((box) => renderCellToDataUrl(cv, box));
      return { frames: frames.length ? frames : [url], cols, rows };
    } catch {
      return { frames: [url], cols: 1, rows: 1 };
    }
  })();

  sheetCache.set(key, prom);
  return prom;
}

export function hydrateSlicedImages(rootEl, cfg = null) {
  if (!rootEl) return;
  rootEl.querySelectorAll("img[data-slice-src]").forEach((img) => {
    const src = img.getAttribute("data-slice-src");
    const frameIdx = Number(img.getAttribute("data-slice-frame") || 0);
    if (!src) return;
    sliceSpriteSheet(src, cfg).then((res) => {
      if (!img.isConnected) return;
      const picked = res.frames[frameIdx % Math.max(1, res.frames.length)] || src;
      img.src = picked;
      img.style.opacity = "1";
    });
  });
}
