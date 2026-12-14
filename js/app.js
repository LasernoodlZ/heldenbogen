import * as R from './rules.js';
import * as store from './store.js';
import * as sync from './sync.js';
import * as dice3d from './dice3d.js';
import { newCharacter, normalize } from './character.js';

const $app = document.getElementById('app');
const $modal = document.getElementById('modal');
const $toasts = document.getElementById('toasts');

let SPELLS = new Map();
const ui = { tab: 'uebersicht', view: 'sheet', rollMode: 'normal', syncState: 'aus', syncDetail: '', rollLog: [] };
let modalState = null; // { render: () => html, actions: {} }

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
const cur = () => store.active();
const edit = (fn, why) => { const c = cur(); if (c) store.updateCharacter(c.id, fn, why); };

// ---------- Start ----------
async function boot() {
  const [rules, spells] = await Promise.all([
    fetch('data/rules.json').then((r) => r.json()),
    fetch('data/spells.json').then((r) => r.json()),
  ]);
  R.setRules(rules);
  SPELLS = new Map(spells.map((s) => [s.id, { ...s, srd: true }]));
  store.load();
  normalizeAll();
  if (!store.active()) ui.view = 'list';
  store.subscribe((why) => {
    if (why === 'remote') normalizeAll();
    if (why !== 'silent') render();
  });
  sync.onStatus((s, detail) => { ui.syncState = s; ui.syncDetail = detail; renderSyncDot(); });
  sync.init();
  render();
  if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => {});
}

// Fehlende Felder auffüllen; geänderte Stände (Migration) speichern und synchronisieren
function normalizeAll() {
  for (const c of store.characters()) {
    const before = c.rulesVersion || 1;
    normalize(c);
    if ((c.rulesVersion || 1) !== before) store.updateCharacter(c.id, () => {}, 'silent');
  }
}

// Zauber aus SRD oder eigener Bibliothek
function spellOf(entry) {
  if (entry.custom) return entry.custom;
  if (entry.ref?.startsWith('lib:')) return store.libraryEntries('spell').find((e) => e.id === entry.ref.slice(4)) || null;
  return SPELLS.get(entry.ref) || null;
}

// ---------- Würfeln ----------
function rollAndShow(label, expr, { d20 = false, crit = false, mode } = {}) {
  const m = d20 ? (mode || ui.rollMode) : 'normal';
  const res = R.roll(expr, { mode: m, crit });
  if (!res) { toast({ what: label, how: `Kann „${expr}“ nicht würfeln`, info: true }); return null; }
  if (d20 && ui.rollMode !== 'normal') { ui.rollMode = 'normal'; renderRollMode(); }
  const how = res.parts.map((p) => {
    if (p.value !== undefined) return p.value >= 0 ? `+ ${p.value}` : `− ${-p.value}`;
    const sign = p.sign < 0 ? '− ' : '';
    if (p.kept !== undefined) return `${sign}W20 [${p.results.join(' | ')}] → ${p.kept}`;
    return `${sign}${p.results.length}W${p.sides} (${p.results.join(', ')})`;
  }).join(' ');
  const modeTxt = m === 'adv' ? ' · Vorteil' : m === 'dis' ? ' · Nachteil' : '';
  const t = { what: label + modeTxt + (crit ? ' · Kritisch' : ''), how, total: res.total };
  if (d20 && res.natural === 20) { t.kind = 'crit'; t.what += ' · Natürliche 20'; }
  if (d20 && res.natural === 1) { t.kind = 'fumble'; t.what += ' · Natürliche 1'; }
  // Würfelanimation zeigt das bereits feststehende Ergebnis; die Meldung folgt, wenn die Würfel liegen
  const anim = dice3d.show(res);
  if (anim) anim.then(() => toast(t)); else toast(t);
  ui.rollLog.unshift({ ...t, at: new Date() });
  ui.rollLog = ui.rollLog.slice(0, 40);
  return res;
}
const rollD20 = (label, bonus) => rollAndShow(label, `1W20${bonus >= 0 ? '+' : ''}${bonus}`, { d20: true });

function toast({ what, how = '', total = '', kind = '', info = false }) {
  const el = document.createElement('div');
  el.className = `toast ${kind} ${info ? 'info' : ''}`;
  el.innerHTML = `<div class="total">${esc(total)}</div><div><div class="what">${esc(what)}</div><div class="how">${esc(how)}</div></div>`;
  el.addEventListener('click', () => el.remove());
  $toasts.prepend(el);
  while ($toasts.children.length > 3) $toasts.lastChild.remove();
  setTimeout(() => el.remove(), info ? 3500 : 7000);
}
const note = (what, how = '') => toast({ what, how, info: true });

// ---------- Rahmen ----------
const TABS = [
  ['uebersicht', 'overview', 'Übersicht'], ['kampf', 'combat', 'Kampf'], ['zauber', 'spell', 'Zauber'],
  ['merkmale', 'features', 'Merkmale'], ['inventar', 'inventory', 'Inventar'], ['notizen', 'notes', 'Notizen'],
];

function render() {
  const c = cur();
  if (ui.view === 'list' || !c) { $app.innerHTML = renderList(); renderSyncDot(); return; }
  const scroll = window.scrollY;
  const body = ui.view === 'edit' ? renderEdit(c) : ({
    uebersicht: renderOverview, kampf: renderCombat, zauber: renderSpells,
    merkmale: renderFeatures, inventar: renderInventory, notizen: renderNotes,
  }[ui.tab] || renderOverview)(c);
  const combat = ui.view !== 'edit' && ui.tab === 'kampf';
  const focusKey = combat ? mwFocusKey(document.activeElement) : null;
  $app.innerHTML = `
    <div class="shell ${combat ? `mw-shell ${ui.mwCompact && phoneMQ.matches ? 'compact' : ''} ${ui.mwKw ? 'kw-open' : ''}` : ''}">
      ${combat ? body : `${renderTop(c)}
      <main class="content">${body}</main>`}
      ${ui.view === 'edit' ? '' : `<nav class="tabbar">${TABS.map(([id, ico, name]) => `<button class="${ui.tab === id ? 'on' : ''}" data-act="tab" data-id="${id}"><span class="ico hb-icon hb-icon--${ico}" aria-hidden="true"></span>${name}</button>`).join('')}</nav>`}
    </div>`;
  window.scrollTo(0, scroll);
  if (combat) { mwLayout(); mwRestoreFocus(focusKey); }
  renderSyncDot();
  if (modalState) renderModal();
}

function classLine(c) {
  return (c.classes || []).map((k) => `${k.name} ${k.level}${k.subclass ? ` (${k.subclass})` : ''}`).join(' / ');
}

function renderTop(c) {
  return `<header class="topbar">
    <button class="who" ${ui.view === 'edit' ? 'disabled' : 'data-act="to-list" title="Charakter wechseln"'}>
      ${ui.view === 'edit' ? '' : '<span class="back hb-icon hb-icon--back" aria-hidden="true"></span>'}
      ${c.portrait ? `<img class="avatar" src="${esc(c.portrait)}" alt="">` : ''}
      <div style="min-width:0;text-align:left">
        <h1>${esc(c.name || 'Unbenannt')}</h1>
        <div class="sub">${esc([c.species?.name, classLine(c)].filter(Boolean).join(' · '))}</div>
      </div>
    </button>
    ${ui.view === 'edit' ? `<button class="btn gold" data-act="edit-done">Fertig</button>` : `
    <div class="seg" id="rollmode">${rollModeButtons()}</div>
    <button class="btn icon" data-act="free-roll" title="Würfeln" aria-label="Würfeln"><span class="hb-icon hb-icon--dice" aria-hidden="true"></span></button>
    <button class="btn icon menubtn" data-act="menu" title="Menü" aria-label="Menü"><span class="hb-icon hb-icon--menu" aria-hidden="true"></span><span class="syncdot" id="syncdot"></span></button>`}
  </header>`;
}
const rollModeButtons = () => [['dis', 'Nachteil'], ['normal', 'Normal'], ['adv', 'Vorteil']]
  .map(([m, n]) => `<button class="${ui.rollMode === m ? 'on' : ''}" aria-pressed="${ui.rollMode === m}" data-act="rollmode" data-mode="${m}">${n}</button>`).join('');
function renderRollMode() { const el = document.getElementById('rollmode'); if (el) el.innerHTML = rollModeButtons(); }
function renderSyncDot() {
  const el = document.getElementById('syncdot');
  if (!el) return;
  const s = ui.syncState;
  el.className = `syncdot ${s === 'synchron' ? 'ok' : ['fehler'].includes(s) ? 'err' : ['speichert…', 'synchronisiert…', 'lädt'].includes(s) ? 'busy' : ''}`;
  el.title = `Synchronisation: ${s}`;
  el.closest('.menubtn')?.setAttribute('aria-label', s === 'fehler' ? 'Menü – Synchronisation fehlgeschlagen' : 'Menü');
}

// ---------- Charakterliste ----------
function renderList() {
  const list = store.characters();
  return `<div class="shell">
    <header class="topbar"><div class="who"><h1>Heldenbogen</h1></div>
      <button class="btn icon menubtn" data-act="menu" title="Menü" aria-label="Menü"><span class="hb-icon hb-icon--menu" aria-hidden="true"></span><span class="syncdot" id="syncdot"></span></button></header>
    <main class="content">
      <div class="charlist">
        ${list.map((c) => `<button class="card charcard" data-act="open-char" data-id="${c.id}">
          ${c.portrait ? `<img class="avatar big" src="${esc(c.portrait)}" alt="">` : '<div class="avatar big"></div>'}
          <div><div style="font:600 20px var(--serif)">${esc(c.name)}</div>
          <div class="muted small">${esc(c.species?.name || '')}</div><div class="small">${esc(classLine(c))}</div></div>
        </button>`).join('')}
      </div>
      ${list.length ? '' : `<div class="empty">Noch kein Charakter da.<br>Lege einen neuen an oder lade eine Charakterdatei.</div>`}
      <div class="row" style="justify-content:center;margin-top:20px">
        <button class="btn gold" data-act="new-char">Neuer Charakter</button>
        <button class="btn" data-act="import">Datei laden</button>
      </div>
    </main></div>`;
}

// ---------- Übersicht ----------
function renderOverview(c) {
  const pb = R.profBonus(c);
  const lvl = R.totalLevel(c);
  const next = lvl < 20 ? R.xpForLevel(lvl + 1) : null;
  const prev = R.xpForLevel(lvl);
  const xpPct = next ? Math.max(0, Math.min(100, ((c.xp - prev) / (next - prev)) * 100)) : 100;
  const canLevel = next !== null && c.xp >= next;
  const hpPct = c.hp.max ? Math.max(0, Math.min(100, (c.hp.current / c.hp.max) * 100)) : 0;
  const hd = R.hitDieOf(c);
  const hdLeft = R.hitDiceTotal(c) - (c.hitDice.used || 0);

  return `<div class="grid">
  <div class="grid cols-2">
    <section class="card">
      <h2>Trefferpunkte</h2>
      <div class="hp">
        <div>
          <div class="big">${c.hp.current}<small> / ${c.hp.max}</small> ${c.hp.temp ? `<span class="temp" style="font-size:22px">+${c.hp.temp} temp.</span>` : ''}</div>
          <div class="bar"><i class="${hpPct <= 25 ? 'hp-critical' : hpPct <= 50 ? 'hp-wounded' : ''}" style="width:${hpPct}%"></i></div>
        </div>
        <div class="row" style="flex-direction:column;align-items:stretch">
          <button class="btn" data-act="hp" data-mode="damage">− Schaden</button>
          <button class="btn" data-act="hp" data-mode="heal">+ Heilung</button>
        </div>
      </div>
      <div class="row" style="margin-top:10px">
        <button class="btn sm" data-act="hp" data-mode="temp">Temp. TP</button>
        <span class="grow"></span>
        <span class="muted small">Trefferwürfel</span><b>${hdLeft}/${R.hitDiceTotal(c)} W${hd}</b>
      </div>
      ${c.hp.current === 0 ? renderDeathSaves(c) : ''}
    </section>

    <section class="card">
      <h2><span class="grow">Stufe ${lvl}</span><span class="muted small" style="text-transform:none;letter-spacing:0">${c.xp} EP${next ? (canLevel ? ` · Stufe ${R.levelForXp(c.xp)} erreicht` : ` · noch ${next - c.xp} bis Stufe ${lvl + 1}`) : ''}</span></h2>
      <div class="bar"><i class="xp" style="width:${xpPct}%"></i></div>
      <div class="row" style="margin-top:12px">
        <button class="btn" data-act="xp">+ EP</button>
        <button class="btn ${canLevel ? 'gold' : ''}" data-act="levelup">${canLevel ? 'Stufenaufstieg bereit' : 'Stufenaufstieg'}</button>
        <span class="grow"></span>
        <button class="btn" data-act="short-rest">Kurze Rast</button>
        <button class="btn" data-act="long-rest">Lange Rast</button>
      </div>
    </section>
  </div>

  <section class="stats">
    <div class="stat"><div class="lbl">Rüstungsklasse</div><div class="val">${R.armorClass(c)}</div></div>
    <button class="stat" data-act="roll-init"><div class="lbl">Initiative</div><div class="val">${R.fmt(R.initiative(c))}</div></button>
    <div class="stat"><div class="lbl">Bewegung</div><div class="val">${esc(c.speed || '9 m')}</div></div>
    <div class="stat"><div class="lbl">Übungsbonus</div><div class="val">${R.fmt(pb)}</div></div>
    <div class="stat"><div class="lbl">Passive Wahrn.</div><div class="val">${R.passivePerception(c)}</div></div>
    <button class="stat ${c.heroicInspiration ? 'on' : ''}" data-act="toggle-heroic"><div class="lbl">Held. Inspiration</div><div class="val">${c.heroicInspiration ? '★' : '☆'}</div></button>
  </section>

  <section class="abilities">
    ${R.ABILITIES.map((a) => {
      const m = R.abilityMod(c, a.id);
      const s = R.saveBonus(c, a.id);
      const prof = (c.saves || []).includes(a.id);
      return `<div class="ability">
        <div class="lbl">${a.name}</div>
        <button class="mod" data-act="roll-ability" data-id="${a.id}">${R.fmt(m)}</button>
        <div class="score">${R.abilityScore(c, a.id)}</div>
        <button class="save ${prof ? 'prof' : ''}" data-act="roll-save" data-id="${a.id}">Rettung ${R.fmt(s)}</button>
      </div>`;
    }).join('')}
  </section>

  <div class="grid cols-2">
    <section class="card">
      <h2><span class="grow">Fertigkeiten</span>${R.hasJackOfAllTrades(c) ? '<span class="tag gold">Alleskönner</span>' : ''}</h2>
      <div class="skills">
        ${R.SKILLS.map((s) => {
          const rank = R.skillRank(c, s.id);
          return `<button class="li" data-act="roll-skill" data-id="${s.id}">
            <span class="dot r${rank}" title="${['nicht geübt', 'geübt', 'Expertise'][rank]}"></span>
            <span class="name"><span class="t">${s.name}</span> <span class="muted small">${R.ABILITIES.find((a) => a.id === s.ability).short}</span>
              ${R.skillSource(c, s.id) ? `<span class="d">${esc(R.skillSource(c, s.id))}</span>` : ''}</span>
            <span class="bonus">${R.fmt(R.skillBonus(c, s.id))}</span></button>`;
        }).join('')}
      </div>
    </section>
    <div class="grid" style="align-content:start">
      <section class="card">
        <h2><span class="grow">Zustände</span><button class="btn sm" data-act="conditions">Ändern</button></h2>
        <div class="row">
          ${(c.conditions || []).map((x) => `<span class="tag red">${esc(x)}</span>`).join('') || '<span class="muted small">Keine</span>'}
          ${c.exhaustion ? `<span class="tag red">Erschöpfung ${c.exhaustion}</span>` : ''}
        </div>
        ${c.concentration ? `<div class="spread" style="margin-top:10px"><span>Konzentration: <b>${esc(c.concentration)}</b></span><button class="btn sm" data-act="end-conc">Beenden</button></div>` : ''}
      </section>
      ${renderResourcesCard(c, true)}
      <section class="card">
        <h2>Sinne &amp; Sprachen</h2>
        <div class="stack small">
          ${c.senses ? `<div>${esc(c.senses)}</div>` : ''}
          <div><span class="muted">Sprachen:</span> ${esc(c.languages || '–')}</div>
          <div><span class="muted">Größe:</span> ${esc([c.size, c.height].filter(Boolean).join(', ') || '–')}</div>
          <div><span class="muted">Gesinnung:</span> ${esc(c.alignment || '–')}</div>
        </div>
      </section>
    </div>
  </div>
  </div>`;
}

function renderDeathSaves(c) {
  const d = c.deathSaves || { success: 0, failure: 0 };
  const pips = (n, kind) => Array.from({ length: 3 }, (_, i) => `<button class="pip ${kind === 'failure' ? 'fail' : 'ok'} ${i < n ? '' : 'used'}" data-act="death" data-kind="${kind}" data-n="${i + 1}"></button>`).join('');
  return `<div class="hr"></div><div class="spread"><b>Todesrettungswürfe</b><button class="btn sm" data-act="roll-death">Würfeln</button></div>
    <div class="row" style="margin-top:8px"><span class="small muted" style="width:90px">Erfolge</span>${pips(d.success, 'success')}</div>
    <div class="row" style="margin-top:6px"><span class="small muted" style="width:90px">Fehlschläge</span>${pips(d.failure, 'failure')}</div>`;
}

