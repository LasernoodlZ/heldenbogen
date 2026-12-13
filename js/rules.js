// Rechenkern: alles, was sich aus den Grundwerten eines Charakters ableiten lässt.
// Reine Funktionen ohne DOM, damit sie auch unter Node testbar sind.

export const ABILITIES = [
  { id: 'str', name: 'Stärke', short: 'ST' },
  { id: 'dex', name: 'Geschicklichkeit', short: 'GE' },
  { id: 'con', name: 'Konstitution', short: 'KO' },
  { id: 'int', name: 'Intelligenz', short: 'IN' },
  { id: 'wis', name: 'Weisheit', short: 'WE' },
  { id: 'cha', name: 'Charisma', short: 'CH' },
];
export const ABILITY_NAME = Object.fromEntries(ABILITIES.map((a) => [a.id, a.name]));

export const SKILLS = [
  { id: 'akrobatik', name: 'Akrobatik', ability: 'dex' },
  { id: 'arkane-kunde', name: 'Arkane Kunde', ability: 'int' },
  { id: 'athletik', name: 'Athletik', ability: 'str' },
  { id: 'auftreten', name: 'Auftreten', ability: 'cha' },
  { id: 'einschuechtern', name: 'Einschüchtern', ability: 'cha' },
  { id: 'fingerfertigkeit', name: 'Fingerfertigkeit', ability: 'dex' },
  { id: 'geschichte', name: 'Geschichte', ability: 'int' },
  { id: 'heilkunde', name: 'Heilkunde', ability: 'wis' },
  { id: 'heimlichkeit', name: 'Heimlichkeit', ability: 'dex' },
  { id: 'tiere', name: 'Mit Tieren umgehen', ability: 'wis' },
  { id: 'motiv-erkennen', name: 'Motiv erkennen', ability: 'wis' },
  { id: 'nachforschungen', name: 'Nachforschungen', ability: 'int' },
  { id: 'naturkunde', name: 'Naturkunde', ability: 'int' },
  { id: 'religion', name: 'Religion', ability: 'int' },
  { id: 'taeuschen', name: 'Täuschen', ability: 'cha' },
  { id: 'ueberlebenskunst', name: 'Überlebenskunst', ability: 'wis' },
  { id: 'ueberzeugen', name: 'Überzeugen', ability: 'cha' },
  { id: 'wahrnehmung', name: 'Wahrnehmung', ability: 'wis' },
];

export const CONDITIONS = [
  'Bezaubert', 'Betäubt', 'Blind', 'Erschöpft', 'Festgesetzt', 'Gelähmt', 'Gepackt', 'Kampfunfähig',
  'Liegend', 'Bewusstlos', 'Taub', 'Unsichtbar', 'Vergiftet', 'Verängstigt', 'Versteinert',
];

export const RESETS = { short: 'Kurze Rast', long: 'Lange Rast', day: 'Morgengrauen', none: 'Von Hand' };

// Stufen, auf denen die Klasse ein Talent (Attributswerterhöhung) gewährt. Stufe 19: Epische Gabe.
const ASI_LEVELS = { kaempfer: [4, 6, 8, 12, 14, 16], schurke: [4, 8, 10, 12, 16] };
export const asiLevels = (classId) => ASI_LEVELS[classId] || [4, 8, 12, 16];

let RULES = null;
export const setRules = (r) => { RULES = r; };
export const getRules = () => RULES;
export const classDef = (id) => RULES?.classes.find((c) => c.id === id) || null;
export const subclassDef = (classId, name) =>
  RULES?.subclasses.find((s) => s.classId === classId && (s.name === name || s.id === name)) || null;

export const mod = (score) => Math.floor((Number(score) - 10) / 2);
export const fmt = (n) => (n >= 0 ? `+${n}` : `${n}`);

export const totalLevel = (c) => (c.classes || []).reduce((s, k) => s + (Number(k.level) || 0), 0) || 1;
export const profBonus = (c) => {
  const lvl = Math.min(20, totalLevel(c));
  return RULES?.proficiency?.[lvl] ?? Math.ceil(lvl / 4) + 1;
};
export const classLevel = (c, classId) => (c.classes || []).find((k) => k.id === classId)?.level || 0;

