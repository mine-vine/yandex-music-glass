const { app, BrowserWindow, ipcMain, screen, Tray, Menu, nativeImage, shell } = require('electron');
const path = require('path');
const fs = require('fs');
const os = require('os');
const { spawn } = require('child_process');
const puppeteer = require('puppeteer-core');

// Второй экземпляр не запускаем: если виджет уже работает, просто показываем его
const gotLock = app.requestSingleInstanceLock();
if (!gotLock) app.quit();

let win, browser, page, tray;

// Журнал: виджет работает без консоли, поэтому сообщения пишутся ещё и в widget.log
// (папка %APPDATA%\yamusic-widget, открывается из меню трея)
const LOG_FILE = () => path.join(app.getPath('userData'), 'widget.log');
const log0 = console.log;
console.log = (...a) => {
  log0(...a);
  try {
    const line = `[${new Date().toLocaleTimeString('ru-RU')}] ` + a.map(x => typeof x === 'string' ? x : JSON.stringify(x)).join(' ') + '\n';
    if (fs.existsSync(LOG_FILE()) && fs.statSync(LOG_FILE()).size > 512 * 1024) fs.writeFileSync(LOG_FILE(), '');
    fs.appendFileSync(LOG_FILE(), line, 'utf8');
  } catch {}
};

const FULL = { w: 400, h: 148 };      // обычный виджет
const COMPACT = { w: 132, h: 64 };    // компактная плашка: обложка и play
const SCALES = [0.7, 0.85, 1, 1.15, 1.3, 1.5, 1.75, 2];   // ступени размера виджета (кнопки - и +)

// Папка с оформлением (ya-bg.js). Виджет запускает его сам и управляет им из трея.
// Порядок: переменная YA_BG_DIR, папка выше виджета (так лежит в репозитории), ~/ya-bg.
const YA_BG_DIR = process.env.YA_BG_DIR ||
  [path.join(__dirname, '..'), path.join(os.homedir(), 'ya-bg')].find(d => fs.existsSync(path.join(d, 'ya-bg.js'))) ||
  path.join(os.homedir(), 'ya-bg');
const YA_BG_LOG = path.join(YA_BG_DIR, 'ya-bg.log');

// Размытие фона под окном (Windows 10/11). Делается через Windows API в blur.ps1:
// системный acrylic из Electron кладёт плотную серую подложку, а так прозрачность задаёт CSS.
const BLUR = process.platform === 'win32';
const applyBlur = (w, on = true) => {
  const buf = w.getNativeWindowHandle();
  const hwnd = buf.length >= 8 ? buf.readBigUInt64LE(0) : BigInt(buf.readUInt32LE(0));
  require('child_process').execFile('powershell.exe',
    ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', path.join(__dirname, 'blur.ps1'), '-Hwnd', hwnd.toString(), '-State', on ? '3' : '0'],
    { windowsHide: true },
    (err) => { if (err) console.log('[blur] не удалось переключить размытие:', err.message); });
};

// ---------------------------------------------------------------
// Код ниже выполняется ВНУТРИ страницы Яндекс Музыки
// ---------------------------------------------------------------

