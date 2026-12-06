/* صفحة المراجعة: تشغّل نواة الخادم نفسها في المتصفح على محوّل الذاكرة (بيئة اختبار، بيانات وهمية).
   البيانات تحفظ في ذاكرة هذا المتصفح، ولا تتصل بأي خادم. */
(function () {
  "use strict";
  const KEY = "gheras-review-data-v1";
  const ls = (function () { try { localStorage.setItem("__gs", "1"); localStorage.removeItem("__gs"); return localStorage; } catch (e) { return null; } })();
  let mem = null, warned = false;
  const listeners = [];
  const emit = (msg) => listeners.forEach((f) => { try { f(msg); } catch (e) {} });

  // تخزين ملف الحالة: ذاكرة المتصفح إن وُجدت، وإلا ذاكرة الصفحة
  const fsShim = {
    existsSync: () => (ls ? !!ls.getItem(KEY) : !!mem),
    readFileSync: () => (ls ? ls.getItem(KEY) : mem),
    writeFileSync: (f, s) => {
      mem = s;
      if (!ls) return;
      try { ls.setItem(KEY, s); } catch (e) { if (!warned) { warned = true; emit("امتلأت ذاكرة المتصفح، فالتغييرات الجديدة تبقى حتى تغلق الصفحة فقط. اضغط «ابدأ من جديد» لتفريغها."); } }
    }
  };

  // SHA-256 متزامن (تحتاجه النواة لتجزئة الرموز)
  const K256 = new Uint32Array([0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5, 0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3,
    0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174, 0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da, 0x983e5152, 0xa831c66d,
    0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967, 0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
    0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070, 0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a,
    0x5b9cca4f, 0x682e6ff3, 0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2]);
  function sha256b64(str) {
    const msg = new TextEncoder().encode(String(str)), l = msg.length, n = ((l + 9 + 63) >> 6) << 6, b = new Uint8Array(n);
    b.set(msg); b[l] = 0x80;
    const bits = l * 8; for (let i = 0; i < 8; i++) b[n - 1 - i] = Math.floor(bits / Math.pow(2, 8 * i)) & 255;
    const H = new Uint32Array([0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19]), W = new Uint32Array(64);
    const r = (x, k) => (x >>> k) | (x << (32 - k));
    for (let o = 0; o < n; o += 64) {
      for (let i = 0; i < 16; i++) W[i] = (b[o + 4 * i] << 24) | (b[o + 4 * i + 1] << 16) | (b[o + 4 * i + 2] << 8) | b[o + 4 * i + 3];
      for (let i = 16; i < 64; i++) W[i] = (r(W[i - 15], 7) ^ r(W[i - 15], 18) ^ (W[i - 15] >>> 3)) + W[i - 16] + (r(W[i - 2], 17) ^ r(W[i - 2], 19) ^ (W[i - 2] >>> 10)) + W[i - 7];
      let [a, bb, c, d, e, f, g, h] = H;
      for (let i = 0; i < 64; i++) {
        const t1 = (h + (r(e, 6) ^ r(e, 11) ^ r(e, 25)) + ((e & f) ^ (~e & g)) + K256[i] + W[i]) >>> 0;
        const t2 = ((r(a, 2) ^ r(a, 13) ^ r(a, 22)) + ((a & bb) ^ (a & c) ^ (bb & c))) >>> 0;
        h = g; g = f; f = e; e = (d + t1) >>> 0; d = c; c = bb; bb = a; a = (t1 + t2) >>> 0;
      }
      H[0] += a; H[1] += bb; H[2] += c; H[3] += d; H[4] += e; H[5] += f; H[6] += g; H[7] += h;
    }
    let s = ""; for (let i = 0; i < 8; i++) s += String.fromCharCode(H[i] >>> 24, (H[i] >>> 16) & 255, (H[i] >>> 8) & 255, H[i] & 255);
    return btoa(s);
  }
  const uuid = () => (self.crypto && crypto.randomUUID ? crypto.randomUUID() : "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (c) => { const v = (Math.random() * 16) | 0; return (c === "x" ? v : (v & 3) | 8).toString(16); }));
  const cryptoShim = { randomUUID: uuid, createHash: () => { let v = ""; const o = { update: (s) => { v = s; return o; }, digest: () => sha256b64(v) }; return o; } };

  const C = window.GherasCore;
  let host = null, seed = null;
  function boot() {
    host = C.createMemoryHost({ fs: fsShim, file: KEY, crypto: cryptoShim, env: "test", log: false });
    host.run((function* () { yield* C.beginRequest(); yield* C.setupData(); })());
    const r = host.request({ action: "simSeed" });
    seed = r.seeded || r;
  }
  boot();
  setInterval(() => { try { host.tick(); } catch (e) { console.error(e); } }, 60000);

  window.GSHost = {
    request: (p) => host.request(JSON.parse(JSON.stringify(p))),
    tick: () => host.tick(),
    seed: () => seed,
    reset: () => { mem = null; warned = false; if (ls) { try { ls.removeItem(KEY); } catch (e) {} } boot(); },
    onNote: (f) => listeners.push(f),
    persistent: !!ls
  };
})();
