// Реестр обработчиков заклинаний-расширений.
//
// Чтобы добавить новое заклинание, не меняя castFolkSpell/castMiracle/castMysticTalent/castSorcery:
//   1) добавьте метаданные заклинания в src/data/magic.js (id, school, name, desc, target, ...);
//   2) создайте модуль и зарегистрируйте обработчик:
//        registerSpellExtension({
//          id: 'folkMySpell', school: 'folk',
//          input: { target: 'none' | 'self' | 'ally' | 'enemy' | 'any', targetLabel?: string },
//          execute(ctx) { ... вернуть { ok: true, success, text, ... } и вызвать ctx.finish(), когда ход завершён }
//        });
//   3) импортируйте модуль в src/core/magic/extensions.js (barrel).
// Общие проверки (активный боец, ОД, занятость кастом, серьёзное ранение, известность заклинания) делает движок;
// стоимость, бросок, цель и эффект — обработчик, usando ctx (target, finish, log, magicLog, addMagicEffect, ...).

const extensions = new Map();

export function registerSpellExtension(def) {
  if (!def || typeof def.id !== 'string' || !def.id.trim()) throw new Error('У заклинания-расширения должен быть строковый id.');
  if (extensions.has(def.id)) throw new Error(`Заклинание-расширение «${def.id}» уже зарегистрировано.`);
  if (typeof def.school !== 'string' || !def.school) throw new Error(`Заклинание «${def.id}»: не указана школа.`);
  if (typeof def.execute !== 'function') throw new Error(`Заклинание «${def.id}»: execute(ctx) обязателен.`);
  if (def.input !== undefined && (typeof def.input !== 'object' || def.input === null)) throw new Error(`Заклинание «${def.id}»: input должен быть объектом.`);
  const ext = Object.freeze({ input: { target: 'none' }, ...def });
  extensions.set(ext.id, ext);
  return ext;
}

export function unregisterSpellExtension(id) {
  return extensions.delete(id);
}

export function getSpellExtension(id) {
  return extensions.get(id) ?? null;
}

export function isSpellExtension(id) {
  return extensions.has(id);
}
