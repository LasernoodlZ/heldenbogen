// Baut data/rules.json aus den Klassendaten von Solo-DM/Veilbound.
// Übernommen werden nur Inhalte, die sich auf das deutsche SRD 5.2.1 (CC BY 4.0) berufen;
// Unterklassen aus dem Spielerhandbuch bleiben draußen.
// Aufruf: node scripts/build-rules.mjs <Pfad zu solo-dm/data/srd>
// Vorher: node scripts/build-features.mjs <srd.txt> (erzeugt scripts/srd-features.json)
import fs from 'fs';
import path from 'path';

const src = process.argv[2] || process.env.SRD_SOURCE;
if (!src) { console.error('Pfad zur Quelle als Argument angeben'); process.exit(1); };
const read = (rel) => JSON.parse(fs.readFileSync(path.join(src, rel), 'utf8'));
const onlySrd = (obj) => {
  const docs = new Set([...JSON.stringify(obj).matchAll(/"document":\s*"([^"]+)"/g)].map((m) => m[1]));
  return docs.size > 0 && [...docs].every((d) => d === 'DE_SRD_CC_v5.2.1');
};

const ABBR = { Stärke: 'str', Geschicklichkeit: 'dex', Konstitution: 'con', Intelligenz: 'int', Weisheit: 'wis', Charisma: 'cha' };
const CASTER = { full_caster: 'full', half_caster: 'half', pact_magic: 'pact' };
const feature = (f) => ({ name: f.name, level: f.level, text: f.summary || '' });

const classes = [];
for (const file of fs.readdirSync(path.join(src, 'class-progressions'))) {
  const c = read(path.join('class-progressions', file));
  const levels = {};
  for (const [lvl, data] of Object.entries(c.levels || {})) {
    levels[lvl] = {
      features: (data.features || []).map(feature),
      resourceUpdates: data.resourceUpdates || [],
    };
  }
  classes.push({
    id: c.id,
    name: c.name,
    hitDie: Number(String(c.hitDie).replace(/\D/g, '')),
    saves: (c.savingThrows || []).map((s) => ABBR[s]).filter(Boolean),
    armor: c.armorProficiencies || [],
    weapons: c.weaponProficiencies || [],
    caster: c.spellcasting ? CASTER[c.spellcasting.type] || null : null,
    spellAbility: c.spellcasting ? ABBR[c.spellcasting.ability] || null : null,
    cantrips: c.spellcasting?.cantripsKnown || null,
    subclassLevel: c.subclass?.selectionLevel || 3,
    resources: (c.resources || []).map((r) => ({
      id: r.id, name: r.name, reset: r.reset || null, resetByLevel: r.resetByLevel || null,
      valuesByLevel: r.valuesByLevel || null, amountFormula: r.amountFormula || r.formula || null,
    })),
    levels,
  });
}
classes.sort((a, b) => a.name.localeCompare(b.name, 'de'));

const subclasses = [];
for (const file of fs.readdirSync(path.join(src, 'subclasses'))) {
  const s = read(path.join('subclasses', file));
  if (!onlySrd(s)) continue;
  const featuresByLevel = {};
  for (const [lvl, list] of Object.entries(s.featuresByLevel || {})) featuresByLevel[lvl] = list.map(feature);
  subclasses.push({ id: s.id, classId: s.classId, name: s.name, featuresByLevel });
}

// ---------- SRD-Wortlaut und Spielmechanik ----------
// Für diese Klassen und Unterklassen ersetzen die Merkmale aus scripts/srd-features.json
// (direkt aus dem SRD-Text) die Zusammenfassungen der Klassendaten.
const SRD = JSON.parse(fs.readFileSync(new URL('./srd-features.json', import.meta.url), 'utf8'));
const FROM_SRD = { classes: ['barde'], subclasses: ['barde:Schule des Wissens'] };
const BI = { classId: 'barde', resourceId: 'bardische_inspiration' };
// Was die App mit einem Merkmal tun kann. uses: verbraucht eine Anwendung der Ressource; choice: Auswahl des Spielers.
const AUTOMATION = {
  'barde|Bardische Inspiration': { uses: BI, mode: 'grant', action: 'Bonusaktion', range: '18 m' },
  'barde|Alleskönner': { aliases: ['Tausendsassa'] },
  'barde|Expertise': { choice: { type: 'expertise', count: 2 } },
  'barde|Attributswerterhöhung': { asi: true },
  'barde|Epische Gabe': { asi: true },
  'Schule des Wissens|Schneidende Worte': { uses: BI, mode: 'subtract', action: 'Reaktion', range: '18 m', aliases: ['Schnitte'] },
  'Schule des Wissens|Zusätzliches Wissen': { choice: { type: 'skills', count: 3 }, aliases: ['Bonus-Fertigkeiten'] },
  'Schule des Wissens|Magische Entdeckungen': { choice: { type: 'spells', count: 2, lists: ['Druide', 'Kleriker', 'Magier'], always: true }, aliases: ['Zauber stehlen'] },
  'Schule des Wissens|Grenzenlose Begabung': { uses: BI, mode: 'add-refund' },
};
const fkey = (owner, name) => `${owner}:${name.toLowerCase().replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')}`;
const withAutomation = (ownerKey, ownerName, f) => ({ key: fkey(ownerKey, f.name), name: f.name, level: f.level, text: f.text, ...(AUTOMATION[`${ownerName}|${f.name}`] || {}) });
for (const c of classes) {
  if (!FROM_SRD.classes.includes(c.id)) continue;
  const byLevel = {};
  for (const f of SRD.classes[c.id]) (byLevel[f.level] ??= []).push(withAutomation(c.id, c.id, f));
  for (let l = 1; l <= 20; l++) { c.levels[l] ??= { features: [], resourceUpdates: [] }; c.levels[l].features = byLevel[l] || []; }
  if (SRD.prepared[c.id] && Object.keys(SRD.prepared[c.id]).length) c.preparedByLevel = SRD.prepared[c.id];
}
for (const sc of subclasses) {
  const id = `${sc.classId}:${sc.name}`;
  if (!FROM_SRD.subclasses.includes(id)) continue;
  const byLevel = {};
  for (const f of SRD.subclasses[id]) (byLevel[f.level] ??= []).push(withAutomation(sc.id, sc.name, f));
  sc.featuresByLevel = byLevel;
}

const lp = read('level-progression.json');
const rules = {
  source: 'System Reference Document 5.2.1 (deutsch), CC BY 4.0',
  xp: [0, 300, 900, 2700, 6500, 14000, 23000, 34000, 48000, 64000, 85000, 100000, 120000, 140000, 165000, 195000, 225000, 265000, 305000, 355000],
  proficiency: lp.proficiencyBonus,
  slots: lp.spellSlots,
  classes,
  subclasses,
};
fs.writeFileSync(new URL('../data/rules.json', import.meta.url), JSON.stringify(rules));
console.log('Klassen:', classes.length, '| Unterklassen:', subclasses.map((s) => s.name).join(', '));