// Что сейчас играет.
// Сначала берём данные из mediaSession. После перезапуска Музыки она пустая до первого play,
// поэтому название, исполнителя и обложку дочитываем из самого плеера на странице.
// Фоновое видео из ya-bg.js (id начинается с ym) не учитываем.
const readState = () => {
  const PLAYERS = '[class*="PlayerBarDesktop"][class*="_root"], [class*="VibePlayerBar_root"]';
  const visible = e => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0; };
  const player = [...document.querySelectorAll(PLAYERS)].find(visible);
  const txt = e => (e ? e.textContent.trim() : '');

  // из плеера на странице
  let domTitle = '', domArtist = '', domArt = '';
  if (player) {
    const vibeName = player.querySelector('[data-test-id="VIBE_PLAYERBAR_TRACK_NAME"] [class*="trackNameText"]');
    if (vibeName) {                                    // «Моя волна»: «Исполнитель —» + название
      const a = vibeName.querySelector('[class*="artists"]');
      domArtist = txt(a).replace(/\s*—\s*$/, '');
      domTitle = txt(vibeName).slice(txt(a).length).trim();
    } else {                                           // нижний плеер
      domTitle = txt(player.querySelector('[class*="Meta_title"]'));
      domArtist = txt(player.querySelector('[class*="Meta_artists"]'));
    }
    const img = player.querySelector('img[class*="cover" i], [class*="cover" i] img');
    if (img && img.src) domArt = img.src.replace(/\/\d+x\d+$/, '/400x400');
  }

  const ms = navigator.mediaSession;
  const m = ms && ms.metadata;
  const msArt = m && m.artwork && m.artwork.length ? m.artwork[m.artwork.length - 1].src : '';
  const media = [...document.querySelectorAll('audio, video')].filter(a => !/^ym/.test(a.id));
  const playing = (ms && ms.playbackState === 'playing') || media.some(a => !a.paused);

  // лайк: у кнопки «Нравится» в плеере aria-pressed="true", если трек в коллекции
  const likeBtn = player && player.querySelector('[data-test-id="LIKE_BUTTON"]');
  const liked = !!likeBtn && (likeBtn.getAttribute('aria-pressed') === 'true' ||
    /#liked/i.test((likeBtn.querySelector('use') || { getAttribute: () => '' }).getAttribute('href') || ''));

  // прогресс: ползунок перемотки в плеере, значения в секундах
  const slider = player && player.querySelector('input[type="range"][class*="ChangeTimecode"], input[type="range"][class*="VibePlayerbarMeta_slider"]');
  const pos = slider ? Number(slider.value) || 0 : 0;
  const dur = slider ? Number(slider.max) || 0 : 0;

  // громкость 0..1 (ползунок громкости приложения)
  const vol = document.querySelector('[data-test-id="CHANGE_VOLUME_SLIDER"]');

  // оттенок обложки от ya-bg.js (если там включена подсветка)
  const html = document.documentElement;
  const tint = html.hasAttribute('data-tint') ? getComputedStyle(html).getPropertyValue('--ymbg-tint-c').trim() : '';

  // ID трека (для текста песни): из данных плеера, а если не нашлось - из ссылки на трек
  let trackId = '';
  if (player) {
    const link = player.querySelector('a[href*="/track/"]');
    const mm = link && /\/track\/(\d+)/.exec(link.getAttribute('href'));
    if (mm) trackId = mm[1];
    const k = Object.keys(player).find(x => x.startsWith('__reactFiber'));
    for (let f = k && player[k], d = 0; !trackId && f && d < 30; d++, f = f.return) {
      const pr = f.memoizedProps;
      if (pr && pr.objectType === 'track' && pr.objectId) trackId = String(pr.objectId);
    }
  }

  return {
    trackId,
    title: (m && m.title) || domTitle,
    artist: (m && m.artist) || domArtist,
    art: msArt || domArt,
    playing, liked, pos, dur,
    volume: vol ? Number(vol.value) : null,
    tint,
  };
};

// Есть ли на странице плеер (так отличаем нужное окно от служебных)
const hasPlayer = () => !!(
  document.querySelector('[class*="PlayerBarDesktop"], [class*="VibePlayerBar_root"]') ||
  (navigator.mediaSession && navigator.mediaSession.metadata)
);

