// Реестр расширений спецэффектов.
//
// Новый эффект можно добавить, зарегистрировав его здесь (или в отдельном модуле, импортируемом при старте):
//   registerEffect({
//     id, name, side: 'attacker' | 'defender',
//     group, stackable, maxCount, desc,
//     available(ctx) -> boolean,
//     reason(ctx) -> string,
//     params(ctx) -> [{ key, label, options }],
//     onSelect(ctx), modifyDamage(ctx), onFinish(ctx),
//   });
// Движок сам добавит пункт в getEffectOptions и вызовет хуки в applyExchange:
//   onSelect — сразу после разбора выбора, до расчёта урона;
//   modifyDamage — после расчёта брони/укрытия и до применения урона; можно менять ctx.hpDamage, ctx.stages, ctx.notes;
//   onFinish — после всех эффектов обмена, до определения победителя и передачи хода.
// Встроенные (legacy) эффекты живут в battle.js и могут переноситься сюда постепенно, без изменения поведения.

const extensions = new Map();

export function registerEffect(def) {
  if (!def || typeof def.id !== 'string' || !def.id.trim()) throw new Error('У спецэффекта должен быть строковый id.');
  if (extensions.has(def.id)) throw new Error(`Спецэффект «${def.id}» уже зарегистрирован.`);
  if (!['attacker', 'defender'].includes(def.side)) throw new Error(`Спецэффект «${def.id}»: side должен быть attacker или defender.`);
  if (!def.name || typeof def.name !== 'string') throw new Error(`Спецэффект «${def.id}»: нет названия.`);
  if (typeof def.available !== 'function') throw new Error(`Спецэффект «${def.id}»: available(ctx) обязателен.`);
  for (const hook of ['reason', 'params', 'onSelect', 'modifyDamage', 'onFinish']) {
    if (def[hook] !== undefined && typeof def[hook] !== 'function') throw new Error(`Спецэффект «${def.id}»: ${hook} должен быть функцией.`);
  }
  const ext = Object.freeze({
    group: def.side === 'attacker' ? 'offense' : 'defense',
    stackable: false,
    maxCount: 1,
    cost: 1,
    desc: '',
    ...def,
  });
  extensions.set(ext.id, ext);
  return ext;
}

export function unregisterEffect(id) {
  return extensions.delete(id);
}

export function getEffectExtension(id) {
  return extensions.get(id) ?? null;
}

export function getEffectExtensions() {
  return [...extensions.values()];
}
