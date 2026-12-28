// Каталог магии «Клинки Мифраса»: пять дисциплин, по пять боевых эффектов и пантеон духов.
// Все данные — чистые объекты, пригодные для structuredClone и хранения в localStorage.

export const MAGIC_SKILLS = Object.freeze([
  { id: 'folk', name: 'Народная магия' },
  { id: 'trance', name: 'Транс' },
  { id: 'binding', name: 'Связывание' },
  { id: 'mysticism', name: 'Мистицизм' },
  { id: 'meditation', name: 'Медитация' },
  { id: 'invocation', name: 'Призывание' },
  { id: 'shaping', name: 'Формирование' },
  { id: 'devotion', name: 'Преданность' },
  { id: 'exhortation', name: 'Воззвание' },
]);

export const MAGIC_SCHOOLS = Object.freeze([
  { id: 'folk', kind: 'spells', name: 'Народная магия', sectionTitle: 'Народная магия', editorTitle: 'Народная магия', editorOrder: 1, uiIcon: 'sparkle', skillIds: ['folk'], icon: 'sparkles', blurb: 'Простые чары, доступные любому обученному. Бросок навыка «Народная магия»: крит — 0 MP, успех — 1 MP, провал — 1 MP без эффекта, крит. провал — 1d3 MP без эффекта.' },
  { id: 'animism', kind: 'spirits', name: 'Анимизм', sectionTitle: 'Анимизм и духи', editorTitle: 'Анимизм · духи', editorOrder: 5, uiIcon: 'eye', skillIds: ['trance', 'binding'], icon: 'ghost', blurb: 'Связывание духов. Предел POW духа = 3 × критический диапазон навыка Связывания (3 × ceil(навык / 10)). Воззвание к связанному духу: 1 ОД, 1 MP (крит — 0), бросок Связывания.' },
  { id: 'mysticism', kind: 'spells', name: 'Мистицизм', sectionTitle: 'Мистицизм', editorTitle: 'Мистицизм · таланты', editorOrder: 3, uiIcon: 'star', skillIds: ['mysticism', 'meditation'], icon: 'eye', blurb: 'Внутренние таланты. Бросок Мистицизма: крит — половина стоимости, успех — полная, провал — 1 MP, крит. провал — полная. Сумма активных Интенсивностей ≤ Медитация / 10, активных талантов ≤ POW / 2.' },
  { id: 'sorcery', kind: 'spells', name: 'Колдовство', sectionTitle: 'Колдовство', editorTitle: 'Колдовство', editorOrder: 4, uiIcon: 'book', skillIds: ['invocation', 'shaping'], icon: 'book', blurb: 'Гибкие чары. Интенсивность = Призывание / 10, пул формирования = Формирование / 10. Стоимость = 1 MP + очки формирования. Бросок Призывания: крит — половина цены, успех — полная, провал — 0, крит. провал — полная.' },
  { id: 'theism', kind: 'spells', name: 'Теизм', sectionTitle: 'Теизм', editorTitle: 'Теизм · чудеса', editorOrder: 2, uiIcon: 'flag', skillIds: ['devotion', 'exhortation'], icon: 'sun', blurb: 'Чудеса оплачиваются из резерва преданности (посвящённый — ¼ POW, послушник — ½ POW, жрец — ¾ POW, верховный жрец — POW). Интенсивность = Преданность / 10. Бросок Воззвания: крит — 0 MP, успех — полная цена, провал — 0, крит. провал — 1 MP.' },
]);

/** Школы, у которых есть каталог заклинаний (в отличие от анимизма, где работают духи). */
export const SPELL_SCHOOLS = Object.freeze(MAGIC_SCHOOLS.filter((s) => s.kind === 'spells'));

export function getSchool(id) {
  return MAGIC_SCHOOLS.find((s) => s.id === id) ?? null;
}

export const THEISM_RANKS = Object.freeze([
  { id: 'lay', name: 'Мирянин', reserve: 0 },
  { id: 'initiate', name: 'Посвящённый', reserve: 0.25, level: 1 },
  { id: 'acolyte', name: 'Послушник', reserve: 0.5, level: 2 },
  { id: 'priest', name: 'Жрец', reserve: 0.75, level: 3 },
  { id: 'highPriest', name: 'Верховный жрец', reserve: 1, level: 4 },
]);