export const abilityScore = (c, id) => Number(c.abilities?.[id]) || 10;
export const abilityMod = (c, id) => mod(abilityScore(c, id));

export const hasJackOfAllTrades = (c) => !!c.flags?.jackOfAllTrades || classLevel(c, 'barde') >= 2;

export function saveBonus(c, id) {
  const prof = (c.saves || []).includes(id) ? profBonus(c) : 0;
  return abilityMod(c, id) + prof + (Number(c.bonuses?.saves) || 0);
}

// Übungsgrad einer Fertigkeit: 0 = keine, 1 = geübt, 2 = Expertise
export const skillRank = (c, id) => Number(c.skills?.[id]) || 0;
export function skillBonus(c, id) {
  const skill = SKILLS.find((s) => s.id === id);
  const rank = skillRank(c, id);
  const pb = profBonus(c);
  let prof = 0;
  if (rank === 2) prof = pb * 2;
  else if (rank === 1) prof = pb;
  else if (hasJackOfAllTrades(c)) prof = Math.floor(pb / 2);
  return abilityMod(c, skill.ability) + prof + (Number(c.bonuses?.skills?.[id]) || 0);
}

export const initiative = (c) => abilityMod(c, 'dex') + (Number(c.bonuses?.initiative) || 0);
export const passivePerception = (c) => 10 + skillBonus(c, 'wahrnehmung');

export function armorClass(c) {
  const ac = c.ac || {};
  const dex = abilityMod(c, 'dex');
  let dexPart = dex;
  if (ac.dex === 'none') dexPart = 0;
  else if (ac.dex === 'max2') dexPart = Math.min(2, dex);
  return (Number(ac.base) || 10) + dexPart + (ac.shield ? 2 : 0) + (Number(ac.bonus) || 0);
}

// ---------- Zauberwirken ----------
export function spellAbility(c) {
  if (c.spellcasting?.ability) return c.spellcasting.ability;
  for (const k of c.classes || []) {
    const def = classDef(k.id);
    if (def?.spellAbility) return def.spellAbility;
  }
  return null;
}
export function spellSaveDC(c) {
  const ab = spellAbility(c);
  return ab ? 8 + profBonus(c) + abilityMod(c, ab) + (Number(c.bonuses?.spellDC) || 0) : null;
}
export function spellAttack(c) {
  const ab = spellAbility(c);
  return ab ? profBonus(c) + abilityMod(c, ab) + (Number(c.bonuses?.spellAttack) || 0) : null;
}

// Zauberplätze nach Klassentabelle (Klassenkombination nach SRD: volle Stufen + halbe Stufen aufgerundet)
export function slotTable(c) {
  const casters = (c.classes || []).map((k) => ({ k, def: classDef(k.id) })).filter((x) => x.def?.caster && x.def.caster !== 'pact');
  if (!casters.length || !RULES) return [];
  let row;
  if (casters.length === 1) {
    const { k, def } = casters[0];
    row = RULES.slots[def.caster]?.[Math.min(20, k.level)] || [];
  } else {
    let lvl = 0;
    for (const { k, def } of casters) lvl += def.caster === 'full' ? k.level : Math.ceil(k.level / 2);
    row = RULES.slots.full[Math.min(20, Math.max(1, lvl))] || [];
  }
  return row.map((n) => Number(n) || 0);
}
export function pactSlots(c) {
  const k = (c.classes || []).find((x) => classDef(x.id)?.caster === 'pact');
  if (!k || !RULES) return null;
  return RULES.slots.pact[Math.min(20, k.level)] || null;
}
// Maximale Plätze je Grad: Tabelle, außer der Charakter hat sie von Hand überschrieben
export function slotMax(c, grade) {
  const manual = c.spellcasting?.slotOverride?.[grade];
  if (manual !== undefined && manual !== null && manual !== '') return Number(manual);
  return slotTable(c)[grade - 1] || 0;
}

