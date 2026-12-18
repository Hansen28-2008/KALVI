// KALVI server: serves the website and forwards AI requests to Google Gemini.
// No npm packages needed. Requires Node.js 18 or newer.
// Protections for public use: per-visitor limits, a daily cap, shared answer cache, size checks.
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

// Read .env (KEY=value lines) when running locally
try {
  const envPath = path.join(__dirname, '.env');
  if (fs.existsSync(envPath)) {
    fs.readFileSync(envPath, 'utf8').split(/\r?\n/).forEach(line => {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith('#')) return;
      const m = trimmed.match(/^([A-Za-z0-9_]+)\s*=\s*(.*?)$/);
      if (m && !process.env[m[1]]) {
        let val = m[2].trim().replace(/^["']|["']$/g, '');
        process.env[m[1]] = val;
      }
    });
  }
} catch (e) { }

const PORT = process.env.PORT || 3000;
const HOSTED = !!process.env.PORT || process.env.TRUST_PROXY === '1';
const HOST = process.env.HOST || (HOSTED ? '0.0.0.0' : '127.0.0.1');

// Support GEMINI_API_KEY as primary, with fallbacks to GOOGLE_API_KEY
const KEY = process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY;

const MODELS = {
  quick: process.env.MODEL_QUICK || 'gemini-3.1-flash-lite',
  default: process.env.MODEL_DEFAULT || 'gemini-3.1-flash-lite'
};
const FALLBACK_MODELS = ['gemini-3.1-flash-lite', 'gemini-2.0-flash-lite', 'gemini-2.0-flash', 'gemini-1.5-flash', 'gemini-1.5-flash-8b'];

const PER_MIN = +process.env.LIMIT_PER_MIN || 15;     // AI requests per visitor per minute
const PER_DAY = +process.env.LIMIT_PER_DAY || 150;    // AI requests per visitor per day
const DAILY_CAP = +process.env.DAILY_CAP || 4000;     // AI requests for everyone per day
const CACHE_MAX = 500, CACHE_TTL = 7 * 24 * 3600 * 1000;

const PUBLIC = path.join(__dirname, 'public');
const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.webp': 'image/webp',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf'
};

function send(res, code, obj) {
  res.writeHead(code, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type'
  });
  res.end(JSON.stringify(obj));
}

/* ---- limits ---- */
const hits = new Map();
let today = '', total = 0;
function allow(ip) {
  const now = Date.now(), d = new Date().toISOString().slice(0, 10);
  if (d !== today) { today = d; total = 0; hits.clear(); }
  if (total >= DAILY_CAP) return "KALVI has reached today's limit. Please come back tomorrow. / கல்வி இன்றைய வரம்பை எட்டியுள்ளது. நாளை மீண்டும் வாருங்கள்.";
  let h = hits.get(ip);
  if (!h) { h = { t: [], day: 0 }; hits.set(ip, h); }
  h.t = h.t.filter(x => now - x < 60000);
  if (h.t.length >= PER_MIN) return 'Too many requests. Please wait a minute and try again. / கோரிக்கைகள் அதிகம். ஒரு நிமிடம் கழித்து மீண்டும் முயலுங்கள்.';
  if (h.day >= PER_DAY) return "You have reached today's limit. Please come back tomorrow. / நீங்கள் இன்றைய வரம்பை எட்டிவிட்டீர்கள். நாளை மீண்டும் வாருங்கள்.";
  h.t.push(now); h.day++; total++;
  return '';
}

function clientIp(req) {
  if (HOSTED) {
    const f = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim();
    if (f) return f;
  }
  return req.socket.remoteAddress || 'unknown';
}

/* ---- shared answer cache ---- */
const cache = new Map();
function cacheGet(k) {
  const e = cache.get(k);
  if (!e) return null;
  if (e.exp < Date.now()) { cache.delete(k); return null; }
  return e;
}
function cacheSet(k, v) {
  if (cache.size >= CACHE_MAX) cache.delete(cache.keys().next().value);
  cache.set(k, Object.assign({ exp: Date.now() + CACHE_TTL }, v));
}

