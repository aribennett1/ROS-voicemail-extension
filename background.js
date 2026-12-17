// Register synchronously so Chrome can wake the worker for delayed downloads.
// Session storage preserves pending clicks when the service worker stops.
const INTENT_KEY = "voicemailIntents";
let operations = Promise.resolve();
function serialize(action) {
  const result = operations.then(action);
  operations = result.catch(() => {});
  return result;
}
async function loadPending() {
  const stored = await chrome.storage.session.get(INTENT_KEY);
  return (stored[INTENT_KEY] || []).filter(intent => intent.expires > Date.now());
}
function sourceURL(raw) {
  try {
    const url = new URL(raw);
    if (url.protocol === "https:" && ["mail.google.com", "mail-attachment.googleusercontent.com"].includes(url.hostname)) return url;
  } catch {}
  return null;
}
// A single listener avoids Chrome arbitrating even empty suggestions from two
// extensions. Ask the download's creator for its persisted lecture filename.
function lectureFilename(item, suggest) {
  let finished = false;
  const finish = filename => {
    if (finished) return;
    finished = true;
    clearTimeout(timer);
    if (typeof filename === "string" && filename &&
        !/[\\/\x00-\x1f]/.test(filename) && filename !== "." && filename !== ".." &&
        new TextEncoder().encode(filename).length <= 255) {
      suggest({ filename, conflictAction: "uniquify" });
    } else {
      suggest();
    }
  };
  const timer = setTimeout(() => finish(), 3000);
  try {
    chrome.runtime.sendMessage(item.byExtensionId,
      { type: "torahanytime-filename-v1", url: item.url })
      .then(response => finish(response?.filename), () => finish());
  } catch {
    finish();
  }
}
chrome.downloads.onDeterminingFilename.addListener((item, suggest) => {
  if (item.byExtensionId && item.byExtensionName === "TorahAnytime Audio Downloader") {
    lectureFilename(item, suggest);
    return true;
  }
  const basename = item.filename.split(/[\\/]/).pop();
  const source = sourceURL(item.referrer) || (!item.referrer && sourceURL(item.finalUrl || item.url));
  // Leave downloads created by other extensions to their own filename listeners.
  if (item.byExtensionId || !/^voicemail(?: \(\d+\))?\.wav$/i.test(basename) || !source) {
    suggest();
    return;
  }
  serialize(async () => {
    const pending = await loadPending();
    const account = source.pathname.match(/\/u\/\d+\//)?.[0];
    const matches = pending.filter(intent => !account || intent.account === account);
    // Repeated clicks for one caller are safe; different callers are ambiguous.
    if (!matches.length || new Set(matches.map(intent => intent.phone)).size !== 1) {
      suggest();
      return;
    }
    const intent = matches[0];
    await chrome.storage.session.set({ [INTENT_KEY]: pending.filter(candidate => candidate !== intent) });
    suggest({ filename: `Voicemail - ${intent.phone}.wav`, conflictAction: "uniquify" });
  }).catch(error => {
    console.warn("Voicemail naming failed", error);
    suggest();
  });
  return true;
});
chrome.runtime.onMessage.addListener((message, sender, reply) => {
  if (message?.type !== "arm-native-voicemail") return;
  try {
    if (sender.id !== chrome.runtime.id || !sender.tab || new URL(sender.url).origin !== "https://mail.google.com" || !/^\d{7,15}$/.test(message.phone)) {
      throw new Error("Open the voicemail in Gmail first.");
    }
    const account = new URL(sender.url).pathname.match(/\/u\/\d+\//)?.[0];
    serialize(async () => {
      const pending = await loadPending();
      pending.push({ phone: message.phone, account, expires: Date.now() + 120000 });
      await chrome.storage.session.set({ [INTENT_KEY]: pending });
      reply({ ok: true });
    }).catch(error => reply({ ok: false, error: error.message }));
    return true;
  } catch (error) { reply({ ok: false, error: error.message }); }
});
