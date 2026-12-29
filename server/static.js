import http from "node:http";
import { readFile, readdir, stat, writeFile, mkdir } from "node:fs/promises";
import { basename, extname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(fileURLToPath(new URL("..", import.meta.url)));
const ASSET_ROOTS = [
  join(ROOT, "assets"),
  join(ROOT, "asset"),
  resolve(ROOT, "..", "asset"),
  resolve(ROOT, "..", "assets"),
];
const ASSET_FOLDERS = [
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
  "Terrain",
  "UI",
];
const LEGACY_ALIASES = {
  teachers: ["Stand", "teachers"],
  teacher: ["Stand", "teacher"],
  stand: ["Stand"],
  mobs: ["Enemies", "monster", "mobs"],
  enemies: ["Enemies", "monster"],
  monster: ["monster", "Enemies"],
  items: ["Items"],
  effects: ["Effects"],
  pets: ["Pets"],
  stages: ["Stages"],
  stones: ["Stones"],
  weapons: ["Weapons"],
  players: ["Players"],
  terrain: ["Terrain"],
  ui: ["UI"],
};
const IMAGE_AUDIO_RE = /\.(png|jpg|jpeg|webp|gif|svg|mp3|ogg|wav)$/i;
const types = {
  ".png": "image/png",
  ".webp": "image/webp",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".gif": "image/gif",
  ".svg": "image/svg+xml",
  ".ogg": "audio/ogg",
  ".mp3": "audio/mpeg",
  ".wav": "audio/wav",
  ".json": "application/json",
  ".js": "text/javascript",
  ".html": "text/html",
  ".css": "text/css",
};

async function existsDir(p) {
  try {
    return (await stat(p)).isDirectory();
  } catch {
    return false;
  }
}

async function resolveAssetRoot() {
  for (const r of ASSET_ROOTS) {
    if (await existsDir(r)) return r;
  }
  return ASSET_ROOTS[0];
}

async function listFilesRecursive(dir, relPrefix) {
  const out = [];
  let entries = [];
  try {
    entries = await readdir(dir, { withFileTypes: true });
  } catch {
    return out;
  }
  for (const ent of entries) {
    if (ent.name.startsWith(".")) continue;
    const full = join(dir, ent.name);
    const rel = relPrefix ? `${relPrefix}/${ent.name}` : ent.name;
    if (ent.isDirectory()) {
      out.push(...(await listFilesRecursive(full, rel)));
    } else if (IMAGE_AUDIO_RE.test(ent.name)) {
      out.push({
        name: ent.name,
        relPath: rel,
        url: `./assets/${rel}`,
      });
    }
  }
  return out;
}

async function scanAssets() {
  const categories = {};
  const seenByCat = new Map();
  const folderMap = {
    Effects: ["Effects", "effects"],
    Enemies: ["Enemies", "enemies", "mobs"],
    Items: ["Items", "items", "item-icons"],
    monster: ["monster", "monsters", "bosses"],
    Pets: ["Pets", "pets"],
    Stages: ["Stages", "stages", "maps"],
    Stand: ["Stand", "stand", "teachers"],
    Stones: ["Stones", "stones"],
    Weapons: ["Weapons", "weapons"],
    Players: ["Players", "players", "characters"],
    Terrain: ["Terrain", "terrain"],
    UI: ["UI", "ui", "overlays"],
  };

  for (const cat of ASSET_FOLDERS) {
    categories[cat] = [];
    seenByCat.set(cat, new Set());
    const aliases = folderMap[cat] || [cat];
    for (const base of ASSET_ROOTS) {
      if (!(await existsDir(base))) continue;
      for (const alias of aliases) {
        const dir = join(base, alias);
        if (!(await existsDir(dir))) continue;
        const files = await listFilesRecursive(dir, alias);
        for (const f of files) {
          const key = f.relPath.toLowerCase();
          if (!seenByCat.get(cat).has(key)) {
            seenByCat.get(cat).add(key);
            categories[cat].push(f);
          }
        }
      }
    }
  }
  const manifest = { root: ASSET_ROOTS[0], folders: ASSET_FOLDERS, categories };
  try {
    await writeFile(join(ROOT, "assets-manifest.json"), JSON.stringify(manifest, null, 2), "utf8");
  } catch {}
  return manifest;
}

async function findFileByName(dir, fileName, depth = 3) {
  if (depth < 0) return null;
  let entries = [];
  try {
    entries = await readdir(dir, { withFileTypes: true });
  } catch {
    return null;
  }
  const targetLower = fileName.toLowerCase();
  for (const ent of entries) {
    if (ent.isFile() && ent.name.toLowerCase() === targetLower) {
      return join(dir, ent.name);
    }
  }
  for (const ent of entries) {
    if (ent.isDirectory()) {
      const found = await findFileByName(join(dir, ent.name), fileName, depth - 1);
      if (found) return found;
    }
  }
  return null;
}

async function readAssetFile(subPath) {
  const parts = subPath.split("/").filter(Boolean);
  if (!parts.length) return null;
  const first = parts[0];
  const rest = parts.slice(1).join("/");
  const fileName = parts[parts.length - 1];
  const folderCandidates = [
    first,
    ...(LEGACY_ALIASES[first.toLowerCase()] || []),
  ];
  const seen = new Set();
  for (const base of ASSET_ROOTS) {
    if (!(await existsDir(base))) continue;
    for (const fc of folderCandidates) {
      if (seen.has(base + "::" + fc)) continue;
      seen.add(base + "::" + fc);
      const target = resolve(base, fc, rest);
      if (!target.startsWith(resolve(base))) continue;
      try {
        return await readFile(target);
      } catch {}
      // Fallback: search nested subdirectories inside the category folder (e.g. Stages/05-Stages/yard.png)
      const folderDir = resolve(base, fc);
      if (await existsDir(folderDir)) {
        const nested = await findFileByName(folderDir, fileName, 3);
        if (nested) {
          try {
            return await readFile(nested);
          } catch {}
        }
      }
    }
  }
  return null;
}

const server = http
  .createServer(async (req, res) => {
    const urlObj = new URL(req.url, "http://localhost");
    const pathname = decodeURIComponent(urlObj.pathname);
    if (pathname === "/api/assets" || pathname === "/api/scan-assets") {
      try {
        const manifest = await scanAssets();
        res.writeHead(200, {
          "Content-Type": "application/json; charset=utf-8",
          "Cache-Control": "no-store",
        });
        return res.end(JSON.stringify(manifest));
      } catch (err) {
        res.writeHead(500, { "Content-Type": "application/json; charset=utf-8" });
        return res.end(JSON.stringify({ error: err.message }));
      }
    }
    if (pathname === "/api/upload-asset" && req.method === "POST") {
      try {
        const chunks = [];
        for await (const ch of req) chunks.push(ch);
        const body = JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}");
        const folder = String(body.folder || "Items").replace(/[^a-zA-Z0-9_-]/g, "");
        const fname = basename(String(body.filename || "upload.png")).replace(/[^a-zA-Z0-9_.\-ก-๙]/g, "_");
        const m = String(body.dataUrl || "").match(/^data:[^;]+;base64,(.+)$/);
        if (!m) return res.writeHead(400).end(JSON.stringify({ error: "Invalid dataUrl" }));
        const targetDir = join(ASSET_ROOTS[0], folder);
        await mkdir(targetDir, { recursive: true });
        await writeFile(join(targetDir, fname), Buffer.from(m[1], "base64"));
        const manifest = await scanAssets();
        res.writeHead(200, { "Content-Type": "application/json; charset=utf-8" });
        return res.end(JSON.stringify({ ok: true, url: `./assets/${folder}/${fname}`, manifest }));
      } catch (err) {
        res.writeHead(500, { "Content-Type": "application/json; charset=utf-8" });
        return res.end(JSON.stringify({ error: err.message }));
      }
    }
    let name = pathname.slice(1) || "index.html";
    if (name.includes("..")) return res.writeHead(404).end();
    if (/^assets\/.+\.(png|jpg|jpeg|webp|gif|svg|mp3|ogg|wav)$/i.test(name)) {
      const data = await readAssetFile(name.slice("assets/".length));
      if (!data) return res.writeHead(404).end();
      const ct = types[extname(name).toLowerCase()] || "application/octet-stream";
      res.writeHead(200, { "Content-Type": ct, "Cache-Control": "no-store" });
      return res.end(data);
    }
    if (!/^(media\.js|assets-manifest\.json|(index|admin|runner)\.html|(style|studio)\.css|config\.js|config\/dsf-config\.json|js\/[a-zA-Z0-9_./-]+\.js)$/.test(name))
      return res.writeHead(404).end();
    try {
      let data = await readFile(new URL("../" + name, import.meta.url));
      if (name === "config.js" && process.env.DSF_API)
        data = "export const SERVER_URL=" + JSON.stringify(process.env.DSF_API);
      res.writeHead(200, {
        "Content-Type": (types[extname(name)] || "application/octet-stream") + "; charset=utf-8",
        "Cache-Control": "no-store",
      });
      res.end(data);
    } catch {
      res.writeHead(404).end();
    }
  })
const PORT = Number(process.env.PORT || 8080);
  server.listen(PORT, "127.0.0.1", () => console.log("http://127.0.0.1:" + PORT));