export const MIRACLE_RANK_COST = Object.freeze({ initiate: 1, acolyte: 2, priest: 3, highPriest: 4 });

// ───────────────────────────── Народная магия ─────────────────────────────

export const FOLK_SPELLS = Object.freeze({
  folkSharp: {
    id: 'folkSharp', school: 'folk', name: 'Острый клинок', cost: 1,
    target: 'weapon', weaponFilter: 'melee',
    desc: 'Касание. Рубящее или колющее оружие ближнего боя повышает урон на одну ступень кости: 1d4 → 1d6 → 1d8 → 1d10 → 2d6 → 2d8 → 2d10 (модификатор «+N» сохраняется). Действует, пока заклинание не снято.',
  },
  folkFireblade: {
    id: 'folkFireblade', school: 'folk', name: 'Огненный клинок', cost: 1,
    target: 'weapon', weaponFilter: 'melee',
    desc: 'Касание. Оружие ближнего боя получает +1d3 огненного урона при каждом попадании. Действует, пока заклинание не снято.',
  },
  folkFirearrow: {
    id: 'folkFirearrow', school: 'folk', name: 'Огненная стрела', cost: 1,
    target: 'weapon', weaponFilter: 'rangedOrThrown',
    desc: 'Касание. Метательное или стрелковое оружие (в том числе с признаком «Метательное») получает +1d3 огненного урона при попадании. Действует, пока заклинание не снято.',
  },
  folkHeal: {
    id: 'folkHeal', school: 'folk', name: 'Лечение', cost: 1,
    target: 'selfOrAlly', maxRange: 1.05, needsLocation: true,
    desc: 'Мгновенно, касание. Лёгкое ранение локации полностью исцеляется. Серьёзное или тяжёлое ранение только стабилизируется: кровотечение прекращается, ОЗ не восстанавливаются.',
  },
  folkWard: {
    id: 'folkWard', school: 'folk', name: 'Защита', cost: 1,
    target: 'self',
    desc: 'Касание. Первый раз, когда урон проходит через броню, он уменьшается на 1d3; после этого «Защита» рассеивается. Не действует на урон, полностью поглощённый бронёй.',
  },
});

// ─────────────────────────────── Теизм ───────────────────────────────

export const MIRACLES = Object.freeze({
  miracleHealWound: {
    id: 'miracleHealWound', school: 'theism', name: 'Исцеление раны', rank: 'initiate', cost: 1,
    target: 'selfOrAlly', maxRange: 1.05, needsLocation: true,
    desc: 'Мгновенно, касание (≤ 1 м). Исцеляет одну локацию до полного ОЗ, если ранение не тяжелее серьёзного. Тяжёлое ранение только стабилизируется (кровотечение и умирание прекращаются, ОЗ не восстанавливаются).',
  },
  miracleLightning: {
    id: 'miracleLightning', school: 'theism', name: 'Молния', rank: 'initiate', cost: 1,
    target: 'enemy', resist: 'evade', rangeFormula: '10 × INT',
    desc: 'Мгновенно, дальность 10 × Интенсивность метров. Цель сопротивляется Уклонением (тратит 1 ОД; без ОД — автопровал). При победе Воззвания наносит 1d6 за каждые 2 очка Интенсивности (минимум 1d6) в случайную локацию. Игнорирует естественную и носимую броню, но не магическую.',
  },
  miracleShield: {
    id: 'miracleShield', school: 'theism', name: 'Щит', rank: 'initiate', cost: 1,
    target: 'self',
    desc: 'Минуты. Дарует Очки брони во всех локациях, равные Интенсивности. Не складывается с носимой бронёй: в каждой локации действует большее значение.',
  },
  miracleTrueshot: {
    id: 'miracleTrueshot', school: 'theism', name: 'Меткий выстрел', rank: 'initiate', cost: 1,
    target: 'selfOrAlly', rangeFormula: '10 × INT',
    desc: 'Минуты, дальность 10 × Интенсивность метров. Пока цель в пределах дальности чуда и оружия, провалившийся бросок дистанционной атаки (выстрел или бросок) считается обычным успехом; укрытие и ситуативные штрафы не влияют на бросок. Критические провалы не исправляются. Цель по-прежнему может парировать или уклониться.',
  },
  miracleSpiritBlock: {
    id: 'miracleSpiritBlock', school: 'theism', name: 'Духовный блок', rank: 'initiate', cost: 1,
    target: 'self',
    desc: 'Минуты. Защищает от враждебных духов с Интенсивностью до половины Интенсивности чуда (с округлением вверх). Дух с большей Интенсивностью не может воздействовать на получателя.',
  },
});

