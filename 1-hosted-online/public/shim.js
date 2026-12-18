/* KALVI Gemini shim (hosted version):
   Connects the frontend to the local server (/api/chat) which forwards to Google Gemini,
   and provides browser speech recognition (dictation). */
(function () {
  if (window.gemini) return;

  function banner(msg) {
    if (banner.shown) return; banner.shown = true;
    const d = document.createElement('div');
    d.textContent = 'KALVI: ' + msg;
    d.style.cssText = 'position:fixed;left:12px;right:12px;top:12px;z-index:9999;background:#b3261e;color:#fff;padding:12px 16px;border-radius:10px;font:14px/1.4 system-ui;box-shadow:0 4px 12px rgba(0,0,0,0.25);cursor:pointer';
    d.onclick = () => d.remove();
    document.body.appendChild(d);
    setTimeout(() => { try { d.remove(); } catch (e) {} banner.shown = false; }, 10000);
  }

  function toMessages(input) {
    if (typeof input === 'string') return [{ role: 'user', content: input }];
    return (input || []).map(m => ({ role: m.role, content: m.content }));
  }

  async function sample(input, opts) {
    opts = opts || {};
    let r;
    try {
      r = await fetch('/api/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          messages: toMessages(input),
          tier: opts.modelTier || 'default',
          cache: opts.cache !== false,
          json: !!opts.json
        }),
        signal: opts.signal
      });
    } catch (e) {
      if (e && e.name === 'AbortError') throw { code: 'cancelled', message: 'cancelled' };
      banner('Cannot reach the KALVI server. Is it running (npm start)? / சர்வரைத் தொடர்பு கொள்ள முடியவில்லை.');
      throw { code: 'upstream_error', message: 'Server not reachable' };
    }

    let data = {};
    try { data = await r.json(); } catch (e) {}

    if (!r.ok) {
      banner(data.error || ('Error ' + r.status));
      throw { code: r.status === 429 ? 'rate_limited' : 'upstream_error', message: data.error || ('HTTP ' + r.status) };
    }

    const text = data.text || '';
    if (!text.trim()) throw { code: 'empty_completion', message: 'Empty answer from AI' };
    if (opts.onText) {
      try { opts.onText({ text: text, delta: text }); } catch (e) {}
    }
    return { text: text, truncated: !!data.truncated, modelTierApplied: opts.modelTier || 'default' };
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
      try { return JSON.parse(x); } catch (e) {}
    }
    throw { code: 'invalid_json', message: 'Reply was not valid JSON', text: r.text };
  };

  sample.limits = async function () { return { maxPromptBytes: 262144 }; };

  /* Speech to text with the browser's own recognition (Chrome, Edge, Safari). */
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
        if (rec) { try { rec.stop(); } catch (e) {} }
        return Promise.resolve();
      },
      active: function () { return state !== 'idle'; },
      onPartial: function (h) { pH.push(h); return () => {}; },
      onFinal: function (h) { fH.push(h); return () => {}; },
      onState: function (h) { sH.push(h); return () => {}; }
    };
  }

  window.gemini = {
    provider: 'gemini',
    use: async function (name) {
      if (name === 'sample') return sample;
      if (name === 'dictation') return dictation;
      return null;
    }
  };
  // Backward compatibility alias for any existing reference
  window.claude = window.gemini;
})();
