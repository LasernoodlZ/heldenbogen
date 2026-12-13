// Prüft den Rechenkern mit Tharions Werten. Aufruf: node --test test/
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import * as R from '../js/rules.js';
import { normalize, newCharacter } from '../js/character.js';

R.setRules(JSON.parse(fs.readFileSync(new URL('../data/rules.json', import.meta.url))));
const file = new URL('./fixture-barde.json', import.meta.url);
const fresh = () => normalize(JSON.parse(fs.readFileSync(file, 'utf8')));

test('Grundwerte wie auf dem Papierbogen', () => {
  const c = fresh();
  assert.equal(R.totalLevel(c), 4);
  assert.equal(R.profBonus(c), 2);
  assert.equal(R.armorClass(c), 13);
  assert.equal(R.initiative(c), 2);
  assert.equal(R.passivePerception(c), 13);
  assert.equal(R.saveBonus(c, 'dex'), 4);
  assert.equal(R.saveBonus(c, 'cha'), 6);
  assert.equal(R.saveBonus(c, 'str'), -1);
  assert.equal(R.spellSaveDC(c), 14);
  assert.equal(R.spellAttack(c), 6);
});

test('Fertigkeiten mit Expertise und Alleskönner', () => {
  const c = fresh();
  const s = (id) => R.skillBonus(c, id);
  assert.equal(s('auftreten'), 8);
  assert.equal(s('ueberzeugen'), 8);
  assert.equal(s('taeuschen'), 6);
  assert.equal(s('einschuechtern'), 5);
  assert.equal(s('athletik'), 0);
  assert.equal(s('arkane-kunde'), 3);
  assert.equal(s('geschichte'), 4);
  assert.equal(s('akrobatik'), 4);
  assert.equal(s('heimlichkeit'), 3);
  assert.equal(s('wahrnehmung'), 3);
  assert.equal(s('heilkunde'), 2);
});

test('Zauberplätze, Bardische Inspiration, Angriffe', () => {
  const c = fresh();
  assert.deepEqual(R.slotTable(c).slice(0, 3), [4, 3, 0]);
  const bi = R.resourceInfo(c, c.resources[0]);
  assert.equal(bi.max, 4);
  assert.equal(bi.die, 'W6');
  assert.equal(bi.reset, 'long');
  assert.equal(R.attackBonus(c, c.attacks[0]), 4);
  assert.equal(R.attackDamage(c, c.attacks[0]), '1W4+2');
  assert.equal(R.attackDamage(c, c.attacks[1]), '1W4');
});

test('Erfahrung und Stufe 5', () => {
  const c = fresh();
  assert.equal(R.levelForXp(c.xp), 4);
  assert.equal(R.xpForLevel(5), 6500);
  c.classes[0].level = 5;
  assert.equal(R.profBonus(c), 3);
  assert.deepEqual(R.slotTable(c).slice(0, 3), [4, 3, 2]);
  const bi = R.resourceInfo(c, c.resources[0]);
  assert.equal(bi.die, 'W8');
  assert.equal(bi.reset, 'short');
});

test('Rasten setzen das Richtige zurück', () => {
  const c = fresh();
  c.hp.current = 5; c.hp.temp = 4; c.hitDice.used = 3;
  c.spellcasting.used = { 1: 4, 2: 2 };
  c.resources[0].used = 3;
  c.spells.find((s) => s.ref === 'segnen').free.used = 1;
  c.inventory.find((i) => i.charges).charges.used = 1;
  R.shortRest(c);
  assert.equal(c.resources[0].used, 3, 'Inspiration kommt auf Stufe 4 erst bei langer Rast');
  assert.equal(c.spellcasting.used[1], 4);
  R.longRest(c);
  assert.equal(c.hp.current, 23); assert.equal(c.hp.temp, 0); assert.equal(c.hitDice.used, 0);
  assert.deepEqual(c.spellcasting.used, {});
  assert.equal(c.resources[0].used, 0);
  assert.equal(c.spells.find((s) => s.ref === 'segnen').free.used, 0);
  assert.equal(c.inventory.find((i) => i.charges).charges.used, 0);
});

