const puppeteer = require('puppeteer-core');
const fs = require('fs');
const path = require('path');

// ---- настройки ----
// Фон выбирается в меню прямо в Яндекс Музыке (кнопка в заголовке окна, слева от «Свернуть»).
// Видео и фото для фона кладите в папку MEDIA_DIR - они сразу появятся в меню.
// Выбор и ползунки из меню сохраняются в settings.json рядом с этим файлом.
const MEDIA_DIR = path.join(__dirname, 'media');
// запасная картинка, если выбранный фон не загрузится: bg.jpg или bg.png рядом со скриптом (необязательно)
const IMAGE = ['bg.jpg', 'bg.png'].map(n => path.join(__dirname, n)).find(f => fs.existsSync(f)) || '';
const DEFAULT_BG = '@cover';  // фон по умолчанию: размытая обложка трека (или имя файла из MEDIA_DIR)
const BRIGHTNESS = 0.8;    // яркость фона по умолчанию: 1 = как есть, 0.6 = заметно темнее (меняется в меню)
const DARKEN = 0.5;        // затемнение фона по умолчанию: 0 = без затемнения, 0.8 = очень тёмный (меняется в меню)
// Стекло и панели по умолчанию (меняются ползунками в меню, раздел «Стекло»)
const PANEL_ALPHA = 0.35;  // затемнение центральной панели на обычных страницах
const GLASS_ALPHA = 0.10;  // яркость стекла: 0.05 почти прозрачное, 0.2 заметно светлое
const GLASS_BLUR = 12;     // размытие под стеклом, px
const PLAYER_BLUR = 22;    // размытие под панелью плеера, px
const PLAY_SIZE = 58;      // размер кнопки play, px
const PLAY_CLIP = 47;      // обрезка по кругу у иконки play, %: если виден белый ободок, уменьшите (например, до 42)
const HIDE_ADS = true;     // скрывать рекламный баннер внизу
const HIDE_UPDATE = true;  // скрывать плашку «Доступна версия … Обновить»
// -------------------

const ext = IMAGE.toLowerCase().endsWith('.png') ? 'png' : 'jpeg';
const dataUrl = IMAGE ? `data:image/${ext};base64,` + fs.readFileSync(IMAGE).toString('base64') : '';
const PLAY_ICON = Math.round(PLAY_SIZE * 0.72);   // размер иконки внутри кнопки

// «Метки» вместо жёлтого. Это почти белые цвета, которых нет в обычном интерфейсе:
// текст и иконки ими выглядят белыми, а элементы с таким ФОНОМ скрипт находит
// и превращает в стекло (data-glass).
const MARK_PRIMARY = ['rgb(254, 254, 253)', 'rgb(253, 254, 254)', 'rgb(254, 253, 254)'];  // бывшие жёлтые кнопки
const MARK_OUTLINE = ['rgb(51, 51, 52)', 'rgb(77, 77, 78)', 'rgb(102, 102, 103)'];       // серые чипы/кнопки

// Стекло: k - во сколько раз ярче базового. Яркость (--ymbg-g) и размытие (--ymbg-gblur)
// задаются переменными, их меняют ползунки в меню.
const glass = (k) => `
    background: linear-gradient(135deg, rgba(255,255,255,calc(var(--ymbg-g) * ${k})), rgba(255,255,255,calc(var(--ymbg-g) * ${(k / 3).toFixed(3)}))) !important;
    backdrop-filter: blur(calc(var(--ymbg-gblur) * var(--ymbg-b) * 1px)) saturate(130%) !important;
    -webkit-backdrop-filter: blur(calc(var(--ymbg-gblur) * var(--ymbg-b) * 1px)) saturate(130%) !important;`;

// Текст песни: сколько строк показывать вокруг текущей (ползунок «Строк вокруг текущей»).
// html[data-lylines="n"]: строки дальше n от текущей скрыты, ближние - тем бледнее, чем дальше.
// 6 (= «все») - атрибута нет, как в самом приложении. Пока текст листают вручную, видно всё.
// Расстояние до текущей строки (data-lyd) ставит скрипт страницы: селектор :has() для этого
// замедлял всю страницу.
const LY_MAX = 6;
const lyLinesCss = () => {
  const L = '[data-test-id="SYNC_LYRICS_LINE"]', A = L + '.swiper-slide-active';
  const R = '[class*="SyncLyricsScroller_root"]:not([class*="withVisibleScrolledLyrics"])';
  let css = `html[data-lylines] ${R} ${A} { opacity: 1 !important; }\n`;
  for (let n = 1; n < LY_MAX; n++) {
    const h = `html[data-lylines="${n}"] ${R}`;
    css += `${h} ${L} { opacity: 0 !important; }\n`;
    for (let d = 1; d <= n; d++) {
      const op = (0.15 + 0.45 * (n - d + 1) / n).toFixed(2);
      css += `${h} ${L}[data-lyd="${d}"] { opacity: ${op} !important; }\n`;
    }
  }
  return css;
};

const CSS = `
  ${lyLinesCss()}
  /* ===== жёлтый -> белый / стекло (подмена цветовых переменных темы) ===== */
  body.ym-dark-theme, .ym-dark-theme {
    --ym-controls-color-primary-default-enabled: ${MARK_PRIMARY[0]} !important;
    --ym-controls-color-primary-default-hovered: ${MARK_PRIMARY[1]} !important;
    --ym-controls-color-primary-default-pressed: ${MARK_PRIMARY[2]} !important;
    --ym-controls-color-primary-default-focused_stroke: rgba(255,255,255,.45) !important;
    --ym-controls-color-primary-on_default-enabled: #fff !important;
    --ym-controls-color-primary-outline-enabled: ${MARK_OUTLINE[0]} !important;
    --ym-controls-color-primary-outline-hovered: ${MARK_OUTLINE[1]} !important;
    --ym-controls-color-primary-outline-pressed: ${MARK_OUTLINE[2]} !important;
    --ym-controls-color-primary-outline-hovered_stroke: rgba(255,255,255,.35) !important;
    --ym-controls-color-primary-outline-selected_stroke: rgba(255,255,255,.8) !important;
    --ym-controls-color-primary-outline-focused_stroke: rgba(255,255,255,.45) !important;
    --ym-controls-color-primary-text-hovered: #fff !important;
    --ym-logo-color-primary-variant: #fff !important;
    --ym-logo-color-primary-player: #fff !important;
    --ym-logo-color-primary-text: #fff !important;
    --ym-background-color-primary-enabled-popover: rgba(24,24,24,.72) !important;
    --ym-background-color-primary-enabled-menu: rgba(24,24,24,.6) !important;
  }

  /* стекло на элементах, которые были жёлтыми или серыми плашками */
  [data-glass] {
    ${glass(1)}
    color: #fff !important;
    box-shadow: inset 0 1px 1px rgba(255,255,255,.18), 0 4px 14px rgba(0,0,0,.22) !important;
    transition: background .2s ease, transform .2s ease !important;
  }
  [data-glass]:hover { ${glass(1.7)} }
  /* бывшие жёлтые (главные) кнопки - стекло поярче и с белой каймой */
  [data-glass="accent"] {
    ${glass(2)}
    outline: 1px solid rgba(255,255,255,.28) !important;
    outline-offset: -1px;
  }
  [data-glass="accent"]:hover { ${glass(3)} }

  /* всплывающие меню и окна - матовое стекло */
  /* полноэкранный плеер тоже dialog: его не трогаем (размытие на весь экран поверх видео = лаг) */
  [role="menu"], [role="listbox"],
  /* data-ymfs - окно с полноэкранным плеером внутри (метку ставит скрипт: :has() тормозил страницу) */
  [role="dialog"]:not([data-ymfs]),
  /* data-floating-ui-inert - служебный слой на весь экран под открытым окном: без него было двойное размытие */
  [data-floating-ui-portal] > *:not([data-ymfs], [data-floating-ui-inert]) {
    backdrop-filter: blur(calc(24px * var(--ymbg-b))) saturate(140%) !important;
    -webkit-backdrop-filter: blur(calc(24px * var(--ymbg-b))) saturate(140%) !important;
  }

  /* вкладки-чипы, кнопка сброса «Моей волны», плашка трека на «Моей волне» - стекло */
  [class*="Tab_root"],
  [class*="VibeResetButton_button"],
  [class*="VibePlayerbarTimecodeContent_center"] {
    ${glass(1)}
    box-shadow: inset 0 1px 1px rgba(255,255,255,.16), 0 4px 14px rgba(0,0,0,.2) !important;
  }
  [class*="Tab_root"]:hover, [class*="VibeResetButton_button"]:hover { ${glass(1.7)} }

  /* жёлтые иконки служебных пунктов «Моей волны» («Назад к привычному», «Встряхнуть…») -> белые */
  [data-ymaccent] img[class*="WheelItem_cover"] {
    filter: grayscale(1) brightness(1.25) !important;
  }

  /* непрозрачные шапки страниц (полоса за вкладками) - матовое стекло */
  main header[class*="Skeleton_header"], main header[class*="_header"] {
    background: rgba(0,0,0,.22) !important;
    backdrop-filter: blur(calc(18px * var(--ymbg-b))) saturate(130%) !important;
    -webkit-backdrop-filter: blur(calc(18px * var(--ymbg-b))) saturate(130%) !important;
  }

  /* строка поиска - стекло */
  [class*="AnimatedSearchInput_root"] {
    ${glass(1)}
    border-radius: 999px !important;
    box-shadow: inset 0 1px 1px rgba(255,255,255,.18), 0 4px 14px rgba(0,0,0,.22) !important;
  }

  /* ===== фон ===== */
  /* Фон - видео или фото из меню - лежит отдельным слоем под всем интерфейсом.
     Яркость, затемнение и обрезка чёрных полос задаются переменными, их меняет меню. */
  :root { --ymbg-darken: ${DARKEN}; --ymbg-bright: ${BRIGHTNESS}; --ymbg-crop: none;
          --ymbg-g: ${GLASS_ALPHA}; --ymbg-gblur: ${GLASS_BLUR}; --ymbg-panel: ${PANEL_ALPHA}; --ymbg-b: 1; }

  /* ===== переключатель «Без размытия» ===== */
  /* --ymbg-b: 0 гасит размытие в стилях выше, второе правило - размытие самого приложения */
  html[data-noblur] { --ymbg-b: 0; }
  html[data-noblur] *, html[data-noblur] *::before, html[data-noblur] *::after {
    backdrop-filter: none !important; -webkit-backdrop-filter: none !important;
  }
  /* меню без размытия делаем плотнее, чтобы текст читался */
  html[data-noblur] body.ym-dark-theme, html[data-noblur] .ym-dark-theme {
    --ym-background-color-primary-enabled-popover: rgba(24,24,24,.92) !important;
    --ym-background-color-primary-enabled-menu: rgba(24,24,24,.92) !important;
  }
  html[data-noblur] #ymbg-panel { background: rgba(20,20,20,.92); }
  [class*="CommonLayout_root"] {
    background: linear-gradient(rgba(0,0,0,var(--ymbg-darken)), rgba(0,0,0,var(--ymbg-darken))) !important;
  }
  /* выбранный фон не загрузился или фон не выбран - запасная картинка */
  html[data-nobg] [class*="CommonLayout_root"] {
    background: linear-gradient(rgba(0,0,0,var(--ymbg-darken)), rgba(0,0,0,var(--ymbg-darken))),
                ${dataUrl ? `url("${dataUrl}")` : 'none'} center / cover no-repeat !important;
  }
  body { background: transparent !important; }
  #ymbg-video, #ymbg-image {
    position: fixed; inset: 0; width: 100vw; height: 100vh;
    object-fit: cover; z-index: -1; pointer-events: none;
    filter: brightness(var(--ymbg-bright));
    transition: opacity .4s ease;
  }
  #ymbg-video { object-view-box: var(--ymbg-crop); }
  #ymbg-video[hidden], #ymbg-image[hidden], #ymbg-cover[hidden] { display: none; }

  /* фон «Обложка трека»: два слоя, при смене трека новый плавно проявляется поверх старого.
     Картинка маленькая (200x200) и растянута - размытие почти бесплатное. */
  #ymbg-cover {
    position: fixed; inset: 0; z-index: -1; pointer-events: none; overflow: hidden;
    filter: brightness(var(--ymbg-bright));
  }
  #ymbg-cover > i {
    position: absolute; inset: -120px; background: center / cover no-repeat;
    filter: blur(70px) saturate(1.5); opacity: 0; transition: opacity 1.4s ease; will-change: opacity;
  }
  #ymbg-cover > i.on { opacity: 1; }

  /* визуализатор: полоска спектра над плеером (или по низу окна) */
  #ymbg-viz {
    position: fixed; left: 0; bottom: 0; width: 100vw; height: 34px; z-index: 50;
    pointer-events: none; visibility: visible !important;
  }
  #ymbg-viz[hidden] { display: none; }
  /* искры вокруг текста песни: под строками, клики проходят насквозь */
  #ymbg-sparks { position: absolute; inset: 0; width: 100%; height: 100%; z-index: -1; pointer-events: none; }
  #ym-bg-video { display: none !important; }   /* фон старой версии скрипта */

  /* ===== меню фона ===== */
  #ymbg-btn svg { width: 16px; height: 16px; fill: none; stroke: rgba(255,255,255,.85); stroke-width: 1.6; }
  #ymbg-btn:hover svg, #ymbg-btn[aria-expanded="true"] svg { stroke: #fff; }
  #ymbg-panel {
    position: fixed; top: 40px; right: 12px; z-index: 10000; width: 380px; max-height: calc(100vh - 60px);
    display: flex; flex-direction: column; gap: 14px; padding: 16px; box-sizing: border-box;
    border-radius: 20px; color: #fff; font: 14px/1.35 var(--ym-font-family, "Segoe UI"), sans-serif;
    background: linear-gradient(135deg, rgba(255,255,255,.10), rgba(255,255,255,.03)), rgba(16,16,16,.55);
    backdrop-filter: blur(calc(28px * var(--ymbg-b))) saturate(140%); -webkit-backdrop-filter: blur(calc(28px * var(--ymbg-b))) saturate(140%);
    border: 1px solid rgba(255,255,255,.12);
    box-shadow: inset 0 1px 1px rgba(255,255,255,.16), 0 18px 50px rgba(0,0,0,.5);
    overflow-y: auto; scrollbar-width: thin;
  }
  #ymbg-panel[hidden] { display: none; }
  #ymbg-panel h3 { margin: 4px 0 -4px; font-size: 13px; font-weight: 600; color: rgba(255,255,255,.6);
    text-transform: uppercase; letter-spacing: .04em; }
  /* перетаскивание файла на меню */
  #ymbg-panel.ymbg-drop { outline: 2px dashed rgba(255,255,255,.7); outline-offset: -8px; }
  #ymbg-panel.ymbg-drop .ymbg-grid { opacity: .5; }
  #ymbg-panel h2 { margin: 0; font-size: 17px; font-weight: 700; }
  #ymbg-panel .ymbg-head { display: flex; align-items: center; justify-content: space-between; }
  #ymbg-panel .ymbg-grid {
    display: grid; grid-template-columns: 1fr 1fr; gap: 10px; overflow-y: auto; flex: none; max-height: 300px;
    padding: 2px; margin: -2px; scrollbar-width: thin;
  }
  #ymbg-panel .ymbg-item {
    position: relative; aspect-ratio: 16 / 10; padding: 0; border-radius: 12px; overflow: hidden; cursor: pointer;
    border: 2px solid transparent; background: rgba(255,255,255,.06) center / cover no-repeat; color: #fff;
  }
  #ymbg-panel .ymbg-item:hover { border-color: rgba(255,255,255,.35); }
  #ymbg-panel .ymbg-item[aria-pressed="true"] { border-color: #fff; box-shadow: 0 0 0 1px rgba(0,0,0,.4); }
  #ymbg-panel .ymbg-item:focus-visible, #ymbg-panel button:focus-visible, #ymbg-panel input:focus-visible {
    outline: 2px solid #fff; outline-offset: 2px;
  }
  #ymbg-panel .ymbg-item span {
    position: absolute; left: 0; right: 0; bottom: 0; padding: 14px 8px 5px; text-align: left;
    font-size: 11px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
    background: linear-gradient(transparent, rgba(0,0,0,.75));
  }
  #ymbg-panel .ymbg-item i {
    position: absolute; top: 6px; left: 6px; padding: 1px 6px; border-radius: 6px; font: 600 10px/16px sans-serif;
    font-style: normal; background: rgba(0,0,0,.55);
  }
  #ymbg-panel .ymbg-none { display: grid; place-items: center; font-size: 12px; color: rgba(255,255,255,.75); }
  #ymbg-panel label { display: grid; grid-template-columns: 1fr auto; gap: 6px 10px; font-size: 13px; }
  #ymbg-panel label output { color: rgba(255,255,255,.6); font-variant-numeric: tabular-nums; }
  #ymbg-panel input[type="range"] { grid-column: 1 / -1; width: 100%; accent-color: #fff; margin: 0; }
  #ymbg-panel .ymbg-actions { display: flex; gap: 8px; }
  #ymbg-panel .ymbg-actions button, #ymbg-panel .ymbg-close {
    border: 1px solid rgba(255,255,255,.14); border-radius: 999px; color: #fff; cursor: pointer;
    background: rgba(255,255,255,.08); font: inherit; font-size: 13px;
  }
  #ymbg-panel .ymbg-actions button { flex: 1; padding: 8px 10px; }
  #ymbg-panel .ymbg-actions button:hover, #ymbg-panel .ymbg-close:hover { background: rgba(255,255,255,.16); }
  #ymbg-panel .ymbg-close { width: 30px; height: 30px; padding: 0; font-size: 18px; line-height: 1; }
  #ymbg-panel .ymbg-hint { margin: 0; font-size: 12px; color: rgba(255,255,255,.55); }
  /* переключатели в меню */
  #ymbg-panel .ymbg-switch { display: flex; align-items: center; justify-content: space-between; gap: 10px; cursor: pointer; }
  #ymbg-panel .ymbg-switch input {
    appearance: none; flex: none; width: 38px; height: 22px; margin: 0; border-radius: 999px; cursor: pointer;
    background: rgba(255,255,255,.16); position: relative; transition: background .2s;
  }
  #ymbg-panel .ymbg-switch input::after {
    content: ''; position: absolute; top: 3px; left: 3px; width: 16px; height: 16px; border-radius: 50%;
    background: #fff; transition: transform .2s;
  }
  #ymbg-panel .ymbg-switch input:checked { background: rgba(255,255,255,.55); }
  #ymbg-panel .ymbg-switch input:checked::after { transform: translateX(16px); }
  #ymbg-panel .ymbg-seg { display: grid; grid-template-columns: repeat(4, 1fr); gap: 4px; padding: 3px;
    border-radius: 12px; background: rgba(255,255,255,.06); }
  #ymbg-panel .ymbg-seg button { padding: 7px 4px; border: 0; border-radius: 9px; background: none; color: rgba(255,255,255,.75);
    font: inherit; font-size: 12px; cursor: pointer; }
  #ymbg-panel .ymbg-sub { margin-bottom: -8px; font-size: 13px; }
  #ymbg-panel .ymbg-seg button:hover { background: rgba(255,255,255,.1); color: #fff; }
  #ymbg-panel .ymbg-seg button[aria-checked="true"] { background: rgba(255,255,255,.24); color: #fff; font-weight: 600; }
  #ymbg-panel .ymbg-switch small { display: block; color: rgba(255,255,255,.5); font-size: 11px; }

  /* ===== подсветка в цвет обложки (переключатель в меню) =====
     Цвет плавно перетекает при смене трека: переменная зарегистрирована как <color> */
  @property --ymbg-tint-c { syntax: '<color>'; inherits: true; initial-value: rgba(255,255,255,0); }
  html { transition: --ymbg-tint-c 1.2s ease; }
  html[data-tint] [class*="PlayerBarDesktopWithBackgroundProgressBar_root"] {
    background: linear-gradient(135deg, color-mix(in srgb, var(--ymbg-tint-c) 32%, transparent),
                color-mix(in srgb, var(--ymbg-tint-c) 8%, transparent)) !important;
  }
  html[data-tint] [data-panel] {
    background: linear-gradient(color-mix(in srgb, var(--ymbg-tint-c) 10%, transparent),
                color-mix(in srgb, var(--ymbg-tint-c) 10%, transparent)), rgba(0,0,0,var(--ymbg-panel)) !important;
  }
  html[data-tint] [data-lg2], html[data-tint] [data-glass], html[data-tint] [class*="Tab_root"],
  html[data-tint] [class*="VibeResetButton_button"], html[data-tint] [class*="VibePlayerbarTimecodeContent_center"],
  html[data-tint] [class*="AnimatedSearchInput_root"] {
    background: linear-gradient(135deg, color-mix(in srgb, var(--ymbg-tint-c) 26%, transparent),
                color-mix(in srgb, var(--ymbg-tint-c) 6%, transparent)) !important;
  }
  html[data-tint] [data-lg2]:hover, html[data-tint] [data-glass]:hover, html[data-tint] [class*="Tab_root"]:hover {
    background: linear-gradient(135deg, color-mix(in srgb, var(--ymbg-tint-c) 40%, transparent),
                color-mix(in srgb, var(--ymbg-tint-c) 12%, transparent)) !important;
  }
  html[data-tint] #ymbg-panel {
    background: linear-gradient(135deg, color-mix(in srgb, var(--ymbg-tint-c) 22%, transparent), rgba(255,255,255,.03)), rgba(16,16,16,.55);
  }

  /* ===== фон пульсирует в такт (переключатель в меню) =====
     --ymbg-pulse (0..1) скрипт меняет прямо на слое фона, а не на всей странице - так дешевле */
  #ymbg-video, #ymbg-image, #ymbg-cover {
    filter: brightness(calc(var(--ymbg-bright) * (1 + var(--ymbg-pulse, 0) * 0.35)));
    transform: scale(calc(1 + var(--ymbg-pulse, 0) * 0.012));
  }

  /* полноэкранный плеер (и «Текст»): вместо сплошной заливки - фон сквозь лёгкий оттенок обложки.
     Интерфейс под ним на это время прячем, чтобы сквозь плеер был виден только фон. */
  [class*="FullscreenPlayerDesktop_root"][role="dialog"] {
    background: linear-gradient(color-mix(in srgb, var(--player-average-color-background, #000) 45%, transparent),
                color-mix(in srgb, var(--player-average-color-background, #000) 45%, transparent)),
                rgba(0,0,0,var(--ymbg-darken)) !important;
  }
  html[data-ymfs-open] [class*="CommonLayout_root"] { visibility: hidden !important; }

  /* текст песни: приложение затеняет края блока полосами цвета обложки (рассчитано на сплошной фон),
     у нас сквозь них виден фон - получались плашки с резкой границей. Вместо полос строки
     сами растворяются у верхнего и нижнего края. */
  [class*="SyncLyrics_content"]::before, [class*="SyncLyrics_content"]::after { display: none !important; }
  /* Вид растворения (меню фона -> «Текст песни»), html[data-lyfx]:
     smooth - края по 80 px, soft - по трети высоты, focus - как smooth + соседние строки
     бледнее и размыты, none - без растворения. */
  [class*="SyncLyrics_content"] {
    --ymbg-lyfade: linear-gradient(transparent, #000 80px, #000 calc(100% - 80px), transparent);
    -webkit-mask-image: var(--ymbg-lyfade) !important;
    mask-image: var(--ymbg-lyfade) !important;
  }
  html[data-lyfx="soft"] [class*="SyncLyrics_content"] {
    --ymbg-lyfade: linear-gradient(transparent, #000 33%, #000 67%, transparent);
  }
  html[data-lyfx="none"] [class*="SyncLyrics_content"] { --ymbg-lyfade: none; }
  /* «Фокус»: текущая строка (swiper-slide-active) светится, соседние чуть размыты, дальние сильнее.
     С «Без размытия» строки не размываются, остаётся только яркость. */
  /* переход: у приложения свои opacity и transform (увеличение текущей строки) - оставляем их
     в списке, иначе строка увеличивалась рывком. Всё меняется одновременно и медленнее, чем у приложения. */
  html[data-lyfx="focus"] [data-test-id="SYNC_LYRICS_LINE"] {
    transition: opacity .7s ease, transform .7s cubic-bezier(.22,.61,.36,1), filter .7s ease !important;
    filter: blur(calc(3px * var(--ymbg-b))) !important;
  }
  html[data-lyfx="focus"] [data-test-id="SYNC_LYRICS_LINE"]:is(.swiper-slide-prev, .swiper-slide-next) {
    filter: blur(calc(1.2px * var(--ymbg-b))) !important;
  }
  html[data-lyfx="focus"] [data-test-id="SYNC_LYRICS_LINE"].swiper-slide-active { filter: none !important; }
  html[data-lyfx="focus"] [data-test-id="SYNC_LYRICS_LINE"] > * { transition: color .7s ease, text-shadow .7s ease !important; }
  html[data-lyfx="focus"] [data-test-id="SYNC_LYRICS_LINE"].swiper-slide-active > * {
    color: #fff !important; text-shadow: 0 0 22px rgba(255,255,255,.45), 0 0 2px rgba(255,255,255,.3);
  }
  /* «Удар в такт»: текст текущей строки чуть увеличивается на басах (--ymbg-punch ставит скрипт эффектов) */
  [data-ympunch] {
    transform: scale(var(--ymbg-punch, 1)); transform-origin: var(--ymbg-po, center); will-change: transform;
  }

  /* плавная подгрузка: обложка скрыта, пока не загрузилась; метку data-ymld ставит скрипт и проявляет картинку */
  html[data-imgfade] img[class*="_cover"]:not([data-ymld]) { opacity: 0 !important; }
  /* 3D-наклон обложки: блик поверх неё (позицию и силу задаёт скрипт) */
  [data-ymtilt]::after {
    content: ''; position: absolute; pointer-events: none; z-index: 3;
    inset: var(--ymbg-gi, 0); border-radius: var(--ymbg-gr, 0);
    background: radial-gradient(circle at var(--ymbg-gx, 50%) var(--ymbg-gy, 50%),
      rgba(255,255,255,.32), rgba(255,255,255,.08) 38%, rgba(255,255,255,0) 68%);
    opacity: var(--ymbg-gh, 0);
  }

  /* подсветка стекла: пятно света в слое фона под стеклом, видно только в границах стекла под курсором */
  #ymbg-spot {
    position: fixed; inset: 0; z-index: -1; pointer-events: none; opacity: 0; transition: opacity .3s ease;
  }
  #ymbg-spot > i {
    position: absolute; left: 0; top: 0; width: 420px; height: 420px; border-radius: 50%;
    background: radial-gradient(closest-side, rgba(255,255,255,.26), rgba(255,255,255,.1) 45%, rgba(255,255,255,0));
    will-change: transform;
  }
  /* подсказка «карточка скопирована» */
  .ymbg-toast {
    position: fixed; z-index: 2147483646; pointer-events: none; padding: 8px 14px; border-radius: 12px;
    font: 500 13px/1.3 system-ui, sans-serif; color: #fff; background: rgba(20,20,24,.72);
    backdrop-filter: blur(14px); -webkit-backdrop-filter: blur(14px); box-shadow: 0 6px 20px rgba(0,0,0,.35);
  }

  /* заставка: большая обложка на размытом фоне */
  #ymbg-ss {
    position: fixed; inset: 0; z-index: 2147483645; overflow: hidden; background: #050507; color: #fff; cursor: none;
    font-family: system-ui, "Segoe UI", sans-serif; opacity: 0; transition: opacity 1.2s ease; -webkit-app-region: no-drag;
  }
  #ymbg-ss.on { opacity: 1; }
  #ymbg-ss.off { opacity: 0; transition-duration: .45s; }
  #ymbg-ss .ss-bg {
    position: absolute; inset: -12%; background: center / cover no-repeat; filter: blur(80px) saturate(150%) brightness(.55);
    animation: ymbg-ss-drift 40s ease-in-out infinite alternate; transition: background-image 1.5s ease;
  }
  @keyframes ymbg-ss-drift { from { transform: scale(1.05) translate(-2%, -1%); } to { transform: scale(1.18) translate(2%, 1.5%); } }
  #ymbg-ss .ss-main {
    position: absolute; inset: 0; display: flex; flex-direction: column; align-items: center; justify-content: center;
    gap: 3.4vmin; padding: 6vmin; text-align: center;
  }
  #ymbg-ss .ss-cover {
    width: 42vmin; height: 42vmin; border-radius: 2.4vmin; object-fit: cover; background: rgba(255,255,255,.06);
    box-shadow: 0 3vmin 9vmin rgba(0,0,0,.55); transition: opacity .6s ease;
  }
  #ymbg-ss .ss-title { font-size: 4.2vmin; font-weight: 700; max-width: 80vw; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  #ymbg-ss .ss-artist { margin-top: .8vmin; font-size: 2.8vmin; color: rgba(255,255,255,.7); }
  #ymbg-ss .ss-lyric {
    min-height: 2.6em; max-width: 80vw; font-size: 3.6vmin; font-weight: 600; line-height: 1.3;
    text-shadow: 0 2px 24px rgba(0,0,0,.5); transition: opacity .35s ease, transform .35s ease;
  }
  #ymbg-ss .ss-lyric.out { opacity: 0; transform: translateY(1.2vmin); }
  #ymbg-ss .ss-clock {
    position: absolute; top: 4vmin; right: 5vmin; font-size: 3.2vmin; font-weight: 300; color: rgba(255,255,255,.75);
    font-variant-numeric: tabular-nums;
  }
  #ymbg-ss .ss-prog { position: absolute; left: 0; right: 0; bottom: 0; height: 3px; background: rgba(255,255,255,.1); }
  #ymbg-ss .ss-prog i { display: block; height: 100%; width: 0; background: rgba(255,255,255,.65); transition: width .3s linear; }

  /* обновления: точка на кнопке меню и плашка в меню */
  #ymbg-btn[data-update] { position: relative; }
  #ymbg-btn[data-update]::after {
    content: ''; position: absolute; top: 5px; right: 7px; width: 7px; height: 7px; border-radius: 50%;
    background: #5cc8ff; box-shadow: 0 0 0 2px rgba(0,0,0,.45);
  }
  #ymbg-panel .ymbg-update {
    display: grid; gap: 6px; padding: 10px 12px; border-radius: 12px; font-size: 13px;
    background: rgba(92,200,255,.12); box-shadow: inset 0 0 0 1px rgba(92,200,255,.28);
  }
  #ymbg-panel .ymbg-update[hidden] { display: none; }
  #ymbg-panel .ymbg-update small { color: rgba(255,255,255,.65); font-size: 12px; }

  /* статистика в меню */
  #ymbg-panel .ymbg-tabs { display: grid; grid-template-columns: 1fr 1fr; gap: 4px; padding: 3px; border-radius: 12px; background: rgba(255,255,255,.06); }
  #ymbg-panel .ymbg-tabs button { padding: 6px 4px; border: 0; border-radius: 9px; background: none; color: rgba(255,255,255,.75);
    font: inherit; font-size: 12px; cursor: pointer; }
  #ymbg-panel .ymbg-tabs button:hover { background: rgba(255,255,255,.1); color: #fff; }
  #ymbg-panel .ymbg-tabs button[aria-selected="true"] { background: rgba(255,255,255,.24); color: #fff; font-weight: 600; }
  #ymbg-stats { display: grid; gap: 8px; font-size: 12.5px; }
  #ymbg-stats .st-total { font-size: 15px; font-weight: 600; }
  #ymbg-stats .st-total small { font-size: 12px; font-weight: 400; color: rgba(255,255,255,.55); }
  #ymbg-stats b { font-size: 12px; font-weight: 600; color: rgba(255,255,255,.6); }
  #ymbg-stats ol { margin: 2px 0 0; padding: 0; list-style-position: inside; display: grid; gap: 2px; }
  #ymbg-stats li { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  #ymbg-stats li span { color: rgba(255,255,255,.5); }

  /* большие панели с непрозрачным фоном делаем полупрозрачными */
  [data-panel] { background: rgba(0,0,0,var(--ymbg-panel)) !important; }

  canvas:not([class*="Fullscreen"] canvas, [class*="SyncLyrics"] canvas) { visibility: hidden !important; }
  [class*="VibePage_bigCardPanelBackground"],
  [class*="VibePage_bigCardPanelBackground"]::before,
  [class*="VibePage_bigCardPanelBackground"]::after {
    background: none !important;
    filter: none !important;
  }

  /* ===== плеер внизу - стеклянная панель вместо серой ===== */
  [class*="PlayerBarDesktopWithBackgroundProgressBar_root"] {
    background: linear-gradient(135deg, rgba(255,255,255,.08), rgba(255,255,255,.03)) !important;
    backdrop-filter: blur(calc(var(--ymbg-gblur) * var(--ymbg-b) * ${(PLAYER_BLUR / GLASS_BLUR).toFixed(3)}px)) saturate(140%) !important;
    -webkit-backdrop-filter: blur(calc(var(--ymbg-gblur) * var(--ymbg-b) * ${(PLAYER_BLUR / GLASS_BLUR).toFixed(3)}px)) saturate(140%) !important;
    box-shadow: inset 0 1px 1px rgba(255,255,255,.14), 0 10px 30px rgba(0,0,0,.35) !important;
  }
  [class*="PlayerBarDesktopWithBackgroundProgressBar_player"] {
    border-color: rgba(255,255,255,.08) !important;
  }
  /* прогресс трека (заливка панели слева) - светлое стекло */
  [class*="ChangeTimecodeBackground_backgroundProgressbar"]::before {
    background-color: rgba(255,255,255,.5) !important;
    opacity: .18 !important;
  }

  /* ===== реклама и плашки ===== */
  ${HIDE_ADS ? `
  [data-ymad],
  [class*="NotificationAd_"] { display: none !important; }` : ''}
  ${HIDE_UPDATE ? `
  [class*="NotificationUpdate_"],
  [class*="BrowserUpdateNotification_"],
  [data-hide-toast] { display: none !important; }` : ''}

  /* ===== кнопки плеера ===== */
  /* play: круг убираем, остаётся только белый треугольник (вырез круга).
     Инвертируем прозрачность svg: заливка круга исчезает, вырез становится белым.
     Без drop-shadow: он рисовал тёмное кольцо по краю. */
  svg[class*="BaseSonataControlsDesktop_pla"] {
    width: ${PLAY_ICON}px !important;
    height: ${PLAY_ICON}px !important;
    filter: url(#ym-inv) !important;
    clip-path: circle(${PLAY_CLIP}%) !important;
  }

  /* внутри стеклянных кнопок никаких заливок у вложенных элементов (кроме svg) */
  [data-lg2] *:not(svg):not(svg *),
  [data-lg2] *:not(svg):not(svg *)::before,
  [data-lg2] *:not(svg):not(svg *)::after {
    background: none !important;
    box-shadow: none !important;
    filter: none !important;
  }

  /* liquid glass на кнопках плеера (мягкий вариант) */
  [data-lg2] {
    position: relative !important;
    overflow: hidden !important;
    ${glass(1)}
    border: 1px solid rgba(255,255,255,.06) !important;
    box-shadow:
      inset 0 1px 1px rgba(255,255,255,.18),
      inset 0 0 10px rgba(255,255,255,.03),
      0 6px 18px rgba(0,0,0,.25) !important;
    transition: transform .2s ease !important;
  }
  [data-lg2]::before { display: none !important; }
  [data-lg2]::after {
    content: ''; position: absolute; inset: 0; border-radius: inherit; pointer-events: none;
    background: linear-gradient(160deg, rgba(255,255,255,.08) 0%, rgba(255,255,255,0) 40%) !important;
  }
  [data-lg2]:hover { transform: scale(1.05); }
  [data-lg2]:active { transform: scale(.97); }

  [data-lg-sm] {
    width: 52px !important; height: 52px !important;
    min-width: 52px !important; min-height: 52px !important;
    border-radius: 50% !important;
    display: inline-flex !important; align-items: center; justify-content: center;
  }

  /* размер кнопки play (стоит после [data-lg-sm], чтобы перебить его) */
  [data-play] {
    width: ${PLAY_SIZE}px !important; height: ${PLAY_SIZE}px !important;
    min-width: ${PLAY_SIZE}px !important; min-height: ${PLAY_SIZE}px !important;
    border-radius: 50% !important;
    display: inline-flex !important; align-items: center; justify-content: center;
  }
`;

