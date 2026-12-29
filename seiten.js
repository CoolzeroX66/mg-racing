// Seiten und Bedienung. Rechen- und Importlogik steht in app.js (wird danach geladen).
const APP_VERSION = '2.1';
const esc = value => String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]));
const idOf = driver => String(driver.id || driver.number);
const chosenDrivers = () => data.drivers.filter(driver => data.dashboardDrivers.map(String).includes(idOf(driver)));
const isMe = driver => idOf(driver) === String(data.myDriverId);
const pageHead = (title, intro = '', action = '') => `<header class="page-head"><div><h1>${title}</h1>${intro ? `<p>${intro}</p>` : ''}</div>${action}</header>`;
const backButton = '<button type="button" class="back-button" data-view="mehr">‹ Mehr</button>';

// --- Anzeige: neu aufbauen nur bei echter Aenderung und nie waehrend einer Beruehrung, sonst gehen Tipps verloren ---
let painted = null;
let pointerDown = false;
document.addEventListener('pointerdown', () => { pointerDown = true; }, true);
['pointerup', 'pointercancel'].forEach(type => document.addEventListener(type, () => setTimeout(() => { pointerDown = false; }, 60), true));
function paint(html) {
  if (html !== painted && !(pointerDown && painted !== null)) {
    const open = [...app.querySelectorAll('details[data-keep][open]')].map(item => item.dataset.keep);
    app.innerHTML = html;
    painted = html;
    app.querySelectorAll('details[data-keep]').forEach(item => { if (open.includes(item.dataset.keep)) item.open = true; });
  }
  updateLive();
}
function countdownLabel(seconds) {
  if (seconds <= 0) return 'Jetzt';
  if (seconds >= 172800) return `${Math.floor(seconds / 86400)} Tage`;
  const pad = value => String(value).padStart(2, '0');
  if (seconds >= 3600) return `${Math.floor(seconds / 3600)}:${pad(Math.floor((seconds % 3600) / 60))} Std`;
  return `${Math.floor(seconds / 60)}:${pad(seconds % 60)} Min`;
}
function updateLive() {
  const now = currentRaceSeconds();
  document.querySelectorAll('[data-countdown]').forEach(el => { const text = countdownLabel(Number(el.dataset.countdown) - now); if (el.textContent !== text) el.textContent = text; });
  document.querySelectorAll('[data-clock]').forEach(el => { el.textContent = currentRaceTime(); });
}

const PAGES = {
  start: () => startPage(), dashboard: () => heutePage(), zeitplan: () => schedulePage(), reifen: () => tyrePage(), analysis: () => analysisPage(),
  mehr: () => morePage(), edit: () => raceForm(false), neu: () => raceForm(true), import: () => importPage(), fahrer: () => driversPage(), fertig: () => readyPage(),
  settings: () => settingsPage(), tester: () => testerPage(), packliste: () => packPage(), notizen: () => notesPage(), notiz: () => notePage(), sicherung: () => backupPage(), hilfe: () => helpPage()
};
const NEEDS_RACE = ['dashboard', 'zeitplan', 'analysis', 'edit', 'import', 'fahrer', 'fertig'];
const MAIN_TABS = ['dashboard', 'zeitplan', 'reifen', 'analysis', 'mehr'];
let guided = false;
function render() {
  painted = null;
  let page = view.startsWith('analysis') ? 'analysis' : view;
  if (!PAGES[page] || (!data.renntag && NEEDS_RACE.includes(page))) page = 'start';
  document.body.dataset.page = page;
  const tab = MAIN_TABS.includes(page) ? page : page === 'start' ? 'dashboard' : 'mehr';
  document.querySelectorAll('.tab').forEach(button => { const active = button.dataset.view === tab; button.classList.toggle('active', active); if (active) button.setAttribute('aria-current', 'page'); else button.removeAttribute('aria-current'); });
  PAGES[page]();
  updateLive();
}
function go(target) {
  if (MAIN_TABS.includes(target)) guided = false;
  view = target;
  sheetRun = null;
  renderSheet();
  render();
  window.scrollTo(0, 0);
}
function pickFile(settings) {
  const input = document.querySelector('#file-input');
  delete input.dataset.analysisImport;
  Object.assign(input.dataset, settings);
  input.click();
}
// Eine zentrale Klick-Behandlung: funktioniert auf jeder Seite, auch nach einem Neuaufbau
document.addEventListener('click', event => {
  const el = event.target.closest('[data-view],[data-import-type],[data-analysis-import],[data-driver],[data-shift-run],[data-reset-run],[data-dismiss-warning],[data-pick-tyre],[data-open-shift],[data-close-sheet],[data-shift-scope],[data-note],[data-filter],[data-clock-off]');
  if (!el || el.disabled) return;
  const d = el.dataset;
  if (d.view) go(d.view);
  else if (d.importType) pickFile({ importType: d.importType });
  else if (d.analysisImport) pickFile({ analysisImport: d.analysisImport });
  else if (d.driver) toggleDriver(d.driver);
  else if (d.shiftRun) shiftRuns(d.shiftRun, Number(d.shiftMinutes));
  else if (d.resetRun) shiftRuns(d.resetRun, null);
  else if (d.dismissWarning) { d.dismissWarning.split('\n').forEach(key => dismissedWarnings.add(key)); checkAlarms(); }
  else if (d.pickTyre) selectTyreForRun(d.pickRun, Number(d.pickTyre), d.pickClass);
  else if (d.openShift) { sheetRun = d.openShift; renderSheet(); }
  else if (d.closeSheet !== undefined) { sheetRun = null; renderSheet(); }
  else if (d.shiftScope) { shiftScope = d.shiftScope; renderSheet(); render(); }
  else if (d.note) { noteKey = d.note; noteBack = view; go('notiz'); }
  else if (d.filter) { scheduleFilter = d.filter; render(); }
  else if (d.clockOff !== undefined) { data.clock.testMode = false; save(); render(); toast('Die App nutzt wieder die echte Uhrzeit.'); }
});
function tick() {
  processTyreCounts();
  checkAlarms();
  if (view === 'dashboard' || view === 'zeitplan') { if (data.renntag) PAGES[view](); } else updateLive();
}

