/* KALVI Gemini shim (standalone/Live Server version):
   Allows the website to run completely offline/locally without Node.js.
   Directly calls Google Gemini API from the browser using standard CORS. */
(function () {
  if (window.gemini) return;

  function banner(msg) {
    if (banner.shown) return; banner.shown = true;
    const d = document.createElement('div');
    d.textContent = 'KALVI: ' + msg;
    d.style.cssText = 'position:fixed;left:12px;right:12px;top:12px;z-index:9999;background:#b3261e;color:#fff;padding:12px 16px;border-radius:10px;font:14px/1.4 system-ui;box-shadow:0 4px 12px rgba(0,0,0,0.25);cursor:pointer';
    d.onclick = () => d.remove();
    document.body.appendChild(d);
    setTimeout(() => { try { d.remove(); } catch (e) { } banner.shown = false; }, 10000);
  }

  function toMessages(input) {
    if (typeof input === 'string') return [{ role: 'user', content: input }];
    return (input || []).map(m => ({ role: m.role, content: m.content }));
  }

  const MODELS = {
    quick: 'gemini-3.1-flash-lite',
    default: 'gemini-3.1-flash-lite'
  };
  const FALLBACK_MODELS = ['gemini-3.1-flash-lite', 'gemini-2.0-flash-lite', 'gemini-2.0-flash', 'gemini-1.5-flash', 'gemini-1.5-flash-8b'];

  function getKey() {
    try {
      return localStorage.getItem('kalvi.gemini_key') || localStorage.getItem('kalvi.apikey') || '';
    } catch (e) {
      return '';
    }
  }

  function askKey(isUpdate) {
    return new Promise(function (resolve) {
      const existing = getKey();
      const w = document.createElement('div');
      w.style.cssText = 'position:fixed;inset:0;z-index:10000;background:rgba(10,8,25,0.75);display:grid;place-items:center;padding:16px;backdrop-filter:blur(3px)';
      w.innerHTML =
        '<form style="background:#ffffff;color:#1c1a2e;max-width:460px;width:100%;border-radius:16px;padding:24px;font:15px/1.5 system-ui;display:flex;flex-direction:column;gap:14px;box-shadow:0 12px 32px rgba(0,0,0,0.3)">' +
        '<div style="display:flex;align-items:center;gap:10px">' +
        '<div style="width:36px;height:36px;border-radius:10px;background:#4a3fb0;display:grid;place-items:center;color:#fff;font-weight:700">AI</div>' +
        '<div><b style="font-size:18px;display:block">Google Gemini API Key</b><span style="font-size:12px;color:#666">கூகுள் ஜெமினி API சாவி</span></div>' +
        '</div>' +
        '<p style="margin:0;font-size:14px;color:#444">Get your <b>100% free</b> API key from Google AI Studio (no credit card needed). It is saved only in this browser and never sent to any third-party server.</p>' +
        '<div style="background:#f4f2ff;border:1px solid #d4ceff;border-radius:10px;padding:10px 12px;font-size:13px">' +
        '👉 <a href="https://aistudio.google.com/app/apikey" target="_blank" rel="noopener" style="color:#4a3fb0;font-weight:600;text-decoration:underline">Get Free Gemini API Key at Google AI Studio</a>' +
        '</div>' +
        '<label style="display:flex;flex-direction:column;gap:6px;font-size:13px;font-weight:500">' +
        '<span>Gemini API Key:</span>' +
        '<input id="gemini_key_input" type="password" autocomplete="off" placeholder="AIzaSy..." value="' + (existing || '') + '" style="padding:11px 12px;border:1px solid #ccc;border-radius:8px;font:inherit;font-family:monospace;outline:none">' +
        '</label>' +
        '<div style="display:flex;gap:10px;margin-top:4px">' +
        '<button type="submit" style="flex:1;padding:11px;border:0;border-radius:8px;background:#4a3fb0;color:#fff;font:inherit;font-weight:600;cursor:pointer">Save & Continue / சேமி</button>' +
        (isUpdate ? '<button type="button" id="gemini_cancel" style="padding:11px 16px;border:1px solid #ccc;border-radius:8px;background:#fff;font:inherit;cursor:pointer">Cancel</button>' : '') +
        '</div>' +
        '</form>';

      document.body.appendChild(w);
      const inp = w.querySelector('#gemini_key_input');
      inp.focus();

      w.querySelector('form').onsubmit = function (e) {
        e.preventDefault();
        const v = inp.value.trim();
        if (v) {
          try {
            localStorage.setItem('kalvi.gemini_key', v);
            localStorage.setItem('kalvi.apikey', v);
          } catch (x) { }
          w.remove();
          resolve(v);
        }
      };

      const cancelBtn = w.querySelector('#gemini_cancel');
      if (cancelBtn) {
        cancelBtn.onclick = function () {
          w.remove();
          resolve(existing);
        };
      }
    });
  }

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

  async function sample(input, opts) {
    opts = opts || {};
    let key = getKey();
    if (!key) key = await askKey(false);
    if (!key) throw { code: 'not_granted', message: 'No API key provided' };

    const { systemInstruction, contents } = cleanMessages(toMessages(input));
    if (!contents.length) throw { code: 'empty_prompt', message: 'Empty input messages' };

    const isJson = !!opts.json;
    const primaryModel = MODELS[opts.modelTier] || MODELS.default;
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

    let lastErr = null;

    for (const model of modelsToTry) {
      try {
        const url = 'https://generativelanguage.googleapis.com/v1beta/models/' + encodeURIComponent(model) + ':generateContent?key=' + encodeURIComponent(key);
        const r = await fetch(url, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
          signal: opts.signal
        });

        const data = await r.json().catch(() => ({}));

        if (r.ok) {
          let text = '';
          const candidate = data.candidates && data.candidates[0];
          if (candidate && candidate.content && Array.isArray(candidate.content.parts)) {
            text = candidate.content.parts.map(p => p.text || '').join('');
          }
          if (!text.trim()) throw { code: 'empty_completion', message: 'Empty answer from AI' };

          const truncated = candidate && candidate.finishReason === 'MAX_TOKENS';
          if (opts.onText) {
            try { opts.onText({ text: text, delta: text }); } catch (e) { }
          }
          return { text: text, truncated: !!truncated, modelTierApplied: model };
        }

        const errMsg = (data.error && data.error.message) || ('HTTP ' + r.status);

        // If 404 (model not found), try next model
        if (r.status === 404 || errMsg.toLowerCase().includes('not found')) {
          lastErr = errMsg;
          continue;
        }

        if (r.status === 400 && errMsg.toLowerCase().includes('key')) {
          try { localStorage.removeItem('kalvi.gemini_key'); localStorage.removeItem('kalvi.apikey'); } catch (e) { }
          banner('Invalid Gemini API Key. Click to enter a valid key from aistudio.google.com');
          throw { code: 'invalid_key', message: 'Invalid API key' };
        }

        if (r.status === 429) {
          banner('Gemini AI rate limit reached. Please wait a minute and try again.');
          throw { code: 'rate_limited', message: 'Rate limited' };
        }

        banner(errMsg);
        throw { code: 'upstream_error', message: errMsg };
      } catch (e) {
        if (e && e.name === 'AbortError') throw { code: 'cancelled', message: 'cancelled' };
        if (e && (e.code === 'not_granted' || e.code === 'invalid_key' || e.code === 'rate_limited' || e.code === 'empty_completion')) throw e;
        lastErr = e && e.message ? e.message : String(e);
      }
    }

    banner('Cannot reach Google Gemini. Please check your internet connection and API key.');
    throw { code: 'upstream_error', message: lastErr || 'Network error' };
  }

  sample.json = async function (input, opts) {
    opts = Object.assign({}, opts, { json: true });
    const r = await sample(input, opts);
    const t = r.text.trim();
    const tries = [t];
    const fence = t.match(/```(?:json)?\s*([\s\S]*?)```/);
    if (fence) tries.push(fence[1].trim());
    const a = t.search(/[\[{]/), b = Math.max(t.lastIndexOf(']'), t.lastIndexOf('}'));
    if (a > -1 && b > a) tries.push(t.slice(a, b + 1));
    for (const x of tries) {
      try { return JSON.parse(x); } catch (e) { }
    }
    throw { code: 'invalid_json', message: 'Reply was not valid JSON', text: r.text };
  };

  sample.limits = async function () { return { maxPromptBytes: 262144 }; };

  /* Speech to text with browser recognition */
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  let dictation = null;
  if (SR) {
    const pH = [], fH = [], sH = [];
    let rec = null, state = 'idle', first = true;
    const setState = (s, reason) => { state = s; sH.forEach(h => h({ state: s, reason: reason })); };
    dictation = {
      start: function (o) {
        return new Promise((resolve, reject) => {
          if (rec) return resolve();
          rec = new SR();
          rec.continuous = true;
          rec.interimResults = true;
          rec.lang = (o && o.language === 'ta') ? 'ta-IN' : 'en-IN';
          first = true;
          rec.onstart = () => { setState('listening'); resolve(); };
          rec.onresult = e => {
            let interim = '';
            for (let i = e.resultIndex; i < e.results.length; i++) {
              const t = e.results[i][0].transcript;
              if (e.results[i].isFinal) {
                fH.forEach(h => h({ text: (first ? '' : ' ') + t.trim() }));
                first = false;
                pH.forEach(h => h({ text: '' }));
              } else {
                interim += t;
              }
            }
            if (interim) pH.forEach(h => h({ text: interim }));
          };
          rec.onerror = e => {
            const code = (e.error === 'not-allowed' || e.error === 'service-not-allowed') ? 'not_granted' : (e.error === 'language-not-supported' ? 'unavailable' : 'upstream_error');
            rec = null;
            setState('idle', code);
            reject({ code: code, message: e.error });
          };
          rec.onend = () => { if (rec) { rec = null; setState('idle', 'stopped'); } };
          setState('starting');
          try {
            rec.start();
          } catch (e) {
            rec = null;
            setState('idle', 'upstream_error');
            reject({ code: 'upstream_error', message: String(e) });
          }
        });
      },
      stop: function () {
        if (rec) { try { rec.stop(); } catch (e) { } }
        return Promise.resolve();
      },
      active: function () { return state !== 'idle'; },
      onPartial: function (h) { pH.push(h); return () => { }; },
      onFinal: function (h) { fH.push(h); return () => { }; },
      onState: function (h) { sH.push(h); return () => { }; }
    };
  }

  window.gemini = {
    provider: 'gemini',
    use: async function (name) {
      if (name === 'sample') return sample;
      if (name === 'dictation') return dictation;
      return null;
    },
    setKey: function () {
      return askKey(true);
    }
  };
  window.claude = window.gemini;
})();
