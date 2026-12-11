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