// --- Alarme: laufen auf jeder Seite und fuer jeden ausgewaehlten Fahrer ---
const TECH_SECONDS = 300;
function tasksFor() {
  const settings = data.alarmSettings;
  return [
    { type: 'tyres', lead: settings.greaseLeadSeconds, text: 'Reifen schmieren/Heizen', className: 'tyre-warning' },
    ...(settings.extraEnabled ? [{ type: 'extra', lead: settings.extraLeadSeconds, text: settings.extraText || 'Zusatzalarm', className: 'extra-warning' }] : []),
    { type: 'technical', lead: TECH_SECONDS, text: 'Technische Abnahme', className: 'technical-warning' }
  ].sort((a, b) => b.lead - a.lead);
}
// Aktuelle Aufgabe = die zuletzt faellig gewordene; so verdeckt ein frueher Zusatzalarm nicht den Reifen-Alarm
function warningForRun(run) {
  const seconds = scheduleSeconds(run.start) - currentRaceSeconds();
  if (seconds <= 0) return null;
  const due = tasksFor().filter(task => seconds <= task.lead);
  if (!due.length) return null;
  const last = due[due.length - 1];
  const same = due.filter(task => task.lead === last.lead);
  return { ...last, text: same.map(task => task.text).join(' + ') };
}
function groupedRuns(drivers) {
  const runs = new Map();
  drivers.forEach(driver => driverSchedule(driver).forEach(run => { const key = scheduleKey(run); if (!runs.has(key)) runs.set(key, { key, run, drivers: [] }); runs.get(key).drivers.push(driver); }));
  return [...runs.values()].sort((a, b) => scheduleSeconds(a.run.start) - scheduleSeconds(b.run.start));
}
let shownAlarm = '';
function checkAlarms() {
  const layer = document.querySelector('#alarm-layer');
  const due = !data.renntag ? [] : groupedRuns(chosenDrivers()).map(item => ({ ...item, warning: warningForRun(item.run) })).filter(item => item.warning);
  const keys = new Set(due.map(item => `${item.key}|${item.warning.type}`));
  // Rutscht ein Lauf nach hinten, darf sein Alarm spaeter noch einmal kommen
  [warningHistory, dismissedWarnings].forEach(set => [...set].forEach(key => { if (!keys.has(key)) set.delete(key); }));
  due.forEach(item => { if (!dismissedWarnings.has(`${item.key}|${item.warning.type}`)) triggerWarning(item.run, item.warning); });
  const open = due.filter(item => !dismissedWarnings.has(`${item.key}|${item.warning.type}`));
  const html = open.length ? `<div class="alarm-backdrop"><div class="alarm-card ${open[0].warning.className}" role="alertdialog" aria-modal="true" aria-label="Alarm"><span class="alarm-kicker">Jetzt</span>${open.map(item => `<div class="alarm-item"><strong>${esc(item.warning.text)}</strong><span>${item.drivers.map(driver => esc(driver.name)).join(' · ')}</span><span>${esc(item.run.cls)} · ${esc(scheduleLabel(item.run))} · Start ${item.run.start} Uhr</span><span class="alarm-count" data-countdown="${scheduleSeconds(item.run.start)}"></span></div>`).join('')}<button type="button" data-dismiss-warning="${esc(open.map(item => `${item.key}|${item.warning.type}`).join('\n'))}">Verstanden</button></div></div>` : '';
  if (html !== shownAlarm && !(pointerDown && html && shownAlarm)) { layer.innerHTML = html; shownAlarm = html; }
  if (html) updateLive();
}
const soundReady = () => data.alarmSettings.toneMode === 'mp3' && alarmAudioUrl ? alarmAudioUnlocked : audioContext?.state === 'running';

// --- Zeitverschiebung ---
let shiftScope = 'all';
let sheetRun = null;
const runByKey = key => data.schedule.find(entry => scheduleKey(entry) === key);
function shiftRuns(key, minutes) {
  const base = runByKey(key);
  if (!base) return;
  const start = adjustedSchedule(base).start;
  const targets = shiftScope === 'one' ? [base] : data.schedule.filter(entry => { const run = adjustedSchedule(entry); return entry === base || (run.start >= start && scheduleState(run).className === 'upcoming'); });
  targets.forEach(entry => {
    const id = scheduleKey(entry);
    if (minutes === null) delete data.scheduleAdjustments[id]; else data.scheduleAdjustments[id] = (data.scheduleAdjustments[id] || 0) + minutes;
  });
  save();
  checkAlarms();
  render();
  renderSheet();
  const who = targets.length === 1 ? 'Dieser Lauf' : `Dieser und ${targets.length - 1} folgende Läufe`;
  toast(minutes === null ? `${who}: zurück auf Plan.` : `${who}: ${minutes > 0 ? '+' : '−'}${Math.abs(minutes)} Min.`);
}
function shiftControls(key) {
  const base = runByKey(key);
  if (!base) return '';
  const run = adjustedSchedule(base);
  const offset = data.scheduleAdjustments[key] || 0;
  const button = (minutes, label) => `<button type="button" data-shift-run="${esc(key)}" data-shift-minutes="${minutes}">${label}</button>`;
  const scope = (value, label) => `<button type="button" class="${shiftScope === value ? 'active' : ''}" aria-pressed="${shiftScope === value}" data-shift-scope="${value}">${label}</button>`;
  return `<div class="shift"><div class="shift-head"><strong>Zeit verschieben</strong>${offset ? `<span class="delay">${offset > 0 ? '+' : '−'}${Math.abs(offset)} Min · Plan ${base.start}</span><button type="button" class="text-button" data-reset-run="${esc(key)}">Auf Plan zurück</button>` : `<span>${run.start} Uhr, wie geplant</span>`}</div><div class="segmented">${scope('all', 'Alle folgenden Läufe')}${scope('one', 'Nur dieser Lauf')}</div><div class="shift-buttons">${button(-5, '−5 Min')}${button(-1, '−1 Min')}${button(1, '+1 Min')}${button(5, '+5 Min')}</div></div>`;
}
function renderSheet() {
  const layer = document.querySelector('#sheet-layer');
  const base = sheetRun && runByKey(sheetRun);
  layer.innerHTML = base ? `<div class="sheet-backdrop"><div class="sheet" role="dialog" aria-modal="true" aria-label="Zeit verschieben"><h2>${esc(base.cls)} · ${esc(groupLabel(base.group))} · ${esc(scheduleLabel(base))}</h2>${shiftControls(sheetRun)}<button type="button" class="primary-button" data-close-sheet>Fertig</button></div></div>` : '';
}

