// Оригинальные векторные портреты-токены. Запуск: node scripts/generate-tokens.mjs
import { mkdir, writeFile } from 'node:fs/promises';

await mkdir('assets/tokens', { recursive: true });

const commonDefs = `
  <filter id="tgrain" x="0" y="0" width="100%" height="100%">
    <feTurbulence type="fractalNoise" baseFrequency="0.9" numOctaves="2" seed="4" result="n"/>
    <feColorMatrix in="n" type="saturate" values="0"/>
    <feComponentTransfer><feFuncA type="linear" slope="0.2"/></feComponentTransfer>
  </filter>
  <filter id="soft"><feGaussianBlur stdDeviation="9"/></filter>
  <filter id="soft3"><feGaussianBlur stdDeviation="3"/></filter>
  <linearGradient id="gold" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#f4d28e"/><stop offset="0.4" stop-color="#c58b45"/><stop offset="0.78" stop-color="#805025"/><stop offset="1" stop-color="#3d2412"/></linearGradient>
  <linearGradient id="goldLight" x1="0" y1="0" x2="0.6" y2="1"><stop offset="0" stop-color="#ffe6ad"/><stop offset="0.5" stop-color="#d59c52"/><stop offset="1" stop-color="#78471f"/></linearGradient>
  <linearGradient id="steel" x1="0" y1="0" x2="0.8" y2="1"><stop offset="0" stop-color="#dce3df"/><stop offset="0.25" stop-color="#97a5a3"/><stop offset="0.62" stop-color="#526265"/><stop offset="1" stop-color="#232f35"/></linearGradient>
  <linearGradient id="steelDark" x1="0" y1="0" x2="0.8" y2="1"><stop offset="0" stop-color="#7e8e91"/><stop offset="0.45" stop-color="#3d4b50"/><stop offset="1" stop-color="#121a1f"/></linearGradient>
  <linearGradient id="wood" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#2c1c12"/><stop offset="0.5" stop-color="#7a5533"/><stop offset="1" stop-color="#3b2617"/></linearGradient>
  <linearGradient id="skin" x1="0" y1="0" x2="0.6" y2="1"><stop offset="0" stop-color="#ecc396"/><stop offset="0.55" stop-color="#c18a60"/><stop offset="1" stop-color="#74472f"/></linearGradient>
  <linearGradient id="crimson" x1="0" y1="0" x2="0.8" y2="1"><stop offset="0" stop-color="#c95c47"/><stop offset="0.5" stop-color="#8b2d28"/><stop offset="1" stop-color="#3f1517"/></linearGradient>
  <radialGradient id="eyeGlow"><stop offset="0" stop-color="#fff4c8"/><stop offset="0.45" stop-color="#f6c453"/><stop offset="1" stop-color="#9f5d1e" stop-opacity="0"/></radialGradient>
`;

function mix(hexA, hexB, t) {
  const a = hexA.match(/\w\w/g).map((x) => parseInt(x, 16));
  const b = hexB.match(/\w\w/g).map((x) => parseInt(x, 16));
  return '#' + a.map((v, i) => Math.round(v + (b[i] - v) * t).toString(16).padStart(2, '0')).join('');
}

