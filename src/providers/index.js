const fs = require('fs');
const path = require('path');

const list = [
  require('./claude'),
  require('./chatgpt'),
  require('./gemini'),
  require('./openrouter'),
  require('./deepseek'),
  require('./openai'),
  require('./anthropic-api'),
  require('./kimi'),
  require('./siliconflow'),
  require('./elevenlabs'),
  require('./vercel'),
  require('./github'),
  require('./supabase'),
  require('./custom'),
];

const byType = Object.fromEntries(list.map(p => [p.type, p]));
const bundledIconCache = new Map();

/** Load and cache a provider's bundled mascot asset as a data URL. */
function bundledIcon(provider) {
  const asset = provider?.iconAsset;
  if (!asset) return null;
  if (bundledIconCache.has(asset)) return bundledIconCache.get(asset);
  let dataUrl = null;
  try {
    const buf = fs.readFileSync(path.join(__dirname, '..', '..', 'assets', asset));
    const mime = /\.png$/i.test(asset) ? 'image/png' : 'image/svg+xml';
    dataUrl = `data:${mime};base64,${buf.toString('base64')}`;
  } catch {
    dataUrl = null;
  }
  bundledIconCache.set(asset, dataUrl);
  return dataUrl;
}

// What the renderer is allowed to know (no functions).
function catalog() {
  return list.map(p => ({ type: p.type, name: p.name, color: p.color, glyph: p.glyph, description: p.description, fields: p.fields, icon: bundledIcon(p) }));
}

module.exports = { list, byType, catalog, bundledIcon, withDeadline: require('./util').withDeadline };
