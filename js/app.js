import {
  resumeAnswer, requestModel, PROCESSING_MS,
  CODE_QUESTIONS, makeShopData, makeShopTools, runCodeQuestion, rawPayload, swCheck, swTime, SW_STEPS
} from './engine.mjs';
import { SW_DAYS, SW_TASKS } from './safewindow-data.mjs';
import { getLang, setLang, tr, locale, onLangChange, applyPage } from './i18n.mjs';

const $ = (s, root = document) => root.querySelector(s);
const $$ = (s, root = document) => [...root.querySelectorAll(s)];
const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const scrollToEl = el => el.scrollIntoView({ behavior: reduced() ? 'auto' : 'smooth', block: 'start' });
const num = (x, digits = 0) => Number(x).toLocaleString(locale(), { maximumFractionDigits: digits, minimumFractionDigits: digits });
const pct = x => tr(`${x}%`, `${x} %`);

/* ---------- language ---------- */
applyPage();
$('#lang-toggle').addEventListener('click', () => setLang(getLang() === 'de' ? 'en' : 'de'));

/* ---------- light / dark theme: follows the device until the visitor picks one ---------- */
const root = document.documentElement, themeButton = $('#theme-toggle');
const systemDark = matchMedia('(prefers-color-scheme: dark)');
const SUN = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/></svg>';
const MOON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" aria-hidden="true"><path d="M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5z"/></svg>';
const theme = () => root.dataset.theme || (systemDark.matches ? 'dark' : 'light');

function renderThemeButton() {
  const dark = theme() === 'dark';
  const label = dark ? tr('Switch to light mode', 'Zum hellen Design wechseln') : tr('Switch to dark mode', 'Zum dunklen Design wechseln');
  themeButton.innerHTML = dark ? SUN : MOON;
  themeButton.setAttribute('aria-label', label);
  themeButton.title = label;
  const paper = getComputedStyle(root).getPropertyValue('--paper').trim();
  $$('meta[name="theme-color"]').forEach(m => m.setAttribute('content', paper));
}
themeButton.addEventListener('click', () => {
  const next = theme() === 'dark' ? 'light' : 'dark';
  root.dataset.theme = next;
  try { localStorage.setItem('theme', next); } catch { /* the choice just won't persist */ }
  renderThemeButton();
});
systemDark.addEventListener('change', renderThemeButton);
onLangChange(renderThemeButton);
renderThemeButton();

/* ---------- lab dialog ---------- */
const dialog = $('#lab-dialog'), content = $('#lab-content');
const LABS = { codemode: codeModeLab, requests: requestLab, ask: askLab, safewindow: safeWindowLab, arm: armLab };
const PLAYGROUND = ['arm', 'safewindow', 'codemode', 'requests', 'ask'];
const explored = new Set();
let cleanup = () => {}, lastTrigger = null, currentLab = null;

function openLab(name, trigger = document.activeElement, option) {
  if ($('#command-dialog').open) $('#command-dialog').close();
  cleanup();
  cleanup = () => {};
  lastTrigger = trigger;
  currentLab = { name, option };
  LABS[name](option);
  if (!dialog.open) dialog.showModal();
  dialog.scrollTop = 0;
  document.body.style.overflow = 'hidden';
  markExplored(name);
}

function markExplored(name) {
  if (PLAYGROUND.includes(name)) explored.add(name);
  const card = $(`.card-cta[data-lab="${name}"]`)?.closest('.lab-card');
  if (card) { card.classList.add('is-visited'); $('.mark', card).textContent = '✓'; }
  renderProgress();
}

function renderProgress() {
  const n = explored.size, total = PLAYGROUND.length;
  $$('.progress-dots span').forEach((d, i) => d.classList.toggle('done', i < n));
  const done = n === total ? ` · ${tr('You tried them all.', 'Sie haben alle ausprobiert.')}` : '';
  $('#lab-progress').textContent = `${n} / ${total} ${tr('experiments explored', 'Experimente ausprobiert')}${done}`;
}
renderProgress();

$('#close-lab').addEventListener('click', () => dialog.close());
dialog.addEventListener('click', e => {
  if (e.target !== dialog) return;
  const r = dialog.getBoundingClientRect();
  if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) dialog.close();
});
dialog.addEventListener('close', () => {
  cleanup();
  cleanup = () => {};
  currentLab = null;
  document.body.style.overflow = '';
  lastTrigger?.focus?.();
});
document.addEventListener('click', e => {
  const t = e.target.closest('[data-lab], [data-open]');
  if (t) openLab(t.dataset.lab || t.dataset.open, t, t.dataset.tab);
});

// Switching language redraws whatever is open in the new language.
onLangChange(() => {
  renderProgress();
  if (dialog.open && currentLab) openLab(currentLab.name, lastTrigger, currentLab.option);
  if ($('#command-dialog').open) renderCommands();
});