// Нажать кнопку плеера. Ищем ТОЛЬКО внутри плеера (иначе можно нажать play/like на карточке
// альбома в списке): по data-test-id, а если Яндекс его переименует - по aria-label.
const press = (what) => {
  const PLAYERS = '[class*="PlayerBarDesktop"], [class*="VibePlayerBar_root"]';
  // во время игры кнопка play называется PAUSE_BUTTON
  const IDS = { play: ['PLAY_BUTTON', 'PAUSE_BUTTON'], next: ['NEXT_TRACK_BUTTON'], prev: ['PREVIOUS_TRACK_BUTTON'], like: ['LIKE_BUTTON'] };
  const LABELS = {
    play: /^(воспроизведение|пауза|play|pause)/i,
    next: /^(следующ|next)/i,
    prev: /^(предыдущ|prev)/i,
    like: /^(нравится|like)/i,          // «Не нравится» начинается с «Не», под шаблон не попадает
  };
  const visible = b => { const r = b.getBoundingClientRect(); return r.width > 0 && r.height > 0; };

  for (const player of document.querySelectorAll(PLAYERS)) {
    if (!visible(player)) continue;
    const buttons = [...player.querySelectorAll('button, [role="button"]')].filter(visible);
    let btn = buttons.find(b => IDS[what].includes(b.dataset.testId));
    let via = 'test-id';
    if (!btn) { btn = buttons.find(b => LABELS[what].test((b.getAttribute('aria-label') || '').trim())); via = 'aria-label'; }
    if (btn) { btn.click(); return { ok: true, via, label: btn.getAttribute('aria-label') || '' }; }
  }

  return {
    ok: false,
    reason: 'кнопка не найдена',
    players: [...document.querySelectorAll(PLAYERS)].map(p => ({
      cls: (p.getAttribute('class') || '').split(' ')[0],
      buttons: [...p.querySelectorAll('button')].map(b => (b.dataset.testId || '') + ' ' + (b.getAttribute('aria-label') || '')),
    })),
  };
};

// Ползунки приложения React-овские: значение ставим через «родной» сеттер
// и шлём события input/change - так приложение их замечает.
const setRange = (slider, value) => {
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(slider, String(value));
  slider.dispatchEvent(new Event('input', { bubbles: true }));
  slider.dispatchEvent(new Event('change', { bubbles: true }));
};

// Перемотка: доля трека 0..1
const seek = (fraction) => {
  const PLAYERS = '[class*="PlayerBarDesktop"][class*="_root"], [class*="VibePlayerBar_root"]';
  const visible = e => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0; };
  const player = [...document.querySelectorAll(PLAYERS)].find(visible);
  const slider = player && player.querySelector('input[type="range"][class*="ChangeTimecode"], input[type="range"][class*="VibePlayerbarMeta_slider"]');
  if (!slider || !Number(slider.max)) return { ok: false, reason: 'ползунок не найден' };
  const value = Math.round(Math.max(0, Math.min(1, fraction)) * Number(slider.max));
  window.__setRange(slider, value);
  return { ok: true, value };
};

// Громкость: изменить на delta (доля 0..1)
const changeVolume = (delta) => {
  const slider = document.querySelector('[data-test-id="CHANGE_VOLUME_SLIDER"]');
  if (!slider) return { ok: false, reason: 'ползунок громкости не найден' };
  const max = Number(slider.max) || 1, min = Number(slider.min) || 0;
  const value = Math.round(Math.max(min, Math.min(max, Number(slider.value) + delta * max)) * 100) / 100;
  window.__setRange(slider, value);
  return { ok: true, value };
};

// ---------------------------------------------------------------
// Подключение к Яндекс Музыке (порт 9222)
// ---------------------------------------------------------------

async function connect() {
  for (let i = 0; i < 480; i++) {
    try {
      const b = await puppeteer.connect({ browserURL: 'http://127.0.0.1:9222', defaultViewport: null });
      b.on('disconnected', () => app.quit());   // закрыли Яндекс Музыку - закрывается и виджет
      return b;
    } catch { await new Promise(r => setTimeout(r, 250)); }
  }
  app.quit();
}

