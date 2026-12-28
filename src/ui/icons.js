/** Короткая обёртка над SVG-спрайтом из index.html. */
export function icon(name, cls = '') {
  const id = name === 'shieldHalf' ? 'shield-half' : name;
  return `<svg class="icon${cls ? ` ${cls}` : ''}" aria-hidden="true"><use href="#i-${id}"></use></svg>`;
}

export function esc(value) {
  return String(value ?? '').replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
}

export function attr(value) {
  return esc(value).replace(/\n/g, ' ');
}

export function signed(n) {
  return `${n > 0 ? '+' : n < 0 ? '−' : ''}${Math.abs(n)}`;
}

export function clamp(n, lo, hi) {
  return Math.max(lo, Math.min(hi, n));
}
