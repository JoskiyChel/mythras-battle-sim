// Генератор оригинальных SVG-карт и фона для лендинга.
// Запуск: node scripts/generate-maps.mjs
import { mkdir, writeFile } from 'node:fs/promises';

await mkdir('assets/maps', { recursive: true });
await mkdir('assets/ui', { recursive: true });

const grainDefs = `
  <filter id="grain" x="0" y="0" width="100%" height="100%">
    <feTurbulence type="fractalNoise" baseFrequency="0.82" numOctaves="3" seed="7" result="n"/>
    <feColorMatrix in="n" type="saturate" values="0"/>
    <feComponentTransfer><feFuncA type="linear" slope="0.17"/></feComponentTransfer>
  </filter>
  <filter id="grainSoft" x="0" y="0" width="100%" height="100%">
    <feTurbulence type="fractalNoise" baseFrequency="0.55" numOctaves="4" seed="11" result="n"/>
    <feColorMatrix in="n" type="saturate" values="0"/>
    <feComponentTransfer><feFuncA type="linear" slope="0.1"/></feComponentTransfer>
  </filter>
  <filter id="blur8"><feGaussianBlur stdDeviation="8"/></filter>
  <filter id="blur16"><feGaussianBlur stdDeviation="16"/></filter>
  <filter id="blur4"><feGaussianBlur stdDeviation="4"/></filter>
`;

const vignette = (opacity = 0.55) => `
  <radialGradient id="vig" cx="50%" cy="50%" r="72%">
    <stop offset="48%" stop-color="#070806" stop-opacity="0"/>
    <stop offset="100%" stop-color="#070806" stop-opacity="${opacity}"/>
  </radialGradient>
  <rect width="1600" height="1000" fill="url(#vig)" pointer-events="none"/>
`;

function seeded(seed = 1) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function scatter(n, seed, area, fn) {
  const rnd = seeded(seed);
  const [x0, y0, x1, y1] = area;
  let out = '';
  for (let i = 0; i < n; i++) {
    const x = x0 + rnd() * (x1 - x0);
    const y = y0 + rnd() * (y1 - y0);
    out += fn(x, y, rnd, i);
  }
  return out;
}

const grassTuft = (x, y, rnd, color = '#a4a35e') => {
  const s = 0.6 + rnd() * 0.7;
  const lean = (rnd() - 0.5) * 6;
  return `<g transform="translate(${x.toFixed(1)} ${y.toFixed(1)}) scale(${s.toFixed(2)})" opacity="${(0.35 + rnd() * 0.35).toFixed(2)}">
    <path d="M-7 2 Q-8 -8 -12 -12 M0 2 Q-1 -11 ${lean.toFixed(1)} -17 M6 2 Q9 -7 13 -10" fill="none" stroke="${color}" stroke-width="2" stroke-linecap="round"/>
  </g>`;
};

const leafLitter = (x, y, rnd) => {
  const colors = ['#b57b38', '#9f5e32', '#c8a058', '#7f5e36', '#d4a04c'];
  const c = colors[Math.floor(rnd() * colors.length)];
  const r = (rnd() - 0.5) * 180;
  const s = 0.5 + rnd() * 0.7;
  return `<ellipse cx="${x.toFixed(0)}" cy="${y.toFixed(0)}" rx="${(4 * s).toFixed(1)}" ry="${(1.7 * s).toFixed(1)}" fill="${c}" opacity="${(0.3 + rnd() * 0.35).toFixed(2)}" transform="rotate(${r.toFixed(0)} ${x.toFixed(0)} ${y.toFixed(0)})"/>`;
};

function tree(x, y, r, palette = 0, seed = 1) {
  const palettes = [
    ['#24391f', '#37522d', '#5c7038', '#879251'],
    ['#273526', '#3d5034', '#617044', '#8e9a62'],
    ['#1e3022', '#2f4a31', '#43613c', '#6f8556'],
  ];
  const [dark, mid, light, hi] = palettes[palette % palettes.length];
  const rnd = seeded(seed + x + y);
  let blobs = '';
  for (let i = 0; i < 9; i++) {
    const a = rnd() * Math.PI * 2;
    const d = rnd() * r * 0.42;
    blobs += `<circle cx="${(x + Math.cos(a) * d).toFixed(1)}" cy="${(y + Math.sin(a) * d).toFixed(1)}" r="${(r * (0.42 + rnd() * 0.25)).toFixed(1)}" fill="${i % 3 === 0 ? mid : light}" opacity="${(0.5 + rnd() * 0.38).toFixed(2)}"/>`;
  }
  let leaves = '';
  for (let i = 0; i < 20; i++) {
    const a = rnd() * Math.PI * 2;
    const d = rnd() * r * 0.72;
    leaves += `<ellipse cx="${(x + Math.cos(a) * d).toFixed(1)}" cy="${(y + Math.sin(a) * d).toFixed(1)}" rx="${(r * 0.12).toFixed(1)}" ry="${(r * 0.06).toFixed(1)}" fill="${rnd() > 0.4 ? hi : light}" opacity="${(0.25 + rnd() * 0.45).toFixed(2)}" transform="rotate(${(rnd() * 180).toFixed(0)} ${x.toFixed(0)} ${y.toFixed(0)})"/>`;
  }
  return `<g>
    <ellipse cx="${x + r * 0.16}" cy="${y + r * 0.34}" rx="${r * 1.04}" ry="${r * 0.72}" fill="#050b07" opacity="0.42" filter="url(#blur8)"/>
    <circle cx="${x}" cy="${y}" r="${r}" fill="${dark}"/>
    <circle cx="${x - r * 0.12}" cy="${y - r * 0.1}" r="${r * 0.86}" fill="${mid}" opacity="0.92"/>
    ${blobs}${leaves}
    <circle cx="${x - r * 0.25}" cy="${y - r * 0.3}" r="${r * 0.42}" fill="${hi}" opacity="0.12"/>
  </g>`;
}

