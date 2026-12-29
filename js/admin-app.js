import { DEFAULTS, clone } from "./data.js";
import { applyGlobalUiTheme } from "./ui-fx.js";
import { preloadSpriteSheets, drawStage } from "./render.js";
import * as store from "./store.js";
import { adminView } from "./admin.js";

const root = document.querySelector("#app");
const toastEl = document.querySelector("#toast");
let cfg = clone(DEFAULTS);
let timer = 0;

for (const [key, url] of Object.entries(globalThis.DSF_MEDIA || {})) {
  if (key.startsWith("ui") || ["duel", "locked"].includes(key)) {
    document.documentElement.style.setProperty("--" + key, 'url("' + url + '")');
  }
}

function toast(msg) {
  toastEl.textContent = msg;
  toastEl.classList.add("show");
  clearTimeout(timer);
  timer = setTimeout(() => toastEl.classList.remove("show"), 2500);
}

function renderAdminLogin() {
  root.innerHTML =
    '<div class="screen"><canvas class="backdrop" width="1280" height="720"></canvas><div class="backdrop-shade"></div>' +
    '<header class="top"><a href="index.html"><button type="button">‹ หน้าเล่นเกม</button></a><h1>ระบบผู้ดูแล</h1><div class="top-right"></div></header>' +
    '<main class="body"><section class="wood pad" style="max-width:460px;margin:2rem auto;">' +
    '<h2>เข้าสู่ระบบผู้ดูแล</h2><p>กรอกรหัสเพื่อจัดการการตั้งค่าและระบบเกม</p>' +
    (store.online ? '<input id="ownerName" placeholder="ชื่อผู้ดูแล" style="margin-bottom:.6rem;">' : "") +
    '<input id="ownerKey" type="password" placeholder="รหัสผู้ดูแล" autocomplete="off" style="margin-bottom:.8rem;">' +
    '<div class="row"><button id="unlock" class="primary">เข้าสู่ระบบผู้ดูแล</button><a href="index.html"><button type="button">เปิดหน้าเกมหลัก</button></a></div>' +
    '<p id="adminHint" class="small" style="margin-top:.6rem;"></p>' +
    '</section></main></div>';

  const bg = root.querySelector(".backdrop")?.getContext("2d");
  if (bg) drawStage(bg, cfg.stages[0] || DEFAULTS.stages[0]);

  const unlockBtn = root.querySelector("#unlock");
  const keyInput = root.querySelector("#ownerKey");
  const hint = root.querySelector("#adminHint");

  const doUnlock = async () => {
    unlockBtn.disabled = true;
    hint.textContent = "";
    try {
      if (store.online) {
        await store.login(root.querySelector("#ownerName").value, keyInput.value);
      } else {
        await store.authorizeLocal(keyInput.value);
      }
      if (!store.adminAllowed()) {
        store.logout();
        throw new Error("เฉพาะผู้ดูแล");
      }
      openAdmin();
    } catch (err) {
      hint.className = "error";
      hint.textContent = err.message || "รหัสผู้ดูแลไม่ถูกต้อง";
      unlockBtn.disabled = false;
    }
  };

  unlockBtn.onclick = doUnlock;
  keyInput.onkeydown = (ev) => {
    if (ev.key === "Enter") doUnlock();
  };
}

function openAdmin() {
  if (!store.adminAllowed()) return renderAdminLogin();
  adminView(
    root,
    cfg,
    () => {
      store.logout();
      renderAdminLogin();
    },
    toast,
    (nextCfg) => {
      cfg = nextCfg;
      globalThis.__DSF_ITEMS_MAP = Object.fromEntries((cfg?.items || []).map((x) => [x.id, x]));
      preloadSpriteSheets(cfg);
      applyGlobalUiTheme(cfg?.uiConfig);
    },
    () => {
      if (!store.adminAllowed()) return;
      window.open("index.html", "_blank", "noopener");
    },
  );
}

(async () => {
  try {
    const loaded = await store.loadConfig();
    if (loaded) cfg = loaded;
  } catch {}
  globalThis.__DSF_ITEMS_MAP = Object.fromEntries((cfg?.items || []).map((x) => [x.id, x]));
  preloadSpriteSheets(cfg);
  applyGlobalUiTheme(cfg?.uiConfig);
  if (store.adminAllowed()) openAdmin();
  else renderAdminLogin();
})();
