// Baut data/rules.json aus den Klassendaten von Solo-DM/Veilbound.
// Übernommen werden nur Inhalte, die sich auf das deutsche SRD 5.2.1 (CC BY 4.0) berufen;
// Unterklassen aus dem Spielerhandbuch bleiben draußen.
// Aufruf: node scripts/build-rules.mjs [Pfad zu solo-dm/data/srd]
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
const feature = (f) => ({ name: f.name, text: f.summary || '' });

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