/* ---------- Code Mode on toy data ---------- */
function codeModeLab() {
  const qLabel = q => tr(q.label, q.label_de);
  content.innerHTML = `
    <h2 id="dialog-title">${tr('Keep the data <em>out.</em>', 'Daten <em>draußen lassen.</em>')}</h2>
    <p class="subtext">${tr('The idea behind my hackathon project, small enough to run here. For a simple lookup, Code Mode saves a little. For questions that need every row, the raw tool output grows with the database while the Code Mode answer stays tiny.',
      'Die Idee hinter meinem Hackathon-Projekt, klein genug für den Browser. Bei einer einfachen Abfrage spart Code Mode wenig. Bei Fragen, die jede Zeile brauchen, wächst die rohe Tool-Ausgabe mit der Datenbank, während die Code-Mode-Antwort winzig bleibt.')}</p>
    <div class="lab-body code-lab">
      <div class="stack">
        <div>
          <span class="control-label" id="cm-q-label">${tr('Question for the agent', 'Frage an den Agenten')}</span>
          <div class="chips" id="cm-q" role="group" aria-labelledby="cm-q-label">
            ${CODE_QUESTIONS.map((q, i) => `<button type="button" data-q="${i}" aria-pressed="${i === 0}">${esc(qLabel(q))}</button>`).join('')}
          </div>
        </div>
        <div>
          <label class="range-label" for="cm-size">${tr('Orders in the database', 'Bestellungen in der Datenbank')} <output id="cm-size-out" for="cm-size">${num(3650)}</output></label>
          <input type="range" id="cm-size" min="500" max="20000" step="50" value="3650">
        </div>
        <div class="explanation">
          <h3>${tr('WHAT YOU’RE COMPARING', 'WAS HIER VERGLICHEN WIRD')}</h3>
          <p>${tr('<strong>Raw tool calls:</strong> the agent fetches every table it needs, and all of it lands in the model’s context, where the model has to dig out the answer.',
            '<strong>Rohe Tool-Aufrufe:</strong> Der Agent holt jede benötigte Tabelle, und alles landet im Kontext des Modells, das die Antwort selbst heraussuchen muss.')}</p>
          <p style="margin-top:10px">${tr('<strong>Code Mode:</strong> the agent writes the script on the right, it runs next to the data, and only its return value goes back to the model.',
            '<strong>Code Mode:</strong> Der Agent schreibt das Skript rechts, es läuft direkt bei den Daten, und nur sein Rückgabewert geht zurück an das Modell.')}</p>
        </div>
        <details class="peek-box"><summary>${tr('Peek at the raw payload', 'Blick in die Rohdaten')}</summary><pre class="peek" id="cm-peek"></pre></details>
      </div>
      <figure class="panel" aria-label="${tr('Script the agent writes, its result, and the size of each approach', 'Skript des Agenten, sein Ergebnis und die Datenmenge beider Ansätze')}">
        <p class="ask" id="cm-ask"></p>
        <pre id="cm-code"></pre>
        <div class="result" id="cm-result" aria-live="polite"></div>
        <div class="compare">
          <div class="row raw"><span>${tr('Raw tool calls', 'Rohe Tool-Aufrufe')}</span><div class="bar"><div class="fill"></div></div><span class="num" id="cm-raw">–</span></div>
          <div class="row cm"><span>Code Mode</span><div class="bar"><div class="fill" id="cm-fill"></div></div><span class="num" id="cm-cm">–</span></div>
          <p class="note" id="cm-note"></p>
        </div>
      </figure>
    </div>
    <p class="insight">${tr('This simulation uses generated data. It counts the bytes in the raw tool response and in the script’s result, separately from the hackathon benchmark. Token counts are estimates at 4 bytes each. Try another question or change the number of orders to see what affects the comparison.',
      'Diese Simulation verwendet erzeugte Daten. Sie zählt die Bytes der rohen Tool-Antwort und des Skriptergebnisses unabhängig vom Hackathon-Benchmark. Die Tokenzahl wird mit 4 Bytes pro Token geschätzt. Wählen Sie eine andere Frage oder ändern Sie die Anzahl der Bestellungen, um den Vergleich zu erkunden.')}</p>`;

  const enc = new TextEncoder(), size = $('#cm-size');
  const bytes = s => enc.encode(s).length;
  const fmt = b => b < 1000 ? `${b} B` : b < 1e6 ? `${num(b / 1000, 1)} KB` : `${num(b / 1e6, 2)} MB`;
  const highlight = src => esc(src)
    .replace(/&quot;[^&]*&quot;/g, m => `<span class="s">${m}</span>`)
    .replace(/\b(const|await|async|return|for|of)\b/g, '<span class="k">$1</span>');
  let current = 0, cache = { n: 0 }, run = 0;

  async function update() {
    const n = +size.value, q = CODE_QUESTIONS[current], mine = ++run;
    $('#cm-size-out').textContent = num(n);
    if (cache.n !== n) cache = { n, data: makeShopData(n), json: {} };
    const json = t => cache.json[t] ??= JSON.stringify(cache.data[t]);
    const result = await runCodeQuestion(q, makeShopTools(cache.data));
    if (mine !== run || !$('#cm-code')) return;
    const payload = q.lookup ? rawPayload(q, cache.data) : q.raw.map(json);
    const rawBytes = payload.reduce((s, p) => s + bytes(p), 0);
    const cmBytes = bytes(JSON.stringify(result));
    const tables = new Intl.ListFormat(locale()).format(q.raw);
    $('#cm-ask').innerHTML = tr(`Agent is asked: <b>“${esc(q.label)}”</b>`, `Der Agent wird gefragt: <b>„${esc(q.label_de)}“</b>`);
    $('#cm-code').innerHTML = highlight(q.code);
    $('#cm-result').textContent = JSON.stringify(result, null, 1).replace(/\n\s*/g, ' ');
    $('#cm-raw').textContent = fmt(rawBytes);
    $('#cm-cm').textContent = fmt(cmBytes);
    $('#cm-fill').style.width = `${Math.max(cmBytes / rawBytes * 100, 0.5)}%`;
    // ratio from the rounded token counts shown, so the sentence adds up
    const rawTokens = Math.round(rawBytes / 4), cmTokens = Math.max(1, Math.round(cmBytes / 4)), ratio = rawTokens / cmTokens;
    $('#cm-note').textContent = tr(
      `About ${num(cmTokens)} tokens instead of ${num(rawTokens)} (${num(ratio)}× less). ${q.lookup ? 'Raw means the three full records a plain agent would fetch: order, customer and shipment.' : `Raw means the full ${tables} table${q.raw.length > 1 ? 's' : ''}: without code, the model has to read every row.`}`,
      `Etwa ${num(cmTokens)} statt ${num(rawTokens)} Tokens (${num(ratio)}× weniger). ${q.lookup ? '„Roh“ heißt: die drei vollständigen Datensätze, die ein normaler Agent abrufen würde: Bestellung, Kunde und Sendung.' : `„Roh“ heißt: die vollständige${q.raw.length > 1 ? 'n Tabellen' : ' Tabelle'} ${tables}. Ohne Code muss das Modell jede Zeile lesen.`}`);
    $('#cm-peek').textContent = payload[0].slice(0, 700) + ' …';
  }

  $('#cm-q').addEventListener('click', e => {
    const b = e.target.closest('[data-q]');
    if (!b) return;
    current = +b.dataset.q;
    $$('#cm-q button').forEach(x => x.setAttribute('aria-pressed', String(x === b)));
    update();
  });
  size.addEventListener('input', update);
  update();
  cleanup = () => { run++; };
}