// ---------- Formeln für Ressourcen ----------
const FORMULA_VARS = {
  strengthModifier: 'str', dexterityModifier: 'dex', constitutionModifier: 'con',
  intelligenceModifier: 'int', wisdomModifier: 'wis', charismaModifier: 'cha',
};
export function evalFormula(c, expr, { classId } = {}) {
  if (expr === null || expr === undefined || expr === '') return 0;
  if (typeof expr === 'number') return expr;
  if (/^-?\d+$/.test(String(expr).trim())) return Number(expr);
  let s = String(expr);
  s = s.replace(/\b(strength|dexterity|constitution|intelligence|wisdom|charisma)Modifier\b/g, (m) => `(${abilityMod(c, FORMULA_VARS[m])})`);
  s = s.replace(/\bmod\.(str|dex|con|int|wis|cha)\b/g, (_, a) => `(${abilityMod(c, a)})`);
  s = s.replace(/\b(proficiencyBonus|prof)\b/g, `(${profBonus(c)})`);
  s = s.replace(/\bclassLevel\b/g, `(${classId ? classLevel(c, classId) : totalLevel(c)})`);
  s = s.replace(/\blevel\b/g, `(${totalLevel(c)})`);
  s = s.replace(/\b(max|min|floor|ceil)\b/g, 'Math.$1');
  if (!/^[\d\s+\-*/().,Mathaxminflorceil]*$/.test(s)) return 0;
  try { return Math.floor(Function(`"use strict";return (${s});`)()); } catch { return 0; }
}

// Ressource eines Charakters mit aktuellen Werten (Würfel und Rastart können von der Klassenstufe abhängen)
export function resourceInfo(c, r) {
  let die = r.die || null;
  let reset = r.reset || 'long';
  let max = evalFormula(c, r.max, { classId: r.classRef?.classId });
  if (r.classRef) {
    const def = classDef(r.classRef.classId);
    const res = def?.resources.find((x) => x.id === r.classRef.resourceId);
    const lvl = String(classLevel(c, r.classRef.classId));
    if (res) {
      const v = res.valuesByLevel?.[lvl];
      if (typeof v === 'string' && /^W\d+/.test(v)) die = v;
      else if (typeof v === 'number' && (r.max === undefined || r.max === null || r.max === '')) max = v;
      const rs = res.resetByLevel?.[lvl] || res.reset;
      if (rs) reset = rs.startsWith('short') ? 'short' : rs.startsWith('long') ? 'long' : reset;
      if ((r.max === undefined || r.max === null || r.max === '') && res.amountFormula) max = evalFormula(c, res.amountFormula, { classId: r.classRef.classId });
    }
  }
  return { ...r, die, reset, max: Math.max(0, max), used: Math.min(Number(r.used) || 0, Math.max(0, max)) };
}

// ---------- Angriffe ----------
export function attackBonus(c, a) {
  return abilityMod(c, a.ability || 'str') + (a.proficient === false ? 0 : profBonus(c)) + (Number(a.bonus) || 0);
}
export function attackDamage(c, a) {
  const m = (a.addMod === false ? 0 : abilityMod(c, a.ability || 'str')) + (Number(a.damageBonus ?? a.bonus) || 0);
  const dice = (a.dice || '').trim();
  if (!dice) return m ? String(m) : '';
  return m ? `${dice}${m > 0 ? '+' : ''}${m}` : dice;
}

// ---------- Erfahrung ----------
export const xpTable = () => RULES?.xp || [0, 300, 900, 2700, 6500, 14000, 23000, 34000, 48000, 64000, 85000, 100000, 120000, 140000, 165000, 195000, 225000, 265000, 305000, 355000];
export function levelForXp(xp) {
  const t = xpTable();
  let lvl = 1;
  for (let i = 0; i < t.length; i++) if (xp >= t[i]) lvl = i + 1;
  return lvl;
}
export const xpForLevel = (lvl) => xpTable()[Math.min(20, Math.max(1, lvl)) - 1];

