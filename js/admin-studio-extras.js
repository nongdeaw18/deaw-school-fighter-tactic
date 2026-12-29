/**
 * Admin Studio Extensions:
 * 1. 6-Genre Dropdown + Preset Auto-Apply + Independent Feature Toggles
 * 2. Interactive Visual UI & HUD Editor (Drag, Scale, Color, Opacity, Image, Enable/Disable)
 * 3. Asset Folder Scanner & Visual Picker (Effects, Enemies, Items, monster, Pets, Stages, Stand, Stones, Weapons, Players)
 */

import {
  GAME_GENRES,
  ASSET_FOLDERS,
  getGenrePreset,
  applyGenrePresetToDraft,
} from "./genres.js";
import {
  UI_SCREEN_TABS,
  UI_WINDOW_DEFS,
  UI_BUTTON_DEFS,
  normalizeUiConfig,
  applyGlobalUiTheme,
  applyGenreHudToUiConfig,
} from "./ui-fx.js";

const esc = (s) =>
  String(s ?? "").replace(
    /[&<>"']/g,
    (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c],
  );

let cachedManifest = null;

export async function fetchAssetManifest(force = false) {
  if (cachedManifest && !force) return cachedManifest;
  for (const endpoint of ["./api/scan-assets", "./api/assets", "./assets-manifest.json"]) {
    try {
      const res = await fetch(endpoint, { cache: "no-store" });
      if (res.ok) {
        cachedManifest = await res.json();
        return cachedManifest;
      }
    } catch {}
  }
  return cachedManifest || { root: "", folders: ASSET_FOLDERS, categories: {} };
}

export async function openAssetFolderPicker(preferredFolders = [], onSelect) {
  const manifest = await fetchAssetManifest();
  const cats = manifest.categories || {};
  const allFolders = ASSET_FOLDERS.filter((f) => Array.isArray(cats[f]));
  const hasCombinedMonsters =
    preferredFolders.includes("Enemies") || preferredFolders.includes("monster");
  let activeTab = hasCombinedMonsters
    ? "__monsters__"
    : preferredFolders.find((f) => (cats[f] || []).length > 0) ||
      preferredFolders[0] ||
      allFolders[0] ||
      "Effects";
  let query = "";

  const modal = document.createElement("div");
  modal.id = "dsf-asset-folder-modal";
  modal.style.cssText =
    "position:fixed;inset:0;z-index:10050;background:rgba(15,23,42,0.84);display:flex;align-items:center;justify-content:center;padding:16px;";

  const getItems = (tab) => {
    if (tab === "__monsters__") {
      return [...(cats.Enemies || []), ...(cats.monster || [])];
    }
    return cats[tab] || [];
  };

  const renderModal = () => {
    const list = getItems(activeTab).filter((it) =>
      !query || it.name.toLowerCase().includes(query.toLowerCase()) || it.relPath.toLowerCase().includes(query.toLowerCase()),
    );
    const tabs = [
      { id: "__monsters__", label: `👾 Enemies + monster (${(cats.Enemies?.length || 0) + (cats.monster?.length || 0)})` },
      ...ASSET_FOLDERS.map((f) => ({ id: f, label: `${f} (${cats[f]?.length || 0})` })),
    ];

    modal.innerHTML =
      `<div style="background:#0f172a;border:1px solid #475569;border-radius:12px;max-width:860px;width:100%;max-height:86vh;display:flex;flex-direction:column;overflow:hidden;color:#f8fafc;">` +
      `<div class="row" style="padding:12px 14px;border-bottom:1px solid #334155;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;">` +
      `<b>📁 เลือกรูปจากโฟลเดอร์ Asset (ไม่มีเลขนำหน้า)</b>` +
      `<div class="row" style="gap:6px;">` +
      `<input id="afp-search" placeholder="ค้นหาชื่อไฟล์..." value="${esc(query)}" style="width:180px;">` +
      `<button type="button" id="afp-refresh">🔄 รีเฟรชคลังรูป</button>` +
      `<label style="display:inline-flex;align-items:center;gap:4px;padding:6px 10px;border-radius:6px;background:#059669;color:#fff;cursor:pointer;font-size:12px;font-weight:700;">📤 อัปโหลดลงโฟลเดอร์จริง<input type="file" id="afp-upload-real" accept="image/*" hidden></label>` +
      `<label style="display:inline-flex;align-items:center;gap:4px;padding:6px 10px;border-radius:6px;background:#1d4ed8;color:#fff;cursor:pointer;font-size:12px;font-weight:700;">📂 โหลดโฟลเดอร์จากเครื่อง<input type="file" id="afp-local-dir" webkitdirectory multiple hidden></label>` +
      `<button type="button" id="afp-close" style="background:#991b1b;">✕ ปิด</button>` +
      `</div></div>` +
      `<div style="display:flex;flex-wrap:wrap;gap:6px;padding:8px 14px;border-bottom:1px solid #1e293b;background:#111827;">` +
      tabs
        .map(
          (t) =>
            `<button type="button" data-afp-tab="${esc(t.id)}" class="${t.id === activeTab ? "selected" : ""}" style="font-size:12px;padding:4px 9px;">${esc(t.label)}</button>`,
        )
        .join("") +
      `</div>` +
      `<div style="padding:12px 14px;overflow:auto;display:grid;grid-template-columns:repeat(auto-fill,minmax(120px,1fr));gap:10px;flex:1;">` +
      (list.length
        ? list
            .map(
              (item, idx) =>
                `<button type="button" data-afp-pick="${idx}" style="display:flex;flex-direction:column;align-items:center;gap:5px;padding:8px;background:#1e293b;border:1px solid #334155;border-radius:8px;cursor:pointer;">` +
                `<img src="${esc(item.url)}" alt="" loading="lazy" style="width:88px;height:76px;object-fit:contain;background:#0f172a;border-radius:6px;">` +
                `<span style="font-size:11px;color:#fde68a;max-width:100%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;" title="${esc(item.relPath)}">${esc(item.name)}</span>` +
                `</button>`,
            )
            .join("")
        : `<div style="grid-column:1/-1;text-align:center;padding:36px;color:#94a3b8;">ไม่พบไฟล์รูปในหมวดนี้ — วางไฟล์รูปในโฟลเดอร์ asset/${esc(activeTab === "__monsters__" ? "Enemies หรือ monster" : activeTab)} แล้วกด "🔄 สแกนใหม่"</div>`) +
      `</div></div>`;

    modal.querySelector("#afp-close").onclick = () => modal.remove();
    modal.querySelector("#afp-search").oninput = (ev) => {
      query = ev.target.value;
      renderModal();
      const s = modal.querySelector("#afp-search");
      if (s) {
        s.focus();
        s.setSelectionRange(s.value.length, s.value.length);
      }
    };
    modal.querySelector("#afp-refresh").onclick = async () => {
      await fetchAssetManifest(true);
      Object.assign(cats, cachedManifest?.categories || {});
      renderModal();
    };
    modal.querySelector("#afp-upload-real")?.addEventListener("change", async (ev) => {
      const f = ev.target.files?.[0];
      if (!f) return;
      const folder = activeTab === "__monsters__" ? "Enemies" : activeTab;
      const fr = new FileReader();
      fr.onload = async () => {
        try {
          const res = await fetch("./api/upload-asset", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ folder, filename: f.name, dataUrl: String(fr.result || "") }),
          });
          if (res.ok) {
            const j = await res.json();
            if (j.manifest?.categories) {
              cachedManifest = j.manifest;
              Object.assign(cats, j.manifest.categories);
            }
            renderModal();
          }
        } catch {}
      };
      fr.readAsDataURL(f);
    });
    modal.querySelector("#afp-local-dir")?.addEventListener("change", async (ev) => {
      const files = [...(ev.target.files || [])].filter((f) => /\.(png|jpg|jpeg|webp|gif|svg)$/i.test(f.name));
      if (!files.length) return;
      for (const f of files) {
        const rel = (f.webkitRelativePath || f.name).replace(/\\/g, "/");
        const matchedFolder =
          ASSET_FOLDERS.find((af) => rel.toLowerCase().includes("/" + af.toLowerCase() + "/") || rel.toLowerCase().startsWith(af.toLowerCase() + "/")) ||
          (activeTab === "__monsters__" ? "Enemies" : activeTab);
        const url = URL.createObjectURL(f);
        cats[matchedFolder] ??= [];
        cats[matchedFolder].push({ name: f.name, relPath: rel, url });
      }
      renderModal();
    });
    modal.querySelectorAll("[data-afp-tab]").forEach((btn) => {
      btn.onclick = () => {
        activeTab = btn.dataset.afpTab;
        renderModal();
      };
    });
    modal.querySelectorAll("[data-afp-pick]").forEach((btn) => {
      btn.onclick = () => {
        const picked = list[Number(btn.dataset.afpPick)];
        if (picked && typeof onSelect === "function") onSelect(picked.url, picked);
        modal.remove();
      };
    });
  };

  modal.addEventListener("click", (ev) => {
    if (ev.target === modal) modal.remove();
  });
  document.body.appendChild(modal);
  renderModal();
}