// Convert input messages to Gemini structure (alternating user/model + systemInstruction)
function cleanMessages(list) {
  let systemInstruction = null;
  const out = [];
  const rawList = Array.isArray(list) ? list : [];

  for (let i = 0; i < rawList.length; i++) {
    const m = rawList[i];
    if (!m || typeof m.content !== 'string' || !m.content.trim()) continue;
    const content = m.content.trim();
    const role = (m.role === 'assistant' || m.role === 'model') ? 'model' : (m.role === 'system' ? 'system' : 'user');

    if (role === 'system') {
      systemInstruction = systemInstruction ? (systemInstruction + '\n\n' + content) : content;
      continue;
    }

    if (i === 0 && role === 'user' && rawList.length > 1 && content.startsWith('You are ')) {
      systemInstruction = systemInstruction ? (systemInstruction + '\n\n' + content) : content;
      continue;
    }

    const last = out[out.length - 1];
    if (last && last.role === role) {
      last.parts[0].text += '\n\n' + content;
    } else {
      out.push({ role: role, parts: [{ text: content }] });
    }
  }

  while (out.length && out[0].role !== 'user') out.shift();
  while (out.length && out[out.length - 1].role !== 'user') out.pop();

  if (!out.length && systemInstruction) {
    out.push({ role: 'user', parts: [{ text: 'Please proceed according to the instructions.' }] });
  }

  return { systemInstruction, contents: out };
}