// ---------- Würfel ----------
// Versteht „1W20+5“, „2d8 + 3“, „1W4+1W6+2“
export function parseDice(expr) {
  const s = String(expr || '').replace(/\s+/g, '').replace(/[wW]/g, 'd');
  if (!s) return null;
  const terms = [];
  const re = /([+-]?)(\d*)d(\d+)|([+-]?)(\d+)/g;
  let m; let consumed = 0;
  while ((m = re.exec(s))) {
    if (m.index !== consumed) return null;
    consumed = re.lastIndex;
    if (m[3]) terms.push({ sign: m[1] === '-' ? -1 : 1, count: Number(m[2] || 1), sides: Number(m[3]) });
    else terms.push({ sign: m[4] === '-' ? -1 : 1, value: Number(m[5]) });
  }
  return consumed === s.length && terms.length ? terms : null;
}

export function roll(expr, { mode = 'normal', crit = false, rng = Math.random } = {}) {
  const terms = parseDice(expr);
  if (!terms) return null;
  const parts = [];
  let total = 0;
  let natural = null;
  for (const t of terms) {
    if (t.value !== undefined) { total += t.sign * t.value; parts.push({ value: t.sign * t.value }); continue; }
    const count = crit ? t.count * 2 : t.count;
    if (t.sides === 20 && t.count === 1 && mode !== 'normal') {
      const a = 1 + Math.floor(rng() * 20); const b = 1 + Math.floor(rng() * 20);
      const pick = mode === 'adv' ? Math.max(a, b) : Math.min(a, b);
      natural = pick;
      total += t.sign * pick;
      parts.push({ sides: 20, results: [a, b], kept: pick, sign: t.sign });
      continue;
    }
    const results = Array.from({ length: count }, () => 1 + Math.floor(rng() * t.sides));
    if (t.sides === 20 && t.count === 1) natural = results[0];
    total += t.sign * results.reduce((x, y) => x + y, 0);
    parts.push({ sides: t.sides, results, sign: t.sign });
  }
  return { expr, total, parts, natural, mode, crit };
}

// ---------- Rasten ----------
export function shortRest(c) {
  for (const r of c.resources || []) if (resourceInfo(c, r).reset === 'short') r.used = 0;
  if (c.spellcasting?.pactUsed) c.spellcasting.pactUsed = 0;
  for (const s of c.spells || []) if (s.free?.reset === 'short') s.free.used = 0;
  for (const i of c.inventory || []) if (i.charges?.reset === 'short') i.charges.used = 0;
  c.deathSaves = { success: 0, failure: 0 };
  return c;
}

export function longRest(c) {
  shortRest(c);
  c.hp.current = Number(c.hp.max) || 0;
  c.hp.temp = 0;
  c.hitDice.used = 0;
  if (c.spellcasting) { c.spellcasting.used = {}; c.spellcasting.pactUsed = 0; }
  for (const r of c.resources || []) if (['long', 'day', 'short'].includes(resourceInfo(c, r).reset)) r.used = 0;
  for (const s of c.spells || []) if (s.free && s.free.reset !== 'none') s.free.used = 0;
  for (const i of c.inventory || []) if (i.charges && i.charges.reset !== 'none') i.charges.used = 0;
  c.exhaustion = Math.max(0, (Number(c.exhaustion) || 0) - 1);
  c.concentration = null;
  return c;
}

// Schaden zuerst von temporären TP abziehen
export function applyDamage(c, amount) {
  let rest = Math.max(0, Number(amount) || 0);
  const temp = Number(c.hp.temp) || 0;
  const fromTemp = Math.min(temp, rest);
  c.hp.temp = temp - fromTemp;
  rest -= fromTemp;
  c.hp.current = Math.max(0, (Number(c.hp.current) || 0) - rest);
  return c;
}
export function applyHealing(c, amount) {
  const healed = Math.max(0, Number(amount) || 0);
  if (c.hp.current === 0 && healed > 0) c.deathSaves = { success: 0, failure: 0 };
  c.hp.current = Math.min(Number(c.hp.max) || 0, (Number(c.hp.current) || 0) + healed);
  return c;
}

