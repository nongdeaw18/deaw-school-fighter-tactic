import { validate } from "./validate.js";
import { SERVER_URL, FIREBASE_RTDB_URL } from "../config.js";
import { updateArtConfig,DEFAULTS, clone, freshProfile, profileAction } from "./data.js?v=20261229a";
import {salt,verifier} from "./owner.js";
import { dryRunMigrateSave, commitMigrateSave, normalizeClassId } from "./v0911-bridge.js";

export function previewAndMigrateAccount(rawAccount, commit = false) {
  const dry = dryRunMigrateSave(rawAccount);
  if (!dry?.ok || !commit) return dry;
  return commitMigrateSave(rawAccount);
}
export let lab=false;
export async function authorizeLocal(key){
 if(online||await hash(key.trim(),salt)!==verifier)throw Error("รหัสผู้ดูแลไม่ถูกต้อง");
 auth={admin:true};
}
export function enterLab(){
 if(!adminAllowed()) throw Error("เฉพาะผู้ดูแล");
 lab=true;online=false;
}

const PREFIX = "dsf-1:",
  memory = {};
const get = (k, f) => {
    try {
      return JSON.parse(localStorage.getItem(PREFIX + k)) ?? f;
    } catch {
      return memory[k] ?? f;
    }
  },
  put = (k, x) => {
    memory[k] = x;
    try {
      localStorage.setItem(PREFIX + k, JSON.stringify(x));
    } catch {
      console.warn("Local storage full");
    }
  };
export let online = Boolean(SERVER_URL?.trim()); export const
  base = (SERVER_URL || "").replace(/\/$/, "");
let auth = null;
export const usernameOk = (s) =>
  /^[\p{L}\p{M}\p{N}_-]{1,24}$/u.test(s) &&
  !["__proto__", "constructor", "prototype"].includes(s);
async function hash(password, salt) {
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(password),
    "PBKDF2",
    false,
    ["deriveBits"],
  );
  const bytes = await crypto.subtle.deriveBits(
    {
      name: "PBKDF2",
      salt: new TextEncoder().encode(salt),
      iterations: 120000,
      hash: "SHA-256",
    },
    key,
    256,
  );
  return Array.from(new Uint8Array(bytes), (b) =>
    b.toString(16).padStart(2, "0"),
  ).join("");
}
export async function api(
  path,
  data,
  method = data === undefined ? "GET" : "POST",
) {
  const res = await fetch(base + "/api/" + path, {
    method,
    headers: {
      "Content-Type": "application/json",
      ...(auth?.token ? { Authorization: "Bearer " + auth.token } : {}),
    },
    ...(data !== undefined ? { body: JSON.stringify(data) } : {}),
  });
  const out = await res.json();
  if (!res.ok) throw new Error(out.error || "เชื่อมต่อไม่สำเร็จ");
  return out;
}
export async function login(username, password, register = false) {
  username = username.trim().toLowerCase();
  if (!usernameOk(username) || password.length < (online?6:1))
    throw Error("ตรวจชื่อและรหัสผ่านอีกครั้ง");
  if (online) {
    auth = await api(register ? "register" : "login", { username, password });
    return auth.profile;
  }
  let users = get("users", {});
  if (register) {
    if (Object.hasOwn(users, username)) throw Error("ชื่อผู้ใช้นี้มีแล้ว");
    let salt = crypto.randomUUID();
    users[username] = {
      salt,
      hash: await hash(password, salt),
      profile: freshProfile(username),
    };
    put("users", users);
  } else {
    if (
      !Object.hasOwn(users, username) ||
      users[username].hash !== (await hash(password, users[username].salt))
    )
      throw Error("ชื่อผู้ใช้หรือรหัสผ่านไม่ถูกต้อง");
  }
  auth = { username, admin: false };
  return clone(users[username].profile);
}
export function guest(name = "ทดลอง") {
  if(!lab)auth={ username:name, admin:false,guest:true };
  return freshProfile(name);
}
export function logout() {
  auth = null;
}
export const adminAllowed = () => !!auth?.admin;
export function token() {
  return auth?.token;
}
async function configDB(write,value){
 if(typeof indexedDB==="undefined"){
   if(write){localStorage.setItem(PREFIX+"config",JSON.stringify(value));return value;}
   return get("config",{});
 }
 const db=await new Promise((resolve,reject)=>{const req=indexedDB.open("dsf-config",1);req.onupgradeneeded=()=>req.result.createObjectStore("config");req.onerror=()=>reject(req.error);req.onsuccess=()=>resolve(req.result);});
 try{return await new Promise((resolve,reject)=>{
  const tx=db.transaction("config",write?"readwrite":"readonly"),os=tx.objectStore("config"),req=write?os.put(value,"current"):os.get("current");
  tx.oncomplete=()=>resolve(write?value:req.result);tx.onerror=()=>reject(tx.error);tx.onabort=()=>reject(tx.error);
 });}finally{db.close();}
}
export async function fetchFirebaseConfig() {
  const baseUrl = getFirebaseUrl();
  if (!baseUrl) return null;
  try {
    const res = await fetch(`${baseUrl}/dsf_config.json`);
    if (!res.ok) return null;
    const data = await res.json();
    return data && typeof data === "object" ? data : null;
  } catch {
    return null;
  }
}
export async function saveFirebaseConfig(cfg) {
  const baseUrl = getFirebaseUrl();
  if (!baseUrl || !cfg || typeof cfg !== "object") return false;
  try {
    const res = await fetch(`${baseUrl}/dsf_config.json`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ...cfg, _syncedAt: new Date().toISOString() }),
    });
    return res.ok;
  } catch {
    return false;
  }
}

