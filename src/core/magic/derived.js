// Реестр производных модификаторов магии.
// Ключ — поле mods у магического эффекта; apply(target, value) накладывает победителя
// (эффект с большей Интенсивностью, при равенстве — более новый) на базовые значения бойца.
// Чтобы добавить новый складываемый/заменяемый производный модификатор, достаточно добавить запись сюда
// и использовать её ключ в mods эффекта — _recomputeMagicDerived обходит реестр автоматически.
import { shiftDamageModifier } from '../rules.js';

export const MAGIC_DERIVED_MODIFIERS = Object.freeze({
  styleMul: Object.freeze({
    label: 'Множитель боевых стилей',
    apply(target, value, ctx) {
      for (const s of target.styles) s.value = Math.max(0, Math.round((ctx.baseStyle(s.id) ?? s.value) * value));
    },
  }),
  evadeMul: Object.freeze({
    label: 'Множитель Уклонения',
    apply(target, value, ctx) {
      target.skills.evade = Math.max(0, Math.round(ctx.baseEvade * value));
    },
  }),
  speed: Object.freeze({
    label: 'Изменение скорости',
    apply(target, value, ctx) {
      target.moveBase = Math.max(1, ctx.baseMove + value);
    },
  }),
  dmSteps: Object.freeze({
    label: 'Сдвиг Модификатора урона',
    apply(target, value, ctx) {
      target.dm = shiftDamageModifier(ctx.baseDm, value);
    },
  }),
});