// ---------- Klassen- und Unterklassenmerkmale ----------
// Alle Merkmale aus den Regeldaten, die zu den Klassen des Charakters gehören (auch künftige Stufen)
export function classFeatureDefs(c) {
  const out = [];
  for (const k of c.classes || []) {
    const def = classDef(k.id);
    if (!def) continue;
    for (let l = 1; l <= 20; l++) {
      for (const f of def.levels?.[l]?.features || []) out.push({ ...f, level: f.level || l, owner: def.name, classId: k.id, active: l <= k.level });
    }
    const sub = k.subclass ? subclassDef(k.id, k.subclass) : null;
    for (const [l, list] of Object.entries(sub?.featuresByLevel || {})) {
      for (const f of list) out.push({ ...f, level: f.level || Number(l), owner: sub.name, classId: k.id, subclass: true, active: Number(l) <= k.level });
    }
  }
  return out.sort((a, b) => a.level - b.level);
}
export function featureDef(key) {
  if (!key || !RULES) return null;
  for (const c of RULES.classes) for (const l of Object.values(c.levels || {})) for (const f of l.features || []) if (f.key === key) return { ...f, owner: c.name, classId: c.id };
  for (const s of RULES.subclasses) for (const list of Object.values(s.featuresByLevel || {})) for (const f of list) if (f.key === key) return { ...f, owner: s.name, classId: s.classId, subclass: true };
  return null;
}
// Ist das Merkmal auf der aktuellen Stufe schon freigeschaltet?
export function featureActive(c, def) {
  if (!def) return true;
  const k = (c.classes || []).find((x) => x.id === def.classId);
  return !!k && k.level >= (def.level || 1);
}
// Ressource des Charakters, auf die ein Merkmal zugreift (z. B. Schneidende Worte → Bardische Inspiration)
export function linkedResource(c, uses) {
  if (!uses) return null;
  const r = (c.resources || []).find((x) => x.classRef?.classId === uses.classId && x.classRef?.resourceId === uses.resourceId);
  return r ? { raw: r, info: resourceInfo(c, r) } : null;
}

// Woher eine Fertigkeitsübung stammt: von Hand eingetragen, sonst „Expertise“ bei doppeltem Übungsbonus
export function skillSource(c, id) {
  const own = c.skillSources?.[id];
  if (skillRank(c, id) === 2) return own ? `${own} · Expertise` : 'Expertise';
  return skillRank(c, id) === 1 ? own || '' : '';
}

// Höchstzahl vorbereiteter Zauber laut Klassentabelle (ohne „stets vorbereitete“)
export function preparedMax(c) {
  let sum = 0; let any = false;
  for (const k of c.classes || []) {
    const t = classDef(k.id)?.preparedByLevel;
    if (t) { any = true; sum += t[Math.min(20, k.level)] || 0; }
  }
  return any ? sum : null;
}

export const hitDieOf = (c) => Number(c.hitDice?.die) || classDef(c.classes?.[0]?.id)?.hitDie || 8;
export const hitDiceTotal = (c) => totalLevel(c);