export function renderGenreBarHtml(draft, isStage = false) {
  const curGenre = draft?.gameGenre || (isStage ? "" : "brawler");
  const effectiveGenre = curGenre || "brawler";
  const preset = getGenrePreset(effectiveGenre);
  const vm = draft?.viewMode || (isStage ? "" : "2.5d");

  const toggles = isStage
    ? [
        { k: "allowWind", label: "🌬️ แรงลม" },
        { k: "allowJump", label: "⬆️ กระโดด" },
        { k: "allowThrow", label: "🪨 หยิบโยน" },
        { k: "allowWeather", label: "🌦️ สภาพอากาศ" },
        { k: "allowDrop", label: "🎁 ไอเทมดรอป" },
      ]
    : [
        { k: "enableWind", label: "🌬️ แรงลม" },
        { k: "enableJump", label: "⬆️ กระโดด" },
        { k: "enableThrow", label: "🪨 หยิบโยน" },
        { k: "enableWeather", label: "🌦️ สภาพอากาศ" },
        { k: "enableDrop", label: "🎁 ไอเทมดรอป" },
      ];

  return (
    `<div id="dsf-genre-studio-bar" style="margin:8px 0 12px;padding:12px;background:rgba(15,23,42,.72);border:1px solid #38bdf8;border-radius:10px;">` +
    `<div class="row" style="justify-content:space-between;align-items:center;flex-wrap:wrap;gap:10px;">` +
    `<label style="flex:1;min-width:260px;">` +
    `<b style="color:#fde68a;">🎮 ${isStage ? "แนวเกมเฉพาะด่านนี้ (6 แนว)" : "แนวเกมหลักของโปรเจกต์ (6 แนว)"}</b>` +
    `<select id="dsf-genre-select" data-key="gameGenre" style="margin-top:4px;">` +
    (isStage ? `<option value="" ${curGenre === "" ? "selected" : ""}>-- ใช้แนวเกมหลักของโปรเจกต์ --</option>` : "") +
    GAME_GENRES.map(
      (g) => `<option value="${esc(g.id)}" ${curGenre === g.id ? "selected" : ""}>${esc(g.icon + " " + g.label)}</option>`,
    ).join("") +
    `</select></label>` +
    `<label style="min-width:190px;"><b style="color:#bae6fd;">📐 มุมมอง 2D / 2.5D</b>` +
    `<select id="dsf-genre-viewmode" style="margin-top:4px;">` +
    (isStage ? `<option value="" ${vm === "" ? "selected" : ""}>-- ตามค่าหลัก --</option>` : "") +
    `<option value="2.5d" ${vm === "2.5d" ? "selected" : ""}>2.5D Isometric</option>` +
    `<option value="2d" ${vm === "2d" ? "selected" : ""}>2D แนวระนาบ</option>` +
    `<option value="random" ${vm === "random" ? "selected" : ""}>🎲 สุ่ม 2D/2.5D</option>` +
    `</select></label>` +
    `</div>` +
    `<div style="font-size:12px;color:#cbd5e1;margin:6px 0 8px;">${esc(preset.description)} · กล้อง: <b>${esc(preset.camera.mode)}</b> · ปุ่ม HUD: <b>${preset.hudButtons.length} ปุ่ม</b></div>` +
    `<div style="display:flex;flex-wrap:wrap;gap:8px;align-items:center;">` +
    `<span style="font-size:12px;color:#94a3b8;font-weight:700;">ผสมลูกเล่นข้ามแนว:</span>` +
    toggles
      .map(
        (t) =>
          `<label class="dsf-toggle" style="background:#1e293b;padding:4px 9px;border-radius:999px;border:1px solid #334155;font-size:12px;">` +
          `<input type="checkbox" data-genre-toggle="${esc(t.k)}" ${draft?.[t.k] !== false ? "checked" : ""}> <span>${esc(t.label)}</span></label>`,
      )
      .join("") +
    `</div></div>`
  );
}

