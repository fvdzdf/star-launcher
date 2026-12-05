// Анимации в духе React Bits (reactbits.dev), переписанные на чистый JS для лаунчера:
// Electric Logo (фоновый логотип с молниями), Spotlight Card, Tilted Card (3D), Click Spark, Count Up,
// Gradient/Shiny Text (в CSS), Blur Text (появление страниц, в CSS), Star Border (блик на кнопках, в CSS),
// Magnet (кнопки тянутся к курсору), Decrypted Text (надпись «Скоро»), мерцающие звёзды и 3D-параллакс логотипа.
// Все эффекты отключаются переключателем «Анимации» в настройках (на слабых ПК выключены по умолчанию).
(function () {
  const $ = s => document.querySelector(s), $$ = s => [...document.querySelectorAll(s)];
  const KEY = 'star_fx', body = document.body;
  let on = (() => { try { const v = localStorage.getItem(KEY); return v === null ? (navigator.hardwareConcurrency || 8) > 4 : v === '1'; } catch (e) { return true; } })();
  let el = null;

  // --- звёзды ---
  const st = document.createElement('div'); st.id = 'stars';
  for (let i = 0; i < 60; i++) { const d = document.createElement('i'); d.style.left = Math.random() * 100 + '%'; d.style.top = Math.random() * 100 + '%'; d.style.animationDelay = (Math.random() * 3) + 's'; d.style.animationDuration = (2 + Math.random() * 3) + 's'; st.appendChild(d); }
  const lava = $('#lava'); if (lava && lava.parentNode) lava.parentNode.insertBefore(st, lava.nextSibling); else body.appendChild(st);

  // --- Electric Logo ---
  function mountElectric() {
    if (el || !window.ElectricLogo || !$('#elec')) return;
    try { el = window.ElectricLogo.mount($('#elec'), null, { scale: 0.6, intensity: 0.9, strands: 4, bend: 0.6, crackle: 1.5, arcs: 1, speed: 2.2, cursorRadius: 110 }); } catch (e) { el = null; }
  }
  function fxSet(v) {
    on = !!v; try { localStorage.setItem(KEY, on ? '1' : '0'); } catch (e) {}
    body.classList.toggle('nofx', !on);
    const t = $('#tgA'); if (t) t.classList.toggle('on', on);
    const lv = $('#lava'); if (lv) lv.style.display = on ? '' : 'none';
    if (on) { mountElectric(); if (el) el.setEnabled(true); } else { if (el) el.setEnabled(false); $$('img.mk[data-par]').forEach(i => i.style.transform = ''); }
  }
  window.fxSet = fxSet;

  // --- Spotlight / Tilted Card / Magnet / 3D-параллакс ---
  let px = 0, py = 0, pr = 0;
  document.addEventListener('pointermove', e => {
    if (!on) return;
    const t = e.target; if (!t || !t.closest) return;
    const sp = t.closest('.row,.dlp,.hdr,.mode');
    if (sp) { const r = sp.getBoundingClientRect(); sp.style.setProperty('--mx', (e.clientX - r.left) + 'px'); sp.style.setProperty('--my', (e.clientY - r.top) + 'px'); }
    const tl = t.closest('.mode.story');
    if (tl) { const r = tl.getBoundingClientRect(), x = (e.clientX - r.left) / r.width - 0.5, y = (e.clientY - r.top) / r.height - 0.5; tl.style.transform = `perspective(800px) rotateX(${(-y * 10).toFixed(2)}deg) rotateY(${(x * 12).toFixed(2)}deg) scale(1.02)`; }
    const bt = t.closest('.btn:not(.g):not([disabled])');
    if (bt) { const r = bt.getBoundingClientRect(); bt.style.transform = `translate(${((e.clientX - r.left - r.width / 2) * 0.12).toFixed(1)}px,${((e.clientY - r.top - r.height / 2) * 0.18 - 2).toFixed(1)}px)`; }
    px = e.clientX / innerWidth - 0.5; py = e.clientY / innerHeight - 0.5;
    if (!pr) pr = requestAnimationFrame(() => { pr = 0; if (!on) return; $$('img.mk[data-par]').forEach(i => i.style.transform = `perspective(700px) rotateY(${(px * 16).toFixed(2)}deg) rotateX(${(-py * 12).toFixed(2)}deg)`); });
  }, { passive: true });
  document.addEventListener('pointerout', e => {
    const t = e.target; if (!t || !t.closest) return;
    const m = t.closest('.mode.story'); if (m && !m.contains(e.relatedTarget)) m.style.transform = '';
    const b = t.closest('.btn'); if (b && !b.contains(e.relatedTarget)) b.style.transform = '';
  }, { passive: true });

  // --- Click Spark ---
  const sc = document.createElement('canvas'); sc.id = 'spark'; sc.style.cssText = 'position:fixed;inset:0;width:100%;height:100%;pointer-events:none;z-index:90'; body.appendChild(sc);
  const sx = sc.getContext('2d'); let sparks = [], sraf = 0;
  const sizeS = () => { sc.width = innerWidth; sc.height = innerHeight; }; sizeS(); addEventListener('resize', sizeS);
  function drawS(now) {
    sraf = 0; sx.clearRect(0, 0, sc.width, sc.height); sparks = sparks.filter(s => now - s.t < 420);
    for (const s of sparks) { const k = (now - s.t) / 420, e = 1 - (1 - k) * (1 - k), d1 = 8 + e * 26, d2 = d1 + 10 * (1 - k); sx.strokeStyle = `rgba(236,199,255,${1 - k})`; sx.lineWidth = 2; sx.beginPath(); sx.moveTo(s.x + Math.cos(s.a) * d1, s.y + Math.sin(s.a) * d1); sx.lineTo(s.x + Math.cos(s.a) * d2, s.y + Math.sin(s.a) * d2); sx.stroke(); }
    if (sparks.length) sraf = requestAnimationFrame(drawS);
  }
  document.addEventListener('pointerdown', e => { if (!on) return; const n = 9, t = performance.now(); for (let i = 0; i < n; i++) sparks.push({ x: e.clientX, y: e.clientY, a: i / n * 6.283 + Math.random() * 0.4, t }); if (!sraf) sraf = requestAnimationFrame(drawS); }, { passive: true });

  // --- Count Up (счётчик онлайна) ---
  window.fxCount = function (e, to, txt) {
    if (!e) return; if (!on) { e.textContent = txt; return; }
    const from = parseInt(e.dataset.v || '0', 10) || 0; e.dataset.v = to; const t0 = performance.now(), dur = 900; cancelAnimationFrame(e._r);
    const step = now => { const k = Math.min(1, (now - t0) / dur), ez = 1 - Math.pow(1 - k, 3); e.textContent = Math.round(from + (to - from) * ez).toLocaleString(document.documentElement.lang === 'ru' ? 'ru' : 'en'); if (k < 1) e._r = requestAnimationFrame(step); else e.textContent = txt; };
    e._r = requestAnimationFrame(step);
  };

  // --- Decrypted Text («Скоро») ---
  const ch = '!<>-_/[]{}=+*^?#ABCDEFGHJKLMNPQRSTUVWXYZ';
  function scr(e) {
    const fin = e.textContent; if (!fin || e._s) return; e._s = 1; let i = 0;
    const id = setInterval(() => { e.textContent = fin.split('').map((c, j) => j < i / 2 || c === ' ' ? c : ch[Math.floor(Math.random() * ch.length)]).join(''); if (++i > fin.length * 2 + 2) { clearInterval(id); e.textContent = fin; e._s = 0; } }, 40);
  }
  setInterval(() => { if (on) $$('.msoon b').forEach(scr); }, 6500);

  fxSet(on);
  setTimeout(() => { if (on) mountElectric(); }, 350);
})();