function rock(x, y, r, seed = 1, moss = true) {
  const rnd = seeded(seed + x);
  const pts = [];
  const n = 9;
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    const rr = r * (0.76 + rnd() * 0.32);
    pts.push([x + Math.cos(a) * rr * 1.2, y + Math.sin(a) * rr * 0.82]);
  }
  const d = 'M' + pts.map((p) => p.map((v) => v.toFixed(1)).join(',')).join(' L') + ' Z';
  const hi = pts.slice(1, 5).map((p, i) => (i === 0 ? 'M' : 'L') + (x + (p[0] - x) * 0.6).toFixed(1) + ',' + (y + (p[1] - y) * 0.6 - r * 0.08).toFixed(1)).join(' ');
  return `<g>
    <ellipse cx="${x + r * 0.2}" cy="${y + r * 0.38}" rx="${r * 1.24}" ry="${r * 0.7}" fill="#050806" opacity="0.42" filter="url(#blur8)"/>
    <path d="${d}" fill="#56564f" stroke="#282a27" stroke-width="3"/>
    <path d="${d}" fill="url(#rockGrad)" opacity="0.9"/>
    <path d="${hi}" fill="none" stroke="#b7b3a4" stroke-width="${Math.max(2, r * 0.055)}" stroke-linecap="round" opacity="0.35"/>
  ${moss ? `<path d="M${(x - r * 0.7).toFixed(0)},${(y - r * 0.2).toFixed(0)} Q${(x - r * 0.2).toFixed(0)},${(y - r * 0.58).toFixed(0)} ${(x + r * 0.45).toFixed(0)},${(y - r * 0.35).toFixed(0)} Q${(x + r * 0.1).toFixed(0)},${(y - r * 0.1).toFixed(0)} ${(x - r * 0.7).toFixed(0)},${(y - r * 0.2).toFixed(0)} Z" fill="#5f7040" opacity="0.55"/>` : ''}
  </g>`;
}

const rockGradDef = `<linearGradient id="rockGrad" x1="0" y1="0" x2="0.8" y2="1"><stop offset="0" stop-color="#a19d8d"/><stop offset="0.55" stop-color="#67675f"/><stop offset="1" stop-color="#353a36"/></linearGradient>`;

