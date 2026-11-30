const path = require('node:path');

// Binary frames never pass through JSON/base64. A short JSON header describes
// the following byte buffer; stdout is reserved exclusively for this protocol.
function packet(header, data = Buffer.alloc(0)) {
  const json = Buffer.from(JSON.stringify({ ...header, bytes: data.length }));
  const length = Buffer.allocUnsafe(4);
  length.writeUInt32LE(json.length);
  return [length, json, data];
}

function within(root, candidate) {
  const relative = path.relative(path.resolve(root), path.resolve(candidate));
  return relative === '' || (!relative.startsWith(`..${path.sep}`) && relative !== '..' && !path.isAbsolute(relative));
}

function mediaPath(root, requestPath) {
  const name = decodeURIComponent(requestPath);
  if (name.includes('\0')) throw new Error('Invalid media path');
  const file = path.resolve(root, name);
  if (!within(root, file)) throw new Error('Media path escapes the local media folder');
  return file;
}

function rewriteScene(value, mediaRoot, origin) {
  if (typeof value === 'string' && /^(asset:\/\/localhost\/|https?:\/\/asset\.localhost\/)/.test(value)) {
    const absolute = decodeURIComponent(new URL(value).pathname);
    const normalized = process.platform === 'win32' ? absolute.replace(/^\//, '') : absolute;
    if (!within(mediaRoot, normalized)) return '';
    return `${origin}/media/${encodeURIComponent(path.relative(mediaRoot, normalized))}`;
  }
  if (typeof value === 'string' && value.startsWith('blob:')) return '';
  if (Array.isArray(value)) return value.map(item => rewriteScene(item, mediaRoot, origin));
  if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([k,v]) => [k, rewriteScene(v, mediaRoot, origin)]));
  return value;
}
module.exports = { packet, within, mediaPath, rewriteScene };