/* ---------- Request simulator ---------- */
function requestLab() {
  content.innerHTML = `
    <h2 id="dialog-title">${tr('Where does the <em>waiting happen?</em>', 'Wo entsteht die <em>Wartezeit?</em>')}</h2>
    <p class="subtext">${tr('Change the workload, pick a request strategy, and watch an interface get its data. The same idea sits behind the 40% speed-up from merging APIs at AIO Tests.',
      'Ändern Sie die Datenmenge, wählen Sie eine Request-Strategie und sehen Sie zu, wie eine Oberfläche ihre Daten lädt. Dieselbe Idee steckt hinter den bis zu 40&nbsp;% schnelleren Abläufen durch zusammengeführte APIs bei AIO Tests.')}</p>
    <div class="request-body">
      <div class="request-controls">
        <div><label class="range-label" for="req-count">${tr('Data items', 'Datensätze')} <output id="req-count-out" for="req-count">6</output></label><input id="req-count" type="range" min="1" max="12" value="6"></div>
        <div><label class="range-label" for="req-latency">${tr('Network latency', 'Netzwerklatenz')} <output id="req-latency-out" for="req-latency">120 ms</output></label><input id="req-latency" type="range" min="20" max="300" step="10" value="120"></div>
        <div>
          <span class="control-label" id="req-strategy-label">${tr('Request strategy', 'Request-Strategie')}</span>
          <div class="strategy" id="req-strategy" role="group" aria-labelledby="req-strategy-label">
            <button type="button" data-strategy="sequential">${tr('One at a time', 'Einzeln nacheinander')} <span aria-hidden="true">→</span></button>
            <button type="button" data-strategy="parallel">${tr('Parallel · 3 lanes', 'Parallel · 3 Spuren')} <span aria-hidden="true">⇉</span></button>
            <button type="button" data-strategy="batch">${tr('One batch', 'Ein Batch')} <span aria-hidden="true">⊞</span></button>
          </div>
        </div>
        <button class="button primary" type="button" id="req-run">${tr('Replay requests', 'Requests abspielen')} <span aria-hidden="true">↻</span></button>
      </div>
      <div class="request-chart">
        <div class="request-metrics" aria-live="polite" aria-atomic="true">
          <div><output id="req-time">–</output><span>${tr('MODELLED COMPLETION', 'MODELLIERTE DAUER')}</span></div>
          <div><output class="saving" id="req-saving">–</output><span>${tr('LESS WAITING THAN ONE AT A TIME', 'WENIGER WARTEZEIT ALS EINZELN')}</span></div>
        </div>
        <div class="waterfall" id="waterfall"></div>
        <div class="request-axis"><span>0 ms</span><span id="req-axis-end"></span></div>
        <div class="request-legend"><span>${tr('Network latency', 'Netzwerklatenz')}</span><span>${tr(`Processing · ${PROCESSING_MS} ms per item`, `Verarbeitung · ${PROCESSING_MS} ms pro Datensatz`)}</span></div>
        <p class="request-explanation" id="req-explanation"></p>
      </div>
    </div>
    <p class="insight">${tr(`An illustrative model: equal payloads, fixed latency, ${PROCESSING_MS} ms of processing per item, no caching or bandwidth limits. Parallel mode allows up to three requests at once; batch mode processes items one after another on the server. Not a benchmark of employer systems.`,
      `Ein vereinfachtes Modell: gleich große Datenpakete, feste Latenz, ${PROCESSING_MS} ms Verarbeitung pro Datensatz, kein Caching und keine Bandbreitengrenzen. Im Parallelmodus laufen bis zu drei Requests gleichzeitig; im Batch-Modus verarbeitet der Server die Datensätze nacheinander. Kein Benchmark von Systemen meines Arbeitgebers.`)}</p>`;

  let strategy = 'sequential', frame = 0;
  const EXPLAIN = {
    sequential: () => tr('Each request waits for the one before it, so the network latency is paid once per item, back to back.', 'Jeder Request wartet auf den vorherigen, also fällt die Netzwerklatenz für jeden Datensatz einzeln an, einer nach dem anderen.'),
    parallel: () => tr('Three requests travel at once. Each still pays the latency, but independent work overlaps.', 'Drei Requests laufen gleichzeitig. Jeder zahlt weiterhin die Latenz, aber unabhängige Arbeit überlappt.'),
    batch: () => tr('One round trip carries every item. The server still spends 40 ms per item, but you only wait on the network once.', 'Ein einziger Roundtrip transportiert alle Datensätze. Der Server braucht weiterhin 40 ms pro Datensatz, aber auf das Netzwerk wartet man nur einmal.')
  };
  const NAMES = { sequential: () => tr('One at a time', 'Einzeln nacheinander'), parallel: () => tr('Parallel', 'Parallel'), batch: () => tr('Batch', 'Batch') };
  function render(animate = false) {
    const count = +$('#req-count').value, latency = +$('#req-latency').value, model = requestModel(count, latency, strategy);
    $('#req-count-out').textContent = count;
    $('#req-latency-out').textContent = `${latency} ms`;
    $('#req-time').textContent = `${num(model.total)} ms`;
    $('#req-saving').textContent = pct(Math.round(100 * (1 - model.total / model.baseline)));
    $('#req-axis-end').textContent = `${num(model.baseline)} ms`;
    $$('#req-strategy button').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.strategy === strategy)));
    const chart = $('#waterfall');
    chart.classList.remove('is-running');
    chart.innerHTML = model.requests.map((r, i) => `
      <div class="request-row"><span>${strategy === 'batch' ? 'BATCH' : `REQ ${i + 1}`}</span>
        <div class="request-track"><div class="request-bar" style="--left:${100 * r.start / model.baseline}%;--width:${100 * r.duration / model.baseline}%;--network:${100 * latency / r.duration}%;--duration:${r.duration};--start:${r.start}"><span class="network"></span></div></div>
      </div>`).join('');
    const n = model.requests.length;
    chart.setAttribute('aria-label', tr(`${NAMES[strategy]()} strategy: ${n} request${n > 1 ? 's' : ''}, ${model.total} milliseconds in total.`,
      `Strategie ${NAMES[strategy]()}: ${n} ${n > 1 ? 'Requests' : 'Request'}, insgesamt ${model.total} Millisekunden.`));
    $('#req-explanation').textContent = EXPLAIN[strategy]();
    if (animate) { cancelAnimationFrame(frame); frame = requestAnimationFrame(() => chart.classList.add('is-running')); }
  }
  ['#req-count', '#req-latency'].forEach(s => $(s).addEventListener('input', () => render()));
  $('#req-strategy').addEventListener('click', e => { const b = e.target.closest('[data-strategy]'); if (b) { strategy = b.dataset.strategy; render(true); } });
  $('#req-run').addEventListener('click', () => render(true));
  render(true);
  cleanup = () => cancelAnimationFrame(frame);
}