// ─────────────────────────────── КАРТА 1: КРУГ ДУХОВ ───────────────────────────────
function stoneCircleMap() {
  const stones = [
    [350, 260, -12, 112, 94, 'ᚱ'], [750, 160, 4, 120, 86, 'ᛏ'], [1150, 260, 13, 108, 98, 'ᚨ'],
    [1350, 450, 6, 118, 90, 'ᛟ'], [1250, 745, 14, 112, 96, 'ᛞ'], [850, 840, 2, 126, 92, 'ᛉ'],
    [450, 840, -9, 112, 92, 'ᚲ'], [250, 650, -4, 118, 96, 'ᚦ'], [150, 450, 7, 108, 88, 'ᛊ'],
  ];
  let stoneSvg = '';
  for (const [cx, cy, rot, h, w, rune] of stones) {
    const rnd = seeded(cx + cy);
    stoneSvg += `<g transform="translate(${cx} ${cy}) rotate(${rot})">
      <ellipse cx="${w * 0.22}" cy="${h * 0.34}" rx="${w * 0.9}" ry="${w * 0.45}" fill="#0a0907" opacity="0.56" filter="url(#blur8)"/>
      <path d="M${-w * 0.48},${h * 0.3} L${-w * 0.55},${-h * 0.18} Q${-w * 0.42},${-h * 0.55} ${-w * 0.05},${-h * 0.62} Q${w * 0.36},${-h * 0.56} ${w * 0.48},${-h * 0.22} L${w * 0.55},${h * 0.3} Q${w * 0.1},${h * 0.42} ${-w * 0.48},${h * 0.3} Z" fill="url(#menhirGrad)" stroke="#25221d" stroke-width="4"/>
      <path d="M${-w * 0.36},${h * 0.18} L${-w * 0.42},${-h * 0.15} Q${-w * 0.3},${-h * 0.45} ${-w * 0.03},${-h * 0.5}" fill="none" stroke="#d9c9a4" stroke-width="4" opacity="0.28" stroke-linecap="round"/>
      <path d="M${-w * 0.38},${-h * 0.02} L${w * 0.32},${-h * 0.1} M${-w * 0.3},${h * 0.15} L${w * 0.38},${h * 0.08} M${w * 0.18},${-h * 0.46} L${w * 0.25},${h * 0.18}" stroke="#2b2821" stroke-width="2.2" opacity="0.65" fill="none"/>
      <path d="M${-w * 0.52},${h * 0.22} Q${-w * 0.15},${h * 0.38} ${w * 0.15},${h * 0.32} Q${w * 0.42},${h * 0.36} ${w * 0.55},${h * 0.28} L${w * 0.58},${h * 0.38} Q${w * 0.1},${h * 0.52} ${-w * 0.55},${h * 0.4} Z" fill="#4f5e36" opacity="0.9"/>
      <text x="0" y="${-h * 0.1}" text-anchor="middle" font-family="Georgia, serif" font-size="${w * 0.46}" fill="#e6b25f" opacity="0.72">${rune}</text>
    </g>`;
  }
  const heather = scatter(34, 11, [80, 100, 1520, 900], (x, y, rnd) => {
    const c = ['#8a5a7d', '#6f4d74', '#9c6a88', '#b08a62'][Math.floor(rnd() * 4)];
    return `<ellipse cx="${x.toFixed(0)}" cy="${y.toFixed(0)}" rx="${(18 + rnd() * 28).toFixed(0)}" ry="${(7 + rnd() * 8).toFixed(0)}" fill="${c}" opacity="${(0.12 + rnd() * 0.14).toFixed(2)}" filter="url(#blur4)"/>`;
  });
  const tufts = scatter(95, 21, [30, 30, 1570, 970], (x, y, rnd) => grassTuft(x, y, rnd, rnd() > 0.5 ? '#a59e62' : '#7f8752'));
  const pebbles = scatter(40, 8, [30, 30, 1570, 970], (x, y, rnd) => `<ellipse cx="${x.toFixed(0)}" cy="${y.toFixed(0)}" rx="${(3 + rnd() * 8).toFixed(1)}" ry="${(2 + rnd() * 4).toFixed(1)}" fill="${rnd() > 0.5 ? '#8b8371' : '#4e4c43'}" opacity="${(0.3 + rnd() * 0.35).toFixed(2)}"/>`);
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1600 1000" width="1600" height="1000">
  <defs>
    ${grainDefs}${rockGradDef}
    <radialGradient id="moor" cx="52%" cy="46%" r="76%">
      <stop offset="0" stop-color="#8a7c5e"/><stop offset="0.45" stop-color="#655d44"/><stop offset="1" stop-color="#34382a"/>
    </radialGradient>
    <radialGradient id="clearing" cx="50%" cy="50%" r="50%">
      <stop offset="0" stop-color="#b0976c" stop-opacity="0.86"/><stop offset="0.68" stop-color="#94805c" stop-opacity="0.55"/><stop offset="1" stop-color="#6a5d48" stop-opacity="0"/>
    </radialGradient>
    <radialGradient id="sunset" cx="50%" cy="0%" r="80%">
      <stop offset="0" stop-color="#f0b463" stop-opacity="0.4"/><stop offset="0.6" stop-color="#c37745" stop-opacity="0.08"/><stop offset="1" stop-color="#2c2c25" stop-opacity="0"/>
    </radialGradient>
    <linearGradient id="menhirGrad" x1="0" y1="0" x2="1" y2="0.4"><stop offset="0" stop-color="#9a9688"/><stop offset="0.45" stop-color="#6b6a61"/><stop offset="1" stop-color="#3e413b"/></linearGradient>
    <linearGradient id="pathGrad" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#8b7658" stop-opacity="0.55"/><stop offset="0.5" stop-color="#a58a63" stop-opacity="0.8"/><stop offset="1" stop-color="#8b7658" stop-opacity="0.55"/></linearGradient>
  </defs>
  <rect width="1600" height="1000" fill="url(#moor)"/>
  <rect width="1600" height="1000" fill="url(#sunset)"/>
  <!-- пятна вереска и травы -->
  <path d="M0 150 Q180 80 320 170 T650 140 T980 190 T1350 120 T1600 180 L1600 0 L0 0 Z" fill="#3d4532" opacity="0.65"/>
  <path d="M0 880 Q220 810 400 870 T760 840 T1100 900 T1600 850 L1600 1000 L0 1000 Z" fill="#302f26" opacity="0.7"/>
  ${heather}
  <ellipse cx="800" cy="500" rx="480" ry="365" fill="url(#clearing)"/>
  <ellipse cx="800" cy="500" rx="385" ry="286" fill="#a58b64" opacity="0.26"/>
  <!-- тропа -->
  <path d="M0 530 C180 520 240 460 390 470 C520 478 585 520 700 508 L800 505 C920 520 1000 478 1120 482 C1280 488 1420 450 1600 470 L1600 555 C1430 540 1300 570 1150 560 C1010 552 930 572 800 560 C660 572 560 560 430 555 C290 552 170 590 0 600 Z" fill="url(#pathGrad)" opacity="0.76"/>
  <path d="M0 555 Q180 545 360 520 M1230 520 Q1400 500 1600 505" fill="none" stroke="#d1b283" stroke-width="3" opacity="0.25"/>
  <!-- рунический круг -->
  <g transform="translate(800 500)" opacity="0.9">
    <ellipse rx="300" ry="212" fill="none" stroke="#d7a351" stroke-width="4" opacity="0.42"/>
    <ellipse rx="272" ry="190" fill="none" stroke="#d7a351" stroke-width="2" opacity="0.34" stroke-dasharray="5 14"/>
    <ellipse rx="318" ry="226" fill="none" stroke="#3e3223" stroke-width="6" opacity="0.25"/>
    ${Array.from({ length: 16 }, (_, i) => {
      const a = (i / 16) * Math.PI * 2;
      const x = Math.cos(a) * 286;
      const y = Math.sin(a) * 201;
      return `<g transform="translate(${x.toFixed(1)} ${y.toFixed(1)}) rotate(${(a * 180 / Math.PI + 90).toFixed(0)})"><path d="M-8 -10 L0 10 L8 -10 M-8 2 L8 2" fill="none" stroke="#e2b261" stroke-width="2.4" opacity="0.6"/></g>`;
    }).join('')}
    <path d="M0 -150 L212 0 L0 150 L-212 0 Z" fill="none" stroke="#e1ad5c" stroke-width="2" opacity="0.3"/>
    <path d="M-180 -125 Q40 -45 180 125 M180 -125 Q-40 45 -180 125" fill="none" stroke="#e1ad5c" stroke-width="2" opacity="0.22"/>
    <circle r="56" fill="none" stroke="#e7b663" stroke-width="2.5" opacity="0.45"/>
    <circle r="7" fill="#f2c777" opacity="0.75"/>
    <g fill="none" stroke="#dba654" stroke-width="3" opacity="0.38">
      <path d="M0 -104 L0 -70 M-32 -79 L-12 -60 M32 -79 L12 -60 M-42 -36 L-18 -30 M42 -36 L18 -30"/>
      <path d="M0 104 L0 70 M-32 79 L-12 60 M32 79 L12 60 M-42 36 L-18 30 M42 36 L18 30"/>
    </g>
  </g>
  <!-- кострище в центре -->
  <g transform="translate(806 505)">
    <ellipse rx="45" ry="30" fill="#3d3226" opacity="0.55"/>
    ${Array.from({ length: 9 }, (_, i) => {
      const a = (i / 9) * 360;
      return `<ellipse cx="${(Math.cos(a * Math.PI / 180) * 32).toFixed(1)}" cy="${(Math.sin(a * Math.PI / 180) * 21).toFixed(1)}" rx="11" ry="7" fill="${i % 2 ? '#6d6a60' : '#57564f'}" transform="rotate(${a})"/>`;
    }).join('')}
    <path d="M-20 5 L20 -8 M-15 -5 L22 7 M-2 -20 L6 20" stroke="#2b2119" stroke-width="7" stroke-linecap="round"/>
    <path d="M0 -14 Q13 0 3 15 Q-9 5 0 -14 Z" fill="#e79a3c" opacity="0.92"/>
    <path d="M1 -5 Q6 3 2 10 Q-3 4 1 -5 Z" fill="#ffe09a" opacity="0.95"/>
  </g>
  <!-- стоячие камни -->
  ${stoneSvg}
  ${tufts}
  ${pebbles}
  <!-- дымка -->
  <ellipse cx="360" cy="760" rx="420" ry="110" fill="#d6c7ad" opacity="0.07" filter="url(#blur16)"/>
  <ellipse cx="1280" cy="260" rx="360" ry="120" fill="#e0b476" opacity="0.07" filter="url(#blur16)"/>
  <rect width="1600" height="1000" filter="url(#grainSoft)" opacity="0.9"/>
  ${vignette(0.72)}
  <rect width="1600" height="1000" filter="url(#grain)" opacity="0.6"/>
  </svg>`;
}

// ─────────────────────────────── КАРТА 2: СТАРЫЙ МОСТ ───────────────────────────────
function oldBridgeMap() {
  const leaves = scatter(150, 15, [0, 0, 620, 1000], leafLitter) + scatter(150, 28, [980, 0, 1600, 1000], leafLitter);
  const tufts = scatter(55, 5, [0, 0, 630, 1000], (x, y, r, i) => grassTuft(x, y, r, '#8c9b5e')) + scatter(55, 9, [970, 0, 1600, 1000], (x, y, r, i) => grassTuft(x, y, r, '#8c9b5e'));
  const forestTrees = [
    [100, 100, 118, 0, 2], [1400, 100, 120, 1, 3], [100, 800, 124, 2, 4], [1400, 800, 118, 0, 5],
    [1300, 250, 108, 1, 6], [250, 850, 112, 2, 7],
  ];
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1600 1000" width="1600" height="1000">
  <defs>
    ${grainDefs}${rockGradDef}
    <linearGradient id="floor" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#3e4631"/><stop offset="0.5" stop-color="#4f4c37"/><stop offset="1" stop-color="#302f27"/></linearGradient>
    <radialGradient id="clearingL" cx="20%" cy="50%" r="62%"><stop offset="0" stop-color="#8a7a58" stop-opacity="0.45"/><stop offset="1" stop-color="#302f27" stop-opacity="0"/></radialGradient>
    <linearGradient id="water" x1="0" y1="0" x2="1" y2="0">
      <stop offset="0" stop-color="#1b3338"/><stop offset="0.22" stop-color="#315b62"/><stop offset="0.52" stop-color="#42747b"/><stop offset="0.8" stop-color="#2b525a"/><stop offset="1" stop-color="#162c31"/>
    </linearGradient>
    <linearGradient id="plank" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#917756"/><stop offset="0.5" stop-color="#705c43"/><stop offset="1" stop-color="#574936"/></linearGradient>
    <linearGradient id="mist" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#d7e2de" stop-opacity="0"/><stop offset="0.5" stop-color="#d7e2de" stop-opacity="0.2"/><stop offset="1" stop-color="#d7e2de" stop-opacity="0"/></linearGradient>
  </defs>
  <rect width="1600" height="1000" fill="url(#floor)"/>
  <ellipse cx="330" cy="500" rx="520" ry="470" fill="url(#clearingL)"/>
  <ellipse cx="1280" cy="500" rx="520" ry="470" fill="url(#clearingL)" opacity="0.8"/>
  <!-- тропа к мосту -->
  <path d="M0 470 C160 450 370 490 660 462 L660 630 C420 620 210 640 0 610 Z" fill="#8e795b" opacity="0.44"/>
  <path d="M1600 470 C1430 455 1220 490 940 460 L940 630 C1180 620 1400 645 1600 600 Z" fill="#8e795b" opacity="0.44"/>
  <path d="M0 500 C200 488 420 510 640 500 M980 500 C1200 510 1400 488 1600 500" fill="none" stroke="#c7b38d" stroke-width="3" opacity="0.18" stroke-dasharray="4 18"/>
  <!-- трава и листья -->
  ${leaves}
  <!-- русло -->
  <path d="M690 -20 C650 90 630 170 660 270 C692 380 630 430 650 520 C668 610 712 690 676 790 C654 860 640 920 660 1020 L940 1020 C960 920 934 850 914 770 C890 680 952 610 944 520 C936 430 876 380 910 270 C932 190 910 90 942 -20 Z" fill="#1a2e2b" opacity="0.9"/>
  <path d="M700 -20 C662 90 650 170 676 270 C706 380 650 430 670 520 C690 610 726 690 696 790 C676 860 662 920 678 1020 L922 1020 C944 920 916 850 896 770 C874 680 930 610 924 520 C916 430 866 380 890 270 C910 190 890 90 920 -20 Z" fill="url(#water)"/>
  <!-- блики на воде -->
  ${Array.from({ length: 44 }, (_, i) => {
    const rnd = seeded(70 + i);
    const y = 22 + i * 22 + rnd() * 8;
    const x = 690 + rnd() * 210;
    const w = 18 + rnd() * 46;
    return `<path d="M${x.toFixed(0)} ${y.toFixed(0)} q${(w / 2).toFixed(0)} ${(rnd() * 9 - 4).toFixed(0)} ${w.toFixed(0)} 0" fill="none" stroke="${rnd() > 0.5 ? '#98c3c4' : '#0d2429'}" stroke-width="${(1.4 + rnd() * 2).toFixed(1)}" opacity="${(0.16 + rnd() * 0.24).toFixed(2)}" stroke-linecap="round"/>`;
  }).join('')}
  <!-- камни в воде -->
  ${[[716, 165, 22, 1], [850, 855, 28, 2], [775, 258, 15, 3], [905, 730, 18, 4], [748, 918, 20, 5]].map(([x, y, r, s]) => `<g opacity="0.9"><ellipse cx="${x}" cy="${y + r * 0.4}" rx="${r * 1.4}" ry="${r * 0.7}" fill="#0b1b20" opacity="0.5" filter="url(#blur4)"/>${rock(x, y, r, s, false)}<ellipse cx="${x}" cy="${y + r * 0.55}" rx="${r * 1.05}" ry="${r * 0.28}" fill="none" stroke="#a7d6d6" stroke-width="2" opacity="0.35"/></g>`).join('')}
  <!-- береговые откосы -->
  <path d="M670 -10 C640 90 622 170 652 270 C684 380 620 430 642 520 C660 610 704 690 668 790 C646 860 632 920 652 1010" fill="none" stroke="#8b7653" stroke-width="24" opacity="0.35"/>
  <path d="M948 -10 C964 90 936 190 918 270 C890 380 942 430 950 520 C958 610 898 680 920 770 C940 850 966 920 946 1010" fill="none" stroke="#8b7653" stroke-width="24" opacity="0.35"/>
  <!-- туман над водой -->
  <rect x="600" y="0" width="400" height="1000" fill="url(#mist)"/>
  <ellipse cx="800" cy="270" rx="260" ry="42" fill="#dbe7e4" opacity="0.13" filter="url(#blur16)"/>
  <ellipse cx="810" cy="820" rx="270" ry="48" fill="#dbe7e4" opacity="0.12" filter="url(#blur16)"/>
  <!-- мост -->
  <g>
    <rect x="630" y="420" width="340" height="205" rx="4" fill="#070b08" opacity="0.45" filter="url(#blur8)"/>
    <rect x="636" y="394" width="330" height="212" fill="#4a3c2c" stroke="#2a2219" stroke-width="5"/>
    ${Array.from({ length: 15 }, (_, i) => `<rect x="${642 + i * 21.6}" y="398" width="20" height="204" fill="url(#plank)" stroke="#2f261c" stroke-width="2.4"/><path d="M${651 + i * 21.6} 404 L${651 + i * 21.6} 596" stroke="#b2966d" stroke-width="2" opacity="0.22"/><ellipse cx="${651 + i * 21.6}" cy="${422 + (i % 4) * 48}" rx="2.5" ry="2.5" fill="#221b14"/><ellipse cx="${651 + i * 21.6}" cy="${578 - (i % 3) * 24}" rx="2.5" ry="2.5" fill="#221b14"/>`).join('')}
    <rect x="624" y="388" width="354" height="18" rx="5" fill="#6e5941" stroke="#2c2319" stroke-width="4"/>
    <rect x="624" y="596" width="354" height="18" rx="5" fill="#5d4a36" stroke="#2c2319" stroke-width="4"/>
    ${[0, 1, 2, 3, 4, 5, 6].map((i) => `<g><rect x="${634 + i * 56}" y="${384}" width="15" height="38" rx="4" fill="#66513b" stroke="#2a2119" stroke-width="3"/><rect x="${634 + i * 56}" y="${582}" width="15" height="38" rx="4" fill="#5a4633" stroke="#2a2119" stroke-width="3"/><circle cx="${641.5 + i * 56}" cy="393" r="3" fill="#b8a17e" opacity="0.6"/></g>`).join('')}
    <!-- мох на настиле -->
    <path d="M640 406 Q700 398 760 410 Q812 418 876 406 Q918 398 966 410 L966 426 Q900 438 840 426 Q748 442 640 424 Z" fill="#5f743f" opacity="0.42"/>
    <path d="M640 582 Q710 576 780 588 Q860 598 966 584 L966 596 L640 596 Z" fill="#4f6537" opacity="0.38"/>
    <!-- перила-верёвка -->
    <path d="M646 386 Q720 408 800 398 Q890 410 968 386" fill="none" stroke="#2b2620" stroke-width="4" stroke-dasharray="2 8" stroke-linecap="round"/>
  </g>
  <!-- брёвна и коряги -->
  <g transform="translate(1070 822) rotate(-14)">
    <rect x="-72" y="-13" width="144" height="26" rx="12" fill="#4d3a29" stroke="#231b14" stroke-width="4"/>
    <path d="M-52 -7 L48 -7 M-40 4 L35 4" stroke="#9a7a52" stroke-width="2" opacity="0.4"/>
  </g>
  <!-- валуны на суше -->
  ${rock(1050, 105, 42, 6, true)}${rock(545, 856, 46, 7, true)}${rock(410, 140, 28, 8, true)}${rock(1180, 862, 30, 9, true)}
  <!-- деревья -->
  ${forestTrees.map(([x, y, r, p, s]) => tree(x, y, r, p, s)).join('')}
  ${tree(1300, 250, 108, 1, 6)}${tree(250, 850, 112, 2, 7)}
  ${tufts}
  <rect width="1600" height="1000" filter="url(#grainSoft)" opacity="0.9"/>
  ${vignette(0.7)}
  <rect width="1600" height="1000" filter="url(#grain)" opacity="0.6"/>
  </svg>`;
}