function renderResourcesCard(c, compact = false) {
  const list = (c.resources || []).map((r) => R.resourceInfo(c, r));
  if (compact && !list.length) return '';
  return `<section class="card">
    <h2><span class="grow">Ressourcen</span>${compact ? '' : '<button class="btn sm" data-act="res-edit" data-id="">+ Neu</button>'}</h2>
    <div class="list">
    ${list.map((r) => `<div class="li">
      <div class="name"><div class="t">${esc(r.name)} ${r.die ? `<span class="tag gold">${esc(r.die)}</span>` : ''}</div>
        <div class="d">${R.RESETS[r.reset] || ''}${r.note ? ` · ${esc(r.note)}` : ''}</div></div>
      <div class="pips">${Array.from({ length: r.max }, (_, i) => `<button class="pip ${i < r.max - r.used ? '' : 'used'}" data-act="res-pip" data-id="${r.id}" data-i="${i}" ${i < r.max - r.used ? '' : 'data-used="1"'}></button>`).join('')}</div>
      ${r.die ? `<button class="btn sm" data-act="res-roll" data-id="${r.id}">${esc(r.die)}</button>` : ''}
      ${compact ? '' : `<button class="btn sm ghost" data-act="res-edit" data-id="${r.id}">✎</button>`}
    </div>`).join('') || '<div class="muted small">Keine Ressourcen</div>'}
    </div></section>`;
}

// ---------- Kampf ----------
// Zauber, die im Kampf-Tab erscheinen: vorbereitet (oder Zaubertrick) und kampftauglich bzw. von Hand markiert
function combatSpells(c) {
  return (c.spells || []).map((e) => ({ e, s: spellOf(e) })).filter(({ e, s }) => s && (s.level === 0 || e.prepared || e.always))
    .map((x) => ({ ...x, k: R.spellCombat(x.s) }))
    .filter(({ e, k }) => (typeof e.combat === 'boolean' ? e.combat : k.auto))
    .sort((a, b) => a.s.level - b.s.level || a.s.name.localeCompare(b.s.name, 'de'));
}
const isPotion = (i) => /trank|elixier/i.test(i.name || '') && (Number(i.qty) || 0) > 0;
const potionDice = (i) => (`${i.notes || ''} ${i.text || ''}`.match(/\d+W\d+(?:\s*[+−-]\s*\d+)?/) || [''])[0].replace(/\s+/g, '').replace('−', '-');

// ---------- Kampf-Tab „Wächterleiste“ ----------
// Aufbau: feste Charakterleiste (Querformat) bzw. Kopfband (Hochformat/Handy) + ein Scrollbereich mit Sprungleiste.
const ico = (k, cls = '') => `<span class="hb-icon hb-icon--${k} ${cls}" aria-hidden="true"></span>`;
// Zeilensymbol nach Art der Aktion (aus Regeldaten bzw. Rechenergebnis, nicht aus Namen)
const spellIcon = (k) => (k.heal ? 'heal' : k.attack ? 'spell' : k.save ? 'wave' : 'arcane');
const FEATURE_ICON = { 'barde:bardische-inspiration': 'lute', 'schule-des-wissens:schneidende-worte': 'quill' };

const mwRow = (icon, title, desc, ops, opts = {}) => `<div class="mw-row">
  <span class="mw-glyph">${ico(icon)}</span>
  ${opts.open ? `<button class="mw-nm" data-act="${opts.open.act}" data-id="${opts.open.id}">` : '<div class="mw-nm">'}<span class="t">${title}</span><span class="d">${esc(desc)}</span>${opts.open ? '</button>' : '</div>'}
  <div class="mw-ops">${ops}</div></div>`;

function mwSpellRow(c, { e, s, k }, prefix = '') {
  const dice = spellDice(c, s, s.level);
  const hit = k.attack ? `<span class="mw-sv">${R.fmt(R.spellAttack(c) ?? 0)}</span>`
    : k.save ? `<span class="mw-sv">${R.SAVE_ABBR[k.save] || k.save}-Rettung SG ${R.spellSaveDC(c)}</span>` : '';
  const free = e.free ? ` <span class="mw-res ${e.free.used < e.free.max ? '' : 'out'}">frei ${e.free.max - e.free.used}/${e.free.max}</span>` : '';
  const meta = [prefix, s.level === 0 ? 'Zaubertrick' : `${s.level}. Grad`, s.range, s.concentration ? 'Konzentration' : ''].filter(Boolean).join(' · ');
  const ops = `${dice ? `<button class="btn mw-b mw-c-dmg" data-act="cs-dice" data-id="${e.id}" data-x="${esc(dice)}" aria-label="${k.heal ? 'Heilung' : 'Schaden'} ${esc(s.name)}: ${esc(dice)}">${ico(k.heal ? 'roll-heal' : 'roll-dmg')}<span>${esc(dice)}</span></button>` : ''}
    <button class="btn mw-b mw-alt mw-c-run" data-act="spell-open" data-id="${e.id}">${s.level === 0 ? 'Wirken' : 'Wirken …'}</button>`;
  return mwRow(spellIcon(k), `${esc(s.name)}${free}${hit ? ` ${hit}` : ''}`, meta, ops, { open: { act: 'spell-open', id: e.id } });
}
// Zeitpunkt eines Angriffs (optionales Feld attacks[].timing; fehlt es oder ist es unbekannt, gilt „action“)
const ATTACK_TIMING = { action: 'Aktion', bonus: 'Bonusaktion', reaction: 'Reaktion' };
const attackTiming = (a) => (ATTACK_TIMING[a.timing] ? a.timing : 'action');
function mwAttackRow(c, a) {
  const dmg = R.attackDamage(c, a) || '–';
  const t = attackTiming(a);
  return mwRow('weapon', esc(a.name), [t !== 'action' ? ATTACK_TIMING[t] : '', a.range, a.notes].filter(Boolean).join(' · '), `
    <button class="btn mw-b mw-roll mw-c-hit" data-act="atk-roll" data-id="${a.id}" aria-label="Trefferwurf ${esc(a.name)}: ${R.fmt(R.attackBonus(c, a))}">${ico('roll-hit')}<span>${R.fmt(R.attackBonus(c, a))}</span></button>
    <button class="btn mw-b mw-c-dmg" data-act="atk-dmg" data-id="${a.id}" aria-label="Schaden ${esc(a.name)}: ${esc(dmg)}">${ico('roll-dmg')}<span>${esc(dmg)}</span></button>
    <button class="btn mw-b mw-c-run" data-act="atk-dmg" data-id="${a.id}" data-crit="1" aria-label="Kritischer Schaden ${esc(a.name)}">Krit</button>
    <button class="btn icon mw-b mw-c-edit" data-act="atk-edit" data-id="${a.id}" aria-label="${esc(a.name)} bearbeiten">${ico('edit')}</button>`);
}
function mwFeatureRow(c, v) {
  const res = R.linkedResource(c, v.def.uses);
  const left = res ? res.info.max - res.info.used : 0;
  const verb = { grant: 'Vergeben', subtract: 'Einsetzen', 'add-refund': 'Einsetzen' }[v.def.mode] || 'Einsetzen';
  const sign = { subtract: '−', 'add-refund': '+' }[v.def.mode] || '';
  const tag = res ? ` <span class="mw-res ${left ? '' : 'out'}" title="${esc(res.info.name)}">${left}/${res.info.max}${res.info.die ? ` · ${esc(res.info.die)}` : ''}</span>` : '';
  return mwRow(FEATURE_ICON[v.def.key] || 'features', `${esc(v.name)}${tag}`,
    [v.def.action, v.def.range, res?.info.die && sign ? `${sign}${res.info.die} auf einen Wurf` : ''].filter(Boolean).join(' · '),
    res ? `<button class="btn mw-b mw-alt mw-c-run" data-act="feat-use" data-key="${esc(v.def.key)}" ${left > 0 ? '' : 'disabled'}>${verb}</button>` : '<span class="muted small mw-c-run">Ressource fehlt</span>');
}
const mwPotionRow = (i) => mwRow('potion', `${esc(i.name)} <span class="mw-res">×${i.qty}</span>`,
  `Bonusaktion${potionDice(i) ? ` · ${potionDice(i)} TP` : ''}`, `<button class="btn mw-b mw-alt mw-c-run" data-act="potion" data-id="${i.id}">Trinken</button>`);

const mwSection = (id, title, rows, extra = '') => `<section class="mw-sec" id="mw-${id}" data-jump="${id}">
  <h3 class="mw-gt" tabindex="-1">${moonGlyph()}<span>${title}</span>${extra}</h3>${rows}</section>`;
const moonGlyph = () => '<svg class="mw-mg" viewBox="0 0 24 24" aria-hidden="true"><path d="M15 3a9 9 0 1 0 6 13A7 7 0 0 1 15 3z" fill="currentColor"/></svg>';

function mwSaves(c, cls) {
  return `<div class="mw-saves ${cls}">
    <div class="mw-conds"><button class="btn mw-b mw-alt" data-act="conditions">${ico('conditions')} Zustände</button>
      ${(c.conditions || []).map((x) => `<span class="tag red">${esc(x)}</span>`).join('')}${c.exhaustion ? `<span class="tag red">Erschöpfung ${c.exhaustion}</span>` : ''}
      ${!(c.conditions || []).length && !c.exhaustion ? '<span class="muted small">keine</span>' : ''}</div>
    ${c.concentration ? `<div class="mw-conc"><span>Konzentration: <b>${esc(c.concentration)}</b></span><button class="btn mw-b mw-alt" data-act="roll-conc">Rettungswurf</button><button class="btn mw-b" data-act="end-conc">Beenden</button></div>` : ''}
    <div class="mw-svrow" role="group" aria-label="Rettungswürfe">${R.ABILITIES.map((a) => {
      const prof = (c.saves || []).includes(a.id);
      const v = R.fmt(R.saveBonus(c, a.id));
      return `<button class="mw-svt ${prof ? 'prof' : ''}" data-act="roll-save" data-id="${a.id}" aria-label="Rettungswurf ${a.short} ${v}${prof ? ', geübt' : ''}"><span>${a.short}</span><b>${v}</b></button>`;
    }).join('')}</div></div>`;
}

function mwStores(c) {
  const cols = [];
  const dots = (n, left, sq, attrs, label) => Array.from({ length: n }, (_, i) =>
    `<button class="mw-dot ${sq ? 'sq' : ''} ${i < left ? '' : 'used'}" ${attrs(i)} aria-label="${label}: Punkt ${i + 1} von ${n}, ${i < left ? 'verfügbar' : 'verbraucht'}"></button>`).join('');
  for (const g of [1, 2, 3, 4, 5, 6, 7, 8, 9].filter((g) => R.slotMax(c, g) > 0)) {
    const max = R.slotMax(c, g); const used = Math.min(max, c.spellcasting?.used?.[g] || 0);
    cols.push([`${g}. Grad`, `${max - used}/${max}`, dots(max, max - used, true, (i) => `data-act="slot" data-g="${g}" data-i="${i}"`, `Zauberplatz ${g}. Grad`)]);
  }
  const pact = R.pactSlots(c);
  if (pact) { const left = pact.slots - (c.spellcasting?.pactUsed || 0); cols.push([`Pakt (${pact.slotLevel}.)`, `${left}/${pact.slots}`, dots(pact.slots, left, true, (i) => `data-act="pact" data-i="${i}"`, 'Paktmagie')]); }
  for (const r of (c.resources || []).map((x) => R.resourceInfo(c, x))) {
    cols.push([esc(r.name), `${r.max - r.used}/${r.max}`, dots(r.max, r.max - r.used, false, (i) => `data-act="res-pip" data-id="${r.id}" data-i="${i}"`, esc(r.name))]);
  }
  for (const i of (c.inventory || []).filter((x) => x.charges && (Number(x.qty) || 0) > 0)) {
    const left = i.charges.max - i.charges.used;
    cols.push([esc(i.name), `${left}/${i.charges.max}`, dots(i.charges.max, left, false, (k) => `data-act="item-charge" data-id="${i.id}" data-i="${k}"`, esc(i.name))]);
  }
  if (!cols.length) return '';
  return `<div class="mw-stores" role="group" aria-label="Vorräte">${cols.map(([t, n, d]) => `<div class="mw-stc">
    <div class="mw-sch"><span class="t">${t}</span><span class="n">${n}</span></div><div class="mw-dots">${d}</div></div>`).join('')}</div>`;
}

function renderCombat(c) {
  const ab = R.spellAbility(c);
  const hpPct = c.hp.max ? Math.max(0, Math.min(100, (c.hp.current / c.hp.max) * 100)) : 0;
  const hpCls = hpPct <= 25 ? 'hp-critical' : hpPct <= 50 ? 'hp-wounded' : '';
  const spells = combatSpells(c);
  const actionSpells = spells.filter((x) => x.k.timing !== 'Bonusaktion' && x.k.timing !== 'Reaktion');
  const attackSpells = actionSpells.filter((x) => x.k.damage || x.k.attack);
  const otherSpells = actionSpells.filter((x) => !(x.k.damage || x.k.attack));
  const usable = (c.features || []).map((f) => featureView(c, f)).filter((v) => v.def?.uses && v.active);
  const potions = (c.inventory || []).filter(isPotion);
  const feats = (c.features || []).map((f) => featureView(c, f))
    .filter((v) => (v.def ? v.active : true) && !v.def?.uses && R.featureInCombat(v.f, v.def));
  const attacks = (c.attacks || []).filter((a) => attackTiming(a) === 'action');
  const bonusAttacks = (c.attacks || []).filter((a) => attackTiming(a) === 'bonus');
  const reaktAttacks = (c.attacks || []).filter((a) => attackTiming(a) === 'reaction');

  const aktion = attacks.map((a) => mwAttackRow(c, a)).join('') + attackSpells.map((x) => mwSpellRow(c, x)).join('')
    + (!attacks.length && !attackSpells.length ? '<div class="muted small mw-empty">Noch keine Angriffe</div>' : '')
    + (otherSpells.length ? `<div class="mw-subh">Weitere Zauber als Aktion</div>${otherSpells.map((x) => mwSpellRow(c, x)).join('')}` : '');
  const bonusRows = [...bonusAttacks.map((a) => mwAttackRow(c, a)), ...usable.filter((v) => v.def.action === 'Bonusaktion').map((v) => mwFeatureRow(c, v)),
    ...spells.filter((x) => x.k.timing === 'Bonusaktion').map((x) => mwSpellRow(c, x, 'Bonusaktion')), ...potions.map(mwPotionRow)];
  const reaktRows = [...reaktAttacks.map((a) => mwAttackRow(c, a)), ...usable.filter((v) => v.def.action === 'Reaktion').map((v) => mwFeatureRow(c, v)),
    ...spells.filter((x) => x.k.timing === 'Reaktion').map((x) => mwSpellRow(c, x, 'Reaktion'))];
  const otherUsable = usable.filter((v) => v.def.action !== 'Bonusaktion' && v.def.action !== 'Reaktion');
  const nAktion = attacks.length + actionSpells.length;
  const jump = (id, long, short, n) => `<button class="mw-jl" data-act="mw-jump" data-id="${id}"><span class="lb-long">${long}</span><span class="lb-short">${short}</span> <small>${n}</small></button>`;

  const stat = (lbl, short, val) => `<div class="mw-kv"><span><span class="ll">${lbl}</span><span class="ls">${short}</span></span><b>${val}</b></div>`;
  const tap = (act, lbl, short, val, aria, icon = 'dice', on = false) => `<button class="mw-kv tap ${on ? 'on' : ''}" data-act="${act}" aria-label="${aria}"><span>${ico(icon, 'xs')}<span class="ll">${lbl}</span><span class="ls">${short}</span></span><b>${val}</b></button>`;
  const r = 52; const C = 2 * Math.PI * r;

  const rail = `<aside class="mw-rail" aria-label="Charakter">
    <div class="mw-art" aria-hidden="true"></div>
    <button class="btn icon ghost mw-back" data-act="to-list" aria-label="Charakter wechseln">${ico('back')}</button>
    <div class="mw-tools"><button class="btn icon ghost" data-act="free-roll" aria-label="Würfeln">${ico('dice')}</button>
      <button class="btn icon ghost menubtn" data-act="menu" aria-label="Menü">${ico('menu')}<span class="syncdot" id="syncdot"></span></button></div>
    <div class="mw-medal ${hpCls}" role="img" aria-label="Trefferpunkte ${c.hp.current} von ${c.hp.max}">
      <svg viewBox="0 0 116 116" aria-hidden="true"><circle cx="58" cy="58" r="${r}" class="ring-bg"/><circle cx="58" cy="58" r="${r}" class="ring" stroke-dasharray="${(C * hpPct / 100).toFixed(1)} ${C.toFixed(1)}" transform="rotate(-90 58 58)"/></svg>
      ${c.portrait ? `<img src="${esc(c.portrait)}" alt="">` : '<img class="mw-noportrait" src="img/mw-sigil.svg" alt="">'}</div>
    <div class="mw-who"><h1><img class="mw-sigil" src="img/mw-sigil.svg" alt=""><span>${esc((c.name || 'Unbenannt').split(' ')[0])}<span class="mw-nmrest">${esc((c.name || '').split(' ').slice(1).join(' ') ? ' ' + (c.name || '').split(' ').slice(1).join(' ') : '')}</span></span></h1>
      <div class="sub">${esc([c.species?.name, classLine(c)].filter(Boolean).join(' · '))}</div></div>
    <div class="mw-hp"><div class="num">${c.hp.current}<small> / ${c.hp.max} TP</small>${c.hp.temp ? ` <span class="temp">+${c.hp.temp}</span>` : ''}</div>
      <div class="bar"><i class="${hpCls}" style="width:${hpPct}%"></i></div>
      <div class="mw-hpctl"><button class="btn mw-b" data-act="hp" data-mode="damage">− Schaden</button><button class="btn mw-b" data-act="hp" data-mode="heal">+ Heilung</button><button class="btn mw-b mw-alt" data-act="hp" data-mode="temp">Temp.</button></div></div>
    <div class="mw-panel" id="mw-kw-panel" role="group" aria-label="Kennwerte und Rettungswürfe">
      <div class="mw-st">${stat('RK', 'RK', R.armorClass(c))}${tap('roll-init', 'Initiative', 'Ini', R.fmt(R.initiative(c)), `Initiative würfeln, ${R.fmt(R.initiative(c))}`)}${stat('Bewegung', 'Bew.', esc(c.speed || '9 m'))}
        ${ab ? stat('Zauber-SG', 'SG', R.spellSaveDC(c)) + tap('roll-spellatk', 'Zauberangr.', 'Zaub.', R.fmt(R.spellAttack(c)), `Zauberangriff würfeln, ${R.fmt(R.spellAttack(c))}`) : ''}
        ${tap('toggle-heroic', 'Inspiration', 'Insp.', c.heroicInspiration ? '★' : '☆', `Heldenhafte Inspiration ${c.heroicInspiration ? 'vorhanden' : 'nicht vorhanden'}, umschalten`, 'star', c.heroicInspiration)}</div>
      ${mwSaves(c, 'in-rail')}
    </div>
  </aside>`;

  const main = `<main class="mw-main">
    <div class="mw-spacer" aria-hidden="true"></div>
    <div class="mw-bar">
      <h2>${moonGlyph()}Kampf</h2>
      <nav class="mw-jump" aria-label="Springe zu">${jump('aktion', 'Aktion', 'Aktion', nAktion)}${jump('bonus', 'Bonusaktion', 'Bonus', bonusRows.length)}${jump('reaktion', 'Reaktion', 'Reaktion', reaktRows.length)}</nav>
      <div class="seg" id="rollmode" role="group" aria-label="Würfelmodus">${rollModeButtons()}</div>
      <button class="btn mw-b mw-alt mw-kwbtn" data-act="mw-kw" aria-expanded="${ui.mwKw ? 'true' : 'false'}" aria-controls="mw-kw-panel">Kennwerte <span class="chev" aria-hidden="true">▾</span></button>
    </div>
    ${c.hp.current === 0 ? `<section class="mw-death">${renderDeathSaves(c)}</section>` : ''}
    ${mwSaves(c, 'in-main')}
    ${mwStores(c)}
    ${mwSection('aktion', 'Aktion', aktion, '<em>Angriffe &amp; Zauber</em><button class="btn ghost mw-new" data-act="atk-edit" data-id="" aria-label="Neuen Angriff anlegen">+ Neu</button>')}
    ${mwSection('bonus', 'Bonusaktion', bonusRows.join('') || '<div class="muted small mw-empty">Keine Bonusaktionen</div>')}
    ${mwSection('reaktion', 'Reaktion', reaktRows.join('') || '<div class="muted small mw-empty">Keine Reaktionen</div>')}
    <section class="mw-sec mw-feats"><h3 class="mw-gt">${moonGlyph()}<span>Merkmale im Kampf</span></h3>
      ${otherUsable.map((v) => mwFeatureRow(c, v)).join('')}
      ${feats.map((v) => `<details class="feature"><summary>${ico('features')}<span class="t">${esc(v.name)}</span>${v.def?.action ? `<span class="tag gold">${esc(v.def.action)}</span>` : ''}<span class="muted">▾</span></summary>
        <div class="body"><div class="pre">${esc(v.text)}</div>${v.f.note ? `<div class="pre muted small" style="margin-top:8px">${esc(v.f.note)}</div>` : ''}</div></details>`).join('')}
      <div class="muted small" style="margin-top:8px">Was hier steht, legst du im Merkmale-Tab fest (Notiz bzw. Bearbeiten → „Im Kampf-Tab zeigen“).</div>
      <details class="mw-ref"><summary>Was kann ich in meinem Zug tun?</summary>
        <div class="refgrid small">
          <div><b>Bewegung</b> bis ${esc(c.speed || '9 m')}, aufteilbar vor und nach der Aktion.</div>
          <div><b>Aktion</b>: Angriff, Zaubern, Spurt, Rückzug, Ausweichen, Helfen, Verstecken, Beeinflussen, Studieren, Suchen, Gegenstand verwenden, Bereitmachen.</div>
          <div><b>Bonusaktion</b>: nur wenn ein Merkmal, Zauber oder Gegenstand sie erlaubt (z. B. Bardische Inspiration, Heilendes Wort, Trank trinken).</div>
          <div><b>Reaktion</b>: eine pro Runde, z. B. Gelegenheitsangriff oder Schneidende Worte.</div>
          <div><b>Nebenbei</b>: einen Gegenstand ziehen, aufheben oder eine Tür öffnen.</div>
          <div><b>Zauber</b>: pro Zug nur ein Zauber mit Zauberplatz.</div>
        </div></details>
    </section>
    <div class="mw-tail" aria-hidden="true"></div>
  </main>
  <div class="mw-scrim" data-act="mw-kw-close" aria-hidden="true"></div>`;
  return rail + main;
}

