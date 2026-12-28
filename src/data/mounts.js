// Скакуны для конного боя. Компактные производные стат-блоки: движение, SIZ для Отбрасывания,
// ОЗ, броня и природные атаки. В предоставленном переводе правил отдельных стат-блоков лошадей нет,
// поэтому значения подобраны как игровые (их можно менять в редакторе бойца).

export const MOUNTS = Object.freeze({
  warhorse: {
    id: 'warhorse',
    name: 'Боевой конь',
    move: 12,
    str: 22,
    siz: 22,
    dex: 11,
    con: 14,
    hp: 19,
    ap: 2,
    attacks: [
      { uid: 'hoof', name: 'Удар копытом', damage: '1d6+2', size: 2, reach: 1, effects: ['push'] },
      { uid: 'bite', name: 'Укус коня', damage: '1d4+1', size: 1, reach: 0, effects: [] },
    ],
    description: 'Тяжёлый боевой конь: скорость 12 м, SIZ 22, 19 ОЗ, природная броня 2 AP (голова и корпус). Может бить копытом (1d6+2, Толчок) и кусать.',
  },
  rounsey: {
    id: 'rounsey',
    name: 'Рысистый конь',
    move: 14,
    str: 18,
    siz: 18,
    dex: 13,
    con: 12,
    hp: 16,
    ap: 1,
    attacks: [
      { uid: 'hoof', name: 'Удар копытом', damage: '1d4+1', size: 1, reach: 1, effects: [] },
    ],
    description: 'Быстрый и выносливый дорожный конь: скорость 14 м, SIZ 18, 16 ОЗ, броня 1 AP. Хорош для разгона и ухода из боя.',
  },
});

export function getMount(id) {
  return MOUNTS[id] ?? null;
}