const PAGE_VERSION = 24;   // версия кода страницы (VERSION внутри inject)

// Анализатор звука для пульсации фона.
// Музыка играет из отдельного <audio> (его нет на странице, crossOrigin="anonymous").
// Находим его, снимаем копию звука через captureStream() и отдаём в свой AnalyserNode.
// Сам анализатор ничего не выводит в колонки.
//
// Обработка звука (караоке, 8D, ночной режим, плавная пауза) - только по настройкам. Тогда звук
// элемента забирается в наш граф (createMediaElementSource нельзя отменить: после выключения
// обработки звук идёт через граф напрямую). Громкость и «без звука» плеера работают как раньше.
//   элемент → плавная пауза (своя на каждый элемент) → караоке → 8D → ночной режим → колонки
const audioTap = () => {
  if ((window.__ymTap && window.__ymTap.v === 4) || typeof HTMLMediaElement === 'undefined') return;
  const els = new Set();
  const FADE = 0.3;                                   // секунды затухания при паузе
  const opt = { karaoke: false, d8: false, night: false, fade: false };
  const needRoute = () => opt.karaoke || opt.d8 || opt.night || opt.fade;
  const fades = new WeakMap();                        // элемент -> его GainNode для плавной паузы
  const pending = new Map();                          // элемент -> таймер отложенной паузы
  const routed = new WeakSet();
  const track = (el) => {
    if (els.has(el)) return;
    els.add(el);
    // сменился трек в элементе: отменяем затухание, звук сразу на полную
    el.addEventListener('loadstart', () => { cancelPending(el); setFade(el, 1); });
  };
  // каждый трек запускается через play() - так узнаём аудиоэлементы плеера
  const play = HTMLMediaElement.prototype.play, pause = HTMLMediaElement.prototype.pause;
  HTMLMediaElement.prototype.play = function (...a) {
    if (this.tagName === 'AUDIO') { track(this); if (needRoute()) route(this); fadeIn(this); }
    return play.apply(this, a);
  };
  // плавная пауза: сначала звук затухает, настоящая пауза - через FADE секунд
  HTMLMediaElement.prototype.pause = function (...a) {
    if (this.tagName === 'AUDIO' && fadeOut(this, a)) return;
    return pause.apply(this, a);
  };
  // если скрипт подключился, когда музыка уже играет: плеер постоянно читает currentTime,
  // за несколько секунд ловим элемент и возвращаем свойство как было
  const d = Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype, 'currentTime');
  Object.defineProperty(HTMLMediaElement.prototype, 'currentTime', {
    configurable: true,
    get() { if (this.tagName === 'AUDIO') track(this); return d.get.call(this); },
    set(v) { d.set.call(this, v); },
  });
  setTimeout(() => Object.defineProperty(HTMLMediaElement.prototype, 'currentTime', d), 5000);

  let ctx = null, an = null, node = null, srcEl = null, srcKey = '';
  const routePlaying = () => { if (needRoute()) for (const el of els) if (!el.paused) route(el); };
  const ensureCtx = () => {
    if (!ctx) {
      ctx = new AudioContext();
      an = ctx.createAnalyser();
      an.fftSize = 1024; an.smoothingTimeConstant = 0.5;
    }
    if (ctx.state === 'suspended') ctx.resume().then(routePlaying).catch(() => {});
    return ctx;
  };

  // --- плавная пауза ---
  const cancelPending = (el) => { const id = pending.get(el); if (id) { clearTimeout(id); pending.delete(el); } };
  const setFade = (el, v, dur) => {
    const g = fades.get(el);
    if (!g) return;
    const p = g.gain, t = ctx.currentTime;
    p.cancelScheduledValues(t);
    p.setValueAtTime(p.value, t);
    if (dur) p.linearRampToValueAtTime(v, t + dur); else p.setValueAtTime(v, t);
  };
  const fadeOut = (el, a) => {
    if (!opt.fade || !fades.has(el) || el.paused || ctx.state !== 'running') return false;
    if (pending.has(el)) return true;                 // уже затухает
    const src = el.currentSrc;
    setFade(el, 0, FADE);
    pending.set(el, setTimeout(() => {
      pending.delete(el);
      if (el.currentSrc === src && !el.paused) pause.apply(el, a);
      else setFade(el, 1);                            // за это время включили другой трек
    }, FADE * 1000 + 30));
    return true;
  };
  const fadeIn = (el) => {
    if (!fades.has(el)) return;
    const was = pending.has(el);
    cancelPending(el);
    // продолжение после паузы - плавно; новый трек с начала - сразу на полную
    if (opt.fade && (was || el.currentTime > 0.5)) setFade(el, 1, FADE); else setFade(el, 1);
  };

  // --- граф обработки ---
  let G = null, panOn = false, panOff = 0;
  const graph = () => {
    if (G) return G;
    const gain = (v = 1) => { const g = ctx.createGain(); g.gain.value = v; return g; };
    G = {};
    // ночной режим: компрессор поднимает тихое и прижимает громкое, ограничитель не даёт перегруза
    G.nIn = gain(); G.nDry = gain(); G.nWet = gain(0);
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -36; comp.knee.value = 12; comp.ratio.value = 4; comp.attack.value = 0.01; comp.release.value = 0.3;
    const lim = ctx.createDynamicsCompressor();
    lim.threshold.value = -3; lim.knee.value = 0; lim.ratio.value = 20; lim.attack.value = 0.002; lim.release.value = 0.15;
    const makeup = gain(1);
    G.nIn.connect(G.nDry).connect(ctx.destination);
    G.nIn.connect(comp).connect(makeup).connect(lim).connect(G.nWet).connect(ctx.destination);
    G.makeup = makeup; G.comp = comp;
    // 8D: источник звука ходит по кругу вокруг головы (HRTF - объёмное панорамирование для наушников)
    G.dIn = gain(); G.dDry = gain(); G.dWet = gain(0);
    G.pan = ctx.createPanner();
    G.pan.panningModel = 'HRTF'; G.pan.distanceModel = 'linear'; G.pan.rolloffFactor = 0;
    const R = 2, ROT = 1 / 12;                        // круг радиусом 2 м, оборот за 12 секунд
    const ox = ctx.createOscillator(); ox.frequency.value = ROT;                     // sin → X
    const oz = ctx.createOscillator(); oz.frequency.value = ROT;                     // cos → Z
    oz.setPeriodicWave(ctx.createPeriodicWave(new Float32Array([0, 1]), new Float32Array([0, 0])));
    ox.connect(gain(R)).connect(G.pan.positionX);
    oz.connect(gain(-R)).connect(G.pan.positionZ);    // минус: начинаем спереди (слушатель смотрит в -Z)
    ox.start(); oz.start();
    G.dIn.connect(G.dDry).connect(G.nIn);
    G.pan.connect(G.dWet).connect(G.nIn);             // dIn → pan подключаем, только пока 8D включён
    // Караоке: голос обычно записан ровно в центре стерео, поэтому разность каналов (L - R) его убирает,
    // а инструменты по краям остаются. Басы (ниже 120 Гц) тоже в центре - их пропускаем как есть.
    G.kDirect = gain(); G.kWet = gain(0); G.kIn = gain();
    G.kDirect.connect(G.dIn); G.kWet.connect(G.dIn);
    const split = ctx.createChannelSplitter(2), merge = ctx.createChannelMerger(2);
    G.kIn.connect(split);
    for (const ch of [0, 1]) {
      // два фильтра подряд - срез круче, голос (от ~150 Гц) почти не просачивается через басы
      const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 120;
      const lp2 = ctx.createBiquadFilter(); lp2.type = 'lowpass'; lp2.frequency.value = 120;
      split.connect(lp, ch); lp.connect(lp2); lp2.connect(merge, 0, ch);
    }
    const diff = ctx.createGain(); diff.channelCount = 1; diff.channelCountMode = 'explicit';
    const neg = gain(-1);
    split.connect(diff, 0); split.connect(neg, 1); neg.connect(diff);
    const hp = ctx.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 120; diff.connect(hp);
    // разность выводим в оба канала одинаково: в противофазе она гасла бы на моно-колонках и в Bluetooth-гарнитурах
    const side = gain(0.9); hp.connect(side);
    side.connect(merge, 0, 0); side.connect(merge, 0, 1);
    merge.connect(G.kWet);
    setMix(true);
    return G;
  };
  // включить/выключить ступени графа (мягко, без щелчков)
  const setMix = (instant) => {
    if (!G) return;
    const t = ctx.currentTime;
    const to = (p, v) => { if (instant) p.value = v; else p.setTargetAtTime(v, t, 0.05); };
    to(G.kDirect.gain, opt.karaoke ? 0 : 1); to(G.kWet.gain, opt.karaoke ? 1 : 0);
    to(G.dDry.gain, opt.d8 ? 0 : 1); to(G.dWet.gain, opt.d8 ? 1 : 0);
    to(G.nDry.gain, opt.night ? 0 : 1); to(G.nWet.gain, opt.night ? 1 : 0);
    clearTimeout(panOff);
    if (opt.d8 && !panOn) { G.dIn.connect(G.pan); panOn = true; }
    // HRTF тратит процессор - отключаем, когда 8D выключили и звук затих
    if (!opt.d8 && panOn) panOff = setTimeout(() => { if (!opt.d8 && panOn) { G.dIn.disconnect(G.pan); panOn = false; } }, 500);
  };
  const route = (el) => {
    if (routed.has(el)) return;
    try {
      ensureCtx();
      if (ctx.state !== 'running') return;            // иначе звук пропал бы до запуска контекста
      graph();
      const src = ctx.createMediaElementSource(el);
      const f = ctx.createGain();
      src.connect(f); f.connect(G.kDirect); f.connect(G.kIn);
      fades.set(el, f); routed.add(el);
    } catch {}
  };

  window.__ymTap = {
    v: 4,
    // { karaoke, d8, night, fade }
    setAudio(o) {
      for (const k in opt) if (typeof o[k] === 'boolean') opt[k] = o[k];
      routePlaying();
      setMix(false);
    },
    setKaraoke(on) { this.setAudio({ karaoke: !!on }); },
    get karaoke() { return opt.karaoke; },
    get options() { return { ...opt }; },
    get graph() { return G; },
    // играющий сейчас элемент (или null)
    get playing() { return [...els].find(e => !e.paused && e.currentSrc) || null; },
    // анализатор для играющего сейчас элемента (или null)
    get analyser() {
      const el = [...els].find(e => !e.paused && e.currentSrc);
      if (!el) return null;
      try {
        ensureCtx();
        if (needRoute() && !routed.has(el)) route(el);
        // новый трек = новый src: заново снимаем звук с элемента
        if (el !== srcEl || el.currentSrc !== srcKey || !node) {
          const stream = el.captureStream();
          if (!stream.getAudioTracks().length) return null;   // трек ещё грузится
          if (node) node.disconnect();
          node = ctx.createMediaStreamSource(stream);
          node.connect(an);
          srcEl = el; srcKey = el.currentSrc;
        }
        return an;
      } catch { return null; }
    },
  };
};