/* ---------- Robot arm: the KA:IGNITE build in 3D ---------- */
// The simulation lives in its own repo (sidag99/piezo-pizza-3d) and deploys there; this dialog only frames it.
const ARM_URL = 'https://siddharth-agarwal.is-a.dev/piezo-pizza-3d/';
const ARM_REPO = 'https://github.com/sidag99/piezo-pizza-3d';

function armLab() {
  dialog.classList.add('lab-wide');
  content.innerHTML = `
    <h2 id="dialog-title">${tr('Ask the arm <em>for a tool.</em>', 'Fragen Sie den Arm <em>nach einem Werkzeug.</em>')}</h2>
    <p class="subtext">${tr('A browser simulation of my team’s KA:IGNITE build, 3rd place in Robotics. Ask for a tool by button or voice, put a hand on the mat, hit the e-stop (or Space) and drag tools around. Click a camera inset to look through that camera. The pick poses were solved offline with the real arm’s inverse kinematics.',
      'Eine Browser-Simulation unseres KA:IGNITE-Projekts, 3. Platz in Robotik. Verlangen Sie ein Werkzeug per Knopf oder Sprache, legen Sie eine Hand auf die Matte, drücken Sie den Not-Halt (oder die Leertaste) und verschieben Sie Werkzeuge. Ein Klick auf ein Kamerabild zeigt die Sicht dieser Kamera. Die Greifposen wurden vorab mit der inversen Kinematik des echten Arms berechnet. Die Simulation ist auf Englisch.')}</p>
    <div class="arm-frame">
      <button class="arm-exit" type="button" id="arm-exit" hidden>✕ ${tr('Exit full screen', 'Vollbild beenden')}</button>
      <span class="arm-loading" id="arm-loading">${tr('Loading the arm…', 'Arm wird geladen …')}</span>
      <iframe id="arm-frame" src="${ARM_URL}" title="${tr('Robot arm simulation', 'Roboterarm-Simulation')}" allow="microphone; fullscreen" loading="eager"></iframe>
    </div>
    <div class="arm-meta">
      <button class="link" type="button" id="arm-full">${tr('Full screen', 'Vollbild')}</button>
      <a class="link" href="${ARM_URL}" target="_blank" rel="noopener">${tr('Open in a new tab ↗', 'In neuem Tab öffnen ↗')}</a>
      <a class="link" href="${ARM_REPO}" target="_blank" rel="noopener">${tr('Simulation source ↗', 'Quellcode der Simulation ↗')}</a>
      <p class="muted">${tr('Voice uses your browser’s speech recognition, which may send audio to Google or Apple. Arm meshes by NormaCore (MIT).',
        'Die Spracheingabe nutzt die Spracherkennung Ihres Browsers, die Audio an Google oder Apple senden kann. Arm-Modelle von NormaCore (MIT).')}</p>
    </div>`;
  const frame = $('#arm-frame');
  frame.addEventListener('load', () => $('#arm-loading')?.remove(), { once: true });

  // Full screen: the browser's own full screen where it exists (Esc also leaves it),
  // otherwise (iPhone) the frame fills the window. Either way an exit button sits on top.
  const box = $('.arm-frame'), full = $('#arm-full'), exit = $('#arm-exit');
  const setFull = on => {
    const was = box.classList.contains('is-full');
    box.classList.toggle('is-full', on);
    exit.hidden = !on;
    if (was && !on) full.focus();
  };
  full.addEventListener('click', () => {
    if (!document.fullscreenEnabled || !box.requestFullscreen) return setFull(true);
    box.requestFullscreen().catch(() => setFull(true));
    // Some embedded browsers never answer the request; fill the window instead.
    setTimeout(() => { if (document.fullscreenElement !== box) setFull(true); }, 600);
  });
  exit.addEventListener('click', () => (document.fullscreenElement === box ? document.exitFullscreen() : setFull(false)));
  const onFullscreen = () => setFull(document.fullscreenElement === box);
  const onCancel = e => { if (box.classList.contains('is-full')) { e.preventDefault(); setFull(false); } };
  document.addEventListener('fullscreenchange', onFullscreen);
  dialog.addEventListener('cancel', onCancel);

  cleanup = () => {
    if (document.fullscreenElement === box) document.exitFullscreen().catch(() => {});
    document.removeEventListener('fullscreenchange', onFullscreen);
    dialog.removeEventListener('cancel', onCancel);
    frame.remove();
    dialog.classList.remove('lab-wide');
  };
}