export async function loadConfig() {
  if (online) {
    const c = await api("config");
    return updateArtConfig({ ...clone(DEFAULTS), ...c });
  }
  const fbCfg = await fetchFirebaseConfig();
  if (fbCfg) {
    const merged = updateArtConfig({ ...clone(DEFAULTS), ...fbCfg });
    try { await configDB(true, merged); } catch {}
    return merged;
  }
  let saved;try{saved=await configDB(false);}catch{}
  return updateArtConfig({ ...clone(DEFAULTS), ...(saved??get("config", {})) });
}
export async function saveConfig(cfg) {
  if(!adminAllowed()) throw Error("เฉพาะผู้ดูแล");
  Object.assign(cfg.flags,{market:false,trade:false,gift:false,transfer:false});
  validate(cfg);
  if (SERVER_URL?.trim()) return api("admin/config", cfg);
  await configDB(true,cfg);
  if (getFirebaseUrl()) saveFirebaseConfig(cfg).catch(() => {});
  return cfg;
}
export async function saveProfile(profile) {
  if (lab||auth?.quickDemo) return profile;
  if (online) throw new Error("ใช้ API สำหรับแก้ไขโปรไฟล์");
  if (auth?.guest) saveGuest(profile);
  else if (auth?.username) {
    let u = get("users", {});
    if (u[auth.username]) u[auth.username].profile = clone(profile);
    put("users", u);
  }
  return profile;
}
export async function updateProfile(profile, cfg, action) {
  if (online) return api("profile/action", action);
  const p = profileAction(clone(profile), cfg, action);
  await saveProfile(p);
  return p;
}
export async function leaderboard() {
  if (online) return api("leaderboard");
  let p = Object.values(get("users", {})).map((x) => x.profile);
  p.push(...Object.values(guests()));
  return p.map((x) => ({
    username: x.username,
    avatar: x.avatar,
    scores: x.scores,
  }));
}
export async function uploadFile(file, purpose = "asset") {
  if (!file) return "";
  if (file.size > 8 * 1024 * 1024) throw Error("ขนาดไฟล์ไม่เกิน 8 MB");
  const url = await new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(r.result);
    r.onerror = reject;
    r.readAsDataURL(file);
  });
  if (online)
    return (await api("upload", { data: url, purpose, name: file.name })).url;
  return url;
}
export function readLocalUsers() {
  return Object.values(get("users", {})).map((x) => x.profile);
}
export function saveLocalUser(p) {
  let u = get("users", {});
  if (u[p.username]) {
    u[p.username].profile = p;
    put("users", u);
  }
}
const norm=s=>s.trim().toLowerCase();
function guests(){
 const list=get("guestProfiles",{}),prior=get("guest",null);
 if(prior?.username&&!Object.hasOwn(list,norm(prior.username)))list[norm(prior.username)]=prior;
 return list
}
function saveGuest(p){
 const list=guests();list[norm(p.username)]=p;
 put("guestProfiles",list);put("guest",null)
}
export function savedNames(){
 return online?Object.keys(get("guestKeys",{})):[...Object.values(guests()).map(p=>p.username),...Object.keys(get("users",{}))]
}
export function topScores(list,mode){
 return list.filter(p=>Number(p.scores?.[mode])>0).sort((a,b)=>b.scores[mode]-a.scores[mode]||a.username.localeCompare(b.username,"th")).slice(0,3)
}
export async function play(name,password=""){
 const key=norm(name);
 if(!key)throw Error("กรุณาใส่ชื่อผู้เล่น");
 if(!usernameOk(key))throw Error("ใช้ตัวอักษร ตัวเลข _ หรือ - ไม่เกิน 24 ตัว");
 if(online){
   const keys=get("guestKeys",{}),prev=get("guestInfo",null);
   if(prev?.name)keys[norm(prev.name)]=prev.code;
   if(Object.hasOwn(keys,key)){
     const p=await login(key,keys[key]);put("guestInfo",{name:key,code:keys[key]});
     if(password)await upgrade(p,password);
     return p
   }
   if(password){
     if(password.length<6)throw Error("รหัสผ่านออนไลน์อย่างน้อย 6 ตัว หรือเว้นว่าง");
     auth=await api("play",{username:key,password});return auth.profile
   }
   const code=crypto.randomUUID(),p=await login(key,code,true);
   keys[key]=code;put("guestKeys",keys);put("guestInfo",{name:key,code});return p
 }
 if(Object.hasOwn(get("users",{}),key)){
   if(!password)throw Error("ชื่อนี้ตั้งรหัสผ่านไว้ กรุณาใส่รหัสผ่าน");
   return login(key,password)
 }
 const list=guests();
 const p=Object.hasOwn(list,key)?clone(list[key]):freshProfile(name.trim());
 auth={guest:true,admin:false,username:p.username};
 if(password)await upgrade(p,password);else saveGuest(p);
 return p
}
export async function upgrade(p, password) {
  if (lab || password.length < (online?6:1)) throw Error("ต้องมีอย่างน้อย 6 ตัว");
  if (online) {
    if (get("guestInfo", {})?.name !== p.username) throw Error("เฉพาะผู้เยี่ยมชม");
    await api("password", { password });
    put("guestInfo", null);const keys=get("guestKeys",{});delete keys[norm(p.username)];put("guestKeys",keys);
  } else {
    if (!auth.guest) throw Error("เฉพาะผู้เยี่ยมชม");
    await login(p.username, password, true);
    await saveProfile(p);
    const list=guests();delete list[norm(p.username)];put("guestProfiles",list);put("guest",null);
  }
}