// Этот код выполняется внутри страницы приложения
const inject = (css, markPrimary, markOutline, bgConf) => {
  const VERSION = 24;   // при изменении меняйте и PAGE_VERSION ниже
  // Скрипт перезапустили, а страница уже оформлена этой же версией: обновляем стили и
  // адрес сервера фона на лету, без перезагрузки страницы (иначе прервалась бы музыка).
  if (window.__ymInjected === VERSION) {
    const s = document.getElementById('ym-style');
    if (s && s.textContent !== css) s.textContent = css;
    if (window.__ymBg) window.__ymBg.reconnect(bgConf);
    return;
  }
  // Страницу оформляла старая версия скрипта: гасим её видеофон, дальше работает новая
  if (window.__ymInjected) {
    const old = document.getElementById('ym-bg-video');
    if (old) { old.removeAttribute('src'); old.load(); }
    const s = document.getElementById('ym-style');
    if (s) s.textContent = css;
  }
  window.__ymInjected = VERSION;

  const MAX_GLASS = 30;                 // защита от фриза: не больше 30 стеклянных кнопок плеера
  const panelsChecked = new WeakSet();
  const ROOT = '[class*="CommonLayout_root"]';
  const PANEL_SEL = [ROOT + ' > *', ROOT + ' > * > *', ROOT + ' > * > * > *', ROOT + ' > * > * > * > *'].join(',');
  // контейнеры плеера: только в них кнопки получают круглое стекло
  const PLAYER_SEL = [
    '[class*="PlayerBarDesktop"]',
    '[class*="VibePlayerBar_root"]',
    '[class*="VibePlayerControls_root"]',
    '[class*="HorizontalVibeControls"]',
  ].join(',');
  // где искать бывшие жёлтые / серые кнопки
  const CANDIDATES = 'button, a, [role="button"], [role="tab"], [class*="Button"], [class*="Chip"], [class*="Badge"]';
  const PRIMARY = new Set(markPrimary);
  const OUTLINE = new Set(markOutline);

  const ensure = () => {
    if (document.head && !document.getElementById('ym-style')) {
      const s = document.createElement('style');
      s.id = 'ym-style';
      s.textContent = css;
      document.head.appendChild(s);
    }
    // SVG-фильтр: инверсия прозрачности (круг исчезает, вырез становится белым)
    if (document.body && !document.getElementById('ym-defs')) {
      document.body.insertAdjacentHTML('beforeend',
        '<svg id="ym-defs" width="0" height="0" style="position:absolute" aria-hidden="true">' +
        '<filter id="ym-inv" color-interpolation-filters="sRGB">' +
        '<feColorMatrix type="matrix" values="0 0 0 0 1  0 0 0 0 1  0 0 0 0 1  0 0 0 -1 1"/>' +
        '</filter></svg>');
    }
    ensureBg();
    ensureMenuButton();
  };

  // ===================== фон: видео или фото =====================
  let bg = bgConf;                         // { base, token, settings: {bg, brightness, darken}, crops }
  const html = document.documentElement;
  const COVER = '@cover';                   // особый фон: обложка текущего трека
  const isVideo = n => /\.(mp4|m4v|webm)$/i.test(n || '');
  const mediaUrl = n => bg.base + '/media/' + encodeURIComponent(n);

  const ensureBg = () => {
    if (!document.body) return;
    if (!document.getElementById('ymbg-video')) {
      const v = document.createElement('video');
      v.id = 'ymbg-video'; v.hidden = true;
      v.muted = true; v.loop = true; v.autoplay = true; v.playsInline = true;
      v.setAttribute('aria-hidden', 'true');
      v.addEventListener('error', () => { if (v.getAttribute('src')) html.setAttribute('data-nobg', ''); });
      v.addEventListener('playing', () => html.removeAttribute('data-nobg'));
      document.body.prepend(v);
      applyBg();
    }
    if (!document.getElementById('ymbg-image')) {
      const i = document.createElement('img');
      i.id = 'ymbg-image'; i.hidden = true; i.alt = '';
      i.addEventListener('error', () => { if (i.getAttribute('src')) html.setAttribute('data-nobg', ''); });
      i.addEventListener('load', () => html.removeAttribute('data-nobg'));
      document.body.prepend(i);
      applyBg();
    }
    if (!document.getElementById('ymbg-cover')) {
      const c = document.createElement('div');
      c.id = 'ymbg-cover'; c.hidden = true;
      c.setAttribute('aria-hidden', 'true');
      c.innerHTML = '<i></i><i></i>';
      document.body.prepend(c);
      applyBg();
    }
    if (!document.getElementById('ymbg-viz')) {
      const cv = document.createElement('canvas');
      cv.id = 'ymbg-viz'; cv.hidden = true;
      cv.setAttribute('aria-hidden', 'true');
      document.body.appendChild(cv);
      applyEffects();
    }
    // приложение иногда ставит все <video> на паузу - запускаем фон снова
    // (кроме свёрнутого окна и режима экономии на батарее)
    const v = document.getElementById('ymbg-video');
    if (v && !v.hidden && !v.error) {
      if (videoShouldPause()) { if (!v.paused) v.pause(); }
      else if (v.paused) v.play().catch(() => {});
    }
  };

  // ===================== экономия видеокарты =====================
  // Видео стоит на паузе, когда окно свёрнуто, а с включённой экономией - и когда ноутбук от батареи.
  let onBattery = false;
  const videoShouldPause = () => document.hidden || !!(bg && bg.settings.saver && onBattery);
  if (navigator.getBattery) navigator.getBattery().then(b => {
    const upd = () => { onBattery = !b.charging; ensureBg(); };
    b.addEventListener('chargingchange', upd); upd();
  }).catch(() => {});
  document.addEventListener('visibilitychange', () => ensureBg());

  // показать выбранный фон и применить ползунки
  const applyBg = () => {
    const v = document.getElementById('ymbg-video');
    const i = document.getElementById('ymbg-image');
    if (!v || !i) return;
    const s = bg ? bg.settings : null;
    const c = document.getElementById('ymbg-cover');
    html.style.setProperty('--ymbg-bright', s ? s.brightness : 1);
    html.style.setProperty('--ymbg-darken', s ? s.darken : 0.5);
    if (s) {
      html.style.setProperty('--ymbg-g', s.glass);
      html.style.setProperty('--ymbg-gblur', s.blur);
      html.style.setProperty('--ymbg-panel', s.panel);
      const n = Math.round(s.lylines || 6);
      if (n >= 6) html.removeAttribute('data-lylines'); else html.setAttribute('data-lylines', n);
    }
    const name = s && s.bg;
    if (c) c.hidden = name !== COVER;
    if (name === COVER) {                                 // размытая обложка текущего трека
      v.hidden = true; i.hidden = true;
      if (v.getAttribute('src')) { v.removeAttribute('src'); v.load(); }
      html.removeAttribute('data-nobg');
      lastBgCover = ''; updateCoverBg();
      return;
    }
    if (!name) {                                          // без фона: запасная картинка
      v.hidden = true; i.hidden = true;
      if (v.getAttribute('src')) { v.removeAttribute('src'); v.load(); }
      html.setAttribute('data-nobg', '');
      return;
    }
    if (isVideo(name)) {
      html.style.setProperty('--ymbg-crop', (bg.crops && bg.crops[name]) || 'none');
      if (v.getAttribute('src') !== mediaUrl(name)) { v.src = mediaUrl(name); v.play().catch(() => {}); }
      v.hidden = false; i.hidden = true;
    } else {
      if (i.getAttribute('src') !== mediaUrl(name)) i.src = mediaUrl(name);
      i.hidden = false; v.hidden = true;
      if (v.getAttribute('src')) { v.removeAttribute('src'); v.load(); }  // не крутить невидимое видео
    }
  };

  // ===================== эффекты: цвет обложки и пульсация =====================
  // Обложка текущего трека: из mediaSession, а если там пусто - из плеера на странице
  const coverUrl = () => {
    const m = navigator.mediaSession && navigator.mediaSession.metadata;
    if (m && m.artwork && m.artwork.length) return m.artwork[m.artwork.length - 1].src;
    const img = document.querySelector('[class*="PlayerBarDesktop"][class*="_root"] img, [class*="VibePlayerBar_root"] img[class*="cover" i]');
    return img ? img.src : '';
  };
  // цвет обложки делаем заметным, но не кислотным: насыщенность не ниже 35%, яркость 45-60%
  const tame = ([r, g, b]) => {
    r /= 255; g /= 255; b /= 255;
    const max = Math.max(r, g, b), min = Math.min(r, g, b), d = max - min;
    let h = 0, s = 0, l = (max + min) / 2;
    if (d) {
      s = d / (1 - Math.abs(2 * l - 1));
      h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
      h *= 60; if (h < 0) h += 360;
    }
    if (s > 0.08) s = Math.max(s, 0.35);              // почти серые обложки оставляем серыми
    l = Math.min(0.6, Math.max(0.45, l));
    const c = (1 - Math.abs(2 * l - 1)) * s, x = c * (1 - Math.abs((h / 60) % 2 - 1)), m = l - c / 2;
    const [R, G, B] = h < 60 ? [c, x, 0] : h < 120 ? [x, c, 0] : h < 180 ? [0, c, x] : h < 240 ? [0, x, c] : h < 300 ? [x, 0, c] : [c, 0, x];
    return `rgb(${Math.round((R + m) * 255)}, ${Math.round((G + m) * 255)}, ${Math.round((B + m) * 255)})`;
  };
  let lastCover = '';
  const updateTint = async () => {
    if (!bg || !bg.settings.tint) return;
    const url = coverUrl();
    if (!url || url === lastCover) return;
    lastCover = url;
    try {
      const { rgb } = await api('/color?url=' + encodeURIComponent(url.replace(/\/\d+x\d+$/, '/50x50')));
      if (rgb && url === lastCover) html.style.setProperty('--ymbg-tint-c', tame(rgb));
    } catch {}
  };

  // Фон «Обложка трека»: новую обложку сначала загружаем, потом плавно проявляем поверх старой
  let lastBgCover = '', coverLayer = 0;
  const updateCoverBg = () => {
    const c = document.getElementById('ymbg-cover');
    if (!c || c.hidden) return;
    const url = coverUrl().replace(/\/\d+x\d+$/, '/200x200');
    if (!url || url === lastBgCover) return;
    lastBgCover = url;
    const img = new Image();
    img.onload = () => {
      if (url !== lastBgCover) return;
      const layers = c.querySelectorAll('i');
      coverLayer = 1 - coverLayer;
      layers[coverLayer].style.backgroundImage = `url("${url}")`;
      layers[coverLayer].classList.add('on');
      layers[1 - coverLayer].classList.remove('on');
    };
    img.src = url;
  };

  // Пульсация и визуализатор: анализатор звука подключает ранний скрипт (window.__ymTap)
  // к копии звука плеера - сам звук он не меняет.
  let pulse = 0, shown = 0, prevT = 0, slow = 0, fxRaf = 0, lastFrame = 0, freq = null, bars = null, vizBox = 0, vizColor = '255,255,255';
  const setPulse = (x) => {
    for (const id of ['ymbg-video', 'ymbg-image', 'ymbg-cover']) document.getElementById(id)?.style.setProperty('--ymbg-pulse', x.toFixed(3));
  };
  // где рисовать спектр: над нижним плеером, а если его нет - по низу окна
  const placeViz = (cv) => {
    const bar = document.querySelector('[class*="PlayerBarDesktopWithBackgroundProgressBar_root"]');
    const r = bar && bar.getBoundingClientRect();
    const box = r && r.width ? { l: r.left + 16, w: r.width - 32, b: innerHeight - r.top + 2 } : { l: 0, w: innerWidth, b: 0 };
    const dpr = devicePixelRatio || 1;
    Object.assign(cv.style, { left: box.l + 'px', width: box.w + 'px', bottom: box.b + 'px' });
    const W = Math.round(box.w * dpr), H = Math.round(34 * dpr);
    if (cv.width !== W || cv.height !== H) { cv.width = W; cv.height = H; }
    // цвет столбиков: светлый оттенок обложки, если включена подсветка
    const t = html.hasAttribute('data-tint') && getComputedStyle(html).getPropertyValue('--ymbg-tint-c').match(/\d+(\.\d+)?/g);
    vizColor = t && t.length >= 3 ? t.slice(0, 3).map(x => Math.round((+x + 255 * 2) / 3)).join(',') : '255,255,255';
  };
  const drawViz = (cv, a, active) => {
    const dpr = devicePixelRatio || 1;
    const W = cv.width, H = cv.height, n = Math.max(16, Math.min(96, Math.floor(W / (10 * dpr))));
    if (!bars || bars.length !== n) bars = new Float32Array(n);
    if (active) {
      // полосы на логарифмической шкале 40 Гц - 12 кГц, как слышит ухо
      const hz = a.context.sampleRate / a.fftSize;
      for (let k = 0; k < n; k++) {
        const f0 = 40 * Math.pow(300, k / n), f1 = 40 * Math.pow(300, (k + 1) / n);
        const i0 = Math.max(1, Math.floor(f0 / hz)), i1 = Math.max(i0 + 1, Math.ceil(f1 / hz));
        let m = 0; for (let i = i0; i < i1 && i < freq.length; i++) m = Math.max(m, freq[i]);
        const v = Math.pow(m / 255, 1.6) * (0.75 + 0.5 * k / n);   // высоким частотам чуть помогаем
        bars[k] = Math.max(Math.min(1, v), bars[k] * 0.86);
      }
    } else for (let k = 0; k < n; k++) bars[k] *= 0.86;
    const g = cv.getContext('2d');
    g.clearRect(0, 0, W, H);
    const step = W / n, bw = Math.max(2, step * 0.55), r = Math.min(bw / 2, 3 * dpr);
    const grad = g.createLinearGradient(0, H, 0, 0);
    grad.addColorStop(0, `rgba(${vizColor},.75)`); grad.addColorStop(1, `rgba(${vizColor},.25)`);
    g.fillStyle = grad;
    let any = false;
    for (let k = 0; k < n; k++) {
      const h = bars[k] * H; if (h < 1) continue; any = true;
      g.beginPath(); g.roundRect((k + 0.5) * step - bw / 2, H - h, bw, h, [r, r, 0, 0]); g.fill();
    }
    return any;
  };
  const fxLoop = (t) => {
    fxRaf = 0;
    const s = bg && bg.settings;
    if (!s || (!s.pulse && !s.viz)) { setPulse(0); return; }
    fxRaf = requestAnimationFrame(fxLoop);
    // Пульсация на экране догоняет рассчитанную плавно, каждый кадр: вспышка нарастает
    // примерно за 0,06-0,1 с, а не скачком. Пока тихо, ничего не обновляется.
    const dt = Math.min(100, t - (prevT || t)); prevT = t;
    if (s.pulse && Math.abs(pulse - shown) > 0.002) {
      const k = 1 - Math.exp(-dt / (pulse > shown ? 60 : 160));
      shown += (pulse - shown) * k;
      setPulse(shown);
    } else if (s.pulse && shown && pulse < 0.002) { shown = 0; setPulse(0); }
    if (t - lastFrame < 33) return;                     // анализ звука: ~30 раз в секунду хватает
    lastFrame = t;
    const a = window.__ymTap && window.__ymTap.analyser;
    const playing = navigator.mediaSession && navigator.mediaSession.playbackState === 'playing';
    const active = !!a && playing;
    if (active) {
      if (!freq || freq.length !== a.frequencyBinCount) freq = new Uint8Array(a.frequencyBinCount);
      a.getByteFrequencyData(freq);
    }
    if (s.pulse) {
      if (!active) pulse *= 0.9;
      else {
        // басы: примерно 40-250 Гц
        const hz = a.context.sampleRate / a.fftSize;
        const from = Math.max(1, Math.floor(40 / hz)), to = Math.max(from + 1, Math.ceil(250 / hz));
        let e = 0; for (let i = from; i < to; i++) e += freq[i]; e /= (to - from) * 255;
        slow = slow * 0.95 + e * 0.05;                      // средний уровень за ~1 с
        const beat = Math.min(1, Math.max(0, (e - slow) * 4.2)); // всплеск над средним = удар
        pulse = Math.max(beat, pulse * 0.93);               // гаснет примерно за полсекунды
      }
    } else if (pulse || shown) { pulse = 0; shown = 0; setPulse(0); }
    const cv = document.getElementById('ymbg-viz');
    if (cv && s.viz) {
      if (t - vizBox > 500) { vizBox = t; placeViz(cv); }
      const any = drawViz(cv, a, active);
      cv.hidden = !any && !active;
    }
  };

  // ===================== эффекты вокруг текста песни =====================
  // Холст лежит в колонке текста под строками. Варианты (настройка lyefx):
  //   sparks - искры в цвет обложки поднимаются от текущей строки, на ударах больше и ярче;
  //   bokeh  - крупные размытые огни медленно плавают за текстом, на ударах чуть вспыхивают;
  //   flash  - при смене строки световая волна от неё и разлетающиеся пылинки, между строками тихо;
  //   halo   - мягкое свечение за текущей строкой: дышит с громкостью, на ударах разгорается и расплывается;
  //   fog    - медленные клубы тумана цвета обложки плывут за текстом вверх, на ударах чуть гуще.
  // Отдельно от них переключатель lypunch: текст текущей строки чуть «подпрыгивает» на басах.
  // Работает, только пока открыт экран «Текст», окно не свёрнуто и трек играет;
  // не больше 80 частиц и 30 кадров в секунду.
  const SP_MAX = 80;
  let spCv = null, spCtx = null, spRaf = 0, spLast = 0, spParts = [], spWaves = [], spSprite = null, spDisc = null,
      spColor = '', spLine = null, spSlow = 0, spFreq = null, spColorAt = 0, spAcc = 0,
      spE = 0, spHalo = null, spHaloA = 0, spBloom = 0, spLvl = 0, spLoudMax = 0.05,
      spFog = [], spFogTex = null, spKick = 0, spPunchEl = null, spPunchV = -1, spMasked = false;
  const spMode = () => (bg && bg.settings && bg.settings.lyefx) || 'none';
  const spPunchOn = () => !!(bg && bg.settings && bg.settings.lypunch);
  const spHost = () => document.querySelector('[class*="FullscreenPlayerDesktopContent_additionalContent"]');
  // заготовки, рисуются один раз на цвет: искра (яркий центр) и огонёк боке (мягкий диск)
  const spMakeSprite = (rgb) => {
    const c = document.createElement('canvas'); c.width = c.height = 32;
    const g = c.getContext('2d'), gr = g.createRadialGradient(16, 16, 0, 16, 16, 16);
    gr.addColorStop(0, 'rgba(255,255,255,1)');
    gr.addColorStop(0.18, `rgba(${rgb},0.95)`);
    gr.addColorStop(0.45, `rgba(${rgb},0.28)`);
    gr.addColorStop(1, `rgba(${rgb},0)`);
    g.fillStyle = gr; g.fillRect(0, 0, 32, 32);
    return c;
  };
  const spMakeDisc = (rgb) => {
    const c = document.createElement('canvas'); c.width = c.height = 128;
    const g = c.getContext('2d'), gr = g.createRadialGradient(64, 64, 0, 64, 64, 64);
    gr.addColorStop(0, `rgba(${rgb},0.55)`);
    gr.addColorStop(0.62, `rgba(${rgb},0.42)`);
    gr.addColorStop(0.8, `rgba(${rgb},0.18)`);
    gr.addColorStop(1, `rgba(${rgb},0)`);
    g.fillStyle = gr; g.fillRect(0, 0, 128, 128);
    return c;
  };
  // полосы тумана: вытянутая дымка из 30 слабых пятен внахлёст, три разных формы;
  // всё внутри текстуры 512x256, поэтому края не обрезаны
  const spMakeFog = (rgb) => [0, 1, 2].map(() => {
    const c = document.createElement('canvas'); c.width = 512; c.height = 256;
    const g = c.getContext('2d');
    for (let i = 0; i < 30; i++) {
      const u = Math.random() * 2 - 1, rr = 50 + Math.random() * 35;
      const x = 256 + u * 150, y = 128 + (Math.random() * 2 - 1) * 35 * (1 - Math.abs(u) * 0.6);
      const gr = g.createRadialGradient(x, y, 0, x, y, rr);
      gr.addColorStop(0, `rgba(${rgb},0.09)`); gr.addColorStop(1, `rgba(${rgb},0)`);
      g.fillStyle = gr; g.fillRect(0, 0, 512, 256);
    }
    return c;
  });
  // туман почти бесцветный: цвет обложки на 80% приглушён к серому той же яркости
  // (иначе тёплые обложки дают розовую дымку)
  const spMuted = (rgb) => {
    const c = rgb.split(',').map(Number), l = c[0] * 0.299 + c[1] * 0.587 + c[2] * 0.114;
    return c.map(x => Math.round(x * 0.2 + l * 0.8)).join(',');
  };
  // цвет обложки (его считает само приложение), осветлённый, чтобы эффекты светились
  const spUpdateColor = (root) => {
    const v = getComputedStyle(root).getPropertyValue('--player-average-color-background').trim();
    const m = v.match(/[\d.]+/g);
    let rgb = '255,236,200';
    if (m && m.length >= 3) {
      const k = /color\(srgb/.test(v) ? 255 : 1;
      rgb = m.slice(0, 3).map(x => Math.round(Math.min(255, (+x * k) * 0.45 + 255 * 0.55))).join(',');
    }
    if (rgb !== spColor) { spColor = rgb; spSprite = spMakeSprite(rgb); spDisc = spMakeDisc(rgb); spFogTex = spMakeFog(spMuted(rgb)); }
  };
  const spPunchSet = (el) => {
    if (spPunchEl === el) return;
    if (spPunchEl) { spPunchEl.removeAttribute('data-ympunch'); spPunchEl.style.removeProperty('--ymbg-punch'); spPunchEl.style.removeProperty('--ymbg-po'); }
    spPunchEl = el; spPunchV = -1;
    if (el) {
      // увеличиваем от того края, к которому прижат текст, чтобы строка не ездила вбок
      const ta = getComputedStyle(el).textAlign;
      el.style.setProperty('--ymbg-po', /left|start/.test(ta) ? 'left center' : /right|end/.test(ta) ? 'right center' : 'center');
      el.setAttribute('data-ympunch', '');
    }
  };
  const spStop = () => {
    if (spRaf) cancelAnimationFrame(spRaf); spRaf = 0;
    spPunchSet(null); spFog = []; spKick = 0;
    spParts = []; spWaves = []; spHalo = null; spHaloA = 0; spBloom = 0; spLvl = 0; spLine = null;
    if (spCtx) { spCtx.setTransform(1, 0, 0, 1, 0, 0); spCtx.clearRect(0, 0, spCv.width, spCv.height); }
  };
  const rnd = (a, b) => a + Math.random() * (b - a);
  // искры от строки: обычные (медленно вверх) и всплеск (быстрее, во все стороны)
  const spEmit = (r, n, burst) => {
    for (let i = 0; i < n && spParts.length < SP_MAX; i++) {
      spParts.push({ k: 'spark', x: r.left + Math.random() * r.width, y: r.top + r.height * rnd(0.2, 1),
        vx: rnd(-0.5, 0.5) * (burst ? 60 : 14), vy: -(burst ? rnd(40, 110) : rnd(14, 44)),
        life: 0, max: rnd(1.4, 3.2), size: (burst ? 14 : 10) + Math.random() * 14, ph: Math.random() * 6.28 });
    }
  };
  // огни боке: по всей колонке, медленно, долго живут
  const spEmitBokeh = (w, h, n) => {
    for (let i = 0; i < n && spParts.length < 18; i++) {
      const ang = Math.random() * 6.28, sp = rnd(4, 14);
      spParts.push({ k: 'bokeh', x: rnd(0, w), y: rnd(0, h), vx: Math.cos(ang) * sp, vy: Math.sin(ang) * sp - 3,
        life: 0, max: rnd(7, 13), size: rnd(40, 130), ph: Math.random() * 6.28, a: rnd(0.35, 0.8) });
    }
  };
  // вспышка: волна света от строки + пылинки разлетаются в стороны
  const spEmitFlash = (r) => {
    spWaves.push({ x: r.left + r.width / 2, y: r.top + r.height / 2, w: r.width, h: r.height, life: 0, max: 0.9 });
    for (let i = 0; i < 26 && spParts.length < SP_MAX; i++) {
      const ang = Math.random() * 6.28, sp = rnd(60, 190);
      spParts.push({ k: 'dust', x: r.left + r.width / 2 + rnd(-0.45, 0.45) * r.width, y: r.top + r.height / 2 + rnd(-0.3, 0.3) * r.height,
        vx: Math.cos(ang) * sp, vy: Math.sin(ang) * sp * 0.6, life: 0, max: rnd(0.7, 1.4), size: rnd(8, 16), ph: 0 });
    }
  };
  const spFrame = (t) => {
    spRaf = 0;
    const playing = navigator.mediaSession && navigator.mediaSession.playbackState === 'playing';
    const host = spHost(), mode = spMode();
    if ((mode === 'none' && !spPunchOn()) || !host || document.hidden || !playing) return spStop();
    spRaf = requestAnimationFrame(spFrame);
    if (t - spLast < 33) return;
    const dt = Math.min(0.1, (t - (spLast || t)) / 1000); spLast = t;
    // холст: в колонке текста, под строками
    if (!spCv || !spCv.isConnected || spCv.parentElement !== host) {
      spCv = spCv || Object.assign(document.createElement('canvas'), { id: 'ymbg-sparks' });
      spCv.setAttribute('aria-hidden', 'true');
      host.prepend(spCv); spCtx = spCv.getContext('2d');
    }
    const hr = host.getBoundingClientRect(), dpr = devicePixelRatio || 1;
    const W = Math.round(hr.width * dpr), H = Math.round(hr.height * dpr);
    if (spCv.width !== W || spCv.height !== H) { spCv.width = W; spCv.height = H; }
    if (t - spColorAt > 1000 || !spSprite) { spColorAt = t; spUpdateColor(host.closest('[class*="FullscreenPlayerDesktop_root"]') || html); }
    // текущая строка (координаты внутри холста)
    const line = document.querySelector('[data-test-id="SYNC_LYRICS_LINE"].swiper-slide-active');
    const txt = line && (line.firstElementChild || line);
    let r = null;
    if (txt) {
      const q = txt.getBoundingClientRect();
      const w = Math.min(q.width, hr.width * 0.8);   // у строки ширина колонки, текст по центру
      r = { left: q.left - hr.left + (q.width - w) / 2, top: q.top - hr.top, width: w, height: q.height };
    }
    // удар: басы над средним уровнем (как у пульсации фона)
    let beat = 0;
    const a = window.__ymTap && window.__ymTap.analyser;
    if (a) {
      if (!spFreq || spFreq.length !== a.frequencyBinCount) spFreq = new Uint8Array(a.frequencyBinCount);
      a.getByteFrequencyData(spFreq);
      const hz = a.context.sampleRate / a.fftSize;
      const from = Math.max(1, Math.floor(40 / hz)), to = Math.max(from + 1, Math.ceil(250 / hz));
      let e = 0; for (let i = from; i < to; i++) e += spFreq[i]; e /= (to - from) * 255;
      spSlow = spSlow * 0.95 + e * 0.05;
      beat = Math.min(1, Math.max(0, (e - spSlow) * 4.5));
      // общая громкость 40 Гц - 4 кГц, относительно недавнего максимума (тихие треки тоже видно)
      const top = Math.min(spFreq.length, Math.ceil(4000 / hz));
      let l = 0; for (let i = from; i < top; i++) l += spFreq[i]; l /= (top - from) * 255;
      spLoudMax = Math.max(0.05, l, spLoudMax * 0.997);
      spE = l / spLoudMax;
    }
    spLvl += (spE - spLvl) * (1 - Math.exp(-dt / 0.15));                         // плавный уровень
    spBloom = Math.max(beat, spBloom * Math.exp(-dt / 0.45));                   // удар разгорается и медленно гаснет
    // «удар в такт»: резкий толчок на басу и быстрый возврат (~0,2 с); слабый фон баса не считаем
    spKick = Math.max(Math.max(0, (beat - 0.15) / 0.85), spKick * Math.exp(-dt / 0.11));
    const pel = spPunchOn() && txt ? txt : null;
    spPunchSet(pel);
    if (pel) {
      const v = Math.round((1 + 0.045 * Math.pow(spKick, 1.4)) * 1000) / 1000;
      if (v !== spPunchV) { spPunchV = v; pel.style.setProperty('--ymbg-punch', v); }
    }
    // другой режим выбрали на ходу - старые частицы убираем
    const kind = { sparks: 'spark', bokeh: 'bokeh', flash: 'dust' }[mode];
    spParts = spParts.filter(p => p.k === kind);
    if (mode !== 'fog') spFog = [];
    // у тумана клубы крупные: края холста растворяем, иначе их срезает граница колонки
    if ((mode === 'fog') !== spMasked) {
      spMasked = mode === 'fog';
      spCv.style.webkitMaskImage = spMasked
        ? 'linear-gradient(to right, transparent, rgba(0,0,0,.25) 12%, rgba(0,0,0,.7) 26%, #000 40%, #000 82%, transparent), '
          + 'linear-gradient(to bottom, transparent, #000 18%, #000 80%, transparent)' : '';
      spCv.style.webkitMaskComposite = spMasked ? 'source-in' : '';
    }
    if (mode !== 'flash') spWaves = [];
    const changed = r && line !== spLine;
    if (r) spLine = line;
    if (mode === 'sparks' && r) {
      if (changed) spEmit(r, 14, true);                                         // новая строка - всплеск
      spAcc += dt * (8 + beat * 45);                                           // фон 8 искр/с, на ударе больше
      const n = Math.floor(spAcc); spAcc -= n;
      spEmit(r, n, false);
    } else if (mode === 'bokeh') {
      spEmitBokeh(hr.width, hr.height, spParts.length < 14 ? 1 : 0);
    } else if (mode === 'flash' && changed) {
      spEmitFlash(r);
    }
    // движение и отрисовка
    const g = spCtx;
    g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, W, H);
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.globalCompositeOperation = 'lighter';
    // волны вспышки: светлый эллипс от строки расширяется и гаснет
    spWaves = spWaves.filter(w => {
      w.life += dt; if (w.life >= w.max) return false;
      const k = w.life / w.max, ease = 1 - Math.pow(1 - k, 3);
      const room = Math.max(10, Math.min(w.x, W / dpr - w.x) - 2);    // до края холста
      const rx = Math.min(w.w * (0.55 + ease * 0.9), room), ry = w.h * (0.9 + ease * 2.2);
      g.save(); g.translate(w.x, w.y); g.scale(1, ry / rx);
      const gr = g.createRadialGradient(0, 0, 0, 0, 0, rx);
      gr.addColorStop(0, `rgba(${spColor},${0.32 * (1 - k)})`);
      gr.addColorStop(0.7, `rgba(${spColor},${0.12 * (1 - k)})`);
      gr.addColorStop(1, `rgba(${spColor},0)`);
      g.fillStyle = gr; g.beginPath(); g.arc(0, 0, rx, 0, 6.2832); g.fill(); g.restore();
      return true;
    });
    // туман: 8-12 крупных клубов медленно поднимаются, поворачиваются, появляются и тают
    if (mode === 'fog' && spFogTex) {
      const w = hr.width, h = hr.height;
      const puff = (life0) => {
        const max = rnd(14, 22);
        const y = r && Math.random() < 0.6 ? r.top + r.height / 2 + rnd(-120, 220) : rnd(0.35, 1.05) * h;
        spFog.push({ x: rnd(0.05, 0.95) * w, y, vx: rnd(-8, 8), vy: -rnd(5, 14), rot: rnd(-0.25, 0.25), vr: rnd(-0.03, 0.03),
          size: rnd(520, 900), life: life0 ? rnd(0, max * 0.6) : 0, max, a: rnd(0.4, 1), tex: Math.floor(Math.random() * 3) });
      };
      if (!spFog.length) for (let i = 0; i < 6; i++) puff(true);              // сразу есть туман, а не через 10 с
      if (spFog.length < 9 && Math.random() < dt * 0.8) puff(false);
      g.globalCompositeOperation = 'source-over';                               // дым не высветляется до белого
      spFog = spFog.filter(f => {
        f.life += dt; if (f.life >= f.max) return false;
        f.x += f.vx * dt; f.y += f.vy * dt * (1 + spBloom * 0.8); f.rot += f.vr * dt;
        const k = f.life / f.max, fade = k < 0.2 ? k / 0.2 : k > 0.65 ? (1 - k) / 0.35 : 1;
        g.globalAlpha = Math.min(1, fade * f.a * (0.32 + spLvl * 0.12 + spBloom * 0.22));
        g.save(); g.translate(f.x, f.y); g.rotate(f.rot);
        g.drawImage(spFogTex[f.tex], -f.size / 2, -f.size / 4, f.size, f.size / 2);
        g.restore();
        return true;
      });
      g.globalAlpha = 1; g.globalCompositeOperation = 'lighter';
    }
    // ореол: мягкое пятно света за строкой; при смене строки плавно переезжает к новой
    if (mode === 'halo') {
      if (r) {
        const tx = { x: r.left + r.width / 2, y: r.top + r.height / 2, w: r.width, h: r.height };
        if (!spHalo) spHalo = tx;
        const f = 1 - Math.exp(-dt / 0.3);
        for (const k in tx) spHalo[k] += (tx[k] - spHalo[k]) * f;
      }
      spHaloA += ((r ? 1 : 0) - spHaloA) * (1 - Math.exp(-dt / 0.4));
      if (spHalo && spHaloA > 0.01) {
        const c = spHalo, room = Math.max(10, Math.min(c.x, W / dpr - c.x));
        const blob = (rx, ry, al) => {
          rx = Math.min(rx, room); if (al <= 0.003) return;
          g.save(); g.translate(c.x, c.y); g.scale(1, ry / rx);
          const gr = g.createRadialGradient(0, 0, 0, 0, 0, rx);
          gr.addColorStop(0, `rgba(${spColor},${al})`);
          gr.addColorStop(0.45, `rgba(${spColor},${al * 0.55})`);
          gr.addColorStop(1, `rgba(${spColor},0)`);
          g.fillStyle = gr; g.beginPath(); g.arc(0, 0, rx, 0, 6.2832); g.fill(); g.restore();
        };
        const sw = 1 + spBloom * 0.22;                                          // на ударе расплывается шире
        blob(c.w * 0.85 * sw, c.h * 2.8 * sw, spHaloA * (0.05 + spLvl * 0.05 + spBloom * 0.07));   // широкий слабый
        blob(c.w * 0.58 * sw, c.h * 1.25 * sw, spHaloA * (0.08 + spLvl * 0.08 + spBloom * 0.14));  // ядро за текстом
      }
    }
    const boost = 0.75 + beat * 0.6;
    spParts = spParts.filter(p => {
      p.life += dt; if (p.life >= p.max) return false;
      const k = p.life / p.max;
      let alpha, sz, img = spSprite;
      if (p.k === 'bokeh') {
        p.ph += dt * 0.8;
        p.x += (p.vx + Math.sin(p.ph) * 3) * dt; p.y += p.vy * dt;
        const fade = k < 0.25 ? k / 0.25 : k > 0.7 ? 1 - (k - 0.7) / 0.3 : 1;
        const edge = Math.min(1, Math.max(0, Math.min(p.x, W / dpr - p.x, p.y, H / dpr - p.y) / (p.size / 2)));
        alpha = fade * edge * p.a * (0.55 + beat * 0.45); sz = p.size * (1 + beat * 0.06); img = spDisc;
      } else if (p.k === 'dust') {
        p.x += p.vx * dt; p.y += p.vy * dt; p.vx *= 0.92; p.vy = p.vy * 0.92 + 18 * dt;
        alpha = (1 - k) * 0.95; sz = p.size * (1 - k * 0.5);
      } else {
        p.ph += dt * 3;
        p.x += (p.vx + Math.sin(p.ph) * 10) * dt; p.y += p.vy * dt;
        p.vx *= 0.98; p.vy *= 0.995;
        const fade = k < 0.15 ? k / 0.15 : 1 - (k - 0.15) / 0.85;
        alpha = fade * boost; sz = p.size * (1 - k * 0.4);
      }
      if (p.k !== 'bokeh') alpha *= Math.min(1, Math.max(0, Math.min(p.x, W / dpr - p.x) / 30));
      g.globalAlpha = Math.max(0, Math.min(1, alpha));
      g.drawImage(img, p.x - sz / 2, p.y - sz / 2, sz, sz);
      return true;
    });
    g.globalAlpha = 1;
  };
  // раз в полсекунды проверяем, не пора ли включить эффект (экран «Текст» открыли, трек пошёл)
  setInterval(() => {
    if (spRaf) return;
    if ((spMode() !== 'none' || spPunchOn()) && !document.hidden && spHost() && navigator.mediaSession && navigator.mediaSession.playbackState === 'playing') {
      spLast = 0; spRaf = requestAnimationFrame(spFrame);
    }
  }, 500);

  // включить/выключить эффекты по настройкам
  const applyEffects = () => {
    const s = bg && bg.settings;
    html.toggleAttribute('data-noblur', !!(s && s.noblur));
    html.toggleAttribute('data-imgfade', !!(s && s.imgfade));
    if (window.__ymTap && window.__ymTap.setAudio) {
      window.__ymTap.setAudio({ karaoke: !!(s && s.karaoke), d8: !!(s && s.sound8d), night: !!(s && s.night), fade: !!(s && s.fadepause) });
    }
    if (s && s.imgfade) markLoaded();
    html.setAttribute('data-lyfx', (s && s.lyfx) || 'smooth');
    if (s && s.tint) { html.setAttribute('data-tint', ''); lastCover = ''; updateTint(); }
    else html.removeAttribute('data-tint');
    const cv = document.getElementById('ymbg-viz');
    if (cv && !(s && s.viz)) cv.hidden = true;
    if (s && (s.pulse || s.viz)) { if (!fxRaf) fxRaf = requestAnimationFrame(fxLoop); }
    else { if (fxRaf) cancelAnimationFrame(fxRaf); fxRaf = 0; }
    if (!(s && s.pulse)) { pulse = 0; shown = 0; setPulse(0); }
  };
  setInterval(() => { updateTint(); updateCoverBg(); }, 1000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) applyEffects(); });

  // ===================== анимации интерфейса =====================
  const uiOn = (k) => !!(bg && bg.settings && bg.settings[k]);
  const EASE = 'cubic-bezier(.22,.61,.36,1)';

  // --- плавная подгрузка обложек: картинка проявляется, когда загрузилась ---
  const COVER_IMG = 'img[class*="_cover"]';
  const showImg = (img) => {
    if (img.hasAttribute('data-ymld')) return;
    img.setAttribute('data-ymld', '');
    if (uiOn('imgfade') && !document.hidden) img.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 380, easing: 'ease-out' });
  };
  // load не всплывает, но ловится на погружении - один обработчик на весь документ
  const onImgDone = (e) => { const t = e.target; if (t.tagName === 'IMG' && t.matches(COVER_IMG)) showImg(t); };
  document.addEventListener('load', onImgDone, true);
  document.addEventListener('error', onImgDone, true);
  // страховка: уже загруженные (или пропущенные) картинки не должны остаться скрытыми
  function markLoaded() {
    // (селектор строкой: функцию может вызвать applyEffects раньше, чем объявлены константы ниже)
    for (const img of document.querySelectorAll('img[class*="_cover"]:not([data-ymld])')) if (img.complete) img.setAttribute('data-ymld', '');
  };
  setInterval(markLoaded, 1000);

  // --- плавная смена трека: старая обложка уезжает и растворяется, новая проявляется; название всплывает ---
  const COVER_ROOTS = '[class*="FullscreenPlayerDesktopPoster_root"], [class*="PlayerBarDesktopWithBackgroundProgressBar_coverContainer"]';
  const META_ROOTS = '[class*="FullscreenPlayerDesktopContent_info"], [class*="PlayerBarDesktopWithBackgroundProgressBar_description"]';
  const watched = new WeakSet();
  // положение картинки внутри контейнера без учёта трансформаций (наклона)
  const offsetIn = (el, root) => {
    let x = 0, y = 0, e = el;
    while (e && e !== root) { x += e.offsetLeft; y += e.offsetTop; e = e.offsetParent; }
    return e === root ? { x, y } : null;
  };
  const swapCover = (root, img, oldSrc) => {
    if (getComputedStyle(root).position === 'static') root.style.position = 'relative';
    if (root._ymGhost) root._ymGhost.remove();
    const at = offsetIn(img, root);
    if (!at || !img.offsetWidth) return;
    const ghost = document.createElement('img');
    ghost.src = oldSrc; ghost.alt = ''; ghost.setAttribute('aria-hidden', 'true');
    Object.assign(ghost.style, { position: 'absolute', left: at.x + 'px', top: at.y + 'px', width: img.offsetWidth + 'px', height: img.offsetHeight + 'px',
      objectFit: 'cover', borderRadius: getComputedStyle(img).borderRadius, pointerEvents: 'none', zIndex: 2, margin: 0 });
    img.after(ghost); root._ymGhost = ghost;
    img.style.opacity = '0';
    let done = false;
    const go = () => {
      if (done) return; done = true;
      img.style.opacity = '';
      img.animate([{ opacity: 0, transform: 'translateX(7%) scale(1.04)' }, { opacity: 1, transform: 'none' }], { duration: 520, easing: EASE });
      ghost.animate([{ opacity: 1, transform: 'none' }, { opacity: 0, transform: 'translateX(-7%) scale(.94)' }], { duration: 420, easing: EASE, fill: 'forwards' })
        .onfinish = () => { ghost.remove(); if (root._ymGhost === ghost) root._ymGhost = null; };
    };
    if (img.complete && img.naturalWidth) go();
    else { img.addEventListener('load', go, { once: true }); img.addEventListener('error', go, { once: true }); setTimeout(go, 1200); }
  };
  const watchCover = (root) => {
    const img0 = root.querySelector('img'); root._ymSrc = img0 ? img0.src : '';
    new MutationObserver(() => {
      const img = [...root.querySelectorAll('img')].find(i => i !== root._ymGhost);
      if (!img || !img.src || img.src === root._ymSrc) return;
      const old = root._ymSrc; root._ymSrc = img.src;
      if (old && uiOn('swap') && !document.hidden) swapCover(root, img, old);
    }).observe(root, { subtree: true, childList: true, attributes: true, attributeFilter: ['src'] });
  };
  const watchMeta = (root) => {
    root._ymText = root.textContent;
    new MutationObserver(() => {
      const t = root.textContent;
      if (t === root._ymText) return;
      root._ymText = t;
      if (!uiOn('swap') || document.hidden) return;
      const el = root.querySelector('[class*="Meta_root"]') || root;
      if (el._ymAnim) el._ymAnim.cancel();
      el._ymAnim = el.animate([{ opacity: 0, transform: 'translateY(10px)', filter: 'blur(4px)' }, { opacity: 1, transform: 'none', filter: 'blur(0)' }],
        { duration: 480, easing: EASE });
    }).observe(root, { subtree: true, childList: true, characterData: true });
  };
  setInterval(() => {
    for (const r of document.querySelectorAll(COVER_ROOTS)) if (!watched.has(r)) { watched.add(r); watchCover(r); }
    for (const r of document.querySelectorAll(META_ROOTS)) if (!watched.has(r)) { watched.add(r); watchMeta(r); }
  }, 1000);

  // --- 3D-наклон обложки в полноэкранном плеере: под курсором край «продавливается», по обложке скользит блик ---
  let tlEl = null, tlRaf = 0, tlLast = 0, tlX = 0, tlY = 0, tlIn = false;
  const tl = { x: 0, y: 0, h: 0 };
  const tlRoot = () => (tlEl && tlEl.isConnected ? tlEl : (tlEl = document.querySelector('[class*="FullscreenPlayerDesktopPoster_root"]')));
  const tlReset = (el) => {
    el.style.removeProperty('transform'); el.style.removeProperty('will-change'); el.removeAttribute('data-ymtilt');
    for (const v of ['--ymbg-gx', '--ymbg-gy', '--ymbg-gh', '--ymbg-gr', '--ymbg-gi']) el.style.removeProperty(v);
  };
  const tlFrame = (t) => {
    tlRaf = 0;
    const el = tlRoot();
    if (!el) return;
    const img = el.querySelector('img') || el;
    const r = img.getBoundingClientRect();
    tlIn = uiOn('tilt') && !document.hidden && tlX >= r.left && tlX <= r.right && tlY >= r.top && tlY <= r.bottom;
    const tx = tlIn ? Math.max(-1, Math.min(1, (tlX - (r.left + r.width / 2)) / (r.width / 2))) : 0;
    const ty = tlIn ? Math.max(-1, Math.min(1, (tlY - (r.top + r.height / 2)) / (r.height / 2))) : 0;
    const dt = Math.min(0.1, (t - (tlLast || t)) / 1000); tlLast = t;
    const f = 1 - Math.exp(-dt / 0.12);
    tl.x += (tx - tl.x) * f; tl.y += (ty - tl.y) * f; tl.h += ((tlIn ? 1 : 0) - tl.h) * f;
    const settled = Math.abs(tx - tl.x) + Math.abs(ty - tl.y) + Math.abs((tlIn ? 1 : 0) - tl.h) < 0.004;
    if (!tlIn && settled) { tl.x = tl.y = tl.h = 0; tlLast = 0; tlReset(el); return; }
    if (!el.hasAttribute('data-ymtilt')) {
      if (getComputedStyle(el).position === 'static') el.style.position = 'relative';
      const at = offsetIn(img, el) || { x: 0, y: 0 };
      el.style.setProperty('--ymbg-gi', `${at.y}px ${el.offsetWidth - at.x - img.offsetWidth}px ${el.offsetHeight - at.y - img.offsetHeight}px ${at.x}px`);
      el.style.setProperty('--ymbg-gr', getComputedStyle(img).borderRadius);
      el.style.willChange = 'transform';
      el.setAttribute('data-ymtilt', '');
    }
    el.style.transform = `perspective(1000px) rotateX(${(-tl.y * 8).toFixed(2)}deg) rotateY(${(tl.x * 8).toFixed(2)}deg) scale(${(1 + tl.h * 0.03).toFixed(4)})`;
    el.style.setProperty('--ymbg-gx', (50 + tl.x * 45).toFixed(1) + '%');
    el.style.setProperty('--ymbg-gy', (50 + tl.y * 45).toFixed(1) + '%');
    el.style.setProperty('--ymbg-gh', tl.h.toFixed(3));
    if (!settled || tlIn) tlRaf = requestAnimationFrame(tlFrame);
  };
  // --- анимация лайка: сердечко пружинит, вокруг разлетаются искры цвета обложки ---
  const accentRgb = () => {
    const m = getComputedStyle(html).getPropertyValue('--ymbg-tint-c').match(/[\d.]+/g);
    let c = m && m.length >= 3 && (m[3] === undefined || +m[3] > 0.05) ? m.slice(0, 3).map(Number) : [255, 92, 122];
    return c.map(x => Math.round(x * 0.6 + 255 * 0.4)).join(',');          // светлее, чтобы искры светились
  };
  document.addEventListener('click', (e) => {
    const b = e.target.closest && e.target.closest('[data-test-id="LIKE_BUTTON"]');
    if (!b || !uiOn('likefx') || b.getAttribute('aria-pressed') === 'true') return;   // лайк снимают - без салюта
    const r = b.getBoundingClientRect(), c = accentRgb();
    (b.querySelector('svg') || b).animate([
      { transform: 'scale(1)' }, { transform: 'scale(1.45)', offset: 0.3 }, { transform: 'scale(.88)', offset: 0.6 },
      { transform: 'scale(1.06)', offset: 0.8 }, { transform: 'scale(1)' }], { duration: 650, easing: 'ease-out' });
    const box = document.createElement('div');
    box.style.cssText = `position:fixed;left:${r.left + r.width / 2}px;top:${r.top + r.height / 2}px;width:0;height:0;pointer-events:none;z-index:2147483646`;
    const ring = document.createElement('i');
    ring.style.cssText = `position:absolute;left:-13px;top:-13px;width:26px;height:26px;border-radius:50%;border:2px solid rgba(${c},.9)`;
    box.append(ring);
    ring.animate([{ transform: 'scale(.4)', opacity: 1 }, { transform: 'scale(2.3)', opacity: 0 }], { duration: 520, easing: 'ease-out', fill: 'forwards' });
    for (let i = 0; i < 14; i++) {
      const d = document.createElement('i'), a = i / 14 * 6.283 + Math.random() * 0.35, dist = 22 + Math.random() * 24, sz = 3 + Math.random() * 4;
      d.style.cssText = `position:absolute;left:${-sz / 2}px;top:${-sz / 2}px;width:${sz}px;height:${sz}px;border-radius:50%;background:rgb(${c});box-shadow:0 0 6px rgba(${c},.9)`;
      box.append(d);
      d.animate([{ transform: 'translate(0,0) scale(1)', opacity: 1 }, { transform: `translate(${Math.cos(a) * dist}px,${Math.sin(a) * dist}px) scale(.3)`, opacity: 0 }],
        { duration: 600 + Math.random() * 250, easing: 'cubic-bezier(.15,.7,.3,1)', fill: 'forwards' });
    }
    document.body.append(box);
    setTimeout(() => box.remove(), 1000);
  }, true);   // на погружении: состояние кнопки читаем до того, как приложение его переключит

  // --- подсветка стекла под курсором ---
  // Пятно лежит в слое фона (под приложением), стекло его размывает - получается свет за матовым стеклом.
  // Обрезано по границам стеклянного элемента под курсором, поэтому на открытом фоне его не видно.
  const GLASS_SEL = '[data-glass], [data-lg2], [class*="Tab_root"], [class*="VibeResetButton_button"], [class*="VibePlayerbarTimecodeContent_center"], '
    + '[class*="PlayerBarDesktopWithBackgroundProgressBar_root"], [class*="VibePlayerBar_root"], main header[class*="_header"], '
    + '[role="menu"], [role="listbox"], #ymbg-panel';
  let spot = null, spotRaf = 0, spotX = -1, spotY = -1, spotOn = false;
  const spotFrame = () => {
    spotRaf = 0;
    const hit = uiOn('spot') && !document.hidden && !html.hasAttribute('data-ymfs-open') && spotX >= 0 ? document.elementFromPoint(spotX, spotY) : null;
    const el = hit && hit.closest(GLASS_SEL);
    if (!el) { if (spotOn) { spot.style.opacity = '0'; spotOn = false; } return; }
    if (!spot || !spot.isConnected) {
      spot = document.createElement('div'); spot.id = 'ymbg-spot'; spot.setAttribute('aria-hidden', 'true');
      spot.append(document.createElement('i'));
      document.body.append(spot);      // в конце body: поверх видео фона (тоже z-index -1), но под приложением
    }
    const r = el.getBoundingClientRect();
    spot.style.clipPath = `inset(${r.top}px ${innerWidth - r.right}px ${innerHeight - r.bottom}px ${r.left}px round ${getComputedStyle(el).borderRadius})`;
    spot.firstChild.style.transform = `translate(${spotX - 210}px, ${spotY - 210}px)`;
    if (!spotOn) { spot.style.opacity = '1'; spotOn = true; }
  };
  const spotKick = () => { if (!spotRaf && (spotOn || uiOn('spot'))) spotRaf = requestAnimationFrame(spotFrame); };
  document.addEventListener('scroll', spotKick, { passive: true, capture: true });
  document.addEventListener('pointerleave', () => { spotX = -1; spotKick(); });

  // --- карточка строки: правый клик по строке текста -> картинка в буфер обмена ---
  // (обычный клик оставляем приложению: он перематывает песню на эту строку)
  const toast = (text, x, y) => {
    const t = document.createElement('div'); t.className = 'ymbg-toast'; t.textContent = text;
    document.body.append(t);
    t.style.left = Math.max(8, Math.min(innerWidth - t.offsetWidth - 8, x - t.offsetWidth / 2)) + 'px';
    t.style.top = Math.max(8, y - t.offsetHeight - 14) + 'px';
    t.animate([{ opacity: 0, transform: 'translateY(6px)' }, { opacity: 1, transform: 'none' }], { duration: 220, easing: EASE });
    setTimeout(() => t.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 300, fill: 'forwards' }).onfinish = () => t.remove(), 2000);
  };
  const loadBitmap = async (url) => {
    const r = await fetch(url);                 // через fetch картинка не «пачкает» холст (можно копировать)
    if (!r.ok) throw new Error('обложка не загрузилась');
    return createImageBitmap(await r.blob());
  };
  const wrapText = (g, text, maxW) => {
    const words = text.split(/\s+/), lines = [];
    let cur = '';
    for (const w of words) {
      const t = cur ? cur + ' ' + w : w;
      if (g.measureText(t).width <= maxW || !cur) cur = t; else { lines.push(cur); cur = w; }
    }
    if (cur) lines.push(cur);
    return lines;
  };
  const ellipsize = (g, text, maxW) => {
    if (g.measureText(text).width <= maxW) return text;
    while (text && g.measureText(text + '…').width > maxW) text = text.slice(0, -1);
    return text + '…';
  };
  const makeCard = async (line) => {
    const text = line.textContent.replace(/\s+/g, ' ').trim();
    if (!text) return;
    const md = navigator.mediaSession && navigator.mediaSession.metadata;
    const title = (md && md.title) || '', artist = (md && md.artist) || '';
    let art = md && md.artwork && md.artwork.length ? md.artwork[md.artwork.length - 1].src : '';
    if (!art) { const im = document.querySelector('[class*="FullscreenPlayerDesktopPoster_root"] img'); art = im ? im.src : ''; }
    art = art.replace(/\/\d+x\d+$/, '/600x600');
    const fam = getComputedStyle(line.firstElementChild || line).fontFamily || 'sans-serif';
    await document.fonts.ready;
    const W = 1080, H = 1350, P = 90;
    const cv = document.createElement('canvas'); cv.width = W; cv.height = H;
    const g = cv.getContext('2d');
    let bmp = null;
    try { bmp = art ? await loadBitmap(art) : null; } catch {}
    // фон: та же обложка, сильно размытая и затемнённая
    g.fillStyle = '#1a1a1e'; g.fillRect(0, 0, W, H);
    if (bmp) {
      g.save(); g.filter = 'blur(60px) brightness(.62) saturate(1.35)';
      g.drawImage(bmp, (W - H) / 2 - 120, -120, H + 240, H + 240); g.restore();
    }
    const sh = g.createLinearGradient(0, 0, 0, H);
    sh.addColorStop(0, 'rgba(0,0,0,.05)'); sh.addColorStop(0.55, 'rgba(0,0,0,.15)'); sh.addColorStop(1, 'rgba(0,0,0,.55)');
    g.fillStyle = sh; g.fillRect(0, 0, W, H);
    // большая кавычка
    g.fillStyle = 'rgba(255,255,255,.16)'; g.font = `700 300px ${fam}`; g.textBaseline = 'alphabetic';
    g.fillText('\u201C', P - 14, 330);
    // строка: подбираем размер, чтобы влезла не больше чем в 7 строк
    let size = 84, lines;
    for (;; size -= 4) {
      g.font = `700 ${size}px ${fam}`;
      lines = wrapText(g, text, W - P * 2);
      if (lines.length <= 7 || size <= 44) break;
    }
    const lh = Math.round(size * 1.18), top = 300 + Math.max(0, (700 - lines.length * lh) / 2);
    g.fillStyle = '#fff'; g.shadowColor = 'rgba(0,0,0,.35)'; g.shadowBlur = 24; g.textBaseline = 'top';
    lines.forEach((l, i) => g.fillText(l, P, top + i * lh));
    g.shadowBlur = 0;
    // внизу: обложка, название, исполнитель
    const cs = 200, cy = H - P - cs;
    if (bmp) {
      g.save(); g.shadowColor = 'rgba(0,0,0,.45)'; g.shadowBlur = 30; g.shadowOffsetY = 10;
      g.beginPath(); g.roundRect(P, cy, cs, cs, 22); g.fillStyle = '#000'; g.fill(); g.restore();
      g.save(); g.beginPath(); g.roundRect(P, cy, cs, cs, 22); g.clip(); g.drawImage(bmp, P, cy, cs, cs); g.restore();
    }
    const tx = bmp ? P + cs + 36 : P, tw = W - tx - P;
    g.textBaseline = 'alphabetic';
    g.fillStyle = '#fff'; g.font = `700 50px ${fam}`; g.fillText(ellipsize(g, title, tw), tx, cy + 92);
    g.fillStyle = 'rgba(255,255,255,.7)'; g.font = `500 40px ${fam}`; g.fillText(ellipsize(g, artist, tw), tx, cy + 152);
    const blob = await new Promise(res => cv.toBlob(res, 'image/png'));
    await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
    return blob;
  };
  document.addEventListener('contextmenu', (e) => {
    const line = e.target.closest && e.target.closest('[data-test-id="SYNC_LYRICS_LINE"]');
    if (!line || !uiOn('lycard')) return;
    e.preventDefault();
    const x = e.clientX, y = e.clientY;
    (line.firstElementChild || line).animate([{ opacity: 1 }, { opacity: 0.45 }, { opacity: 1 }], { duration: 400 });
    makeCard(line).then(b => b && toast('Карточка скопирована - вставь через Ctrl+V', x, y))
      .catch(() => toast('Не получилось скопировать карточку', x, y));
  }, true);
  window.__ymCard = makeCard;   // для проверки

  // --- заставка: пару минут без мыши и клавиатуры, пока играет музыка ---
  const IDLE_MS = 120000;
  let idleAt = Date.now(), ss = null, ssTimer = 0, ssKey = '', ssLine = null, ssLyr = { key: '', lines: null };
  const isPlaying = () => !!navigator.mediaSession && navigator.mediaSession.playbackState === 'playing';
  const curMeta = () => {
    const m = navigator.mediaSession && navigator.mediaSession.metadata;
    return { title: (m && m.title) || '', artist: (m && m.artist) || '' };
  };
  // ID трека: из ссылки на трек в плеере, а если её нет - из данных React
  const curTrackId = () => {
    const player = document.querySelector('[class*="PlayerBarDesktop"][class*="_root"], [class*="VibePlayerBar_root"]');
    if (!player) return '';
    const link = player.querySelector('a[href*="/track/"]');
    const mm = link && /\/track\/(\d+)/.exec(link.getAttribute('href'));
    if (mm) return mm[1];
    const k = Object.keys(player).find(x => x.startsWith('__reactFiber'));
    for (let f = k && player[k], d = 0; f && d < 30; d++, f = f.return) {
      const pr = f.memoizedProps;
      if (pr && pr.objectType === 'track' && pr.objectId) return String(pr.objectId);
    }
    return '';
  };
  // текст песни: тот, что виджет сохранил, когда в Музыке открывали «Текст»
  const loadLyrics = async (meta) => {
    const key = meta.artist + '|' + meta.title;
    if (ssLyr.key === key) return;
    ssLyr = { key, lines: null };
    try {
      const q = new URLSearchParams({ id: curTrackId(), key: key.toLowerCase() });
      const j = await (await fetch(bg.base + '/lyrics?' + q)).json();
      if (ssLyr.key === key) ssLyr.lines = j.lines;
    } catch {}
  };
  const lyricNow = () => {
    // открыт полноэкранный текст - берём строку прямо оттуда
    const act = document.querySelector('[data-test-id="SYNC_LYRICS_LINE"].swiper-slide-active');
    if (act) return act.textContent.replace(/\s+/g, ' ').trim();
    const lines = ssLyr.lines, el = window.__ymTap && window.__ymTap.playing;
    if (!lines || !el) return '';
    const pos = el.currentTime + 0.3;
    let i = -1;
    for (let lo = 0, hi = lines.length - 1; lo <= hi;) { const mid = (lo + hi) >> 1; if (lines[mid].t <= pos) { i = mid; lo = mid + 1; } else hi = mid - 1; }
    return i >= 0 ? lines[i].text : '';
  };
  const ssUpdate = () => {
    if (!ss) return;
    const now = new Date();
    ss.querySelector('.ss-clock').textContent = now.toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' });
    const meta = curMeta(), key = meta.artist + '|' + meta.title;
    if (key !== ssKey) {
      ssKey = key;
      ss.querySelector('.ss-title').textContent = meta.title;
      ss.querySelector('.ss-artist').textContent = meta.artist;
      const url = coverUrl().replace(/\/\d+x\d+$/, '/600x600');
      const img = ss.querySelector('.ss-cover');
      if (url && img.src !== url) {
        img.style.opacity = 0;
        const pre = new Image();
        pre.onload = () => { img.src = url; img.style.opacity = 1; ss && (ss.querySelector('.ss-bg').style.backgroundImage = `url("${url}")`); };
        pre.src = url;
      }
      loadLyrics(meta);
    }
    const line = lyricNow(), box = ss.querySelector('.ss-lyric');
    if (line !== ssLine) {
      ssLine = line;
      box.classList.add('out');
      setTimeout(() => { if (ss) { box.textContent = ssLine; box.classList.remove('out'); } }, 300);
    }
    const el = window.__ymTap && window.__ymTap.playing;
    if (el && el.duration) ss.querySelector('.ss-prog i').style.width = (el.currentTime / el.duration * 100).toFixed(2) + '%';
  };
  const ssShow = () => {
    ss = document.createElement('div');
    ss.id = 'ymbg-ss';
    ss.setAttribute('aria-hidden', 'true');
    ss.innerHTML = '<div class="ss-bg"></div><div class="ss-clock"></div><div class="ss-main"><img class="ss-cover" alt="">' +
      '<div><div class="ss-title"></div><div class="ss-artist"></div></div><div class="ss-lyric"></div></div><div class="ss-prog"><i></i></div>';
    ssKey = ''; ssLine = null;
    document.body.appendChild(ss);
    ssUpdate();
    requestAnimationFrame(() => requestAnimationFrame(() => ss && ss.classList.add('on')));
    ssTimer = setInterval(ssUpdate, 250);
  };
  const ssHide = () => {
    const el = ss;
    ss = null; clearInterval(ssTimer);
    el.classList.add('off');
    setTimeout(() => el.remove(), 500);
  };
  const ssWake = () => { idleAt = Date.now(); if (ss) ssHide(); };
  for (const ev of ['pointermove', 'pointerdown', 'keydown', 'wheel']) document.addEventListener(ev, ssWake, { capture: true, passive: true });
  setInterval(() => {
    if (ss) { if (!uiOn('idle')) ssHide(); return; }
    if (!uiOn('idle') || document.hidden || !isPlaying() || Date.now() - idleAt < IDLE_MS || panelOpen()) return;
    ssShow();
  }, 3000);
  window.__ymSaver = { show: () => { if (!ss) ssShow(); }, hide: () => ss && ssHide() };   // для проверки

  // --- статистика: считаем секунды, которые трек действительно играл (перемотка не считается) ---
  const localDay = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  let stBuf = new Map(), stCur = { key: '', sec: 0, counted: false }, stEl = null, stPos = 0, stT = 0;
  setInterval(() => {
    const el = uiOn('stats') && window.__ymTap && window.__ymTap.playing;
    const now = performance.now(), dt = (now - stT) / 1000;
    stT = now;
    if (!el) { stEl = null; return; }
    const meta = curMeta();
    if (!meta.title) return;
    const key = meta.artist + '|' + meta.title, pos = el.currentTime;
    const same = el === stEl;
    const dp = pos - stPos;
    stEl = el; stPos = pos;
    if (key !== stCur.key || (same && dp < -5 && pos < 5)) stCur = { key, sec: 0, counted: false };   // новый трек или повтор
    if (!same || dp <= 0 || Math.abs(dp - dt * (el.playbackRate || 1)) > 2) return;              // перемотка или пауза
    const day = localDay(), id = day + '|' + key;
    const b = stBuf.get(id) || { day, t: meta.title, a: meta.artist, sec: 0, n: 0 };
    stBuf.set(id, b);
    b.sec += dp; stCur.sec += dp;
    // прослушиванием считаем 30 секунд (у коротких треков - половину)
    if (!stCur.counted && stCur.sec >= Math.min(30, (el.duration || 60) / 2)) { stCur.counted = true; b.n++; }
  }, 1000);
  const stFlush = async () => {
    if (!stBuf.size || !bg) return;
    const items = [...stBuf.values()].map(x => ({ ...x, sec: Math.round(x.sec * 10) / 10 }));
    stBuf = new Map();
    try { await api('/stats', { items }); }
    catch {                                            // сервер недоступен - вернём в буфер
      for (const x of items) {
        const id = x.day + '|' + x.a + '|' + x.t, b = stBuf.get(id);
        if (b) { b.sec += x.sec; b.n += x.n; } else stBuf.set(id, x);
      }
    }
  };
  setInterval(stFlush, 30000);
  window.__ymStats = { flush: () => stFlush() };   // для проверки

  document.addEventListener('pointermove', (e) => {
    spotX = e.clientX; spotY = e.clientY; spotKick();
    tlX = e.clientX; tlY = e.clientY;
    if (!tlRaf && (tlIn || tl.h > 0 || uiOn('tilt')) && html.hasAttribute('data-ymfs-open')) tlRaf = requestAnimationFrame(tlFrame);
  }, { passive: true });

  const api = async (p, body) => {
    const r = await fetch(bg.base + p, body === undefined ? {} : {
      method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Ymbg-Token': bg.token }, body: JSON.stringify(body),
    });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    return r.json();
  };
  let saveTimer = 0;
  const saveSettings = () => {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => api('/settings', bg.settings).catch(() => {}), 300);
  };

  // ===================== меню выбора фона =====================
  const ICON = '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="5" width="18" height="14" rx="3"/>' +
    '<path d="M3 16l5-5 4 4 3-3 6 6"/><circle cx="16.5" cy="9.5" r="1.5"/></svg>';

  const ensureMenuButton = () => {
    if (!bg || !document.body) return;
    const bar = document.querySelector('[class*="TitleBar_root"]');
    const existing = document.getElementById('ymbg-btn');
    // плавающая кнопка появилась раньше заголовка окна - переносим её в заголовок
    if (existing && existing.dataset.floating && bar && bar.querySelector('button')) existing.remove();
    else if (existing) return;
    const b = document.createElement('button');
    b.id = 'ymbg-btn'; b.type = 'button';
    b.setAttribute('aria-label', 'Фон: видео и фото');
    b.title = 'Фон: видео и фото';
    b.setAttribute('aria-haspopup', 'dialog');
    b.setAttribute('aria-expanded', 'false');
    b.innerHTML = ICON;
    b.addEventListener('click', () => (panelOpen() ? closePanel() : openPanel()));
    const first = bar && bar.querySelector('button');
    if (first) {                                          // в заголовке окна, слева от «Свернуть»
      b.className = first.className;
      Object.assign(b.style, { display: 'grid', placeItems: 'center', webkitAppRegion: 'no-drag' });
      first.before(b);
    } else {                                              // заголовка нет (ещё не загрузился или Яндекс поменял вёрстку) - плавающая кнопка
      b.dataset.floating = '1';
      Object.assign(b.style, { position: 'fixed', top: '4px', right: '150px', zIndex: 10001, width: '36px', height: '26px',
        display: 'grid', placeItems: 'center', border: '0', borderRadius: '8px', background: 'rgba(255,255,255,.08)',
        cursor: 'pointer', webkitAppRegion: 'no-drag' });
      document.body.appendChild(b);
    }
    markUpdate();
  };

  // --- статистика в меню ---
  let statsPer = 'today', statsData = null;
  const dur = (sec) => {
    const m = Math.round(sec / 60);
    return m < 60 ? `${m} мин` : `${Math.floor(m / 60)} ч ${m % 60} мин`;
  };
  const plural = (n, one, few, many) => {
    const a = n % 10, b = n % 100;
    return `${n} ${a === 1 && b !== 11 ? one : a >= 2 && a <= 4 && (b < 12 || b > 14) ? few : many}`;
  };
  const renderStats = () => {
    const box = document.getElementById('ymbg-stats');
    if (!box) return;
    box.textContent = '';
    const add = (tag, text, cls) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; box.appendChild(e); return e; };
    if (!statsData) { add('p', 'Нет связи с ya-bg.js', 'ymbg-hint'); return; }
    const d = statsData[statsPer];
    if (!d || d.sec < 30) { add('p', statsPer === 'today' ? 'Сегодня ещё ничего не слушали' : 'За неделю пока пусто', 'ymbg-hint'); return; }
    const tot = add('div', dur(d.sec) + ' ', 'st-total');
    const sm = document.createElement('small');
    sm.textContent = '· ' + plural(d.plays, 'прослушивание', 'прослушивания', 'прослушиваний');
    tot.appendChild(sm);
    const list = (title, rows, fmt) => {
      if (!rows.length) return;
      add('b', title);
      const ol = add('ol');
      for (const r of rows) {
        const li = document.createElement('li');
        li.append(fmt[0](r));
        const sp = document.createElement('span'); sp.textContent = fmt[1](r); li.append(sp);
        ol.appendChild(li);
      }
    };
    list('Исполнители', d.artists, [r => r.name, r => ' - ' + dur(r.sec)]);
    list('Треки', d.tracks, [r => r.t, r => ` - ${r.a}${r.n > 1 ? ' · ×' + r.n : ''}`]);
  };
  const loadStats = async () => {
    await stFlush();
    try { statsData = await api('/stats?day=' + localDay()); } catch { statsData = null; }
    renderStats();
  };

  // --- обновления: ya-bg.js раз в 6 часов узнаёт у GitHub номер последней версии ---
  // (объявлена функцией: её вызывает ensureMenuButton)
  function markUpdate() {
    const u = bg && bg.update, av = !!(u && u.available && uiOn('updates'));
    const b = document.getElementById('ymbg-btn');
    if (b) b.toggleAttribute('data-update', av);
    const box = document.getElementById('ymbg-update');
    if (!box || box.dataset.busy) return;
    box.hidden = !av;
    if (!av) return;
    box.querySelector('.u-ver').textContent = u.latest;
    box.querySelector('.u-msg').textContent = u.canUpdate
      ? `Сейчас у вас ${u.current}. Обновление займёт пару минут.`
      : `Сейчас у вас ${u.current}. Скачайте новую версию на странице проекта.`;
    box.querySelector('[data-act="upd"]').hidden = !u.canUpdate;
  }
  const pollUpdate = () => { if (bg) api('/update').then(u => { bg.update = u; markUpdate(); }).catch(() => {}); };
  setTimeout(pollUpdate, 30000);
  setInterval(pollUpdate, 30 * 60 * 1000);

  const panelOpen = () => { const p = document.getElementById('ymbg-panel'); return !!p && !p.hidden; };
  const pct = x => Math.round(x * 100) + '%';

  // ползунки меню: [id, ключ настройки, min, max, step, как показывать]
  const SLIDERS = [
    ['ymbg-bright', 'brightness', 0.2, 1, 0.05, pct],
    ['ymbg-darken', 'darken', 0, 0.9, 0.05, pct],
    ['ymbg-glass', 'glass', 0, 0.3, 0.01, x => Math.round(x / 0.3 * 100) + '%'],
    ['ymbg-blur', 'blur', 0, 40, 1, x => Math.round(x) + ' px'],
    ['ymbg-panel-a', 'panel', 0, 0.85, 0.05, pct],
    ['ymbg-lylines', 'lylines', 1, 6, 1, x => (x >= 6 ? 'все' : String(Math.round(x)))],
  ];
  const SWITCHES = ['noblur', 'tint', 'pulse', 'viz', 'saver', 'lypunch', 'tilt', 'swap', 'imgfade', 'likefx', 'spot', 'idle',
    'karaoke', 'sound8d', 'night', 'fadepause', 'lycard', 'stats', 'updates'];
  // вид растворения текста песни: [значение, надпись, подсказка]
  const LYFX = [
    ['smooth', 'Плавно', 'Края текста растворяются'],
    ['soft', 'Мягко', 'Чётко видна только середина'],
    ['focus', 'Фокус', 'Текущая строка яркая, соседние размыты'],
    ['none', 'Без', 'Без растворения, видно больше строк'],
  ];
  const LYEFX = [
    ['none', 'Нет', 'Без эффекта'],
    ['sparks', 'Искры', 'Искры в цвет обложки поднимаются от строки, на ударах ярче'],
    ['bokeh', 'Боке', 'Размытые огни плавают за текстом, на ударах вспыхивают'],
    ['flash', 'Вспышка', 'Световая волна и пылинки при смене строки'],
    ['halo', 'Ореол', 'Мягкое свечение за строкой, на ударах разгорается'],
    ['fog', 'Туман', 'Клубы тумана в цвет обложки медленно плывут за текстом'],
  ];
  const SEG_DEFAULT = { lyfx: 'smooth', lyefx: 'none' };
  const seg = (key, items, labelId) => `<div class="ymbg-seg" role="radiogroup" aria-labelledby="${labelId}" style="grid-template-columns: repeat(${items.length > 4 ? 3 : items.length}, 1fr)">
        ${items.map(([v, label, hint]) => `<button type="button" role="radio" data-k="${key}" data-v="${v}" title="${hint}">${label}</button>`).join('')}
      </div>`;
  const syncLyfx = (p) => p.querySelectorAll('.ymbg-seg button').forEach(b =>
    b.setAttribute('aria-checked', String(b.dataset.v === (bg.settings[b.dataset.k] || SEG_DEFAULT[b.dataset.k]))));
  const slider = (id, label) => `<label>${label} <output id="${id}-out"></output><input type="range" id="${id}"></label>`;
  const toggle = (key, label, hint) =>
    `<label class="ymbg-switch"><span>${label}<small>${hint}</small></span><input type="checkbox" role="switch" id="ymbg-${key}"></label>`;

  const buildPanel = () => {
    const p = document.createElement('div');
    p.id = 'ymbg-panel'; p.hidden = true;
    p.setAttribute('role', 'dialog');
    p.setAttribute('aria-label', 'Фон Яндекс Музыки');
    p.innerHTML = `
      <div class="ymbg-head"><h2>Фон</h2><button type="button" class="ymbg-close" aria-label="Закрыть">×</button></div>
      <div class="ymbg-update" id="ymbg-update" role="status" hidden>
        <b>Доступна версия <span class="u-ver"></span></b>
        <small class="u-msg"></small>
        <div class="ymbg-actions"><button type="button" data-act="upd">Обновить</button><button type="button" data-act="news">Что нового</button></div>
      </div>
      <div class="ymbg-grid" role="group" aria-label="Видео и фото"></div>
      <div class="ymbg-actions">
        <button type="button" data-act="add">Добавить файл…</button>
        <button type="button" data-act="folder">Открыть папку</button>
      </div>
      <p class="ymbg-hint" id="ymbg-status">Перетащите видео или фото на это меню - оно скопируется в папку фонов.</p>
      <input type="file" id="ymbg-file" accept="video/mp4,video/webm,.m4v,image/*" multiple hidden>
      ${slider('ymbg-bright', 'Яркость фона')}
      ${slider('ymbg-darken', 'Затемнение')}
      <h3>Стекло</h3>
      ${slider('ymbg-glass', 'Яркость стекла')}
      ${toggle('noblur', 'Без размытия', 'Убирает всё размытие под стеклом и меню')}
      ${slider('ymbg-blur', 'Размытие под стеклом')}
      ${slider('ymbg-panel-a', 'Затемнение панелей')}
      <h3>Эффекты</h3>
      ${toggle('tint', 'Цвет обложки', 'Лёгкий оттенок на стекле плеера и панелей')}
      ${toggle('pulse', 'Пульсация в такт', 'Фон чуть вспыхивает на ударных')}
      ${toggle('viz', 'Визуализатор', 'Полоска спектра над плеером')}
      ${toggle('saver', 'Экономия на батарее', 'Видео на паузе, когда ноутбук не на зарядке')}
      <h3>Анимации</h3>
      ${toggle('tilt', '3D-наклон обложки', 'В полноэкранном плеере обложка наклоняется за курсором, по ней скользит блик')}
      ${toggle('swap', 'Плавная смена трека', 'Обложка и название перетекают при переключении')}
      ${toggle('imgfade', 'Плавная подгрузка обложек', 'Картинки в списках мягко проявляются')}
      ${toggle('likefx', 'Анимация лайка', 'Сердечко пружинит, вокруг разлетаются искры')}
      ${toggle('spot', 'Подсветка стекла', 'За курсором по стеклянным панелям движется пятно света')}
      ${toggle('idle', 'Заставка', 'Через 2 минуты без мыши: большая обложка, строка текста и часы')}
      <h3>Звук</h3>
      ${toggle('fadepause', 'Плавная пауза', 'Звук затухает при паузе и плавно возвращается')}
      ${toggle('night', 'Ночной режим', 'Тихие места громче, громкие тише')}
      ${toggle('sound8d', '8D-звук', 'Звук медленно кружит вокруг головы. Только в наушниках')}
      ${toggle('karaoke', 'Караоке', 'Приглушает голос в центре стерео, остаётся минус. На моно-треках почти тишина')}
      <h3 id="ymbg-lyfx-h">Текст песни</h3>
      ${seg('lyfx', LYFX, 'ymbg-lyfx-h')}
      ${slider('ymbg-lylines', 'Строк вокруг текущей')}
      <span class="ymbg-sub" id="ymbg-lyefx-h">Эффект</span>
      ${seg('lyefx', LYEFX, 'ymbg-lyefx-h')}
      ${toggle('lypunch', 'Удар в такт', 'Текущая строка чуть подпрыгивает на басах')}
      ${toggle('lycard', 'Карточка строки', 'Правый клик по строке - картинка со строкой и обложкой в буфер обмена')}
      <h3>Статистика</h3>
      ${toggle('stats', 'Считать прослушивания', 'Хранится только на этом компьютере')}
      <div class="ymbg-tabs" role="tablist" aria-label="Период">
        <button type="button" role="tab" data-per="today" aria-selected="true">Сегодня</button>
        <button type="button" role="tab" data-per="week" aria-selected="false">7 дней</button>
      </div>
      <div id="ymbg-stats" role="tabpanel"><p class="ymbg-hint">Загрузка…</p></div>
      <h3>Обновления</h3>
      ${toggle('updates', 'Проверять обновления', 'Раз в 6 часов узнаёт у GitHub номер последней версии')}
      <h3>Обратная связь</h3>
      <div class="ymbg-actions">
        <button type="button" data-act="bug">Сообщить об ошибке</button>
        <button type="button" data-act="idea">Предложить идею</button>
      </div>
      <p class="ymbg-hint">Откроется форма на GitHub (нужен аккаунт). Версии мода, Музыки и Windows уже будут заполнены.</p>`;
    p.querySelector('.ymbg-close').onclick = () => closePanel();
    for (const kind of ['bug', 'idea']) p.querySelector(`[data-act="${kind}"]`).onclick = () => api('/report', { kind }).catch(() => {});
    const ub = p.querySelector('#ymbg-update');
    ub.querySelector('[data-act="news"]').onclick = () => api('/open-repo', {}).catch(() => {});
    ub.querySelector('[data-act="upd"]').onclick = async (e) => {
      const btn = e.currentTarget, msg = ub.querySelector('.u-msg');
      ub.dataset.busy = '1'; btn.disabled = true; btn.textContent = 'Обновляю…';
      msg.textContent = 'Скачиваю новую версию и ставлю зависимости, это может занять пару минут.';
      try {
        const r = await api('/update', {});
        msg.textContent = r.ok ? 'Готово! Закройте Яндекс Музыку и откройте её ярлыком снова.' : 'Не получилось: ' + (r.log || 'неизвестная ошибка');
        btn.hidden = !!r.ok;
      } catch (err) { msg.textContent = 'Не получилось: ' + err.message; delete ub.dataset.busy; }
      btn.disabled = false; btn.textContent = 'Обновить';
    };
    p.querySelectorAll('.ymbg-tabs button').forEach(b => b.addEventListener('click', () => {
      statsPer = b.dataset.per;
      p.querySelectorAll('.ymbg-tabs button').forEach(x => x.setAttribute('aria-selected', String(x === b)));
      renderStats();
    }));
    p.querySelector('[data-act="folder"]').onclick = () => api('/open-folder', {}).catch(() => {});
    const file = p.querySelector('#ymbg-file');
    p.querySelector('[data-act="add"]').onclick = () => file.click();
    file.addEventListener('change', () => { uploadFiles([...file.files]); file.value = ''; });
    for (const [id, key, min, max, step, fmt] of SLIDERS) {
      const input = p.querySelector('#' + id);
      Object.assign(input, { min, max, step });
      input.addEventListener('input', () => {
        bg.settings[key] = Number(input.value);
        p.querySelector('#' + id + '-out').textContent = fmt(bg.settings[key]);
        applyBg();
        saveSettings();
      });
    }
    p.querySelectorAll('.ymbg-seg button').forEach(b => b.addEventListener('click', () => {
      bg.settings[b.dataset.k] = b.dataset.v;
      syncLyfx(p);
      applyEffects();
      saveSettings();
    }));
    for (const key of SWITCHES) {
      p.querySelector('#ymbg-' + key).addEventListener('change', e => {
        bg.settings[key] = e.target.checked;
        if (key === 'updates') markUpdate();
        applyEffects();
        ensureBg();
        saveSettings();
      });
    }
    // перетаскивание файлов на меню
    let depth = 0;
    p.addEventListener('dragenter', e => { if (e.dataTransfer.types.includes('Files')) { e.preventDefault(); depth++; p.classList.add('ymbg-drop'); } });
    p.addEventListener('dragover', e => { if (e.dataTransfer.types.includes('Files')) { e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; } });
    p.addEventListener('dragleave', () => { if (--depth <= 0) { depth = 0; p.classList.remove('ymbg-drop'); } });
    p.addEventListener('drop', e => {
      e.preventDefault(); depth = 0; p.classList.remove('ymbg-drop');
      uploadFiles([...e.dataTransfer.files]);
    });
    p.addEventListener('keydown', e => { if (e.key === 'Escape') { e.stopPropagation(); closePanel(); } });
    document.body.appendChild(p);
    return p;
  };

  // Копирование файлов в папку фонов через локальный сервер. Последний добавленный сразу выбирается.
  const uploadFiles = async (files) => {
    const status = document.getElementById('ymbg-status');
    const ok = files.filter(f => /\.(mp4|m4v|webm|jpe?g|png|webp|gif|avif)$/i.test(f.name));
    if (!ok.length) { status.textContent = 'Подходят только видео (mp4, webm) и фото (jpg, png, webp, gif).'; return; }
    let last = '';
    for (const [n, f] of ok.entries()) {
      status.textContent = `Копирую ${f.name}${ok.length > 1 ? ` (${n + 1} из ${ok.length})` : ''}…`;
      try {
        const r = await fetch(bg.base + '/upload?name=' + encodeURIComponent(f.name), {
          method: 'POST', headers: { 'X-Ymbg-Token': bg.token, 'Content-Type': 'application/octet-stream' }, body: f,
        });
        const j = await r.json();
        if (!r.ok) throw new Error(j.error || 'HTTP ' + r.status);
        last = j.name;
      } catch (e) { status.textContent = `Не удалось скопировать ${f.name}: ${e.message}`; return; }
    }
    status.textContent = ok.length > 1 ? `Добавлено файлов: ${ok.length}` : `Добавлено: ${last}`;
    bg.settings.bg = last;
    applyBg();
    saveSettings();
    await fillGrid();
  };

  const fillGrid = async () => {
    const p = document.getElementById('ymbg-panel');
    const grid = p.querySelector('.ymbg-grid');
    grid.innerHTML = '<p class="ymbg-hint">Загрузка…</p>';
    let data;
    try { data = await api('/list'); } catch { grid.innerHTML = '<p class="ymbg-hint">Нет связи с ya-bg.js. Перезапустите Музыку ярлыком.</p>'; return; }
    bg.crops = Object.fromEntries(data.items.filter(x => x.type === 'video').map(x => [x.name, x.crop]));
    grid.innerHTML = '';
    const add = (name, label, kind, thumb) => {
      const b = document.createElement('button');
      b.type = 'button'; b.className = 'ymbg-item' + (thumb ? '' : ' ymbg-none');
      b.setAttribute('aria-pressed', String((bg.settings.bg || '') === name));
      b.setAttribute('aria-label', (kind ? kind + ': ' : '') + label);
      if (thumb) b.style.backgroundImage = `url("${thumb}")`;
      b.innerHTML = (kind ? `<i>${kind}</i>` : '') + (thumb ? '<span></span>' : label);
      if (thumb) b.querySelector('span').textContent = label;
      b.onclick = () => {
        bg.settings.bg = name;
        grid.querySelectorAll('.ymbg-item').forEach(x => x.setAttribute('aria-pressed', String(x === b)));
        applyBg();
        saveSettings();
      };
      grid.appendChild(b);
    };
    add('', 'Стандартная картинка', '', '');
    add(COVER, 'Обложка трека', 'Авто', coverUrl().replace(/\/\d+x\d+$/, '/200x200'));
    data.items.forEach(x => add(x.name, x.name.replace(/\.[^.]+$/, ''), x.type === 'video' ? 'Видео' : 'Фото',
      `${bg.base}/thumb/${encodeURIComponent(x.name)}`));
  };

  const onOutside = e => {
    const p = document.getElementById('ymbg-panel');
    if (p && !p.contains(e.target) && !e.target.closest('#ymbg-btn')) closePanel();
  };
  const openPanel = async () => {
    const p = document.getElementById('ymbg-panel') || buildPanel();
    const s = bg.settings;
    for (const [id, key, , , , fmt] of SLIDERS) {
      p.querySelector('#' + id).value = s[key];
      p.querySelector('#' + id + '-out').textContent = fmt(s[key]);
    }
    for (const key of SWITCHES) p.querySelector('#ymbg-' + key).checked = !!s[key];
    syncLyfx(p);
    loadStats();
    markUpdate(); pollUpdate();
    p.hidden = false;
    document.getElementById('ymbg-btn')?.setAttribute('aria-expanded', 'true');
    document.addEventListener('pointerdown', onOutside, true);
    await fillGrid();
    (p.querySelector('.ymbg-item[aria-pressed="true"]') || p.querySelector('.ymbg-item'))?.focus();
  };
  const closePanel = () => {
    const p = document.getElementById('ymbg-panel');
    if (!p || p.hidden) return;
    p.hidden = true;
    document.removeEventListener('pointerdown', onOutside, true);
    const b = document.getElementById('ymbg-btn');
    if (b) { b.setAttribute('aria-expanded', 'false'); b.focus(); }
  };

  // ya-bg.js перезапустили: новый адрес сервера и токен
  window.__ymBg = {
    reconnect: (conf) => {
      const keep = bg && bg.settings;
      bg = conf;
      if (bg && keep && !bg.settings) bg.settings = keep;
      applyBg();
      applyEffects();
    },
  };
  if (!bg) html.setAttribute('data-nobg', '');
  applyEffects();

  // стекло на кнопки плеера (только внутри плеера, а не в списках треков)
  const markButtons = () => {
    // кнопка play/pause ищется по точному классу её svg
    document.querySelectorAll('svg[class*="BaseSonataControlsDesktop_pla"]').forEach(s => {
      const b = s.closest('button, [role="button"]');
      if (!b) return;
      b.setAttribute('data-lg2', '');
      b.setAttribute('data-play', '');
      b.removeAttribute('data-lg-sm');
    });

    let have = document.querySelectorAll('[data-lg2]').length;
    if (have >= MAX_GLASS) return;
    const todo = [];
    document.querySelectorAll(PLAYER_SEL).forEach(c => {
      c.querySelectorAll('button:not([data-lg2])').forEach(b => {             // сначала только читаем
        const r = b.getBoundingClientRect();
        if (r.width < 28 || r.width > 140 || Math.abs(r.width - r.height) > 10) return;
        if (!b.querySelector('svg') || b.querySelector('img')) return;
        todo.push([b, r.width]);
      });
    });
    todo.forEach(([b, w]) => {                                                // потом пишем
      if (have++ >= MAX_GLASS) return;
      b.removeAttribute('data-glass');
      b.setAttribute('data-lg2', '');
      if (w < 50) b.setAttribute('data-lg-sm', '');
    });
  };

  // бывшие жёлтые кнопки и серые чипы -> стекло
  const markGlass = () => {
    document.querySelectorAll(CANDIDATES).forEach(e => {
      if (e.hasAttribute('data-glass') || e.hasAttribute('data-lg2')) return;
      const bg = getComputedStyle(e).backgroundColor;
      if (PRIMARY.has(bg)) e.setAttribute('data-glass', 'accent');
      else if (OUTLINE.has(bg)) e.setAttribute('data-glass', '');
    });
  };

  // всплывашка «Доступна версия … Обновить» (контейнер тоста вокруг текста)
  const hideToasts = () => {
    document.querySelectorAll('[class*="NotificationUpdate_"]').forEach(n => {
      const t = n.closest('[class*="toast"], [class*="Toast"], [role="status"], [role="alert"], li');
      if (t) t.setAttribute('data-hide-toast', '');
    });
  };

  // крупные непрозрачные панели (центральная область страниц) -> полупрозрачные
  const markPanels = () => {
    document.querySelectorAll(PANEL_SEL).forEach(e => {
      if (panelsChecked.has(e) || e.hasAttribute('data-lg2')) return;
      const r = e.getBoundingClientRect();
      if (r.width === 0 || r.height === 0) return;
      panelsChecked.add(e);
      if (r.width < innerWidth * 0.4 || r.height < innerHeight * 0.5) return;
      if (getComputedStyle(e).backgroundColor !== 'rgba(0, 0, 0, 0)') e.setAttribute('data-panel', '');
    });
  };

  // реакция на изменения страницы (смена вкладки): не чаще раза в 150 мс
  let last = 0, timer = 0;
  // Метки вместо CSS :has() - тот заставлял браузер перепроверять стили всей страницы при любом изменении
  const markHas = () => {
    document.querySelectorAll('[role="dialog"], [data-floating-ui-portal] > *').forEach(e => {
      const fs = !!e.querySelector('[class*="FullscreenPlayer"], [class*="FullscreenVideoPlayer"]');
      if (fs !== e.hasAttribute('data-ymfs')) e.toggleAttribute('data-ymfs', fs);
    });
    const open = !!document.querySelector('[class*="FullscreenPlayerDesktop_root"][role="dialog"]');
    if (open !== html.hasAttribute('data-ymfs-open')) html.toggleAttribute('data-ymfs-open', open);
    document.querySelectorAll('[class*="WheelItem_title_accentColor"]').forEach(t =>
      t.closest('[class*="WheelItem_root"]:not([data-ymaccent])')?.setAttribute('data-ymaccent', ''));
    document.querySelectorAll('[class*="advDisclaimer"]').forEach(t =>
      t.closest('[class*="BarBelow_root"]:not([data-ymad])')?.setAttribute('data-ymad', ''));
  };
  // расстояние строк текста песни до текущей (для ползунка «Строк вокруг текущей»)
  const markLyrics = () => {
    const ls = document.querySelectorAll('[data-test-id="SYNC_LYRICS_LINE"]');
    if (!ls.length) return;
    let ai = -1;
    ls.forEach((l, i) => { if (l.classList.contains('swiper-slide-active')) ai = i; });
    if (ai < 0) return;
    ls.forEach((l, i) => { const d = String(Math.min(9, Math.abs(i - ai))); if (l.getAttribute('data-lyd') !== d) l.setAttribute('data-lyd', d); });
  };
  setInterval(markLyrics, 150);
  const run = () => { timer = 0; last = performance.now(); ensure(); markHas(); markButtons(); markGlass(); hideToasts(); };
  const schedule = () => {
    if (timer) return;
    const wait = Math.max(0, 150 - (performance.now() - last));
    timer = wait === 0 ? requestAnimationFrame(run) : setTimeout(run, wait);
  };
  const startObserver = () => {
    if (!document.body) return setTimeout(startObserver, 200);
    new MutationObserver(schedule).observe(document.body, { childList: true, subtree: true });
  };

  ensure();
  startObserver();
  setTimeout(() => { run(); markPanels(); }, 500);
  setInterval(() => { run(); markPanels(); }, 1000);
};