// ---------- Kampf-Tab: Kopfhöhen, Sprünge, Handy-Kopf ----------
// Nach einem Neuaufbau (Würfeln, TP, Ressourcen) den Fokus auf das gleiche Bedienelement zurücksetzen
function mwFocusKey(el) {
  if (!el || !$app.contains(el) || !el.dataset?.act) return null;
  return ['act', 'id', 'g', 'i', 'mode', 'key', 'crit'].map((k) => el.dataset[k] ?? '').join('|');
}
function mwRestoreFocus(key) {
  if (!key) return;
  const el = [...$app.querySelectorAll('[data-act]')].find((x) => mwFocusKey(x) === key && x.offsetParent !== null);
  if (el) el.focus({ preventScroll: true });
}
const MW = { stick: 0, stickCompact: 0, touching: false, pending: false };
const phoneMQ = matchMedia('(max-width:599px)');
const reduceMQ = matchMedia('(prefers-reduced-motion: reduce)');
const rootStyle = document.documentElement.style;
const MW_COLLAPSE_AT = 72; const MW_EXPAND_AT = 4; // Hysterese: zusammen ab 72 px, ganz auf erst am Listenanfang
function mwEls() {
  const s = $app.querySelector('.mw-shell');
  return s && { s, rail: s.querySelector('.mw-rail'), bar: s.querySelector('.mw-bar'), tail: s.querySelector('.mw-tail'), secs: [...s.querySelectorAll('.mw-sec[data-jump]')] };
}
function mwMeasure(e) {
  const band = e.rail.getBoundingClientRect().width >= innerWidth - 1 ? e.rail.offsetHeight : 0;
  rootStyle.setProperty('--mw-band', `${band}px`);
  MW.stick = band + e.bar.offsetHeight;
  rootStyle.setProperty('--mw-stick', `${MW.stick}px`);
}
function mwLayout() {
  const e = mwEls(); if (!e) return;
  const tb = $app.querySelector('.tabbar'); if (tb) rootStyle.setProperty('--mw-tabbar', `${tb.offsetHeight}px`);
  if (!phoneMQ.matches && (ui.mwCompact || ui.mwKw)) { ui.mwCompact = false; ui.mwKw = false; e.s.classList.remove('compact', 'kw-open'); }
  if (phoneMQ.matches) {
    // beide Kopfhöhen messen – der Kopf liegt am Handy über dem Inhalt, die Messung verschiebt nichts
    e.s.classList.remove('compact'); mwMeasure(e); rootStyle.setProperty('--mw-head', `${MW.stick}px`);
    e.s.classList.add('compact'); mwMeasure(e); MW.stickCompact = MW.stick;
    e.s.classList.toggle('compact', !!ui.mwCompact);
  }
  mwMeasure(e);
  if (!phoneMQ.matches) MW.stickCompact = MW.stick;
  // Leerraum am Ende: nur so viel, dass der letzte Abschnitt unter dem Kopf anlanden kann (ohne zwischendurch zu kürzen)
  const last = e.secs[e.secs.length - 1];
  if (last) {
    const top = last.getBoundingClientRect().top + scrollY;
    const doc = document.documentElement.scrollHeight - e.tail.offsetHeight;
    rootStyle.setProperty('--mw-tail', `${Math.max(0, Math.ceil(top - MW.stickCompact - mwJumpGap() + innerHeight - doc))}px`);
  }
  mwSpy(e);
}
// Abstand zwischen Kopfkante und angesprungener Überschrift (CSS-Variable --mw-jump-gap)
const mwJumpGap = () => parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--mw-jump-gap')) || 0;
// Nach dem Scrollen nachmessen: hat sich die Kopfhöhe unterwegs geändert (Schrift, Browserleisten), Ziel sofort korrigieren
let mwSettleTimer = 0;
function mwSettleJump(id) {
  clearTimeout(mwSettleTimer);
  let last = -1; let tries = 0;
  const check = () => {
    const e = mwEls(); const sec = document.getElementById(`mw-${id}`); if (!e || !sec) return;
    if (scrollY !== last && tries++ < 20) { last = scrollY; mwSettleTimer = setTimeout(check, 120); return; } // Scrollen läuft noch
    mwMeasure(e);
    const want = e.bar.getBoundingClientRect().bottom + mwJumpGap();
    const off = sec.getBoundingClientRect().top - want;
    if (Math.abs(off) > 2) scrollTo({ top: Math.max(0, scrollY + off), behavior: 'auto' });
  };
  mwSettleTimer = setTimeout(check, 200);
}
function mwSpy(e) {
  let i = 0;
  e.secs.forEach((s, k) => { if (s.getBoundingClientRect().top <= MW.stick + mwJumpGap() + 8) i = k; });
  e.s.querySelectorAll('.mw-jl').forEach((b, k) => { b.classList.toggle('on', k === i); if (k === i) b.setAttribute('aria-current', 'true'); else b.removeAttribute('aria-current'); });
}
function mwApply(e, compact) {
  if (compact === !!ui.mwCompact) return;
  ui.mwCompact = compact;
  if (!compact) mwKwClose(e, false);
  e.s.classList.toggle('compact', compact);
  mwMeasure(e);
}
function mwWanted() { const y = scrollY; if (y <= MW_EXPAND_AT) return false; if (y >= MW_COLLAPSE_AT) return true; return !!ui.mwCompact; }
function mwKwClose(e, focusToggle = true) {
  if (!ui.mwKw) return;
  ui.mwKw = false; e.s.classList.remove('kw-open');
  const t = e.s.querySelector('.mw-kwbtn'); if (t) { t.setAttribute('aria-expanded', 'false'); if (focusToggle) t.focus({ preventScroll: true }); }
}
addEventListener('scroll', () => {
  const e = mwEls(); if (!e) return;
  if (phoneMQ.matches) { if (MW.touching) MW.pending = true; else mwApply(e, mwWanted()); }
  mwSpy(e);
}, { passive: true });
// Während einer Berührung keine Umbauten am Kopf – erst nach dem Loslassen
addEventListener('touchstart', () => { MW.touching = true; clearTimeout(mwSettleTimer); }, { passive: true });
addEventListener('wheel', () => clearTimeout(mwSettleTimer), { passive: true });
['touchend', 'touchcancel'].forEach((t) => addEventListener(t, () => {
  MW.touching = false;
  if (MW.pending) { MW.pending = false; const e = mwEls(); if (e && phoneMQ.matches) { mwApply(e, mwWanted()); mwSpy(e); } }
}, { passive: true }));
addEventListener('resize', () => mwLayout());
// Späte Schriften ändern Kopf- und Leistenhöhe: danach neu messen
document.fonts?.ready.then(() => mwLayout());
document.fonts?.addEventListener?.('loadingdone', () => mwLayout());
addEventListener('keydown', (ev) => {
  if (ev.key !== 'Escape' || !ui.mwKw || modalState) return;
  const e = mwEls(); if (e) { ev.preventDefault(); mwKwClose(e, true); }
});

// ---------- Zauber ----------
function renderSpells(c) {
  const ab = R.spellAbility(c);
  const table = R.slotTable(c);
  const maxGrade = Math.max(0, ...[1, 2, 3, 4, 5, 6, 7, 8, 9].filter((g) => R.slotMax(c, g) > 0));
  const pact = R.pactSlots(c);
  const entries = (c.spells || []).map((e) => ({ e, s: spellOf(e) })).filter((x) => x.s);
  const grades = [...new Set(entries.map((x) => x.s.level))].sort((a, b) => a - b);
  return `<div class="grid">
    <section class="card">
      <div class="stats">
        <div class="stat"><div class="lbl">Attribut</div><div class="val" style="font-size:20px">${ab ? R.ABILITY_NAME[ab] : '–'}</div></div>
        <div class="stat"><div class="lbl">Rettungswurf-SG</div><div class="val">${R.spellSaveDC(c) ?? '–'}</div></div>
        <button class="stat" data-act="roll-spellatk"><div class="lbl">Zauberangriff</div><div class="val">${ab ? R.fmt(R.spellAttack(c)) : '–'}</div></button>
        <div class="stat"><div class="lbl">Vorbereitet</div><div class="val">${entries.filter((x) => x.s.level > 0 && x.e.prepared && !x.e.always).length}${R.preparedMax(c) !== null ? `<small class="muted" style="font-size:16px"> / ${R.preparedMax(c)}</small>` : ''}</div></div>
      </div>
      ${maxGrade || pact ? `<div class="hr"></div><h2>Zauberplätze</h2><div class="list">
        ${[1, 2, 3, 4, 5, 6, 7, 8, 9].filter((g) => R.slotMax(c, g) > 0).map((g) => {
          const max = R.slotMax(c, g);
          const used = Math.min(max, c.spellcasting?.used?.[g] || 0);
          return `<div class="li"><div class="name"><span class="t">${g}. Grad</span> <span class="muted small">${max - used} von ${max} frei</span></div>
            <div class="pips">${Array.from({ length: max }, (_, i) => `<button class="pip sq ${i < max - used ? '' : 'used'}" data-act="slot" data-g="${g}" data-i="${i}"></button>`).join('')}</div></div>`;
        }).join('')}
        ${pact ? `<div class="li"><div class="name"><span class="t">Paktmagie (${pact.slotLevel}. Grad)</span> <span class="muted small">kurze Rast</span></div>
          <div class="pips">${Array.from({ length: pact.slots }, (_, i) => `<button class="pip sq ${i < pact.slots - (c.spellcasting?.pactUsed || 0) ? '' : 'used'}" data-act="pact" data-i="${i}"></button>`).join('')}</div></div>` : ''}
      </div>` : ''}
      ${c.concentration ? `<div class="spread" style="margin-top:10px"><span>Konzentration: <b>${esc(c.concentration)}</b></span><button class="btn sm" data-act="end-conc">Beenden</button></div>` : ''}
    </section>
    <div class="row"><button class="btn gold" data-act="spell-add">+ Zauber hinzufügen</button><span class="muted small">Tippe einen Zauber an für Text und Wirken.</span></div>
    ${grades.map((g) => `<section class="card">
      <h2>${g === 0 ? 'Zaubertricks' : `${g}. Grad`}</h2>
      <div class="list">
      ${entries.filter((x) => x.s.level === g).sort((a, b) => a.s.name.localeCompare(b.s.name, 'de')).map(({ e, s }) => `
        <button class="li" data-act="spell-open" data-id="${e.id}">
          ${g > 0 ? `<span class="dot ${e.prepared || e.always ? 'r1' : ''}" title="${e.always ? 'immer vorbereitet' : e.prepared ? 'vorbereitet' : 'nicht vorbereitet'}"></span>` : ''}
          <span class="name"><span class="t">${esc(s.name)}</span>
            <span class="d">${esc([s.castingTime, s.range, s.duration].filter(Boolean).join(' · '))}</span></span>
          <span class="row" style="gap:4px;justify-content:flex-end">
            ${s.concentration ? '<span class="tag blue">K</span>' : ''}${s.ritual ? '<span class="tag">R</span>' : ''}
            ${e.source ? `<span class="tag gold">${esc(e.source)}</span>` : ''}
            ${e.free ? `<span class="tag ${e.free.used < e.free.max ? 'gold' : ''}">frei ${e.free.max - e.free.used}/${e.free.max}</span>` : ''}
          </span>
        </button>`).join('')}
      </div></section>`).join('') || '<div class="empty">Noch keine Zauber</div>'}
    ${table.length || pact ? '' : '<div class="muted small">Diese Klasse hat keine Zauberplätze laut Tabelle. Unter Bearbeiten kannst du Plätze von Hand festlegen.</div>'}
  </div>`;
}

// ---------- Merkmale ----------
// Merkmal des Charakters mit den Angaben aus den Regeldaten zusammenführen
function featureView(c, f) {
  const def = f.key ? R.featureDef(f.key) : null;
  return { f, def, name: def?.name || f.name, text: def?.text ?? f.text ?? '', active: R.featureActive(c, def) };
}

// Knopf zum Einsetzen (verbraucht eine Anwendung der verknüpften Ressource)
function featureUseButton(c, def, id) {
  if (!def?.uses || !R.featureActive(c, def)) return '';
  const res = R.linkedResource(c, def.uses);
  if (!res) return '<span class="muted small">Ressource fehlt</span>';
  const left = res.info.max - res.info.used;
  const label = { grant: `Vergeben (${res.info.die})`, subtract: `Einsetzen (−${res.info.die})`, 'add-refund': `Einsetzen (+${res.info.die})` }[def.mode] || 'Einsetzen';
  return `<button class="btn sm gold" data-act="feat-use" data-key="${esc(def.key)}" ${left > 0 ? '' : 'disabled'}>${left > 0 ? label : 'Keine Inspiration übrig'}</button>
    <span class="muted small">${left}/${res.info.max} ${esc(res.info.name)}</span>`;
}

