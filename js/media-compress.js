/**
 * Client-side media compression helper for Admin Studio uploads (works on GitHub Pages with no backend).
 * - Images -> resized (max 1280px) WebP q=0.78
 * - Audio  -> WebM/Opus (48kbps) via MediaRecorder (only kept if smaller)
 * - Video  -> resized (max 854px) WebM/VP8 (~900kbps, 24fps) via MediaRecorder (only kept if smaller)
 */

function fileToDataUrl(blob) {
  return new Promise((resolve, reject) => {
    const fr = new FileReader();
    fr.onload = () => resolve(String(fr.result || ""));
    fr.onerror = reject;
    fr.readAsDataURL(blob);
  });
}

function replaceExt(name, newExt) {
  const base = String(name || "upload").replace(/\.[^.]+$/, "");
  return `${base}.${newExt}`;
}

export async function compressImageFile(file, maxW = 1280, quality = 0.78) {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise((resolve, reject) => {
      const im = new Image();
      im.onload = () => resolve(im);
      im.onerror = reject;
      im.src = url;
    });
    const w = img.naturalWidth || img.width;
    const h = img.naturalHeight || img.height;
    const scale = w > maxW ? maxW / w : 1;
    const cw = Math.max(1, Math.round(w * scale));
    const ch = Math.max(1, Math.round(h * scale));
    const cv = document.createElement("canvas");
    cv.width = cw;
    cv.height = ch;
    cv.getContext("2d").drawImage(img, 0, 0, cw, ch);
    const blob = await new Promise((res) => cv.toBlob(res, "image/webp", quality));
    if (blob && blob.size > 0 && blob.size < file.size) {
      return {
        blob,
        name: replaceExt(file.name, "webp"),
        dataUrl: await fileToDataUrl(blob),
        beforeBytes: file.size,
        afterBytes: blob.size,
        compressed: true,
      };
    }
  } catch {} finally {
    URL.revokeObjectURL(url);
  }
  return {
    blob: file,
    name: file.name,
    dataUrl: await fileToDataUrl(file),
    beforeBytes: file.size,
    afterBytes: file.size,
    compressed: false,
  };
}

export async function compressAudioFile(file, audioBitsPerSecond = 48000) {
  if (typeof MediaRecorder === "undefined" || file.size < 120 * 1024) {
    return { blob: file, name: file.name, dataUrl: await fileToDataUrl(file), beforeBytes: file.size, afterBytes: file.size, compressed: false };
  }
  const mime = MediaRecorder.isTypeSupported("audio/webm;codecs=opus")
    ? "audio/webm;codecs=opus"
    : MediaRecorder.isTypeSupported("audio/webm")
      ? "audio/webm"
      : "";
  if (!mime) {
    return { blob: file, name: file.name, dataUrl: await fileToDataUrl(file), beforeBytes: file.size, afterBytes: file.size, compressed: false };
  }
  const url = URL.createObjectURL(file);
  try {
    const audio = new Audio(url);
    audio.crossOrigin = "anonymous";
    await new Promise((res, rej) => {
      audio.onloadedmetadata = res;
      audio.onerror = rej;
      audio.load();
    });
    if (!Number.isFinite(audio.duration) || audio.duration > 180) {
      // Skip re-encoding very long tracks (>3 min) in browser
      return { blob: file, name: file.name, dataUrl: await fileToDataUrl(file), beforeBytes: file.size, afterBytes: file.size, compressed: false };
    }
    const ctx = new AudioContext();
    const src = ctx.createMediaElementSource(audio);
    const dest = ctx.createMediaStreamDestination();
    src.connect(dest);
    const rec = new MediaRecorder(dest.stream, { mimeType: mime, audioBitsPerSecond });
    const chunks = [];
    rec.ondataavailable = (ev) => { if (ev.data?.size) chunks.push(ev.data); };
    const done = new Promise((res) => { rec.onstop = res; });
    rec.start();
    await audio.play();
    await new Promise((res) => { audio.onended = res; });
    rec.stop();
    await done;
    await ctx.close();
    const blob = new Blob(chunks, { type: "audio/webm" });
    if (blob.size > 0 && blob.size < file.size * 0.95) {
      return {
        blob,
        name: replaceExt(file.name, "webm"),
        dataUrl: await fileToDataUrl(blob),
        beforeBytes: file.size,
        afterBytes: blob.size,
        compressed: true,
      };
    }
  } catch {} finally {
    URL.revokeObjectURL(url);
  }
  return { blob: file, name: file.name, dataUrl: await fileToDataUrl(file), beforeBytes: file.size, afterBytes: file.size, compressed: false };
}