export function quickGame(name){auth={quickDemo:true};return {...freshProfile(name),created:true,quickDemo:true}}

const FB_URL_KEY = "dsf-firebase-url";
export function getFirebaseUrl() {
  try {
    const saved = localStorage.getItem(FB_URL_KEY);
    if (saved && saved.trim()) return saved.trim().replace(/\/+$/, "");
  } catch {}
  return String(FIREBASE_RTDB_URL || "").trim().replace(/\/+$/, "");
}
export function setFirebaseUrl(url) {
  const clean = String(url || "").trim().replace(/\/+$/, "");
  try {
    if (clean) localStorage.setItem(FB_URL_KEY, clean);
    else localStorage.removeItem(FB_URL_KEY);
  } catch {}
  return clean;
}
export async function fetchFirebasePlayers() {
  const baseUrl = getFirebaseUrl();
  if (!baseUrl) return [];
  try {
    const res = await fetch(`${baseUrl}/players.json`);
    if (!res.ok) return [];
    const data = await res.json();
    if (!data || typeof data !== "object") return [];
    return Object.values(data).filter((x) => x && x.username);
  } catch {
    return [];
  }
}
export async function saveFirebasePlayer(profileData) {
  const baseUrl = getFirebaseUrl();
  if (!baseUrl || !profileData?.username) return false;
  const key = norm(profileData.username).replace(/[.#$\[\]\/]/g, "_");
  try {
    const payload = {
      username: profileData.username,
      avatar: profileData.avatar && String(profileData.avatar).length < 180000 ? profileData.avatar : "",
      coins: Number(profileData.coins || 0),
      scores: profileData.scores || { solo: 0, pvp: 0 },
      wins: profileData.wins || { solo: 0, pvp: 0 },
      lastSeenAt: new Date().toISOString(),
    };
    const res = await fetch(`${baseUrl}/players/${encodeURIComponent(key)}.json`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    return res.ok;
  } catch {
    return false;
  }
}
export async function deleteFirebasePlayers(usernames = []) {
  const baseUrl = getFirebaseUrl();
  if (!baseUrl) return;
  for (const un of usernames) {
    const key = norm(String(un || "")).replace(/[.#$\[\]\/]/g, "_");
    if (!key) continue;
    try { await fetch(`${baseUrl}/players/${encodeURIComponent(key)}.json`, { method: "DELETE" }); } catch {}
  }
}
export function deleteLocalUsers(usernames = []) {
  const keys = new Set(usernames.map((u) => norm(String(u || ""))));
  const u = get("users", {});
  for (const k of Object.keys(u)) {
    if (keys.has(norm(k))) delete u[k];
  }
  put("users", u);
  const g = guests();
  for (const k of Object.keys(g)) {
    if (keys.has(norm(k))) delete g[k];
  }
  put("guestProfiles", g);
}

/* ================= GitHub Repo Direct Upload (Admin Studio) ================= */
const GH_CFG_KEY = "dsf-github-sync-v1";
export function getGitHubSyncConfig() {
  try {
    const raw = JSON.parse(localStorage.getItem(GH_CFG_KEY) || "null");
    if (raw && typeof raw === "object") {
      return {
        owner: String(raw.owner || "nongdeaw18").trim(),
        repo: String(raw.repo || "deaw-school-fighter-tactic").trim(),
        branch: String(raw.branch || "main").trim(),
        token: String(raw.token || "").trim(),
      };
    }
  } catch {}
  return { owner: "nongdeaw18", repo: "deaw-school-fighter-tactic", branch: "main", token: "" };
}
export function setGitHubSyncConfig(cfg) {
  const next = {
    owner: String(cfg?.owner || "nongdeaw18").trim(),
    repo: String(cfg?.repo || "deaw-school-fighter-tactic").trim(),
    branch: String(cfg?.branch || "main").trim(),
    token: String(cfg?.token || "").trim(),
  };
  try { localStorage.setItem(GH_CFG_KEY, JSON.stringify(next)); } catch {}
  return next;
}
function dataUrlToBase64(dataUrl) {
  const i = String(dataUrl || "").indexOf(",");
  return i >= 0 ? dataUrl.slice(i + 1) : String(dataUrl || "");
}
export async function uploadAssetToGitHub(repoPath, base64OrDataUrl, message = "Upload asset from Admin Studio") {
  const gh = getGitHubSyncConfig();
  if (!gh.token || !gh.owner || !gh.repo) throw Error("กรุณาใส่ GitHub Token และชื่อ Repo ก่อนอัปโหลด");
  const cleanPath = String(repoPath || "").replace(/^\/+/, "");
  const apiUrl = `https://api.github.com/repos/${encodeURIComponent(gh.owner)}/${encodeURIComponent(gh.repo)}/contents/${cleanPath.split("/").map(encodeURIComponent).join("/")}`;
  const headers = {
    Authorization: `Bearer ${gh.token}`,
    Accept: "application/vnd.github+json",
    "Content-Type": "application/json",
  };
  let sha = undefined;
  try {
    const chk = await fetch(`${apiUrl}?ref=${encodeURIComponent(gh.branch || "main")}`, { headers });
    if (chk.ok) {
      const meta = await chk.json();
      if (meta?.sha) sha = meta.sha;
    }
  } catch {}
  const body = {
    message,
    content: dataUrlToBase64(base64OrDataUrl),
    branch: gh.branch || "main",
    ...(sha ? { sha } : {}),
  };
  const res = await fetch(apiUrl, { method: "PUT", headers, body: JSON.stringify(body) });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw Error(err.message || `อัปโหลดเข้า GitHub ไม่สำเร็จ (${res.status})`);
  }
  return {
    path: cleanPath,
    rawUrl: `https://raw.githubusercontent.com/${gh.owner}/${gh.repo}/${gh.branch || "main"}/${cleanPath}`,
    relativeUrl: `./${cleanPath}`,
  };
}