// Call Google Gemini API with fallback support
async function callGemini(contents, systemInstruction, tier, isJson) {
  const primaryModel = MODELS[tier] || MODELS.default;
  const modelsToTry = [primaryModel, ...FALLBACK_MODELS.filter(m => m !== primaryModel)];

  const payload = {
    contents: contents,
    generationConfig: {
      maxOutputTokens: 3000,
      temperature: isJson ? 0.2 : 0.7
    }
  };

  if (isJson) {
    payload.generationConfig.responseMimeType = 'application/json';
  }

  if (systemInstruction) {
    payload.systemInstruction = {
      parts: [{ text: systemInstruction }]
    };
  }

  let lastError = null;

  for (const model of modelsToTry) {
    try {
      const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(KEY)}`;
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });

      const data = await res.json().catch(() => ({}));

      if (res.ok) {
        let text = '';
        const candidate = data.candidates && data.candidates[0];
        if (candidate && candidate.content && Array.isArray(candidate.content.parts)) {
          text = candidate.content.parts.map(p => p.text || '').join('');
        }
        const truncated = candidate && candidate.finishReason === 'MAX_TOKENS';
        return { ok: true, text: text, truncated: !!truncated };
      }

      const errMsg = (data.error && data.error.message) || '';
      console.warn(`Gemini (${model}) returned status ${res.status}: ${errMsg}`);

      // If model not found (404), try next model in fallback list
      if (res.status === 404 || errMsg.toLowerCase().includes('not found')) {
        lastError = { status: 404, message: errMsg };
        continue;
      }

      if (res.status === 429) {
        return { ok: false, status: 429, error: 'The AI is busy. Please wait a minute and try again. / AI சேவையில் நெரிசல். சிறிது நேரம் கழித்து மீண்டும் முயலுங்கள்.' };
      }

      if (res.status === 400 && errMsg.toLowerCase().includes('key')) {
        return { ok: false, status: 401, error: 'Invalid GEMINI_API_KEY. Please verify your key at https://aistudio.google.com / தவறான Gemini API சாவி. aistudio.google.com தளத்தில் சாவியைச் சரிபார்க்கவும்.' };
      }

      return { ok: false, status: res.status >= 500 ? 502 : res.status, error: errMsg || 'The AI could not answer right now. Please try again. / AI தற்போது பதிலளிக்க முடியவில்லை. மீண்டும் முயலுங்கள்.' };
    } catch (e) {
      console.error(`Gemini connection error (${model}):`, e.message);
      lastError = { status: 502, message: e.message };
    }
  }

  return {
    ok: false,
    status: (lastError && lastError.status) || 502,
    error: (lastError && lastError.message) || 'The AI could not be reached. Please check your internet connection and try again.'
  };
}

function chat(req, res) {
  if (!KEY) {
    return send(res, 500, {
      error: 'GEMINI_API_KEY is missing. Get a free key at https://aistudio.google.com/app/apikey and add it to your .env file or server settings, then restart. / GEMINI_API_KEY இல்லை. aistudio.google.com இல் இலவசச் சாவி பெற்று .env கோப்பில் சேர்க்கவும்.'
    });
  }

  let body = '', dead = false;
  req.on('data', c => {
    body += c;
    if (body.length > 65536) {
      dead = true;
      send(res, 413, { error: 'Request too large / கோரிக்கை மிகப் பெரியது' });
      req.destroy();
    }
  });

  req.on('end', async () => {
    if (dead) return;
    let data;
    try { data = JSON.parse(body); } catch (e) { return send(res, 400, { error: 'Bad request / தவறான கோரிக்கை' }); }

    const { systemInstruction, contents } = cleanMessages(data.messages);
    const chars = contents.reduce((n, m) => n + (m.parts[0] ? m.parts[0].text.length : 0), 0) + (systemInstruction ? systemInstruction.length : 0);

    if (!contents.length || contents.length > 20 || chars > 35000) {
      return send(res, 400, { error: 'Request is empty or too large / கோரிக்கை காலியாக உள்ளது அல்லது மிக நீளமானது' });
    }

    const tier = data.tier === 'quick' ? 'quick' : 'default';
    const isJson = !!data.json;
    const useCache = data.cache !== false;
    const ck = crypto.createHash('sha256').update(tier + (isJson ? ':json:' : ':') + JSON.stringify(contents) + (systemInstruction || '')).digest('hex');

    if (useCache) {
      const hit = cacheGet(ck);
      if (hit) return send(res, 200, { text: hit.text, truncated: hit.truncated });
    }

    const why = allow(clientIp(req));
    if (why) return send(res, 429, { error: why });

    const result = await callGemini(contents, systemInstruction, tier, isJson);
    if (!result.ok) {
      return send(res, result.status || 502, { error: result.error });
    }

    const text = result.text || '';
    const truncated = !!result.truncated;

    if (useCache && text.trim() && !truncated) {
      cacheSet(ck, { text, truncated });
    }

    send(res, 200, { text, truncated });
  });
}

http.createServer((req, res) => {
  // Handle CORS preflight
  if (req.method === 'OPTIONS') {
    res.writeHead(204, {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type',
      'Access-Control-Max-Age': '86400'
    });
    return res.end();
  }

  const url = decodeURIComponent((req.url || '/').split('?')[0]);
  if (url === '/healthz') return send(res, 200, { ok: true, provider: 'gemini', model: MODELS.default });
  if (req.method === 'POST' && url === '/api/chat') return chat(req, res);
  if (req.method !== 'GET') return send(res, 405, { error: 'Method not allowed' });

  const rel = url === '/' ? 'index.html' : url.replace(/^\/+/, '');
  const file = path.normalize(path.join(PUBLIC, rel));
  if (!file.startsWith(PUBLIC)) {
    res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
    return res.end('Forbidden');
  }

  fs.readFile(file, (err, buf) => {
    if (err) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      return res.end('Not found');
    }
    res.writeHead(200, {
      'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream',
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'no-referrer',
      'Access-Control-Allow-Origin': '*'
    });
    res.end(buf);
  });
}).listen(PORT, HOST, () => {
  console.log(`\n========================================`);
  console.log(`  KALVI (கல்வி) Server is Running!`);
  console.log(`  Local URL:   http://${HOST === '0.0.0.0' ? 'localhost' : HOST}:${PORT}`);
  console.log(`  AI Provider: Google Gemini (${MODELS.default})`);
  console.log(`========================================\n`);
  if (!KEY) {
    console.log('⚠️  WARNING: GEMINI_API_KEY is not set.');
    console.log('   Get your free Gemini API key at: https://aistudio.google.com/app/apikey');
    console.log('   Add it to your 1-hosted-online/.env file:');
    console.log('   GEMINI_API_KEY=your_key_here\n');
  } else {
    console.log('✅ Gemini API key is configured. AI features are ready!\n');
  }
});