export async function compressVideoFile(file, maxW = 854, videoBitsPerSecond = 900000) {
  if (typeof MediaRecorder === "undefined" || file.size < 400 * 1024) {
    return { blob: file, name: file.name, dataUrl: await fileToDataUrl(file), beforeBytes: file.size, afterBytes: file.size, compressed: false };
  }
  const mime = MediaRecorder.isTypeSupported("video/webm;codecs=vp9,opus")
    ? "video/webm;codecs=vp9,opus"
    : MediaRecorder.isTypeSupported("video/webm;codecs=vp8,opus")
      ? "video/webm;codecs=vp8,opus"
      : MediaRecorder.isTypeSupported("video/webm")
        ? "video/webm"
        : "";
  if (!mime) {
    return { blob: file, name: file.name, dataUrl: await fileToDataUrl(file), beforeBytes: file.size, afterBytes: file.size, compressed: false };
  }
  const url = URL.createObjectURL(file);
  try {
    const vid = document.createElement("video");
    vid.src = url;
    vid.muted = true;
    vid.playsInline = true;
    await new Promise((res, rej) => {
      vid.onloadedmetadata = res;
      vid.onerror = rej;
      vid.load();
    });
    if (!Number.isFinite(vid.duration) || vid.duration > 60) {
      return { blob: file, name: file.name, dataUrl: await fileToDataUrl(file), beforeBytes: file.size, afterBytes: file.size, compressed: false };
    }
    const w = vid.videoWidth || 640;
    const h = vid.videoHeight || 360;
    const scale = w > maxW ? maxW / w : 1;
    const cv = document.createElement("canvas");
    cv.width = Math.max(2, Math.round(w * scale));
    cv.height = Math.max(2, Math.round(h * scale));
    const ctx = cv.getContext("2d");
    const stream = cv.captureStream(24);
    const rec = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond });
    const chunks = [];
    rec.ondataavailable = (ev) => { if (ev.data?.size) chunks.push(ev.data); };
    const done = new Promise((res) => { rec.onstop = res; });
    rec.start();
    await vid.play();
    const drawLoop = () => {
      if (vid.ended || vid.paused) return;
      ctx.drawImage(vid, 0, 0, cv.width, cv.height);
      requestAnimationFrame(drawLoop);
    };
    drawLoop();
    await new Promise((res) => { vid.onended = res; });
    rec.stop();
    await done;
    const blob = new Blob(chunks, { type: "video/webm" });
    if (blob.size > 0 && blob.size < file.size * 0.95) {
      return {
        blob,
        name: replaceExt(file.name, "webm"),
        dataUrl: await fileToDataUrl(blob),
        beforeBytes: file.size,
        afterBytes: blob.size,
        compressed: true,
      };
    }
  } catch {} finally {
    URL.revokeObjectURL(url);
  }
  return { blob: file, name: file.name, dataUrl: await fileToDataUrl(file), beforeBytes: file.size, afterBytes: file.size, compressed: false };
}

export async function compressMediaForUpload(file, autoCompress = true) {
  if (!autoCompress || !file) {
    return {
      blob: file,
      name: file?.name || "upload",
      dataUrl: file ? await fileToDataUrl(file) : "",
      beforeBytes: file?.size || 0,
      afterBytes: file?.size || 0,
      compressed: false,
    };
  }
  const type = String(file.type || "").toLowerCase();
  if (type.startsWith("image/")) return compressImageFile(file);
  if (type.startsWith("audio/")) return compressAudioFile(file);
  if (type.startsWith("video/")) return compressVideoFile(file);
  return {
    blob: file,
    name: file.name,
    dataUrl: await fileToDataUrl(file),
    beforeBytes: file.size,
    afterBytes: file.size,
    compressed: false,
  };
}

export function formatBytesShort(bytes) {
  if (bytes >= 1024 * 1024) return `${(bytes / 1024 / 1024).toFixed(2)} MB`;
  return `${(bytes / 1024).toFixed(1)} KB`;
}
