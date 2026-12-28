// Локации попадания. Диапазоны d20 соответствуют таблицам правил для людей и существ.

export const ANATOMY = Object.freeze({
  human: {
    locations: [
      { key: 'rLeg', name: 'Правая нога', short: 'ПН', type: 'limb', vital: false, range: [1, 3] },
      { key: 'lLeg', name: 'Левая нога', short: 'ЛН', type: 'limb', vital: false, range: [4, 6] },
      { key: 'abdomen', name: 'Живот', short: 'Жив', type: 'vital', vital: true, range: [7, 9] },
      { key: 'chest', name: 'Грудь', short: 'Гру', type: 'vital', vital: true, range: [10, 12] },
      { key: 'rArm', name: 'Правая рука', short: 'ПР', type: 'limb', vital: false, range: [13, 15] },
      { key: 'lArm', name: 'Левая рука', short: 'ЛР', type: 'limb', vital: false, range: [16, 18] },
      { key: 'head', name: 'Голова', short: 'Гол', type: 'vital', vital: true, range: [19, 20] },
    ],
  },
  wolf: {
    locations: [
      { key: 'rLeg', name: 'Правая задняя нога', short: 'ПЗН', type: 'limb', vital: false, range: [1, 2] },
      { key: 'lLeg', name: 'Левая задняя нога', short: 'ЛЗН', type: 'limb', vital: false, range: [3, 4] },
      { key: 'rear', name: 'Задняя часть корпуса', short: 'Зад', type: 'torso', vital: false, range: [5, 7] },
      { key: 'front', name: 'Передняя часть корпуса', short: 'Пер', type: 'torso', vital: false, range: [8, 10] },
      { key: 'rFore', name: 'Правая передняя нога', short: 'ППН', type: 'limb', vital: false, range: [11, 13] },
      { key: 'lFore', name: 'Левая передняя нога', short: 'ЛПН', type: 'limb', vital: false, range: [14, 16] },
      { key: 'head', name: 'Голова', short: 'Гол', type: 'vital', vital: true, range: [17, 20] },
    ],
  },
  bear: {
    locations: [
      { key: 'rLeg', name: 'Правая задняя нога', short: 'ПЗН', type: 'limb', vital: false, range: [1, 3] },
      { key: 'lLeg', name: 'Левая задняя нога', short: 'ЛЗН', type: 'limb', vital: false, range: [4, 6] },
      { key: 'rear', name: 'Задняя часть корпуса', short: 'Зад', type: 'torso', vital: false, range: [7, 9] },
      { key: 'front', name: 'Передняя часть корпуса', short: 'Пер', type: 'torso', vital: false, range: [10, 12] },
      { key: 'rFore', name: 'Правая передняя нога', short: 'ППН', type: 'limb', vital: false, range: [13, 15] },
      { key: 'lFore', name: 'Левая передняя нога', short: 'ЛПН', type: 'limb', vital: false, range: [16, 18] },
      { key: 'head', name: 'Голова', short: 'Гол', type: 'vital', vital: true, range: [19, 20] },
    ],
  },
  centaur: {
    locations: [
      { key: 'rLeg', name: 'Правая задняя нога', short: 'ПЗН', type: 'limb', vital: false, range: [1, 3] },
      { key: 'lLeg', name: 'Левая задняя нога', short: 'ЛЗН', type: 'limb', vital: false, range: [4, 6] },
      { key: 'rear', name: 'Задняя часть корпуса', short: 'Зад', type: 'limb', vital: false, range: [7, 8] },
      { key: 'front', name: 'Передняя часть корпуса', short: 'Пер', type: 'limb', vital: false, range: [9, 10] },
      { key: 'rFore', name: 'Правая передняя нога', short: 'ППН', type: 'limb', vital: false, range: [11, 12] },
      { key: 'lFore', name: 'Левая передняя нога', short: 'ЛПН', type: 'limb', vital: false, range: [13, 14] },
      { key: 'chest', name: 'Грудь', short: 'Гру', type: 'vital', vital: true, range: [15, 16] },
      { key: 'rArm', name: 'Правая рука', short: 'ПР', type: 'limb', vital: false, range: [17, 17] },
      { key: 'lArm', name: 'Левая рука', short: 'ЛР', type: 'limb', vital: false, range: [18, 18] },
      { key: 'head', name: 'Голова', short: 'Гол', type: 'vital', vital: true, range: [19, 20] },
    ],
  },
});

// У кентавра нет отдельной локации «живот»: задняя и передняя части корпуса — это конское тело.
export const HUMAN_LOCATION_ORDER = ['rLeg', 'lLeg', 'abdomen', 'chest', 'rArm', 'lArm', 'head'];