export function bindGenreBar(root, draft, data, isStage, onPresetApplied) {
  const sel = root.querySelector("#dsf-genre-select");
  if (sel) {
    sel.addEventListener("change", () => {
      const nextGenre = sel.value;
      if (!nextGenre && isStage) {
        draft.gameGenre = "";
        onPresetApplied("คืนค่าด่านให้ใช้แนวเกมหลักของโปรเจกต์");
        return;
      }
      const preset = applyGenrePresetToDraft(draft, nextGenre, isStage);
      if (!isStage) {
        data.uiConfig = applyGenreHudToUiConfig(data.uiConfig, nextGenre);
      }
      onPresetApplied(`เปลี่ยนแนวเกมเป็น ${preset.icon} ${preset.shortLabel} (เซตกล้อง, ฟิสิกส์ และชุดปุ่ม HUD แล้ว)`);
    });
  }
  const vmSel = root.querySelector("#dsf-genre-viewmode");
  if (vmSel) {
    vmSel.addEventListener("change", () => {
      draft.viewMode = vmSel.value;
      const mainVm = root.querySelector('.field-grid [data-key="viewMode"]');
      if (mainVm) mainVm.value = vmSel.value;
    });
  }
  root.querySelectorAll("[data-genre-toggle]").forEach((cb) => {
    cb.addEventListener("change", () => {
      const k = cb.dataset.genreToggle;
      draft[k] = cb.checked;
      const synced = root.querySelector(`.field-grid [data-key="${k}"]`);
      if (synced && synced.type === "checkbox") synced.checked = cb.checked;
    });
  });
}