/* ---------- SafeWindow: can this task go ahead? ---------- */
// Result card follows the original app's phone layout and status colours; the controls use the site's own colours.
const SW_VARS = {
  ws_100m: ['Wind', 'Wind', 'm/s'], wg_100m: ['Gusts', 'Böen', 'm/s'],
  lpi: ['Lightning', 'Blitz', ''], tp_mmh: ['Rain', 'Regen', 'mm/h'], ia_bld1: ['Blade ice', 'Eis am Blatt', ''],
  t_2m: ['Temp', 'Temp.', '°C'], r_100m: ['Humidity', 'Feuchte', '%'],
};
const SW_TASK_DE = { 'Blade replacement': 'Rotorblatt tauschen', 'Blade delamination repair': 'Delamination am Blatt reparieren', 'Tower/nacelle inspection': 'Turm und Gondel prüfen' };
const SW_ICON = {
  GO: '<svg viewBox="0 0 48 48" aria-hidden="true"><circle cx="24" cy="24" r="21" fill="currentColor"/><path d="M14 24.5l7 7 13-14" fill="none" stroke="#fff" stroke-width="4.5" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  DELAY: '<svg viewBox="0 0 48 48" aria-hidden="true"><path d="M24 4L45 42H3z" fill="currentColor" stroke="currentColor" stroke-width="3" stroke-linejoin="round"/><path d="M24 17v12" stroke="#fff" stroke-width="4.5" stroke-linecap="round"/><circle cx="24" cy="35.5" r="2.8" fill="#fff"/></svg>',
  'NO-GO': '<svg viewBox="0 0 48 48" aria-hidden="true"><path d="M16 4h16l12 12v16L32 44H16L4 32V16z" fill="none" stroke="currentColor" stroke-width="4" stroke-linejoin="round"/><path d="M24 13v14" stroke="currentColor" stroke-width="5" stroke-linecap="round"/><circle cx="24" cy="34.5" r="3.2" fill="currentColor"/></svg>',
};
const SW_CHECK = '<svg viewBox="0 0 16 16" aria-hidden="true"><circle cx="8" cy="8" r="6.5" fill="none" stroke="currentColor" stroke-width="1.4"/><path d="M5 8.2l2 2 4-4.2" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>';
const SW_PERSON = '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="10" cy="7" r="4" fill="none" stroke="currentColor" stroke-width="1.8"/><path d="M3 21c0-4 3-7 7-7 1.5 0 2.8.4 3.9 1.1M14 19l2.5 2.5L21 17" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>';