// Находит страницу, где реально есть плеер. Если плеер ещё не загрузился,
// возвращает null, и поиск повторится на следующем тике (раз в 500 мс).
const getPage = async () => {
  if (page && !page.isClosed()) return page;
  page = null;
  if (!browser) return null;
  const pages = (await browser.pages())
    .filter(p => !p.url().startsWith('devtools://') && p.url() !== 'about:blank');
  for (const p of pages) {
    if (await p.evaluate(hasPlayer).catch(() => false)) {
      await p.evaluate(`window.__setRange = ${setRange.toString()}`).catch(() => {});
      page = p; return page;
    }
  }
  return null;
};
// выполнить функцию на странице (с повторной установкой помощника, если страницу перезагрузили)
const run = async (fn, ...args) => {
  const p = await getPage();
  if (!p) return null;
  await p.evaluate(`window.__setRange = window.__setRange || (${setRange.toString()})`);
  return p.evaluate(fn, ...args);
};

// ---------------------------------------------------------------
// Состояние окна: позиция, компактный режим, размер и размытие
// ---------------------------------------------------------------

const STATE_FILE = () => path.join(app.getPath('userData'), 'widget-state.json');
let state = { x: null, y: null, compact: false, hidden: false, scale: 1, blur: true };
const sizeOf = (compact, scale) => {
  const b = compact ? COMPACT : FULL;
  return { w: Math.round(b.w * scale), h: Math.round(b.h * scale) };
};
const mode = () => ({ compact: state.compact, scale: state.scale, blur: state.blur });

const loadState = () => {
  try { Object.assign(state, JSON.parse(fs.readFileSync(STATE_FILE(), 'utf8'))); } catch {}
  if (!SCALES.includes(state.scale)) state.scale = 1;
  const size = sizeOf(state.compact, state.scale);
  const { x, y } = state;
  // виджет должен хотя бы наполовину попадать на один из мониторов (монитор могли отключить)
  const onScreen = Number.isFinite(x) && Number.isFinite(y) && screen.getAllDisplays().some(({ workArea: a }) =>
    x + size.w / 2 >= a.x && x + size.w / 2 <= a.x + a.width &&
    y + size.h / 2 >= a.y && y + size.h / 2 <= a.y + a.height);
  if (!onScreen) {                                  // по умолчанию правый нижний угол
    const { workArea: w } = screen.getPrimaryDisplay();
    state.x = w.x + w.width - size.w - 20; state.y = w.y + w.height - size.h - 20;
  }
};

let saveTimer = 0;
const saveState = () => {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    if (win && !win.isDestroyed()) [state.x, state.y] = win.getPosition();
    try { fs.writeFileSync(STATE_FILE(), JSON.stringify(state)); } catch {}
  }, 400);
};

// Компактный режим: окно сжимается к своему правому нижнему углу (там виджет обычно и стоит)
const setCompact = (on) => {
  if (!win || win.isDestroyed() || state.compact === on) return;
  const [x, y] = win.getPosition();
  const from = sizeOf(state.compact, state.scale), to = sizeOf(on, state.scale);
  state.compact = on;
  win.webContents.send('mode', mode());
  win.setBounds({ x: x + from.w - to.w, y: y + from.h - to.h, width: to.w, height: to.h });
  saveState();
  updateTray();
};

// Размер виджета: dir = 1 больше, -1 меньше, 0 обычный.
// Окно растёт от ближайшего угла экрана, чтобы не вылезать за его край.
const setScale = (dir) => {
  if (!win || win.isDestroyed()) return;
  const i = dir ? SCALES.indexOf(state.scale) + dir : SCALES.indexOf(1);
  if (i < 0 || i >= SCALES.length || SCALES[i] === state.scale) return;
  const [x, y] = win.getPosition();
  const from = sizeOf(state.compact, state.scale), to = sizeOf(state.compact, SCALES[i]);
  const { workArea: a } = screen.getDisplayMatching({ x, y, width: from.w, height: from.h });
  const right = x + from.w / 2 > a.x + a.width / 2, bottom = y + from.h / 2 > a.y + a.height / 2;
  state.scale = SCALES[i];
  win.webContents.send('mode', mode());
  win.setBounds({ x: right ? x + from.w - to.w : x, y: bottom ? y + from.h - to.h : y, width: to.w, height: to.h });
  saveState();
  updateTray();
};