// ─────────────────────────── Мистицизм (таланты) ───────────────────────────

export const MYSTIC_TALENTS = Object.freeze({
  mysticStyle: {
    id: 'mysticStyle', school: 'mysticism', name: 'Усиление навыка: боевой стиль', cost: 1, intensity: 1,
    target: 'self',
    desc: 'Все боевые стили мистика получают одну ступень сложности легче (навык ×1.5). Держится, пока талант не снят.',
  },
  mysticDamage: {
    id: 'mysticDamage', school: 'mysticism', name: 'Совершенствование: Модификатор урона', cost: 3, intensity: 1,
    target: 'self',
    desc: 'Модификатор урона мистика растёт на одну ступень (например, +1d4 → +1d6). Держится, пока талант не снят.',
  },
  mysticSpeed: {
    id: 'mysticSpeed', school: 'mysticism', name: 'Совершенствование: Скорость движения', cost: 3, intensity: 1,
    target: 'self',
    desc: '+2 метра к скорости движения. Держится, пока талант не снят.',
  },
  mysticArrows: {
    id: 'mysticArrows', school: 'mysticism', name: 'Отсечение стрел', cost: 2, intensity: 1,
    target: 'self',
    desc: 'Мистик может парировать и отводить стрелы, дротики и метательные снаряды любым оружием и даже голыми руками.',
  },
  mysticPain: {
    id: 'mysticPain', school: 'mysticism', name: 'Контроль боли', cost: 2, intensity: 1,
    target: 'self',
    desc: 'Проверки Выносливости при получении травм и кровотечении считаются автоматическими успехами. Держится, пока талант не снят.',
  },
});

// ────────────────────────────── Колдовство ──────────────────────────────

export const SORCERY_SPELLS = Object.freeze({
  sorceryResistDamage: {
    id: 'sorceryResistDamage', school: 'sorcery', name: 'Сопротивление урону', target: 'selfOrAlly', resist: null,
    desc: 'AP во всех локациях = Интенсивности заклинания. Не складывается с носимой и природной бронёй: действует наибольшая защита. SIZ цели не выше 3 × Интенсивность.',
  },
  sorceryBoostDamage: {
    id: 'sorceryBoostDamage', school: 'sorcery', name: 'Усиление урона', target: 'selfOrAlly', resist: null,
    desc: 'Минимальный урон оружия получателя (без Модификатора урона) становится равен Интенсивности, если бросок костей ниже. Больше обычного урона заклинание не добавляет.',
  },
  sorceryBypassArmor: {
    id: 'sorceryBypassArmor', school: 'sorcery', name: 'Обход брони', target: 'selfOrAlly', resist: null,
    desc: 'Атаки получателя игнорируют число Очков брони, равное Интенсивности. Действует и против магической защиты («Сопротивление урону», «Щит»).',
  },
  sorceryAccelerate: {
    id: 'sorceryAccelerate', school: 'sorcery', name: 'Ускорение', target: 'selfOrAlly', resist: null,
    desc: 'Скорость движения получателя + Интенсивность метров. SIZ цели не выше 3 × Интенсивность.',
  },
  sorcerySlow: {
    id: 'sorcerySlow', school: 'sorcery', name: 'Замедление', target: 'enemy', resist: 'endurance',
    desc: 'Сопротивление Выносливости. Скорость движения цели − Интенсивность метров, но не ниже 1 метра. SIZ цели не выше 3 × Интенсивность.',
  },
});

const SPELL_CATALOGS = { folk: FOLK_SPELLS, theism: MIRACLES, mysticism: MYSTIC_TALENTS, sorcery: SORCERY_SPELLS };
export const SPELL_LISTS = Object.freeze(Object.fromEntries(SPELL_SCHOOLS.map((s) => [s.id, SPELL_CATALOGS[s.id]])));
export const ALL_SPELLS = Object.freeze({ ...FOLK_SPELLS, ...MIRACLES, ...MYSTIC_TALENTS, ...SORCERY_SPELLS });