// Was der Spieler bei einem Merkmal gewählt hat (Fertigkeiten, Expertise, Zauber)
function featureChoiceHtml(c, def, active) {
  const ch = def?.choice;
  if (!ch) return '';
  if (ch.type === 'skills') {
    const picked = R.SKILLS.filter((s) => (c.skillSources?.[s.id] || '') === def.owner);
    return `<div class="row small" style="margin:6px 0"><span class="muted">Gewählt (${picked.length}/${ch.count}):</span>
      ${picked.map((s) => `<span class="tag gold">${s.name} ${R.fmt(R.skillBonus(c, s.id))}</span>`).join('') || '<span class="muted">noch nichts</span>'}
      ${active ? `<button class="btn sm" data-act="feat-skills" data-key="${esc(def.key)}">Wählen</button>` : ''}</div>`;
  }
  if (ch.type === 'expertise') {
    const picked = R.SKILLS.filter((s) => R.skillRank(c, s.id) === 2);
    return `<div class="row small" style="margin:6px 0"><span class="muted">Expertise:</span>
      ${picked.map((s) => `<span class="tag gold">${s.name} ${R.fmt(R.skillBonus(c, s.id))}</span>`).join('') || '<span class="muted">noch nichts (unter Bearbeiten → Fertigkeiten)</span>'}</div>`;
  }
  if (ch.type === 'spells') {
    const picked = (c.spells || []).filter((e) => e.source === def.name).map(spellOf).filter(Boolean);
    return `<div class="row small" style="margin:6px 0"><span class="muted">Gewählt (${picked.length}/${ch.count}):</span>
      ${picked.map((s) => `<span class="tag gold">${esc(s.name)}</span>`).join('') || '<span class="muted">noch nichts</span>'}
      ${active ? `<button class="btn sm" data-act="feat-spells" data-key="${esc(def.key)}">Zauber wählen</button>` : ''}</div>`;
  }
  return '';
}

function featureCard({ f, def, name, text, active }, c, upcoming = false) {
  const tags = [def?.action ? `<span class="tag gold">${esc(def.action)}</span>` : '', def?.range ? `<span class="tag">${esc(def.range)}</span>` : '',
    def?.level ? `<span class="tag">Stufe ${def.level}</span>` : f?.level ? `<span class="tag">Stufe ${f.level}</span>` : ''].join('');
  return `<details class="feature" ${upcoming ? 'style="opacity:.6"' : ''}><summary><span class="t">${esc(name)}</span>${tags}<span class="muted">▾</span></summary>
    <div class="body">
      ${featureChoiceHtml(c, def, active && !upcoming)}
      <div class="pre">${esc(text)}</div>
      ${f?.note ? `<div class="pre muted small" style="margin-top:8px">${esc(f.note)}</div>` : ''}
      ${upcoming ? `<div class="muted small" style="margin-top:8px">Wird auf ${esc(def.owner)}-Stufe ${def.level} freigeschaltet.</div>` : ''}
      <div class="row" style="margin-top:10px">${upcoming ? '' : featureUseButton(c, def, f?.id)}
        ${f ? `<button class="btn sm" data-act="feat-edit" data-id="${f.id}">${def ? 'Notiz' : 'Bearbeiten'}</button>` : ''}</div>
    </div></details>`;
}

function renderFeatures(c) {
  const groups = {};
  for (const f of c.features || []) {
    const v = featureView(c, f);
    (groups[v.def?.owner || f.source || 'Sonstiges'] ??= []).push(v);
  }
  for (const list of Object.values(groups)) list.sort((a, b) => (a.def?.level || a.f.level || 0) - (b.def?.level || b.f.level || 0));
  const haveKeys = new Set((c.features || []).map((f) => f.key).filter(Boolean));
  const upcoming = R.classFeatureDefs(c).filter((d) => !d.active && !haveKeys.has(d.key));
  return `<div class="grid">
    ${renderResourcesCard(c)}
    <section class="card">
      <h2><span class="grow">Merkmale &amp; Talente</span><button class="btn sm" data-act="feat-edit" data-id="">+ Neu</button></h2>
      ${Object.entries(groups).map(([src, list]) => `<div class="muted small" style="margin-top:10px;text-transform:uppercase;letter-spacing:.06em">${esc(src)}</div>
        ${list.map((v) => featureCard(v, c)).join('')}`).join('') || '<div class="muted small">Keine Merkmale</div>'}
    </section>
    ${upcoming.length ? `<section class="card">
      <h2>Kommende Merkmale</h2>
      <div class="muted small" style="margin-bottom:6px">Noch nicht nutzbar. Beim Stufenaufstieg kommen sie automatisch dazu.</div>
      ${upcoming.map((d) => featureCard({ f: null, def: d, name: d.name, text: d.text, active: false }, c, true)).join('')}
    </section>` : ''}
    <section class="card">
      <h2>Übung &amp; Vertrautheit</h2>
      <div class="stack small">
        <div><span class="muted">Rüstung:</span> ${esc(c.proficiencies?.armor || '–')}</div>
        <div><span class="muted">Waffen:</span> ${esc(c.proficiencies?.weapons || '–')}</div>
        <div><span class="muted">Werkzeug:</span> ${esc(c.proficiencies?.tools || '–')}</div>
        <div><span class="muted">Sprachen:</span> ${esc(c.languages || '–')}</div>
      </div>
    </section>
  </div>`;
}

// ---------- Inventar ----------
const COINS = [['cp', 'KM'], ['sp', 'SM'], ['ep', 'EM'], ['gp', 'GM'], ['pp', 'PM']];
const SLOT_ICON = { head: 'head', neck: 'neck', cloak: 'cloak', armor: 'armor', main: 'weapon', off: 'shield', hands: 'hands', belt: 'belt', feet: 'feet', ring1: 'ring', ring2: 'ring', extra1: 'plus', extra2: 'plus', extra3: 'plus', extra4: 'plus', extra5: 'plus' };
const SLOT_NAME = Object.fromEntries(R.ALL_SLOTS);
const itemIcon = (c, it, k) => {
  if (/laute|flöte|harfe|leier|horn|trommel|fiedel|dudelsack|schalmei|instrument/i.test(it.name)) return 'lute';
  if (isPotion(it)) return 'potion';
  const g = R.guessSlot(c, it);
  if (g === 'hand') return 'weapon';
  if (g === 'off') return /schild/i.test(it.name) ? 'shield' : 'weapon';
  return k.startsWith('extra') ? 'inventory' : SLOT_ICON[k];
};
function renderDoll(c) {
  const { slots, loose } = R.equipLayout(c);
  const cell = (k) => {
    const items = slots[k];
    const it = items[0];
    const badges = it ? [
      it.attuned ? '<span class="eq-b gold" title="eingestimmt">✦</span>' : it.attune ? '<span class="eq-b" title="Einstimmung nötig">◇</span>' : '',
      it.charges ? `<span class="eq-b">${it.charges.max - it.charges.used}/${it.charges.max}</span>` : '',
      items.length > 1 ? `<span class="eq-b red">+${items.length - 1}</span>` : '',
    ].join('') : '';
    const label = it ? `<span class="eq-name">${esc(it.name)}</span>` : `<span class="eq-lbl">${SLOT_NAME[k]}</span>`;
    const area = k.startsWith('extra') ? '' : `grid-area:${k}`;
    return `<button class="eq-slot ${it ? 'full' : ''} ${k.startsWith('extra') ? 'extra' : ''}" style="${area}" data-act="eq-slot" data-slot="${k}" aria-label="${SLOT_NAME[k]}">
      <span class="eq-ico hb-icon hb-icon--${it ? itemIcon(c, it, k) : SLOT_ICON[k]}" aria-hidden="true"></span>${label}${badges ? `<span class="eq-badges">${badges}</span>` : ''}</button>`;
  };
  const extra = loose.map((i) => `<button class="tag" data-act="item-edit" data-id="${i.id}">${esc(i.name)}</button>`).join(' ');
  return `<section class="card">
      <h2><span class="grow">Angelegt</span><span class="tag gold">RK ${R.armorClass(c)}</span></h2>
      <div class="doll-wrap">
        <div class="doll">${R.EQUIP_SLOTS.map(([k]) => cell(k)).join('')}</div>
        <div class="doll-extra"><div class="eq-head">Zusätzlich</div>${R.EXTRA_SLOTS.map(([k]) => cell(k)).join('')}</div>
      </div>
      ${loose.length ? `<div class="eq-loose"><span class="muted small">Außerdem angelegt:</span> ${extra}</div>` : ''}
    </section>`;
}

function renderInventory(c) {
  const attuned = (c.inventory || []).filter((i) => i.attuned).length;
  return `<div class="grid">
    ${renderDoll(c)}
    <section class="card">
      <h2>Münzen</h2>
      <div class="stats">${COINS.map(([k, n]) => `<label class="stat"><div class="lbl">${n}</div>
        <input type="number" inputmode="numeric" value="${Number(c.coins?.[k]) || 0}" data-bind="coins.${k}" data-type="num" style="text-align:center;font:700 22px var(--sans);font-variant-numeric:tabular-nums;border:0;background:none;min-height:44px;padding:0"></label>`).join('')}</div>
    </section>
    <section class="card">
      <h2><span class="grow">Ausrüstung</span><span class="tag ${attuned > 3 ? 'red' : 'gold'}">Eingestimmt ${attuned}/3${attuned > 3 ? ' · zu viele' : ''}</span><button class="btn sm" data-act="item-edit" data-id="">+ Neu</button></h2>
      <div class="list">
      ${(c.inventory || []).map((i) => `<div class="li">
        <button class="name" style="background:none;border:0;text-align:left;padding:0" data-act="item-edit" data-id="${i.id}">
          <div class="t">${esc(i.name)} ${i.qty > 1 ? `<span class="muted">×${i.qty}</span>` : ''}</div>
          <div class="d">${[i.equipped ? 'angelegt' : '', i.attuned ? 'eingestimmt' : i.attune ? 'Einstimmung nötig' : '', i.notes].filter(Boolean).map(esc).join(' · ')}</div>
        </button>
        ${i.charges ? `<div class="pips">${Array.from({ length: i.charges.max }, (_, k) => `<button class="pip ${k < i.charges.max - i.charges.used ? '' : 'used'}" data-act="item-charge" data-id="${i.id}" data-i="${k}"></button>`).join('')}</div>` : ''}
        <button class="btn sm icon" data-act="item-qty" data-id="${i.id}" data-d="-1">−</button>
        <button class="btn sm icon" data-act="item-qty" data-id="${i.id}" data-d="1">+</button>
      </div>`).join('') || '<div class="muted small">Leer</div>'}
      </div>
    </section>
  </div>`;
}

// ---------- Notizen ----------
function renderNotes(c) {
  const area = (key, label, tall) => `<section class="card"><h2>${label}</h2><textarea class="${tall ? 'tall' : ''}" data-bind="notes.${key}" data-live="1">${esc(c.notes?.[key] || '')}</textarea></section>`;
  return `<div class="grid cols-2">
    <section class="card" style="text-align:center">
      ${c.portrait ? `<img class="portrait" style="margin:0 auto" src="${esc(c.portrait)}" alt="Porträt">` : '<div class="muted">Kein Porträt</div>'}
      <div class="row" style="justify-content:center;margin-top:10px"><button class="btn sm" data-act="portrait">Porträt wählen</button>${c.portrait ? '<button class="btn sm ghost" data-act="portrait-del">Entfernen</button>' : ''}</div>
    </section>
    ${area('appearance', 'Aussehen')}
    ${area('backstory', 'Hintergrundgeschichte', true)}
    ${area('personality', 'Persönlichkeit, Ideale, Bindungen')}
    ${area('session', 'Sitzungsnotizen', true)}
    ${area('other', 'Sonstiges')}
  </div>`;
}

// ---------- Bearbeiten (Grundwerte) ----------
function renderEdit(c) {
  const inp = (path, label, type = 'text', extra = '') => {
    const v = path.split('.').reduce((o, k) => o?.[k], c);
    return `<label class="f">${label}<input type="${type}" ${type === 'number' ? 'inputmode="numeric" data-type="num"' : ''} value="${esc(v ?? '')}" data-bind="${path}" ${extra}></label>`;
  };
  const rules = R.getRules();
  return `<div class="grid">
    <section class="card"><h2>Allgemein</h2><div class="form">
      ${inp('name', 'Name')}${inp('species.name', 'Spezies')}${inp('background', 'Hintergrund')}${inp('alignment', 'Gesinnung')}
      ${inp('xp', 'Erfahrungspunkte', 'number')}${inp('size', 'Größenkategorie')}${inp('height', 'Körpergröße')}${inp('speed', 'Bewegungsrate')}
      ${inp('senses', 'Sinne (z. B. Dunkelsicht 18 m)')}${inp('languages', 'Sprachen')}
    </div></section>

    <section class="card"><h2><span class="grow">Klassen</span><button class="btn sm" data-act="class-add">+ Klasse</button></h2>
      ${(c.classes || []).map((k, i) => `<div class="form" style="margin-bottom:10px">
        <label class="f">Klasse<select data-bind="classes.${i}.id" data-act-change="class-change" data-i="${i}">
          ${rules.classes.map((d) => `<option value="${d.id}" ${d.id === k.id ? 'selected' : ''}>${d.name}</option>`).join('')}
          <option value="eigene" ${k.id === 'eigene' ? 'selected' : ''}>Eigene Klasse</option></select></label>
        ${k.id === 'eigene' ? inp(`classes.${i}.name`, 'Name der Klasse') : ''}
        ${inp(`classes.${i}.level`, 'Stufe', 'number')}
        <label class="f">Unterklasse<input list="subclasses-${i}" value="${esc(k.subclass || '')}" data-bind="classes.${i}.subclass">
          <datalist id="subclasses-${i}">${rules.subclasses.filter((s) => s.classId === k.id).map((s) => `<option value="${esc(s.name)}">`).join('')}</datalist></label>
        ${c.classes.length > 1 ? `<button class="btn sm red" style="align-self:end" data-act="class-del" data-i="${i}">Entfernen</button>` : ''}
      </div>`).join('')}
    </section>

    <section class="card"><h2>Attributswerte &amp; Rettungswürfe</h2><div class="form">
      ${R.ABILITIES.map((a) => `<div class="stack">${inp(`abilities.${a.id}`, `${a.name} (${R.fmt(R.abilityMod(c, a.id))})`, 'number')}
        <label class="check"><input type="checkbox" data-act-change="save-toggle" data-id="${a.id}" ${(c.saves || []).includes(a.id) ? 'checked' : ''}> Rettungswurf geübt</label></div>`).join('')}
    </div></section>

    <section class="card"><h2>Fertigkeiten</h2>
      <datalist id="skill-sources">${[...new Set(['Klasse', 'Hintergrund', 'Spezies', 'Talent', ...(c.classes || []).flatMap((k) => [k.name, k.subclass]), c.species?.name, c.background].filter(Boolean))].map((x) => `<option value="${esc(x)}">`).join('')}</datalist>
      <div class="skills">${R.SKILLS.map((s) => `<div class="li"><span class="name">${s.name}</span>
        <input style="width:150px" list="skill-sources" placeholder="Herkunft" value="${esc(c.skillSources?.[s.id] || '')}" data-bind="skillSources.${s.id}">
        <select style="width:130px" data-bind="skills.${s.id}" data-type="num">
          ${['nicht geübt', 'geübt', 'Expertise'].map((n, r) => `<option value="${r}" ${R.skillRank(c, s.id) === r ? 'selected' : ''}>${n}</option>`).join('')}
        </select><span class="bonus">${R.fmt(R.skillBonus(c, s.id))}</span></div>`).join('')}</div>
      <label class="check" style="margin-top:10px"><input type="checkbox" data-bind="flags.jackOfAllTrades" data-type="bool" ${c.flags?.jackOfAllTrades ? 'checked' : ''}> Alleskönner von Hand (Barden ab Stufe 2 haben es automatisch)</label>
    </section>

    <section class="card"><h2>Kampfwerte</h2><div class="form">
      ${inp('hp.max', 'Trefferpunkte-Maximum', 'number')}${inp('hp.current', 'Aktuelle TP', 'number')}${inp('hitDice.die', 'Trefferwürfel (W…)', 'number')}
      ${inp('ac.base', 'Rüstung: Grundwert', 'number')}
      <label class="f">Geschicklichkeit auf RK<select data-bind="ac.dex">
        ${[['full', 'voll'], ['max2', 'höchstens +2'], ['none', 'keine']].map(([v, n]) => `<option value="${v}" ${(c.ac?.dex || 'full') === v ? 'selected' : ''}>${n}</option>`).join('')}</select></label>
      ${inp('ac.bonus', 'RK-Bonus (Magie etc.)', 'number')}
      <label class="check" style="align-self:end"><input type="checkbox" data-bind="ac.shield" data-type="bool" ${c.ac?.shield ? 'checked' : ''}> Schild (+2)</label>
      ${inp('bonuses.initiative', 'Initiative-Bonus', 'number')}${inp('bonuses.saves', 'Bonus auf alle Rettungswürfe', 'number')}
      ${inp('bonuses.spellDC', 'Bonus Zauber-SG', 'number')}${inp('bonuses.spellAttack', 'Bonus Zauberangriff', 'number')}
    </div></section>

    <section class="card"><h2>Zauberplätze von Hand</h2>
      <div class="muted small" style="margin-bottom:8px">Leer lassen = laut Klassentabelle.</div>
      <div class="form">${[1, 2, 3, 4, 5, 6, 7, 8, 9].map((g) => `<label class="f">${g}. Grad (Tabelle ${R.slotTable(c)[g - 1] || 0})
        <input type="number" inputmode="numeric" value="${esc(c.spellcasting?.slotOverride?.[g] ?? '')}" data-bind="spellcasting.slotOverride.${g}" data-type="numOrEmpty"></label>`).join('')}</div>
    </section>

    <section class="card"><h2>Übung &amp; Vertrautheit</h2><div class="form">
      ${inp('proficiencies.armor', 'Rüstung')}${inp('proficiencies.weapons', 'Waffen')}${inp('proficiencies.tools', 'Werkzeug')}
    </div></section>

    <section class="card"><h2>Gefahrenzone</h2>
      <button class="btn red" data-act="char-delete">Charakter löschen</button>
    </section>
  </div>`;
}

