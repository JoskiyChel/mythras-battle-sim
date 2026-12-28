// Небольшой генератор случайных чисел с поддержкой seed (для тестов и воспроизводимых боёв).
export function mulberry32(seed) {
  let a = seed >>> 0;
  return function rng() {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function rollDie(sides, rng = Math.random) {
  return Math.floor(rng() * sides) + 1;
}

export function rollD100(rng = Math.random) {
  return rollDie(100, rng);
}

export function parseFormula(formula) {
  const src = String(formula ?? '0').replace(/\s+/g, '').replace(/^\+/, '');
  const terms = [];
  const re = /([+-]?)(?:(\d*)d(\d+)|(\d+))/g;
  let m;
  let consumed = 0;
  while ((m = re.exec(src))) {
    if (m.index !== consumed) throw new Error(`Некорректная формула: ${formula}`);
    consumed = re.lastIndex;
    const sign = m[1] === '-' ? -1 : 1;
    if (m[3]) {
      terms.push({ sign, count: Number(m[2] || 1), sides: Number(m[3]) });
    } else {
      terms.push({ sign, flat: Number(m[4]) });
    }
  }
  if (consumed !== src.length) throw new Error(`Некорректная формула: ${formula}`);
  return terms;
}

/**
 * Бросает формулу вида 1d8+1, 2d6, +1d4, -1d2.
 * maximize — сколько первых костей заменить максимумом (спецэффект «Максимальный урон»).
 */
export function rollFormula(formula, rng = Math.random, { maximize = 0 } = {}) {
  const parsed = parseFormula(formula);
  let total = 0;
  let toMaximize = maximize;
  const terms = [];
  const parts = [];
  for (const term of parsed) {
    if (term.flat !== undefined) {
      total += term.sign * term.flat;
      terms.push({ ...term });
      parts.push(`${term.sign < 0 ? '−' : term.flat ? '+' : ''}${term.flat}`);
      continue;
    }
    const rolls = [];
    let subtotal = 0;
    for (let i = 0; i < term.count; i++) {
      let value = rollDie(term.sides, rng);
      if (toMaximize > 0 && term.sign > 0) {
        value = term.sides;
        toMaximize--;
      }
      rolls.push(value);
      subtotal += value;
    }
    total += term.sign * subtotal;
    terms.push({ ...term, rolls, subtotal });
    const piece = `${term.sign < 0 ? '−' : parts.length ? '+' : ''}${rolls.join('+')}`;
    parts.push(piece);
  }
  return { total, terms, formula, parts, text: parts.join(' ') };
}

export function d3(rng = Math.random) {
  return rollDie(3, rng);
}