function safeWindowLab() {
  const taskName = t => tr(t.name, SW_TASK_DE[t.name]);
  const dur = mins => {
    const h = Math.floor(mins / 60), m = mins % 60;
    return [h ? tr(`${h} h`, `${h} Std.`) : '', m ? `${m} min` : ''].filter(Boolean).join(' ') || '0 min';
  };
  const dateOf = (d, opts) => new Date(d.date + 'T12:00:00Z').toLocaleDateString(locale(), { ...opts, timeZone: 'UTC' });
  const dayLabel = d => `${d.site} · ${dateOf(d, { day: 'numeric', month: 'short', year: 'numeric' })}`;
  const unit = k => SW_VARS[k][2] ? `\u00a0${SW_VARS[k][2]}` : '';
  const val = (v, k) => v === null || v === undefined || !Number.isFinite(v) ? tr('no value', 'kein Wert') : `${num(v, Number.isInteger(v) ? 0 : 1)}${unit(k)}`;
  const limitText = (op, lim, k) => {
    const l = val(lim, k);
    if (op === 'lt') return tr(`limit below ${l}`, `Grenzwert unter ${l}`);
    if (op === 'gt') return tr(`limit above ${l}`, `Grenzwert über ${l}`);
    if (op === 'ge') return tr(`limit at least ${l}`, `Grenzwert mindestens ${l}`);
    return lim === 0 ? tr(`limit ${l}`, `Grenzwert ${l}`) : tr(`limit at most ${l}`, `Grenzwert höchstens ${l}`);
  };
  let day = SW_DAYS.findIndex(d => d.id === 's6a2'), task = SW_TASKS.findIndex(t => t.name === 'Tower/nacelle inspection');

  content.innerHTML = `
    <h2 id="dialog-title">${tr('Can this task <em>go ahead?</em>', 'Kann die Arbeit <em>beginnen?</em>')}</h2>
    <p class="subtext">${tr('A small version of SafeWindow, my team’s HackSTEM project for wind-farm crews. Pick a sample forecast day, a task and a start time. Plain code checks every weather limit at every 10-minute step. No AI is involved in the verdict.',
      'Eine kleine Version von SafeWindow, dem HackSTEM-Projekt meines Teams für Windpark-Teams. Wählen Sie einen Beispiel-Prognosetag, eine Aufgabe und eine Startzeit. Einfacher Code prüft jeden Wettergrenzwert in jedem 10-Minuten-Schritt. Am Urteil ist keine KI beteiligt.')}</p>
    <div class="lab-body sw-lab">
      <div class="stack">
        <div>
          <span class="control-label" id="sw-task-label">${tr('Task for a Site Technician', 'Aufgabe für Techniker vor Ort')}</span>
          <div class="sw-tiles" id="sw-task" role="group" aria-labelledby="sw-task-label">
            ${SW_TASKS.map((t, i) => `<button type="button" data-i="${i}" aria-pressed="${i === task}"><strong>${esc(taskName(t))}</strong><span>${dur(t.duration)} · ${tr(`${t.rules.length} limits`, `${t.rules.length} Grenzwerte`)}</span></button>`).join('')}
          </div>
        </div>
        <div>
          <span class="control-label" id="sw-day-label">${tr('Sample forecast day (UTC)', 'Beispiel-Prognosetag (UTC)')}</span>
          <div class="chips" id="sw-day" role="group" aria-labelledby="sw-day-label">
            ${SW_DAYS.map((d, i) => `<button type="button" data-i="${i}" aria-pressed="${i === day}">${esc(dayLabel(d))}</button>`).join('')}
          </div>
        </div>
        <div>
          <label class="range-label" for="sw-start">${tr('Planned start', 'Geplanter Beginn')} <output id="sw-start-out" for="sw-start">08:00 UTC</output></label>
          <input type="range" id="sw-start" min="0" max="${SW_STEPS - 1}" step="1" value="0">
        </div>
      </div>
      <figure class="sw-card" id="sw-card" aria-label="${tr('Verdict for the chosen task', 'Urteil für die gewählte Aufgabe')}">
        <div class="sw-band">
          <span class="sw-icon" id="sw-icon"></span>
          <strong class="sw-word" id="sw-word" aria-live="polite"></strong>
          <span class="sw-task" id="sw-task-name"></span>
        </div>
        <div id="sw-head">
          <p class="sw-big" id="sw-big"></p>
          <p class="sw-sub" id="sw-sub"></p>
        </div>
        <div class="sw-day">
          <p class="sw-day-label" id="sw-day-name"></p>
          <div class="sw-strip" id="sw-strip" aria-hidden="true"></div>
          <div class="sw-hours" aria-hidden="true">${Array.from({ length: 10 }, (_, h) => `<span style="left:${h / 9 * 100}%">${String(h + 8).padStart(2, '0')}</span>`).join('')}</div>
          <div class="sw-brackets" id="sw-brackets" aria-hidden="true"></div>
        </div>
        <div class="sw-detail" id="sw-detail">
        <p class="sw-hours-note" id="sw-hours-note" hidden>${tr('The task would run past 17:00 UTC, the end of working hours.', 'Die Aufgabe würde über 17:00 UTC hinausgehen, das Ende der Arbeitszeit.')}</p>
        <ul class="sw-gauges" id="sw-gauges"></ul>
        <ul class="sw-holds" id="sw-holds"></ul>
        </div>
        <p class="sw-auth">${SW_PERSON}<span>${tr('Weather check only. The site supervisor gives the final go-ahead.', 'Nur Wetterprüfung. Die Standortleitung gibt die endgültige Freigabe.')}</span></p>
        <p class="sw-badge" id="sw-badge"></p>
      </figure>
    </div>
    <p class="insight">${tr('The verdict is GO when every limit holds for the whole task, DELAY when a later full-length window fits before 17:00 UTC, and NO-GO otherwise. Windows are never split, and a missing value never passes. In the full app, AI only words the result and answers spoken questions. The sample days are forecasts from the organisers’ weather API for the challenge scenarios; the limits come from the challenge set by Siemens Energy.',
      'Das Urteil lautet GO, wenn jeder Grenzwert für die ganze Aufgabe hält, DELAY, wenn später vor 17:00 UTC ein vollständiges Zeitfenster passt, und sonst NO-GO. Zeitfenster werden nie geteilt, und ein fehlender Wert gilt nie als bestanden. In der vollständigen App formuliert KI nur das Ergebnis und beantwortet gesprochene Fragen. Die Beispieltage sind Prognosen aus der Wetter-API der Veranstalter für die Aufgabenszenarien, die Grenzwerte aus der Aufgabe von Siemens Energy.')}</p>`;

  const start = $('#sw-start');
  const end = i => i >= SW_STEPS ? '17:00' : swTime(i);
  const pct = i => `${Math.min(i, SW_STEPS) / SW_STEPS * 100}%`;
  function render(s) {
    const d = SW_DAYS[day], t = SW_TASKS[task], r = swCheck(d, t, s);
    $('#sw-start-out').textContent = `${swTime(s)} UTC`;
    $('#sw-card').className = `sw-card is-${r.verdict.toLowerCase()}`;
    $('#sw-icon').innerHTML = SW_ICON[r.verdict];
    $('#sw-word').textContent = r.verdict;
    $('#sw-task-name').innerHTML = `<strong>${esc(taskName(t))}</strong><span>${dur(t.duration)}</span>`;
    const dayShort = dateOf(d, { weekday: 'short', day: 'numeric', month: 'short' });
    if (r.verdict === 'GO') {
      $('#sw-big').textContent = tr(`Start at ${swTime(s)} UTC`, `Beginn um ${swTime(s)} UTC`);
      $('#sw-sub').textContent = tr(`Every limit holds ${swTime(r.window.start)}–${end(r.window.end)} UTC.`, `Alle Grenzwerte halten ${swTime(r.window.start)}–${end(r.window.end)} UTC.`);
    } else if (r.verdict === 'DELAY') {
      $('#sw-big').textContent = tr(`Start at ${swTime(r.window.start)} UTC`, `Beginn um ${swTime(r.window.start)} UTC`);
      const later = dur((r.window.start - s) * 10);
      $('#sw-sub').textContent = tr(`Window ${dayShort} ${swTime(r.window.start)}–${end(r.window.end)} UTC · ${later} later`, `Zeitfenster ${dayShort} ${swTime(r.window.start)}–${end(r.window.end)} UTC · ${later} später`);
    } else {
      $('#sw-big').textContent = tr(`No ${dur(t.duration)} window where every limit holds`, `Kein Zeitfenster von ${dur(t.duration)}, in dem jeder Grenzwert hält`);
      $('#sw-sub').textContent = tr(`Checked up to the end of ${dayShort} (UTC)`, `Geprüft bis zum Ende von ${dayShort} (UTC)`);
    }
    $('#sw-day-name').textContent = `${dateOf(d, { weekday: 'short', day: 'numeric', month: 'short' }).replace(/\./g, '').toUpperCase()} · UTC`;
    $('#sw-strip').innerHTML = r.ok.map(ok => `<i class="${ok ? 'ok' : 'bad'}"></i>`).join('');
    const brk = (a, b, cls, text, row) => `<span class="sw-brk ${cls}" style="left:${pct(a)};width:calc(${pct(b)} - ${pct(a)});top:${row * 22}px">${b - a >= 7 ? text : ''}</span>`;
    const win = r.verdict === 'DELAY';
    $('#sw-brackets').innerHTML = brk(s, s + r.n, 'plan', tr('planned', 'geplant'), 0) + (win ? brk(r.window.start, r.window.end, 'win', tr('new window', 'neues Fenster'), 1) : '');
    $('#sw-brackets').style.height = `${win ? 44 : 22}px`;
    const weather = r.failed.filter(f => f.variable !== '__outside_hours__');
    $('#sw-hours-note').hidden = !r.failed.some(f => f.variable === '__outside_hours__');
    $('#sw-gauges').innerHTML = weather.map(f => {
      const v = Number.isFinite(f.value) ? f.value : 0;
      const max = Math.max(Math.abs(v), Math.abs(f.limit)) * 1.3 || 1;
      return `<li><span class="sw-g-name">${tr(...SW_VARS[f.variable].slice(0, 2))}</span>
        <span class="sw-g-track"><span class="sw-g-bar" style="width:${Math.min(100, Math.abs(v) / max * 100)}%"></span><span class="sw-g-tick" style="left:${Math.abs(f.limit) / max * 100}%"></span></span>
        <span class="sw-g-vals"><b>${val(f.value, f.variable)}</b><span>${limitText(f.op, f.limit, f.variable)}</span></span></li>`;
    }).join('');
    const failedVars = new Set(weather.map(f => f.variable));
    const holds = [...new Set(t.rules.map(x => x[0]))].filter(k => !failedVars.has(k));
    $('#sw-holds').innerHTML = holds.map(k => `<li>${SW_CHECK}${tr(...SW_VARS[k].slice(0, 2))}</li>`).join('');
    $('#sw-badge').innerHTML = `<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M4.5 12.5h7.2a2.8 2.8 0 0 0 .3-5.6 4 4 0 0 0-7.7-.6A3.1 3.1 0 0 0 4.5 12.5z" fill="none" stroke="currentColor" stroke-width="1.3"/></svg>${tr('Sample forecast', 'Beispielprognose')} · ${dateOf(d, { day: 'numeric', month: 'short', year: 'numeric' })}`;
  }
  const pick = (sel, set) => $(sel).addEventListener('click', e => {
    const b = e.target.closest('[data-i]');
    if (!b) return;
    set(+b.dataset.i);
    $$('button', $(sel)).forEach(x => x.setAttribute('aria-pressed', String(x === b)));
    refit();
  });
  // The card keeps one size while the slider moves: each part gets the tallest height any start time needs
  // for this day and task, so nothing below it shifts and the dialog does not jump.
  const parts = ['.sw-band', '#sw-head', '#sw-brackets', '#sw-detail'];
  function fit() {
    parts.forEach(p => { $(p).style.minHeight = ''; });
    const max = parts.map(() => 0);
    for (let i = 0; i < SW_STEPS; i++) {
      render(i);
      parts.forEach((p, k) => { max[k] = Math.max(max[k], $(p).offsetHeight); });
    }
    parts.forEach((p, k) => { $(p).style.minHeight = `${max[k]}px`; });
  }
  function update() { render(+start.value); }
  function refit() { fit(); update(); }
  pick('#sw-day', i => { day = i; });
  pick('#sw-task', i => { task = i; });
  start.addEventListener('input', update);
  let resizeTimer;
  addEventListener('resize', () => { clearTimeout(resizeTimer); resizeTimer = setTimeout(() => { if ($('#sw-card')) refit(); }, 150); });
  refit();
}