// --- Heute ---
const namesOf = item => item.drivers.map(driver => `${esc(driver.name)}${isMe(driver) ? ' <span class="me-badge">Ich</span>' : ''}`).join(' · ');
const runText = run => `${esc(run.cls)} · ${esc(groupLabel(run.group))} · ${esc(scheduleLabel(run))}`;
const noteButton = item => item.drivers.some(isMe) ? `<button type="button" class="small-button" data-note="${esc(raceDayRunKey(item.run))}">${data.setupNotes[raceDayRunKey(item.run)] ? '✓ Notiz' : 'Notiz'}</button>` : '';
function runRow(item, withShift = true) {
  const state = scheduleState(item.run);
  const offset = data.scheduleAdjustments[item.key] || 0;
  const status = state.className === 'upcoming' ? `<span class="row-count" data-countdown="${scheduleSeconds(item.run.start)}"></span>` : `<span class="row-state">${state.label}</span>`;
  return `<div class="run-row ${state.className} ${item.drivers.length ? 'is-mine' : ''}"><div class="run-time">${item.run.start}${offset ? `<small>${offset > 0 ? '+' : '−'}${Math.abs(offset)} Min</small>` : ''}</div><div class="run-main"><strong>${runText(item.run)}</strong>${item.drivers.length ? `<span>${namesOf(item)}</span>` : ''}</div>${status}<div class="run-actions">${noteButton(item)}${withShift && state.className === 'upcoming' ? `<button type="button" class="small-button" data-open-shift="${esc(item.key)}">Zeit ändern</button>` : ''}</div></div>`;
}
function taskTrack(run) {
  const start = scheduleSeconds(run.start);
  const now = currentRaceSeconds();
  const current = warningForRun(run);
  const time = seconds => { const minutes = Math.floor((((seconds % 86400) + 86400) % 86400) / 60); return `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`; };
  const steps = [...tasksFor().map(task => ({ text: task.text, at: start - task.lead, state: current?.lead === task.lead ? 'now' : now >= start - task.lead ? 'done' : '' })), { text: 'Start', at: start, state: now >= start ? 'now' : '' }];
  return `<ol class="tasks">${steps.map(step => `<li class="${step.state}"><b>${time(step.at)}</b><span>${esc(step.text)}</span></li>`).join('')}</ol>`;
}
function notices(selected) {
  const list = [];
  const offset = raceDayOffset();
  if (data.clock.testMode) list.push('<div class="notice warn"><span>Test-Uhrzeit ist an. Alarme richten sich nicht nach der echten Uhr.</span><button type="button" class="secondary-button" data-clock-off>Echte Uhrzeit nutzen</button></div>');
  if (offset) list.push(`<div class="notice ${offset > 0 ? 'warn' : ''}"><span>${offset > 0 ? `Dieser Renntag war am ${esc(data.renntag.date)}.` : offset === -1 ? 'Der Renntag ist morgen. Alles ist vorbereitet, der Countdown läuft schon.' : `Der Renntag ist in ${-offset} Tagen.`}</span><button type="button" class="secondary-button" data-view="${offset > 0 ? 'neu' : 'packliste'}">${offset > 0 ? 'Neuer Renntag' : 'Packliste öffnen'}</button></div>`);
  const hints = new Map();
  selected.forEach(driver => { const hint = finalPhaseHint([driver]); if (hint && offset <= 0) hints.set(hint.type, hint); });
  hints.forEach(hint => list.push(`<div class="notice action"><span>${hint.text}</span><button type="button" class="primary-button" data-import-type="${hint.type}">${hint.button}</button></div>`));
  if (selected.length && data.schedule.length && !soundReady()) list.push('<div class="notice"><span>Der Alarmton ist noch aus. Tippe einmal auf den Bildschirm, dann ist er an.</span></div>');
  return list.join('');
}
function heutePage() {
  const selected = chosenDrivers();
  const items = groupedRuns(selected);
  const open = items.filter(item => scheduleState(item.run).className !== 'finished');
  const done = items.filter(item => scheduleState(item.run).className === 'finished');
  const next = open[0];
  let hero;
  if (next) {
    const running = scheduleState(next.run).className === 'running';
    const warning = warningForRun(next.run);
    hero = `<section class="hero ${warning ? warning.className : ''} ${running ? 'is-running' : ''}"><div class="hero-main"><span class="hero-kicker">${running ? 'Läuft gerade' : 'Nächster Lauf startet in'}</span><strong class="hero-count" ${running ? '' : `data-countdown="${scheduleSeconds(next.run.start)}"`}>${running ? `bis ${next.run.end}` : ''}</strong><span class="hero-start">Start ${next.run.start} Uhr</span></div><div class="hero-info"><strong>${namesOf(next)}</strong><span>${runText(next.run)}</span>${noteButton(next)}</div>${taskTrack(next.run)}${shiftControls(next.key)}</section>`;
  } else {
    const [title, text, target, button] = !data.drivers.length ? ['Fahrer fehlen noch', 'Lies die Gruppeneinteilung vom Veranstalter ein.', 'import', 'PDFs einlesen']
      : !selected.length ? ['Wen willst du begleiten?', 'Wähle dich und bis zu zwei weitere Fahrer aus.', 'fahrer', 'Fahrer auswählen']
      : !data.schedule.length ? ['Der Zeitplan fehlt noch', 'Danach siehst du hier den Countdown zu deinem Lauf.', 'import', 'Zeitplan einlesen']
      : !items.length ? ['Kein Lauf gefunden', 'Im Zeitplan steht kein Lauf für deine Fahrer. Prüfe Auswahl und PDFs.', 'import', 'PDFs prüfen']
      : ['Alle Läufe beendet', 'Zeit für die Auswertung.', 'analysis', 'Zur Analyse'];
    hero = `<section class="hero empty"><h2>${title}</h2><p>${text}</p><button type="button" class="primary-button" data-view="${target}">${button}</button></section>`;
  }
  // Fahrer, die nicht im naechsten Lauf starten, bekommen ihren eigenen Countdown
  const others = next ? selected.filter(driver => !next.drivers.includes(driver)).map(driver => {
    const item = open.find(entry => entry.drivers.includes(driver));
    return `<div class="driver-tile"><strong>${esc(driver.name)}${isMe(driver) ? ' <span class="me-badge">Ich</span>' : ''}</strong>${item ? (scheduleState(item.run).className === 'running' ? '<b>Läuft gerade</b>' : `<b data-countdown="${scheduleSeconds(item.run.start)}"></b>`) + `<span>Start ${item.run.start} Uhr</span><span>${runText(item.run)}</span>` : '<b>Fertig</b><span>Alle Läufe beendet</span>'}</div>`;
  }).join('') : '';
  const me = myDriver();
  let tyres = '';
  if (me && selected.includes(me) && next) {
    const runs = driverSchedule(me);
    const picks = [...new Set(runs.map(run => run.cls))].map(cls => { const own = runs.filter(run => run.cls === cls); const run = own.find(entry => scheduleState(entry).className !== 'finished') || own[own.length - 1]; return { cls, html: tyrePickerMarkup(me, run) }; }).filter(pick => pick.html);
    if (picks.length) tyres = `<section class="panel"><h2>Meine Reifen</h2>${picks.map(pick => `<div class="tyre-class"><h3>${esc(pick.cls)}</h3>${pick.html}</div>`).join('')}</section>`;
  } else if (!me && selected.length) tyres = '<section class="panel"><h2>Meine Reifen</h2><p>Sag der App, welcher Fahrer du bist. Dann kannst du hier Reifen wählen.</p><button type="button" class="secondary-button" data-view="fahrer">Das bin ich …</button></section>';
  const rest = open.slice(1);
  const place = [data.renntag.date, data.renntag.place].filter(Boolean).map(esc).join(' · ');
  paint(`<header class="today-head"><div><h1>${esc(data.renntag.name)}</h1><p>${place}</p></div><div class="clock"><small>Uhrzeit</small><strong data-clock></strong></div></header>${notices(selected)}${hero}${others || data.weatherSettings.enabled ? `<div class="tiles">${others}${weatherWidget()}</div>` : ''}${tyres}${rest.length ? `<section class="panel"><h2>Danach</h2>${rest.map(item => runRow(item)).join('')}</section>` : ''}${done.length ? `<details class="panel" data-keep="done"><summary>Beendete Läufe (${done.length})</summary>${done.map(item => runRow(item)).join('')}</details>` : ''}`);
}

// --- Zeitplan ---
let scheduleFilter = 'mine';
function schedulePage() {
  if (!data.schedule.length) return paint(`${pageHead('Zeitplan')}<section class="panel empty-panel"><h2>Noch kein Zeitplan</h2><p>Lies das PDF vom Veranstalter ein.</p><button type="button" class="primary-button" data-import-type="zeitplan">Zeitplan-PDF auswählen</button></section>`);
  const mine = groupedRuns(chosenDrivers());
  const filter = mine.length ? scheduleFilter : 'all';
  const own = new Map(mine.map(item => [item.key, item]));
  const items = filter === 'mine' ? mine : data.schedule.map(adjustedSchedule).sort((a, b) => a.start.localeCompare(b.start)).map(run => own.get(scheduleKey(run)) || { key: scheduleKey(run), run, drivers: [] });
  const done = items.filter(item => scheduleState(item.run).className === 'finished');
  const open = items.filter(item => scheduleState(item.run).className !== 'finished');
  const button = (value, label) => `<button type="button" class="${filter === value ? 'active' : ''}" aria-pressed="${filter === value}" data-filter="${value}">${label}</button>`;
  paint(`${pageHead('Zeitplan', 'Verschiebungen sind schon eingerechnet.', '<div class="clock"><small>Uhrzeit</small><strong data-clock></strong></div>')}${mine.length ? `<div class="segmented">${button('mine', 'Meine Läufe')}${button('all', 'Alle Läufe')}</div>` : ''}${done.length ? `<details class="panel" data-keep="plan-done"><summary>Beendete Läufe (${done.length})</summary>${done.map(item => runRow(item)).join('')}</details>` : ''}<section class="panel">${open.map(item => runRow(item)).join('') || '<p>Alle Läufe sind beendet.</p>'}</section>`);
}