test('Schaden trifft zuerst temporäre TP', () => {
  const c = fresh();
  c.hp.temp = 5;
  R.applyDamage(c, 8);
  assert.equal(c.hp.temp, 0); assert.equal(c.hp.current, 20);
  R.applyHealing(c, 50);
  assert.equal(c.hp.current, 23);
});

test('Würfel', () => {
  assert.deepEqual(R.parseDice('2W8+3'), [{ sign: 1, count: 2, sides: 8 }, { sign: 1, value: 3 }]);
  assert.equal(R.parseDice('2W8+x'), null);
  const seq = [0.99, 0.0];
  const r = R.roll('1W20+5', { mode: 'adv', rng: () => seq.shift() });
  assert.equal(r.total, 25); assert.equal(r.natural, 20);
  const k = R.roll('1W4+2', { crit: true, rng: () => 0.5 });
  assert.equal(k.parts[0].results.length, 2);
});

test('Neuer Charakter aus Klassendaten', () => {
  const c = newCharacter({ name: 'Test', species: 'Mensch', classId: 'kaempfer', level: 3, scores: { str: 16, dex: 12, con: 14, int: 10, wis: 10, cha: 8 } });
  assert.deepEqual(c.saves, ['str', 'con']);
  assert.equal(c.hp.max, 10 + 2 + 2 * (6 + 2));
  assert.ok(c.features.length > 0);
});

test('Migration: Merkmale aus dem SRD zugeordnet, nichts doppelt', () => {
  const c = fresh();
  const keys = c.features.map((f) => f.key).filter(Boolean);
  assert.equal(new Set(keys).size, keys.length, 'keine doppelten Merkmale');
  for (const k of ['barde:bardische-inspiration', 'barde:alleskoenner', 'barde:expertise', 'barde:attributswerterhoehung',
    'schule-des-wissens:schneidende-worte', 'schule-des-wissens:zusaetzliches-wissen']) assert.ok(keys.includes(k), k);
  assert.ok(!c.features.some((f) => /^(Schnitte|Bonus-Fertigkeiten|Tausendsassa|Zauber stehlen)$/.test(f.name)), 'alte Namen ersetzt');
  assert.ok(!keys.includes('schule-des-wissens:magische-entdeckungen'), 'Stufe 6 noch nicht aktiv');
  assert.match(c.features.find((f) => f.key === 'barde:attributswerterhoehung').note, /Feenberührt/);
  assert.ok(c.features.some((f) => f.name === 'Feenberührt' && f.source === 'Talent'), 'Talent bleibt');
  assert.equal(c.rulesVersion, 2);
  // Werte unverändert
  assert.equal(R.skillBonus(c, 'motiv-erkennen'), 3);
  assert.equal(c.xp, 5456);
});

test('Migration setzt Tharions Fertigkeiten aus Zusätzliches Wissen', () => {
  const raw = JSON.parse(fs.readFileSync(file, 'utf8'));
  const c = normalize({ ...raw, id: 'tharion-flintquill' });
  assert.equal(c.skillSources.geschichte, 'Schule des Wissens');
  assert.equal(c.skillSources.nachforschungen, 'Schule des Wissens');
  assert.equal(c.skillSources['motiv-erkennen'], 'Schule des Wissens');
  assert.equal(R.skillSource(c, 'auftreten'), 'Expertise');
  assert.equal(R.skillBonus(c, 'geschichte'), 4);
  assert.equal(R.skillBonus(c, 'nachforschungen'), 4);
  assert.equal(R.skillBonus(c, 'motiv-erkennen'), 3);
});

