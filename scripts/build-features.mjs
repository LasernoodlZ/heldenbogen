// Liest Klassen- und Unterklassenmerkmale aus dem Text des deutschen SRD 5.2.1 (CC BY 4.0)
// und schreibt scripts/srd-features.json. Den Text erzeugt scripts/srd-text.mjs aus dem PDF.
// Aufruf: node scripts/build-features.mjs <srd.txt>
import fs from 'fs';

const src = process.argv[2];
if (!src) { console.error('Pfad zur Textfassung des SRD angeben'); process.exit(1); }
const fix = (s) => s.normalize('NFC').replace(/([äöüÄÖÜß]) (?=[a-zäöüß])/g, '$1').replace(/\u2011/g, '-');
const lines = fs.readFileSync(src, 'utf8').split('\n').map((l) => fix(l.replace(/\s+$/, '')))
  .filter((l) => !/^=== PAGE/.test(l) && !/^Systemreferenzdokument 5\.2\.1/.test(l));

// Klassen in der Reihenfolge des SRD; der Abschnitt einer Klasse beginnt bei „Hauptmerkmale des/der …“
const CLASSES = [
  ['barbar', 'Barbaren', 'Pfad des Berserkers'], ['barde', 'Barden', 'Schule des Wissens'], ['druide', 'Druiden', 'Zirkel des Landes'],
  ['hexenmeister', 'Hexenmeisters', 'Unhold-Schutzherr'], ['kaempfer', 'Kämpfers', 'Champion'], ['kleriker', 'Klerikers', 'Domäne des Lebens'],
  ['magier', 'Magiers', 'Hervorrufer'], ['moenche', 'Mönchs', 'Krieger der Offenen Hand'], ['paladin', 'Paladins', 'Schwur der Hingabe'],
  ['schurke', 'Schurken', 'Dieb'], ['waldlaefer', 'Waldläufers', 'Jäger'], ['zauberer', 'Zauberers', 'Drakonische Zauberei'],
];
const starts = CLASSES.map(([id, gen, sub]) => ({ id, sub, at: lines.findIndex((l) => l === `Hauptmerkmale des ${gen}`) }));
const end = lines.findIndex((l, i) => i > starts.at(-1).at && /^Charakterherkunft$/.test(l.trim()));

const HEAD = /^(\d{1,2})\. Stufe: (.+)$/;
const CLASS_NAMES = ['Barbar', 'Barde', 'Druide', 'Hexenmeister', 'Kämpfer', 'Kleriker', 'Magier', 'Mönch', 'Paladin', 'Schurke', 'Waldläufer', 'Zauberer'];
// Klassentabelle („Bardenmerkmale Stufe Übungsbonus …“), die im Text von Zauberwirken mitläuft
const TABLE = /(\S+merkmale Stufe Übungsbonus[\s\S]*?)(?=Vorbereitete Zauber ab dem 1\. Grad:)/;
function prepared(table) {
  const out = {};
  for (const m of table.matchAll(/(\d{1,2}) \+\d [^]*? W\d+ (\d) (\d{1,2}) /g)) if (!out[m[1]]) out[m[1]] = Number(m[3]);
  return out;
}
function paragraphs(block) {
  let body = ''; let prev = '';
  for (const raw of block) {
    const l = raw.trim(); if (!l) continue;
    const newPara = prev && /[.:!)“]$/.test(prev) && prev.length < 44 && /^[A-ZÄÖÜ„•]/.test(l);
    if (!body) body = l;
    else if (newPara) body += '\n\n' + l;
    else if (/[a-zäöüß]-$/.test(body) && /^[a-zäöüß]/.test(l)) body = body.slice(0, -1) + l;
    else if (/-$/.test(body) && /^[A-ZÄÖÜ]/.test(l)) body += l; // „Bardische-“ + „Inspiration“
    else body += ' ' + l;
    prev = l;
  }
  return body;
}

const out = { classes: {}, subclasses: {}, prepared: {} };
starts.forEach((s, i) => {
  const stop = i + 1 < starts.length ? starts[i + 1].at : end;
  const sec = lines.slice(s.at, stop);
  const subAt = sec.findIndex((l) => /^\S+-Unterklasse:/.test(l.trim()));
  const parts = [{ kind: 'class', from: 0, to: subAt > 0 ? subAt : sec.length }];
  if (subAt > 0) parts.push({ kind: 'sub', from: subAt, to: sec.length });
  for (const p of parts) {
    const seg = sec.slice(p.from, p.to);
    const subName = s.sub;
    const feats = [];
    for (let j = 0; j < seg.length; j++) {
      const m = seg[j].trim().match(HEAD);
      if (!m) continue;
      let k = j + 1; const block = [];
      while (k < seg.length && !HEAD.test(seg[k].trim()) && !/^Zauberliste de[rs] /.test(seg[k].trim()) && !CLASS_NAMES.includes(seg[k].trim())) block.push(seg[k++]);
      let text = paragraphs(block);
      const t = text.match(TABLE);
      if (t) { out.prepared[s.id] = prepared(t[1]); text = text.replace(TABLE, '\n\n'); }
      feats.push({ level: Number(m[1]), name: m[2].trim(), text: text.replace(/\n{3,}/g, '\n\n').trim() });
    }
    if (p.kind === 'class') out.classes[s.id] = feats; else out.subclasses[`${s.id}:${subName}`] = feats;
  }
});
fs.writeFileSync(new URL('./srd-features.json', import.meta.url), JSON.stringify(out, null, 1));
console.log('Vorbereitete Zauber', JSON.stringify(out.prepared));
for (const [k, v] of Object.entries(out.classes)) console.log('Klasse', k, v.length, v.map((f) => f.level).join(','));
for (const [k, v] of Object.entries(out.subclasses)) console.log('Unterklasse', k, v.map((f) => `${f.level} ${f.name}`).join(' | '));
