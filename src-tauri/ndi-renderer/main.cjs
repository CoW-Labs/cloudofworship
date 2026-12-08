// Dedicated offscreen Chromium helper. Vue renders; Rust owns NDI and frame
// pacing. This process never creates a visible window or captures the desktop.
// One helper serves every NDI source: each source is its own offscreen window
// in its own session, opened and closed by Rust over stdin.
const { app, BrowserWindow, ipcMain, session } = require('electron');
const fs = require('node:fs');
const http = require('node:http');
const https = require('node:https');
const path = require('node:path');
const crypto = require('node:crypto');
const readline = require('node:readline');
const { packet, mediaPath, within, rewriteScene } = require('./transport.cjs');

console.log = (...args) => console.error(...args);
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');
app.commandLine.appendSwitch('force-device-scale-factor', '1');
let server, origin, config, latestScene = null, rawScene = null;
let writing = false;
// source -> { source, session, width, height, fps, win, contents, audioWin, audioContents, ready, receivers }
const outputs = new Map();
// Latest unsent picture per source. Map order rotates sources fairly.
const pendingFrames = new Map();
const audioQueue = [];
const token = crypto.randomBytes(32).toString('hex');
// Every packet for an output carries its source and the session Rust gave
// that open, so Rust can drop what an earlier window of the source wrote.
const tag = (output) => ({ source: output.source, session: output.session });
// With no output this is a whole-helper error, which ends every output.
const fail = (message, output) => send({ kind: 'error', message: String(message), ...(output ? tag(output) : {}) });
const PAGE_LOAD_LIMIT_MS = 20000;
const withinLimit = (promise, message) => {
  let timer;
  const limit = new Promise((_, reject) => { timer = setTimeout(() => reject(new Error(message)), PAGE_LOAD_LIMIT_MS); });
  return Promise.race([promise, limit]).finally(() => clearTimeout(timer));
};

function send(header, bytes) {
  // Keep at most one unsent picture per source; a slow pipe must drop
  // pictures, never accumulate latency. Audio has a small queue and goes first.
  if (header.kind === 'video') {
    pendingFrames.delete(header.source);
    pendingFrames.set(header.source, { header, bytes });
  } else {
    if (audioQueue.length >= 16) audioQueue.shift();
    audioQueue.push({ header, bytes });
  }
  pump();
}
function nextPacket() {
  if (audioQueue.length) return audioQueue.shift();
  for (const [source, frame] of pendingFrames) { pendingFrames.delete(source); return frame; }
  return null;
}
function pump() {
  if (writing) return;
  const next = nextPacket();
  if (!next) return;
  writing = true;
  const buffers = packet(next.header, next.bytes);
  process.stdout.cork();
  for (let i = 0; i < buffers.length - 1; i++) process.stdout.write(buffers[i]);
  process.stdout.write(buffers.at(-1), () => { writing = false; pump(); });
  process.stdout.uncork();
}
function streamFile(req, res, file) {
  fs.stat(file, (error, stat) => {
    if (error || !stat.isFile()) { res.writeHead(404).end(); return; }
    const mime = { '.html':'text/html', '.js':'text/javascript', '.css':'text/css', '.json':'application/json', '.woff2':'font/woff2', '.mp4':'video/mp4', '.webm':'video/webm', '.mp3':'audio/mpeg', '.png':'image/png', '.jpg':'image/jpeg', '.svg':'image/svg+xml' }[path.extname(file)] || 'application/octet-stream';
    const range = req.headers.range?.match(/^bytes=(\d+)-(\d*)$/);
    const start = range ? Number(range[1]) : 0;
    const end = range && range[2] ? Math.min(Number(range[2]), stat.size - 1) : stat.size - 1;
    if (start > end || start >= stat.size) { res.writeHead(416, { 'Content-Range': `bytes */${stat.size}` }).end(); return; }
    res.writeHead(range ? 206 : 200, { 'Content-Type':mime, 'Content-Length':end-start+1, 'Accept-Ranges':'bytes', ...(range ? {'Content-Range':`bytes ${start}-${end}/${stat.size}`} : {}) });
    const stream = fs.createReadStream(file, {start, end});
    stream.on('error', () => res.destroy()); stream.pipe(res);
    res.on('close', () => stream.destroy());
  });
}