// ---------- Modal ----------
function openModal(renderFn, actions = {}) { modalState = { render: renderFn, actions }; renderModal(); }
function renderModal() {
  if (!modalState) { $modal.hidden = true; $modal.innerHTML = ''; return; }
  const scroller = $modal.querySelector('.sheet');
  const top = scroller ? scroller.scrollTop : 0;
  $modal.innerHTML = `<div class="sheet" role="dialog">${modalState.render()}</div>`;
  $modal.hidden = false;
  const s = $modal.querySelector('.sheet');
  if (s) s.scrollTop = top;
}
function closeModal() { modalState = null; renderModal(); }
const modalHead = (title, sub = '') => `<div class="head"><div><h3>${esc(title)}</h3>${sub ? `<div class="muted small">${sub}</div>` : ''}</div><button class="btn icon ghost" data-act="close" aria-label="Schließen"><span class="hb-icon hb-icon--close" aria-hidden="true"></span></button></div>`;

// Zahleneingabe mit großem Tastenfeld (Schaden, Heilung, EP …)
function numberPad(title, sub, onOk, { okLabel = 'Übernehmen', initial = '' } = {}) {
  let value = String(initial);
  const view = () => `${modalHead(title, sub)}
    <div class="numdisplay">${esc(value || '0')}</div>
    <div class="numpad">${['1', '2', '3', '4', '5', '6', '7', '8', '9', '⌫', '0', 'C'].map((k) => `<button class="btn" data-act="np" data-k="${k}">${k}</button>`).join('')}</div>
    <button class="btn gold" style="width:100%" data-act="np-ok">${okLabel}</button>`;
  openModal(view, {
    np: (d) => {
      if (d.k === '⌫') value = value.slice(0, -1);
      else if (d.k === 'C') value = '';
      else if (value.length < 7) value += d.k;
      renderModal();
    },
    'np-ok': () => { const n = Number(value) || 0; closeModal(); onOk(n); },
  });
}

// ---------- Aktionen ----------
const A = {
  tab: (d) => { ui.tab = d.id; ui.view = 'sheet'; ui.mwCompact = false; ui.mwKw = false; window.scrollTo(0, 0); render(); },
  'mw-jump': (d) => {
    const e = mwEls(); const sec = document.getElementById(`mw-${d.id}`); if (!e || !sec) return;
    mwKwClose(e, false); mwLayout();
    const gap = mwJumpGap();
    const abs = sec.getBoundingClientRect().top + scrollY;
    let target = abs - (phoneMQ.matches ? MW.stickCompact : MW.stick) - gap;
    if (phoneMQ.matches) { if (target > MW_EXPAND_AT) mwApply(e, true); else { mwApply(e, false); target = abs - MW.stick - gap; } }
    scrollTo({ top: Math.max(0, target), behavior: reduceMQ.matches ? 'auto' : 'smooth' });
    sec.querySelector('.mw-gt')?.focus({ preventScroll: true });
    mwSettleJump(d.id);
  },
  'mw-kw': () => {
    const e = mwEls(); if (!e) return;
    if (ui.mwKw) { mwKwClose(e, true); return; }
    ui.mwKw = true; e.s.classList.add('kw-open');
    e.s.querySelector('.mw-kwbtn')?.setAttribute('aria-expanded', 'true');
    e.s.querySelector('#mw-kw-panel button')?.focus({ preventScroll: true });
  },
  'mw-kw-close': () => { const e = mwEls(); if (e) mwKwClose(e, true); },
  rollmode: (d) => { ui.rollMode = ui.rollMode === d.mode ? 'normal' : d.mode; renderRollMode(); },
  close: () => closeModal(),
  'open-char': (d) => { store.setActive(d.id); ui.view = 'sheet'; ui.tab = 'uebersicht'; render(); },
  'edit-done': () => { ui.view = 'sheet'; render(); },
  'to-list': () => { ui.view = 'list'; window.scrollTo(0, 0); render(); },

  'roll-ability': (d) => rollD20(`${R.ABILITY_NAME[d.id]}-Wurf`, R.abilityMod(cur(), d.id)),
  'roll-save': (d) => rollD20(`${R.ABILITY_NAME[d.id]}-Rettungswurf`, R.saveBonus(cur(), d.id)),
  'roll-skill': (d) => rollD20(R.SKILLS.find((s) => s.id === d.id).name, R.skillBonus(cur(), d.id)),
  'roll-init': () => rollD20('Initiative', R.initiative(cur())),
  'roll-spellatk': () => rollD20('Zauberangriff', R.spellAttack(cur()) ?? 0),
  'roll-conc': () => {
    note('Konzentration', 'SG 10 oder halber Schaden (höherer Wert), höchstens 30');
    rollD20('Konzentration (KO-Rettungswurf)', R.saveBonus(cur(), 'con'));
  },
  'roll-death': () => {
    const res = rollAndShow('Todesrettungswurf', '1W20', { d20: true });
    if (!res) return;
    edit((c) => {
      const d = c.deathSaves || (c.deathSaves = { success: 0, failure: 0 });
      if (res.natural === 20) { c.hp.current = 1; c.deathSaves = { success: 0, failure: 0 }; note('Natürliche 20!', 'Du kommst mit 1 TP zu dir.'); }
      else if (res.natural === 1) d.failure = Math.min(3, d.failure + 2);
      else if (res.total >= 10) d.success = Math.min(3, d.success + 1);
      else d.failure = Math.min(3, d.failure + 1);
      if (d.success >= 3) note('Stabil', 'Drei Erfolge: Du bist stabil.');
      if (d.failure >= 3) note('Drei Fehlschläge', 'Der Charakter stirbt.');
    });
  },
  death: (d) => edit((c) => {
    const ds = c.deathSaves || (c.deathSaves = { success: 0, failure: 0 });
    const n = Number(d.n);
    ds[d.kind] = ds[d.kind] === n ? n - 1 : n;
  }),
  'free-roll': () => {
    let expr = '';
    const dice = [4, 6, 8, 10, 12, 20, 100];
    openModal(() => `${modalHead('Würfeln')}
      <div class="row">${dice.map((s) => `<button class="btn" data-act="fr-add" data-s="${s}">W${s}</button>`).join('')}</div>
      <div class="row" style="margin-top:10px">${[1, 2, 3, 5].map((n) => `<button class="btn sm" data-act="fr-mod" data-n="${n}">+${n}</button>`).join('')}<button class="btn sm" data-act="fr-mod" data-n="-1">−1</button></div>
      <input id="fr-expr" style="margin-top:12px;font-size:20px" value="${esc(expr)}" placeholder="z. B. 2W6+3">
      <div class="row" style="margin-top:12px"><button class="btn gold" data-act="fr-roll">Würfeln</button><button class="btn ghost" data-act="fr-clear">Leeren</button></div>
      ${ui.rollLog.length ? `<div class="hr"></div><div class="muted small" style="margin-bottom:6px">Letzte Würfe</div><div class="list">${ui.rollLog.slice(0, 12).map((l) => `<div class="li"><span class="bonus" style="min-width:40px;text-align:left">${esc(l.total)}</span><span class="name"><span class="t">${esc(l.what)}</span><span class="d">${esc(l.how)}</span></span><span class="muted small">${l.at.toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' })}</span></div>`).join('')}</div>` : ''}`, {
      'fr-add': (d) => { expr = readExpr(); const m = expr.match(new RegExp(`(\\d+)W${d.s}(?!\\d)`)); expr = m ? expr.replace(m[0], `${Number(m[1]) + 1}W${d.s}`) : `${expr}${expr ? '+' : ''}1W${d.s}`; renderModal(); },
      'fr-mod': (d) => { expr = readExpr(); const n = Number(d.n); expr = `${expr}${n >= 0 ? '+' : ''}${n}`; renderModal(); },
      'fr-clear': () => { expr = ''; renderModal(); },
      'fr-roll': () => { expr = readExpr(); if (expr) { rollAndShow('Freier Wurf', expr, { d20: /^1W20([+-]\d+)?$/i.test(expr) }); renderModal(); } },
    });
    const readExpr = () => (document.getElementById('fr-expr')?.value || '').trim();
  },

  hp: (d) => {
    const c = cur();
    const titles = { damage: ['Schaden', 'Zieht zuerst temporäre TP ab'], heal: ['Heilung', `Höchstens bis ${c.hp.max}`], temp: ['Temporäre TP', 'Ersetzt vorhandene temporäre TP, falls höher'] };
    numberPad(titles[d.mode][0], titles[d.mode][1], (n) => {
      edit((ch) => {
        if (d.mode === 'damage') {
          R.applyDamage(ch, n);
          if (ch.concentration && n > 0) note('Konzentration prüfen', `KO-Rettungswurf gegen SG ${Math.min(30, Math.max(10, Math.floor(n / 2)))}`);
        } else if (d.mode === 'heal') R.applyHealing(ch, n);
        else ch.hp.temp = Math.max(Number(ch.hp.temp) || 0, n);
      });
    });
  },
  xp: () => numberPad('Erfahrungspunkte hinzufügen', `Aktuell ${cur().xp} EP`, (n) => {
    const before = R.totalLevel(cur());
    edit((c) => { c.xp = (Number(c.xp) || 0) + n; });
    const c = cur();
    if (R.levelForXp(c.xp) > before) note('Stufenaufstieg möglich!', `Mit ${c.xp} EP erreichst du Stufe ${R.levelForXp(c.xp)}.`);
    else note(`+${n} EP`, `Jetzt ${c.xp} EP`);
  }),
  'toggle-heroic': () => edit((c) => { c.heroicInspiration = !c.heroicInspiration; }),
  'end-conc': () => edit((c) => { c.concentration = null; }),
  conditions: () => openModal(() => {
    const c = cur();
    return `${modalHead('Zustände')}
      <div class="row">${R.CONDITIONS.map((x) => `<button class="btn sm ${(c.conditions || []).includes(x) ? 'gold' : ''}" aria-pressed="${(c.conditions || []).includes(x)}" data-act="cond" data-x="${x}">${x}</button>`).join('')}</div>
      <div class="hr"></div>
      <div class="spread"><span>Erschöpfung (−2 je Stufe auf W20-Würfe)</span>
        <span class="row"><button class="btn sm icon" data-act="exh" data-d="-1">−</button><b style="min-width:20px;text-align:center">${c.exhaustion || 0}</b><button class="btn sm icon" data-act="exh" data-d="1">+</button></span></div>`;
  }, {
    cond: (d) => { edit((c) => { const s = new Set(c.conditions || []); s.has(d.x) ? s.delete(d.x) : s.add(d.x); c.conditions = [...s]; }); renderModal(); },
    exh: (d) => { edit((c) => { c.exhaustion = Math.max(0, Math.min(6, (c.exhaustion || 0) + Number(d.d))); }); renderModal(); },
  }),

  'short-rest': () => {
    const c = cur();
    const die = R.hitDieOf(c);
    const con = R.abilityMod(c, 'con');
    let gained = 0;
    openModal(() => {
      const ch = cur();
      const left = R.hitDiceTotal(ch) - (ch.hitDice.used || 0);
      return `${modalHead('Kurze Rast', 'Mindestens eine Stunde Pause')}
        <p>Trefferwürfel ausgeben: je W${die} ${R.fmt(con)} TP. Noch <b>${left}</b> übrig.</p>
        <div class="row"><button class="btn gold" data-act="sr-hd" ${left && ch.hp.current < ch.hp.max ? '' : 'disabled'}>Trefferwürfel würfeln</button>
        <span>TP: <b>${ch.hp.current}/${ch.hp.max}</b>${gained ? ` <span class="muted">(+${gained})</span>` : ''}</span></div>
        <div class="hr"></div>
        <p class="muted small">Beim Beenden kommen zurück: ${(ch.resources || []).map((r) => R.resourceInfo(ch, r)).filter((r) => r.reset === 'short').map((r) => esc(r.name)).join(', ') || 'keine Ressourcen mit kurzer Rast'}${R.pactSlots(ch) ? ', Paktmagie-Plätze' : ''}.</p>
        <button class="btn gold" style="width:100%" data-act="sr-done">Kurze Rast beenden</button>`;
    }, {
      'sr-hd': () => {
        const res = rollAndShow('Trefferwürfel', `1W${die}${con >= 0 ? '+' : ''}${con}`);
        if (!res) return;
        const heal = Math.max(0, res.total);
        edit((ch) => { ch.hitDice.used = (ch.hitDice.used || 0) + 1; R.applyHealing(ch, heal); });
        gained += heal;
        renderModal();
      },
      'sr-done': () => { edit((ch) => R.shortRest(ch)); closeModal(); note('Kurze Rast beendet'); },
    });
  },
  'long-rest': () => openModal(() => `${modalHead('Lange Rast', 'Mindestens acht Stunden')}
      <p>Stellt alle TP, alle Trefferwürfel, alle Zauberplätze und alle Ressourcen wieder her, beendet Konzentration und senkt Erschöpfung um 1. Temporäre TP verfallen.</p>
      <button class="btn gold" style="width:100%" data-act="lr-done">Lange Rast beenden</button>`, {
    'lr-done': () => { edit((c) => R.longRest(c)); closeModal(); note('Lange Rast beendet', 'Alles wiederhergestellt.'); },
  }),

  // Ressourcen
  'res-pip': (d) => edit((c) => {
    const r = c.resources.find((x) => x.id === d.id);
    const info = R.resourceInfo(c, r);
    const i = Number(d.i);
    const free = info.max - info.used;
    r.used = i < free ? info.max - i : info.max - i - 1;
    r.used = Math.max(0, Math.min(info.max, r.used));
  }),
  'res-roll': (d) => {
    const c = cur();
    const info = R.resourceInfo(c, c.resources.find((x) => x.id === d.id));
    rollAndShow(info.name, `1${info.die}`);
  },
  'res-edit': (d) => editEntry('resources', d.id, 'Ressource', () => ({ id: store.uid(), name: '', max: 1, used: 0, reset: 'long', die: '' }), (r) => `
    <div class="form">
      ${field('name', 'Name', r.name)}
      ${r.classRef ? `<div class="muted small wide">Anzahl, Würfel und Rast richten sich nach der Klassenstufe. Hier kannst du sie überschreiben.</div>` : ''}
      ${field('max', 'Anzahl (Zahl oder Formel, z. B. max(1,mod.cha) oder prof)', r.max ?? '')}
      ${field('die', 'Würfel (z. B. W6)', r.die || '')}
      <label class="f">Zurück bei<select name="reset">${Object.entries(R.RESETS).map(([k, n]) => `<option value="${k}" ${r.reset === k ? 'selected' : ''}>${n}</option>`).join('')}</select></label>
      ${field('note', 'Notiz', r.note || '', 'wide')}
    </div>`),

  // Angriffe
  'atk-roll': (d) => { const c = cur(); const a = c.attacks.find((x) => x.id === d.id); rollD20(`${a.name}: Angriff`, R.attackBonus(c, a)); },
  'atk-dmg': (d) => { const c = cur(); const a = c.attacks.find((x) => x.id === d.id); rollAndShow(`${a.name}: Schaden${a.type ? ` (${a.type})` : ''}`, R.attackDamage(c, a), { crit: !!d.crit }); },
  'atk-edit': (d) => editEntry('attacks', d.id, 'Angriff', () => ({ id: store.uid(), name: '', ability: 'str', proficient: true, dice: '1W6', bonus: 0, addMod: true, type: '', range: '', notes: '' }), (a) => `
    <div class="form">
      ${field('name', 'Name', a.name)}
      <label class="f">Attribut<select name="ability">${R.ABILITIES.map((x) => `<option value="${x.id}" ${a.ability === x.id ? 'selected' : ''}>${x.name}</option>`).join('')}</select></label>
      ${field('dice', 'Schadenswürfel (z. B. 1W8)', a.dice)}
      ${field('bonus', 'Magischer Bonus', a.bonus ?? 0, '', 'number')}
      ${field('type', 'Schadensart', a.type || '')}
      ${field('range', 'Reichweite', a.range || '')}
      <label class="f">Zeitpunkt im Kampf<select name="timing">${Object.entries(ATTACK_TIMING).map(([k, v]) => `<option value="${k}" ${attackTiming(a) === k ? 'selected' : ''}>${v}</option>`).join('')}</select></label>
      <label class="check"><input type="checkbox" name="proficient" ${a.proficient !== false ? 'checked' : ''}> Geübt</label>
      <label class="check"><input type="checkbox" name="addMod" ${a.addMod !== false ? 'checked' : ''}> Modifikator auf Schaden</label>
      ${field('notes', 'Notizen (Eigenschaften, Meisterschaft …)', a.notes || '', 'wide')}
    </div>`, (a) => { if (a.timing === 'action') delete a.timing; }), // Standard „Aktion“ wird nicht gespeichert

  // Merkmal einsetzen: verbraucht eine Anwendung der verknüpften Ressource (gemeinsamer Vorrat)
  'feat-use': (d) => {
    const c = cur();
    const def = R.featureDef(d.key);
    const res = def && R.linkedResource(c, def.uses);
    if (!res || !R.featureActive(c, def)) return;
    if (res.info.max - res.info.used <= 0) { note(`${def.name}: keine Anwendung übrig`, `${res.info.name} ist verbraucht.`); return; }
    const spend = () => edit((ch) => {
      const r = R.linkedResource(ch, def.uses).raw;
      r.used = Math.min(R.resourceInfo(ch, r).max, (Number(r.used) || 0) + 1);
    });
    if (def.mode === 'grant') {
      spend();
      note(`${def.name} vergeben`, `Die Kreatur erhält einen ${res.info.die} (eine Stunde, einmal bei einer gescheiterten W20-Prüfung).`);
    } else if (def.mode === 'subtract') {
      spend();
      rollAndShow(`${def.name}: vom Wurf abziehen`, `1${res.info.die}`);
    } else if (def.mode === 'add-refund') {
      const r = rollAndShow(`${def.name}: zum W20 addieren`, `1${res.info.die}`);
      if (!r) return;
      openModal(() => `${modalHead(def.name, `+${r.total} auf den gescheiterten Wurf`)}
        <p>Gelingt der Wurf jetzt? Nur dann wird die Bardische Inspiration verbraucht.</p>
        <div class="row"><button class="btn gold" data-act="pb-yes">Gelingt – verbrauchen</button><button class="btn" data-act="pb-no">Scheitert weiter – behalten</button></div>`, {
        'pb-yes': () => { spend(); closeModal(); },
        'pb-no': () => { closeModal(); note('Nicht verbraucht', `${res.info.name} bleibt erhalten.`); },
      });
    }
  },
  // Fertigkeiten eines Merkmals wählen (z. B. Zusätzliches Wissen): setzt Übung und Herkunft
  'feat-skills': (d) => {
    const def = R.featureDef(d.key);
    openModal(() => {
      const c = cur();
      const picked = R.SKILLS.filter((s) => c.skillSources?.[s.id] === def.owner).length;
      return `${modalHead(def.name, `${picked} von ${def.choice.count} gewählt`)}
        <div class="list">${R.SKILLS.map((s) => {
          const mine = c.skillSources?.[s.id] === def.owner;
          const other = !mine && R.skillRank(c, s.id) >= 1;
          return `<div class="li"><span class="name"><span class="t">${s.name}</span>
            <span class="d">${other ? `schon geübt${c.skillSources?.[s.id] ? ` (${esc(c.skillSources[s.id])})` : ''}` : ''}</span></span>
            <span class="bonus">${R.fmt(R.skillBonus(c, s.id))}</span>
            <button class="btn sm ${mine ? 'gold' : ''}" aria-pressed="${!!mine}" data-act="fs-toggle" data-id="${s.id}" ${mine || (!other && picked < def.choice.count) ? '' : 'disabled'}>${mine ? 'Gewählt' : 'Wählen'}</button></div>`;
        }).join('')}</div>
        <button class="btn gold" style="width:100%;margin-top:12px" data-act="close">Fertig</button>`;
    }, {
      'fs-toggle': (x) => {
        edit((c) => {
          if (c.skillSources[x.id] === def.owner) { delete c.skillSources[x.id]; if (R.skillRank(c, x.id) === 1) c.skills[x.id] = 0; }
          else { c.skillSources[x.id] = def.owner; c.skills[x.id] = Math.max(1, R.skillRank(c, x.id)); }
        });
        renderModal();
      },
    });
  },
  'feat-spells': (d) => {
    const def = R.featureDef(d.key);
    spellPicker({ lists: def.choice.lists, always: def.choice.always, source: def.name, title: def.name });
  },
  // Merkmale
  'feat-edit': (d) => {
    const f = d.id && cur().features.find((x) => x.id === d.id);
    if (f?.key) {
      return editEntry('features', d.id, 'Notiz', () => f, (e) => `<div class="muted small" style="margin-bottom:8px">${esc(e.name)} kommt aus den Regeldaten (SRD 5.2.1). Hier kannst du eine eigene Notiz ergänzen.</div>
        <label class="f">Notiz<textarea name="note">${esc(e.note || '')}</textarea></label>
        <label class="check" style="margin-top:8px"><input type="checkbox" name="combat" ${R.featureInCombat(e, R.featureDef(e.key)) ? 'checked' : ''}> Im Kampf-Tab zeigen</label>`);
    }
    return A['feat-edit-custom'](d);
  },
  'feat-edit-custom': (d) => editEntry('features', d.id, 'Merkmal', () => ({ id: store.uid(), name: '', source: '', text: '' }), (f) => `
    <div class="form">${field('name', 'Name', f.name)}${field('source', 'Herkunft (Klasse, Spezies, Talent …)', f.source || '')}
    <label class="f wide">Beschreibung<textarea name="text" class="tall">${esc(f.text || '')}</textarea></label>
    <label class="check"><input type="checkbox" name="combat" ${R.featureInCombat(f, null) ? 'checked' : ''}> Im Kampf-Tab zeigen</label></div>`),

  // Inventar
  'eq-slot': (d) => openSlot(d.slot),
  'cs-dice': (d) => rollAndShow(spellOf(cur().spells.find((x) => x.id === d.id))?.name || 'Zauber', d.x),
  potion: (d) => {
    const i = cur().inventory.find((x) => x.id === d.id);
    if (!i) return;
    const dice = potionDice(i);
    const res = dice ? rollAndShow(`${i.name} getrunken`, dice) : null;
    edit((c) => {
      const it = c.inventory.find((x) => x.id === d.id);
      it.qty = Math.max(0, (Number(it.qty) || 0) - 1);
      if (res) R.applyHealing(c, res.total);
    });
    if (!dice) note(`${i.name} getrunken`, 'Wirkung bitte von Hand eintragen');
  },
  'item-qty': (d) => edit((c) => {
    const i = c.inventory.find((x) => x.id === d.id);
    i.qty = Math.max(0, (Number(i.qty) || 0) + Number(d.d));
  }),
  'item-charge': (d) => edit((c) => {
    const it = c.inventory.find((x) => x.id === d.id);
    const k = Number(d.i);
    const free = it.charges.max - it.charges.used;
    it.charges.used = k < free ? it.charges.max - k : it.charges.max - k - 1;
  }),
  'item-edit': (d) => editEntry('inventory', d.id, 'Gegenstand', () => ({ id: store.uid(), name: '', qty: 1, equipped: false, attune: false, attuned: false, notes: '', text: '' }), (i) => `
    <div class="form">
      ${field('name', 'Name', i.name)}${field('qty', 'Anzahl', i.qty ?? 1, '', 'number')}
      <label class="check"><input type="checkbox" name="equipped" ${i.equipped ? 'checked' : ''}> Angelegt / in der Hand</label>
      <label class="f">Platz<select name="slot">
        <option value="" ${!i.slot ? 'selected' : ''}>Automatisch (${guessLabel(i)})</option>
        ${R.ALL_SLOTS.map(([k, n]) => `<option value="${k}" ${i.slot === k ? 'selected' : ''}>${n}</option>`).join('')}
        <option value="none" ${i.slot === 'none' ? 'selected' : ''}>Kein fester Platz</option>
      </select></label>
      <label class="check"><input type="checkbox" name="attune" ${i.attune ? 'checked' : ''}> Erfordert Einstimmung</label>
      <label class="check"><input type="checkbox" name="attuned" ${i.attuned ? 'checked' : ''}> Eingestimmt</label>
      ${field('chargesMax', 'Ladungen / Anwendungen (leer = keine)', i.charges?.max ?? '', '', 'number')}
      <label class="f">Ladungen zurück bei<select name="chargesReset">${Object.entries(R.RESETS).map(([k, n]) => `<option value="${k}" ${(i.charges?.reset || 'day') === k ? 'selected' : ''}>${n}</option>`).join('')}</select></label>
      ${field('notes', 'Kurznotiz', i.notes || '', 'wide')}
      <label class="f wide">Beschreibung<textarea name="text">${esc(i.text || '')}</textarea></label>
    </div>`, (i, form) => {
    const before = cur().inventory.find((x) => x.id === i.id)?.slot;
    if (!i.slot) delete i.slot;
    else if (i.slot !== 'none' && i.slot !== before) i.equipped = true;
    const max = form.get('chargesMax');
    i.charges = max ? { max: Number(max), used: Math.min(Number(max), i.charges?.used || 0), reset: form.get('chargesReset') } : null;
    delete i.chargesMax; delete i.chargesReset;
  }),

  // Zauber
  slot: (d) => edit((c) => {
    const g = Number(d.g); const max = R.slotMax(c, g);
    c.spellcasting.used ??= {};
    const used = Math.min(max, c.spellcasting.used[g] || 0);
    const i = Number(d.i);
    c.spellcasting.used[g] = i < max - used ? max - i : max - i - 1;
  }),
  pact: (d) => edit((c) => {
    const p = R.pactSlots(c); const used = c.spellcasting.pactUsed || 0; const i = Number(d.i);
    c.spellcasting.pactUsed = i < p.slots - used ? p.slots - i : p.slots - i - 1;
  }),
  'spell-open': (d) => openSpell(d.id),
  'spell-add': () => spellPicker(),

  // Menü & Daten
  menu: () => openMenu(),
  'new-char': () => newCharWizard(),
  import: () => importFile(),
  portrait: () => pickPortrait(),
  'portrait-del': () => edit((c) => { c.portrait = null; }),
  levelup: () => levelUpWizard(),

  // Bearbeiten
  'class-add': () => edit((c) => { c.classes.push({ id: 'barde', name: 'Barde', level: 1, subclass: '' }); }),
  'class-del': (d) => edit((c) => { c.classes.splice(Number(d.i), 1); }),
  'char-delete': () => {
    const c = cur();
    openModal(() => `${modalHead('Charakter löschen?')}<p>„${esc(c.name)}“ wird auf allen Geräten gelöscht. Lade vorher eine Sicherung herunter, wenn du unsicher bist.</p>
      <div class="row"><button class="btn red" data-act="del-yes">Endgültig löschen</button><button class="btn" data-act="close">Abbrechen</button></div>`, {
      'del-yes': () => { store.deleteCharacter(c.id); closeModal(); ui.view = 'list'; render(); },
    });
  },
};