// Размытие рабочего стола под виджетом
const setBlur = (on) => {
  if (!win || win.isDestroyed() || !BLUR) return;
  state.blur = on;
  applyBlur(win, on);
  win.webContents.send('mode', mode());
  saveState();
  updateTray();
};

const setVisible = (on) => {
  if (!win || win.isDestroyed()) return;
  if (on) win.showInactive(); else win.hide();
  state.hidden = !on;
  saveState();
  updateTray();
};

// ---------------------------------------------------------------
// Оформление (ya-bg.js): запускается из виджета, без окна консоли
// ---------------------------------------------------------------

let yabg = null, stoppingYabg = false;
const startYabg = () => {
  const script = path.join(YA_BG_DIR, 'ya-bg.js');
  if (!fs.existsSync(script) || yabg) return;
  const log = fs.openSync(YA_BG_LOG, 'w');
  stoppingYabg = false;
  // stdin - труба: когда виджет закроется, ya-bg.js это заметит и выйдет сам
  yabg = spawn('node', [script], {
    cwd: YA_BG_DIR, windowsHide: true, stdio: ['pipe', log, log],
    env: { ...process.env, YABG_PARENT: '1' },
  });
  yabg.on('error', e => { fs.appendFileSync(YA_BG_LOG, `\nНе удалось запустить node: ${e.message}\n`); yabg = null; updateTray(); });
  yabg.on('exit', code => {
    yabg = null;
    if (!stoppingYabg && code) fs.appendFileSync(YA_BG_LOG, `\n[виджет] ya-bg.js завершился с кодом ${code}\n`);
    updateTray();
  });
  fs.closeSync(log);
  updateTray();
};
const stopYabg = () => new Promise(resolve => {
  if (!yabg) return resolve();
  stoppingYabg = true;
  const p = yabg;
  p.once('exit', () => resolve());
  try { p.stdin.end(); } catch {}
  setTimeout(() => { try { p.kill(); } catch {} }, 1500);
});
const restartYabg = async () => { await stopYabg(); startYabg(); };

// ---------------------------------------------------------------
// Значок в трее
// ---------------------------------------------------------------

// Иконка рисуется кодом: белый круг с прозрачным треугольником play (16 и 32 px)
const makeIcon = () => {
  const draw = (S) => {
    const buf = Buffer.alloc(S * S * 4);
    const c = S / 2, R = S / 2 - 0.5;
    // треугольник play внутри круга
    const ax = S * 0.38, ay = S * 0.28, bx = S * 0.38, by = S * 0.72, cx = S * 0.74, cy = S * 0.5;
    const inTri = (x, y) => {
      const d = (px, py, qx, qy) => (x - qx) * (py - qy) - (px - qx) * (y - qy);
      const d1 = d(ax, ay, bx, by), d2 = d(bx, by, cx, cy), d3 = d(cx, cy, ax, ay);
      return !((d1 < 0 || d2 < 0 || d3 < 0) && (d1 > 0 || d2 > 0 || d3 > 0));
    };
    for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
      // сглаживание: 4x4 подвыборки на пиксель
      let cov = 0;
      for (let sy = 0; sy < 4; sy++) for (let sx = 0; sx < 4; sx++) {
        const px = x + (sx + 0.5) / 4, py = y + (sy + 0.5) / 4;
        if (Math.hypot(px - c, py - c) <= R && !inTri(px, py)) cov++;
      }
      const i = (y * S + x) * 4, a = Math.round(cov / 16 * 255);
      buf[i] = buf[i + 1] = buf[i + 2] = 255; buf[i + 3] = a;   // BGRA
    }
    return buf;
  };
  const img = nativeImage.createFromBitmap(draw(32), { width: 32, height: 32, scaleFactor: 2 });
  img.addRepresentation({ buffer: draw(16), width: 16, height: 16, scaleFactor: 1 });
  return img;
};

