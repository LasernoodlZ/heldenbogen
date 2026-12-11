// Charaktermodell: Anlegen und Auffüllen fehlender Felder (ältere Dateien, Importe).
import * as R from './rules.js';
import { uid } from './store.js';

export function normalize(c) {
  c.kind = 'character';
  c.classes ??= [{ id: 'eigene', name: 'Klasse', level: 1, subclass: '' }];
  c.abilities ??= { str: 10, dex: 10, con: 10, int: 10, wis: 10, cha: 10 };
  c.saves ??= [];
  c.skills ??= {};
  c.flags ??= {};
  c.bonuses ??= {};
  c.ac ??= { base: 10, dex: 'full', shield: false, bonus: 0 };
  c.hp ??= { max: 8, current: 8, temp: 0 };
  c.hp.temp ??= 0;
  c.hitDice ??= { die: R.classDef(c.classes[0]?.id)?.hitDie || 8, used: 0 };
  c.deathSaves ??= { success: 0, failure: 0 };
  c.spellcasting ??= { used: {}, pactUsed: 0, slotOverride: {} };
  c.spellcasting.used ??= {};
  c.spellcasting.slotOverride ??= {};
  c.species ??= { name: '' };
  c.xp = Number(c.xp) || 0;
  c.conditions ??= [];
  c.exhaustion ??= 0;
  c.attacks ??= [];
  c.spells ??= [];
  c.resources ??= [];
  c.features ??= [];
  c.inventory ??= [];
  c.coins ??= { cp: 0, sp: 0, ep: 0, gp: 0, pp: 0 };
  c.notes ??= {};
  c.proficiencies ??= {};
  c.skillSources ??= {};
  for (const list of [c.attacks, c.spells, c.resources, c.features, c.inventory]) for (const x of list) x.id ??= uid();
  migrate(c);
  return c;
}

// Datenstand 2: Klassenmerkmale verweisen per key auf die Regeldaten (SRD-Wortlaut, Spielmechanik).
// Bestehende Einträge werden zugeordnet statt verdoppelt; Werte und Entscheidungen bleiben unberührt.
const RULES_VERSION = 2;
export function migrate(c) {
  if ((c.rulesVersion || 1) >= RULES_VERSION || !R.getRules()) return false;
  const defs = R.classFeatureDefs(c);
  const owners = new Set(defs.map((d) => d.owner));
  const norm = (s) => String(s || '').trim().toLowerCase();
  for (const def of defs) {
    const names = [def.name, ...(def.aliases || [])].map(norm);
    const hit = c.features.find((f) => (f.key === def.key) || (!f.key && names.includes(norm(f.name)) && (owners.has(f.source) || !f.source)));
    if (hit) {
      // Eigene Ergänzungen am alten Text als Notiz behalten (z. B. „Gewählt: …“)
      const extra = String(hit.text || '').split('\n\n').filter((p) => /^Gewählt:/.test(p.trim())).join('\n');
      Object.assign(hit, { key: def.key, name: def.name, source: def.owner, level: def.level, text: '' });
      if (extra && !hit.note) hit.note = extra;
      continue;
    }
    if (!def.active) continue; // künftige Merkmale zeigt die App aus den Regeldaten, sie kommen beim Stufenaufstieg dazu
    // Talent statt Attributswerterhöhung auf derselben Stufe: Merkmal mit Hinweis anlegen
    const feat = def.asi ? c.features.find((f) => f.source === 'Talent' && Number(f.level) === def.level) : null;
    c.features.push({ id: uid(), key: def.key, name: def.name, source: def.owner, level: def.level, text: '', note: feat ? `Gewählt: Talent ${feat.name}` : '' });
  }
  // Veraltete Einträge, die es in den Regeln nicht gibt (z. B. „Zauber stehlen“ aus alten Klassendaten)
  const legacy = new Set(defs.flatMap((d) => (d.aliases || []).map(norm)));
  c.features = c.features.filter((f) => f.key || !legacy.has(norm(f.name)) || !owners.has(f.source));
  for (const r of c.resources) if (r.note) r.note = r.note.replace(/\bSchnitte\b/g, 'Schneidende Worte');
  // Tharion: Fertigkeiten aus „Zusätzliches Wissen“ (Schule des Wissens), vom Spieler so festgelegt
  if (c.id === 'tharion-flintquill' && !Object.keys(c.skillSources).length) {
    for (const s of ['geschichte', 'nachforschungen', 'motiv-erkennen']) if (R.skillRank(c, s) >= 1) c.skillSources[s] = 'Schule des Wissens';
  }
  c.rulesVersion = RULES_VERSION;
  return true;
}

export function newCharacter({ name, species, classId, level, scores }) {
  const def = R.classDef(classId);
  const c = normalize({
    id: uid(), name, species: { name: species || '' },
    classes: [{ id: classId, name: def?.name || classId, level, subclass: '' }],
    abilities: scores, saves: def?.saves || [],
    xp: R.xpForLevel(level),
    proficiencies: { armor: (def?.armor || []).join(', '), weapons: (def?.weapons || []).join(', '), tools: '' },
  });
  const die = def?.hitDie || 8;
  const con = R.mod(scores.con);
  const hp = die + con + (level - 1) * (Math.floor(die / 2) + 1 + con);
  c.hp = { max: Math.max(1, hp), current: Math.max(1, hp), temp: 0 };
  c.hitDice = { die, used: 0 };
  c.ac = { base: 10, dex: 'full', shield: false, bonus: 0 };
  for (const r of def?.resources || []) {
    if (r.amountFormula || Object.values(r.valuesByLevel || {}).some((v) => typeof v === 'number')) {
      c.resources.push({ id: uid(), name: r.name, classRef: { classId, resourceId: r.id }, used: 0 });
    }
  }
  for (let l = 1; l <= level; l++) {
    for (const f of def?.levels?.[l]?.features || []) c.features.push({ id: uid(), name: f.name, source: def.name, text: f.text, level: l });
  }
  return c;
}