// ---------------------------------------------------------------
// Медиатека фона: папка MEDIA_DIR, настройки, превью и локальный сервер для страницы
// ---------------------------------------------------------------

const SETTINGS_FILE = path.join(__dirname, 'settings.json');
const THUMBS_DIR = path.join(MEDIA_DIR, '.thumbs');
const TYPES = {
  '.mp4': ['video', 'video/mp4'], '.m4v': ['video', 'video/mp4'], '.webm': ['video', 'video/webm'],
  '.jpg': ['image', 'image/jpeg'], '.jpeg': ['image', 'image/jpeg'], '.png': ['image', 'image/png'],
  '.webp': ['image', 'image/webp'], '.gif': ['image', 'image/gif'], '.avif': ['image', 'image/avif'],
};
const typeOf = name => TYPES[path.extname(name).toLowerCase()];

const LYFX_VALUES = ['smooth', 'soft', 'focus', 'none'];
const LYEFX_VALUES = ['none', 'sparks', 'bokeh', 'flash', 'halo', 'fog'];
const loadSettings = () => {
  let s = {};
  try { s = JSON.parse(fs.readFileSync(SETTINGS_FILE, 'utf8')); } catch {}
  return {
    bg: typeof s.bg === 'string' ? s.bg : DEFAULT_BG,
    brightness: Number.isFinite(s.brightness) ? s.brightness : BRIGHTNESS,
    darken: Number.isFinite(s.darken) ? s.darken : DARKEN,
    tint: typeof s.tint === 'boolean' ? s.tint : true,     // подсветка в цвет обложки
    pulse: typeof s.pulse === 'boolean' ? s.pulse : true,  // фон пульсирует в такт музыке
    viz: typeof s.viz === 'boolean' ? s.viz : true,        // полоска спектра над плеером
    saver: typeof s.saver === 'boolean' ? s.saver : true,  // пауза видео на батарее
    noblur: typeof s.noblur === 'boolean' ? s.noblur : false,  // убрать размытие
    lypunch: typeof s.lypunch === 'boolean' ? s.lypunch : false, // строка текста подпрыгивает в такт
    tilt: typeof s.tilt === 'boolean' ? s.tilt : true,          // 3D-наклон обложки за курсором
    swap: typeof s.swap === 'boolean' ? s.swap : true,          // плавная смена трека
    imgfade: typeof s.imgfade === 'boolean' ? s.imgfade : true, // плавная подгрузка обложек
    likefx: typeof s.likefx === 'boolean' ? s.likefx : true,    // анимация лайка
    spot: typeof s.spot === 'boolean' ? s.spot : true,          // подсветка стекла под курсором
    karaoke: typeof s.karaoke === 'boolean' ? s.karaoke : false, // приглушить вокал
    lycard: typeof s.lycard === 'boolean' ? s.lycard : true,    // карточка строки по правому клику
    idle: typeof s.idle === 'boolean' ? s.idle : true,          // заставка при простое
    fadepause: typeof s.fadepause === 'boolean' ? s.fadepause : true, // плавная пауза
    night: typeof s.night === 'boolean' ? s.night : false,      // ночной режим (компрессор)
    sound8d: typeof s.sound8d === 'boolean' ? s.sound8d : false, // 8D-звук
    stats: typeof s.stats === 'boolean' ? s.stats : true,       // статистика прослушиваний
    updates: typeof s.updates === 'boolean' ? s.updates : true, // проверять обновления на GitHub
    lyfx: LYFX_VALUES.includes(s.lyfx) ? s.lyfx : 'smooth',   // вид растворения текста песни
    lyefx: LYEFX_VALUES.includes(s.lyefx) ? s.lyefx : 'none', // эффект вокруг текста песни
    lylines: Number.isFinite(s.lylines) ? s.lylines : 6,      // строк вокруг текущей (6 = все)
    glass: Number.isFinite(s.glass) ? s.glass : GLASS_ALPHA,
    blur: Number.isFinite(s.blur) ? s.blur : GLASS_BLUR,
    panel: Number.isFinite(s.panel) ? s.panel : PANEL_ALPHA,
    crops: s.crops && typeof s.crops === 'object' ? s.crops : {},
  };
};
// то, что видит и меняет страница (без служебного crops)
const PUBLIC = ['bg', 'brightness', 'darken', 'tint', 'pulse', 'viz', 'saver', 'noblur', 'lypunch', 'tilt', 'swap', 'imgfade', 'likefx', 'spot', 'karaoke', 'lycard', 'idle', 'fadepause', 'night', 'sound8d', 'stats', 'updates', 'lyfx', 'lyefx', 'lylines', 'glass', 'blur', 'panel'];
const publicSettings = () => Object.fromEntries(PUBLIC.map(k => [k, settings[k]]));
const COVER_BG = '@cover';   // особый фон: обложка текущего трека
let settings = loadSettings();
const saveSettings = () => fs.writeFileSync(SETTINGS_FILE, JSON.stringify(settings, null, 2), 'utf8');