const updateTray = () => {
  if (!tray) return;
  const shown = win && !win.isDestroyed() && win.isVisible();
  tray.setToolTip('Яндекс Музыка: виджет и оформление' + (yabg ? '' : ' (оформление выключено)'));
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: 'Показывать виджет', type: 'checkbox', checked: !!shown, click: () => setVisible(!shown) },
    { label: 'Компактный режим', type: 'checkbox', checked: state.compact, click: () => setCompact(!state.compact) },
    { label: 'Размытие под виджетом', type: 'checkbox', checked: state.blur, enabled: BLUR, click: () => setBlur(!state.blur) },
    { label: `Размер виджета: ${Math.round(state.scale * 100)}%`, submenu: [
      { label: 'Увеличить', enabled: state.scale < SCALES[SCALES.length - 1], click: () => setScale(1) },
      { label: 'Уменьшить', enabled: state.scale > SCALES[0], click: () => setScale(-1) },
      { label: 'Обычный размер', enabled: state.scale !== 1, click: () => setScale(0) },
    ] },
    { type: 'separator' },
    { label: yabg ? 'Перезапустить оформление' : 'Запустить оформление', click: () => restartYabg() },
    { label: 'Открыть папку фонов', click: () => shell.openPath(path.join(YA_BG_DIR, 'media')) },
    { label: 'Журнал оформления', click: () => shell.openPath(YA_BG_LOG) },
    { label: 'Журнал виджета', click: () => shell.openPath(LOG_FILE()) },
    { type: 'separator' },
    { label: 'Выход', click: () => app.quit() },
  ]));
};

// ---------------------------------------------------------------
// Текст песни
// Сам виджет ничего не запрашивает у Яндекса. Когда в Музыке открывают «Текст»,
// приложение загружает синхронизированный текст (LRC) - виджет читает этот уже
// полученный ответ и сохраняет его на диск. Дальше строка показывается при каждом
// прослушивании этого трека.
// ---------------------------------------------------------------

const LYR_DIR = () => path.join(app.getPath('userData'), 'lyrics');
const LYR_INDEX = () => path.join(LYR_DIR(), 'titles.json');   // «исполнитель|название» -> ID трека
const lyrCache = new Map();                                    // ID -> [{t, text}] или null
let lyrTitles = null;
let lastState = null;

const titleKey = (st) => st && st.title ? (st.artist + '|' + st.title).toLowerCase() : '';
const loadTitles = () => {
  if (!lyrTitles) { try { lyrTitles = JSON.parse(fs.readFileSync(LYR_INDEX(), 'utf8')); } catch { lyrTitles = {}; } }
  return lyrTitles;
};

// [мм:сс.xx] строка -> [{t: секунды, text}], только синхронизированный текст
const parseLrc = (txt) => {
  const out = [];
  for (const line of String(txt).split(/\r?\n/)) {
    const stamps = [...line.matchAll(/\[(\d+):(\d+(?:[.,]\d+)?)\]/g)];
    if (!stamps.length) continue;
    const text = line.replace(/\[[^\]]*\]/g, '').trim();
    for (const st of stamps) out.push({ t: +st[1] * 60 + parseFloat(st[2].replace(',', '.')), text });
  }
  return out.sort((a, b) => a.t - b.t);
};

const getLyrics = (id) => {
  if (!id) return null;
  if (!lyrCache.has(id)) {
    let lines = null;
    try { lines = parseLrc(fs.readFileSync(path.join(LYR_DIR(), id + '.lrc'), 'utf8')); } catch {}
    lyrCache.set(id, lines && lines.length ? lines : null);
  }
  return lyrCache.get(id);
};

