// Единый реестр боевых (немагических) навыков бойца.
// Используется редактором, листом бойца и контрактными тестами,
// чтобы добавление навыка не требовало синхронизации нескольких списков.

export const COMBAT_SKILLS = Object.freeze([
  { id: 'athletics', label: 'Атлетика', sheet: true },
  { id: 'brawn', label: 'Грубая сила', sheet: true },
  { id: 'endurance', label: 'Выносливость', sheet: true },
  { id: 'evade', label: 'Уклонение', sheet: true },
  { id: 'willpower', label: 'Сила воли', sheet: true },
  { id: 'perception', label: 'Восприятие', sheet: true },
  { id: 'firstAid', label: 'Первая помощь', sheet: true },
  { id: 'acrobatics', label: 'Акробатика', sheet: false },
  { id: 'unarmed', label: 'Навык «Без оружия»', sheet: false },
]);

export const COMBAT_SKILL_IDS = Object.freeze(COMBAT_SKILLS.map((s) => s.id));
export const SHEET_SKILLS = Object.freeze(COMBAT_SKILLS.filter((s) => s.sheet));