function token(body, { a = '#a16031', b = '#2a1711', seed = 1, defs = '', rays = true } = {}) {
  const raySvg = rays
    ? Array.from({ length: 12 }, (_, i) => {
        const angle = (i / 12) * 360 + (seed * 7) % 30;
        return `<path d="M128 128 L${(128 + Math.cos((angle - 4) * Math.PI / 180) * 360).toFixed(0)} ${(128 + Math.sin((angle - 4) * Math.PI / 180) * 360).toFixed(0)} L${(128 + Math.cos((angle + 4) * Math.PI / 180) * 360).toFixed(0)} ${(128 + Math.sin((angle + 4) * Math.PI / 180) * 360).toFixed(0)} Z" fill="#fff" opacity="${i % 2 ? 0.025 : 0.04}"/>`;
      }).join('')
    : '';
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 256 256" width="256" height="256">
  <defs>
    ${commonDefs}
    <radialGradient id="bg${seed}" cx="${38 + (seed * 13) % 28}%" cy="${30 + (seed * 7) % 20}%" r="82%">
      <stop offset="0" stop-color="${a}"/><stop offset="0.58" stop-color="${mix(a, b, 0.55)}"/><stop offset="1" stop-color="${b}"/>
    </radialGradient>
    <clipPath id="clip${seed}"><circle cx="128" cy="128" r="130"/></clipPath>
    ${defs}
  </defs>
  <g clip-path="url(#clip${seed})">
    <rect width="256" height="256" fill="url(#bg${seed})"/>
    ${raySvg}
    ${body}
    <rect width="256" height="256" filter="url(#tgrain)" opacity="0.55"/>
    <circle cx="128" cy="128" r="124" fill="none" stroke="#f5dcad" stroke-opacity="0.28" stroke-width="3"/>
    <circle cx="128" cy="128" r="118" fill="none" stroke="#0a0806" stroke-opacity="0.36" stroke-width="2"/>
    <path d="M128 5 A123 123 0 0 1 246 112" fill="none" stroke="#fff2d5" stroke-opacity="0.24" stroke-width="4" stroke-linecap="round"/>
  </g>
  </svg>`;
}

// ───────────────────────────── АНАТАЙМ ─────────────────────────────
const anathaim = token(`
  <circle cx="127" cy="112" r="96" fill="#ffd48a" opacity="0.16" filter="url(#soft)"/>
  <g transform="rotate(-27 128 128)" opacity="0.95">
    <rect x="121" y="-22" width="10" height="300" rx="4" fill="url(#wood)"/>
    <path d="M126 -46 L150 18 L126 2 L102 18 Z" fill="url(#goldLight)" stroke="#3c2412" stroke-width="4"/>
    <path d="M126 -38 L126 2" stroke="#fff4d8" stroke-width="3" opacity="0.65"/>
    <rect x="108" y="8" width="35" height="9" rx="4" fill="url(#gold)" stroke="#3c2412" stroke-width="3"/>
  </g>
  <path d="M40 260 C44 224 76 196 128 192 C180 190 216 220 224 260 Z" fill="#541e1a"/>
  <path d="M54 256 C62 216 92 196 128 194 C168 195 198 221 206 256 Z" fill="#7d2b23"/>
  <g transform="translate(34 170)">
    <circle r="68" fill="#3e2718" stroke="url(#gold)" stroke-width="9"/>
    <circle r="52" fill="none" stroke="#e2b06d" stroke-width="3" opacity="0.65"/>
    <path d="M0 -40 L16 0 L0 40 L-16 0 Z" fill="url(#gold)"/>
    <path d="M-35 0 L-13 -8 L-8 8 Z M35 0 L13 -8 L8 8 Z" fill="#dcab64"/>
    <circle r="10" fill="#382214" stroke="#f1c47d" stroke-width="3"/>
  </g>
  <path d="M58 260 C65 212 95 187 130 186 C169 188 199 213 205 260 Z" fill="#2a180f"/>
  <path d="M68 258 C74 216 99 194 130 190 C162 194 187 215 194 258 Z" fill="url(#gold)" stroke="#311c10" stroke-width="5"/>
  <path d="M82 222 Q128 204 176 224 M77 244 Q128 226 182 244" fill="none" stroke="#4c2c17" stroke-width="5" opacity="0.72"/>
  <path d="M97 208 Q128 194 159 208" fill="none" stroke="#ffe6b0" stroke-width="3" opacity="0.38"/>
  <path d="M83 190 Q128 208 174 188 L186 206 Q128 228 72 208 Z" fill="#6e2a22" stroke="#2a1610" stroke-width="4"/>
  <path d="M138 56 C112 30 66 42 42 82 C52 88 60 86 68 76 C46 110 42 132 58 148 C68 136 78 128 92 122 C88 104 98 82 122 70 Z" fill="url(#crimson)" stroke="#2f1110" stroke-width="5" stroke-linejoin="round"/>
  <path d="M126 54 C96 40 66 56 50 82 M76 72 C62 98 58 120 64 138 M104 62 C86 86 82 112 92 128" fill="none" stroke="#f09a72" stroke-width="3" opacity="0.4" stroke-linecap="round"/>
  <path d="M130 58 Q158 46 178 66" fill="none" stroke="url(#gold)" stroke-width="9" stroke-linecap="round"/>
  <path d="M104 140 C92 112 102 74 137 60 C170 48 200 68 203 100 C205 114 201 124 195 132 L178 138 L165 134 L158 160 L134 160 L130 136 L112 144 Z" fill="url(#gold)" stroke="#321c10" stroke-width="6" stroke-linejoin="round"/>
  <path d="M112 120 C102 100 112 74 138 66 C160 59 181 67 191 82" fill="none" stroke="#ffe9b8" stroke-width="5" opacity="0.56" stroke-linecap="round"/>
  <path d="M162 94 L186 99 L181 112 L168 109 L164 130" fill="#2a170e" stroke="#2a170e" stroke-width="3" stroke-linejoin="round"/>
  <path d="M168 101 L178 103" stroke="#f7d18c" stroke-width="2.5" stroke-linecap="round" opacity="0.9"/>
  <path d="M134 160 L129 132 M138 160 L146 136" stroke="#3a2112" stroke-width="5" stroke-linecap="round"/>
  <path d="M144 148 Q150 154 158 150" fill="none" stroke="#ffe6b0" stroke-width="3" opacity="0.45" stroke-linecap="round"/>
  <path d="M191 136 Q206 156 199 180" fill="none" stroke="#3a2112" stroke-width="4" opacity="0.5"/>
`, { a: '#d9994d', b: '#371b15', seed: 1 });

// ───────────────────────────── ВАРРОН ─────────────────────────────
const varron = token(`
  <circle cx="130" cy="108" r="94" fill="#f3b36c" opacity="0.12" filter="url(#soft)"/>
  <g transform="translate(24 36) rotate(-3 64 100)">
    <rect x="0" y="0" width="128" height="210" rx="34" fill="#6e2723" stroke="url(#gold)" stroke-width="10"/>
    <rect x="14" y="14" width="100" height="182" rx="25" fill="none" stroke="#e7b56e" stroke-width="3" opacity="0.6"/>
    <path d="M64 52 Q88 76 104 82 Q86 92 82 112 Q74 92 64 90 Q54 92 46 112 Q42 92 24 82 Q40 76 64 52 Z" fill="url(#goldLight)" stroke="#412514" stroke-width="3"/>
    <path d="M64 96 L64 158 M44 120 L84 120 M52 144 L76 144" stroke="#e2aa5e" stroke-width="7" stroke-linecap="round"/>
    <circle cx="64" cy="120" r="9" fill="#54201c" stroke="#f1c27b" stroke-width="3"/>
  </g>
  <g transform="rotate(18 220 180)">
    <path d="M204 38 L222 4 L240 38 L234 158 L210 158 Z" fill="url(#steel)" stroke="#182329" stroke-width="4"/>
    <path d="M222 10 L222 152" stroke="#f5faf7" stroke-width="3" opacity="0.6"/>
    <rect x="192" y="156" width="60" height="12" rx="5" fill="url(#gold)" stroke="#2d1a0f" stroke-width="4"/>
    <rect x="213" y="168" width="18" height="56" rx="6" fill="#382116" stroke="#1a0e09" stroke-width="4"/>
    <circle cx="222" cy="228" r="13" fill="url(#gold)" stroke="#2d1a0f" stroke-width="4"/>
  </g>
  <path d="M22 260 C36 216 72 190 128 188 C184 190 220 220 232 260 Z" fill="#4b201b"/>
  <path d="M48 260 C62 216 94 190 130 188 C168 190 203 216 212 260 Z" fill="#252e33"/>
  <g fill="url(#steelDark)" stroke="#121a1e" stroke-width="4" stroke-linejoin="round">
    <path d="M58 228 Q78 198 108 204 L100 256 L54 256 Z"/>
    <path d="M198 228 Q178 198 148 204 L156 256 L202 256 Z"/>
    <path d="M74 212 Q92 200 108 210 L104 230 Q84 218 68 230 Z" fill="url(#steel)"/>
    <path d="M182 212 Q164 200 148 210 L152 230 Q172 218 188 230 Z" fill="url(#steel)"/>
    <path d="M86 248 Q128 228 170 248 L174 260 L82 260 Z" fill="#343e42"/>
  </g>
  <path d="M105 186 Q128 200 151 186 L156 214 Q128 226 100 214 Z" fill="#7c2d27" stroke="#2c1512" stroke-width="4"/>
  <path d="M102 126 Q99 158 113 182 Q130 196 147 182 Q161 158 158 126 Z" fill="url(#skin)" stroke="#3d2317" stroke-width="4"/>
  <path d="M104 148 Q111 142 121 148 M137 148 Q147 142 155 148" fill="none" stroke="#392218" stroke-width="4" stroke-linecap="round"/>
  <path d="M113 150 L113 162 L121 165 M139 150 L139 162 L131 165" fill="none" stroke="#4d2c1d" stroke-width="3.5" stroke-linecap="round"/>
  <path d="M118 176 Q130 170 144 177 L139 186 Q128 191 120 185 Z" fill="#553222" stroke="#2f1c13" stroke-width="2.5"/>
  <path d="M130 168 L130 177" stroke="#91603f" stroke-width="3" stroke-linecap="round"/>
  <path d="M104 140 Q100 150 105 158 M156 140 Q161 150 155 158" fill="none" stroke="#f0c395" stroke-width="3" opacity="0.44" stroke-linecap="round"/>
  <path d="M88 128 Q84 78 128 62 Q174 76 170 128 L168 160 L150 152 L147 120 L109 120 L106 152 L88 160 Z" fill="url(#steel)" stroke="#142025" stroke-width="6" stroke-linejoin="round"/>
  <path d="M94 116 Q98 80 128 72 Q158 82 164 114" fill="none" stroke="#f2f8f4" stroke-width="5" opacity="0.5" stroke-linecap="round"/>
  <path d="M91 128 Q128 107 167 127 L170 142 Q128 122 89 143 Z" fill="url(#steelDark)" stroke="#142025" stroke-width="4"/>
  <rect x="122" y="118" width="13" height="54" rx="5" fill="url(#steelDark)" stroke="#142025" stroke-width="4"/>
  <path d="M104 124 L108 148 L100 146 M154 124 L150 148 L158 146" fill="none" stroke="#f4f8f4" stroke-width="2.7" opacity="0.44" stroke-linecap="round"/>
  <path d="M118 66 Q132 42 148 66 Q139 56 128 60 Z" fill="url(#gold)" stroke="#3a2312" stroke-width="4"/>
  <path d="M110 64 Q128 32 147 64 L142 70 Q128 48 115 70 Z" fill="#8e2e28" stroke="#351412" stroke-width="4"/>
  <circle cx="97" cy="108" r="5" fill="#d7ae6e"/><circle cx="160" cy="108" r="5" fill="#d7ae6e"/>
  <path d="M112 183 Q128 196 146 183" fill="none" stroke="#a6b1b0" stroke-width="4" opacity="0.45"/>
`, { a: '#536a72', b: '#121a1f', seed: 2 });

// ───────────────────────────── ЭЙРА ─────────────────────────────
const eira = token(`
  <circle cx="80" cy="70" r="72" fill="#f4d994" opacity="0.27"/>
  <circle cx="80" cy="70" r="50" fill="#f9e4ac" opacity="0.3"/>
  <path d="M0 260 L0 178 L18 118 L36 182 L54 92 L74 184 L93 130 L113 260 Z" fill="#142b24" opacity="0.8"/>
  <path d="M256 260 L256 190 L236 122 L216 190 L196 84 L178 188 L160 140 L142 260 Z" fill="#102620" opacity="0.8"/>
  <path d="M202 28 C268 88 268 174 202 236" fill="none" stroke="#6e4929" stroke-width="11" stroke-linecap="round"/>
  <path d="M202 28 C268 88 268 174 202 236" fill="none" stroke="#c69255" stroke-width="3" opacity="0.45" stroke-linecap="round"/>
  <path d="M202 28 L213 132 L202 236" fill="none" stroke="#ead8b3" stroke-width="2.4" opacity="0.8"/>
  <g transform="rotate(-13 128 130)">
    <rect x="74" y="123" width="166" height="5" rx="2.5" fill="#d2b07a"/>
    <path d="M240 125.5 L258 125.5" stroke="url(#steel)" stroke-width="9" stroke-linecap="round"/>
    <path d="M88 125 L74 112 L94 126 L74 140 Z" fill="#a84736"/>
    <path d="M100 125 L86 114 L104 126 L86 138 Z" fill="#c06a4b" opacity="0.85"/>
  </g>
  <g transform="rotate(23 58 180)">
    <rect x="40" y="134" width="38" height="104" rx="12" fill="#4f3624" stroke="#1d130c" stroke-width="5"/>
    <path d="M44 148 L74 148 M42 188 L76 188" stroke="#bb8b54" stroke-width="4" opacity="0.7"/>
    <path d="M50 134 L40 98 M58 132 L58 92 M66 134 L78 98" stroke="#d9c194" stroke-width="3"/>
    <path d="M36 98 L44 108 L50 92 Z M52 94 L58 106 L64 90 Z M72 98 L82 110 L84 92 Z" fill="#a54535"/>
  </g>
  <path d="M36 260 C44 216 76 190 128 188 C180 190 214 218 222 260 Z" fill="#263d31"/>
  <path d="M55 260 C66 220 92 199 128 194 C164 199 192 222 204 260 Z" fill="#3f5c46" stroke="#14241c" stroke-width="4"/>
  <path d="M84 214 Q128 230 178 208 L190 232 Q128 254 72 236 Z" fill="#6f5336" opacity="0.9"/>
  <circle cx="132" cy="222" r="15" fill="url(#gold)" stroke="#2f1b0f" stroke-width="4"/>
  <circle cx="132" cy="222" r="5" fill="#44604e" stroke="#f5d79c" stroke-width="2"/>
  <path d="M50 242 C42 178 58 108 98 70 C118 52 146 48 166 66 C199 96 210 174 200 248 C178 230 164 196 158 164 C130 184 98 186 78 170 C72 200 62 226 50 242 Z" fill="#2e513f" stroke="#13261d" stroke-width="6" stroke-linejoin="round"/>
  <path d="M66 202 C68 144 82 96 114 70 C136 58 153 62 168 82" fill="none" stroke="#7ba07e" stroke-width="5" opacity="0.36" stroke-linecap="round"/>
  <path d="M72 176 Q90 190 120 184 Q144 180 158 160" fill="none" stroke="#14271e" stroke-width="8" opacity="0.8"/>
  <path d="M88 118 Q86 82 126 74 Q164 78 172 118 Q174 146 156 166 L147 130 L101 126 L96 164 Q84 144 88 118 Z" fill="#7b3b22" stroke="#30180e" stroke-width="4"/>
  <path d="M98 94 Q108 78 131 78 Q154 82 162 104" fill="none" stroke="#d47f47" stroke-width="5" opacity="0.55" stroke-linecap="round"/>
  <path d="M100 108 Q98 140 110 160 Q124 177 140 164 Q158 146 156 108 Q148 86 126 86 Q106 90 100 108 Z" fill="url(#skin)" stroke="#3e2418" stroke-width="4"/>
  <path d="M102 120 Q109 113 119 118 M133 117 Q143 111 153 117" fill="none" stroke="#472b1b" stroke-width="4" stroke-linecap="round"/>
  <path d="M108 126 Q113 123 119 126 M135 125 Q141 121 148 125" fill="none" stroke="#2a1a12" stroke-width="3.5" stroke-linecap="round"/>
  <circle cx="114" cy="127" r="2.6" fill="#2a1a12"/><circle cx="141" cy="126" r="2.6" fill="#2a1a12"/>
  <path d="M126 127 L123 146 Q128 151 134 146" fill="none" stroke="#8e5c3e" stroke-width="3" stroke-linecap="round"/>
  <path d="M117 157 Q127 162 140 155" fill="none" stroke="#7a3c32" stroke-width="4" stroke-linecap="round"/>
  <path d="M120 160 Q128 166 137 159" fill="none" stroke="#e5a783" stroke-width="2" opacity="0.5" stroke-linecap="round"/>
  <path d="M104 143 Q108 151 111 154 M150 140 Q149 150 145 157" fill="none" stroke="#e9b58c" stroke-width="2.6" opacity="0.42" stroke-linecap="round"/>
  <path d="M96 106 Q86 134 96 166 Q103 174 107 166 Q97 138 104 114 Z" fill="#7b3b22" stroke="#30180e" stroke-width="3"/>
  <path d="M156 104 Q168 132 158 164 Q150 172 147 164 Q156 134 150 112 Z" fill="#6b321d" stroke="#30180e" stroke-width="3"/>
  <path d="M110 88 Q128 78 146 89" fill="none" stroke="#d1834f" stroke-width="3" opacity="0.5" stroke-linecap="round"/>
`, { a: '#70936a', b: '#12241e', seed: 3 });

// ───────────────────────────── КСЕНОС ─────────────────────────────
const ksenos = token(`
  <circle cx="132" cy="116" r="100" fill="#f0c184" opacity="0.12" filter="url(#soft)"/>
  <g transform="rotate(31 206 178)">
    <path d="M200 40 L208 40 L212 162 L203 174 L194 162 Z" fill="url(#steel)" stroke="#162227" stroke-width="3.5"/>
    <path d="M204 44 L204 166" stroke="#f6fcf9" stroke-width="2.5" opacity="0.7"/>
  </g>
  <g transform="translate(190 194)">
    <path d="M-28 26 C-52 4 -42 -30 -16 -40 C2 -47 24 -36 30 -14 M-28 26 C-8 38 22 30 34 4 M-40 4 Q-6 24 28 -8 M-38 -14 Q-8 4 22 -28" fill="none" stroke="url(#goldLight)" stroke-width="8" stroke-linecap="round"/>
    <path d="M-28 26 C-52 4 -42 -30 -16 -40 M-40 4 Q-6 24 28 -8" fill="none" stroke="#fff1c5" stroke-width="2" opacity="0.5" stroke-linecap="round"/>
    <rect x="-34" y="16" width="68" height="14" rx="6" fill="url(#gold)" stroke="#38210f" stroke-width="4" transform="rotate(-28)"/>
  </g>
  <path d="M28 260 C44 214 80 188 128 186 C178 188 214 218 228 260 Z" fill="#301823"/>
  <path d="M54 222 Q62 166 96 146 L112 190 Z" fill="#5d2232" stroke="#1d0e16" stroke-width="5"/>
  <path d="M202 222 Q194 166 160 146 L144 190 Z" fill="#4e1b2b" stroke="#1d0e16" stroke-width="5"/>
  <path d="M64 260 C74 220 97 200 128 196 C160 200 184 222 192 260 Z" fill="#d4c3a3"/>
  <path d="M128 196 L151 232 L128 260 L105 232 Z" fill="#7e2c3d" stroke="#401520" stroke-width="4"/>
  <path d="M99 238 Q128 224 157 238 M92 250 Q128 236 164 250" fill="none" stroke="#f0c57d" stroke-width="5" opacity="0.85"/>
  <circle cx="128" cy="238" r="9" fill="url(#gold)" stroke="#4b2c12" stroke-width="3"/>
  <path d="M108 166 L108 200 Q128 212 148 200 L148 164 Z" fill="#a86e4b" stroke="#3a2216" stroke-width="4"/>
  <path d="M90 98 Q86 138 104 164 Q124 184 148 166 Q170 140 164 100 Q152 68 124 70 Q100 76 90 98 Z" fill="url(#skin)" stroke="#382116" stroke-width="4"/>
  <path d="M103 151 Q98 146 97 136 M153 151 Q158 144 159 134" fill="none" stroke="#8d5a3e" stroke-width="3" opacity="0.6"/>
  <path d="M100 104 Q113 92 126 101 M134 101 Q146 90 158 98" fill="none" stroke="#2e1b12" stroke-width="5" stroke-linecap="round"/>
  <path d="M104 113 Q113 108 122 113 M137 111 Q146 105 155 110" fill="none" stroke="#2a1911" stroke-width="3.6" stroke-linecap="round"/>
  <ellipse cx="113" cy="115" rx="4" ry="2.6" fill="#231913"/><ellipse cx="146" cy="112" rx="4" ry="2.6" fill="#231913"/>
  <circle cx="114.5" cy="114" r="1" fill="#fff2d6"/><circle cx="147.5" cy="111" r="1" fill="#fff2d6"/>
  <path d="M129 111 Q124 130 122 136 Q128 142 135 136" fill="none" stroke="#835236" stroke-width="3.4" stroke-linecap="round"/>
  <path d="M118 148 Q128 143 140 146 Q134 155 121 153 Z" fill="#8e403b" stroke="#532420" stroke-width="2.5"/>
  <path d="M136 148 Q148 146 151 140" fill="none" stroke="#6a302b" stroke-width="2.4" stroke-linecap="round"/>
  <path d="M121 158 Q131 160 141 154 L137 168 Q130 176 123 167 Z" fill="#3b2419"/>
  <path d="M117 156 Q128 153 141 153" fill="none" stroke="#3b2419" stroke-width="3" stroke-linecap="round"/>
  <path d="M96 122 L104 138 M120 128 L123 148" fill="none" stroke="#8c4138" stroke-width="2" opacity="0.6" stroke-linecap="round"/>
  <path d="M84 110 Q72 78 92 56 Q100 36 130 40 Q158 30 176 56 Q194 80 170 112 Q165 90 152 86 Q126 98 108 82 Q96 86 84 110 Z" fill="#221713" stroke="#0f0a08" stroke-width="4" stroke-linejoin="round"/>
  <path d="M96 58 Q122 38 155 50 Q174 64 168 88" fill="none" stroke="#6c4c3c" stroke-width="5" opacity="0.45" stroke-linecap="round"/>
  <path d="M96 84 Q116 92 136 84 Q154 80 164 88" fill="none" stroke="#5b3b2e" stroke-width="3" opacity="0.6" stroke-linecap="round"/>
  <circle cx="162" cy="144" r="5.5" fill="none" stroke="#f0c777" stroke-width="3"/>
  <path d="M154 44 Q190 22 217 32 Q200 52 168 58 Z" fill="#eee1c7" stroke="#6a4a35" stroke-width="3"/>
  <path d="M158 46 Q188 36 208 35" fill="none" stroke="#b89568" stroke-width="2" opacity="0.8"/>
  <path d="M94 49 Q128 32 165 44" fill="none" stroke="#7e2b3d" stroke-width="12" stroke-linecap="round"/>
`, { a: '#7c3c4d', b: '#20121b', seed: 4 });

// ───────────────────────────── ВОЛК ─────────────────────────────
const wolf = token(`
  <circle cx="190" cy="66" r="54" fill="#cbd9d0" opacity="0.22"/>
  <circle cx="190" cy="66" r="36" fill="#e7e1c8" opacity="0.2"/>
  <path d="M0 260 L0 168 L22 194 L12 154 L34 186 L36 124 L58 186 L66 150 L86 206 L96 260 Z" fill="#0c1a1d" opacity="0.8"/>
  <path d="M256 260 L256 180 L238 200 L244 150 L222 188 L216 138 L198 200 L184 170 L164 260 Z" fill="#0b181b" opacity="0.72"/>
  <path d="M42 260 Q50 192 100 172 Q150 152 190 178 Q224 202 232 260 Z" fill="#39464c" stroke="#142025" stroke-width="5"/>
  <path d="M62 260 Q72 210 104 190 Q128 206 150 194 Q186 218 198 260 Z" fill="#596970"/>
  <path d="M74 246 L96 210 L108 232 L128 198 L142 226 L162 200 L172 234 L188 220 L190 260 Z" fill="#7c8b8d" opacity="0.6"/>
  <path d="M93 166 L75 74 L115 104 Q140 94 162 108 L184 136 L226 150 Q246 156 244 176 L226 198 L178 206 Q128 222 86 194 Z" fill="#68777d" stroke="#142127" stroke-width="6" stroke-linejoin="round"/>
  <path d="M74 74 L91 108 L111 104 Z" fill="#2d3a40" stroke="#142127" stroke-width="5"/>
  <path d="M114 106 L118 132 L103 126 Z" fill="#8b999c"/>
  <path d="M134 108 Q158 112 166 142 L146 152 Q132 132 120 120 Z" fill="#92a1a3" opacity="0.75"/>
  <path d="M166 142 L214 150 Q236 154 242 170 L198 180 Q174 178 158 164 Z" fill="#9ba8a8"/>
  <path d="M232 158 Q252 164 246 180 L228 190 L220 170 Z" fill="#131b20" stroke="#0c1114" stroke-width="3"/>
  <path d="M172 182 L224 174 L228 194 L194 206 Q168 210 148 200 Z" fill="#3b484e"/>
  <path d="M158 132 Q167 122 178 128 Q170 136 159 136 Z" fill="#f2ca61" stroke="#2f2210" stroke-width="3"/>
  <ellipse cx="168" cy="131" rx="3" ry="5" fill="#1b1510"/>
  <circle cx="167" cy="129" r="1.1" fill="#fff5ce"/>
  <path d="M151 126 Q166 112 184 124" fill="none" stroke="#1a252a" stroke-width="5" stroke-linecap="round"/>
  <path d="M225 188 L244 178 L202 200 L150 194 Q128 184 113 166 Q125 200 166 210 Q202 216 225 198 Z" fill="#211b1d" stroke="#11161a" stroke-width="4"/>
  <path d="M199 199 L204 222 L210 199 Z M178 201 L180 219 L188 202 Z M157 195 L155 210 L166 198 Z" fill="#f1e6cf" stroke="#3a3230" stroke-width="2"/>
  <path d="M225 196 L230 180 L237 183 L233 200 Z" fill="#f1e6cf" stroke="#3a3230" stroke-width="2"/>
  <path d="M112 167 Q95 148 96 122 Q108 146 126 154 Z" fill="#8b999c" opacity="0.7"/>
  <path d="M88 110 L76 90 M94 126 L78 116 M98 146 L82 142 M104 162 L86 162 M126 160 L136 184 L148 164 M154 164 L162 186 L178 174 M184 166 L192 188 L206 184 M108 164 L118 192 L132 172" fill="none" stroke="#b5c0bd" stroke-width="3" opacity="0.3" stroke-linecap="round"/>
  <path d="M236 204 Q248 206 256 216" fill="none" stroke="#e5f0e9" stroke-width="8" opacity="0.14" stroke-linecap="round" filter="url(#soft3)"/>
`, { a: '#426673', b: '#0b171c', seed: 5 });

// ───────────────────────────── МЕДВЕДЬ ─────────────────────────────
const bear = token(`
  <circle cx="128" cy="116" r="102" fill="#e5a158" opacity="0.12" filter="url(#soft)"/>
  <path d="M10 260 C20 196 66 164 128 162 C190 164 236 196 246 260 Z" fill="#3d2516" stroke="#170d08" stroke-width="6"/>
  <path d="M36 260 C46 210 82 182 128 180 C174 182 210 210 220 260 Z" fill="#6b4429"/>
  <path d="M64 232 L82 198 L94 222 L110 190 L124 222 L138 192 L152 222 L170 200 L186 236 L192 260 L56 260 Z" fill="#96663c" opacity="0.6"/>
  <g fill="#5a3a24" stroke="#1b100a" stroke-width="6">
    <path d="M56 90 Q42 42 84 48 Q103 55 109 82 Z"/>
    <path d="M200 90 Q214 42 172 48 Q153 55 147 82 Z"/>
  </g>
  <path d="M68 78 Q60 58 80 58 Q92 63 96 78 Z M188 78 Q196 58 176 58 Q164 63 160 78 Z" fill="#2f1b11"/>
  <path d="M54 116 Q48 72 86 54 Q128 36 170 54 Q208 72 202 116 Q208 154 182 180 Q164 206 128 212 Q92 206 74 180 Q48 154 54 116 Z" fill="#70492c" stroke="#1b100a" stroke-width="7"/>
  <path d="M70 108 Q74 78 102 66 Q128 54 156 64 Q184 78 188 108" fill="none" stroke="#c08a54" stroke-width="6" opacity="0.4" stroke-linecap="round"/>
  <ellipse cx="93" cy="112" rx="11" ry="7.5" fill="#190f0a"/>
  <ellipse cx="163" cy="112" rx="11" ry="7.5" fill="#190f0a"/>
  <circle cx="95" cy="112" r="3.4" fill="#e8a94d"/><circle cx="161" cy="112" r="3.4" fill="#e8a94d"/>
  <circle cx="96" cy="111" r="1" fill="#fff0c2"/><circle cx="162" cy="111" r="1" fill="#fff0c2"/>
  <path d="M74 99 Q91 88 109 97 M147 97 Q165 88 182 99" fill="none" stroke="#2a180e" stroke-width="6" stroke-linecap="round"/>
  <path d="M96 132 Q128 114 160 132 Q173 150 161 170 Q146 191 128 192 Q110 191 95 170 Q83 150 96 132 Z" fill="#9a6a43" stroke="#2a180d" stroke-width="5"/>
  <path d="M112 148 Q128 140 144 148 Q138 165 128 167 Q118 165 112 148 Z" fill="#1a100c"/>
  <path d="M117 148 Q128 143 139 148" fill="none" stroke="#8c694d" stroke-width="3" opacity="0.5"/>
  <path d="M91 168 Q128 182 165 168 Q153 214 128 218 Q103 214 91 168 Z" fill="#261316" stroke="#1b0e0a" stroke-width="5"/>
  <path d="M102 178 Q128 190 154 178 Q146 210 128 213 Q110 210 102 178 Z" fill="#741f25"/>
  <path d="M102 182 L105 198 L111 188 Z M113 191 L116 208 L123 196 Z M143 196 L150 208 L153 191 Z M154 188 L160 198 L164 182 Z" fill="#f3e4c8" stroke="#47362a" stroke-width="2"/>
  <path d="M116 205 Q128 214 140 205" fill="none" stroke="#e48b86" stroke-width="6" stroke-linecap="round" opacity="0.7"/>
  <path d="M68 154 L52 166 M80 180 L64 194 M188 154 L204 164 M176 180 L192 194" fill="none" stroke="#b17d50" stroke-width="4" opacity="0.4" stroke-linecap="round"/>
  <path d="M74 128 Q62 144 65 162 Q78 184 96 198" fill="none" stroke="#9a6a43" stroke-width="5" opacity="0.5" stroke-linecap="round"/>
  <path d="M182 126 Q194 144 191 162 Q178 184 160 198" fill="none" stroke="#936037" stroke-width="5" opacity="0.5" stroke-linecap="round"/>
`, { a: '#9c673a', b: '#1b100a', seed: 6 });

// ───────────────────────────── КЕНТАВР ─────────────────────────────
const centaur = token(`
  <circle cx="148" cy="96" r="82" fill="#f2d28d" opacity="0.26"/>
  <circle cx="148" cy="96" r="58" fill="#f7e0a9" opacity="0.2"/>
  <path d="M78 22 C18 84 18 182 78 244" fill="none" stroke="#6b4828" stroke-width="10" stroke-linecap="round"/>
  <path d="M78 22 C24 86 24 178 78 244" fill="none" stroke="#e0ad63" stroke-width="3" opacity="0.46" stroke-linecap="round"/>
  <path d="M78 22 L50 133 L78 244" fill="none" stroke="#e3d1ad" stroke-width="2.2" opacity="0.8"/>
  <g transform="rotate(-6 120 132)">
    <rect x="34" y="126" width="206" height="5" rx="2.5" fill="#c9a26c"/>
    <path d="M232 128 L253 128" stroke="url(#steel)" stroke-width="9" stroke-linecap="round"/>
    <path d="M48 128 L34 115 L54 129 L34 143 Z" fill="#bf593b"/>
    <path d="M60 128 L47 117 L64 129 L47 140 Z" fill="#dc8451" opacity="0.8"/>
  </g>
  <path d="M44 260 Q42 200 86 168 Q126 134 152 98 Q176 142 180 196 Q206 214 228 260 Z" fill="#75462a" stroke="#1b100b" stroke-width="6"/>
  <path d="M72 260 Q72 206 104 178 Q134 148 151 116 Q165 158 168 194 Q188 222 196 260 Z" fill="#9a5e36"/>
  <path d="M90 236 Q88 198 114 170 Q134 148 148 126" fill="none" stroke="#d09359" stroke-width="5" opacity="0.38" stroke-linecap="round"/>
  <path d="M160 102 L156 52 L181 86 Q182 128 164 152 L130 172 L86 200 Q56 210 40 190 Q35 170 52 156 L104 122 Q130 102 160 102 Z" fill="#8b5733" stroke="#1b100b" stroke-width="6" stroke-linejoin="round"/>
  <path d="M156 52 L168 90 L151 88 Z" fill="#5a3420" stroke="#1b100b" stroke-width="5"/>
  <path d="M126 104 Q150 112 150 136 L122 148 Q122 124 106 116 Z" fill="#b57749" opacity="0.74"/>
  <path d="M52 158 Q74 148 102 156 L68 184 Q48 188 40 174 Z" fill="#d29b6a" opacity="0.8"/>
  <ellipse cx="55" cy="173" rx="7" ry="5" fill="#1b120e"/>
  <path d="M86 132 Q99 121 114 128 Q104 139 89 138 Z" fill="#f0c968" stroke="#2b2011" stroke-width="3"/>
  <ellipse cx="99" cy="130" rx="3.5" ry="5" fill="#1a130e"/>
  <circle cx="98" cy="128" r="1.2" fill="#fff4cf"/>
  <path d="M78 126 Q96 110 119 124" fill="none" stroke="#3d2415" stroke-width="5" stroke-linecap="round"/>
  <path d="M166 92 Q192 68 214 82 Q192 88 190 104 Q216 94 228 112 Q200 114 190 130 Q212 132 216 150 Q190 142 174 156 Q188 172 178 190 Q164 166 150 156 Q158 134 150 118 Z" fill="#2d1a11" stroke="#120b08" stroke-width="4" stroke-linejoin="round"/>
  <path d="M184 92 Q202 86 212 90 M188 120 Q204 120 214 128 M180 152 Q192 160 188 174" fill="none" stroke="#c07c43" stroke-width="3" opacity="0.5" stroke-linecap="round"/>
  <g fill="none" stroke="#d69b50" stroke-width="4"><path d="M164 160 Q184 168 196 158 M170 178 Q192 190 206 178"/></g>
  <g transform="rotate(-22 214 210)">
    <rect x="198" y="156" width="30" height="104" rx="11" fill="#523522" stroke="#1b100a" stroke-width="5"/>
    <path d="M202 174 L224 174 M201 220 L226 220" stroke="#d09b5a" stroke-width="4" opacity="0.7"/>
    <path d="M204 156 L192 124 M212 154 L211 118 M220 156 L230 124" stroke="#e2cb9e" stroke-width="3"/>
    <path d="M188 124 L198 134 L204 118 Z M206 118 L211 132 L218 114 Z M224 124 L234 136 L236 120 Z" fill="#d08344"/>
  </g>
  <path d="M24 36 Q4 84 26 124 Q38 92 30 60 Z" fill="#b48d4f" opacity="0.26"/>
`, { a: '#8b9b56', b: '#172014', seed: 7 });

// ───────────────────────────── ОГР ─────────────────────────────
const ogre = token(`
  <circle cx="158" cy="70" r="90" fill="#e8c477" opacity="0.1" filter="url(#soft)"/>
  <g transform="rotate(34 196 78)">
    <rect x="186" y="10" width="27" height="300" rx="12" fill="#4d3422" stroke="#1c120b" stroke-width="6"/>
    <path d="M192 40 L192 260" stroke="#b18352" stroke-width="4" opacity="0.35"/>
    <path d="M164 -4 Q180 -38 216 -24 Q246 -16 244 22 Q242 48 212 46 Q182 48 164 -4 Z" fill="#6e736e" stroke="#1a1c1b" stroke-width="6"/>
    <path d="M178 2 L212 -2 L219 16 L193 30 L170 20 Z" fill="#a3a597" opacity="0.4"/>
    <path d="M182 38 Q206 52 234 34 M178 54 Q206 68 236 48" fill="none" stroke="#c59b61" stroke-width="6"/>
  </g>
  <path d="M4 260 C16 204 64 176 128 178 C192 176 240 204 252 260 Z" fill="#3e3b2d" stroke="#15130d" stroke-width="6"/>
  <path d="M40 260 C52 218 84 196 128 194 C172 196 206 218 218 260 Z" fill="#6e4c32"/>
  <path d="M62 246 L78 218 L92 238 L106 212 L120 240 L134 210 L148 240 L162 214 L176 240 L190 218 L202 246" fill="none" stroke="#9d7a50" stroke-width="4" opacity="0.5"/>
  <path d="M52 118 Q22 94 36 82 Q56 70 76 94 Z M204 118 Q234 94 220 82 Q200 70 180 94 Z" fill="#707358" stroke="#1d1e16" stroke-width="6"/>
  <path d="M54 112 Q48 58 88 42 Q128 26 168 42 Q208 58 202 112 Q210 154 188 190 Q168 220 128 224 Q88 220 68 190 Q46 154 54 112 Z" fill="#7f8268" stroke="#1a1c15" stroke-width="7"/>
  <path d="M72 110 Q76 68 110 54 Q128 46 146 54" fill="none" stroke="#c2c29e" stroke-width="6" opacity="0.36" stroke-linecap="round"/>
  <path d="M66 110 Q94 90 122 108 L122 122 Q94 110 66 126 Z" fill="#404536" stroke="#1a1c15" stroke-width="4"/>
  <path d="M190 110 Q162 90 134 108 L134 122 Q162 110 190 126 Z" fill="#3d4233" stroke="#1a1c15" stroke-width="4"/>
  <ellipse cx="94" cy="122" rx="9" ry="5" fill="#1a1a13"/>
  <ellipse cx="162" cy="122" rx="9" ry="5" fill="#1a1a13"/>
  <circle cx="95" cy="122" r="2.8" fill="#e3b357"/><circle cx="161" cy="122" r="2.8" fill="#e3b357"/>
  <path d="M112 120 Q104 144 108 154 Q120 164 128 158 Q136 164 148 154 Q152 144 144 120 Q128 132 112 120 Z" fill="#5c614b" stroke="#1a1c15" stroke-width="5"/>
  <ellipse cx="119" cy="153" rx="5" ry="3" fill="#181812"/><ellipse cx="137" cy="153" rx="5" ry="3" fill="#181812"/>
  <path d="M122 136 Q128 140 134 136" fill="none" stroke="#b0b18f" stroke-width="3" opacity="0.45" stroke-linecap="round"/>
  <path d="M78 158 Q92 184 112 192 M178 158 Q164 184 144 192" fill="none" stroke="#4b5140" stroke-width="7" opacity="0.6" stroke-linecap="round"/>
  <path d="M82 168 Q92 198 128 206 Q164 198 174 168 Q160 184 128 188 Q96 184 82 168 Z" fill="#494d3b" opacity="0.6"/>
  <path d="M84 174 Q128 202 172 174 Q162 222 128 228 Q94 222 84 174 Z" fill="#2c1917" stroke="#1a1711" stroke-width="5"/>
  <path d="M97 187 Q128 206 159 187 Q151 220 128 224 Q105 220 97 187 Z" fill="#702b2b"/>
  <path d="M98 194 Q100 168 114 164 Q120 174 114 188 L113 202 Z" fill="#f2e4c6" stroke="#40362c" stroke-width="3"/>
  <path d="M158 194 Q156 168 142 164 Q136 174 142 188 L143 202 Z" fill="#f2e4c6" stroke="#40362c" stroke-width="3"/>
  <path d="M113 204 L118 190 L124 206 Z M132 206 L138 190 L143 204 Z" fill="#d9cfb8" opacity="0.8"/>
  <path d="M104 72 Q128 64 152 72 M112 60 Q128 54 144 60" fill="none" stroke="#484c3a" stroke-width="4" opacity="0.6" stroke-linecap="round"/>
`, { a: '#7b754a', b: '#181810', seed: 8 });

// ───────────────────────────── ЗОМБИ ─────────────────────────────
const zombie = token(`
  <circle cx="128" cy="112" r="90" fill="#9bcac2" opacity="0.1" filter="url(#soft)"/>
  <g opacity="0.5" fill="#141722" stroke="#616b7e" stroke-width="3">
    <path d="M20 240 L20 180 Q20 158 44 158 Q68 158 68 180 L68 240 Z"/>
    <path d="M198 240 L198 164 Q198 140 224 140 Q250 140 250 164 L250 240 Z"/>
  </g>
  <path d="M40 174 L40 222 M34 184 L46 184 M216 162 L216 214 M209 174 L223 174" stroke="#0f1218" stroke-width="5" opacity="0.7"/>
  <path d="M18 260 Q36 202 80 186 L100 196 L128 184 L154 196 L174 184 Q222 200 238 260 Z" fill="#2c2b36" stroke="#0e0e14" stroke-width="6"/>
  <path d="M46 260 L58 222 L70 244 L84 208 L100 236 L116 204 L128 230 L144 204 L158 236 L176 210 L190 244 L200 220 L214 260 Z" fill="#4a4858"/>
  <path d="M108 188 L104 220 L128 236 L152 220 L148 184 Z" fill="#6c766a" stroke="#171c19" stroke-width="5"/>
  <path d="M110 206 L124 220 M144 204 L134 222" fill="none" stroke="#353b36" stroke-width="4" stroke-linecap="round"/>
  <path d="M82 108 Q76 68 104 52 Q128 38 158 54 Q184 70 180 112 Q184 148 162 174 Q146 192 128 190 Q106 188 94 168 Q78 144 82 108 Z" fill="#8b9b87" stroke="#151b19" stroke-width="7"/>
  <path d="M82 98 Q74 66 98 48 Q92 68 102 82 Q106 58 128 44 Q122 66 132 80 Q146 56 164 58 Q156 74 164 88 Q176 76 182 96 L174 110 Q160 86 128 88 Q100 90 90 112 Z" fill="#1b2024" stroke="#0c0f11" stroke-width="4"/>
  <ellipse cx="108" cy="116" rx="17" ry="13" fill="#1b2528" stroke="#121818" stroke-width="4"/>
  <ellipse cx="150" cy="114" rx="17" ry="13" fill="#1b2528" stroke="#121818" stroke-width="4"/>
  <circle cx="111" cy="116" r="13" fill="url(#eyeGlow)" opacity="0.72"/>
  <circle cx="148" cy="114" r="13" fill="url(#eyeGlow)" opacity="0.72"/>
  <circle cx="111" cy="116" r="4" fill="#d7fff2"/><circle cx="148" cy="114" r="4" fill="#d7fff2"/>
  <path d="M92 104 Q108 96 124 102 M134 102 Q150 94 166 102" fill="none" stroke="#4b564a" stroke-width="4" opacity="0.7"/>
  <path d="M123 126 Q116 142 120 148 Q128 152 136 146 Q134 136 133 126 Z" fill="#2b3431" stroke="#131918" stroke-width="4"/>
  <path d="M104 162 Q128 150 154 162 Q150 188 128 192 Q106 188 104 162 Z" fill="#211417" stroke="#111617" stroke-width="5"/>
  <path d="M113 164 L118 176 L123 164 Z M128 161 L134 176 L140 160 Z M143 163 L148 174 L151 163 Z" fill="#c9c3a9" opacity="0.85"/>
  <path d="M117 187 Q128 178 140 187 L136 188 L132 181 L128 188 L124 182 L120 188 Z" fill="#c9c3a9" opacity="0.7"/>
  <path d="M90 138 Q96 154 104 164 M166 136 Q160 154 151 164" fill="none" stroke="#3d4941" stroke-width="5" opacity="0.7" stroke-linecap="round"/>
  <path d="M116 172 L120 180 M136 170 L140 178" fill="none" stroke="#471d21" stroke-width="2.5" opacity="0.8"/>
  <path d="M84 124 Q88 148 96 160 M174 122 Q170 144 162 158" fill="none" stroke="#b7c4ad" stroke-width="3" opacity="0.24" stroke-linecap="round"/>
  <g transform="translate(200 222) rotate(-24)">
    <path d="M-14 38 L-18 -14 L-6 -34 L2 -18 L10 -40 L18 -16 L28 -32 L26 6 L18 38 Z" fill="#7b8c7b" stroke="#141a18" stroke-width="6" stroke-linejoin="round"/>
    <path d="M-4 -6 L0 12 M12 -4 L10 14" fill="none" stroke="#3c473f" stroke-width="3" opacity="0.7"/>
  </g>
  <path d="M40 82 L58 96 L52 112 M212 74 L224 98 L214 112" fill="none" stroke="#8fb5b1" stroke-width="3" opacity="0.22" stroke-linecap="round"/>
`, { a: '#555a7a', b: '#0e0f18', seed: 9 });

const files = { anathaim, varron, eira, ksenos, wolf, bear, centaur, ogre, zombie };
for (const [name, svg] of Object.entries(files)) {
  await writeFile(`assets/tokens/${name}.svg`, svg);
}
console.log(`tokens: ${Object.keys(files).length} generated`);