/** Виды сил духов, которые умеет исполнять движок (_applySpiritAbility). */
export const SPIRIT_ABILITY_KINDS = Object.freeze(['strike', 'sap', 'fatigue', 'fear', 'blind', 'root', 'heal', 'bless']);

// ─────────────────────────────── Духи ───────────────────────────────

export const SPIRIT_TYPES = Object.freeze({
  ancestor: { id: 'ancestor', name: 'Духи предков', desc: 'Мудрые и воинственные души умерших. Чаще всего дружественны анимисту.' },
  bane: { id: 'bane', name: 'Духи погибели', desc: 'Воплощение губительных сил: пламени, пустоты, тлена. Враждебны всему живому.' },
  corruption: { id: 'corruption', name: 'Духи порчи', desc: 'Разлагают плоть и волю, высасывают силу.' },
  death: { id: 'death', name: 'Духи смерти', desc: 'Вестники конца, опасные противники в бою духов.' },
  elemental: { id: 'elemental', name: 'Духи стихий', desc: 'Огонь, вода, воздух и земля. Могут начинать бой духов только против природных противоположностей.' },
  fetch: { id: 'fetch', name: 'Духи-двойники', desc: 'Звериные двойники человека, усиливают своего носителя.' },
  guardian: { id: 'guardian', name: 'Духи-хранители', desc: 'Охраняют места и людей, даруют защиту.' },
  ghosts: { id: 'ghosts', name: 'Призраки', desc: 'Неупокоенные души, пугающие живых.' },
  healer: { id: 'healer', name: 'Духи-лекари', desc: 'Исцеляют раны и изгоняют хвори. Мирные по натуре.' },
  nature: { id: 'nature', name: 'Духи природы', desc: 'Духи рощ, зверей и растений. Усиливают и сковывают.' },
  predator: { id: 'predator', name: 'Хищные духи', desc: 'Воплощение охотничьего инстинкта. Враждебны.' },
  shapeshifter: { id: 'shapeshifter', name: 'Духи, меняющие облик', desc: 'Дарят носителю звериные черты; в движке представлены усилением, а не сменой анатомии.' },
  disease: { id: 'disease', name: 'Духи болезней', desc: 'Несут лихорадку и заразу.' },
  undead: { id: 'undead', name: 'Духи нежити', desc: 'Злобные остатки мёртвых тел, укрепляют слуг нежити.' },
  vengeful: { id: 'vengeful', name: 'Духи-мстители', desc: 'Кровавые тени убитых, ищущие расплаты.' },
});

function spirit(def) {
  const intensity = Math.max(1, Math.floor((def.pow - 1) / 6));
  return Object.freeze({
    ...def,
    intensity,
    mp: def.pow,
    ghostCombat: 50 + def.pow + def.cha,
    willpower: 50 + 2 * def.pow,
  });
}