// ─────────────────────────────── КАРТА 3: ОЛЬШАНИК ───────────────────────────────
function forestMap() {
  const trunks = [[30, 960, 78, 9], [150, 970, 70, 4], [240, 935, 60, 2], [500, 975, 74, 3], [720, 950, 58, 5], [900, 972, 76, 7], [1140, 942, 62, 2], [1280, 980, 82, 4], [1570, 950, 74, 8]];
  const edgeTrees = [
    [50, 40, 112, 0, 3], [165, 55, 92, 2, 7], [462, 46, 102, 1, 2], [740, 42, 100, 0, 6], [1012, 52, 104, 2, 4], [1212, 50, 96, 1, 8],
    [46, 935, 104, 2, 9], [350, 908, 94, 0, 11], [650, 936, 104, 1, 12], [980, 934, 100, 2, 13], [1280, 930, 104, 0, 14],
  ];
  const blockedTrees = [
    [0, 0, 110, 0, 21], [100, 0, 96, 2, 22], [0, 100, 104, 1, 23],
    [0, 900, 104, 2, 24], [100, 900, 108, 0, 25], [0, 800, 100, 1, 26],
    [1600, 0, 110, 1, 27], [1500, 0, 100, 0, 28], [1600, 100, 104, 2, 29],
    [1600, 900, 100, 0, 30], [1500, 900, 110, 1, 31], [1600, 800, 100, 2, 32],
    [400, 40, 102, 2, 33], [700, 35, 98, 0, 34], [1000, 40, 102, 1, 35], [1200, 45, 104, 0, 36],
    [300, 945, 104, 1, 37], [600, 955, 96, 2, 38], [900, 958, 100, 0, 39], [1200, 948, 102, 1, 40],
    [550, 250, 112, 0, 41], [1050, 430, 106, 1, 42],
  ];
  const leaves = scatter(160, 44, [180, 60, 1420, 900], leafLitter);
  const ferns = scatter(55, 61, [220, 80, 1380, 900], (x, y, rnd) => {
    if (Math.abs(x - 800) < 180 && Math.abs(y - 500) < 120) return '';
    const s = 0.7 + rnd() * 0.8;
    return `<g transform="translate(${x.toFixed(0)} ${y.toFixed(0)}) scale(${s.toFixed(2)})" opacity="${(0.35 + rnd() * 0.3).toFixed(2)}"><path d="M0 0 Q-24 -20 -46 -6 M0 0 Q-15 -30 -32 -34 M0 0 Q4 -32 0 -48 M0 0 Q20 -28 33 -36 M0 0 Q26 -15 48 -8 M0 0 Q14 -5 26 8" fill="none" stroke="#7e9459" stroke-width="2.6" stroke-linecap="round"/></g>`;
  });
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1600 1000" width="1600" height="1000">
  <defs>
    ${grainDefs}${rockGradDef}
    <radialGradient id="glade" cx="50%" cy="50%" r="60%">
      <stop offset="0" stop-color="#5f6647"/><stop offset="0.46" stop-color="#454c36"/><stop offset="1" stop-color="#1e281e"/>
    </radialGradient>
    <radialGradient id="sunbeam" cx="18%" cy="-5%" r="100%">
      <stop offset="0" stop-color="#f4cf89" stop-opacity="0.42"/><stop offset="0.45" stop-color="#c8b66e" stop-opacity="0.1"/><stop offset="1" stop-color="#172115" stop-opacity="0"/>
    </radialGradient>
    <linearGradient id="ray" x1="0" y1="0" x2="0.6" y2="1"><stop offset="0" stop-color="#ffe4a6" stop-opacity="0.25"/><stop offset="1" stop-color="#ffe4a6" stop-opacity="0"/></linearGradient>
    <radialGradient id="puddle" cx="45%" cy="40%" r="60%"><stop offset="0" stop-color="#88a8a0" stop-opacity="0.65"/><stop offset="0.5" stop-color="#456b68" stop-opacity="0.5"/><stop offset="1" stop-color="#263d3a" stop-opacity="0"/></radialGradient>
  </defs>
  <rect width="1600" height="1000" fill="url(#glade)"/>
  <!-- пятна мха и земли -->
  ${Array.from({ length: 22 }, (_, i) => {
    const rnd = seeded(200 + i);
    return `<ellipse cx="${(200 + rnd() * 1200).toFixed(0)}" cy="${(100 + rnd() * 800).toFixed(0)}" rx="${(60 + rnd() * 130).toFixed(0)}" ry="${(28 + rnd() * 60).toFixed(0)}" fill="${rnd() > 0.5 ? '#65734a' : '#302e26'}" opacity="${(0.12 + rnd() * 0.13).toFixed(2)}" filter="url(#blur16)"/>`;
  }).join('')}
  <!-- световые пятна -->
  <ellipse cx="780" cy="500" rx="420" ry="290" fill="#8d9062" opacity="0.14" filter="url(#blur16)"/>
  <ellipse cx="720" cy="480" rx="220" ry="150" fill="#d2c28b" opacity="0.09" filter="url(#blur16)"/>
  <!-- ручеёк у нижнего края -->
  <path d="M1030 1000 C1040 940 1110 900 1150 850 C1180 812 1170 780 1210 760 C1250 742 1270 760 1260 790 C1250 826 1198 842 1178 880 C1150 930 1130 970 1135 1000 Z" fill="url(#puddle)" opacity="0.8"/>
  <path d="M1072 960 Q1120 900 1160 858 M1170 830 Q1205 790 1225 780" fill="none" stroke="#b1d1c6" stroke-width="3" opacity="0.35" stroke-linecap="round"/>
  <!-- тропа зверя -->
  <path d="M0 520 Q240 490 440 520 T820 500 T1220 520 Q1420 530 1600 490" fill="none" stroke="#a4926c" stroke-width="46" opacity="0.12" stroke-linecap="round"/>
  <path d="M0 520 Q240 490 440 520 T820 500 T1220 520 Q1420 530 1600 490" fill="none" stroke="#c9b78f" stroke-width="3" opacity="0.14" stroke-dasharray="2 24" stroke-linecap="round"/>
  ${leaves}
  ${ferns}
  <!-- следы лап -->
 ${[[640, 620, -18], [602, 652, -12], [560, 686, -20], [522, 708, -8], [486, 660, 12], [916, 390, 160], [876, 420, 165], [832, 448, 150]].map(([x, y, r], i) => `<g transform="translate(${x} ${y}) rotate(${r})" opacity="0.3" fill="#1c1b16"><ellipse cx="-9" cy="-12" rx="4" ry="6"/><ellipse cx="0" cy="-17" rx="4.2" ry="6.5"/><ellipse cx="9" cy="-12" rx="4" ry="6"/><ellipse cx="0" cy="0" rx="11" ry="8"/></g>`).join('')}
  <!-- упавшее бревно у (10,4) -->
  <g transform="translate(1010 460) rotate(8)">
    <ellipse cx="20" cy="42" rx="150" ry="30" fill="#060a06" opacity="0.55" filter="url(#blur8)"/>
    <rect x="-140" y="-22" width="280" height="48" rx="22" fill="#4c3b2b" stroke="#211a12" stroke-width="5"/>
    <ellipse cx="-138" cy="2" rx="22" ry="24" fill="#806648" stroke="#2b2118" stroke-width="4"/>
    <path d="M-150 -2 q14 -10 28 0 M-150 6 q14 10 28 0 M-135 2 a6 6 0 1 0 12 0 a12 12 0 1 0 -24 0" fill="none" stroke="#463525" stroke-width="2.5"/>
    <path d="M-100 -10 Q-30 -22 60 -9 M-60 8 Q10 -2 108 6" fill="none" stroke="#9e8059" stroke-width="3" opacity="0.35" stroke-linecap="round"/>
    <path d="M-85 -24 Q-20 -48 55 -28 Q15 -20 -30 -20 Z" fill="#627a48" opacity="0.7"/>
    <circle cx="84" cy="-30" r="11" fill="#8a6d4d" stroke="#2a2017" stroke-width="3"/><path d="M86 -44 q14 -28 28 -32" fill="none" stroke="#594631" stroke-width="10" stroke-linecap="round"/><ellipse cx="122" cy="-84" rx="28" ry="18" fill="#566f42" opacity="0.8" transform="rotate(20 122 -84)"/>
  </g>
  <!-- корни и стволы -->
  ${trunks.map(([x, y, w, s]) => `<g><ellipse cx="${x}" cy="${y}" rx="${w * 1.9}" ry="${w * 0.56}" fill="#050805" opacity="0.6" filter="url(#blur8)"/><path d="M${x - w},${y + 40} Q${x - w * 0.45},${y - 10} ${x - w * 0.35},${y - 150} Q${x},${y - 190} ${x + w * 0.4},${y - 140} Q${x + w * 0.5},${y - 20} ${x + w},${y + 40} Z" fill="#2e281f" stroke="#120f0b" stroke-width="5"/><path d="M${x - w * 0.2},${y - 130} Q${x - w * 0.05},${y - 50} ${x - w * 0.3},${y + 20} M${x + w * 0.2},${y - 120} Q${x + w * 0.15},${y - 40} ${x + w * 0.45},${y + 18}" fill="none" stroke="#6e5d47" stroke-width="${w * 0.09}" opacity="0.38" stroke-linecap="round"/></g>`).join('')}
  <!-- кроны у краёв -->
  ${blockedTrees.map(([x, y, r, p, s]) => tree(x, y, r, p, s)).join('')}
  ${edgeTrees.slice(0, 6).map(([x, y, r, p, s]) => tree(x, y, r * 0.7, p, s)).join('')}
  <!-- лучи света -->
  <path d="M110 0 L410 0 L740 1000 L360 1000 Z" fill="url(#ray)" opacity="0.34"/>
  <path d="M470 0 L610 0 L1030 1000 L820 1000 Z" fill="url(#ray)" opacity="0.22"/>
  <path d="M760 0 L830 0 L1260 1000 L1150 1000 Z" fill="url(#ray)" opacity="0.14"/>
  <!-- трава на переднем плане -->
  ${scatter(35, 91, [100, 880, 1500, 990], (x, y, r) => grassTuft(x, y, r, '#82955f'))}
  <rect width="1600" height="1000" filter="url(#grainSoft)" opacity="0.9"/>
  ${vignette(0.82)}
  <rect width="1600" height="1000" filter="url(#grain)" opacity="0.66"/>
  </svg>`;
}

// ─────────────────────────────── ФОН ЛЕНДИНГА ───────────────────────────────
function landingArt() {
  const stars = Array.from({ length: 70 }, (_, i) => {
    const r = seeded(300 + i);
    return `<circle cx="${(r() * 1600).toFixed(0)}" cy="${(r() * 420).toFixed(0)}" r="${(0.6 + r() * 1.4).toFixed(1)}" fill="#f1dfbd" opacity="${(0.2 + r() * 0.55).toFixed(2)}"/>`;
  }).join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1600 1000" width="1600" height="1000" preserveAspectRatio="xMidYMid slice">
  <defs>
    ${grainDefs}
    <linearGradient id="sky" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#08141a"/><stop offset="0.37" stop-color="#18323a"/><stop offset="0.58" stop-color="#6e5d4c"/><stop offset="0.72" stop-color="#d39151"/><stop offset="0.83" stop-color="#e6aa63"/><stop offset="1" stop-color="#3e3b31"/>
    </linearGradient>
    <radialGradient id="bigSun" cx="50%" cy="50%" r="50%">
      <stop offset="0" stop-color="#ffe4a9"/><stop offset="0.55" stop-color="#f4b45f"/><stop offset="1" stop-color="#e08a40" stop-opacity="0"/>
    </radialGradient>
    <linearGradient id="hillFar" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#4f5650"/><stop offset="1" stop-color="#303832"/></linearGradient>
    <linearGradient id="hillMid" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#252f2c"/><stop offset="1" stop-color="#141c1a"/></linearGradient>
    <linearGradient id="ground" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#26281f"/><stop offset="0.4" stop-color="#141611"/><stop offset="1" stop-color="#080a08"/></linearGradient>
    <linearGradient id="cloak" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#3a1e1a"/><stop offset="0.55" stop-color="#7e2f25"/><stop offset="1" stop-color="#2a1412"/></linearGradient>
    <linearGradient id="bronze" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#eac278"/><stop offset="0.4" stop-color="#bf8141"/><stop offset="0.8" stop-color="#704220"/><stop offset="1" stop-color="#3a2112"/></linearGradient>
    <linearGradient id="shieldGrad" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#c59255"/><stop offset="0.45" stop-color="#76512f"/><stop offset="1" stop-color="#2d2118"/></linearGradient>
    <linearGradient id="leftShade" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#070b0c" stop-opacity="0.9"/><stop offset="0.42" stop-color="#070b0c" stop-opacity="0.6"/><stop offset="0.75" stop-color="#070b0c" stop-opacity="0.1"/><stop offset="1" stop-color="#070b0c" stop-opacity="0.32"/></linearGradient>
    <radialGradient id="mistG" cx="50%" cy="50%" r="50%"><stop offset="0" stop-color="#f5c788" stop-opacity="0.3"/><stop offset="1" stop-color="#f5c788" stop-opacity="0"/></radialGradient>
  </defs>
  <rect width="1600" height="1000" fill="url(#sky)"/>
  ${stars}
  <!-- солнце -->
  <circle cx="1130" cy="625" r="250" fill="url(#bigSun)" opacity="0.85"/>
  <circle cx="1130" cy="625" r="106" fill="#ffd792" opacity="0.95"/>
  <ellipse cx="1080" cy="640" rx="380" ry="50" fill="#f9be74" opacity="0.25" filter="url(#blur16)"/>
  <!-- облака -->
  <path d="M420 410 Q560 360 700 388 Q802 352 930 392 Q1018 380 1072 404 Q900 424 720 418 Q570 436 420 410 Z" fill="#ce9e70" opacity="0.26" filter="url(#blur8)"/>
  <path d="M950 520 Q1080 486 1200 506 Q1300 480 1420 514 Q1300 540 1180 534 Q1060 550 950 520 Z" fill="#f6c27e" opacity="0.3" filter="url(#blur8)"/>
  <path d="M180 480 Q280 456 390 474 Q330 492 240 490 Z" fill="#8a7b70" opacity="0.3" filter="url(#blur8)"/>
  <!-- далёкие горы -->
  <path d="M0 660 L130 580 L235 618 L390 510 L510 590 L650 548 L780 620 L920 550 L1060 610 L1210 540 L1370 610 L1510 562 L1600 600 L1600 1000 L0 1000 Z" fill="url(#hillFar)" opacity="0.9"/>
  <path d="M390 510 L450 566 L410 580 L350 556 Z M920 550 L970 590 L930 596 L880 578 Z M1210 540 L1280 588 L1230 596 L1180 576 Z" fill="#c8af96" opacity="0.26"/>
  <!-- туман -->
  <ellipse cx="900" cy="738" rx="670" ry="90" fill="#e5b27a" opacity="0.16" filter="url(#blur16)"/>
  <!-- средний план с камнями -->
  <path d="M0 760 Q220 700 420 732 T800 710 T1200 730 T1600 700 L1600 1000 L0 1000 Z" fill="url(#hillMid)"/>
  <!-- круг камней на холме -->
  <g opacity="0.95">
    ${[[880, 700, 44, 118, -4], [958, 724, 36, 92, 3], [1050, 688, 50, 138, -2], [1160, 704, 40, 106, 5], [1240, 730, 34, 86, 8], [788, 726, 36, 88, -8]].map(([x, y, w, h, rot]) => `<g transform="translate(${x} ${y}) rotate(${rot})"><path d="M${-w * 0.6},0 L${-w * 0.55},${-h * 0.72} Q${-w * 0.3},${-h} ${w * 0.08},${-h * 0.96} Q${w * 0.5},${-h * 0.85} ${w * 0.55},${-h * 0.34} L${w * 0.62},0 Z" fill="#111815" stroke="#414033" stroke-width="3"/><path d="M${-w * 0.42},${-6} L${-w * 0.38},${-h * 0.64} Q${-w * 0.18},${-h * 0.86} ${w * 0.02},${-h * 0.84}" fill="none" stroke="#e5a95a" stroke-width="3" opacity="0.38" stroke-linecap="round"/><path d="M${-w * 0.1},${-h * 0.5} L${w * 0.15},${-h * 0.35} L${-w * 0.06},${-h * 0.25}" fill="none" stroke="#e5a95a" stroke-width="2.5" opacity="0.32"/></g>`).join('')}
  </g>
  <!-- дольмен-арка справа -->
  <g transform="translate(1340 704)">
    <path d="M-95 0 L-80 -200 L-30 -190 L-38 0 Z" fill="#111815" stroke="#3e4034" stroke-width="4"/>
    <path d="M95 0 L82 -195 L32 -186 L40 0 Z" fill="#101714" stroke="#3e4034" stroke-width="4"/>
    <path d="M-108 -205 Q0 -252 112 -198 L100 -166 Q4 -210 -94 -176 Z" fill="#131b18" stroke="#404134" stroke-width="4"/>
    <path d="M-78 -190 L-84 -24 M76 -182 L78 -20" stroke="#e8a456" stroke-width="4" opacity="0.24" stroke-linecap="round"/>
  </g>
  <!-- земля -->
  <path d="M0 810 Q250 760 480 790 T960 795 T1400 780 T1600 800 L1600 1000 L0 1000 Z" fill="url(#ground)"/>
  <!-- трава на холме -->
  ${scatter(56, 122, [0, 770, 1600, 850], (x, y, rnd) => grassTuft(x, y, rnd, rnd() > 0.5 ? '#8f8456' : '#5c6445'))}
  <!-- героиня — гоплит, вид со спины, смотрит на круг камней -->
  <g transform="translate(1260 505)">
    <ellipse cx="14" cy="470" rx="205" ry="44" fill="#030504" opacity="0.74" filter="url(#blur8)"/>
    <!-- копьё -->
    <g transform="rotate(9 20 220)">
      <rect x="10" y="-150" width="8" height="620" rx="4" fill="#3e2b1c"/>
      <rect x="13" y="-150" width="2" height="620" fill="#a37a4a" opacity="0.4"/>
      <path d="M14 -260 L35 -156 L14 -172 L-7 -156 Z" fill="#e4bd79" stroke="#4a2c17" stroke-width="4"/>
      <path d="M14 -246 L14 -170" stroke="#fff0c5" stroke-width="2" opacity="0.6"/>
      <rect x="-13" y="-166" width="53" height="10" rx="4" fill="#a56b36"/>
    </g>
    <!-- плащ -->
    <path d="M-42 120 Q-90 150 -116 310 Q-144 414 -172 462 L96 458 Q94 378 70 296 Q55 190 38 122 Z" fill="url(#cloak)" stroke="#170c0a" stroke-width="5"/>
    <path d="M-26 142 Q-46 272 -78 442 M24 138 Q24 280 16 448 M0 150 Q-4 300 -24 448" fill="none" stroke="#d2855f" stroke-width="3" opacity="0.25" stroke-linecap="round"/>
    <!-- хитон / доспех -->
    <path d="M-46 124 Q-62 196 -54 302 L46 304 Q64 198 42 122 Z" fill="url(#bronze)" stroke="#2b1a0e" stroke-width="5"/>
    <path d="M-37 162 Q0 146 38 164 M-40 198 Q0 182 44 200 M-42 236 Q0 220 46 238" fill="none" stroke="#4d2e17" stroke-width="4" opacity="0.65"/>
    <!-- наплечник и рука -->
    <path d="M36 122 Q86 118 106 160 Q96 208 42 208 Z" fill="url(#bronze)" stroke="#2b1a0e" stroke-width="5"/>
    <path d="M44 144 Q76 138 92 160 M46 168 Q74 160 90 180" fill="none" stroke="#4a2c17" stroke-width="3" opacity="0.6"/>
    <path d="M48 206 Q36 278 28 332 Q18 344 8 330 Q20 262 30 202 Z" fill="#c18a52" stroke="#2b1a0e" stroke-width="5"/>
    <rect x="10" y="320" width="31" height="20" rx="6" fill="#7e5129" transform="rotate(8 25 330)"/>
    <!-- большой щит на левой руке -->
    <g transform="translate(-122 318) rotate(-7)">
      <ellipse cx="4" cy="148" rx="126" ry="156" fill="#6e4e31" stroke="#2b1b0f" stroke-width="6"/>
      <ellipse cx="0" cy="132" rx="112" ry="142" fill="url(#shieldGrad)" stroke="#c58e4e" stroke-width="8"/>
      <ellipse cx="0" cy="132" rx="88" ry="116" fill="none" stroke="#402817" stroke-width="4" opacity="0.7"/>
      <path d="M0 62 L22 132 L0 202 L-22 132 Z" fill="#d5a45d" opacity="0.76"/>
      <path d="M-47 132 L-18 122 L-12 142 Z M47 132 L18 122 L12 142 Z" fill="#d5a45d" opacity="0.66"/>
      <circle cx="0" cy="132" r="17" fill="#3d2716" stroke="#e5b76e" stroke-width="4"/>
      ${Array.from({ length: 12 }, (_, i) => {
        const a = (i / 12) * Math.PI * 2;
        return `<circle cx="${(Math.cos(a) * 100).toFixed(1)}" cy="${(132 + Math.sin(a) * 128).toFixed(1)}" r="4.5" fill="#e3b26a" opacity="0.75"/>`;
      }).join('')}
    </g>
    <!-- голова в шлеме с гребнем -->
    <path d="M-40 126 Q-22 98 24 98 Q54 100 62 126 Q22 148 -40 126 Z" fill="#6c3b28" stroke="#2b1a0e" stroke-width="5"/>
    <ellipse cx="11" cy="58" rx="46" ry="52" fill="#2a1910" transform="rotate(-10 11 58)"/>
    <path d="M-38 66 Q-42 22 2 8 Q44 6 56 46 Q48 82 24 100 L2 100 Q-16 90 -38 66 Z" fill="url(#bronze)" stroke="#2b1a0e" stroke-width="5"/>
    <path d="M-28 62 Q-18 26 12 20 Q38 22 48 46" fill="none" stroke="#f2cf8e" stroke-width="4" opacity="0.45" stroke-linecap="round"/>
    <path d="M-16 118 Q2 140 20 120 Q10 152 -8 154 Q-26 150 -16 118 Z" fill="#9b6a3f" stroke="#2b1a0e" stroke-width="4"/>
    <!-- гребень из конского волоса -->
    <path d="M-32 38 Q-36 -22 16 -74 Q68 -104 116 -66 Q64 -72 28 -30 Q10 -4 4 32 Q-10 48 -32 38 Z" fill="#9e3d2b" stroke="#37120e" stroke-width="5"/>
    <path d="M-8 14 Q16 -34 62 -68 M8 24 Q34 -16 82 -56 M-19 26 Q-9 -9 11 -43" fill="none" stroke="#e38a5f" stroke-width="3" opacity="0.35" stroke-linecap="round"/>
    <!-- край щита и руки -->
    <path d="M-176 388 Q-204 444 -168 496 Q-138 532 -92 532" fill="none" stroke="#352317" stroke-width="17" stroke-linecap="round"/>
    <path d="M-172 390 Q-197 443 -164 490" fill="none" stroke="#b7814b" stroke-width="7" opacity="0.48" stroke-linecap="round"/>
  </g>
  <!-- вороны -->
  <g fill="none" stroke="#141a17" stroke-width="5" stroke-linecap="round">
    <path d="M635 300 Q650 282 662 300 Q676 280 696 296 M678 310 Q686 300 694 309 Q704 296 718 304"/>
    <path d="M870 250 Q884 234 896 250 Q910 228 934 246 M1020 325 Q1030 314 1040 324 Q1050 310 1068 320"/>
  </g>
  <!-- пепел и искры -->
  ${Array.from({ length: 34 }, (_, i) => {
    const r = seeded(880 + i);
    return `<circle cx="${(540 + r() * 940).toFixed(0)}" cy="${(380 + r() * 430).toFixed(0)}" r="${(1 + r() * 2.4).toFixed(1)}" fill="#ffd28e" opacity="${(0.18 + r() * 0.48).toFixed(2)}"/>`;
  }).join('')}
  <!-- затемнение слева под текст -->
  <rect width="1600" height="1000" fill="url(#leftShade)"/>
  <rect width="1600" height="1000" filter="url(#grain)" opacity="0.7"/>
  ${vignette(0.58)}
  </svg>`;
}

await writeFile('assets/maps/stone-circle.svg', stoneCircleMap());
await writeFile('assets/maps/old-bridge.svg', oldBridgeMap());
await writeFile('assets/maps/forest-lair.svg', forestMap());
await writeFile('assets/ui/landing.svg', landingArt());
console.log('maps: 3 + landing art generated');