const outputFor = (contents) => {
  for (const output of outputs.values()) if (output.contents === contents) return output;
  return null;
};
const audioOutputFor = (contents) => {
  for (const output of outputs.values()) if (output.audioContents === contents) return output;
  return null;
};

async function boot(settings) {
  config = settings;
  app.setPath('userData', config.profileRoot);
  await app.whenReady();
  app.dock?.hide();
  server = http.createServer((req,res) => {
    if (req.headers.authorization !== `Bearer ${token}`) { res.writeHead(403).end(); return; }
    let pathname;
    try { pathname = new URL(req.url, 'http://localhost').pathname; } catch { res.writeHead(400).end(); return; }
    if (pathname === '/audio') { res.writeHead(200, {'Content-Type':'text/html'}).end('<!doctype html><title>NDI audio</title>'); return; }
    if (pathname.startsWith('/media/')) {
      try {
        const file = mediaPath(config.mediaRoot, pathname.slice(7));
        fs.realpath(file, (err, real) => {
          if (err || !within(fs.realpathSync(config.mediaRoot), real)) res.writeHead(404).end();
          else streamFile(req,res,real);
        });
      } catch { res.writeHead(403).end(); }
      return;
    }
    if (config.devUrl) {
      const target = new URL(req.url, config.devUrl);
      const headers = {...req.headers,host:target.host}; delete headers.authorization;
      const proxy = (target.protocol === 'https:' ? https : http).request(target, { headers }, upstream => {
        res.writeHead(upstream.statusCode || 502, upstream.headers); upstream.pipe(res);
      });
      proxy.on('error', () => { if (!res.headersSent) res.writeHead(502); res.end(); });
      req.pipe(proxy); return;
    }
    try {
      const relative = decodeURIComponent(pathname).replace(/^\/+/, '');
      const file = path.resolve(config.frontendRoot, relative);
      if (!within(config.frontendRoot,file)) { res.writeHead(403).end(); return; }
      const exists = fs.existsSync(file) && fs.statSync(file).isFile();
      const fallback = path.join(config.frontendRoot, '200.html');
      streamFile(req,res,exists ? file : fs.existsSync(fallback) ? fallback : path.join(config.frontendRoot,'index.html'));
    } catch { res.writeHead(400).end(); }
  });
  await new Promise(resolve => server.listen(0,'127.0.0.1',resolve));
  origin = `http://127.0.0.1:${server.address().port}`;
  applyScene();

  ipcMain.on('ready', event => {
    const output = outputFor(event.sender);
    if (!output) return;
    output.ready = true;
    if (latestScene) event.sender.send('scene', latestScene);
  });
  ipcMain.on('playback', (event,payload) => {
    const output = outputFor(event.sender);
    if (output) send({kind:'playback',...tag(output),payload});
  });
  ipcMain.handle('audio-source', event => {
    const output = audioOutputFor(event.sender);
    if (!output) throw new Error('Not an audio collector');
    return output.contents.getMediaSourceId(output.audioContents);
  });
  ipcMain.on('audio', (event,metadata,data) => {
    const output = audioOutputFor(event.sender);
    if (!output) return;
    const bytes = Buffer.from(data);
    if (bytes.length !== metadata.channels * metadata.samples * 4 || metadata.channels > 8 || metadata.samples > 8192) return;
    send({kind:'audio',...metadata,...tag(output)},bytes);
  });
  ipcMain.on('audio-error', (event,message) => {
    const output = audioOutputFor(event.sender);
    if (!output) return;
    // Without a working capture, tab audio would play from this computer's
    // speakers on top of the live window. Silence it instead.
    output.contents.setAudioMuted(true);
    send({kind:'warning',...tag(output),message:`Audio capture failed, so this NDI output has no sound: ${message}`});
  });
}