// текущая строка; пустая строка в LRC = проигрыш, тогда ничего не показываем
const lyricAt = (lines, pos) => {
  let lo = 0, hi = lines.length - 1, i = -1;
  while (lo <= hi) { const mid = (lo + hi) >> 1; if (lines[mid].t <= pos + 0.3) { i = mid; lo = mid + 1; } else hi = mid - 1; }
  return i >= 0 ? lines[i].text : '';
};

const saveLyrics = (id, lrc) => {
  const lines = parseLrc(lrc);
  if (!lines.length) return;                      // несинхронизированный текст строку не покажет
  fs.mkdirSync(LYR_DIR(), { recursive: true });
  fs.writeFileSync(path.join(LYR_DIR(), id + '.lrc'), lrc, 'utf8');
  lyrCache.set(id, lines);
  // запасное соответствие по названию: на страницах, где ID текущего трека не виден
  const key = titleKey(lastState);
  if (key && (!lastState.trackId || lastState.trackId === id)) {
    loadTitles()[key] = id;
    try { fs.writeFileSync(LYR_INDEX(), JSON.stringify(lyrTitles)); } catch {}
  }
  console.log('[lyrics] сохранён текст трека', id, '-', lines.length, 'строк');
};

// Слушаем ответы приложения: /tracks/<id>/lyrics (там ссылка) и сам файл текста по этой ссылке.
// Перехватываются только эти два вида запросов (Fetch с шаблонами), остальная сеть Музыки
// идёт как обычно: раньше включённый Network-домен копировал каждый ответ и замедлял загрузку.
const watchedPages = new WeakSet();
const watchLyrics = async (p) => {
  if (watchedPages.has(p)) return;
  watchedPages.add(p);
  const cdp = await p.createCDPSession();
  const links = new Map();         // ссылка на файл текста -> ID трека
  const files = new Map();         // ссылка -> текст файла, пришедший раньше ссылки
  const match = () => {
    for (const [url, text] of files) {
      const id = links.get(url);
      if (id) { files.delete(url); links.delete(url); saveLyrics(id, text); }
    }
    for (const m of [links, files]) while (m.size > 20) m.delete(m.keys().next().value);
  };
  cdp.on('Fetch.requestPaused', async e => {
    try {
      if (e.request.method !== 'GET' || e.responseStatusCode !== 200) return;
      const { body, base64Encoded } = await cdp.send('Fetch.getResponseBody', { requestId: e.requestId });
      const text = base64Encoded ? Buffer.from(body, 'base64').toString('utf8') : body;
      const m = /api\.music\.yandex\.net\/tracks\/(\d+)\/lyrics/.exec(e.request.url);
      if (m) {
        const j = JSON.parse(text);
        const res = (j && j.result) || j || {};       // ответ бывает и без обёртки result
        console.log('[lyrics] ссылка на текст трека', m[1], res.downloadUrl ? '' : '(нет ссылки)');
        if (res.downloadUrl) links.set(res.downloadUrl, m[1]);
      } else {
        files.set(e.request.url, text);
      }
      match();
    } catch (err) { console.log('[lyrics] не удалось прочитать ответ:', err.message); }
    finally { cdp.send('Fetch.continueRequest', { requestId: e.requestId }).catch(() => {}); }   // запрос всегда идёт дальше
  });
  await cdp.send('Fetch.enable', { patterns: [
    { urlPattern: '*api.music.yandex.net/tracks/*/lyrics*', requestStage: 'Response' },
    { urlPattern: '*music-lyric.*', requestStage: 'Response' },
  ] });
  console.log('[lyrics] слежу за загрузкой текста песен');
};