export function mountUiVisualEditor(container, draft, data, notify) {
  const ui = normalizeUiConfig(draft);
  Object.assign(draft, ui);

  let activeScreen = draft._editorScreen || "lobby";
  let previewGenre = data.settings?.gameGenre || "brawler";
  let selectedKind = activeScreen === "battle" ? "button" : "window";
  let selectedId = activeScreen === "battle" ? "hudAttack" : activeScreen;

  const getScreenButtons = (scr) => {
    const all = Object.values(draft.buttons || {}).filter((b) => b.screen === scr);
    if (scr === "battle") {
      const preset = getGenrePreset(previewGenre);
      const allowed = new Set(preset.hudButtons || []);
      return all.map((b) => ({ ...b, _inGenre: allowed.has(b.id) }));
    }
    return all;
  };

  const getSelectedObj = () => {
    if (selectedKind === "window") return draft.windows?.[selectedId] || null;
    return draft.buttons?.[selectedId] || null;
  };

  const renderEditor = () => {
    draft._editorScreen = activeScreen;
    const winObj = activeScreen !== "battle" ? draft.windows?.[activeScreen] : null;
    const btns = getScreenButtons(activeScreen);
    if (selectedKind === "window" && !winObj) {
      selectedKind = "button";
      selectedId = btns[0]?.id || "hudAttack";
    }
    if (selectedKind === "button" && !draft.buttons?.[selectedId]) {
      selectedId = btns[0]?.id || Object.keys(UI_BUTTON_DEFS)[0];
    }
    const selObj = getSelectedObj();

    container.innerHTML =
      `<div style="margin:8px 0 14px;padding:12px;background:#0f172a;border:1px solid #38bdf8;border-radius:12px;">` +
      `<div class="row" style="justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px;margin-bottom:10px;">` +
      `<b style="color:#fde68a;font-size:15px;">🎨 UI & HUD Editor (ลากย้ายตำแหน่ง · ย่อ-ขยาย · เปิด-ปิด · เปลี่ยนรูป/สี)</b>` +
      (activeScreen === "battle"
        ? `<label style="display:inline-flex;align-items:center;gap:6px;font-size:12px;">พรีวิวชุดปุ่มแนวเกม: ` +
          `<select id="uie-genre-preview" style="width:auto;">` +
          GAME_GENRES.map((g) => `<option value="${esc(g.id)}" ${previewGenre === g.id ? "selected" : ""}>${esc(g.icon + " " + g.shortLabel)}</option>`).join("") +
          `</select></label>`
        : `<small style="color:#94a3b8;">คลิกเลือกหน้าต่างหรือปุ่มในพรีวิว แล้วลากเพื่อย้ายตำแหน่ง</small>`) +
      `</div>` +
      `<div style="display:flex;flex-wrap:wrap;gap:6px;margin-bottom:10px;">` +
      UI_SCREEN_TABS.map(
        (t) =>
          `<button type="button" data-uie-screen="${esc(t.id)}" class="${t.id === activeScreen ? "selected" : ""}" style="font-size:12px;padding:5px 10px;">${esc(t.label)}</button>`,
      ).join("") +
      `</div>` +
      `<div style="display:grid;grid-template-columns:minmax(320px,1.35fr) minmax(260px,1fr);gap:12px;align-items:start;">` +
      // Left: Interactive Stage Preview
      `<div>` +
      `<div id="uie-stage" style="position:relative;width:100%;aspect-ratio:16/9;background:linear-gradient(180deg,#1e293b,#0f172a);border:2px solid #475569;border-radius:10px;overflow:hidden;user-select:none;">` +
      (winObj
        ? `<div data-uie-drag="window:${esc(winObj.id)}" style="position:absolute;left:50%;top:50%;width:72%;height:68%;margin-left:-36%;margin-top:-34%;border-radius:12px;padding:12px;box-sizing:border-box;cursor:move;` +
          `border:2px solid ${selectedKind === "window" ? "#facc15" : "rgba(148,163,184,0.6)"};` +
          `background-color:${esc(winObj.bgColor || "rgba(30,41,59,0.85)")};` +
          `color:${esc(winObj.textColor || "#f8fafc")};` +
          `opacity:${winObj.enabled === false ? 0.25 : Number(winObj.opacity ?? 1)};` +
          `${winObj.image ? `background-image:url('${esc(winObj.image)}');background-size:cover;background-position:center;` : ""}` +
          `transform:translate(${Number(winObj.x || 0)}px,${Number(winObj.y || 0)}px) scale(${Number(winObj.scale || 1)});">` +
          `<div style="font-weight:700;font-size:13px;pointer-events:none;">🪟 ${esc(winObj.label)} ${winObj.enabled === false ? "(ปิดอยู่)" : ""}</div>` +
          `</div>`
        : `<div style="position:absolute;top:8px;left:10px;font-size:11px;color:#94a3b8;pointer-events:none;">⚔️ ฉากต่อสู้ — แนวเกม: ${esc(getGenrePreset(previewGenre).label)}</div>`) +
      btns
        .map((b, i) => {
          const isSel = selectedKind === "button" && selectedId === b.id;
          const col = i % 3;
          const row = Math.floor(i / 3);
          const baseLeft = b.id === "hudJoy" ? 12 : activeScreen === "battle" ? 48 + col * 17 : 18 + col * 24;
          const baseTop = b.id === "hudJoy" ? 64 : activeScreen === "battle" ? 60 + row * 19 : 36 + row * 22;
          const dimmed = b.enabled === false || (activeScreen === "battle" && b._inGenre === false);
          return (
            `<div data-uie-drag="button:${esc(b.id)}" style="position:absolute;left:${baseLeft}%;top:${baseTop}%;padding:6px 11px;border-radius:8px;cursor:move;font-size:12px;font-weight:700;display:inline-flex;align-items:center;gap:5px;white-space:nowrap;` +
            `border:2px solid ${isSel ? "#facc15" : "#64748b"};` +
            `background-color:${esc(b.bgColor || "#1d4ed8")};` +
            `color:${esc(b.textColor || "#ffffff")};` +
            `opacity:${dimmed ? 0.28 : Number(b.opacity ?? 1)};` +
            `${b.image ? `background-image:url('${esc(b.image)}');background-size:contain;background-repeat:no-repeat;background-position:center;` : ""}` +
            `transform:translate(${Number(b.x || 0)}px,${Number(b.y || 0)}px) scale(${Number(b.scale || 1)});">` +
            `<span>${esc(b.icon || "🔘")}</span><span>${esc(b.label)}</span>` +
            `</div>`
          );
        })
        .join("") +
      `</div>` +
      // Quick item selector pills below stage
      `<div style="display:flex;flex-wrap:wrap;gap:5px;margin-top:8px;">` +
      (winObj
        ? `<button type="button" data-uie-sel="window:${esc(winObj.id)}" class="${selectedKind === "window" ? "selected" : ""}" style="font-size:11px;padding:3px 8px;">🪟 ${esc(winObj.label)}</button>`
        : "") +
      btns
        .map(
          (b) =>
            `<button type="button" data-uie-sel="button:${esc(b.id)}" class="${selectedKind === "button" && selectedId === b.id ? "selected" : ""}" style="font-size:11px;padding:3px 8px;${b.enabled === false ? "opacity:0.5;" : ""}">${esc(b.icon || "🔘")} ${esc(b.label)}</button>`,
        )
        .join("") +
      `</div></div>` +
      // Right: Inspector panel
      `<div style="background:#1e293b;border:1px solid #334155;border-radius:10px;padding:10px;display:flex;flex-direction:column;gap:8px;">` +
      (selObj
        ? `<div class="row" style="justify-content:space-between;align-items:center;">` +
          `<b style="color:#fde68a;">${selectedKind === "window" ? "🪟 แก้ไขหน้าต่าง" : "🔘 แก้ไขปุ่ม"}: ${esc(selObj.id)}</b>` +
          `<button type="button" id="uie-reset-pos" style="font-size:11px;padding:3px 8px;">↺ รีเซ็ตตำแหน่ง</button>` +
          `</div>` +
          `<label class="dsf-toggle"><input type="checkbox" id="uie-enabled" ${selObj.enabled !== false ? "checked" : ""}> <span>✅ เปิดใช้งาน${selectedKind === "window" ? "หน้าต่างนี้" : "ปุ่มนี้"}</span></label>` +
          `<label style="font-size:12px;">ชื่อแสดงผล<input type="text" id="uie-label" value="${esc(selObj.label || "")}"></label>` +
          `<label style="font-size:12px;">ขนาด (Scale): <b id="uie-scale-val">${Number(selObj.scale ?? 1).toFixed(2)}x</b><input type="range" id="uie-scale" min="0.5" max="2" step="0.05" value="${Number(selObj.scale ?? 1)}"></label>` +
          `<div style="display:grid;grid-template-columns:1fr 1fr;gap:6px;">` +
          `<label style="font-size:12px;">ตำแหน่ง X (px)<input type="number" id="uie-x" value="${Math.round(Number(selObj.x || 0))}"></label>` +
          `<label style="font-size:12px;">ตำแหน่ง Y (px)<input type="number" id="uie-y" value="${Math.round(Number(selObj.y || 0))}"></label>` +
          `</div>` +
          `<div style="display:grid;grid-template-columns:1fr 1fr;gap:6px;">` +
          `<label style="font-size:12px;">สีพื้นหลัง<input type="color" id="uie-bg" value="${/^#[0-9a-f]{6}$/i.test(selObj.bgColor) ? selObj.bgColor : "#1e293b"}"></label>` +
          `<label style="font-size:12px;">สีตัวอักษร<input type="color" id="uie-text" value="${/^#[0-9a-f]{6}$/i.test(selObj.textColor) ? selObj.textColor : "#ffffff"}"></label>` +
          `</div>` +
          `<label style="font-size:12px;">ความโปร่งใส (Opacity): <b id="uie-op-val">${Number(selObj.opacity ?? 1).toFixed(2)}</b><input type="range" id="uie-opacity" min="0.1" max="1" step="0.05" value="${Number(selObj.opacity ?? 1)}"></label>` +
          `<label style="font-size:12px;">รูปพื้นหลัง / ไอคอน (URL หรืออัปโหลด)` +
          `<input type="text" id="uie-image" value="${esc(String(selObj.image || "").startsWith("data:") ? "" : selObj.image || "")}" placeholder="${String(selObj.image || "").startsWith("data:") ? "อัปโหลดรูปไว้แล้ว" : "./assets/... หรือ https://..."}"></label>` +
          `<div class="row" style="gap:6px;flex-wrap:wrap;">` +
          `<label style="display:inline-flex;align-items:center;gap:4px;padding:5px 9px;border-radius:6px;background:#15803d;color:#fff;font-size:12px;cursor:pointer;font-weight:700;">📤 อัปโหลดรูป<input type="file" id="uie-image-file" accept="image/*" hidden></label>` +
          `<button type="button" id="uie-image-folder" style="font-size:12px;">📁 เลือกจาก Asset</button>` +
          `<button type="button" id="uie-image-clear" style="font-size:12px;background:#991b1b;">ล้างรูป/สี</button>` +
          `</div>`
        : `<p style="color:#94a3b8;">เลือกหน้าต่างหรือปุ่มเพื่อแก้ไข</p>`) +
      `</div></div></div>`;

    // Bind screen tabs
    container.querySelectorAll("[data-uie-screen]").forEach((btn) => {
      btn.onclick = () => {
        activeScreen = btn.dataset.uieScreen;
        selectedKind = activeScreen === "battle" ? "button" : "window";
        selectedId = activeScreen === "battle" ? getScreenButtons("battle")[0]?.id || "hudAttack" : activeScreen;
        renderEditor();
      };
    });

    // Genre preview switcher for HUD
    container.querySelector("#uie-genre-preview")?.addEventListener("change", (ev) => {
      previewGenre = ev.target.value;
      renderEditor();
    });

    // Selection buttons
    container.querySelectorAll("[data-uie-sel]").forEach((btn) => {
      btn.onclick = () => {
        const [kind, id] = btn.dataset.uieSel.split(":");
        selectedKind = kind;
        selectedId = id;
        renderEditor();
      };
    });

    // Drag and drop on preview stage
    container.querySelectorAll("[data-uie-drag]").forEach((el) => {
      el.addEventListener("pointerdown", (ev) => {
        ev.preventDefault();
        const [kind, id] = el.dataset.uieDrag.split(":");
        const targetObj = kind === "window" ? draft.windows[id] : draft.buttons[id];
        if (!targetObj) return;
        const needRerender = selectedKind !== kind || selectedId !== id;
        selectedKind = kind;
        selectedId = id;
        const startX = ev.clientX;
        const startY = ev.clientY;
        const origX = Number(targetObj.x || 0);
        const origY = Number(targetObj.y || 0);
        let moved = false;

        const onMove = (me) => {
          const dx = Math.round(me.clientX - startX);
          const dy = Math.round(me.clientY - startY);
          if (Math.abs(dx) > 2 || Math.abs(dy) > 2) moved = true;
          targetObj.x = origX + dx;
          targetObj.y = origY + dy;
          el.style.transform = `translate(${targetObj.x}px,${targetObj.y}px) scale(${Number(targetObj.scale || 1)})`;
          const ix = container.querySelector("#uie-x");
          const iy = container.querySelector("#uie-y");
          if (ix && !needRerender) ix.value = targetObj.x;
          if (iy && !needRerender) iy.value = targetObj.y;
        };
        const onUp = () => {
          window.removeEventListener("pointermove", onMove);
          window.removeEventListener("pointerup", onUp);
          if (needRerender || moved) renderEditor();
        };
        window.addEventListener("pointermove", onMove);
        window.addEventListener("pointerup", onUp);
      });
    });

    // Inspector field bindings
    if (selObj) {
      const syncTheme = () => applyGlobalUiTheme(draft);
      container.querySelector("#uie-enabled").onchange = (ev) => {
        selObj.enabled = ev.target.checked;
        renderEditor();
      };
      container.querySelector("#uie-label").oninput = (ev) => {
        selObj.label = ev.target.value;
        const dragEl = container.querySelector(`[data-uie-drag="${selectedKind}:${selectedId}"]`);
        if (dragEl && selectedKind === "button") {
          const spans = dragEl.querySelectorAll("span");
          if (spans[1]) spans[1].textContent = selObj.label;
        }
      };
      container.querySelector("#uie-scale").oninput = (ev) => {
        selObj.scale = Number(ev.target.value);
        container.querySelector("#uie-scale-val").textContent = selObj.scale.toFixed(2) + "x";
        const dragEl = container.querySelector(`[data-uie-drag="${selectedKind}:${selectedId}"]`);
        if (dragEl) dragEl.style.transform = `translate(${Number(selObj.x || 0)}px,${Number(selObj.y || 0)}px) scale(${selObj.scale})`;
      };
      container.querySelector("#uie-x").oninput = (ev) => {
        selObj.x = Number(ev.target.value || 0);
        renderEditor();
      };
      container.querySelector("#uie-y").oninput = (ev) => {
        selObj.y = Number(ev.target.value || 0);
        renderEditor();
      };
      container.querySelector("#uie-bg").oninput = (ev) => {
        selObj.bgColor = ev.target.value;
        syncTheme();
        renderEditor();
      };
      container.querySelector("#uie-text").oninput = (ev) => {
        selObj.textColor = ev.target.value;
        syncTheme();
        renderEditor();
      };
      container.querySelector("#uie-opacity").oninput = (ev) => {
        selObj.opacity = Number(ev.target.value);
        container.querySelector("#uie-op-val").textContent = selObj.opacity.toFixed(2);
        const dragEl = container.querySelector(`[data-uie-drag="${selectedKind}:${selectedId}"]`);
        if (dragEl) dragEl.style.opacity = String(selObj.opacity);
      };
      container.querySelector("#uie-image").onchange = (ev) => {
        selObj.image = ev.target.value.trim();
        renderEditor();
      };
      container.querySelector("#uie-image-file").onchange = async (ev) => {
        const f = ev.target.files?.[0];
        if (!f) return;
        const dataUrl = await new Promise((res) => {
          const fr = new FileReader();
          fr.onload = () => res(String(fr.result || ""));
          fr.readAsDataURL(f);
        });
        selObj.image = dataUrl;
        notify?.("อัปโหลดรูปสำเร็จ (กดบันทึกเพื่อใช้งานจริง)");
        renderEditor();
      };
      container.querySelector("#uie-image-folder").onclick = () => {
        openAssetFolderPicker(["Items", "Stages", "Effects", "Stand"], (url) => {
          selObj.image = url;
          notify?.("เลือกรูป " + url + " แล้ว");
          renderEditor();
        });
      };
      container.querySelector("#uie-image-clear").onclick = () => {
        selObj.image = "";
        selObj.bgColor = "";
        selObj.textColor = "";
        renderEditor();
      };
      container.querySelector("#uie-reset-pos").onclick = () => {
        selObj.x = 0;
        selObj.y = 0;
        selObj.scale = 1;
        renderEditor();
      };
    }
  };

  renderEditor();
}