// Scenes can arrive before boot has an origin to point media at; hold the
// newest one until then. Rewrite once for every output, not once per window.
function applyScene() {
  if (!origin || !rawScene) return;
  latestScene = rewriteScene(rawScene, config.mediaRoot, origin);
  rawScene = null;
  for (const output of outputs.values()) if (output.ready) output.contents.send('scene', latestScene);
}

function sessionFor(source) {
  const ses = session.fromPartition(`cow-ndi-${source}`);
  ses.webRequest.onBeforeSendHeaders({urls:[`${origin}/*`]}, (details, callback) => {
    details.requestHeaders.Authorization = `Bearer ${token}`; callback({requestHeaders:details.requestHeaders});
  });
  // Only this source's own audio collector can capture its renderer tab.
  // Never grant an embedded website a capture of the machine or another tab.
  ses.setDisplayMediaRequestHandler((request, callback) => {
    const output = outputs.get(source);
    if (output?.audioContents && request.frame === output.audioContents.mainFrame) {
      callback({video:output.contents.mainFrame, audio:output.contents.mainFrame, enableLocalEcho:false});
    } else callback({});
  });
  const canRequest = (contents,permission,details) => {
    const output = outputs.get(source);
    const local = !!output && (contents === output.contents || contents === output.audioContents) && details.isMainFrame !== false;
    const url = details.requestingUrl || details.requestingOrigin || contents?.getURL() || '';
    return local && (url === origin || url.startsWith(`${origin}/`)) &&
      (permission === 'media' || (permission === 'display-capture' && contents === output.audioContents));
  };
  ses.setPermissionRequestHandler((contents,permission,callback,details) => callback(canRequest(contents,permission,details)));
  ses.setPermissionCheckHandler((contents,permission,_origin,details) => canRequest(contents,permission,details));
  return ses;
}

async function openOutput({ source, session, width, height, fps }) {
  if (outputs.has(source)) closeOutput(source);
  const ses = sessionFor(source);
  const preferences = { session:ses, sandbox:true, contextIsolation:true, nodeIntegration:false, backgroundThrottling:false };
  // An offscreen picture can be bigger than this computer's screen (4K on a
  // 1080p laptop), so the window size must not be clamped to the display.
  const win = new BrowserWindow({
    show:false, width, height, useContentSize:true, enableLargerThanScreen:true,
    webPreferences:{...preferences, offscreen:true, preload:path.join(__dirname,'preload.cjs')},
  });
  const output = { source, session, width, height, fps, win, contents: win.webContents, audioWin: null, audioContents: null, ready: false, receivers: 0, cssWidth: width, cssHeight: height, rescaled: false };
  outputs.set(source, output);
  const contents = win.webContents;
  contents.setWindowOpenHandler(() => ({action:'deny'}));
  contents.on('will-navigate', (event,url) => { if (!url.startsWith(`${origin}/`)) event.preventDefault(); });
  contents.setFrameRate(1);
  // Stage has no audio collector, so nothing it plays should reach the speakers.
  if (source === 'stage') contents.setAudioMuted(true);
  contents.on('render-process-gone', (_event,details) => { if (outputs.get(source) === output) fail(`Renderer stopped: ${details.reason}`, output); });
  contents.on('did-fail-load', (_event,code,description,_url,isMainFrame) => { if (isMainFrame && outputs.get(source) === output) fail(`${code}: ${description}`, output); });
  contents.on('paint', (_event,_dirty,image) => {
    if (outputs.get(source) !== output) return;
    let size = image.getSize();
    if (size.width !== width || size.height !== height) {
      // Offscreen paint follows the display's scale factor (2x on Retina,
      // 1.25x or 1.5x on many Windows laptops). Shrink the CSS window once so
      // device pixels land on the chosen size; the vw/vh layout looks the same.
      const ratio = size.width / output.cssWidth;
      const cssWidth = Math.round(width / ratio);
      const cssHeight = Math.round(height / ratio);
      if (!output.rescaled && ratio > 0 && (cssWidth !== output.cssWidth || cssHeight !== output.cssHeight)) {
        output.rescaled = true;
        output.cssWidth = cssWidth;
        output.cssHeight = cssHeight;
        win.setContentSize(cssWidth, cssHeight);
        contents.invalidate();
        return;
      }
      // Rounding at an odd scale can leave it a pixel off; fit this frame.
      image = image.resize({ width, height, quality: 'good' });
      size = image.getSize();
    }
    send({kind:'video',...tag(output),width:size.width,height:size.height}, image.toBitmap());
  });
  try {
    await withinLimit(win.loadURL(`${origin}/ndi-output?source=${source}`), 'The NDI page did not load within 20 seconds.');
  } catch (error) {
    if (outputs.get(source) === output) fail(error.message, output);
    return;
  }
  if (source !== 'stage' && outputs.get(source) === output) {
    const audioWin = new BrowserWindow({show:false,width:1,height:1,webPreferences:{...preferences,preload:path.join(__dirname,'audio.cjs')}});
    output.audioWin = audioWin;
    output.audioContents = audioWin.webContents;
    // Audio is extra: the picture is already running, so the queue does not
    // wait on it. A failed collector mutes the output instead of failing it.
    withinLimit(audioWin.loadURL(`${origin}/audio`), 'The audio collector did not load within 20 seconds.').catch(error => {
      if (outputs.get(source) !== output) return;
      contents.setAudioMuted(true);
      send({kind:'warning',...tag(output),message:`Audio capture failed, so this NDI output has no sound: ${error.message}`});
    });
  }
}