// строка текста для текущего состояния плеера
const currentLyric = (st) => {
  let id = st.trackId;
  if (!getLyrics(id)) { const byTitle = loadTitles()[titleKey(st)]; if (byTitle) id = byTitle; }
  const lines = getLyrics(id);
  return lines ? lyricAt(lines, st.pos) : null;   // null - текста для трека нет
};

// ---------------------------------------------------------------
// Окно виджета
// ---------------------------------------------------------------

// оформление запускаем сразу, не дожидаясь готовности окна виджета (так Музыка оформляется быстрее)
if (gotLock) startYabg();

if (gotLock) app.whenReady().then(async () => {
  loadState();
  const size = sizeOf(state.compact, state.scale);
  win = new BrowserWindow({
    width: size.w, height: size.h, x: state.x, y: state.y, show: false,
    frame: false, resizable: false, maximizable: false, minimizable: false, skipTaskbar: true,
    transparent: true, backgroundColor: '#00000000', hasShadow: false,
    webPreferences: { preload: path.join(__dirname, 'preload.js') },
  });
  win.setAlwaysOnTop(true, 'screen-saver');
  win.loadFile(path.join(__dirname, 'index.html'), { query: { acrylic: BLUR ? '1' : '0', mode: JSON.stringify(mode()) } });
  win.once('ready-to-show', () => { if (!state.hidden) win.showInactive(); updateTray(); });
  if (BLUR) applyBlur(win, state.blur);
  win.on('moved', saveState);

  tray = new Tray(makeIcon());
  tray.on('click', () => setVisible(!win.isVisible()));
  updateTray();

  // × на виджете прячет его в трей (вернуть - щелчком по значку)
  ipcMain.on('close', () => setVisible(false));
  ipcMain.on('compact', () => setCompact(!state.compact));
  ipcMain.on('scale', (_, dir) => setScale(dir > 0 ? 1 : -1));
  ipcMain.on('blur', () => setBlur(!state.blur));

  // перетаскивание окна (см. index.html): смещение считается от позиции в начале
  let dragFrom = null;
  ipcMain.on('drag', (_, phase, dx, dy) => {
    if (phase === 'start') dragFrom = win.getPosition();
    else if (phase === 'move' && dragFrom) win.setPosition(Math.round(dragFrom[0] + dx), Math.round(dragFrom[1] + dy));
    else if (phase === 'end') { dragFrom = null; saveState(); }
  });

  ipcMain.on('act', async (_, what) => {
    try {
      const res = await run(press, what);
      if (!res) return console.log('[act] плеер ещё не загрузился');
      if (!res.ok) { console.log('[act]', JSON.stringify(res)); page = null; }   // в следующий раз выберем страницу заново
    } catch (e) {
      console.log('[act] ошибка:', e.message);
      page = null;                       // страница пропала: найдём заново
    }
  });

  ipcMain.on('seek', async (_, fraction) => {
    try { await run(seek, Number(fraction)); } catch (e) { console.log('[seek] ошибка:', e.message); page = null; }
  });

  ipcMain.on('volume', async (_, delta) => {
    try { await run(changeVolume, Math.max(-0.2, Math.min(0.2, Number(delta) || 0))); }
    catch (e) { console.log('[volume] ошибка:', e.message); page = null; }
  });

  browser = await connect();
  console.log('[connect] подключено к Яндекс Музыке');

  setInterval(async () => {
    try {
      const p = await getPage();
      if (!p || win.isDestroyed()) return;
      watchLyrics(p).catch(e => console.log('[lyrics]', e.message));
      const st = await p.evaluate(readState);
      lastState = st;
      st.lyric = currentLyric(st);
      win.webContents.send('state', st);
    } catch { page = null; }
  }, 300);
});

app.on('second-instance', () => setVisible(true));   // ярлык нажали ещё раз - показать виджет
app.on('before-quit', () => { stopYabg(); });
app.on('window-all-closed', () => app.quit());