export const SPIRITS = Object.freeze([
  // Предки (дружественные)
  spirit({ id: 'ancestor_warrior', type: 'ancestor', name: 'Воин-предок', pow: 10, ins: 10, cha: 10, hostile: false, ability: { kind: 'bless', styleMul: 1.5 }, desc: 'Боевой стиль носителя ×1.5. До конца сцены или пока дух не отпущен.' }),
  spirit({ id: 'ancestor_sage', type: 'ancestor', name: 'Мудрый предок', pow: 15, ins: 13, cha: 12, hostile: false, ability: { kind: 'bless', wardSpirits: 2 }, desc: 'Защищает носителя от враждебных духов Интенсивностью 2 и ниже.' }),
  // Погибель (враждебные)
  spirit({ id: 'bane_ember', type: 'bane', name: 'Тлеющий Пожиратель', pow: 10, ins: 8, cha: 9, hostile: true, ability: { kind: 'strike', formula: '1d4', resist: 'willpower', drainMp: 1, ignoreArmor: true }, desc: 'Удар 1d4 по Силе воли, игнорирует обычную броню; вытягивает 1 MP при уроне.' }),
  spirit({ id: 'bane_void', type: 'bane', name: 'Пустотный Пожиратель', pow: 15, ins: 10, cha: 10, hostile: true, ability: { kind: 'strike', formula: '1d6+1', resist: 'willpower', drainAp: 1, ignoreArmor: true }, desc: 'Удар 1d6+1 по Силе воли сквозь обычную броню; при уроне лишает 1 ОД.' }),
  // Порча (враждебные)
  spirit({ id: 'corruption_whisper', type: 'corruption', name: 'Гнилостный шёпот', pow: 10, ins: 9, cha: 8, hostile: true, ability: { kind: 'sap', resist: 'willpower', ap: 1, mp: 2 }, desc: 'Против Силы воли: вытягивает 1 ОД и до 2 MP.' }),
  spirit({ id: 'corruption_blight', type: 'corruption', name: 'Тлетворный дух', pow: 15, ins: 9, cha: 7, hostile: true, ability: { kind: 'strike', formula: '1d4', resist: 'endurance', bleed: true, ignoreArmor: true }, desc: 'Удар 1d4 по Выносливости сквозь обычную броню; при уроне вызывает кровотечение.' }),
  // Смерть (враждебные)
  spirit({ id: 'death_reaper', type: 'death', name: 'Тихий Жнец', pow: 11, ins: 10, cha: 8, hostile: true, ability: { kind: 'strike', formula: '1d6', resist: 'willpower', ignoreArmor: true }, desc: 'Удар 1d6 по Силе воли сквозь обычную броню.' }),
  spirit({ id: 'death_banshee', type: 'death', name: 'Плачущая Коса', pow: 16, ins: 11, cha: 10, hostile: true, ability: { kind: 'strike', formula: '1d8+1', resist: 'willpower', fatigue: 1, ignoreArmor: true }, desc: 'Удар 1d8+1 по Силе воли сквозь броню и 1 уровень усталости при уроне.' }),
  // Стихии (нейтральные, боеспособные)
  spirit({ id: 'elemental_salamander', type: 'elemental', name: 'Саламандра', pow: 10, ins: 8, cha: 9, hostile: true, ability: { kind: 'strike', formula: '1d6', resist: 'evade', ignoreArmor: true, element: 'fire' }, desc: 'Огненный удар 1d6; цель уклоняется (1 ОД) или получает урон сквозь обычную броню.' }),
  spirit({ id: 'elemental_undine', type: 'elemental', name: 'Ундина', pow: 15, ins: 10, cha: 11, hostile: true, ability: { kind: 'strike', formula: '1d6+2', resist: 'endurance', root: 2, ignoreArmor: true }, desc: 'Водяной удар 1d6+2 по Выносливости; при уроне цель не может двигаться 2 своих хода.' }),
  // Двойники (дружественные)
  spirit({ id: 'fetch_wolf', type: 'fetch', name: 'Волчий Двойник', pow: 11, ins: 9, cha: 10, hostile: false, ability: { kind: 'bless', speed: 2 }, desc: '+2 м к скорости движения носителя.' }),
  spirit({ id: 'fetch_serpent', type: 'fetch', name: 'Змеиный Двойник', pow: 16, ins: 10, cha: 11, hostile: false, ability: { kind: 'bless', evadeMul: 1.5 }, desc: 'Навык Уклонения носителя ×1.5.' }),
  // Хранители (дружественные)
  spirit({ id: 'guardian_stone', type: 'guardian', name: 'Каменный Страж', pow: 10, ins: 7, cha: 8, hostile: false, ability: { kind: 'bless', armor: 2 }, desc: 'Магическая броня 2 AP во всех локациях (не складывается с обычной).' }),
  spirit({ id: 'guardian_silver', type: 'guardian', name: 'Серебряный Страж', pow: 15, ins: 9, cha: 10, hostile: false, ability: { kind: 'bless', armor: 3, wardSpirits: 2 }, desc: 'Магическая броня 3 AP во всех локациях и защита от духов Интенсивностью до 2.' }),
  // Призраки (враждебные)
  spirit({ id: 'ghost_lady', type: 'ghosts', name: 'Бледная Леди', pow: 10, ins: 10, cha: 12, hostile: true, ability: { kind: 'fear', resist: 'willpower', turns: 1 }, desc: 'Против Силы воли: страх, цель не может атаковать и стрелять свой следующий ход.' }),
  spirit({ id: 'ghost_moaning', type: 'ghosts', name: 'Стонущий Призрак', pow: 15, ins: 11, cha: 11, hostile: true, ability: { kind: 'blind', resist: 'willpower', turns: 2 }, desc: 'Против Силы воли: слепота на 2 хода цели (−3 к навыкам, −4 к дистанционным).' }),
  // Лекари (дружественные)
  spirit({ id: 'healer_herb', type: 'healer', name: 'Травяная Мать', pow: 10, ins: 10, cha: 10, hostile: false, ability: { kind: 'heal', formula: '1d6' }, desc: 'Лечит самую повреждённую локацию на 1d6 ОЗ.' }),
  spirit({ id: 'healer_light', type: 'healer', name: 'Светлый Спаситель', pow: 15, ins: 11, cha: 12, hostile: false, ability: { kind: 'heal', formula: '2d6+2', stabilize: true }, desc: 'Лечит самую повреждённую локацию на 2d6+2 ОЗ и останавливает кровотечение и умирание.' }),
  // Природа (дружественные)
  spirit({ id: 'nature_grove', type: 'nature', name: 'Дух Рощи', pow: 10, ins: 9, cha: 9, hostile: true, ability: { kind: 'root', resist: 'endurance', turns: 2 }, desc: 'Против Выносливости: корни удерживают цель 2 её хода (нельзя двигаться и менять дистанцию).' }),
  spirit({ id: 'nature_stag', type: 'nature', name: 'Дух Оленя', pow: 15, ins: 9, cha: 10, hostile: false, ability: { kind: 'bless', speed: 3 }, desc: '+3 м к скорости движения носителя.' }),
  // Хищные (враждебные)
  spirit({ id: 'predator_lynx', type: 'predator', name: 'Тень Рыси', pow: 10, ins: 10, cha: 8, hostile: false, ability: { kind: 'bless', styleMul: 1.5, evadeMul: 1.5 }, desc: 'Боевой стиль и Уклонение носителя ×1.5.' }),
  spirit({ id: 'predator_wolf', type: 'predator', name: 'Кровавый Волк', pow: 15, ins: 11, cha: 9, hostile: true, ability: { kind: 'strike', formula: '1d6+2', resist: 'evade', bleed: true, ignoreArmor: true }, desc: 'Удар 1d6+2; цель уклоняется (1 ОД) или получает урон сквозь броню и кровотечение.' }),
  // Меняющие облик (дружественные)
  spirit({ id: 'shifter_wolf', type: 'shapeshifter', name: 'Волчья Шкура', pow: 10, ins: 9, cha: 9, hostile: false, ability: { kind: 'bless', dmSteps: 1, speed: 2 }, desc: 'Звериные черты: Модификатор урона на ступень выше и +2 м скорости.' }),
  spirit({ id: 'shifter_bear', type: 'shapeshifter', name: 'Медвежья Шкура', pow: 15, ins: 9, cha: 9, hostile: false, ability: { kind: 'bless', dmSteps: 1, armor: 2, speed: 2 }, desc: 'Мощь медведя: Модификатор урона на ступень выше, магическая броня 2 AP и +2 м скорости.' }),
  // Болезни (враждебные)
  spirit({ id: 'disease_fever', type: 'disease', name: 'Дух Лихорадки', pow: 10, ins: 8, cha: 7, hostile: true, ability: { kind: 'fatigue', resist: 'endurance', levels: 1 }, desc: 'Против Выносливости: +1 уровень усталости.' }),
  spirit({ id: 'disease_plague', type: 'disease', name: 'Чёрная Чума', pow: 15, ins: 9, cha: 8, hostile: true, ability: { kind: 'strike', formula: '1d4', resist: 'endurance', fatigue: 1, ignoreArmor: true }, desc: 'Удар 1d4 по Выносливости сквозь обычную броню и +1 уровень усталости при уроне.' }),
  // Нежить (враждебные, но могут усиливать нежить)
  spirit({ id: 'undead_bone', type: 'undead', name: 'Костяной Слуга', pow: 10, ins: 8, cha: 7, hostile: false, ability: { kind: 'bless', armor: 2, dmSteps: 1 }, desc: 'Укрепляет слугу нежити: магическая броня 2 AP и Модификатор урона на ступень выше.' }),
  spirit({ id: 'undead_gorge', type: 'undead', name: 'Пожиратель Плоти', pow: 15, ins: 9, cha: 8, hostile: true, ability: { kind: 'strike', formula: '1d6', resist: 'evade', bleed: true, ignoreArmor: true, healSelf: true }, desc: 'Удар 1d6; цель уклоняется (1 ОД) или получает урон и кровотечение; анимист лечится на половину нанесённого.' }),
  // Мстители (враждебные)
  spirit({ id: 'vengeful_weeper', type: 'vengeful', name: 'Плачущий Мститель', pow: 11, ins: 11, cha: 10, hostile: true, ability: { kind: 'strike', formula: '1d6', resist: 'evade', ignoreArmor: true }, desc: 'Удар 1d6; цель уклоняется (1 ОД) или получает урон сквозь обычную броню.' }),
  spirit({ id: 'vengeful_shadow', type: 'vengeful', name: 'Кровавая Тень', pow: 16, ins: 12, cha: 10, hostile: true, ability: { kind: 'strike', formula: '1d8+2', resist: 'willpower', bleed: true, ignoreArmor: true }, desc: 'Удар 1d8+2 по Силе воли сквозь обычную броню; при уроне вызывает кровотечение.' }),
]);