// ---------- Ausrüstungsplätze ----------
export const EQUIP_SLOTS = [
  ['head', 'Kopf'], ['neck', 'Hals'], ['cloak', 'Umhang'], ['armor', 'Rüstung'], ['main', 'Haupthand'], ['off', 'Nebenhand'],
  ['hands', 'Hände'], ['belt', 'Gürtel'], ['feet', 'Füße'], ['ring1', 'Ring links'], ['ring2', 'Ring rechts'],
];
// Freie Zusatzplätze neben der Puppe (Instrument, Fokus, Werkzeug …)
export const EXTRA_SLOTS = [1, 2, 3, 4, 5].map((n) => [`extra${n}`, `Zusatz ${n}`]);
export const ALL_SLOTS = [...EQUIP_SLOTS, ...EXTRA_SLOTS];
const SLOT_GUESS = [
  ['armor', /rüstung|kettenhemd|panzer|brustplatte|halbplatte|wams/i],
  ['off', /schild/i],
  ['ring', /^ring\b|\bring des|\bring der|siegelring/i],
  ['neck', /amulett|halskette|kette des|medaillon|anhänger|talisman/i],
  ['cloak', /umhang|mantel|cape\b/i],
  ['hands', /handschuh|armschiene/i],
  ['feet', /stiefel|schuhe|sandalen/i],
  ['head', /helm|\bhut\b|kappe|stirnreif|diadem|krone|kapuze|brille/i],
  ['belt', /gürtel/i],
];
// Platz, den ein Gegenstand ohne ausdrückliche Wahl bekommt ('' = keiner)
export function guessSlot(c, item) {
  const name = item.name || '';
  for (const [slot, re] of SLOT_GUESS) if (re.test(name)) return slot;
  const low = name.trim().toLowerCase();
  if (low && (c.attacks || []).some((a) => (a.name || '').toLowerCase().startsWith(low))) return 'hand';
  return '';
}
// Verteilt angelegte Gegenstände auf die Plätze; was keinen Platz hat, landet in "loose"
export function equipLayout(c) {
  const slots = Object.fromEntries(ALL_SLOTS.map(([k]) => [k, []]));
  const loose = [];
  const worn = (c.inventory || []).filter((i) => i.equipped && (Number(i.qty) || 0) > 0);
  const free = (k) => !slots[k].length;
  const pending = [];
  for (const item of worn) {
    if (item.slot === 'none') loose.push(item);
    else if (slots[item.slot]) slots[item.slot].push(item);
    else pending.push([item, guessSlot(c, item)]);
  }
  const order = (g) => (g === 'hand' ? 1 : 0);
  pending.sort((a, b) => order(a[1]) - order(b[1]));
  for (const [item, g] of pending) {
    if (g === 'ring') slots[free('ring1') || !free('ring2') ? 'ring1' : 'ring2'].push(item);
    else if (g === 'hand') {
      if (free('main')) {
        slots.main.push(item);
        if ((Number(item.qty) || 0) >= 2 && free('off')) slots.off.push(item);
      } else if (free('off')) slots.off.push(item);
      else loose.push(item);
    } else if (g) slots[g].push(item);
    else loose.push(item);
  }
  // Was keinen Körperplatz hat, füllt die Zusatzplätze; erst danach bleibt etwas übrig
  const rest = [];
  for (const item of loose) {
    const k = EXTRA_SLOTS.map(([x]) => x).find((x) => !slots[x].length);
    if (k && item.slot !== 'none') slots[k].push(item); else rest.push(item);
  }
  return { slots, loose: rest };
}

// ---------- Kampf ----------
const SAVE_RE = /(Stärke|Geschicklichkeits?|Konstitutions?|Intelligenz|Weisheits?|Charisma)rettungswurf/i;
// Was ein Zauber im Kampf tut: Angriffswurf, Rettungswurf, Schaden, Heilung, Zeitpunkt
export function spellCombat(s) {
  const t = String(s?.text || '').replace(/\s+/g, ' ');
  const ct = String(s?.castingTime || '');
  const sv = t.match(SAVE_RE);
  const timing = /Reaktion/i.test(ct) ? 'Reaktion' : /Bonusaktion/i.test(ct) ? 'Bonusaktion' : /^Aktion/i.test(ct) ? 'Aktion' : '';
  const info = {
    attack: /Zauberangriff|Angriffswurf mit (einem|dem) Zauber/i.test(t),
    save: sv ? sv[1].replace(/s$/, '') : null,
    damage: /\d+W\d+[^.]{0,60}Schaden/i.test(t),
    heal: /Trefferpunkte?n?[^.]{0,80}zurück|erhält Trefferpunkte/i.test(t),
    timing,
  };
  info.auto = !!timing && (info.damage || info.attack || info.heal || !!info.save || timing !== 'Aktion');
  return info;
}
export const SAVE_ABBR = { Stärke: 'ST', Geschicklichkeit: 'GE', Konstitution: 'KO', Intelligenz: 'IN', Weisheit: 'WE', Charisma: 'CH' };

// Merkmal im Kampf-Tab zeigen? Eigene Wahl (f.combat) geht vor, sonst nach Aktion oder Stichworten
const COMBAT_WORDS = /Rettungsw|Vorteil|Nachteil|Resistenz|Immunität|Dunkelsicht|Reaktion|Bonusaktion|Angriffsw|Schaden/i;
export function featureInCombat(f, def) {
  if (typeof f?.combat === 'boolean') return f.combat;
  if (def) return !!(def.action || def.uses);
  return COMBAT_WORDS.test(`${f?.name || ''} ${f?.text || ''}`);
}