// Kleines Formular-Feld für Modale (liest später per FormData)
function field(name, label, value, cls = '', type = 'text') {
  return `<label class="f ${cls}">${label}<input name="${name}" type="${type}" ${type === 'number' ? 'inputmode="numeric"' : ''} value="${esc(value ?? '')}"></label>`;
}

// Bearbeiten eines Listeneintrags (Angriff, Merkmal, Gegenstand, Ressource) in einem Modal
function editEntry(listKey, id, title, create, formHtml, after) {
  const c = cur();
  const existing = id ? c[listKey].find((x) => x.id === id) : null;
  const entry = existing ? structuredClone(existing) : create();
  openModal(() => `${modalHead(existing ? `${title} bearbeiten` : `${title} anlegen`)}
    <form id="entry-form">${formHtml(entry)}</form>
    <div class="row" style="margin-top:14px"><button class="btn gold" data-act="entry-save">Speichern</button>
    ${existing ? '<button class="btn red" data-act="entry-del">Löschen</button>' : ''}<button class="btn ghost" data-act="close">Abbrechen</button></div>`, {
    'entry-save': () => {
      const form = new FormData(document.getElementById('entry-form'));
      for (const el of document.querySelectorAll('#entry-form [name]')) {
        const k = el.name;
        if (el.type === 'checkbox') entry[k] = el.checked;
        else if (el.type === 'number') entry[k] = el.value === '' ? '' : Number(el.value);
        else entry[k] = el.value;
      }
      after?.(entry, form);
      edit((ch) => {
        const i = ch[listKey].findIndex((x) => x.id === entry.id);
        if (i >= 0) ch[listKey][i] = entry; else ch[listKey].push(entry);
      });
      closeModal();
    },
    'entry-del': () => { edit((ch) => { ch[listKey] = ch[listKey].filter((x) => x.id !== entry.id); }); closeModal(); },
  });
}

// ---------- Ausrüstungsplatz ----------
function guessLabel(i) {
  const g = R.guessSlot(cur(), i);
  return g === 'hand' ? 'Hand' : g === 'ring' ? 'Ring' : SLOT_NAME[g] || 'Zusatzplatz';
}
// Nimmt die Gegenstände von Platz k herunter. Wer zugleich auf einem anderen Platz liegt
// (z. B. zwei Dolche in beiden Händen), behält nur diesen anderen Platz.
function vacate(ch, k, keepId) {
  const { slots } = R.equipLayout(ch);
  for (const it of slots[k]) {
    if (it.id === keepId) continue;
    const item = ch.inventory.find((x) => x.id === it.id);
    const other = Object.keys(slots).find((o) => o !== k && slots[o].some((x) => x.id === it.id));
    if (other) item.slot = other;
    else { item.equipped = false; delete item.slot; }
  }
}
function openSlot(k) {
  const fits = (c, i) => {
    const g = R.guessSlot(c, i);
    if (k.startsWith('extra')) return !!i.equipped && !g && !R.EXTRA_SLOTS.some(([x]) => x === i.slot);
    return g === k || (g === 'ring' && k.startsWith('ring')) || (g === 'hand' && (k === 'main' || k === 'off'));
  };
  const view = () => {
    const c = cur();
    const here = R.equipLayout(c).slots[k];
    const hereIds = new Set(here.map((i) => i.id));
    const rest = (c.inventory || []).filter((i) => !hereIds.has(i.id) && (Number(i.qty) || 0) > 0)
      .sort((a, b) => Number(fits(c, b)) - Number(fits(c, a)) || a.name.localeCompare(b.name, 'de'));
    const where = (i) => (i.equipped ? `angelegt${SLOT_NAME[i.slot] ? ` (${SLOT_NAME[i.slot]})` : ''}` : 'im Rucksack');
    return `${modalHead(SLOT_NAME[k], here.length ? 'Angelegt' : 'Leer')}
      ${here.map((i) => `<div class="li"><div class="name"><div class="t">${esc(i.name)}</div><div class="d">${esc(i.notes || '')}</div></div>
        <button class="btn sm" data-act="item-edit" data-id="${i.id}">Bearbeiten</button>
        <button class="btn sm ghost" data-act="eq-off">Ablegen</button></div>`).join('')}
      <div class="muted small" style="margin:16px 0 4px">${here.length ? 'Austauschen gegen' : 'Anlegen'}</div>
      <div class="list">${rest.map((i) => `<button class="li eq-pick" data-act="eq-put" data-id="${i.id}">
        <div class="name"><div class="t">${esc(i.name)} ${i.qty > 1 ? `<span class="muted">×${i.qty}</span>` : ''}</div><div class="d">${where(i)}</div></div>
        ${fits(c, i) ? '<span class="tag gold">passt</span>' : ''}</button>`).join('') || '<div class="muted small">Keine weiteren Gegenstände</div>'}</div>`;
  };
  openModal(view, {
    'eq-put': (d) => {
      edit((ch) => { vacate(ch, k, d.id); const it = ch.inventory.find((x) => x.id === d.id); it.slot = k; it.equipped = true; });
      closeModal();
    },
    'eq-off': () => { edit((ch) => vacate(ch, k)); closeModal(); },
  });
}

// ---------- Zauber im Detail ----------
function spellMetaHtml(s) {
  return `<dl class="meta">
    <dt>Zeitaufwand</dt><dd>${esc(s.castingTime)}</dd><dt>Reichweite</dt><dd>${esc(s.range)}</dd>
    <dt>Komponenten</dt><dd>${esc(s.components)}</dd><dt>Wirkungsdauer</dt><dd>${esc(s.duration)}</dd>
    ${s.classes?.length ? `<dt>Klassen</dt><dd>${esc(s.classes.join(', '))}</dd>` : ''}</dl>`;
}
// Würfelausdruck aus dem Zaubertext lesen (z. B. „2W4 plus deinem Zauberwirken-Attributsmodifikator“)
function spellDice(c, s, grade) {
  const m = s.text?.match(/(\d+)W(\d+)/);
  if (!m) return null;
  let count = Number(m[1]);
  const sides = Number(m[2]);
  if (s.level === 0) {
    const lvl = R.totalLevel(c);
    count *= lvl >= 17 ? 4 : lvl >= 11 ? 3 : lvl >= 5 ? 2 : 1;
  } else if (grade > s.level && s.higherLevels) {
    const up = s.higherLevels.match(/um (?:jeweils )?(\d+)W(\d+)/);
    if (up && Number(up[2]) === sides) count += Number(up[1]) * (grade - s.level);
  }
  const ab = R.spellAbility(c);
  const addMod = ab && /plus deine[mn]? Zauberwirken.?Attributs.?modifikator/i.test(s.text.replace(/[‑­-]/g, '-').replace(/\s+/g, ' '));
  const mod = addMod ? R.abilityMod(c, ab) : 0;
  return `${count}W${sides}${mod ? (mod > 0 ? '+' : '') + mod : ''}`;
}