// ---------------------------------------------------------------
// Статистика прослушиваний: stats.json рядом со скриптом, никуда не отправляется.
// days["2026-12-07"] = { sec, tracks: { "исполнитель|название": [название, исполнитель, секунды, прослушивания] } }
// ---------------------------------------------------------------
const STATS_FILE = path.join(__dirname, 'stats.json');
let stats = null;
const loadStatsFile = () => {
  if (stats) return stats;
  try { stats = JSON.parse(fs.readFileSync(STATS_FILE, 'utf8')); } catch {}
  if (!stats || typeof stats.days !== 'object' || !stats.days) stats = { days: {} };
  return stats;
};
const addStats = (items) => {
  const st = loadStatsFile();
  for (const x of Array.isArray(items) ? items.slice(0, 500) : []) {
    if (!x || !/^\d{4}-\d\d-\d\d$/.test(x.day) || typeof x.t !== 'string' || typeof x.a !== 'string') continue;
    const sec = Number.isFinite(x.sec) ? Math.min(4000, Math.max(0, x.sec)) : 0;
    const n = Number.isInteger(x.n) ? Math.min(5, Math.max(0, x.n)) : 0;
    if (!sec && !n) continue;
    const t = x.t.slice(0, 300), a = x.a.slice(0, 300);
    const day = st.days[x.day] || (st.days[x.day] = { sec: 0, tracks: {} });
    const row = day.tracks[a + '|' + t] || (day.tracks[a + '|' + t] = [t, a, 0, 0]);
    row[2] = Math.round((row[2] + sec) * 10) / 10; row[3] += n;
    day.sec = Math.round((day.sec + sec) * 10) / 10;
  }
  // храним чуть больше года
  const keys = Object.keys(st.days).sort();
  for (const k of keys.slice(0, Math.max(0, keys.length - 400))) delete st.days[k];
  fs.writeFileSync(STATS_FILE, JSON.stringify(st), 'utf8');
};
const summary = (days) => {
  const tracks = new Map(), artists = new Map();
  let sec = 0, plays = 0;
  for (const d of days) {
    if (!d) continue;
    sec += d.sec;
    for (const [k, [t, a, s, n]] of Object.entries(d.tracks)) {
      const r = tracks.get(k) || { t, a, sec: 0, n: 0 };
      r.sec += s; r.n += n; plays += n; tracks.set(k, r);
      for (const name of a.split(/,\s*/).filter(Boolean)) artists.set(name, (artists.get(name) || 0) + s);
    }
  }
  const top = (arr) => arr.sort((x, y) => y.sec - x.sec).slice(0, 5);
  return {
    sec, plays,
    tracks: top([...tracks.values()]).map(r => ({ ...r, sec: Math.round(r.sec) })),
    artists: top([...artists].map(([name, s]) => ({ name, sec: Math.round(s) }))),
  };
};
const statsReport = (today) => {
  const st = loadStatsFile();
  const base = /^\d{4}-\d\d-\d\d$/.test(today) ? new Date(today + 'T12:00:00') : new Date();
  const week = [];
  for (let i = 0; i < 7; i++) {
    const d = new Date(base); d.setDate(d.getDate() - i);
    week.push(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`);
  }
  return { today: summary([st.days[week[0]]]), week: summary(week.map(k => st.days[k])) };
};

// Текст песни для заставки: LRC, который сохранил виджет (он ловит ответы, когда в Музыке открывают «Текст»)
const LYRICS_DIR = path.join(process.env.APPDATA || '', 'yamusic-widget', 'lyrics');
const parseLrc = (txt) => {
  const out = [];
  for (const line of String(txt).split(/\r?\n/)) {
    const stamps = [...line.matchAll(/\[(\d+):(\d+(?:[.,]\d+)?)\]/g)];
    if (!stamps.length) continue;
    const text = line.replace(/\[[^\]]*\]/g, '').trim();
    for (const m of stamps) out.push({ t: +m[1] * 60 + parseFloat(m[2].replace(',', '.')), text });
  }
  return out.sort((a, b) => a.t - b.t);
};
const findLyrics = (id, key) => {
  const read = (x) => { try { const l = parseLrc(fs.readFileSync(path.join(LYRICS_DIR, x + '.lrc'), 'utf8')); return l.length ? l : null; } catch { return null; } };
  let lines = /^\d+$/.test(id) ? read(id) : null;
  if (!lines && key) {
    try { const byTitle = JSON.parse(fs.readFileSync(path.join(LYRICS_DIR, 'titles.json'), 'utf8'))[key]; if (/^\d+$/.test(byTitle)) lines = read(byTitle); } catch {}
  }
  return lines;
};

// ---------------------------------------------------------------
// Обновления: раз в 6 часов (если включено в меню) читаем номер версии из package.json на GitHub.
// Больше ничего не отправляется. «Обновить» в меню запускает install.ps1 -Update: он есть
// только в установленной с GitHub копии, в папке разработки обновлять нечего.
// ---------------------------------------------------------------
const REPO = 'mine-vine/yandex-music-glass';
const REPO_URL = 'https://github.com/' + REPO;
const LOCAL_VERSION = (() => { try { return require('./package.json').version || '0.0.0'; } catch { return '0.0.0'; } })();
const INSTALLER = path.join(__dirname, 'install.ps1');
// открыть адрес в браузере по умолчанию (rundll32 надёжнее explorer.exe для длинных ссылок с параметрами)
const openUrl = (url) => require('child_process').spawn('rundll32.exe', ['url.dll,FileProtocolHandler', url], { detached: true, stdio: 'ignore' }).unref();
// Обратная связь: форма на GitHub с уже заполненными версиями. Личного там нет:
// версия мода, Яндекс Музыки, Windows и последняя запись health.log (какие элементы не нашлись).
const healthTail = () => {
  try {
    const t = fs.readFileSync(path.join(__dirname, 'health.log'), 'utf8').trim().split(/\r?\n/);
    let i = t.length - 1;
    while (i > 0 && !t[i].startsWith('[')) i--;
    return t.slice(i).join('\n').slice(0, 1500);
  } catch { return ''; }
};
const windowsName = () => {
  const r = require('os').release(), [maj, , build] = r.split('.').map(Number);
  return (maj === 10 && build >= 22000 ? 'Windows 11' : maj === 10 ? 'Windows 10' : 'Windows') + ` (${r})`;
};
const reportUrl = (kind) => {
  const h = healthTail(), m = /Яндекс Музыка ([\d.]+)/.exec(h);
  const q = kind === 'bug'
    ? { template: 'bug.yml', version: LOCAL_VERSION, music: m ? m[1] : '', windows: windowsName(), health: h }
    : { template: 'idea.yml', version: LOCAL_VERSION };
  return `${REPO_URL}/issues/new?${new URLSearchParams(q)}`;
};
const upd = { latest: '', checked: 0, busy: false, done: false };
const newer = (a, b) => {
  const x = String(a).split('.').map(Number), y = String(b).split('.').map(Number);
  for (let i = 0; i < 3; i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0);
  return false;
};
const checkUpdate = async () => {
  if (!settings.updates) return;
  try {
    const r = await fetch(`https://raw.githubusercontent.com/${REPO}/main/package.json`, { signal: AbortSignal.timeout(10000) });
    if (!r.ok) return;
    const v = (await r.json()).version;
    if (typeof v === 'string' && /^\d+\.\d+\.\d+$/.test(v)) { upd.latest = v; upd.checked = Date.now(); }
  } catch {}
};
const updateInfo = () => ({
  current: LOCAL_VERSION, latest: upd.latest, canUpdate: fs.existsSync(INSTALLER), busy: upd.busy,
  available: !upd.done && !!upd.latest && newer(upd.latest, LOCAL_VERSION),
});
const runUpdate = () => new Promise((resolve) => {
  upd.busy = true;
  let out = '';
  const add = d => { out = (out + d).slice(-4000); };
  const p = require('child_process').spawn('powershell.exe',
    ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', INSTALLER, '-Update'], { cwd: __dirname, windowsHide: true });
  const timer = setTimeout(() => p.kill(), 10 * 60 * 1000);
  p.stdout.on('data', add); p.stderr.on('data', add);
  p.on('error', e => add('\n' + e.message));
  p.on('close', code => {
    clearTimeout(timer);
    upd.busy = false;
    if (code === 0) upd.done = true;
    console.log('Обновление:', code === 0 ? 'готово' : 'ошибка', '\n' + out.trim());
    resolve({ ok: code === 0, log: out.trim().split(/\r?\n/).filter(Boolean).slice(-3).join(' ') });
  });
});
setTimeout(checkUpdate, 20000).unref();
setInterval(checkUpdate, 6 * 3600 * 1000).unref();

// ffmpeg нужен для превью видео и поиска вшитых чёрных полос. Без него меню тоже работает.
const findFfmpeg = () => {
  const { execFileSync } = require('child_process');
  try { execFileSync('ffmpeg', ['-version'], { stdio: 'ignore', windowsHide: true }); return 'ffmpeg'; } catch {}
  const root = path.join(process.env.LOCALAPPDATA || '', 'Microsoft', 'WinGet', 'Packages');
  try {
    for (const pkg of fs.readdirSync(root).filter(d => /ffmpeg/i.test(d))) {
      for (const sub of fs.readdirSync(path.join(root, pkg))) {
        const exe = path.join(root, pkg, sub, 'bin', 'ffmpeg.exe');
        if (fs.existsSync(exe)) return exe;
      }
    }
  } catch {}
  return '';
};
const FFMPEG = findFfmpeg();
const ffmpeg = (args) => new Promise(resolve =>
  require('child_process').execFile(FFMPEG, args, { windowsHide: true, maxBuffer: 16 * 1024 * 1024 },
    (err, stdout, stderr) => resolve({ err, out: String(stderr || '') })));

// Вшитые чёрные полосы (как у ролика 1920x808 внутри 1920x1080) -> обрезка через object-view-box
const detectCrop = async (file) => {
  if (!FFMPEG) return 'none';
  const { out } = await ffmpeg(['-hide_banner', '-ss', '2', '-i', file, '-t', '3', '-vf', 'cropdetect=limit=24:round=2', '-f', 'null', '-']);
  const crops = [...out.matchAll(/crop=(\d+):(\d+):(\d+):(\d+)/g)];
  const dims = /, (\d{2,5})x(\d{2,5})[, ]/.exec(out);
  if (!crops.length || !dims) return 'none';
  const [, w, h, x, y] = crops[crops.length - 1].map(Number);
  const W = +dims[1], H = +dims[2];
  const top = y, bottom = H - h - y, left = x, right = W - w - x;
  if (Math.max(top, bottom, left, right) < 8) return 'none';      // полос нет
  return `inset(${top}px ${right}px ${bottom}px ${left}px)`;
};

// Средний цвет обложки: ffmpeg сжимает картинку до 1x1 пикселя. Берём только обложки с серверов Яндекса.
const colorCache = new Map();
const coverColor = (url) => {
  if (colorCache.has(url)) return colorCache.get(url);
  const job = new Promise(resolve => {
    let u; try { u = new URL(url); } catch { return resolve(null); }
    if (!FFMPEG || u.protocol !== 'https:' || !/(^|\.)(yandex\.net|yandex\.ru|yastatic\.net)$/i.test(u.hostname)) return resolve(null);
    require('child_process').execFile(FFMPEG,
      ['-hide_banner', '-loglevel', 'error', '-i', url, '-frames:v', '1', '-vf', 'scale=1:1:flags=area', '-f', 'rawvideo', '-pix_fmt', 'rgb24', 'pipe:1'],
      { windowsHide: true, encoding: 'buffer', timeout: 15000 },
      (err, out) => resolve(!err && out && out.length >= 3 ? [out[0], out[1], out[2]] : null));
  });
  colorCache.set(url, job);
  if (colorCache.size > 200) colorCache.delete(colorCache.keys().next().value);
  return job;
};

// Превью: кадр из видео (или уменьшенное фото) в media\.thumbs
const makeThumb = async (name) => {
  const out = path.join(THUMBS_DIR, name + '.jpg');
  if (fs.existsSync(out) && fs.statSync(out).mtimeMs >= fs.statSync(path.join(MEDIA_DIR, name)).mtimeMs) return out;
  if (!FFMPEG) return '';
  fs.mkdirSync(THUMBS_DIR, { recursive: true });
  const isVideo = typeOf(name)[0] === 'video';
  await ffmpeg(['-hide_banner', '-y', ...(isVideo ? ['-ss', '1'] : []), '-i', path.join(MEDIA_DIR, name),
    '-frames:v', '1', '-vf', 'scale=360:-2', '-q:v', '4', out]);
  return fs.existsSync(out) ? out : '';
};

// Список фонов; для новых роликов один раз ищем чёрные полосы и запоминаем
const listMedia = async () => {
  let names = [];
  try { names = fs.readdirSync(MEDIA_DIR).filter(n => typeOf(n) && fs.statSync(path.join(MEDIA_DIR, n)).isFile()); } catch {}
  let changed = false;
  for (const n of names) {
    if (typeOf(n)[0] === 'video' && !(n in settings.crops)) {
      settings.crops[n] = await detectCrop(path.join(MEDIA_DIR, n));
      changed = true;
    }
  }
  if (changed) saveSettings();
  return names.sort((a, b) => a.localeCompare(b, 'ru')).map(n => ({ name: n, type: typeOf(n)[0], crop: settings.crops[n] || 'none' }));
};

// Отдать файл с поддержкой Range (нужно видео для перемотки и зацикливания)
const sendFile = (req, res, file, type, headers) => {
  const size = fs.statSync(file).size;
  const m = /bytes=(\d*)-(\d*)/.exec(req.headers.range || '');
  if (m) {
    const start = m[1] ? +m[1] : 0;
    const end = m[2] ? Math.min(+m[2], size - 1) : size - 1;
    res.writeHead(206, { ...headers, 'Content-Type': type, 'Accept-Ranges': 'bytes',
      'Content-Range': `bytes ${start}-${end}/${size}`, 'Content-Length': end - start + 1 });
    fs.createReadStream(file, { start, end }).pipe(res);
  } else {
    res.writeHead(200, { ...headers, 'Content-Type': type, 'Accept-Ranges': 'bytes', 'Content-Length': size });
    fs.createReadStream(file).pipe(res);
  }
};

// Локальный сервер только для 127.0.0.1. Изменять настройки можно только с секретным токеном,
// который знает страница Музыки (чтобы посторонний сайт в браузере не мог их менять).
const TOKEN = require('crypto').randomBytes(16).toString('hex');
const startMediaServer = () => new Promise((resolve) => {
  fs.mkdirSync(MEDIA_DIR, { recursive: true });
  const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'Content-Type, X-Ymbg-Token',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS', 'Cache-Control': 'no-store' };
  const json = (res, code, data) => { res.writeHead(code, { ...cors, 'Content-Type': 'application/json; charset=utf-8' }); res.end(JSON.stringify(data)); };
  // имя файла из адреса: только файлы, которые реально лежат в MEDIA_DIR (никаких ../)
  const mediaName = (raw) => {
    let n; try { n = decodeURIComponent(raw); } catch { return ''; }
    return n === path.basename(n) && typeOf(n) && fs.existsSync(path.join(MEDIA_DIR, n)) ? n : '';
  };

  const server = require('http').createServer(async (req, res) => {
    try {
      const url = new URL(req.url, 'http://127.0.0.1');
      if (req.method === 'OPTIONS') { res.writeHead(204, cors); return res.end(); }

      if (req.method === 'GET' && url.pathname === '/list') {
        return json(res, 200, { items: await listMedia(), settings: publicSettings() });
      }
      if (req.method === 'GET' && url.pathname === '/update') return json(res, 200, updateInfo());
      if (req.method === 'GET' && url.pathname === '/lyrics') {
        return json(res, 200, { lines: findLyrics(url.searchParams.get('id') || '', url.searchParams.get('key') || '') });
      }
      if (req.method === 'GET' && url.pathname === '/stats') {
        return json(res, 200, statsReport(url.searchParams.get('day') || ''));
      }
      if (req.method === 'GET' && url.pathname === '/color') {
        return json(res, 200, { rgb: await coverColor(url.searchParams.get('url') || '') });
      }
      if (req.method === 'GET' && url.pathname.startsWith('/media/')) {
        const n = mediaName(url.pathname.slice(7));
        if (!n) return json(res, 404, { error: 'нет такого файла' });
        return sendFile(req, res, path.join(MEDIA_DIR, n), typeOf(n)[1], cors);
      }
      if (req.method === 'GET' && url.pathname.startsWith('/thumb/')) {
        const n = mediaName(url.pathname.slice(7));
        const t = n && await makeThumb(n);
        if (t) return sendFile(req, res, t, 'image/jpeg', cors);
        if (n && typeOf(n)[0] === 'image') return sendFile(req, res, path.join(MEDIA_DIR, n), typeOf(n)[1], cors);
        return json(res, 404, { error: 'нет превью' });
      }

      if (req.method === 'POST') {
        if (req.headers['x-ymbg-token'] !== TOKEN) return json(res, 403, { error: 'нет доступа' });
        if (url.pathname === '/settings') {
          let body = '';
          for await (const chunk of req) { body += chunk; if (body.length > 10000) return json(res, 413, {}); }
          const s = JSON.parse(body || '{}');
          if (typeof s.bg === 'string' && (s.bg === '' || s.bg === COVER_BG || mediaName(encodeURIComponent(s.bg)))) settings.bg = s.bg;
          const num = (k, min, max) => { if (Number.isFinite(s[k])) settings[k] = Math.min(max, Math.max(min, s[k])); };
          num('brightness', 0.2, 1); num('darken', 0, 0.9);
          num('glass', 0, 0.3); num('blur', 0, 40); num('panel', 0, 0.85);
          num('lylines', 1, 6); settings.lylines = Math.round(settings.lylines);
          for (const k of ['tint', 'pulse', 'viz', 'saver', 'noblur', 'lypunch', 'tilt', 'swap', 'imgfade', 'likefx', 'spot', 'karaoke', 'lycard', 'idle', 'fadepause', 'night', 'sound8d', 'stats', 'updates']) if (typeof s[k] === 'boolean') settings[k] = s[k];
          if (LYFX_VALUES.includes(s.lyfx)) settings.lyfx = s.lyfx;
          if (LYEFX_VALUES.includes(s.lyefx)) settings.lyefx = s.lyefx;
          saveSettings();
          if (settings.updates && !upd.checked) checkUpdate();
          return json(res, 200, { ok: true });
        }
        if (url.pathname === '/upload') {
          // имя: только само имя файла, без запрещённых в Windows символов
          const raw = path.basename(String(url.searchParams.get('name') || '')).replace(/[<>:"/\\|?*\x00-\x1f]/g, '_').trim();
          if (!raw || raw.startsWith('.') || !typeOf(raw)) return json(res, 400, { error: 'неподходящий тип файла' });
          const ext = path.extname(raw), stem = raw.slice(0, -ext.length);
          let name = raw;
          for (let k = 2; fs.existsSync(path.join(MEDIA_DIR, name)); k++) name = `${stem} (${k})${ext}`;
          const tmp = path.join(MEDIA_DIR, '.upload-' + process.pid + '-' + Date.now());
          const LIMIT = 4 * 1024 ** 3;   // до 4 ГБ
          let size = 0;
          try {
            await new Promise((resolve, reject) => {
              const out = fs.createWriteStream(tmp);
              req.on('data', ch => { size += ch.length; if (size > LIMIT) { req.destroy(); reject(new Error('файл больше 4 ГБ')); } });
              req.on('error', reject); out.on('error', reject); out.on('finish', resolve);
              req.pipe(out);
            });
            if (!size) throw new Error('пустой файл');
            fs.renameSync(tmp, path.join(MEDIA_DIR, name));
          } catch (e) {
            fs.rmSync(tmp, { force: true });
            return json(res, 400, { error: e.message });
          }
          console.log('Добавлен фон:', name);
          return json(res, 200, { ok: true, name });
        }
        if (url.pathname === '/stats') {
          let body = '';
          for await (const chunk of req) { body += chunk; if (body.length > 200000) return json(res, 413, {}); }
          addStats((JSON.parse(body || '{}') || {}).items);
          return json(res, 200, { ok: true });
        }
        if (url.pathname === '/update') {
          if (!fs.existsSync(INSTALLER)) return json(res, 400, { error: 'это не установленная копия' });
          if (upd.busy) return json(res, 409, { error: 'обновление уже идёт' });
          return json(res, 200, await runUpdate());
        }
        if (url.pathname === '/open-repo') {        // «Что нового» - страница релизов
          openUrl(REPO_URL + '/releases');
          return json(res, 200, { ok: true });
        }
        if (url.pathname === '/report') {           // «Сообщить об ошибке» / «Предложить идею»
          let body = '';
          for await (const chunk of req) { body += chunk; if (body.length > 1000) return json(res, 413, {}); }
          const kind = (JSON.parse(body || '{}') || {}).kind === 'idea' ? 'idea' : 'bug';
          openUrl(reportUrl(kind));
          return json(res, 200, { ok: true });
        }
        if (url.pathname === '/open-folder') {
          require('child_process').spawn('explorer.exe', [MEDIA_DIR], { detached: true, stdio: 'ignore' }).unref();
          return json(res, 200, { ok: true });
        }
      }
      json(res, 404, { error: 'не найдено' });
    } catch (e) {
      if (!res.headersSent) json(res, 500, { error: e.message });
    }
  });
  server.on('error', () => resolve(''));
  server.listen(0, '127.0.0.1', () => resolve(`http://127.0.0.1:${server.address().port}`));
});

// Один экземпляр: занятый служебный порт = ya-bg.js уже работает. Порт освобождается
// системой, даже если процесс убили, поэтому «зависших» блокировок не бывает.
const LOCK_PORT = 47391;
const takeLock = () => new Promise(resolve => {
  const lock = require('net').createServer();
  lock.once('error', () => resolve(false));
  lock.listen(LOCK_PORT, '127.0.0.1', () => { lock.unref(); resolve(true); });
});
// Запущен из виджета (значок в трее): виджет закрылся - выходим и мы
if (process.env.YABG_PARENT) process.stdin.on('end', () => process.exit(0)).on('error', () => process.exit(0)).resume();

(async () => {
  if (!await takeLock()) { console.log('ya-bg.js уже запущен - второй экземпляр не нужен'); process.exit(0); }
  const ms = () => Math.round(performance.now()) + ' мс';   // время с запуска ya-bg.js - для журнала
  // подключение к Музыке и подготовка сервера фона идут параллельно - так быстрее
  const connecting = (async () => {
    for (let i = 0; i < 160; i++) {
      try { return await puppeteer.connect({ browserURL: 'http://127.0.0.1:9222', defaultViewport: null }); }
      catch { await new Promise(r => setTimeout(r, 250)); }
    }
    return null;
  })();
  const base = await startMediaServer();
  await listMedia();   // заранее найти полосы у новых роликов, чтобы первый показ был уже обрезан
  const BG = base ? { base, token: TOKEN, settings: publicSettings(), crops: settings.crops } : null;
  const ARGS = [CSS, MARK_PRIMARY, MARK_OUTLINE, BG];

  const browser = await connecting;
  if (!browser) return console.log('Не удалось подключиться к приложению');
  console.log('Подключено к Музыке:', ms());

  const setup = async (page) => {
    if (page.url().startsWith('devtools://')) return;
    await page.setBypassCSP(true).catch(() => {});
    const args = JSON.stringify(ARGS);
    // ранний скрипт: выполняется раньше кода приложения, чтобы подключить анализатор звука
    await page.evaluateOnNewDocument(`(${audioTap.toString()})()`);
    await page.evaluateOnNewDocument(
      `window.addEventListener('DOMContentLoaded', () => (${inject.toString()})(...${args}))`
    );
    // страница оформлена старой версией скрипта: новые возможности (например, анализатор звука)
    // заработают только после перезагрузки. Перезагружаем, когда музыка не играет, чтобы её не прервать.
    const reloadWhenIdle = async () => {
      const st = await page.evaluate(() => ({
        v: window.__ymInjected || 0,
        playing: !!navigator.mediaSession && navigator.mediaSession.playbackState === 'playing',
      })).catch(() => null);
      if (!st || !st.v || st.v >= PAGE_VERSION) return 'ok';
      if (st.playing) { setTimeout(reloadWhenIdle, 30000); return 'stale'; }
      console.log('Страница оформлена старой версией скрипта - перезагружаю (музыка на паузе)');
      await page.reload().catch(() => {});
      return 'reloaded';
    };
    if (await reloadWhenIdle() === 'stale') {
      // пока играет музыка, остаётся старое оформление, но переключаем его на этот сервер фона
      await page.evaluate(conf => window.__ymBg && window.__ymBg.reconnect(conf), BG).catch(() => {});
      return;
    }
    await page.evaluate(audioTap).catch(() => {});      // на случай, если звук ещё не запускали
    await page.evaluate(inject, ...ARGS).catch(() => {});
  };

  for (const p of await browser.pages()) await setup(p);
  browser.on('targetcreated', async t => { const p = await t.page().catch(() => null); if (p) setup(p); });
  browser.on('disconnected', () => process.exit(0));
  console.log('Фон и эффекты применены:', ms());

  // проверка после загрузки и потом раз в 30 минут
  const runHealth = async () => {
    const p = (await browser.pages()).find(x => x.url().startsWith('music-application'));
    const res = p && await healthCheck(p).catch(e => console.log('Проверка не удалась:', e.message));
    if (!p || (res && res.loading)) setTimeout(runHealth, 15000);   // Музыка ещё грузится - попробуем чуть позже
  };
  setTimeout(runHealth, 20000);
  setInterval(runHealth, 30 * 60 * 1000);
})();

// ---------------------------------------------------------------
// Защита от обновлений Яндекса: на месте ли классы, на которых держится оформление
// ---------------------------------------------------------------

const HEALTH_LOG = require('path').join(__dirname, 'health.log');

// [кусок имени класса, что от него зависит, (необязательно) когда проверять]
// Стили «Моей волны» подгружаются, только когда она открыта, поэтому её классы
// проверяются лишь при открытой «Моей волне» (VibePage_root на странице).
const VIBE = 'VibePage_root';
const HEALTH_CLASSES = [
  ['CommonLayout_root', 'фон, затемнение, панели'],
  ['PlayerBarDesktopWithBackgroundProgressBar_root', 'стеклянная панель плеера'],
  ['PlayerBarDesktopWithBackgroundProgressBar_player', 'рамка плеера'],
  ['ChangeTimecodeBackground_backgroundProgressbar', 'заливка прогресса трека'],
  ['ChangeTimecode', 'прогресс в виджете'],
  ['BaseSonataControlsDesktop_pla', 'кнопка play без круга'],
  ['VibePlayerBar_root', 'плеер «Моей волны» (стекло, виджет)', VIBE],
  ['VibePlayerbarMeta_slider', 'прогресс «Моей волны» в виджете', VIBE],
  ['VibePlayerbarTimecodeContent_center', 'плашка трека на «Моей волне»', VIBE],
  ['VibeResetButton_button', 'кнопка сброса «Моей волны»', VIBE],
  ['VibePage_bigCardPanelBackground', 'прозрачная «Моя волна»', VIBE],
  ['WheelItem_title_accentColor', 'белые иконки колеса волны', VIBE],
  ['WheelItem_cover', 'белые иконки колеса волны', VIBE],
  ['AnimatedSearchInput_root', 'стеклянная строка поиска'],
  ['Tab_root', 'стеклянные чипы-вкладки'],
  ['BarBelow_root', 'скрытие рекламы'],
  ['NotificationUpdate_', 'скрытие плашки обновления'],
  ['Meta_title', 'название трека в виджете'],
  ['TitleBar_root', 'кнопка меню фона в заголовке окна'],
];
// CSS-переменные темы, через которые жёлтый заменяется на стекло
const HEALTH_VARS = [
  '--ym-controls-color-primary-default-enabled',
  '--ym-controls-color-primary-outline-enabled',
  '--ym-controls-color-primary-outline-selected_stroke',
  '--ym-logo-color-primary-variant',
];
// data-test-id кнопок, которые нажимает виджет (проверяются, если плеер сейчас на экране)
const HEALTH_TEST_IDS = ['PLAY_BUTTON', 'NEXT_TRACK_BUTTON', 'PREVIOUS_TRACK_BUTTON', 'LIKE_BUTTON'];

let lastHealth = '';

// Одна проверка страницы. Возвращает { loading: true }, если страница ещё грузится.
const probe = (page) => page.evaluate((classes, vars, testIds) => {
    // всё содержимое стилей приложения одной строкой: класс может быть в CSS, даже если его нет на текущей странице
    let cssText = '';
    for (const sh of document.styleSheets) {
      try { for (const r of sh.cssRules) cssText += r.cssText + '\n'; } catch {}
    }
    const has = part => !!document.querySelector(`[class*="${part}"]`) || cssText.includes(part);
    // страница ещё не отрисовалась (запуск или перезагрузка) - проверять рано
    if (document.readyState !== 'complete' || !document.querySelector('[class*="TitleBar_root"], [class*="CommonLayout_root"]')) {
      return { loading: true };
    }
    const missing = [];
    for (const [part, what, when] of classes) {
      if (when && !document.querySelector(`[class*="${when}"]`)) continue;   // нужная страница сейчас не открыта
      if (!has(part)) missing.push(`класс ${part} - ${what}`);
    }
    for (const v of vars) if (!cssText.includes(v)) missing.push(`переменная ${v} - замена жёлтого`);
    const player = document.querySelector('[class*="PlayerBarDesktop"][class*="_root"], [class*="VibePlayerBar_root"]');
    if (player) for (const id of testIds) {
      if (!player.querySelector(`[data-test-id="${id}"]`)) missing.push(`кнопка ${id} - управление из виджета`);
    }
    const version = (navigator.userAgent.match(/YandexMusic\/([\d.]+)/) || [])[1] || '?';
    return { version, missing };
  }, HEALTH_CLASSES, HEALTH_VARS, HEALTH_TEST_IDS);

async function healthCheck(page) {
  let res = await probe(page);
  if (res.loading) return res;                    // страница грузится - проверим в следующий раз
  // что-то не нашлось: перепроверяем через минуту (страница могла догружаться),
  // и сообщаем только о том, чего нет оба раза
  if (res.missing.length) {
    await new Promise(r => setTimeout(r, 60000));
    const again = await probe(page);
    if (again.loading) return again;
    res = { version: again.version, missing: res.missing.filter(m => again.missing.includes(m)) };
  }

  const summary = res.missing.length ? `не найдено ${res.missing.length}` : 'всё на месте';
  console.log(`Проверка оформления (Музыка ${res.version}): ${summary}`);
  res.missing.forEach(m => console.log('  - ' + m));

  // в лог пишем только когда результат изменился, чтобы файл не разрастался
  const key = res.version + '|' + res.missing.join('|');
  if (key !== lastHealth) {
    lastHealth = key;
    const lines = [`[${new Date().toLocaleString('ru-RU')}] Яндекс Музыка ${res.version}: ${summary}`, ...res.missing.map(m => '  - ' + m)];
    fs.appendFileSync(HEALTH_LOG, lines.join('\n') + '\n', 'utf8');
  }

  // если что-то сломалось - короткое уведомление прямо в приложении
  if (res.missing.length) {
    await page.evaluate((n, log) => {
      document.getElementById('ym-health')?.remove();
      const d = document.createElement('div');
      d.id = 'ym-health';
      d.setAttribute('role', 'status');
      d.textContent = `ya-bg: после обновления Музыки не найдено элементов: ${n}. Подробности: ${log}`;
      Object.assign(d.style, {
        position: 'fixed', right: '16px', top: '48px', zIndex: 99999, maxWidth: '360px',
        padding: '10px 14px', borderRadius: '14px', font: '13px/1.4 "Segoe UI", sans-serif', color: '#fff',
        background: 'rgba(30,30,30,.6)', backdropFilter: 'blur(16px)', border: '1px solid rgba(255,255,255,.15)',
        cursor: 'pointer',
      });
      d.title = 'Нажмите, чтобы скрыть';
      d.onclick = () => d.remove();
      document.body.appendChild(d);
      setTimeout(() => d.remove(), 20000);
    }, res.missing.length, HEALTH_LOG);
  }
  return res;
}