export const SPIRITS_BY_TYPE = Object.freeze(
  Object.fromEntries(Object.keys(SPIRIT_TYPES).map((type) => [type, SPIRITS.filter((s) => s.type === type)])),
);

export function getSpell(school, id) {
  return SPELL_LISTS[school]?.[id] ?? null;
}

export function getSpirit(id) {
  return SPIRITS.find((s) => s.id === id) ?? null;
}

export function spiritIntensity(pow) {
  return Math.max(1, Math.floor((Math.max(1, Number(pow) || 1) - 1) / 6));
}

export function spiritByName(id) {
  return getSpirit(id)?.name ?? id;
}

/** Предел POW связываемого духа: 3 × критический диапазон навыка Связывания. */
export function bindingLimit(bindingSkill) {
  const skill = Math.max(0, Number(bindingSkill) || 0);
  return 3 * Math.max(0, Math.ceil(skill / 10));
}

export function defaultMagicState() {
  const skills = {};
  for (const s of MAGIC_SKILLS) skills[s.id] = 0;
  const spells = {};
  for (const school of SPELL_SCHOOLS) spells[school.id] = [];
  spells.spirits = [];
  return {
    skills,
    theismRank: 'lay',
    spells,
    effects: [],
  };
}

/** Приводит магические данные актора к полной форме (для старых сохранений и шаблонов). */
export function normalizeMagic(actor) {
  const m = actor.magic ?? (actor.magic = defaultMagicState());
  const base = defaultMagicState();
  m.skills = { ...base.skills, ...(m.skills || {}) };
  for (const k of Object.keys(m.skills)) m.skills[k] = Math.max(0, Number(m.skills[k]) || 0);
  m.spells = { ...base.spells, ...(m.spells || {}) };
  for (const k of Object.keys(base.spells)) {
    if (!Array.isArray(m.spells[k])) m.spells[k] = [];
  }
  if (!THEISM_RANKS.some((r) => r.id === m.theismRank)) m.theismRank = 'lay';
  if (!Array.isArray(m.effects)) m.effects = [];
  if (!actor.mp || typeof actor.mp !== 'object') {
    const max = Math.max(0, Number(actor.stats?.pow) || 0);
    actor.mp = { current: max, max };
  }
  actor.mp.max = Math.max(0, Number(actor.mp.max) || 0);
  actor.mp.current = Math.max(0, Math.min(actor.mp.max, Number(actor.mp.current) || 0));
  if (!m.devotionReserve || typeof m.devotionReserve !== 'object') m.devotionReserve = { current: 0, max: 0 };
  return m;
}

/** Максимальный резерв преданности по рангу в культе. */
export function devotionReserveMax(pow, rankId) {
  const rank = THEISM_RANKS.find((r) => r.id === rankId);
  return Math.floor((Number(pow) || 0) * (rank?.reserve ?? 0));
}