test('Schneidende Worte nutzt den Vorrat der Bardischen Inspiration', () => {
  const c = fresh();
  const def = R.featureDef('schule-des-wissens:schneidende-worte');
  assert.equal(def.action, 'Reaktion');
  assert.equal(def.range, '18 m');
  const res = R.linkedResource(c, def.uses);
  assert.equal(res.raw, c.resources.find((r) => r.classRef?.resourceId === 'bardische_inspiration'));
  assert.equal(c.resources.filter((r) => r.classRef?.resourceId === 'bardische_inspiration').length, 1, 'nur ein Vorrat');
  assert.equal(res.info.die, 'W6');
  assert.equal(res.info.max, 4);
  c.classes[0].level = 5;
  assert.equal(R.linkedResource(c, def.uses).info.die, 'W8');
});

test('Kommende Merkmale und vorbereitete Zauber', () => {
  const c = fresh();
  const defs = R.classFeatureDefs(c);
  const md = defs.find((d) => d.key === 'schule-des-wissens:magische-entdeckungen');
  const pb = defs.find((d) => d.key === 'schule-des-wissens:grenzenlose-begabung');
  assert.equal(md.level, 6); assert.equal(md.active, false);
  assert.deepEqual(md.choice.lists, ['Druide', 'Kleriker', 'Magier']);
  assert.equal(pb.level, 14); assert.equal(pb.active, false); assert.equal(pb.mode, 'add-refund');
  assert.equal(R.featureActive(c, pb), false);
  assert.equal(R.preparedMax(c), 7);
  c.classes[0].level = 5;
  assert.equal(R.preparedMax(c), 9);
});

test('Ausrüstungsplätze: Vorschlag und ausdrückliche Wahl', () => {
  const c = {
    attacks: [{ name: 'Dolch' }, { name: 'Dolch (Zweithand)' }],
    inventory: [
      { id: 'a', name: 'Lederrüstung', qty: 1, equipped: true },
      { id: 'b', name: 'Dolch', qty: 2, equipped: true },
      { id: 'c', name: 'Laute', qty: 1, equipped: true },
      { id: 'd', name: 'Ring des bezaubernden Wortes', qty: 1, equipped: true },
      { id: 'e', name: 'Umhang', qty: 1, equipped: false },
    ],
  };
  let { slots, loose } = R.equipLayout(c);
  assert.equal(slots.armor[0].id, 'a');
  assert.equal(slots.main[0].id, 'b');
  assert.equal(slots.off[0].id, 'b');
  assert.equal(slots.ring1[0].id, 'd');
  assert.equal(slots.cloak.length, 0);
  assert.equal(slots.extra1[0].id, 'c');
  assert.equal(loose.length, 0);
  c.inventory[2].slot = 'off';
  ({ slots, loose } = R.equipLayout(c));
  assert.equal(slots.off[0].id, 'c');
  assert.equal(slots.main[0].id, 'b');
  assert.equal(loose.length, 0);
});

test('Kampfzauber werden erkannt', () => {
  const spells = new Map(JSON.parse(fs.readFileSync(new URL('../data/spells.json', import.meta.url), 'utf8')).map((x) => [x.id, x]));
  const k = (id) => R.spellCombat(spells.get(id));
  assert.equal(k('gehaessiger-spott').save, 'Weisheit');
  assert.ok(k('gehaessiger-spott').damage && k('gehaessiger-spott').auto);
  assert.equal(k('donnerwoge').save, 'Konstitution');
  assert.equal(k('heilendes-wort').timing, 'Bonusaktion');
  assert.ok(k('heilendes-wort').heal);
  assert.equal(k('nebelschritt').timing, 'Bonusaktion');
  assert.equal(k('botschaft').auto, false);
  assert.equal(k('identifizieren').auto, false);
  assert.ok(k('feuerpfeil').attack);
  assert.equal(R.featureInCombat({ text: 'Vorteil bei Rettungswürfen gegen Bezaubert' }, null), true);
  assert.equal(R.featureInCombat({ text: 'Vorteil', combat: false }, null), false);
});