// --- Renntag einrichten: gefuehrt in vier Schritten, spaeter einzeln unter "Mehr" ---
function startPage() {
  app.innerHTML = `<section class="welcome"><img src="icons/icon-192.png" alt="" width="88" height="88"><h1>Willkommen an der Strecke</h1><p>In drei Schritten ist dein Renntag startklar. Die App zeigt dir danach, wann du dran bist, und erinnert dich rechtzeitig.</p><ol><li>Renntag benennen</li><li>PDFs vom Veranstalter einlesen</li><li>Dich als Fahrer auswählen</li></ol><button type="button" class="primary-button" data-view="neu">Renntag einrichten</button><button type="button" class="text-button" data-view="sicherung">Sicherung von einem anderen Gerät übernehmen</button></section>`;
}
const stepBar = active => guided ? `<ol class="steps">${['Renntag', 'PDFs', 'Fahrer', 'Fertig'].map((label, index) => `<li class="${index + 1 === active ? 'active' : index + 1 < active ? 'done' : ''}">${index + 1 < active ? '✓' : index + 1}<span>${label}</span></li>`).join('')}</ol>` : backButton;
const stepNav = (back, next, label = 'Weiter') => guided ? `<div class="step-nav">${back ? `<button type="button" class="secondary-button" data-view="${back}">Zurück</button>` : '<span></span>'}<button type="button" class="primary-button" data-view="${next}">${label}</button></div>` : '';
const todayIso = () => { const now = new Date(); return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`; };
const longDate = iso => { const [year, month, day] = iso.split('-').map(Number); return new Date(year, month - 1, day).toLocaleDateString('de-DE', { day: 'numeric', month: 'long', year: 'numeric' }); };
function raceForm(isNew) {
  const race = isNew ? {} : data.renntag;
  if (isNew) guided = true;
  const field = (id, label, value, placeholder) => `<label>${label}<input id="${id}" value="${esc(value)}" placeholder="${placeholder}" autocomplete="off"></label>`;
  app.innerHTML = `${stepBar(1)}${pageHead(isNew ? 'Neuer Renntag' : 'Renntag bearbeiten')}${isNew && data.renntag ? `<div class="notice warn"><span>Mit „Weiter“ ersetzt du „${esc(data.renntag.name)}“ samt Fahrern, Zeitplan und Ergebnissen. Reifen, Notizen, Packliste und Einstellungen bleiben.</span><button type="button" class="secondary-button" data-view="sicherung">Vorher sichern</button></div>` : ''}<form class="panel form" id="race-form">${field('race-name', 'Name der Veranstaltung', race.name || '', 'z. B. P&amp;W Cup, Lauf 4')}<label>Datum<input id="race-date" type="date" value="${isNew ? todayIso() : race.dateIso || ''}">${!isNew && !race.dateIso ? `<small>Bisher eingetragen: ${esc(race.date)}</small>` : ''}</label>${field('race-place', 'Ort (freiwillig)', race.place || '', 'z. B. Ems-Ring')}${field('race-organizer', 'Veranstalter (freiwillig)', race.organizer || '', 'z. B. MCC Rheda-Wiedenbrück')}<label>Belag<select id="race-surface"><option value="">Weiß ich noch nicht</option><option value="asphalt" ${race.surface === 'asphalt' ? 'selected' : ''}>Asphalt</option><option value="carpet" ${race.surface === 'carpet' ? 'selected' : ''}>Teppich</option></select><small>Die App warnt dich dann bei unpassenden Reifen.</small></label><button type="submit" class="primary-button">${isNew ? 'Weiter' : 'Speichern'}</button></form>`;
  document.querySelector('#race-form').onsubmit = event => {
    event.preventDefault();
    const value = id => document.querySelector(id).value.trim();
    const iso = value('#race-date');
    const updated = { ...race, name: value('#race-name') || 'Mein Renntag', date: iso ? longDate(iso) : race.date || 'Datum offen', dateIso: iso, place: value('#race-place'), organizer: value('#race-organizer'), surface: value('#race-surface') };
    if (isNew) return beginRace(updated);
    renameRaceKeys(data.renntag, updated);
    data.renntag = updated;
    save();
    go('dashboard');
    toast('Renntag gespeichert.');
  };
}
// Reifenwahl, Zaehler und Notizen haengen an Name und Datum und muessen beim Umbenennen mitgehen
function renameRaceKeys(before, after) {
  const oldPrefix = `${before.name}|${before.date}|`;
  const newPrefix = `${after.name}|${after.date}|`;
  if (oldPrefix === newPrefix) return;
  ['tyreSelections', 'tyreCounted', 'setupNotes'].forEach(store => Object.keys(data[store]).filter(key => key.startsWith(oldPrefix)).forEach(key => {
    const value = data[store][key];
    if (store === 'setupNotes') Object.assign(value, { race: after.name, date: after.date });
    data[store][newPrefix + key.slice(oldPrefix.length)] = value;
    delete data[store][key];
  }));
}
function beginRace(race) {
  const keys = [...KEEP_KEYS, 'alarmSettings', 'weatherSettings', 'nameCorrections', 'nameIgnored', 'myDriverName', 'favoriteNames'];
  const fresh = { ...emptyRaceData(), ...Object.fromEntries(keys.filter(key => data[key] !== undefined).map(key => [key, data[key]])), renntag: race };
  fresh.packList = data.packList.map(item => ({ ...item, done: false }));
  if (replaceData(fresh, Boolean(data.renntag))) { sessionStorage.setItem('mg-goto', 'import'); sessionStorage.setItem('mg-guided', '1'); window.location.reload(); }
}
// Tauscht den kompletten Datenstand aus. Der vorherige Stand bleibt fuer "Rueckgaengig" erhalten, wenn der Speicher reicht.
function replaceData(next, keepUndo) {
  const before = localStorage.getItem('mg-race-data');
  try {
    localStorage.removeItem('mg-race-data-vorher');
    localStorage.setItem('mg-race-data', JSON.stringify(next));
  } catch (error) {
    if (before) localStorage.setItem('mg-race-data', before);
    toast(`Nicht möglich: ${errorText(error)}`, true);
    return false;
  }
  if (keepUndo && before) try { localStorage.setItem('mg-race-data-vorher', before); } catch (error) { /* zu gross: dann ohne Rueckgaengig */ }
  saveLocked = true;
  return true;
}
function importPage() {
  const card = (type, title, text, info, optional) => `<section class="panel import-card ${info ? 'is-done' : ''}"><span class="import-mark">${info ? '✓' : 'PDF'}</span><div><h2>${title}</h2><p>${text}</p><small>${info ? `${esc(info.fileName)} · ${formatStamp(info.importedAt)} Uhr` : optional ? 'Erst nach den Vorläufen nötig' : 'Fehlt noch'}</small></div><button type="button" class="${info || optional ? 'secondary-button' : 'primary-button'}" data-import-type="${type}">${info ? 'Neu einlesen' : 'PDF auswählen'}</button></section>`;
  app.innerHTML = `${stepBar(2)}${pageHead('PDFs einlesen', 'Du bekommst sie vom Veranstalter, oft per E-Mail oder auf der Webseite.')}${card('vorlauf', 'Gruppeneinteilung Vorlauf', `Wer fährt in welcher Gruppe?${data.drivers.length ? ` ${data.drivers.length} Fahrer erkannt.` : ''}`, data.imports.vorlauf)}${card('zeitplan', 'Zeitplan', `Wann startet welcher Lauf?${data.schedule.length ? ` ${scheduleSummary(data.schedule)} erkannt.` : ''}`, data.imports.zeitplan)}${card('finale', 'Gruppeneinteilung Finale', 'Kommt am Nachmittag. Die App erinnert dich daran.', data.imports.finale, true)}<p class="hint">Falsches Feld erwischt? Kein Problem, die App erkennt die Art der Datei selbst.</p>${stepNav('edit', 'fahrer')}`;
}
function driversPage() {
  const sorted = [...data.drivers].sort((a, b) => a.name.localeCompare(b.name, 'de-DE'));
  if (!sorted.length) { app.innerHTML = `${stepBar(3)}${pageHead('Fahrer auswählen')}<section class="panel empty-panel"><h2>Noch keine Fahrer</h2><p>Lies zuerst die Gruppeneinteilung ein.</p><button type="button" class="primary-button" data-view="import">PDFs einlesen</button></section>`; return; }
  const row = driver => { const active = data.dashboardDrivers.map(String).includes(idOf(driver)); return `<button type="button" class="driver-select ${active ? 'selected' : ''}" aria-pressed="${active}" data-driver="${esc(idOf(driver))}" data-name="${esc(driver.name.toLocaleLowerCase('de-DE'))}"><span><strong>${esc(driver.name)}</strong><small>${(driver.classes || [driver.cls]).map(esc).join(', ')}</small></span><span class="check">${active ? '✓' : '+'}</span></button>`; };
  const chosen = sorted.filter(driver => chosenDrivers().includes(driver));
  app.innerHTML = `${stepBar(3)}${pageHead('Fahrer auswählen')}<section class="panel form"><h2>Wer bist du?</h2><label>Dein Name<select id="my-driver"><option value="">Bitte wählen …</option>${sorted.map(driver => `<option value="${esc(idOf(driver))}" ${isMe(driver) ? 'selected' : ''}>${esc(driver.name)}</option>`).join('')}</select><small>Für dich gibt es zusätzlich Reifenwahl und Setup-Notizen.</small></label></section><section class="panel"><h2>Wen begleitest du? <span class="count">${chosen.length} von 3</span></h2>${chosen.map(row).join('') || '<p>Noch niemand ausgewählt.</p>'}<input id="driver-search" type="search" placeholder="Weitere Fahrer suchen …" aria-label="Fahrer suchen" value="${esc(driverQuery)}"><div id="driver-list">${sorted.filter(driver => !chosen.includes(driver)).map(row).join('')}</div></section>${stepNav('import', 'fertig')}`;
  const search = document.querySelector('#driver-search');
  const filter = () => { driverQuery = search.value; const query = driverQuery.trim().toLocaleLowerCase('de-DE'); document.querySelectorAll('#driver-list [data-name]').forEach(item => { item.hidden = !item.dataset.name.includes(query); }); };
  search.oninput = filter;
  filter();
  document.querySelector('#my-driver').onchange = event => {
    data.myDriverId = event.target.value || null;
    const driver = myDriver();
    const full = driver && !chosenDrivers().includes(driver) && data.dashboardDrivers.length >= 3;
    if (driver && !full && !chosenDrivers().includes(driver)) data.dashboardDrivers.push(data.myDriverId);
    rememberNames(); save(); render();
    if (full) toast('Du bist noch nicht in der Auswahl. Bitte einen der drei Fahrer entfernen.', true);
  };
}
let driverQuery = '';
function toggleDriver(id) {
  const active = data.dashboardDrivers.map(String).includes(String(id));
  if (!active && data.dashboardDrivers.length >= 3) return toast('Mehr als drei Fahrer gehen nicht. Entferne zuerst einen.', true);
  data.dashboardDrivers = active ? data.dashboardDrivers.filter(item => String(item) !== String(id)) : [...data.dashboardDrivers, id];
  if (!active) driverQuery = '';
  rememberNames(); save(); render();
}
// Namen merken, damit du dich am naechsten Renntag nicht erneut suchen musst
function rememberNames() {
  data.myDriverName = myDriver()?.name || '';
  data.favoriteNames = chosenDrivers().map(driver => driver.name);
}
function rematchDrivers() {
  const find = name => data.drivers.find(driver => driver.name.toLocaleLowerCase('de-DE') === correctedName(name).toLocaleLowerCase('de-DE'));
  if (!myDriver() && data.myDriverName) data.myDriverId = find(data.myDriverName) ? idOf(find(data.myDriverName)) : null;
  if (!data.dashboardDrivers.length) data.dashboardDrivers = (data.favoriteNames || []).map(find).filter(Boolean).map(idOf).slice(0, 3);
}
function readyPage() {
  const items = groupedRuns(chosenDrivers());
  const line = (ok, text, target, button) => `<li class="${ok ? 'ok' : ''}"><span>${ok ? '✓' : '!'}</span><div>${text}</div>${ok ? '' : `<button type="button" class="secondary-button" data-view="${target}">${button}</button>`}</li>`;
  app.innerHTML = `${stepBar(4)}${pageHead(items.length ? 'Alles bereit' : 'Fast fertig')}<ul class="panel checklist">${line(data.drivers.length, data.drivers.length ? `${data.drivers.length} Fahrer eingelesen` : 'Die Gruppeneinteilung fehlt', 'import', 'Einlesen')}${line(data.schedule.length, data.schedule.length ? `Zeitplan: ${scheduleSummary(data.schedule)}` : 'Der Zeitplan fehlt', 'import', 'Einlesen')}${line(chosenDrivers().length, chosenDrivers().length ? `Ausgewählt: ${chosenDrivers().map(driver => esc(driver.name)).join(' · ')}` : 'Noch kein Fahrer ausgewählt', 'fahrer', 'Auswählen')}${items.length ? line(true, `${items.length} Läufe gefunden, der erste um ${items[0].run.start} Uhr`) : ''}</ul><section class="panel"><h2>Alarmton prüfen</h2><p>Teste ihn jetzt einmal und stelle das Gerät laut. Lass die App am Renntag offen, sonst kann sie dich nicht erinnern.</p><button type="button" class="secondary-button" data-tone>${alarmTestActive ? 'Alarm stoppen' : 'Alarm testen'}</button></section>${stepNav('fahrer', 'dashboard', 'Los geht’s')}`;
  document.querySelector('[data-tone]').onclick = toggleAlarmTest;
}

// --- Mehr ---
function morePage() {
  const tile = (target, title, text) => `<button type="button" class="more-tile" data-view="${target}"><strong>${title}</strong><span>${text}</span></button>`;
  const packed = data.packList.filter(item => item.done).length;
  const group = (title, tiles) => `<h2 class="group-title">${title}</h2><div class="more-grid">${tiles}</div>`;
  app.innerHTML = `${pageHead('Mehr')}${data.renntag ? group('Dieser Renntag', tile('import', 'PDFs einlesen', 'Einteilungen und Zeitplan') + tile('fahrer', 'Fahrer auswählen', `${data.dashboardDrivers.length} von 3 ausgewählt`) + tile('edit', 'Renntag bearbeiten', esc(data.renntag.name)) + tile('neu', 'Neuer Renntag', 'Den nächsten Renntag anlegen')) : group('Renntag', tile('neu', 'Neuer Renntag', 'In drei Schritten startklar'))}${group('Meine Helfer', tile('packliste', 'Packliste', `${packed} von ${data.packList.length} eingepackt`) + tile('notizen', 'Setup-Notizen', 'Was hat funktioniert?') + tile('sicherung', 'Sichern & übertragen', 'Zwischen PC und iPad'))}${group('App', tile('settings', 'Einstellungen', 'Alarm, Wetter, Reifen') + tile('hilfe', 'Hilfe', 'Kurz erklärt') + tile('tester', 'Für Tester', data.clock.testMode ? 'Test-Uhrzeit ist an' : 'Test-Uhrzeit'))}<p class="page-foot">Mega Godzilla Racing Manager · Version ${APP_VERSION}</p>`;
}
function helpPage() {
  app.innerHTML = `${backButton}${pageHead('Hilfe')}<section class="panel help"><h2>So läuft dein Renntag</h2><ol><li><b>Vorher:</b> Renntag anlegen, Gruppeneinteilung und Zeitplan einlesen, dich auswählen, Packliste abhaken.</li><li><b>An der Strecke:</b> App öffnen, einmal antippen (dann ist der Ton an) und „Heute“ offen lassen.</li><li><b>Der Plan verspätet sich:</b> Unter „Heute“ auf +1 oder +5 Min tippen. Alle folgenden Läufe rücken mit.</li><li><b>Nach dem Lauf:</b> „Notiz“ antippen und festhalten, wie sich das Auto fuhr.</li><li><b>Nach den Vorläufen:</b> Die App bittet dich um die Finaleinteilung.</li></ol></section><section class="panel help"><h2>Kein Alarm zu hören?</h2><p>Prüfe Lautstärke und Stummschaltung. Die App muss offen und der Bildschirm an sein. Unter Einstellungen kannst du den Ton testen.</p></section><section class="panel help"><h2>Wo sind meine Daten?</h2><p>Nur auf diesem Gerät. Mit „Sichern &amp; übertragen“ bringst du sie auf ein anderes. Dort werden dabei alle vorhandenen Daten ersetzt.</p><p>Auf dem iPad: Starte die App immer über das Symbol auf dem Home-Bildschirm. In Safari siehst du andere Daten.</p></section><section class="panel help"><h2>Mengen beim Händler</h2><p>Am PC unter „Reifen“ auf „Mengen aktualisieren“ drücken. Beim ersten Mal vorher im Programmordner auf „bestand-knopf-einrichten“ doppelklicken. Aufs iPad kommen die Mengen mit „Sichern &amp; übertragen“.</p></section>`;
}
function testerPage() {
  app.innerHTML = `${backButton}${pageHead('Für Tester', 'Damit kannst du einen Renntag am Schreibtisch durchspielen.')}<section class="panel form"><h2>Test-Uhrzeit</h2><p>Die App nutzt gerade ${data.clock.testMode ? 'die Test-Uhrzeit' : 'die echte Uhrzeit'}: <strong data-clock></strong></p><label>Uhrzeit vorgeben<input id="test-time" type="time" value="${esc(data.clock.testTime)}"></label><button type="button" class="${data.clock.testMode ? 'secondary-button' : 'primary-button'}" data-toggle-clock>${data.clock.testMode ? 'Test-Uhrzeit ausschalten' : 'Test-Uhrzeit einschalten'}</button><small>Achtung: Auch im Test zählen beendete Läufe für deine Reifen mit.</small></section>`;
  document.querySelector('#test-time').onchange = event => { data.clock.testTime = event.target.value || '09:00'; data.clock.testTimeStartedAt = Date.now(); save(); render(); };
  document.querySelector('[data-toggle-clock]').onclick = () => { data.clock.testMode = !data.clock.testMode; data.clock.testTimeStartedAt = Date.now(); save(); render(); };
}
function settingsPage() {
  const alarm = data.alarmSettings;
  const weather = data.weatherSettings;
  const minutes = value => Math.round(value / 60);
  app.innerHTML = `${backButton}${pageHead('Einstellungen')}<section class="panel form"><h2>Alarme vor dem Start</h2><label>Reifen schmieren/Heizen<span class="stepper"><button type="button" data-lead="-1" aria-label="Eine Minute weniger">−</button><output>${minutes(alarm.greaseLeadSeconds)} Min</output><button type="button" data-lead="1" aria-label="Eine Minute mehr">+</button></span></label><p class="fixed-line">Technische Abnahme <b>5 Min</b></p><label class="switch"><input id="extra-on" type="checkbox" ${alarm.extraEnabled ? 'checked' : ''}><span>Eigener Zusatzalarm</span></label>${alarm.extraEnabled ? `<div class="form-row"><label>Text<input id="extra-text" maxlength="60" value="${esc(alarm.extraText)}"></label><label>Minuten vorher<input id="extra-minutes" type="number" inputmode="numeric" min="6" max="180" value="${minutes(alarm.extraLeadSeconds)}"></label></div>` : ''}</section><section class="panel form"><h2>Alarmton</h2><label>Ton<select id="tone-mode"><option value="built-in">Sirene</option><option value="mp3" ${alarm.toneMode === 'mp3' ? 'selected' : ''}>Eigene MP3-Datei</option></select></label>${alarm.toneMode === 'mp3' ? `<div class="form-row"><span>${esc(alarm.mp3Name) || 'Noch keine MP3 gewählt, bis dahin läuft die Sirene.'}</span><button type="button" class="secondary-button" data-mp3>MP3 auswählen</button></div>` : ''}<label>Lautstärke <output id="volume-value">${Math.round(alarm.volume * 100)} %</output><input id="volume" type="range" min="0" max="100" value="${Math.round(alarm.volume * 100)}"></label><button type="button" class="secondary-button" data-tone>${alarmTestActive ? 'Alarm stoppen' : 'Alarm testen'}</button></section><section class="panel form"><h2>Wetter</h2><label class="switch"><input id="weather-on" type="checkbox" ${weather.enabled ? 'checked' : ''}><span>Wetter unter „Heute“ anzeigen</span></label>${weather.enabled ? `<form id="weather-form" class="form-row"><label>Ort<input id="weather-place" value="${esc(weather.location || data.renntag?.place)}" placeholder="z. B. Rheda-Wiedenbrück"></label><button class="secondary-button">Ort suchen</button></form><small>${weather.locationName ? `Gefunden: ${esc(weather.locationName)}` : 'Noch kein Ort festgelegt'} · Daten von Open-Meteo</small>` : ''}</section><section class="panel form"><h2>Reifen</h2><div class="form-row"><label>Warnung ab Läufen<input id="tyre-wear-runs" type="number" inputmode="numeric" min="0" max="200" value="${data.tyreSettings.wearRuns}"><small>0 = keine Warnung</small></label><label>Erlaubte Sätze je Klasse<input id="tyre-class-limit" type="number" inputmode="numeric" min="0" max="20" value="${data.tyreSettings.classLimit}"><small>0 = kein Limit (TOS: 2)</small></label></div></section><section class="panel danger-zone"><h2>Renntag löschen</h2><p>Löscht Renntag, Fahrer, Zeitplan und Ergebnisse, außerdem Alarm- und Wetter-Einstellungen. Reifen, Notizen und Packliste bleiben.</p><button type="button" class="danger-button" data-clear>Renntag-Daten löschen</button></section>`;
  const on = (selector, type, handler) => { const el = document.querySelector(selector); if (el) el[type] = handler; };
  const number = (input, min, max, fallback) => Math.max(min, Math.min(max, Number.isNaN(parseInt(input.value, 10)) ? fallback : parseInt(input.value, 10)));
  document.querySelectorAll('[data-lead]').forEach(button => button.onclick = () => { alarm.greaseLeadSeconds = Math.max(360, Math.min(10800, alarm.greaseLeadSeconds + Number(button.dataset.lead) * 60)); save(); render(); });
  on('#extra-on', 'onchange', event => { alarm.extraEnabled = event.target.checked; save(); render(); });
  on('#extra-text', 'oninput', event => { alarm.extraText = event.target.value.slice(0, 60); save(); });
  on('#extra-minutes', 'onchange', event => { alarm.extraLeadSeconds = number(event.target, 6, 180, 10) * 60; save(); render(); });
  on('#tone-mode', 'onchange', event => { alarm.toneMode = event.target.value; if (alarm.toneMode === 'mp3' && alarm.mp3DataUrl) alarmAudioUrl = alarm.mp3DataUrl; save(); render(); });
  on('[data-mp3]', 'onclick', () => document.querySelector('#alarm-file-input').click());
  on('#volume', 'oninput', event => { alarm.volume = Number(event.target.value) / 100; document.querySelector('#volume-value').textContent = `${event.target.value} %`; save(); });
  on('[data-tone]', 'onclick', toggleAlarmTest);
  on('#weather-on', 'onchange', event => { weather.enabled = event.target.checked; save(); fetchWeather(); render(); });
  on('#weather-form', 'onsubmit', async event => {
    event.preventDefault();
    const place = document.querySelector('#weather-place').value.trim();
    if (!place) return toast('Bitte einen Ort eingeben.');
    try {
      const found = await geocodeLocation(place);
      data.weatherSettings = { ...data.weatherSettings, location: place, ...found };
      data.weatherCache = null;
      save(); fetchWeather(true); render();
      toast(`Ort gefunden: ${found.locationName}`);
    } catch (error) { toast(`Ortssuche fehlgeschlagen: ${errorText(error)}`, true); }
  });
  on('#tyre-wear-runs', 'onchange', event => { data.tyreSettings.wearRuns = number(event.target, 0, 200, 0); save(); render(); });
  on('#tyre-class-limit', 'onchange', event => { data.tyreSettings.classLimit = number(event.target, 0, 20, 0); save(); render(); });
  on('[data-clear]', 'onclick', () => {
    if (!window.confirm('Renntag-Daten wirklich löschen?\n\nReifen, Notizen und Packliste bleiben erhalten.')) return;
    if (replaceData({ ...emptyRaceData(), ...Object.fromEntries(KEEP_KEYS.filter(key => data[key] !== undefined).map(key => [key, data[key]])) }, true)) window.location.reload();
  });
}

// --- Packliste ---
const defaultPackList = () => Object.entries({
  'Auto & Technik': ['Fahrzeug und Karosserie', 'Fernsteuerung', 'Transponder', 'Ersatzteile'],
  Strom: ['Fahrakkus', 'Ladegerät und Netzteil', 'LiPo-Taschen', 'Verlängerungskabel und Steckdosenleiste'],
  Reifen: ['Reifensätze', 'Reifenhaftmittel', 'Reifenwärmer'],
  Werkzeug: ['Schraubendreher und Schlüssel', 'Setup-Werkzeug und Waage', 'Kleber und Klebeband', 'Öle, Fett und Reiniger'],
  Fahrerlager: ['Tisch und Stuhl', 'Licht', 'Getränke und Essen', 'Nennung und Startgeld']
}).flatMap(([cat, items]) => items.map(text => ({ cat, text, done: false }))).map((item, index) => ({ id: index + 1, ...item }));
function packPage() {
  const list = data.packList;
  const cats = [...new Set(list.map(item => item.cat))];
  const done = list.filter(item => item.done).length;
  app.innerHTML = `${backButton}${pageHead('Packliste', list.length && done === list.length ? 'Alles eingepackt. Gute Fahrt!' : `${done} von ${list.length} eingepackt`)}<progress max="${list.length || 1}" value="${done}" aria-label="Eingepackt"></progress><form class="panel form-row" id="pack-form"><label>Etwas ergänzen<input id="pack-text" maxlength="80" placeholder="z. B. Regenschirm"></label><label>Bereich<select id="pack-cat">${[...new Set([...cats, 'Sonstiges'])].map(cat => `<option ${cat === packCat ? 'selected' : ''}>${esc(cat)}</option>`).join('')}</select></label><button class="primary-button">Hinzufügen</button></form>${cats.map(cat => `<section class="panel"><h2>${esc(cat)}</h2>${list.filter(item => item.cat === cat).map(item => `<div class="pack-row ${item.done ? 'done' : ''}"><label class="big-check"><input type="checkbox" data-pack="${item.id}" ${item.done ? 'checked' : ''}><span>${esc(item.text)}</span></label><button type="button" class="danger-link" data-pack-delete="${item.id}" aria-label="${esc(item.text)} löschen">✕</button></div>`).join('')}</section>`).join('')}${done ? '<p class="page-foot"><button type="button" class="secondary-button" data-pack-reset>Alle Häkchen entfernen</button></p>' : ''}`;
  document.querySelectorAll('[data-pack]').forEach(input => input.onchange = () => { list.find(item => String(item.id) === input.dataset.pack).done = input.checked; save(); render(); });
  document.querySelectorAll('[data-pack-delete]').forEach(button => button.onclick = () => { const item = list.find(entry => String(entry.id) === button.dataset.packDelete); if (!window.confirm(`„${item.text}“ von der Packliste löschen?`)) return; data.packList = list.filter(entry => entry !== item); save(); render(); });
  const reset = document.querySelector('[data-pack-reset]');
  if (reset) reset.onclick = () => { list.forEach(item => { item.done = false; }); save(); render(); };
  document.querySelector('#pack-form').onsubmit = event => {
    event.preventDefault();
    const text = document.querySelector('#pack-text').value.trim();
    if (!text) return toast('Bitte etwas eintragen.');
    packCat = document.querySelector('#pack-cat').value;
    list.push({ id: Math.max(0, ...list.map(item => Number(item.id) || 0)) + 1, cat: packCat, text, done: false });
    save(); render(); toast(`„${text}“ hinzugefügt.`);
  };
}
let packCat = 'Sonstiges';

// --- Setup-Notizen je Lauf ---
let noteKey = null;
let noteBack = 'notizen';
const NOTE_FEEL = ['Passt', 'Untersteuert', 'Übersteuert', 'Zu wenig Grip', 'Zu viel Grip'];
const noteCard = (key, note) => `<button type="button" class="note-card" data-note="${esc(key)}"><strong>${esc(note.label)}</strong><small>${esc(note.race)} · ${esc(note.date)}${note.tyre ? ` · Reifen ${esc(note.tyre)}` : ''}</small>${note.feel?.length ? `<span class="feel">${note.feel.map(esc).join(' · ')}</span>` : ''}${note.setup ? `<span>${esc(note.setup)}</span>` : ''}${note.text ? `<span>${esc(note.text)}</span>` : ''}</button>`;
function notesPage() {
  const me = myDriver();
  const runs = me && data.renntag ? driverSchedule(me) : [];
  const keys = new Set(runs.map(raceDayRunKey));
  const older = Object.entries(data.setupNotes).filter(([key]) => !keys.has(key)).sort((a, b) => b[1].at.localeCompare(a[1].at));
  const today = !data.renntag ? '' : !me ? '<section class="panel"><p>Sag der App zuerst, welcher Fahrer du bist.</p><button type="button" class="secondary-button" data-view="fahrer">Das bin ich …</button></section>' : `<section class="panel"><h2>Heute</h2>${runs.map(run => { const key = raceDayRunKey(run); return data.setupNotes[key] ? noteCard(key, data.setupNotes[key]) : `<button type="button" class="note-card is-empty" data-note="${esc(key)}"><strong>${run.start} · ${runText(run)}</strong><small>+ Notiz schreiben</small></button>`; }).join('') || '<p>Für dich ist noch kein Lauf im Zeitplan.</p>'}</section>`;
  app.innerHTML = `${backButton}${pageHead('Setup-Notizen', 'Halte nach jedem Lauf fest, was du geändert hast und wie sich das Auto fuhr.')}${today}${older.length ? `<section class="panel"><h2>Frühere Notizen</h2>${older.map(([key, note]) => noteCard(key, note)).join('')}</section>` : !data.renntag ? '<section class="panel empty-panel"><p>Noch keine Notizen. Sobald ein Renntag angelegt ist, kannst du zu jedem deiner Läufe eine schreiben.</p></section>' : ''}`;
}
function notePage() {
  const run = data.renntag && data.schedule.map(adjustedSchedule).find(entry => raceDayRunKey(entry) === noteKey);
  const saved = data.setupNotes[noteKey];
  if (!saved && !run) { view = 'notizen'; return notesPage(); }
  const tyre = run ? tyreById(data.tyreSelections[noteKey]) : null;
  const note = saved || { race: data.renntag.name, date: data.renntag.date, label: `${run.cls} · ${groupLabel(run.group)} · ${scheduleLabel(run)}`, cls: run.cls, feel: [], setup: '', text: '', at: '' };
  const previous = Object.entries(data.setupNotes).filter(([key, item]) => key !== noteKey && item.setup && item.cls === note.cls).sort((a, b) => b[1].at.localeCompare(a[1].at))[0]?.[1];
  app.innerHTML = `<button type="button" class="back-button" data-view="${noteBack === 'notiz' ? 'notizen' : esc(noteBack)}">‹ Fertig</button>${pageHead(esc(note.label), `${esc(note.race)} · ${esc(note.date)}${tyre ? ` · Reifen #${esc(tyre.tyreNo)}` : ''}`)}<section class="panel form"><h2>Wie fuhr sich das Auto?</h2><div class="chips">${NOTE_FEEL.map(feel => `<button type="button" aria-pressed="${note.feel.includes(feel)}" class="${note.feel.includes(feel) ? 'active' : ''}" data-feel="${feel}">${feel}</button>`).join('')}</div><label>Setup und Änderungen<textarea id="note-setup" rows="4" placeholder="z. B. Sturz hinten 2°, Feder vorne weicher">${esc(note.setup)}</textarea></label>${previous ? '<button type="button" class="secondary-button" data-copy-setup>Setup von der letzten Notiz übernehmen</button>' : ''}<label>Sonstiges<textarea id="note-text" rows="3" placeholder="z. B. Strecke wurde ab Minute 3 rutschig">${esc(note.text)}</textarea></label><small>Wird beim Tippen automatisch gespeichert.</small></section>${saved ? '<p class="page-foot"><button type="button" class="danger-link" data-note-delete>Notiz löschen</button></p>' : ''}`;
  const store = () => {
    note.at = new Date().toISOString();
    if (tyre) note.tyre = `#${tyre.tyreNo}`;
    if (!note.setup.trim() && !note.text.trim() && !note.feel.length) delete data.setupNotes[noteKey]; else data.setupNotes[noteKey] = note;
    save();
  };
  document.querySelector('#note-setup').oninput = event => { note.setup = event.target.value; store(); };
  document.querySelector('#note-text').oninput = event => { note.text = event.target.value; store(); };
  document.querySelectorAll('[data-feel]').forEach(button => button.onclick = () => { const feel = button.dataset.feel; note.feel = note.feel.includes(feel) ? note.feel.filter(item => item !== feel) : [...note.feel, feel]; store(); render(); });
  const copy = document.querySelector('[data-copy-setup]');
  if (copy) copy.onclick = () => { if (note.setup.trim() && !window.confirm('Den vorhandenen Setup-Text ersetzen?')) return; note.setup = previous.setup; store(); render(); };
  const remove = document.querySelector('[data-note-delete]');
  if (remove) remove.onclick = () => { if (!window.confirm('Diese Notiz löschen?')) return; delete data.setupNotes[noteKey]; save(); go('notizen'); };
}

// --- Sichern und zwischen Geraeten uebertragen ---
let pendingBackup = null;
const backupFacts = source => [source.renntag ? `Renntag: ${source.renntag.name} (${source.renntag.date})` : 'Kein Renntag', `${(source.drivers || []).length} Fahrer`, `${(source.schedule || []).length} Läufe`, `${(source.tyres || []).length} Reifensätze`, `${Object.keys(source.setupNotes || {}).length} Notizen`];
function backupPage() {
  const undo = localStorage.getItem('mg-race-data-vorher');
  const facts = source => `<ul class="facts">${backupFacts(source).map(fact => `<li>${esc(fact)}</li>`).join('')}</ul>`;
  app.innerHTML = `${backButton}${pageHead('Sichern & übertragen', 'Eine Datei enthält alles: Renntag, Reifen, Notizen, Packliste und Einstellungen.')}${pendingBackup ? `<section class="panel attention"><h2>Diese Sicherung übernehmen?</h2><p>Gesichert am ${formatStamp(pendingBackup.exportedAt)} Uhr</p>${facts(pendingBackup.data)}<p><b>Sie ersetzt alles auf diesem Gerät:</b></p>${facts(data)}<div class="step-nav"><button type="button" class="secondary-button" data-backup-cancel>Abbrechen</button><button type="button" class="primary-button" data-backup-apply>Übernehmen</button></div></section>` : ''}<section class="panel"><h2>1. Auf diesem Gerät sichern</h2><p>Speichere die Datei zum Beispiel in iCloud Drive oder schicke sie dir per E-Mail.</p><button type="button" class="primary-button" data-backup-save>Sicherung erstellen</button><small>${data.lastBackup ? `Letzte Sicherung: ${formatStamp(data.lastBackup)} Uhr` : 'Noch keine Sicherung erstellt'}</small></section><section class="panel"><h2>2. Auf dem anderen Gerät öffnen</h2><p>Öffne dort diese Seite und wähle die Datei aus. Du siehst zuerst, was darin steht.</p><button type="button" class="secondary-button" data-backup-load>Sicherung auswählen</button></section>${undo ? '<section class="panel"><h2>Rückgängig</h2><p>Hol den Stand zurück, der vor dem letzten Übernehmen, Löschen oder neuen Renntag da war. Der jetzige Stand wird dabei ersetzt.</p><button type="button" class="secondary-button" data-backup-undo>Vorherigen Stand zurückholen</button></section>' : ''}`;
  document.querySelector('[data-backup-save]').onclick = saveBackup;
  document.querySelector('[data-backup-load]').onclick = () => document.querySelector('#backup-input').click();
  const on = (selector, handler) => { const el = document.querySelector(selector); if (el) el.onclick = handler; };
  on('[data-backup-cancel]', () => { pendingBackup = null; render(); });
  on('[data-backup-apply]', () => { if (replaceData(pendingBackup.data, true)) window.location.reload(); });
  on('[data-backup-undo]', () => { if (window.confirm('Den vorherigen Stand zurückholen?') && replaceData(JSON.parse(undo), true)) window.location.reload(); });
}
async function saveBackup() {
  const at = new Date().toISOString();
  const name = `MG-Racing-Sicherung-${todayIso()}.json`;
  const file = new File([JSON.stringify({ app: 'mg-racing', version: APP_VERSION, exportedAt: at, data: { ...data, lastBackup: at } })], name, { type: 'application/json' });
  const touchDevice = navigator.maxTouchPoints > 1 && /Mac|iPad|iPhone/.test(navigator.userAgent);
  if (touchDevice && navigator.canShare?.({ files: [file] })) {
    try { await navigator.share({ files: [file] }); } catch (error) { return error.name === 'AbortError' ? undefined : toast(`Sichern fehlgeschlagen: ${errorText(error)}`, true); }
  } else {
    const link = document.createElement('a');
    link.href = URL.createObjectURL(file);
    link.download = name;
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(link.href), 60000);
  }
  data.lastBackup = at;
  save(); render(); toast('Sicherung erstellt.');
}
// Fremde Datei: Aufbau pruefen und spitze Klammern entfernen, bevor Texte angezeigt werden
const cleanValue = value => typeof value === 'string' ? value.replace(/[<>]/g, '') : Array.isArray(value) ? value.map(cleanValue) : value && typeof value === 'object' ? Object.fromEntries(Object.entries(value).map(([key, item]) => [cleanValue(key), cleanValue(item)])) : value;
async function readBackupFile(event) {
  const file = event.target.files[0];
  event.target.value = '';
  if (!file) return;
  try {
    const content = JSON.parse(await file.text());
    const source = content?.data;
    const lists = ['drivers', 'schedule', 'dashboardDrivers', 'tyres', 'packList'];
    if (content?.app !== 'mg-racing' || !source || !Array.isArray(source.drivers) || lists.some(key => source[key] !== undefined && !Array.isArray(source[key])) || Number.isNaN(Date.parse(content.exportedAt))) throw new Error();
    pendingBackup = { exportedAt: content.exportedAt, data: cleanValue(source) };
    go('sicherung');
  } catch (error) { toast('Das ist keine Sicherung dieser App.', true); }
}