function openSpell(entryId) {
  let grade = null;
  const view = () => {
    const c = cur();
    const e = c.spells.find((x) => x.id === entryId);
    if (!e) return modalHead('Zauber nicht gefunden');
    const s = spellOf(e);
    if (grade === null) grade = s.level;
    const grades = s.level === 0 ? [] : [1, 2, 3, 4, 5, 6, 7, 8, 9].filter((g) => g >= s.level && R.slotMax(c, g) > 0);
    const pact = R.pactSlots(c);
    const dice = spellDice(c, s, grade);
    const saveMatch = s.text?.match(/(Stärke|Geschicklichkeits|Konstitutions|Intelligenz|Weisheits|Charisma)rettungswurf/);
    return `${modalHead(s.name, `${s.level === 0 ? 'Zaubertrick' : `${s.level}. Grad`} · ${esc(s.school || '')}${s.srd ? ' · SRD 5.2.1' : ' · eigener Eintrag'}`)}
      ${spellMetaHtml(s)}
      <div class="row" style="margin-bottom:10px">${s.concentration ? '<span class="tag blue">Konzentration</span>' : ''}${s.ritual ? '<span class="tag">Ritual</span>' : ''}
        ${saveMatch ? `<span class="tag gold">${esc(saveMatch[1].replace(/s$/, ''))}-Rettungswurf SG ${R.spellSaveDC(c)}</span>` : ''}
        ${/Zauberangriff|Angriffswurf mit einem Zauber/.test(s.text || '') ? `<span class="tag gold">Zauberangriff ${R.fmt(R.spellAttack(c) ?? 0)}</span>` : ''}</div>
      ${s.level > 0 ? `<div class="card" style="background:var(--panel-2)">
        <div class="muted small" style="margin-bottom:8px">Wirken mit Zauberplatz</div>
        <div class="row">${grades.map((g) => {
          const left = R.slotMax(c, g) - (c.spellcasting?.used?.[g] || 0);
          return `<button class="btn ${grade === g ? 'gold' : ''}" aria-pressed="${grade === g}" data-act="sp-grade" data-g="${g}">${g}. Grad <span class="small">(${left})</span></button>`;
        }).join('') || '<span class="muted small">Keine passenden Plätze</span>'}</div>
        <div class="row" style="margin-top:10px">
          <button class="btn gold" data-act="sp-cast" ${grades.includes(grade) && R.slotMax(c, grade) - (c.spellcasting?.used?.[grade] || 0) > 0 ? '' : 'disabled'}>Wirken (${grade}. Grad)</button>
          ${pact && pact.slotLevel >= s.level ? `<button class="btn" data-act="sp-pact" ${pact.slots - (c.spellcasting?.pactUsed || 0) > 0 ? '' : 'disabled'}>Mit Paktplatz</button>` : ''}
          ${e.free ? `<button class="btn" data-act="sp-free" ${e.free.used < e.free.max ? '' : 'disabled'}>Kostenlos wirken (${e.free.max - e.free.used}/${e.free.max})</button>` : ''}
          ${s.ritual ? '<button class="btn" data-act="sp-ritual">Als Ritual (+10 Min.)</button>' : ''}
        </div></div>` : `<div class="row"><button class="btn gold" data-act="sp-cantrip">Wirken</button></div>`}
      ${dice ? `<div class="row" style="margin-top:10px"><button class="btn" data-act="sp-dice" data-x="${esc(dice)}">🎲 ${esc(dice)} würfeln</button></div>` : ''}
      <div class="hr"></div>
      <div class="spelltext">${esc(s.text)}</div>
      ${s.higherLevels ? `<p class="spelltext" style="margin-top:10px"><i>${esc(s.higherLevels)}</i></p>` : ''}
      ${e.note ? `<div class="hr"></div><div class="muted small">Notiz</div><div class="pre">${esc(e.note)}</div>` : ''}
      <div class="hr"></div>
      <div class="form">
        ${s.level > 0 ? `<label class="check"><input type="checkbox" data-act-change="sp-prep" ${e.prepared ? 'checked' : ''}> Vorbereitet</label>
        <label class="check"><input type="checkbox" data-act-change="sp-always" ${e.always ? 'checked' : ''}> Immer vorbereitet</label>` : ''}
        <label class="check"><input type="checkbox" data-act-change="sp-combat" ${(typeof e.combat === 'boolean' ? e.combat : R.spellCombat(s).auto) ? 'checked' : ''}> Im Kampf-Tab zeigen</label>
        <label class="f">Herkunft (z. B. Barde, Feenberührt)<input data-act-change="sp-source" value="${esc(e.source || '')}"></label>
        <label class="f">Kostenlos pro langer Rast (leer = nie)<input type="number" inputmode="numeric" data-act-change="sp-freemax" value="${e.free?.max ?? ''}"></label>
        <label class="f wide">Eigene Notiz<textarea data-act-change="sp-note">${esc(e.note || '')}</textarea></label>
      </div>
      <div class="row" style="margin-top:12px"><button class="btn red" data-act="sp-remove">Zauber entfernen</button>
        ${!s.srd && e.ref?.startsWith('lib:') ? `<button class="btn" data-act="sp-edit-custom">Eigenen Zauber bearbeiten</button>` : ''}</div>`;
  };
  const withEntry = (fn) => edit((c) => { const e = c.spells.find((x) => x.id === entryId); if (e) fn(e, c, spellOf(e)); });
  const concentrate = (c, s) => {
    if (!s.concentration) return;
    if (c.concentration && c.concentration !== s.name) note('Konzentration gewechselt', `${c.concentration} endet.`);
    c.concentration = s.name;
  };
  const cast = (label) => {
    const e = cur().spells.find((x) => x.id === entryId);
    note(`${spellOf(e).name} gewirkt`, label);
  };
  openModal(view, {
    'sp-grade': (d) => { grade = Number(d.g); renderModal(); },
    'sp-cast': () => { withEntry((e, c, s) => { c.spellcasting.used ??= {}; c.spellcasting.used[grade] = (c.spellcasting.used[grade] || 0) + 1; concentrate(c, s); }); cast(`Platz ${grade}. Grad verbraucht`); renderModal(); },
    'sp-pact': () => { withEntry((e, c, s) => { c.spellcasting.pactUsed = (c.spellcasting.pactUsed || 0) + 1; concentrate(c, s); }); cast('Paktplatz verbraucht'); renderModal(); },
    'sp-free': () => { withEntry((e, c, s) => { e.free.used += 1; concentrate(c, s); }); cast('Kostenlose Anwendung verbraucht'); renderModal(); },
    'sp-ritual': () => { withEntry((e, c, s) => concentrate(c, s)); cast('Als Ritual, kein Platz verbraucht'); renderModal(); },
    'sp-cantrip': () => { withEntry((e, c, s) => concentrate(c, s)); cast('Zaubertrick'); renderModal(); },
    'sp-dice': (d) => rollAndShow(spellOf(cur().spells.find((x) => x.id === entryId)).name, d.x),
    'sp-prep': (d, el) => withEntry((e) => { e.prepared = el.checked; }),
    'sp-always': (d, el) => withEntry((e) => { e.always = el.checked; }),
    'sp-combat': (d, el) => withEntry((e) => { e.combat = el.checked; }),
    'sp-source': (d, el) => withEntry((e) => { e.source = el.value.trim(); }),
    'sp-freemax': (d, el) => withEntry((e) => { const n = Number(el.value); e.free = n > 0 ? { max: n, used: Math.min(n, e.free?.used || 0), reset: 'long' } : null; }),
    'sp-note': (d, el) => withEntry((e) => { e.note = el.value; }),
    'sp-remove': () => { edit((c) => { c.spells = c.spells.filter((x) => x.id !== entryId); }); closeModal(); },
    'sp-edit-custom': () => { const e = cur().spells.find((x) => x.id === entryId); customSpellForm(store.libraryEntries('spell').find((x) => x.id === e.ref.slice(4))); },
  });
}

// opts: { lists, always, source, title } – z. B. Magische Entdeckungen: Druide/Kleriker/Magier, stets vorbereitet
function spellPicker(opts = {}) {
  const c = cur();
  const classNames = opts.lists || (c.classes || []).map((k) => k.name);
  const maxGrade = Math.max(0, ...[1, 2, 3, 4, 5, 6, 7, 8, 9].filter((g) => R.slotMax(c, g) > 0));
  let q = '';
  let onlyClass = true;
  let level = 'alle';
  const all = () => [...SPELLS.values(), ...store.libraryEntries('spell')];
  const view = () => {
    const have = new Set(cur().spells.map((e) => e.ref));
    const list = all().filter((s) => (!onlyClass || !s.srd || s.classes.some((k) => classNames.includes(k)))
      && (!opts.lists || s.level <= maxGrade)
      && (level === 'alle' || s.level === Number(level))
      && (!q || s.name.toLowerCase().includes(q.toLowerCase()))).slice(0, 80);
    return `${modalHead(opts.title || 'Zauber hinzufügen', opts.lists ? `Zaubertricks oder Grad 1–${maxGrade} aus ${classNames.join(', ')} · stets vorbereitet` : 'Aus dem SRD 5.2.1 oder deiner eigenen Bibliothek')}
      <input id="sp-q" placeholder="Suchen …" value="${esc(q)}" autocomplete="off">
      <div class="row" style="margin-top:8px">
        <label class="check"><input type="checkbox" data-act-change="sp-onlyclass" ${onlyClass ? 'checked' : ''}> Nur ${esc(classNames.join('/') || 'Klasse')}</label>
        <select style="width:auto" data-act-change="sp-level">${['alle', 0, 1, 2, 3, 4, 5, 6, 7, 8, 9].map((l) => `<option value="${l}" ${String(level) === String(l) ? 'selected' : ''}>${l === 'alle' ? 'Alle Grade' : l === 0 ? 'Zaubertricks' : `${l}. Grad`}</option>`).join('')}</select>
        <span class="grow"></span><button class="btn sm" data-act="sp-custom">Eigenen Zauber anlegen</button>
      </div>
      <div class="list" style="margin-top:8px">${list.map((s) => {
        const ref = s.srd ? s.id : `lib:${s.id}`;
        return `<div class="li"><div class="name"><div class="t">${esc(s.name)} ${s.srd ? '' : '<span class="tag gold">eigener</span>'}</div>
          <div class="d">${s.level === 0 ? 'Zaubertrick' : `${s.level}. Grad`} · ${esc(s.castingTime)} · ${esc(s.range)}</div></div>
          ${have.has(ref) ? '<span class="muted small">schon da</span>' : `<button class="btn sm gold" data-act="sp-pick" data-ref="${esc(ref)}">Hinzufügen</button>`}</div>`;
      }).join('') || '<div class="muted small">Nichts gefunden</div>'}</div>`;
  };
  openModal(view, {
    'sp-onlyclass': (d, el) => { onlyClass = el.checked; renderModal(); },
    'sp-level': (d, el) => { level = el.value; renderModal(); },
    'sp-pick': (d) => {
      edit((ch) => { ch.spells.push({ id: store.uid(), ref: d.ref, prepared: true, always: !!opts.always, source: opts.source || '', free: null, note: '' }); });
      note('Zauber hinzugefügt');
      renderModal();
    },
    'sp-custom': () => customSpellForm(null),
  });
  // Suchfeld: ohne Neuaufbau tippen, nur Liste neu zeichnen
  $modal.addEventListener('input', function onQ(ev) {
    if (ev.target.id !== 'sp-q') return;
    q = ev.target.value;
    const pos = ev.target.selectionStart;
    renderModal();
    const el = document.getElementById('sp-q');
    if (el) { el.focus(); el.setSelectionRange(pos, pos); } else $modal.removeEventListener('input', onQ);
  });
}

// Eigener Zauber (z. B. aus dem Spielerhandbuch): liegt nur in deinem Konto, nicht im öffentlichen Code
function customSpellForm(existing) {
  const s = existing ? structuredClone(existing) : { kind: 'spell', name: '', level: 1, school: '', castingTime: 'Aktion', range: '', components: '', duration: 'Unmittelbar', concentration: false, ritual: false, classes: [], text: '', higherLevels: '' };
  openModal(() => `${modalHead(existing ? 'Eigenen Zauber bearbeiten' : 'Eigenen Zauber anlegen', 'Bleibt privat in deinem Konto')}
    <form id="cs-form"><div class="form">
      ${field('name', 'Name', s.name)}${field('level', 'Grad (0 = Zaubertrick)', s.level, '', 'number')}${field('school', 'Schule', s.school)}
      ${field('castingTime', 'Zeitaufwand', s.castingTime)}${field('range', 'Reichweite', s.range)}${field('components', 'Komponenten', s.components)}
      ${field('duration', 'Wirkungsdauer', s.duration)}${field('classes', 'Klassen (mit Komma)', (s.classes || []).join(', '))}
      <label class="check"><input type="checkbox" name="concentration" ${s.concentration ? 'checked' : ''}> Konzentration</label>
      <label class="check"><input type="checkbox" name="ritual" ${s.ritual ? 'checked' : ''}> Ritual</label>
      <label class="f wide">Beschreibung<textarea name="text" class="tall">${esc(s.text)}</textarea></label>
      <label class="f wide">Auf höheren Graden<textarea name="higherLevels">${esc(s.higherLevels || '')}</textarea></label>
    </div></form>
    <div class="row" style="margin-top:12px"><button class="btn gold" data-act="cs-save">Speichern${existing ? '' : ' und hinzufügen'}</button><button class="btn ghost" data-act="close">Abbrechen</button></div>`, {
    'cs-save': () => {
      for (const el of document.querySelectorAll('#cs-form [name]')) s[el.name] = el.type === 'checkbox' ? el.checked : el.type === 'number' ? Number(el.value) || 0 : el.value;
      s.classes = String(s.classes).split(',').map((x) => x.trim()).filter(Boolean);
      if (!s.name.trim()) { note('Name fehlt'); return; }
      const saved = store.putLibrary(s);
      if (!existing) edit((c) => { c.spells.push({ id: store.uid(), ref: `lib:${saved.id}`, prepared: true, always: false, source: '', free: null, note: '' }); });
      closeModal();
      note('Eigener Zauber gespeichert', saved.name);
    },
  });
}

