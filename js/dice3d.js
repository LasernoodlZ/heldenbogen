// 3D-Würfelanimation.
// Zeigt ausschließlich Ergebnisse, die die App bereits gewürfelt hat (vorgegebene Augenzahlen).
// Bibliothek: @3d-dice/dice-box-threejs 0.0.12 (MIT, © 2022 3D Dice), lokal unter vendor/ – kein Netzwerk nötig.
const KEY = 'heldenbogen.wuerfel3d';
const SIDES = new Set([4, 6, 8, 10, 12, 20, 100]);
const MAX_DICE = 10;

let box = null;
let loading = null;
let layer = null;
let finish = null;

export const isOn = () => localStorage.getItem(KEY) !== 'aus';
export const setOn = (on) => localStorage.setItem(KEY, on ? 'an' : 'aus');
const reducedMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

// Würfelgruppen eines App-Wurfs → Liste einzelner Würfel { sides, value }
export function diceOf(res) {
  const list = [];
  for (const p of res?.parts || []) {
    if (!p.sides) continue;
    if (!SIDES.has(p.sides)) return null;
    for (const v of p.results) list.push({ sides: p.sides, value: v });
  }
  return list.length ? list : null;
}

// Notation der Bibliothek mit vorgegebenen Ergebnissen, z. B. "2d20+1d6@17,4,3".
// W100 wird als Zehner-Würfel (d100: 00–90) und Einer-Würfel (d10: 0–9) gezeigt.
export function notationOf(list) {
  const groups = [];
  const values = [];
  const add = (sides, v) => {
    const g = groups.find((x) => x.sides === sides && x.last);
    groups.forEach((x) => { x.last = false; });
    if (g) { g.n++; g.last = true; } else groups.push({ sides, n: 1, last: true });
    values.push(v);
  };
  for (const { sides, value } of list.slice(0, MAX_DICE)) {
    if (sides === 100) {
      const tens = Math.floor((value % 100) / 10) * 10; // 100 → 00 + 0
      const ones = value % 10;
      add(100, tens === 0 ? 100 : tens);
      add(10, ones === 0 ? 10 : ones);
    } else add(sides, value);
  }
  return `${groups.map((g) => `${g.n}d${g.sides}`).join('+')}@${values.join(',')}`;
}

function ensureLayer() {
  if (layer) return;
  layer = document.createElement('div');
  layer.id = 'dice3d';
  layer.className = 'dice3d';
  layer.setAttribute('aria-hidden', 'true');
  document.body.append(layer);
  layer.addEventListener('pointerdown', () => finish?.());
}

async function load() {
  if (box) return box;
  if (!loading) {
    loading = (async () => {
      ensureLayer();
      const { default: DiceBox } = await import('../vendor/dice-box-threejs/dice-box-threejs.es.js');
      const b = new DiceBox('#dice3d', {
        sounds: false,
        shadows: true,
        theme_material: 'plastic',
        theme_customColorset: {
          name: 'mondweber',
          foreground: '#eef3fb',
          background: '#1c2b52',
          outline: '#0a1226',
          texture: 'none',
          material: 'plastic',
        },
        color_spotlight: 0xdfe8f5,
        light_intensity: 0.85,
        gravity_multiplier: 400,
        baseScale: 110,
        strength: 1.1,
      });
      await b.initialize();
      box = b;
      return b;
    })().catch((e) => { loading = null; throw e; });
  }
  return loading;
}

// Startet die Animation. Gibt ein Promise zurück, das nach dem Liegenbleiben
// (oder beim Antippen) erfüllt wird – oder null, wenn keine Animation läuft.
export function show(res) {
  if (!isOn() || reducedMotion()) return null;
  const list = diceOf(res);
  if (!list) return null;
  const notation = notationOf(list);
  finish?.();
  return new Promise((resolve) => {
    let done = false;
    let timer = null;
    const end = () => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      finish = null;
      layer?.classList.remove('on');
      resolve();
    };
    finish = end;
    timer = setTimeout(end, 6000); // Notbremse, falls die Physik hängt
    load().then(async (b) => {
      if (done) return;
      layer.classList.add('on');
      await b.roll(notation);
      if (done) return;
      timer = (clearTimeout(timer), setTimeout(end, 650)); // Ergebnis kurz stehen lassen
    }).catch(end);
  });
}
