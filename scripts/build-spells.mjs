// Liest die Zauber aus dem deutschen SRD 5.2.1 (CC BY 4.0) und schreibt data/spells.json.
// Aufruf: node scripts/build-spells.mjs [Pfad zur SRD-HTML]
// Zauber, die in der HTML-Fassung fehlen oder kaputt sind, stehen in scripts/spells-extra.json
// (aus dem Text des SRD-PDFs übernommen).
import fs from 'fs';

const src = process.argv[2] || process.env.SRD_SOURCE;
if (!src) { console.error('Pfad zur Quelle als Argument angeben'); process.exit(1); };
const html = fs.readFileSync(src, 'utf8');
const section = html.slice(html.indexOf('id="beschreibungen-der-zauber"'), html.indexOf('id="regelglossar-2"'));

const decode = (s) => s
  .replace(/<\/li>\s*<li>/g, '\n• ').replace(/<li>/g, '• ')
  .replace(/<br\s*\/?>/g, '\n').replace(/<[^>]+>/g, '')
  .replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&nbsp;/g, ' ')
  .replace(/\u2011/g, '-').replace(/[ \t]+/g, ' ').replace(/ ([,.;:])/g, '$1').trim()
  .normalize('NFC');

const SCHOOLS = {
  Bann: 'Bannmagie', Beschwörung: 'Beschwörungsmagie', Erkenntnis: 'Erkenntnismagie', Hervorrufung: 'Hervorrufungsmagie',
  Illusion: 'Illusionsmagie', Nekromantie: 'Nekromantie', Verwandlung: 'Verwandlungsmagie', Verzauberung: 'Verzauberungsmagie',
};
export const slug = (s) => s.toLowerCase().replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss')
  .replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

const UNIT = '(?:Runden|Runde|Minuten|Minute|Stunden|Stunde|Tagen|Tage|Tag)';
const DURATION = new RegExp(
  '^(Konzentration, bis zu \\d+ ' + UNIT
  + '|Bis der Zauber gebannt (?:oder die Glyphe ausgelöst |oder ausgelöst )?wird'
  + '|Bis er gebannt wird|Unmittelbar|Speziell|Besonders'
  + '|Bis zu \\d+ ' + UNIT + '|\\d+ ' + UNIT + ')\\s*([\\s\\S]*)$',
);
const HEAD = /^(Zaubertrick de[rs] (\S+)|(\S+?)zauber (\d)\. Grades) \(([^)]*)\)\s*Zeitaufwand:\s*(.*?)\s*Reichweite:\s*(.*?)\s*Komponenten:\s*(.*?)\s*Wirkungsdauer:\s*([\s\S]*)$/;

export function parseSpell(name, body) {
  const head = body.match(HEAD);
  if (!head) return null;
  const isCantrip = !!head[2];
  const schoolWord = head[2] || head[3];
  const school = SCHOOLS[schoolWord] || SCHOOLS[schoolWord.replace(/s$/, '')] || schoolWord;
  const castingTime = head[6].trim();
  const dur = head[9].match(DURATION);
  const duration = dur ? dur[1] : head[9].split(/\s/).slice(0, 3).join(' ');
  const text = dur ? dur[2] : head[9];
  let higherLevels = null;
  const keep = [];
  const paras = text.split(/\n\n+/).map((x) => x.trim()).filter(Boolean);
  for (let i = 0; i < paras.length; i++) {
    let p = paras[i];
    if (/^(Verwenden von Zauberplätzen höheren Grades|Zaubertrick-Aufwertung):?/.test(p)) {
      // In der PDF-Fassung steht die Überschrift allein; der Text folgt im nächsten Absatz
      if (/:$/.test(p) && paras[i + 1]) p += ' ' + paras[++i];
      higherLevels = p;
    } else keep.push(p);
  }
  return {
    id: slug(name), name,
    level: isCantrip ? 0 : Number(head[4]),
    school,
    classes: head[5].split(',').map((c) => c.trim()).filter(Boolean),
    castingTime, range: head[7].trim(), components: head[8].trim(), duration,
    concentration: /^Konzentration/.test(duration),
    ritual: /Ritual/.test(castingTime),
    text: keep.join('\n\n'), higherLevels,
  };
}

const spells = [];
const failed = [];
for (const part of section.split(/<h3>/).slice(1)) {
  const name = decode(part.slice(0, part.indexOf('</h3>')));
  const bodyHtml = part.slice(part.indexOf('</h3>') + 5);
  const blocks = [...bodyHtml.matchAll(/<(p|ul|ol|table)[^>]*>([\s\S]*?)<\/\1>/g)].map((m) => decode(m[2])).filter(Boolean);
  const spell = parseSpell(name, blocks.join('\n\n'));
  if (spell) spells.push(spell); else failed.push(name);
}

const extraPath = new URL('./spells-extra.json', import.meta.url);
if (fs.existsSync(extraPath)) {
  for (const e of JSON.parse(fs.readFileSync(extraPath, 'utf8'))) {
    const spell = parseSpell(e.name, e.body);
    if (!spell) { failed.push(e.name + ' (extra)'); continue; }
    const i = spells.findIndex((s) => s.id === spell.id);
    if (i >= 0) spells[i] = spell; else spells.push(spell);
  }
}

// Kaputte HTML-Überschriften („Name Schulzauber N. Grades (...)“) sind durch die Extras ersetzt
const missing = failed.filter((n) => !spells.some((s) => n.startsWith(s.name)));
spells.sort((a, b) => a.name.localeCompare(b.name, 'de'));
fs.writeFileSync(new URL('../data/spells.json', import.meta.url), JSON.stringify(spells));
console.log('Zauber:', spells.length, '| ohne Ersatz:', missing.length, missing.join(' | '));