/* ---------- Guided résumé assistant ---------- */
function askLab() {
  const topics = tr(['Work experience', 'AI & agents', 'Skills & tools', 'Education', 'Projects', 'Contact'],
    ['Berufserfahrung', 'KI & Agenten', 'Fähigkeiten & Tools', 'Studium', 'Projekte', 'Kontakt']);
  content.innerHTML = `
    <h2 id="dialog-title">${tr('Meet the <em>engineer.</em>', 'Lernen Sie <em>mich kennen.</em>')}</h2>
    <p class="subtext">${tr('A quick, guided tour of my background. Pick a topic or type a question.', 'Ein kurzer, geführter Überblick über meinen Werdegang. Wählen Sie ein Thema oder stellen Sie eine Frage.')}</p>
    <div class="chat-log" id="chat-log" role="log" aria-label="${tr('Conversation', 'Unterhaltung')}" aria-live="polite"></div>
    <div class="chips chat-options">
      ${topics.map(t => `<button type="button">${esc(t)}</button>`).join('')}
    </div>
    <form class="chat-form" id="chat-form">
      <input type="text" aria-label="${tr('Your question', 'Ihre Frage')}" placeholder="${tr('What would you like to know?', 'Was möchten Sie wissen?')}" maxlength="400" autocomplete="off" required>
      <button class="button primary" type="submit">${tr('Ask', 'Fragen')} <span aria-hidden="true">↑</span></button>
    </form>
    <p class="insight">${tr('A guided assistant: prepared answers matched to topics from my résumé. No language model, no external service. Your questions stay in this page and are cleared when you close it.',
      'Ein geführter Assistent: vorbereitete Antworten zu Themen aus meinem Lebenslauf. Kein Sprachmodell, kein externer Dienst. Ihre Fragen bleiben auf dieser Seite und werden beim Schließen gelöscht.')}</p>`;
  const log = $('#chat-log');
  const add = (text, user = false) => {
    const bubble = document.createElement('div');
    bubble.className = 'bubble' + (user ? ' user' : '');
    bubble.textContent = text;
    log.append(bubble);
    log.scrollTop = log.scrollHeight;
  };
  const ask = q => { if (!q.trim()) return; add(q, true); add(resumeAnswer(q, getLang())); };
  add(tr('Hi! Ask about Siddharth’s experience, AI work, skills, education or projects. Pick a topic below or type a question.',
    'Hallo! Fragen Sie nach Siddharths Erfahrung, KI-Arbeit, Fähigkeiten, Studium oder Projekten. Wählen Sie unten ein Thema oder tippen Sie eine Frage.'));
  $('#chat-form').addEventListener('submit', e => {
    e.preventDefault();
    const input = $('input', e.target);
    ask(input.value.trim());
    input.value = '';
    input.focus();
  });
  $$('.chat-options button').forEach(b => b.addEventListener('click', () => ask(b.textContent)));
}