function closeOutput(source, session) {
  const output = outputs.get(source);
  // A close for an older session must not close a newer open of the source.
  if (!output || (session !== undefined && output.session !== session)) return;
  outputs.delete(source);
  pendingFrames.delete(source);
  for (const win of [output.audioWin, output.win]) if (win && !win.isDestroyed()) win.destroy();
}

// Each source opens and closes in order on its own queue, so one slow page
// never holds up another source. Every queue waits for boot first.
let booted = null;
const queues = new Map();
const queueFor = (message, task) => {
  if (!booted) { fail('The NDI renderer was asked to open an output before it was configured.', message); return; }
  const previous = queues.get(message.source) || booted;
  const next = previous.then(task).catch(error => fail(error?.stack || error, message));
  queues.set(message.source, next);
};
// On Windows electron.exe is a GUI-subsystem program, and Node then swaps
// process.stdin for an empty stream that ends at once, so the helper used to
// quit before it read the config. Descriptor 0 is still the pipe from Rust.
const input = process.platform === 'win32' ? fs.createReadStream(null, { fd: 0, autoClose: false }) : process.stdin;
const lines = readline.createInterface({input});
lines.on('line', line => {
  try {
    const message = JSON.parse(line);
    if (message.kind === 'config' && !booted) {
      booted = boot(message).catch(error => { fail(error?.stack || error); setTimeout(() => app.exit(1), 100); throw error; });
    }
    else if (message.kind === 'open') queueFor(message, () => openOutput(message));
    else if (message.kind === 'close') queueFor(message, () => closeOutput(message.source, message.session));
    else if (message.kind === 'receivers') {
      const output = outputs.get(message.source);
      if (output) { output.receivers = message.count; output.contents.setFrameRate(message.count > 0 ? output.fps : 1); }
    }
    else if (message.kind === 'scene') { rawScene = message.scene; applyScene(); }
    else if (message.kind === 'stop') app.quit();
  } catch(error) {
    // One bad line must not take every output down; Rust ends the helper.
    console.error(`Ignored renderer command: ${error.message}`);
  }
});
lines.on('close', () => app.quit());
// Closing the last output is not the end: Rust decides when to stop the helper.
app.on('window-all-closed', () => {});
app.on('before-quit', () => server?.close());