// ---------- Stufenaufstieg ----------
function levelUpWizard() {
  const c = cur();
  const rules = R.getRules();
  let classIdx = 0;
  let hpMode = 'avg';
  let rolled = null;
  let asi = { a: '', b: '' };
  let feat = '';
  let subclass = '';
  const view = () => {
    const ch = cur();
    const k = ch.classes[classIdx];
    const def = R.classDef(k.id);
    const newLvl = k.level + 1;
    const die = def?.hitDie || R.hitDieOf(ch);
    const con = R.abilityMod(ch, 'con');
    const avg = Math.floor(die / 2) + 1;
    const gain = Math.max(1, (hpMode === 'avg' ? avg : rolled ?? avg) + con);
    const feats = [...(def?.levels?.[newLvl]?.features || [])];
    const sub = R.subclassDef(k.id, k.subclass || subclass);
    feats.push(...(sub?.featuresByLevel?.[newLvl] || []));
    const isAsi = R.asiLevels(k.id).includes(newLvl);
    const isEpic = newLvl === 19;
    const needsSub = def && newLvl === def.subclassLevel && !k.subclass;
    const oldSlots = R.slotTable(ch);
    const sim = structuredClone(ch); sim.classes[classIdx].level = newLvl;
    const newSlots = R.slotTable(sim);
    const slotDiff = newSlots.map((n, i) => (n > (oldSlots[i] || 0) ? `${i + 1}. Grad: ${oldSlots[i] || 0} → ${n}` : null)).filter(Boolean);
    const cantr = def?.cantrips ? Object.entries(def.cantrips).filter(([l]) => Number(l) <= newLvl).pop()?.[1] : null;
    const cantrOld = def?.cantrips ? Object.entries(def.cantrips).filter(([l]) => Number(l) <= k.level).pop()?.[1] : null;
    const pbOld = R.profBonus(ch); const pbNew = R.profBonus(sim);
    return `${modalHead(`Stufenaufstieg: ${k.name} ${newLvl}`, `Gesamtstufe ${R.totalLevel(ch)} → ${R.totalLevel(ch) + 1} · ${ch.xp} EP`)}
      ${ch.classes.length > 1 ? `<div class="row" style="margin-bottom:10px">${ch.classes.map((x, i) => `<button class="btn sm ${i === classIdx ? 'gold' : ''}" aria-pressed="${i === classIdx}" data-act="lu-class" data-i="${i}">${esc(x.name)}</button>`).join('')}</div>` : ''}
      <section class="card" style="background:var(--panel-2)"><h2>Trefferpunkte</h2>
        <div class="row"><button class="btn sm ${hpMode === 'avg' ? 'gold' : ''}" aria-pressed="${hpMode === 'avg'}" data-act="lu-hp" data-m="avg">Durchschnitt (${avg})</button>
        <button class="btn sm ${hpMode === 'roll' ? 'gold' : ''}" aria-pressed="${hpMode === 'roll'}" data-act="lu-roll">W${die} würfeln${rolled ? `: ${rolled}` : ''}</button></div>
        <p>+${gain} TP (${hpMode === 'avg' ? avg : rolled ?? avg} ${R.fmt(con)} KO) → Maximum <b>${ch.hp.max + gain}</b>, Trefferwürfel ${R.totalLevel(ch) + 1}W${die}</p>
      </section>
      ${pbNew > pbOld ? `<p>Übungsbonus steigt auf <b>${R.fmt(pbNew)}</b>.</p>` : ''}
      ${slotDiff.length ? `<p>Neue Zauberplätze: <b>${slotDiff.join(', ')}</b></p>` : ''}
      ${cantr && cantr > (cantrOld || 0) ? `<p>Ein weiterer Zaubertrick (${cantr} insgesamt). Füge ihn danach unter Zauber hinzu.</p>` : ''}
      ${def?.caster ? '<p class="muted small">Prüfe danach die Zahl deiner vorbereiteten Zauber laut Klassentabelle und tausche bei Bedarf einen Zauber.</p>' : ''}
      ${needsSub ? `<section class="card" style="background:var(--panel-2)"><h2>Unterklasse wählen</h2>
        <input list="lu-subs" placeholder="Unterklasse" value="${esc(subclass)}" data-act-change="lu-sub">
        <datalist id="lu-subs">${rules.subclasses.filter((s) => s.classId === k.id).map((s) => `<option value="${esc(s.name)}">`).join('')}</datalist></section>` : ''}
      ${feats.length ? `<section class="card" style="background:var(--panel-2)"><h2>Neue Merkmale</h2>${feats.map((f) => `<div style="margin-bottom:8px"><b>${esc(f.name)}</b><div class="small">${esc(f.text)}</div></div>`).join('')}
        <div class="muted small">Diese Merkmale kommen auf den Reiter Merkmale.</div></section>` : ''}
      ${isAsi || isEpic ? `<section class="card" style="background:var(--panel-2)"><h2>${isEpic ? 'Epische Gabe oder Talent' : 'Talent oder Attributswerterhöhung'}</h2>
        <div class="form">
          <label class="f">+1 auf<select data-act-change="lu-asi-a">${asiOptions(ch, asi.a)}</select></label>
          <label class="f">+1 auf (gleich = +2)<select data-act-change="lu-asi-b">${asiOptions(ch, asi.b)}</select></label>
          <label class="f wide">… oder Talent (Name)<input value="${esc(feat)}" data-act-change="lu-feat" placeholder="z. B. Glückspilz"></label>
        </div><div class="muted small">Ein Talent mit Attributsbonus: Talent eintragen und den Bonus oben wählen.</div></section>` : ''}
      <button class="btn gold" style="width:100%;margin-top:12px" data-act="lu-ok">Aufsteigen</button>`;
  };
  openModal(view, {
    'lu-class': (d) => { classIdx = Number(d.i); renderModal(); },
    'lu-hp': () => { hpMode = 'avg'; renderModal(); },
    'lu-roll': () => {
      const def = R.classDef(cur().classes[classIdx].id);
      const res = rollAndShow('Trefferpunkte', `1W${def?.hitDie || R.hitDieOf(cur())}`);
      if (res) { rolled = res.total; hpMode = 'roll'; renderModal(); }
    },
    'lu-sub': (d, el) => { subclass = el.value; renderModal(); },
    'lu-asi-a': (d, el) => { asi.a = el.value; renderModal(); },
    'lu-asi-b': (d, el) => { asi.b = el.value; renderModal(); },
    'lu-feat': (d, el) => { feat = el.value; },
    'lu-ok': () => {
      edit((ch) => {
        const k = ch.classes[classIdx];
        const def = R.classDef(k.id);
        const die = def?.hitDie || R.hitDieOf(ch);
        const gain = Math.max(1, (hpMode === 'avg' ? Math.floor(die / 2) + 1 : rolled ?? Math.floor(die / 2) + 1) + R.abilityMod(ch, 'con'));
        k.level += 1;
        if (subclass && !k.subclass) k.subclass = subclass;
        ch.hp.max += gain; ch.hp.current += gain;
        const src = `${k.name} ${k.level}`;
        const sub = R.subclassDef(k.id, k.subclass);
        const asiNote = [asi.a, asi.b].filter(Boolean).length ? `Gewählt: ${[asi.a, asi.b].filter(Boolean).map((x) => R.ABILITY_NAME[x]).join(' +1, ')} +1` : '';
        const haveKeys = new Set(ch.features.map((x) => x.key).filter(Boolean));
        for (const f of [...(def?.levels?.[k.level]?.features || []), ...(sub?.featuresByLevel?.[k.level] || [])]) {
          if (f.key && haveKeys.has(f.key)) continue;
          const isSub = sub?.featuresByLevel?.[k.level]?.includes(f);
          const featNote = f.asi && feat.trim() ? `Gewählt: Talent ${feat.trim()}${asiNote ? ` (${asiNote.replace('Gewählt: ', '')})` : ''}` : f.asi ? asiNote : '';
          ch.features.push({ id: store.uid(), key: f.key, name: f.name, source: isSub ? k.subclass : k.name, text: f.key ? '' : f.text, level: k.level, note: featNote });
        }
        for (const id of [asi.a, asi.b]) if (id) ch.abilities[id] = Math.min(20, (Number(ch.abilities[id]) || 10) + 1);
        if (feat.trim()) ch.features.push({ id: store.uid(), name: feat.trim(), source: 'Talent', text: `Erhalten auf ${src}. Beschreibung unter Bearbeiten ergänzen.` });
        // Klassenressourcen, die es ab dieser Stufe gibt
        for (const r of def?.resources || []) {
          if (!ch.resources.some((x) => x.classRef?.resourceId === r.id) && (r.amountFormula || r.valuesByLevel?.[k.level])) {
            if (typeof r.valuesByLevel?.[k.level] === 'number' || r.amountFormula) ch.resources.push({ id: store.uid(), name: r.name, classRef: { classId: k.id, resourceId: r.id }, used: 0 });
          }
        }
        ch.log = [...(ch.log || []), { at: Date.now(), text: `Stufenaufstieg auf ${src} (+${gain} TP)` }];
      });
      closeModal();
      note('Stufenaufstieg!', `${cur().classes[classIdx].name} ${cur().classes[classIdx].level}`);
    },
  });
}
const asiOptions = (c, sel) => `<option value="">–</option>${R.ABILITIES.map((a) => `<option value="${a.id}" ${sel === a.id ? 'selected' : ''}>${a.name} (${R.abilityScore(c, a.id)})</option>`).join('')}`;

// ---------- Neuer Charakter ----------
function newCharWizard() {
  const rules = R.getRules();
  const d = { name: '', species: '', classId: 'barde', level: 1, scores: { str: 10, dex: 10, con: 10, int: 10, wis: 10, cha: 10 } };
  openModal(() => `${modalHead('Neuer Charakter', 'Die Details trägst du danach unter Bearbeiten ein.')}
    <form id="nc-form"><div class="form">
      ${field('name', 'Name', d.name)}${field('species', 'Spezies', d.species)}
      <label class="f">Klasse<select name="classId">${rules.classes.map((c) => `<option value="${c.id}" ${c.id === d.classId ? 'selected' : ''}>${c.name}</option>`).join('')}</select></label>
      ${field('level', 'Stufe', d.level, '', 'number')}
      ${R.ABILITIES.map((a) => field(a.id, a.name, d.scores[a.id], '', 'number')).join('')}
    </div></form>
    <button class="btn gold" style="width:100%;margin-top:12px" data-act="nc-ok">Anlegen</button>`, {
    'nc-ok': () => {
      const f = Object.fromEntries(new FormData(document.getElementById('nc-form')));
      const c = newCharacter({
        name: f.name || 'Neuer Held', species: f.species, classId: f.classId, level: Math.max(1, Math.min(20, Number(f.level) || 1)),
        scores: Object.fromEntries(R.ABILITIES.map((a) => [a.id, Number(f[a.id]) || 10])),
      });
      store.putCharacter(c);
      store.setActive(c.id);
      closeModal();
      ui.view = 'edit';
      render();
    },
  });
}

// ---------- Menü ----------
const menuItem = (act, ico, title, desc) => `<button class="menu-item" data-act="${act}"><span class="mi-ico">${ico}</span>
  <span class="mi-txt"><span class="mi-t">${title}</span>${desc ? `<span class="mi-d">${esc(desc)}</span>` : ''}</span><span class="mi-go">›</span></button>`;
function openMenu() {
  openModal(() => {
    const u = sync.currentUser();
    const c = cur();
    return `${modalHead('Menü')}
      <section class="card" style="background:var(--panel-2)">
        <h2>Synchronisation</h2>
        <div class="row"><span class="syncdot ${ui.syncState === 'synchron' ? 'ok' : ui.syncState === 'fehler' ? 'err' : ''}"></span>
          <span>${u ? `Angemeldet als <b>${esc(u.displayName || u.email || 'Google-Konto')}</b> · ${esc(ui.syncState === 'fehler' ? 'Synchronisation fehlgeschlagen' : ui.syncState)}` : ui.syncState === 'offline' ? 'Offline – Änderungen bleiben auf diesem Gerät' : 'Nicht angemeldet – Daten nur auf diesem Gerät'}</span></div>
        ${ui.syncDetail ? `<div class="muted small" style="margin-top:6px">${esc(ui.syncDetail)}</div>` : ''}
        <div class="row" style="margin-top:10px">${u ? '<button class="btn" data-act="m-signout">Abmelden</button>' : '<button class="btn gold" data-act="m-signin">Mit Google anmelden</button>'}</div>
      </section>
      ${c && ui.view !== 'list' ? `<div class="menu-group">Charakter</div>
      <div class="menu">
        ${menuItem('m-edit', '✎', 'Grundwerte bearbeiten', 'Attribute, Fertigkeiten, Klassen, RK, TP …')}
        ${menuItem('m-levelup', '⬆', 'Stufenaufstieg', R.totalLevel(c) < 20 && c.xp >= R.xpForLevel(R.totalLevel(c) + 1) ? `Bereit für Stufe ${R.totalLevel(c) + 1}` : 'TP, Zauberplätze und neue Merkmale')}
        ${menuItem('m-chars', '⇄', 'Charaktere wechseln', 'Zur Auswahl aller Charaktere')}
      </div>` : `<div class="menu" style="margin-top:12px">${menuItem('m-chars', '⇄', 'Charakterauswahl', 'Alle Charaktere')}</div>`}
      <div class="menu-group">Daten</div>
      <div class="menu">
        ${menuItem('m-export', '⤓', 'Sicherung herunterladen', 'Alle Charaktere und eigenen Einträge als Datei')}
        ${menuItem('m-import', '⤒', 'Datei laden', 'Sicherung oder Charakterdatei')}
        ${menuItem('m-library', '✦', 'Eigene Zauber', `${store.libraryEntries('spell').length} Einträge, nur in deinem Konto`)}
      </div>
      <div class="menu-group">Anzeige</div>
      <div class="menu">${menuItem('m-dice3d', '⚄', 'Würfelanimation', dice3d.isOn() ? 'An – 3D-Würfel vor dem Ergebnis, Antippen überspringt' : 'Aus – Ergebnis erscheint sofort')}</div>
      <div class="menu-group">Info</div>
      <div class="menu">${menuItem('m-about', 'ℹ', 'Über Heldenbogen', 'Regeln und Lizenz')}</div>`;
  }, {
    'm-signin': async () => { try { await sync.signIn(); closeModal(); } catch (e) { note('Anmeldung fehlgeschlagen', e.message); } },
    'm-signout': async () => { await sync.signOut(); renderModal(); },
    'm-dice3d': () => { dice3d.setOn(!dice3d.isOn()); renderModal(); },
    'm-edit': () => { closeModal(); ui.view = 'edit'; window.scrollTo(0, 0); render(); },
    'm-levelup': () => levelUpWizard(),
    'm-chars': () => { closeModal(); ui.view = 'list'; render(); },
    'm-export': () => {
      const blob = new Blob([store.exportData()], { type: 'application/json' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = `heldenbogen-sicherung-${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 2000);
    },
    'm-import': () => importFile(),
    'm-library': () => openModal(() => `${modalHead('Eigene Zauber', 'Privat in deinem Konto, nicht im öffentlichen Code')}
      <div class="list">${store.libraryEntries('spell').map((s) => `<div class="li"><span class="name"><span class="t">${esc(s.name)}</span><span class="d">${s.level === 0 ? 'Zaubertrick' : `${s.level}. Grad`}</span></span>
        <button class="btn sm" data-act="lib-edit" data-id="${s.id}">Bearbeiten</button><button class="btn sm red" data-act="lib-del" data-id="${s.id}">Löschen</button></div>`).join('') || '<div class="muted small">Noch keine</div>'}</div>
      <button class="btn gold" style="margin-top:12px" data-act="lib-new">Neuen Zauber anlegen</button>`, {
      'lib-edit': (d) => customSpellForm(store.libraryEntries('spell').find((x) => x.id === d.id)),
      'lib-del': (d) => { store.deleteLibrary(d.id); renderModal(); },
      'lib-new': () => customSpellForm(null),
    }),
    'm-about': () => openModal(() => `${modalHead('Über Heldenbogen')}
      <p>Charakterbögen für D&amp;D nach den Regeln von 2024.</p>
      <p class="small">Die Regeldaten (Zauber, Klassen, Unterklassen) stammen aus dem <b>System Reference Document 5.2.1</b> (deutsche Fassung) von Wizards of the Coast LLC, verfügbar unter <a href="https://www.dndbeyond.com/srd" class="ui-link">dndbeyond.com/srd</a>, lizenziert unter <a href="https://creativecommons.org/licenses/by/4.0/legalcode.de" class="ui-link">CC BY 4.0</a>. Die Texte wurden für die App aufbereitet.</p>
      <p class="small">3D-Würfel: <b>dice-box-threejs</b> von 3D Dice (MIT-Lizenz, Lizenztext unter <a href="vendor/dice-box-threejs/LICENSE" class="ui-link">vendor/dice-box-threejs/LICENSE</a>).</p>
      <p class="small muted">Inoffizielle Fan-App, nicht von Wizards of the Coast unterstützt. Eigene Einträge und Charakterdaten liegen nur in deinem Konto bzw. auf deinem Gerät.</p>`),
  });
}

// Datei als Text lesen (File.text() fehlt in älteren Safari-Versionen)
const readText = (file) => (file.text ? file.text() : new Promise((ok, fail) => {
  const r = new FileReader(); r.onload = () => ok(r.result); r.onerror = () => fail(r.error); r.readAsText(file);
}));
function importFile() {
  // iOS Safari meldet die Auswahl nur zuverlässig, wenn das Eingabefeld im Dokument hängt
  document.getElementById('import-input')?.remove();
  const input = document.createElement('input');
  input.type = 'file';
  input.id = 'import-input';
  input.accept = '.json,application/json,text/plain';
  input.style.cssText = 'position:fixed;left:-9999px;width:1px;height:1px;opacity:0';
  input.setAttribute('aria-hidden', 'true'); input.tabIndex = -1;
  document.body.append(input);
  input.onchange = async () => {
    const file = input.files?.[0];
    input.remove();
    if (!file) return;
    try {
      const n = store.importData(await readText(file));
      for (const c of store.characters()) normalize(c);
      closeModal();
      ui.view = store.active() ? 'sheet' : 'list';
      render();
      note('Datei geladen', `${n} Einträge übernommen`);
    } catch (e) { note('Datei nicht lesbar', e.message); }
  };
  input.click();
}

// Porträt verkleinern, damit es in ein Firestore-Dokument passt
function pickPortrait() {
  const input = document.createElement('input');
  input.type = 'file';
  input.accept = 'image/*';
  input.onchange = () => {
    const file = input.files?.[0];
    if (!file) return;
    const img = new Image();
    img.onload = () => {
      const max = 480;
      const k = Math.min(1, max / Math.max(img.width, img.height));
      const cv = document.createElement('canvas');
      cv.width = Math.round(img.width * k); cv.height = Math.round(img.height * k);
      cv.getContext('2d').drawImage(img, 0, 0, cv.width, cv.height);
      const url = cv.toDataURL('image/jpeg', 0.82);
      URL.revokeObjectURL(img.src);
      edit((c) => { c.portrait = url; });
    };
    img.src = URL.createObjectURL(file);
  };
  input.click();
}

// ---------- Ereignisse ----------
function setPath(obj, path, value) {
  const keys = path.split('.');
  let o = obj;
  for (let i = 0; i < keys.length - 1; i++) o = o[keys[i]] ??= /^\d+$/.test(keys[i + 1]) ? [] : {};
  o[keys[keys.length - 1]] = value;
}
function bindValue(el) {
  const t = el.dataset.type;
  if (t === 'bool' || el.type === 'checkbox') return el.checked;
  if (t === 'num') return Number(el.value) || 0;
  if (t === 'numOrEmpty') return el.value === '' ? null : Number(el.value);
  return el.value;
}

document.addEventListener('click', (ev) => {
  if (ev.target === $modal) { closeModal(); return; }
  const el = ev.target.closest('[data-act]');
  if (!el || el.tagName === 'SELECT' || (el.tagName === 'INPUT' && el.type !== 'button')) return;
  const act = el.dataset.act;
  const fn = (modalState && $modal.contains(el) && modalState.actions[act]) || A[act];
  if (fn) { ev.preventDefault(); fn(el.dataset, el); }
});

document.addEventListener('change', (ev) => {
  const el = ev.target;
  if (el.dataset.actChange) {
    const act = el.dataset.actChange;
    if (act === 'save-toggle') { edit((c) => { const s = new Set(c.saves || []); el.checked ? s.add(el.dataset.id) : s.delete(el.dataset.id); c.saves = [...s]; }); return; }
    if (act === 'class-change') {
      edit((c) => { const k = c.classes[Number(el.dataset.i)]; k.id = el.value; const def = R.classDef(el.value); if (def) k.name = def.name; });
      return;
    }
    const fn = modalState?.actions[act];
    if (fn) fn(el.dataset, el);
    return;
  }
  if (el.dataset.bind && !el.dataset.live) edit((c) => setPath(c, el.dataset.bind, bindValue(el)));
});

// Textfelder speichern beim Tippen, ohne die Seite neu aufzubauen
let liveTimer = null;
document.addEventListener('input', (ev) => {
  const el = ev.target;
  if (!el.dataset.bind || !el.dataset.live) return;
  clearTimeout(liveTimer);
  liveTimer = setTimeout(() => edit((c) => setPath(c, el.dataset.bind, el.value), 'silent'), 400);
});

boot().catch((e) => { $app.innerHTML = `<div class="boot">Fehler beim Laden: ${esc(e.message)}</div>`; console.error(e); });