/* ---------- quick navigation (Cmd/Ctrl + K) ---------- */
// Titles and types in both languages; keywords hold English and German search words.
const COMMANDS = [
  { title: ['Run Code Mode on toy data', 'Code Mode mit Spieldaten ausprobieren'], type: ['Experiment', 'Experiment'], keywords: 'agentic ai mcp sandbox tokens code mode ki agent', lab: 'codemode' },
  { title: ['Ask the robot arm for a tool', 'Den Roboterarm nach einem Werkzeug fragen'], type: ['Experiment', 'Experiment'], keywords: 'robot arm 3d simulation ka:ignite kit piezo pizza three.js physics voice e-stop roboter werkzeug', lab: 'arm' },
  { title: ['Check a wind-farm task', 'Windpark-Aufgabe prüfen'], type: ['Experiment', 'Experiment'], keywords: 'safewindow safety siemens hackstem weather go delay no-go rules sicherheit wetter regeln', lab: 'safewindow' },
  { title: ['Tune request performance', 'Request-Performance optimieren'], type: ['Experiment', 'Experiment'], keywords: 'backend network api java latency performance netzwerk latenz', lab: 'requests' },
  { title: ['Ask about Siddharth', 'Fragen zu Siddharth'], type: ['Guided assistant', 'Assistent'], keywords: 'chat resume questions background lebenslauf fragen', lab: 'ask' },
  { title: ['Code Mode case study', 'Projekt: Code Mode'], type: ['Recent project', 'Aktuelles Projekt'], keywords: 'hackathon agentic ai mcp anythingmcp black forest ki', target: '#code-mode' },
  { title: ['Recent projects', 'Aktuelle Projekte'], type: ['Projects', 'Projekte'], keywords: 'robot arm ka:ignite safewindow siemens hackstem intent youtube extension roboter', target: '#projects' },
  { title: ['Work experience', 'Berufserfahrung'], type: ['Section', 'Abschnitt'], keywords: 'frontend vue typescript java career aio tests jira erfahrung arbeit', target: '#work' },
  { title: ['About, education and skills', 'Über mich, Studium und Fähigkeiten'], type: ['Section', 'Abschnitt'], keywords: 'education msc darmstadt background skills stack tools studium fähigkeiten', target: '#about' },
  { title: ['Earlier hardware projects', 'Frühere Hardware-Projekte'], type: ['Projects', 'Projekte'], keywords: 'printer robot ar hardware drucker roboter', target: '#earlier' },
  { title: ['Get in touch', 'Kontakt aufnehmen'], type: ['Contact', 'Kontakt'], keywords: 'email hire werkstudent working student internship kontakt praktikum', target: '#contact' },
  { title: ['Download résumé', 'Lebenslauf herunterladen'], type: ['PDF', 'PDF'], keywords: 'cv resume download lebenslauf', href: 'assets/Resume_Siddharth_Agarwal.pdf' }
];
const command = $('#command-dialog'), search = $('#command-search'), results = $('#command-results');
let commandTrigger = null;
const pick = pair => tr(pair[0], pair[1]);

function renderCommands() {
  const query = search.value.toLowerCase().trim();
  const matches = COMMANDS.filter(c => `${c.title.join(' ')} ${c.type.join(' ')} ${c.keywords}`.toLowerCase().includes(query));
  results.replaceChildren();
  if (!matches.length) {
    const p = document.createElement('p');
    p.textContent = tr('No match. Try “game”, “AI” or “contact”.', 'Kein Treffer. Versuchen Sie „Spiel“, „KI“ oder „Kontakt“.');
    p.className = 'muted';
    results.append(p);
  }
  for (const item of matches) {
    const b = document.createElement('button');
    b.type = 'button';
    b.innerHTML = `<span>${esc(pick(item.title))}</span><small>${esc(pick(item.type))}</small>`;
    b.addEventListener('click', () => {
      command.close();
      if (item.lab) openLab(item.lab, commandTrigger, item.tab);
      else if (item.target) scrollToEl($(item.target));
      else { const a = document.createElement('a'); a.href = item.href; a.download = ''; a.click(); }
    });
    results.append(b);
  }
}
function openCommands() {
  if (dialog.open) return;
  commandTrigger = document.activeElement;
  search.value = '';
  renderCommands();
  command.showModal();
  search.focus();
}
$('#open-commands').addEventListener('click', openCommands);
$('#close-commands').addEventListener('click', () => command.close());
command.addEventListener('close', () => { if (!dialog.open) commandTrigger?.focus?.(); });
command.addEventListener('click', e => {
  if (e.target !== command) return;
  const r = command.getBoundingClientRect();
  if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) command.close();
});
search.addEventListener('input', renderCommands);
command.addEventListener('keydown', e => {
  const buttons = $$('button', results), i = buttons.indexOf(document.activeElement);
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
    e.preventDefault();
    if (!buttons.length) return;
    const forward = e.key === 'ArrowDown';
    const next = i < 0 ? (forward ? 0 : buttons.length - 1)
      : (i + (forward ? 1 : -1) + buttons.length) % buttons.length;
    buttons[next].focus();
  } else if (e.key === 'Enter' && document.activeElement === search) {
    e.preventDefault();
    buttons[0]?.click();
  }
});
document.addEventListener('keydown', e => {
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
    e.preventDefault();
    command.open ? command.close() : openCommands();
  }
});
