import {
  TIER,
  actionPoints,
  applyParryReduction,
  armorInitiativePenalty,
  checkSkill,
  chebyshev,
  clamp,
  damageModifier,
  d3,
  differential,
  encumbranceLevel,
  fatigueGrade,
  fatigueInfo,
  gradeLabel,
  halveDamage,
  healingRate,
  hitLocationFromRoll,
  initiativeBonus,
  initiativeBonus as calcInitiativeBonus,
  isOut,
  locationByKey,
  luckPoints,
  opposedCheck,
  opposedWinner,
  rangeBand,
  rangeGrade,
  rollD100,
  rollDie,
  rollFormula,
  sizeLabel,
  sizeParryFactor,
  shiftDamageModifier,
  walkSpeed,
  woundLabel,
  woundLevel,
} from './rules.js';
import { parseFormula } from './dice.js';
import { MAGIC_DERIVED_MODIFIERS } from './magic/derived.js';
import { getSpellExtension, isSpellExtension } from './magic/registry.js';
import './magic/extensions.js';
import { getEffectExtension, getEffectExtensions } from './combat/effects.js';
import { STATE_VERSION, CONDITION_DEFAULTS, prepareSavedState } from './state.js';
import { getMap, getScenario, controllerById, spawnCells } from '../data/scenarios.js';
import { makeCombatant } from '../data/roster.js';
import { WEAPONS, isEdgedMeleeWeapon, makeUnarmedWeapon } from '../data/weapons.js';
import { getMount } from '../data/mounts.js';
import {
  ALL_SPELLS,
  FOLK_SPELLS,
  MIRACLES,
  MYSTIC_TALENTS,
  SORCERY_SPELLS,
  SPELL_LISTS,
  SPIRITS,
  SPIRIT_TYPES,
  THEISM_RANKS,
  MIRACLE_RANK_COST,
  SPELL_SCHOOLS,
  bindingLimit,
  defaultMagicState,
  devotionReserveMax,
  getSpell,
  getSpirit,
  normalizeMagic,
  spiritIntensity,
} from '../data/magic.js';
import {
  ACTOR_RADIUS,
  MAP_MARGIN,
  REACH_CATEGORY_NAMES,
  REACH_RADIUS,
  angleBetween,
  collidesWithObstacle,
  distance as geoDistance,
  insideBounds,
  obstaclesFromBlocked,
  distancePointToObstacle,
  pointInObstacle,
  segmentIntersectsObstacle,
  pointOnRay,
  pointSegmentProjection,
  reachRadius,
  roundPos,
  segmentCircleIntersects,
  slideDisplacement,
  straightPathBlocked,
} from './geometry.js';
import { buildMoveField, pathFromField, reachableOutline, outlineToPathData } from './navigation.js';
import { visibilityPolygon, polygonPathData } from './visibility.js';

const LOCATION_LEG_RE = /(rLeg|lLeg|rFore|lFore)$/;
const MAX_LOG = 400;

export const EFFECT_DESCRIPTIONS = Object.freeze({
  killSilently:
    'Только при первой атаке по застигнутой врасплох цели, оружием размера Маленький и стилем с чертой «Убийство». Цель не может поднять тревогу до конца раунда; при серьёзном или тяжёлом ранении её проверка Выносливости автоматически проваливается.',
  diveCover:
    'Только для дистанционной атаки и только если стрелок стоит вплотную к укрытию. Сразу после выстрела он снова оказывается в укрытии, не дожидаясь своего следующего хода.',
  bypassCover:
    'Только для огнестрельного или осадного оружия. Выстрел обходит укрытие цели: укрытие не поглощает урон.',
  toppleEnemy:
    'Только для осадного или огнестрельного оружия. Если удар нанёс хотя бы лёгкую рану, цель проходит встречную проверку Выносливости против броска атаки; при провале она в шоке, недееспособна и не может продолжать бой, пока её не приведёт в чувство Первая помощь, магия или время.',
  substituteTarget:
    'Только при критическом провале атакующего. Защищающийся отклоняет удар в постороннего в досягаемости атакующего (для дистанционной атаки — на линии огня); новая жертва получает удар автоматически и без спецэффектов.',
  prepareCounter:
    'Защитник заранее выбирает спецэффект противника и свой контрманёвр (выбить оружие или опрокинуть). Когда противник попытается применить выбранный эффект, тот будет сорван, а контрманёвр сработает автоматически.',
  maxDamage:
    'Только при критическом успехе. Одна кость урона оружия заменяется максимальным значением. Эффект складывается: можно усилить несколько костей, потратив на каждую отдельный спецэффект. Модификатор урона бросается как обычно.',
  bypassParry:
    'Только при критическом успехе. Атакующий полностью обходит успешное парирование: защита не снижает урон.',
  bypassArmor:
    'Только при критическом успехе. Удар находит брешь в броне и игнорирует её Очки брони в локации попадания.',
  chooseLocation:
    'Атакующий сам выбирает локацию попадания. В ближнем бою доступно всегда; из дистанционного оружия — только при критическом успехе на близкой дистанции.',
  impale:
    'Колющее оружие входит глубоко. Урон оружия бросается дважды, выбирается лучший результат. Если удар пробивает броню, оружие вонзается в рану и не может использоваться, пока его не извлекут.',
  bleed:
    'При ранении цель делает встречный бросок Выносливости против исходного броска атаки. При провале она начинает кровоточить: в начале каждого раунда получает уровень усталости. Первая помощь останавливает кровь.',
  stun:
    'При ранении цель делает встречный бросок Выносливости. При провале локация оглушается на число ходов, равное нанесённому урону: торс и голова не дают атаковать, рука перестаёт работать, нога не даёт двигаться.',
  sunder:
    'Удар наносится по броне локации. Избыток урона сверх Очков брони снижает её AP; когда защита падает до нуля, оставшийся урон проходит в Очки здоровья.',
  damageWeapon:
    'Атакующий намеренно бьёт по парирующему оружию или щиту. Урон применяется к Очкам здоровья предмета, а не владельца. При поломке предмет становится бесполезен.',
  disarm:
    'Противник делает встречный бросок Боевого стиля против исходного броска. При провале оружие выбито. Чем крупнее оружие обезоруживающего, тем труднее сопротивление. Работает только на цели с STR не выше удвоенной STR персонажа.',
  push:
    'Щит отталкивает цель на 1 метр за каждые 2 очка урона, дробящее оружие — за каждые 3. Работает на целях с SIZ не выше удвоенного SIZ атакующего. Упёршийся в препятствие делает трудную проверку Атлетики, иначе падает.',
  press:
    'Атакующий давит на защищающегося. В свой следующий ход цель не может атаковать — только защищаться, готовить оружие или отступать.',
  surrender:
    'Требует беспомощного или невыгодно расположенного противника (лежит, тяжело ранен, обезоружен). Цель делает встречный бросок Силы воли против исходного броска. При провале она сдаётся, и урон не наносится.',
  forceFail:
    'Только если противник критически провалился. Можно объединить с другим эффектом, требующим встречного броска: противник автоматически проваливает эту проверку.',
  randomInjury:
    'Только если атакующий критически провалился. Защищающийся отводит его оружие, и тот наносит себе урон по случайной локации.',
  standUp: 'Защищающийся пользуется мгновенной брешью и встаёт на ноги.',
  blind:
    'Только при критическом успехе защищающегося. Атакующий делает встречный бросок Уклонения или Боевого стиля (если парировал щитом). При провале он ослеплён на 1d3 хода.',
  enhancedParry:
    'Только при критическом успехе защищающегося. Парирование полностью отражает урон независимо от разницы размеров оружия.',
  grabWeapon:
    'Только при критическом успехе атаки или защиты. Оружие или щит противника зажимается телом или позицией. Пока владелец не вырвет его действием «Вырваться», предмет нельзя использовать.',
  trip:
    'Противник делает встречный бросок Грубой силы, Уклонения или Акробатики против исходного броска. При провале он падает ничком. Четвероногие могут использовать Атлетику на ступень легче.',
  scar:
    'Удар оставляет памятный шрам. Если удар ранил цель, шрам фиксируется на поражённой локации; защитный вариант оставляет шрам на самом атакующем.',
  riposte:
    'Атакующий оружием размера Маленький (например, кинжалом) готовит добивающую атаку. В следующий ход цели он проводит её прежде, чем та успеет действовать: цель может только защититься реакцией (1 ОД) или принять удар, после чего её ход заканчивается.',
  overextend:
    'Защищающийся отступает в неудобный момент, заставляя атакующего перерастянуться. В свой следующий ход тот не может атаковать.',
  closeDistance:
    'Боец автоматически сокращает дистанцию до выгодной более короткому оружию: теперь длинное оружие противника стеснено. Доступно, когда разница в досягаемости не меньше двух ступеней и бойцы ещё не вплотную.',
  openDistance:
    'Боец автоматически отходит на дистанцию, выгодную более длинному оружию, разрывая тесное соприкосновение.',
  withdraw:
    'Защищающийся автоматически отходит вне досягаемости этого противника, разрывая с ним соприкосновение.',
  brace:
    'Защищающийся упирается против силы атаки и полностью избегает Отбрасывания от полученного урона.',
  grab:
    'Свободной рукой или хватающей конечностью боец удерживает противника. Захваченный не может менять дистанцию и выходить из боя, пока не вырвется встречным броском Грубой силы. Захват головы или торса налагает на все проверки жертвы одну ступень сложности.',
  flurry:
    'Атаковавший без оружия немедленно наносит дополнительный удар другой конечностью. Дополнительная атака стоит 1 ОД и не ждёт следующего хода.',
  takeWeapon:
    'Боец без оружия вырывает оружие противника. Противник должен пройти встречный бросок Боевого стиля; размер оружия не важен. При успехе оружие переходит к персонажу. Работает на целях с STR не выше удвоенной STR персонажа.',
  slipFree:
    'Только при критическом успехе защиты. Боец автоматически выскальзывает из Захвата, Опутывания или Захвата оружия.',
  pinDown:
    'Только при дистанционной атаке. Цель проходит встречный бросок Силы воли против исходного броска атаки; при провале не может стрелять в ответ до конца своего следующего хода. Срабатывает, даже если урон не прошёл.',
  throughAndThrough:
    'Только при критическом успехе дистанционной атаки. Если снаряд пробил броню первой цели, он может поразить второго противника позади неё: тот получает половину прошедшего урона с учётом своей брони, без спецэффектов.',
  rapidReload:
    'После выстрела следующая перезарядка этого оружия требует на одно действие меньше. Эффект складывается, но не может сократить перезарядку менее чем до одного действия.',
  aimedShot:
    'Стрелок смещает точку попадания на соседнюю, более уязвимую область тела: конечность — к корпусу, живот — к груди, грудь — к голове.',
  weaponMalfunction:
    'Только если стрелок критически провалил атаку. Оружие отказывает и становится бесполезным до ремонта вне боя.',
});

export class BattleError extends Error {}

function deepClone(obj) {
  return structuredClone(obj);
}

function actorInitiativeSort(a, b) {
  return b.initiative - a.initiative || b.stats.dex - a.stats.dex || String(a.uid).localeCompare(String(b.uid));
}

function meleeDie(weapon) {
  return Math.max(0, parseFormula(weapon.damage).filter((t) => t.sides && t.sign > 0).reduce((s, t) => s + t.count, 0));
}

function positiveDiceCount(formula) {
  try {
    return Math.max(0, parseFormula(formula).filter((t) => t.sides && t.sign > 0).reduce((s, t) => s + t.count, 0));
  } catch {
    return 0;
  }
}

function logToneForTier(tier) {
  if (tier === 'crit') return 'gold';
  if (tier === 'fumble') return 'blood';
  if (tier === 'fail') return 'muted';
  return 'steel';
}

function tierSummary(check) {
  if (check.auto) return 'автопровал';
  return `${check.tierLabel} · ${check.roll} против ${check.skill}%${check.groupLabel && check.groupLabel !== 'Стандартно' ? ` (${check.groupLabel})` : ''}`;
}

export class Battle {
  constructor(state, rng = Math.random) {
    this.state = state;
    this.rng = rng;
    this._obstacleCache = { map: null, list: null };
  }

  // ─────────────────────────── создание и состояние ───────────────────────────

  static fromActors(meta, actors, rng = Math.random) {
    const state = {
      version: STATE_VERSION,
      mode: meta.mode ?? 'scenario',
      scenarioId: meta.scenarioId ?? null,
      title: meta.title ?? 'Схватка',
      subtitle: meta.subtitle ?? '',
      description: meta.description ?? '',
      goal: meta.goal ?? '',
      objectiveSide: meta.objectiveSide ?? 'blue',
      mapId: meta.mapId ?? 'stones',
      round: 0,
      cycle: 0,
      actors,
      order: [],
      activeActor: null,
      actedThisCycle: {},
      started: false,
      finished: false,
      winner: null,
      log: [],
      logSeq: 0,
      exchangeSeq: 0,
      pendingExchange: null,
      flurry: null,
      pendingRiposte: null,
      riposteSeq: 0,
      stats: {
        attacks: 0,
        hits: 0,
        crits: 0,
        fumbles: 0,
        wounds: 0,
        heavyWounds: 0,
        kills: 0,
        effects: 0,
        damageDealt: 0,
        surrenders: 0,
        roundsPlayed: 0,
      },
      tutorial: Boolean(meta.tutorial),
      createdAt: Date.now(),
    };
    const battle = new Battle(state, rng);
    battle._startBattle();
    return battle;
  }

  exportState() {
    return deepClone(this.state);
  }

  restore(state) {
    this.state = deepClone(state);
  }

  get map() {
    return getMap(this.state.mapId);
  }

  actor(uid) {
    return this.state.actors.find((a) => a.uid === uid) ?? null;
  }

  getActive() {
    return this.state.activeActor ? this.actor(this.state.activeActor) : null;
  }

  getOrder() {
    return this.state.order.map((uid) => this.actor(uid)).filter(Boolean);
  }

  enemiesOf(actor) {
    return this.state.actors.filter((a) => a.side !== actor.side);
  }

  alliesOf(actor) {
    return this.state.actors.filter((a) => a.side === actor.side);
  }

  enemiesInFight(actor) {
    return this.enemiesOf(actor).filter((a) => !isOut(a));
  }

  controllerName(controllerId) {
    const a = this.state.actors.find((x) => x.controller === controllerId);
    return a?.controllerName || controllerById(controllerId).name;
  }

  // ─────────────────────────── журнал ───────────────────────────

  _log(entry) {
    this.state.logSeq += 1;
    const item = {
      id: this.state.logSeq,
      round: this.state.round,
      cycle: this.state.cycle,
      type: 'info',
      title: '',
      text: '',
      tone: 'neutral',
      rolls: null,
      ...entry,
    };
    this.state.log.push(item);
    if (this.state.log.length > MAX_LOG) this.state.log.splice(0, this.state.log.length - MAX_LOG);
    return item;
  }

  // ─────────────────────────── запуск и раунды ───────────────────────────

  _startBattle() {
    const s = this.state;
    s.round = 1;
    s.cycle = 1;
    s.log = [];
    s.logSeq = 0;
    s.finished = false;
    s.winner = null;
    s.activeActor = null;
    s.stats = {
      attacks: 0, hits: 0, crits: 0, fumbles: 0, wounds: 0, heavyWounds: 0, kills: 0, effects: 0, damageDealt: 0, surrenders: 0, roundsPlayed: 0,
    };
    for (const actor of s.actors) {
      actor.initiative = rollDie(10, this.rng) + actor.initiativeBonus;
      actor.actedThisCycle = false;
      actor.delaying = false;
      actor.damageDealt = 0;
      actor.damageTaken = 0;
      actor.ap.current = actor.apBase;
      actor.ap.max = actor.apBase;
    }
    s.order = s.actors
      .slice()
      .sort(actorInitiativeSort)
      .map((a) => a.uid);
    this._log({
      type: 'system',
      tone: 'gold',
      title: 'Бой начинается',
      text: s.subtitle ? `${s.title} · ${s.subtitle}` : s.title,
      rolls: this.getOrder().map((a) => ({
        who: a.name,
        side: a.side,
        label: 'инициатива',
        roll: a.initiative - a.initiativeBonus,
        bonus: a.initiativeBonus,
        total: a.initiative,
      })),
    });
    this._beginRound(true);
  }

  _beginRound(initial = false) {
    const s = this.state;
    if (s.finished) return;
    if (initial) s.round = 1;
    else s.round += 1;
    s.cycle = 1;
    s.stats.roundsPlayed = s.round;
    s.actedThisCycle = {};
    s.flurry = null;
    this._cleanupRestraints();
    for (const actor of s.actors) {
      actor.actedThisCycle = false;
      actor.delaying = false;
      actor.conditions.outmaneuveredBy = null;
      actor.conditions.outmaneuveredRound = 0;
      actor.conditions.surprised = false;
      actor.conditions.surpriseUsed = false;
      actor.conditions.noOffenseRound = 0;
      if (actor.magic?.effects?.length) {
        const keep = [];
        for (const eff of actor.magic.effects) {
          if (eff.expiresRound && s.round > eff.expiresRound) {
            this._undoMagicEffect(actor, eff);
            this._log({ type: 'magic', tone: 'muted', actorId: actor.uid, title: `Магия истекла: ${eff.name}`, text: `Срок действия «${eff.name}» на ${actor.name} закончился.` });
          } else keep.push(eff);
        }
        actor.magic.effects = keep;
        this._recomputeMagicDerived(actor);
      }
      if (actor.conditions.shock && actor.conditions.shockUntilRound && s.round >= actor.conditions.shockUntilRound) {
        actor.conditions.shock = false;
        actor.conditions.shockUntilRound = null;
        const stillIncap = actor.conditions.incapFromWound || actor.conditions.dying || actor.conditions.dead;
        if (!stillIncap) actor.conditions.incapacitated = false;
        this._log({ type: 'turn', tone: 'gold', actorId: actor.uid, title: `Шок прошёл: ${actor.name}`, text: 'Временная недееспособность от «Свалить врага» закончилась.' });
      }
      if (actor.guard && !isOut(actor)) {
        const guardWeapon = actor.weapons.find((w) => w.uid === actor.guard.weaponUid);
        if (!guardWeapon || this.weaponUnavailable(actor, guardWeapon, { ignoreGuard: true })) actor.guard = null;
      }
      // Кровопотеря в начале раунда.
      if (actor.conditions.bleeding && !actor.flags.undead && !actor.conditions.dead) {
        this._addFatigue(actor, 1, false);
        const info = fatigueInfo(actor.fatigue);
        this._log({
          type: 'wound',
          tone: 'blood',
          actorId: actor.uid,
          title: `Кровотечение: ${actor.name}`,
          text: `Начало раунда: +1 уровень усталости → «${info.name}».${actor.fatigue >= 7 ? ' Боец теряет способность действовать.' : ''}`,
        });
      }
      // Отсчёт смертельных ран.
      if (actor.conditions.dying && !actor.conditions.dead) {
        const d = actor.conditions.dying;
        if (!initial || s.round > 1) {
          if (d.woundRound < s.round) {
            d.roundsLeft -= 1;
            if (d.roundsLeft <= 0 && !actor.conditions.dead) {
              actor.conditions.dead = true;
              actor.conditions.dying = null;
              actor.conditions.incapacitated = true;
              s.stats.kills += 1;
              this._log({
                type: 'wound',
                tone: 'blood',
                actorId: actor.uid,
                title: `${actor.name} погибает от раны`,
                text: d.kind === 'vital'
                  ? 'Кровопотеря и шок оказались сильнее организма.'
                  : 'Необработанное тяжёлое ранение открыло кровотечение — время вышло.',
              });
            }
          }
        }
      }
    }
    if (this._evaluateVictory()) return;
    for (const actor of s.actors) {
      if (isOut(actor)) {
        actor.ap.current = 0;
        actor.ap.max = 0;
        continue;
      }
      const info = fatigueInfo(actor.fatigue);
      actor.ap.max = Math.max(0, actor.apBase + info.ap);
      actor.ap.current = actor.ap.max;
      if (actor.fatigue >= 7) actor.ap.current = 0;
    }
    if (this._evaluateVictory()) return;
    if (!s.actors.some((a) => !isOut(a) && a.ap.current > 0)) {
      this._finish('draw', 'Ни у одного бойца не осталось сил продолжать бой.');
      return;
    }
    this._log({
      type: 'round',
      tone: 'bone',
      title: `Раунд ${s.round}`,
      text: initial ? 'Инициатива определена. Первый цикл.' : 'Новый раунд · Очки действий восстановлены.',
    });
    this._nextTurn();
  }

  _nextTurn() {
    const s = this.state;
    if (s.finished) {
      s.activeActor = null;
      return;
    }
    // Защита от зацикливания: если все выведены — определяем исход.
    if (this._evaluateVictory()) return;
    this._cleanupPendingRiposte();
    let guard = 0;
    while (guard++ < 200) {
      let candidates = this.getOrder().filter((a) => !isOut(a) && a.ap.current > 0 && !a.actedThisCycle);
      if (!candidates.length) {
        const anyoneWithAp = this.getOrder().some((a) => !isOut(a) && a.ap.current > 0);
        if (!anyoneWithAp) {
          s.cycle = 1;
          this._beginRound(false);
          return;
        }
        s.cycle += 1;
        s.actedThisCycle = {};
        for (const a of s.actors) a.actedThisCycle = false;
        candidates = this.getOrder().filter((a) => !isOut(a) && a.ap.current > 0 && !a.actedThisCycle);
        if (!candidates.length) {
          this._beginRound(false);
          return;
        }
        this._log({
          type: 'cycle',
          tone: 'muted',
          title: `Цикл ${s.cycle}`,
          text: 'Продолжают бойцы с оставшимися Очками действий.',
        });
      }
      const next = candidates[0];
      if (next.delaying) {
        next.delaying = false;
        next.ap.current = Math.max(0, next.ap.current - 1);
        next.actedThisCycle = true;
        s.actedThisCycle[next.uid] = true;
        this._log({
          type: 'turn',
          tone: 'muted',
          actorId: next.uid,
          title: `Задержка сорвана: ${next.name}`,
          text: 'Отложенное действие не пригодилось до следующего хода. Очко действий потеряно.',
        });
        this._tickTurnConditions(next);
        continue;
      }
      if (next.conditions.surprised) {
        next.conditions.surprised = false;
        this._log({
          type: 'turn', tone: 'steel', actorId: next.uid, title: `Внезапность прошла: ${next.name}`,
          text: `${next.name} приходит в себя и с этого момента может защищаться, но до конца раунда всё ещё не может совершать наступательные действия.`,
        });
      }
      s.activeActor = next.uid;
      next.actedThisCycle = false;
      this._snapshotTurnConditions(next);
      if (s.pendingRiposte?.targetId === next.uid) {
        const rp = s.pendingRiposte;
        const attacker = this.actor(rp.attackerId);
        const weapon = attacker?.weapons.find((w) => w.uid === rp.weaponUid);
        const profile = attacker && weapon && !this.weaponUnavailable(attacker, weapon)
          ? this._attackProfileFor(attacker, next, weapon, 'body')
          : null;
        if (!profile?.ok) {
          this._log({
            type: 'turn', tone: 'muted', actorId: next.uid, title: `Ремиз сорван: ${attacker?.name ?? 'противник'}`,
            text: profile?.reason ? `Добивающая атака невозможна: ${profile.reason}. ${next.name} действует как обычно.` : 'Оружие для добивающей атаки больше недоступно. Ход проходит как обычно.',
          });
          s.pendingRiposte = null;
        } else {
          this._log({
            type: 'turn', tone: 'steel', actorId: next.uid, title: `Ремиз: ${attacker.name} атакует ${next.name}`,
            text: `${attacker.name} проводит обещанную добивающую атаку в ход ${next.name} оружием «${weapon.name}». ${next.name} должен ответить реакцией (1 ОД), и на этом его проактивное действие закончится.`,
          });
        }
      }
      return;
    }
    this._finish('draw', 'Бой зашёл в тупик.');
  }

  _finish(winner, reason = '') {
    const s = this.state;
    if (s.finished) return;
    s.finished = true;
    s.winner = winner;
    s.activeActor = null;
    s.pendingExchange = null;
    s.pendingRiposte = null;
    const title = winner === 'draw' ? 'Бой окончен вничью' : winner === 'blue' ? 'Победа Знамени Зари' : 'Победа Багрового Рока';
    this._log({ type: 'victory', tone: winner === 'draw' ? 'muted' : 'gold', title, text: reason || this.state.goal });
  }

  _evaluateVictory() {
    const s = this.state;
    if (s.finished) return true;
    const sides = ['blue', 'red'];
    const capable = (side) => s.actors.some((a) => a.side === side && !a.conditions.dead && !a.conditions.unconscious && !a.conditions.incapacitated && !a.conditions.surrendered && !a.conditions.fled);
    const alive = (side) => s.actors.some((a) => a.side === side && !a.conditions.dead && !a.conditions.fled && !a.conditions.surrendered);
    const b = capable('blue');
    const r = capable('red');
    if (b && r) return false;
    const bAlive = alive('blue');
    const rAlive = alive('red');
    if (!b && !r) {
      if (bAlive && !rAlive) this._finish('blue', 'Противник повержен, но защитники не могут продолжать бой.');
      else if (rAlive && !bAlive) this._finish('red', 'Противник повержен, но защитники не могут продолжать бой.');
      else this._finish('draw', 'Обе стороны потеряли способность продолжать схватку.');
      return true;
    }
    if (!b && r) {
      this._finish('red', 'Знамя Зари выведено из боя.');
      return true;
    }
    if (!r && b) {
      this._finish('blue', 'Багровый Рок выведен из боя.');
      return true;
    }
    return false;
  }

  // ─────────────────────────── Магия: эффекты и помощники ───────────────────────────

  _magicEffects(actor) {
    return actor?.magic?.effects ?? [];
  }

  _hasMagicMod(actor, key) {
    return this._magicEffects(actor).some((e) => e.mods && key in e.mods);
  }

  _maxMagicMod(actor, key) {
    let best = 0;
    for (const e of this._magicEffects(actor)) {
      const v = e.mods?.[key];
      if (Number.isFinite(v)) best = Math.max(best, v);
    }
    return best;
  }

  /** Магическая броня: наибольшее значение среди активных эффектов (не складывается с обычной бронёй). */
  _spellArmor(actor) {
    return this._maxMagicMod(actor, 'armor');
  }

  _magicArmorBypass(actor) {
    return this._maxMagicMod(actor, 'bypassArmor');
  }

  _minWeaponDamage(actor) {
    return this._maxMagicMod(actor, 'minWeaponDamage');
  }

  _wardSpiritsValue(actor) {
    return this._maxMagicMod(actor, 'wardSpirits');
  }

  _addMagicEffect(target, { spellId, school, name, sourceId, mods = {}, rollback = {}, duration = '', durationMinutes = null, intensity = 1 }) {
    target.magic = target.magic ?? defaultMagicState();
    if (!Array.isArray(target.magic.effects)) target.magic.effects = [];
    const seq = (this.state.magicSeq = (this.state.magicSeq || 0) + 1);
    const effect = {
      id: `mag-${seq}`,
      spellId,
      school,
      name,
      sourceId: sourceId ?? target.uid,
      targetId: target.uid,
      intensity: Math.max(1, Number(intensity) || 1),
      mods: structuredClone(mods),
      rollback: structuredClone(rollback),
      duration,
      expiresRound: durationMinutes ? (this.state.round + Math.max(1, Math.round(durationMinutes * 12))) : null,
      createdRound: this.state.round,
    };
    target.magic.effects.push(effect);
    this._recomputeMagicDerived(target);
    return effect;
  }

  /** Запоминает исходные производные бойца до первого магического усиления. */
  _ensureMagicBase(target) {
    if (target.magicBase) return;
    target.magicBase = {
      styles: target.styles.map((s) => ({ id: s.id, value: s.value })),
      evade: target.skills.evade ?? 0,
      moveBase: target.moveBase,
      dm: structuredClone(target.dm),
    };
  }

  /**
   * Пересчитывает производные от магии заново от базовых значений.
   * Однотипные усиления (боевой стиль, Уклонение, скорость, Модификатор урона) не складываются:
   * действует эффект с большей Интенсивностью, при равенстве — более новый.
   */
  _recomputeMagicDerived(target) {
    const base = target.magicBase;
    if (!base) return;
    for (const s of target.styles) {
      const b = base.styles.find((x) => x.id === s.id);
      if (b) s.value = b.value;
    }
    target.skills.evade = base.evade;
    target.moveBase = base.moveBase;
    target.dm = structuredClone(base.dm);
    const derivedKeys = Object.keys(MAGIC_DERIVED_MODIFIERS);
    const effects = target.magic?.effects ?? [];
    const winners = {};
    effects.forEach((e, i) => {
      const m = e.mods || {};
      for (const key of derivedKeys) {
        if (m[key] === undefined || m[key] === null || m[key] === 0) continue;
        const prev = winners[key];
        const inten = Number(e.intensity) || 1;
        if (!prev || inten > prev.intensity || (inten === prev.intensity && i > prev.index)) winners[key] = { effect: e, intensity: inten, index: i };
      }
    });
    let any = false;
    const ctx = {
      baseStyle: (id) => base.styles.find((x) => x.id === id)?.value,
      baseEvade: base.evade,
      baseMove: base.moveBase,
      baseDm: base.dm,
    };
    for (const [key, def] of Object.entries(MAGIC_DERIVED_MODIFIERS)) {
      const win = winners[key];
      if (!win) continue;
      any = true;
      def.apply(target, win.effect.mods[key], ctx);
    }
    if (!any) delete target.magicBase;
  }

  /** Подготавливает базовые значения перед добавлением усиления; пересчёт выполнит _addMagicEffect. */
  _applyMagicMods(target, mods) {
    if (Object.keys(MAGIC_DERIVED_MODIFIERS).some((key) => mods[key])) this._ensureMagicBase(target);
    return {};
  }

  _undoMagicEffect(owner, effect) {
    const rb = effect.rollback || {};
    if (rb.weaponOwnerId) {
      const wo = this.actor(rb.weaponOwnerId);
      const w = wo?.weapons.find((x) => x.uid === rb.weaponUid);
      if (w) {
        if (rb.prevDamage !== undefined) w.damage = rb.prevDamage;
        if ('wasSharpened' in rb) {
          if (rb.wasSharpened) w.sharpened = true;
          else delete w.sharpened;
        }
        if ('prevFireBuff' in rb) {
          if (rb.prevFireBuff) w.fireBuff = rb.prevFireBuff;
          else delete w.fireBuff;
        }
      }
    }
    if (rb.styles) {
      for (const st of rb.styles) {
        const s = owner.styles.find((x) => x.id === st.id);
        if (s) s.value = st.value;
      }
    }
    if (rb.evade !== undefined) owner.skills.evade = rb.evade;
    if (rb.moveBase !== undefined) owner.moveBase = rb.moveBase;
    if (rb.dm) owner.dm = rb.dm;
  }

  /** Свободное действие: снять собственную активную магию. Не тратит ОД и не завершает ход. */
  releaseMagicEffect(effectId) {
    const actor = this._assertActive(this.state.activeActor);
    let owner = null;
    let idx = -1;
    for (const a of this.state.actors) {
      const i = (a.magic?.effects ?? []).findIndex((e) => e.id === effectId);
      if (i >= 0) { owner = a; idx = i; break; }
    }
    if (!owner) throw new BattleError('Активный магический эффект не найден.');
    const effect = owner.magic.effects[idx];
    if (effect.sourceId !== actor.uid) throw new BattleError('Снять чужую магию может только её источник (или рассеять её своим действием).');
    this._undoMagicEffect(owner, effect);
    owner.magic.effects.splice(idx, 1);
    this._recomputeMagicDerived(owner);
    this._log({
      type: 'magic',
      tone: 'gold',
      actorId: actor.uid,
      title: `Снятие магии: ${effect.name}`,
      text: `${actor.name} свободным действием снимает «${effect.name}» с ${owner.name}. Заклинание больше не действует.`,
    });
    return { ok: true, effect, ownerId: owner.uid, freed: effect.name };
  }

  _interruptCasting(actor, reason = '') {
    const cast = actor?.conditions?.casting;
    if (!cast) return null;
    actor.conditions.casting = null;
    const name = ALL_SPELLS[cast.spellId]?.name ?? cast.spellId;
    this._log({
      type: 'magic', tone: 'blood', actorId: actor.uid, title: `Заклинание испорчено: ${actor.name}`,
      text: `${reason}Сотворение «${name}» прервано, подготовленные MP не потрачены.`,
    });
    return cast;
  }

  abortCastingActive() {
    const actor = this._assertActive(this.state.activeActor);
    if (!actor.conditions.casting) throw new BattleError('Боец сейчас не занят сотворением заклинания.');
    const aborted = this._interruptCasting(actor, 'Заклинатель добровольно прерывает сотворение. ');
    return { ok: true, aborted, text: 'Сотворение прервано.' };
  }

  _bestMagicSkill(actor) {
    const sk = actor?.magic?.skills;
    if (!sk) return 0;
    return Math.max(0, Number(sk.folk) || 0, Number(sk.mysticism) || 0, Number(sk.invocation) || 0, Number(sk.binding) || 0, Number(sk.devotion) || 0);
  }

  continueCastingActive() {
    const actor = this._assertActive(this.state.activeActor);
    const cast = actor.conditions.casting;
    if (!cast) throw new BattleError('Боец сейчас не занят сотворением заклинания.');
    if (cast.kind === 'sorcery') return this.castSorcery(cast.spellId, { actorId: actor.uid, resume: true });
    throw new BattleError('Неизвестный вид сотворения.');
  }

  /** Рассеять чужую активную магию: 1 ОД, встречный бросок лучшего магического навыка против навыка источника. */
  dispelMagic(effectId) {
    const actor = this._assertActive(this.state.activeActor);
    this._assertAP(actor, 1);
    let owner = null;
    let idx = -1;
    for (const a of this.state.actors) {
      const i = (a.magic?.effects ?? []).findIndex((e) => e.id === effectId);
      if (i >= 0) { owner = a; idx = i; break; }
    }
    if (!owner) throw new BattleError('Активный магический эффект не найден.');
    const eff = owner.magic.effects[idx];
    if (eff.school === 'mysticism') throw new BattleError('Мистицизм не рассеивается магией: талант держится внутренней силой мистика.');
    if (eff.sourceId === actor.uid) throw new BattleError('Это ваша магия — её можно снять свободным действием.');
    const aSkill = this._bestMagicSkill(actor);
    if (aSkill <= 0) throw new BattleError('Чтобы рассеять чужую магию, нужен хотя бы один магический навык.');
    const src = this.actor(eff.sourceId);
    const dSkill = Math.max(10, src ? this._bestMagicSkill(src) : 25);
    const { attacker: aCheck, defender: dCheck, over100: dispelOver } = opposedCheck(aSkill, dSkill, this.rng, {
      attGrade: this._baseConditionGrade(actor, { ranged: false }),
      defGrade: src ? this._baseConditionGrade(src, { ranged: false }) : 0,
    });
    const success = opposedWinner(aCheck, dCheck, 'b') === 'a';
    this._spendAP(actor, 1);
    this._clearFlurryFor(actor);
    let text;
    if (success) {
      this._undoMagicEffect(owner, eff);
      owner.magic.effects.splice(idx, 1);
      this._recomputeMagicDerived(owner);
      text = `${actor.name} рассеивает «${eff.name}» на ${owner.name}.`;
    } else {
      text = `${actor.name} пытается рассеять «${eff.name}» на ${owner.name}, но источник удерживает чары.`;
    }
    this._log({
      type: 'magic', tone: success ? 'gold' : 'muted', actorId: actor.uid, title: `Рассеяние магии: ${eff.name}`,
      text: `${text} Встречный бросок: ${aCheck.roll} (${aCheck.tierLabel}) против ${dCheck.roll} (${dCheck.tierLabel}).${dispelOver ? ` Навык >100%: обоим −${dispelOver}%.` : ''}`,
      rolls: [
        { who: actor.name, side: actor.side, label: 'Рассеяние', roll: aCheck.roll, target: aCheck.skill, tier: aCheck.tier, tierLabel: aCheck.tierLabel },
        { who: src?.name ?? 'источник', side: src?.side ?? actor.side, label: 'Удержание', roll: dCheck.roll, target: dCheck.skill, tier: dCheck.tier, tierLabel: dCheck.tierLabel },
      ],
    });
    this._completeActiveTurn(actor);
    return { ok: true, success, text, aCheck, dCheck };
  }

  _magicTarget(actor, targetId, { allyOnly = false, enemyOnly = false, maxRange = Infinity } = {}) {
    const target = this.actor(targetId ?? actor.uid);
    if (!target) throw new BattleError('Цель не найдена.');
    if (target.conditions.dead) throw new BattleError('Цель мертва — магия жизни и поддержки на неё не действует.');
    if (enemyOnly && target.side === actor.side) throw new BattleError('Это заклинание направлено только на противников.');
    if (allyOnly && target.side !== actor.side) throw new BattleError('Это заклинание можно применить только на себя или союзника.');
    const dist = geoDistance(actor.pos, target.pos);
    if (dist > maxRange + 0.05) throw new BattleError(`Цель слишком далеко: ${dist.toFixed(1)} м > ${maxRange === Infinity ? '∞' : maxRange.toFixed(2)} м.`);
    return target;
  }

  _restoreLocationHp(target, locKey, amount) {
    const loc = locationByKey(target, locKey);
    if (!loc || target.hp[locKey] === undefined) return 0;
    const max = target.maxHp[locKey];
    const before = target.hp[locKey];
    if (before >= max || amount <= 0) return 0;
    target.hp[locKey] = Math.min(max, before + amount);
    if (target.conditions.stunnedLimbs) delete target.conditions.stunnedLimbs[locKey];
    if (target.conditions.disabledLimbs) delete target.conditions.disabledLimbs[locKey];
    const allAboveZero = target.locations.every((l) => (target.hp[l.key] ?? 1) > 0);
    if (allAboveZero && target.conditions.dying) target.conditions.dying = null;
    return target.hp[locKey] - before;
  }

  _mostWoundedLocation(target) {
    let best = null;
    for (const loc of target.locations) {
      if (target.hp[loc.key] === undefined) continue;
      const missing = target.maxHp[loc.key] - target.hp[loc.key];
      if (missing > 0 && (!best || missing > best.missing)) best = { key: loc.key, missing };
    }
    return best?.key ?? null;
  }

  /** Лечение магией: лёгкое/серьёзное ранение — восстановление ОЗ; тяжёлое — только стабилизация. */
  _magicHealLocation(target, locKey, { fullUpToSerious = false, stabilize = false } = {}) {
    const loc = locationByKey(target, locKey);
    if (!loc) throw new BattleError('Локация не найдена.');
    const hp = target.hp[locKey];
    const max = target.maxHp[locKey];
    const wl = woundLevel(hp, max);
    if (hp >= max) return { locKey, locName: loc.name, wound: 'none', healed: 0, stabilized: false, text: 'Локация не ранена.' };
    if (wl === 'light' || (wl === 'serious' && fullUpToSerious)) {
      const healed = this._restoreLocationHp(target, locKey, max - hp);
      return { locKey, locName: loc.name, wound: wl, healed, stabilized: false, text: `${loc.name}: +${healed} ОЗ (теперь ${target.hp[locKey]}/${max}).` };
    }
    // Серьёзное (если не лечится полностью) или тяжёлое: только стабилизация.
    const wasBleeding = Boolean(target.conditions.bleeding);
    const wasDying = Boolean(target.conditions.dying);
    target.conditions.bleeding = false;
    if (wasDying || wl === 'heavy') {
      target.conditions.dying = null;
      target.conditions.stabilized = true;
    }
    return {
      locKey, locName: loc.name, wound: wl, healed: 0, stabilized: true,
      text: `${loc.name}: ${stabilize ? 'кровотечение остановлено, рана стабилизирована' : 'кровотечение остановлено, тяжёлая рана стабилизирована'}${wasBleeding || wasDying ? '' : ' (ОЗ не восстановлены)'}.`,
    };
  }

  _assertSpellKnown(actor, school, spellId, catalog) {
    const spell = catalog[spellId];
    if (!spell) throw new BattleError('Неизвестное заклинание.');
    if (!(actor.magic?.spells?.[school] ?? []).includes(spellId)) throw new BattleError(`${actor.name} не знает «${spell.name}».`);
    return spell;
  }

  _magicLogResult(actor, spell, check, costPaid, extraText) {
    this._log({
      type: 'magic',
      tone: check.tierNum >= 2 ? 'gold' : 'muted',
      actorId: actor.uid,
      title: `Магия: ${spell.name}`,
      text: `${actor.name}: проверка ${check.roll} против ${check.skill}% — ${check.tierLabel}. ${costPaid > 0 ? `Потрачено ${costPaid} MP.` : 'Стоимость 0 MP.'} ${extraText}`.trim(),
      rolls: [{ who: actor.name, side: actor.side, label: spell.name, roll: check.roll, target: check.skill, tier: check.tier, tierLabel: check.tierLabel }],
    });
  }

  _finishCast(actor) {
    this._spendAP(actor, 1);
    this._completeActiveTurn(actor);
  }

  /** Путь для заклинаний-расширений: общие проверки делает движок, поведение — зарегистрированный обработчик. */
  _castSpellExtension(school, spellId, opts = {}) {
    const def = getSpellExtension(spellId);
    if (!def || def.school !== school) throw new BattleError('Заклинание не поддерживается движком.');
    const actor = this._assertActive(opts.actorId ?? this.state.activeActor);
    this._assertAP(actor, 1);
    normalizeMagic(actor);
    if (actor.conditions.casting) throw new BattleError('Боец уже занят сотворением другого заклинания.');
    if (actor.conditions.blockCastTurns > 0) throw new BattleError(`Серьёзное ранение: нельзя начинать заклинания ещё ${actor.conditions.blockCastTurns} ход(ов).`);
    const spell = this._assertSpellKnown(actor, school, spellId, SPELL_LISTS[school]);
    const ctx = {
      battle: this, actor, spell, def, opts, rng: this.rng,
      target: (targetId, options) => this._magicTarget(actor, targetId, options),
      finish: () => this._finishCast(actor),
      log: (entry) => this._log(entry),
      magicLog: (spellObj, check, cost, text) => this._magicLogResult(actor, spellObj ?? spell, check, cost, text),
      addMagicEffect: (target, data) => this._addMagicEffect(target, data),
      removeMagicBySpell: (target, schoolId, id) => this._applyMagicRemoveBySpell(target, schoolId, id),
      spellArmor: (target) => this._spellArmor(target),
      spendAP: (a, n) => this._spendAP(a, n),
      conditionGrade: (a, options) => this._baseConditionGrade(a, options),
    };
    const result = def.execute(ctx);
    if (!result || typeof result !== 'object') throw new BattleError('Обработчик заклинания не вернул результат.');
    if (result.success === undefined) result.success = true;
    if (result.ok === undefined) result.ok = true;
    if (result.spell === undefined) result.spell = spell.name;
    return result;
  }

  // ── Народная магия ──

  castFolkSpell(spellId, { actorId, weaponUid, targetId, locKey } = {}) {
    if (isSpellExtension(spellId)) return this._castSpellExtension('folk', spellId, { actorId, weaponUid, targetId, locKey });
    const actor = this._assertActive(actorId ?? this.state.activeActor);
    this._assertAP(actor, 1);
    normalizeMagic(actor);
    if (actor.conditions.casting) throw new BattleError('Боец уже занят сотворением другого заклинания.');
    if (actor.conditions.blockCastTurns > 0) throw new BattleError(`Серьёзное ранение: нельзя начинать заклинания ещё ${actor.conditions.blockCastTurns} ход(ов).`);
    const spell = this._assertSpellKnown(actor, 'folk', spellId, FOLK_SPELLS);
    const skill = actor.magic.skills.folk;
    if (skill <= 0) throw new BattleError('Нет навыка «Народная магия».');
    if (actor.mp.current < 1) throw new BattleError('Недостаточно MP для народной магии (нужно 1 MP; при критическом успехе — 0).');
    let weapon = null;
    let weaponOwner = actor;
    let target = null;
    if (spell.target === 'weapon') {
      weaponOwner = this.actor(targetId ?? actor.uid);
      if (!weaponOwner) throw new BattleError('Владелец оружия не найден.');
      if (weaponOwner.uid !== actor.uid) throw new BattleError('Для зачарования оружия нужно касание: выберите собственное оружие в руках.');
      weapon = actor.weapons.find((w) => w.uid === weaponUid);
      if (!weapon) throw new BattleError('Оружие не найдено.');
      if (weapon.natural || weapon.kind === 'natural') throw new BattleError('Природное оружие не зачаровывается этой магией.');
      if (weapon.broken || weapon.dropped || weapon.embeddedIn || weapon.grabbedBy) throw new BattleError('Оружие должно быть в руках и не в ране.');
      const isRanged = weapon.kind === 'ranged';
      const isThrown = (weapon.properties || []).includes('thrown');
      // «Острый клинок» и «Огненный клинок» — только на оружие ближнего боя (не стрелковое).
      if ((spellId === 'folkFireblade' || spellId === 'folkSharp') && isRanged) {
        throw new BattleError('«Огненный клинок» и «Острый клинок» накладываются только на оружие ближнего боя.');
      }
      if (spellId === 'folkFirearrow' && !isRanged && !isThrown) throw new BattleError('«Огненная стрела» — только для стрелкового или метательного оружия.');
      if (spellId === 'folkSharp' && !isEdgedMeleeWeapon(weapon)) throw new BattleError('«Острый клинок» накладывается только на рубящее или колющее оружие ближнего боя (не щиты, не дробящее и не гибкое).');
      if (spellId === 'folkSharp' && !meleeDie(weapon) && !(weapon.damage || '').includes('d')) throw new BattleError('У этого оружия нет кости урона.');
    } else {
      target = this._magicTarget(actor, targetId, {
        allyOnly: spell.target === 'selfOrAlly',
        maxRange: spell.maxRange ?? Infinity,
      });
    }
    if (spellId === 'folkHeal') {
      if (!locKey || target.hp[locKey] === undefined) throw new BattleError('Укажите локацию для лечения.');
      if (target.hp[locKey] >= target.maxHp[locKey]) throw new BattleError('Эта локация не ранена.');
    }
    // Проверка навыка.
    const grade = this._baseConditionGrade(actor, { ranged: false });
    const check = checkSkill(skill, this.rng, { grade });
    const success = check.tierNum >= 2;
    let cost = 1;
    if (check.tier === 'crit') cost = 0;
    else if (check.tier === 'fumble') cost = rollDie(3, this.rng);
    cost = Math.min(cost, actor.mp.current);
    actor.mp.current -= cost;
    let text = '';
    let result = { ok: true, success, check, cost, spell: spell.name, actorId: actor.uid };
    if (!success) {
      text = check.tier === 'fumble' ? 'Критический провал: заклинание не сработало, потрачено 1d3 MP.' : 'Заклинание не сработало (потрачено 1 MP).';
    } else if (weapon) {
      // Однотипные чары на одном оружии не складываются: новая народная чара той же направленности заменяет прежнюю.
      const channelSpells = ['folkSharp', 'folkFireblade', 'folkFirearrow'];
      const existingChannel = (weaponOwner.magic?.effects ?? []).filter((e) => e.school === 'folk' && e.mods?.weaponUid === weapon.uid && channelSpells.includes(e.spellId));
      for (const e of existingChannel) {
        const i = weaponOwner.magic.effects.indexOf(e);
        if (i < 0) continue;
        this._undoMagicEffect(weaponOwner, e);
        weaponOwner.magic.effects.splice(i, 1);
      }
      if (existingChannel.length) this._recomputeMagicDerived(weaponOwner);
      if (spellId === 'folkSharp') {
        const STEPS = { '1d4': '1d6', '1d6': '1d8', '1d8': '1d10', '1d10': '2d6', '2d6': '2d8', '2d8': '2d10' };
        const m = /^(\d*d\d+)(.*)$/.exec(weapon.damage);
        const next = m ? STEPS[m[1].toLowerCase()] : null;
        if (!next) {
          text = 'Урон уже максимальной ступени — эффект не изменён.';
        } else {
          const prevDamage = weapon.damage;
          const wasSharpened = Boolean(weapon.sharpened);
          weapon.damage = `${next}${m[2] || ''}`;
          weapon.sharpened = true;
          this._addMagicEffect(weaponOwner, {
            spellId, school: 'folk', name: 'Острый клинок', sourceId: actor.uid,
            mods: { weaponUid: weapon.uid, weaponOwnerId: weaponOwner.uid },
            rollback: { weaponOwnerId: weaponOwner.uid, weaponUid: weapon.uid, prevDamage, wasSharpened },
            duration: 'Сцена',
          });
          text = `${weapon.name}: урон ${prevDamage} → ${weapon.damage}.`;
          result.damage = weapon.damage;
        }
      } else if (spellId === 'folkFireblade' || spellId === 'folkFirearrow') {
        const mode = spellId === 'folkFireblade' ? 'melee' : 'ranged';
        const prevFireBuff = weapon.fireBuff ? structuredClone(weapon.fireBuff) : null;
        weapon.fireBuff = { mode };
        this._addMagicEffect(weaponOwner, {
          spellId, school: 'folk', name: spell.name, sourceId: actor.uid,
          mods: { weaponUid: weapon.uid, weaponOwnerId: weaponOwner.uid, fireMode: mode },
          rollback: { weaponOwnerId: weaponOwner.uid, weaponUid: weapon.uid, prevFireBuff },
          duration: 'Сцена',
        });
        text = `${weapon.name}: +1d3 огненного урона (${mode === 'melee' ? 'ближний бой' : 'выстрелы и броски'}).`;
        result.fireMode = mode;
      }
    } else if (spellId === 'folkHeal') {
      const heal = this._magicHealLocation(target, locKey, { fullUpToSerious: false });
      text = heal.text;
      result.heal = heal;
    } else if (spellId === 'folkWard') {
      this._addMagicEffect(target, {
        spellId, school: 'folk', name: 'Защита', sourceId: actor.uid,
        mods: { ward: 1 }, duration: 'До первого урона',
      });
      text = `${target.name} под «Защитой»: первый урон, прошедший через броню, будет уменьшен на 1d3.`;
      result.ward = true;
    }
    this._magicLogResult(actor, spell, check, cost, text);
    if (spell.target === 'weapon' && success) {
      this._log({ type: 'magic', tone: 'gold', actorId: actor.uid, title: `Чары на оружии: ${weapon.name}`, text: `${spell.name}. ${text}` });
    } else if (target && success) {
      this._log({ type: 'magic', tone: 'moss', actorId: target.uid, title: `${spell.name}: ${target.name}`, text: text });
    }
    result.text = text;
    this._finishCast(actor);
    return result;
  }

  // ── Теизм ──

  castMiracle(miracleId, { actorId, targetId, locKey } = {}) {
    if (isSpellExtension(miracleId)) return this._castSpellExtension('theism', miracleId, { actorId, targetId, locKey });
    const actor = this._assertActive(actorId ?? this.state.activeActor);
    this._assertAP(actor, 1);
    normalizeMagic(actor);
    if (actor.conditions.casting) throw new BattleError('Боец уже занят сотворением другого заклинания.');
    if (actor.conditions.blockCastTurns > 0) throw new BattleError(`Серьёзное ранение: нельзя начинать заклинания ещё ${actor.conditions.blockCastTurns} ход(ов).`);
    const spell = this._assertSpellKnown(actor, 'theism', miracleId, MIRACLES);
    const rank = THEISM_RANKS.find((r) => r.id === actor.magic.theismRank) ?? THEISM_RANKS[0];
    const neededLevel = MIRACLE_RANK_COST[spell.rank] ?? 1;
    if ((rank.level ?? 0) < neededLevel) throw new BattleError(`Чудо «${spell.name}» доступно только с ранга «${THEISM_RANKS.find((r) => r.level === neededLevel)?.name ?? spell.rank}» в культе.`);
    const reserve = actor.magic.devotionReserve;
    const cost = neededLevel;
    if (reserve.current < cost) throw new BattleError(`В резерве преданности недостаточно сил: нужно ${cost} MP, осталось ${reserve.current}.`);
    const int = Math.max(1, Math.floor(actor.magic.skills.devotion / 10));
    let target = null;
    const miracleRange = spell.rangeFormula === '10 × INT' ? 10 * int : (spell.maxRange ?? 1.05);
    if (spell.target === 'selfOrAlly') target = this._magicTarget(actor, targetId, { allyOnly: true, maxRange: miracleRange });
    else if (spell.target === 'enemy') target = this._magicTarget(actor, targetId, { enemyOnly: true, maxRange: miracleRange });
    else target = actor;
    if (spell.target === 'enemy' && isOut(target)) throw new BattleError('Цель уже выведена из боя.');
    if (spell.needsLocation && (!locKey || target.hp[locKey] === undefined)) throw new BattleError('Укажите локацию для исцеления.');
    if (spell.needsLocation && target.hp[locKey] >= target.maxHp[locKey]) throw new BattleError('Эта локация не ранена.');
    // Бросок Воззвания. Молния — встречная проверка против Уклонения, поэтому >100% учитывается сразу у обоих.
    const exhortSkill = actor.magic.skills.exhortation;
    const exhortGrade = this._baseConditionGrade(actor, { ranged: false });
    let check;
    let lightningDodge = null;
    let lightningAutoFail = false;
    let lightningOpp = null;
    if (miracleId === 'miracleLightning') {
      lightningAutoFail = target.ap.current <= 0 || target.conditions.surprised || target.conditions.grappledBy || target.conditions.entangled;
      if (lightningAutoFail) {
        check = checkSkill(exhortSkill, this.rng, { grade: exhortGrade });
      } else {
        const dGrade = this._baseConditionGrade(target, { ranged: false });
        lightningOpp = opposedCheck(exhortSkill, target.skills.evade ?? 0, this.rng, { attGrade: exhortGrade, defGrade: dGrade });
        check = lightningOpp.attacker;
        lightningDodge = lightningOpp.defender;
      }
    } else {
      check = checkSkill(exhortSkill, this.rng, { grade: exhortGrade });
    }
    const success = check.tierNum >= 2;
    let paid = 0;
    if (check.tier === 'crit') paid = 0;
    else if (success) paid = cost;
    else if (check.tier === 'fumble') paid = Math.min(1, reserve.current);
    reserve.current -= paid;
    let text = '';
    const result = { ok: true, success, check, cost: paid, spell: spell.name, actorId: actor.uid, intensity: int };
    if (!success) {
      text = check.tier === 'fumble' ? 'Бог не услышал: критический провал, из резерва ушёл 1 MP.' : 'Молитва не возымела действия; резерв не потрачен.';
    } else if (miracleId === 'miracleHealWound') {
      const heal = this._magicHealLocation(target, locKey, { fullUpToSerious: true });
      text = heal.text;
      result.heal = heal;
      this._log({ type: 'magic', tone: 'moss', actorId: target.uid, title: `Исцеление раны: ${target.name}`, text: text });
    } else if (miracleId === 'miracleShield') {
      this._applyMagicRemoveBySpell(target, 'theism', 'miracleShield');
      this._addMagicEffect(target, { spellId: miracleId, school: 'theism', name: 'Щит', sourceId: actor.uid, mods: { armor: int }, duration: 'Минуты', durationMinutes: int, intensity: int });
      text = `${target.name}: магическая броня ${int} AP во всех локациях (не складывается с обычной, действует наибольшая).`;
      this._log({ type: 'magic', tone: 'gold', actorId: target.uid, title: `Щит: ${target.name}`, text });
    } else if (miracleId === 'miracleTrueshot') {
      this._applyMagicRemoveBySpell(target, 'theism', 'miracleTrueshot');
      this._addMagicEffect(target, { spellId: miracleId, school: 'theism', name: 'Меткий выстрел', sourceId: actor.uid, mods: { trueshot: true }, duration: 'Минуты', durationMinutes: int, intensity: int });
      text = `${target.name}: провалы дистанционных атак считаются успехом (кроме крит. провалов).`;
      this._log({ type: 'magic', tone: 'gold', actorId: target.uid, title: `Меткий выстрел: ${target.name}`, text });
    } else if (miracleId === 'miracleSpiritBlock') {
      const ward = Math.ceil(int / 2);
      this._applyMagicRemoveBySpell(target, 'theism', 'miracleSpiritBlock');
      this._addMagicEffect(target, { spellId: miracleId, school: 'theism', name: 'Духовный блок', sourceId: actor.uid, mods: { wardSpirits: ward }, duration: 'Минуты', durationMinutes: int, intensity: int });
      text = `${target.name}: защита от враждебных духов с Интенсивностью до ${ward}.`;
      this._log({ type: 'magic', tone: 'gold', actorId: target.uid, title: `Духовный блок: ${target.name}`, text });
    } else if (miracleId === 'miracleLightning') {
      // Уклонение: цель тратит 1 ОД; без ОД, в захвате или врасплох — автопровал.
      const dodge = lightningDodge;
      const autoFail = lightningAutoFail;
      if (!autoFail && dodge) this._spendAP(target, 1);
      const evaded = !autoFail && dodge && opposedWinner(check, dodge, 'b') !== 'a';
      result.dodge = dodge; result.autoFail = autoFail; result.evaded = Boolean(evaded);
      if (evaded) {
        text = `${target.name} уклоняется от разряда (броски ${check.roll} против ${dodge.roll}) — урона нет.${lightningOpp?.over100 ? ` Навык >100%: обоим −${lightningOpp.over100}%.` : ''}`;
        this._log({ type: 'check', tone: 'steel', actorId: target.uid, title: `Уклонение от Молнии: ${target.name}`, text: `Бросок ${dodge.roll} против ${dodge.skill}% (${dodge.tierLabel}) против Воззвания ${check.roll} (${check.tierLabel}). Уклонение удалось.` });
      } else {
        const diceCount = Math.max(1, Math.floor(int / 2));
        let dmg = 0;
        for (let i = 0; i < diceCount; i++) dmg += rollDie(6, this.rng);
        const locRoll = rollDie(20, this.rng);
        const locKey2 = hitLocationFromRoll(target, locRoll);
        const loc = locationByKey(target, locKey2);
        const magicArmor = this._spellArmor(target);
        const hpDmg = Math.max(0, dmg - magicArmor);
        let applied = null;
        if (hpDmg > 0) applied = this._applyHpDamage(target, locKey2, hpDmg, actor, { attackerCheck: check, forceFail: false });
        text = `${diceCount}d6 = ${dmg}; локация ${loc?.name ?? locKey2} (d20=${locRoll}); магическая защита ${magicArmor}; урон ${hpDmg} ОЗ.${autoFail ? ' Уклонение невозможно (нет ОД или цель связана).' : dodge ? ` Уклонение ${dodge.roll} (${dodge.tierLabel}) против ${check.roll}.` : ''}`;
        this._log({ type: 'damage', tone: hpDmg > 0 ? 'blood' : 'muted', actorId: target.uid, title: `Молния: ${actor.name} → ${target.name}`, text: `${text} Естественная и носимая броня не действуют.` });
        result.damage = dmg; result.hpDamage = hpDmg; result.hitLocation = { key: locKey2, name: loc?.name ?? locKey2 }; result.wound = applied;
      }
    }
    this._magicLogResult(actor, spell, check, paid, text);
    result.text = text;
    this._finishCast(actor);
    return result;
  }

  _applyMagicRemoveBySpell(target, school, spellId) {
    if (!target.magic?.effects) return;
    const keep = [];
    for (const e of target.magic.effects) {
      if (e.school === school && e.spellId === spellId) this._undoMagicEffect(target, e);
      else keep.push(e);
    }
    target.magic.effects = keep;
    this._recomputeMagicDerived(target);
  }

  // ── Мистицизм ──

  castMysticTalent(talentId, { actorId } = {}) {
    if (isSpellExtension(talentId)) return this._castSpellExtension('mysticism', talentId, { actorId });
    const actor = this._assertActive(actorId ?? this.state.activeActor);
    this._assertAP(actor, 1);
    normalizeMagic(actor);
    if (actor.conditions.casting) throw new BattleError('Боец уже занят сотворением другого заклинания.');
    if (actor.conditions.blockCastTurns > 0) throw new BattleError(`Серьёзное ранение: нельзя начинать заклинания ещё ${actor.conditions.blockCastTurns} ход(ов).`);
    const talent = this._assertSpellKnown(actor, 'mysticism', talentId, MYSTIC_TALENTS);
    const m = actor.magic;
    const skill = m.skills.mysticism;
    if (skill <= 0) throw new BattleError('Нет навыка «Мистицизм».');
    const intensity = talent.intensity ?? 1;
    if (Math.floor(skill / 20) < intensity) throw new BattleError(`Недостаточно навыка Мистицизм для Интенсивности ${intensity} (нужно ${intensity * 20}%).`);
    const active = m.effects.filter((e) => e.school === 'mysticism');
    if (active.some((e) => e.spellId === talentId)) throw new BattleError(`Талант «${talent.name}» уже активен.`);
    const sum = active.reduce((s, e) => s + (e.intensity ?? 1), 0);
    const capacity = Math.floor(m.skills.meditation / 10);
    if (sum + intensity > capacity) throw new BattleError(`Медитативная вместимость исчерпана: активные таланты ${sum}/${capacity} Интенсивности.`);
    const maxActive = Math.floor(actor.stats.pow / 2);
    if (active.length + 1 > maxActive) throw new BattleError(`Нельзя поддерживать больше ${maxActive} талантов одновременно (POW / 2).`);
    const cost = talent.cost;
    if (actor.mp.current < cost) throw new BattleError(`Недостаточно MP: нужно ${cost}, осталось ${actor.mp.current}.`);
    const check = checkSkill(skill, this.rng, { grade: this._baseConditionGrade(actor, { ranged: false }) });
    let paid = cost;
    if (check.tier === 'crit') paid = Math.ceil(cost / 2);
    else if (check.tier === 'fail') paid = Math.min(1, cost);
    else if (check.tier === 'fumble') paid = cost;
    actor.mp.current = Math.max(0, actor.mp.current - paid);
    const success = check.tierNum >= 2;
    let text = '';
    if (!success) {
      text = check.tier === 'fumble' ? 'Воплощение сорвано критическим провалом: талант не действует, стоимость оплачена полностью.' : 'Талант не воплотился (потрачено 1 MP).';
    } else {
      const mods = {};
      if (talentId === 'mysticStyle') mods.styleMul = 1.5;
      else if (talentId === 'mysticDamage') mods.dmSteps = intensity;
      else if (talentId === 'mysticSpeed') mods.speed = 2 * intensity;
      else if (talentId === 'mysticArrows') mods.deflect = true;
      else if (talentId === 'mysticPain') mods.pain = true;
      const prevDmLabel = actor.dm.label;
      const rb = this._applyMagicMods(actor, mods);
      this._addMagicEffect(actor, {
        spellId: talentId, school: 'mysticism', name: talent.name, sourceId: actor.uid, mods, rollback: rb, duration: 'Поддерживается', intensity,
      });
      if (talentId === 'mysticStyle') text = `Боевые стили усилены: ${actor.styles.map((s) => `${s.name} ${s.value}%`).join(', ')}.`;
      else if (talentId === 'mysticDamage') text = `Модификатор урона: ${prevDmLabel} → ${actor.dm.label}.`;
      else if (talentId === 'mysticSpeed') text = `Скорость движения +${2 * intensity} м (теперь ${actor.moveBase} м).`;
      else if (talentId === 'mysticArrows') text = 'Мистик может парировать снаряды любым оружием и голыми руками.';
      else if (talentId === 'mysticPain') text = 'Проверки Выносливости при травмах — автоматический успех.';
      this._log({ type: 'magic', tone: 'gold', actorId: actor.uid, title: `Талант: ${talent.name}`, text });
    }
    this._magicLogResult(actor, talent, check, paid, text);
    this._finishCast(actor);
    return { ok: true, success, check, cost: paid, spell: talent.name, text };
  }

  // ── Колдовство ──

  static SORCERY_RANGE_MULT = Object.freeze([0, 1, 5, 10, 50, 100, 500, 1000, 5000, 10000, 15000]);

  castSorcery(spellId, { actorId, targetId, shaping = {}, resume = false } = {}) {
    if (isSpellExtension(spellId)) return this._castSpellExtension('sorcery', spellId, { actorId, targetId, shaping, resume });
    const actor = this._assertActive(actorId ?? this.state.activeActor);
    this._assertAP(actor, 1);
    normalizeMagic(actor);
    const beforeCast = actor.conditions.casting;
    if (!resume && actor.conditions.blockCastTurns > 0) throw new BattleError(`Серьёзное ранение: нельзя начинать заклинания ещё ${actor.conditions.blockCastTurns} ход(ов).`);
    if (resume) {
      if (!beforeCast || beforeCast.kind !== 'sorcery') throw new BattleError('Нет начатого заклинания колдовства.');
      if (beforeCast.spellId !== spellId) throw new BattleError('Продолжить можно только то заклинание, которое уже готовится.');
      if (beforeCast.turnsLeft > 1) {
        beforeCast.turnsLeft -= 1;
        this._spendAP(actor, 1);
        this._clearFlurryFor(actor);
        this._log({ type: 'magic', tone: 'steel', actorId: actor.uid, title: `Сотворение продолжается: ${ALL_SPELLS[spellId]?.name ?? spellId}`, text: `${actor.name} продолжает формировать заклинание. Осталось ходов: ${beforeCast.turnsLeft}.` });
        this._completeActiveTurn(actor);
        return { ok: true, success: true, continued: true, casting: true, turnsLeft: beforeCast.turnsLeft, cost: 0, text: `Сотворение «${ALL_SPELLS[spellId]?.name ?? spellId}» продолжается: осталось ${beforeCast.turnsLeft} ход(а).` };
      }
      shaping = beforeCast.shaping;
      targetId = beforeCast.targetId;
      actor.conditions.casting = null;
    } else if (beforeCast) {
      throw new BattleError(`Боец уже занят сотворением «${ALL_SPELLS[beforeCast.spellId]?.name ?? beforeCast.spellId}». Сначала завершите его (${beforeCast.turnsLeft} ход.) или прервите.`);
    }
    const spell = this._assertSpellKnown(actor, 'sorcery', spellId, SORCERY_SPELLS);
    const m = actor.magic;
    if (m.skills.invocation <= 0) throw new BattleError('Нет навыка «Призывание».');
    const clean = {};
    let points = 0;
    for (const key of ['range', 'duration', 'magnitude', 'quick', 'focus']) {
      const v = Math.max(0, Math.floor(Number(shaping[key]) || 0));
      clean[key] = v;
      points += v;
    }
    const pool = Math.max(0, Math.ceil(m.skills.shaping / 10));
    if (points > pool) throw new BattleError(`Пул формирования превышен: ${points} > ${pool} (Формирование ${m.skills.shaping}%).`);
    const cost = 1 + points;
    if (actor.mp.current < cost) throw new BattleError(`Недостаточно MP: нужно ${cost}, осталось ${actor.mp.current}.`);
    const intensity = Math.max(1, Math.floor(m.skills.invocation / 10));
    const target = this._magicTarget(actor, targetId, { enemyOnly: spellId === 'sorcerySlow', maxRange: Infinity });
    const dist = geoDistance(actor.pos, target.pos);
    const mult = Battle.SORCERY_RANGE_MULT[Math.min(Battle.SORCERY_RANGE_MULT.length - 1, clean.range)] + Math.max(0, clean.range - 10) * 5000;
    const maxRange = clean.range === 0 ? 1.05 : mult * actor.stats.pow;
    if (dist > maxRange + 0.05) throw new BattleError(`Цель вне сформированной дальности: ${dist.toFixed(1)} м > ${maxRange} м. Увеличьте компонент «Дальность».`);
    if (spellId === 'sorcerySlow' && isOut(target)) throw new BattleError('Цель уже выведена из боя.');
    if (['sorceryResistDamage', 'sorceryAccelerate', 'sorcerySlow'].includes(spellId) && target.stats.siz > 3 * intensity) {
      throw new BattleError(`SIZ цели ${target.stats.siz} превышает предел 3 × Интенсивность = ${3 * intensity}.`);
    }
    if (!resume && points > 0) {
      actor.conditions.casting = { kind: 'sorcery', spellId, shaping: { ...clean }, targetId: target.uid, turnsLeft: points };
      this._spendAP(actor, 1);
      this._clearFlurryFor(actor);
      const text = `Начато сотворение «${spell.name}»: 1 ход + ${points} ход(а) за изменённые компоненты. Продолжайте действие «Продолжить каст» в следующие ходы; ранение преждевременно испортит заклинание.`;
      this._magicLogResult(actor, spell, { roll: '—', skill: '—', tier: 'success', tierNum: 2, tierLabel: 'Начало сотворения' }, 0, text);
      this._completeActiveTurn(actor);
      return { ok: true, success: true, casting: true, turnsLeft: points, cost: 0, spell: spell.name, text };
    }
    const invGrade = this._baseConditionGrade(actor, { ranged: false });
    let check;
    let slowOpp = null;
    if (spellId === 'sorcerySlow') {
      slowOpp = opposedCheck(m.skills.invocation, target.skills.endurance ?? 0, this.rng, {
        attGrade: invGrade, defGrade: this._baseConditionGrade(target, { ranged: false }),
      });
      check = slowOpp.attacker;
    } else {
      check = checkSkill(m.skills.invocation, this.rng, { grade: invGrade });
    }
    const success = check.tierNum >= 2;
    let paid = cost;
    if (check.tier === 'crit') paid = Math.ceil(cost / 2);
    else if (check.tier === 'fail') paid = 0;
    else if (check.tier === 'fumble') paid = cost;
    actor.mp.current = Math.max(0, actor.mp.current - paid);
    const result = {
      ok: true, success, check, cost: paid, shapingPoints: points, intensity, spell: spell.name,
      magnitude: 1 + clean.magnitude, durationMinutes: actor.stats.pow * (1 + clean.duration), resisted: false, text: '',
    };
    let text = '';
    if (!success) {
      text = check.tier === 'fumble' ? 'Критический провал: заклинание не сработало, полная стоимость оплачена.' : 'Заклинание не сработало; MP не потрачены.';
    } else {
      let resisted = false;
      if (spellId === 'sorcerySlow') {
        const endCheck = slowOpp.defender;
        result.resistCheck = endCheck;
        resisted = opposedWinner(check, endCheck, 'b') !== 'a';
        result.resisted = resisted;
        this._log({
          type: 'check', tone: resisted ? 'steel' : 'blood', actorId: target.uid,
          title: `Сопротивление Замедлению: ${target.name}`,
          text: `Выносливость ${endCheck.roll} (${endCheck.tierLabel}) против Призывания ${check.roll} (${check.tierLabel}). ${resisted ? 'Цель сопротивлялась.' : 'Цель замедлена.'}${slowOpp.over100 ? ` Навык >100%: обоим −${slowOpp.over100}%.` : ''}`,
          rolls: [{ who: target.name, side: target.side, label: 'Выносливость', roll: endCheck.roll, target: endCheck.skill, tier: endCheck.tier, tierLabel: endCheck.tierLabel }],
        });
      }
      if (resisted) {
        text = `${target.name} сопротивляется «Замедлению» — эффект не наложен.`;
      } else {
        const mods = {};
        let name = spell.name;
        if (spellId === 'sorceryResistDamage') mods.armor = intensity;
        else if (spellId === 'sorceryBoostDamage') mods.minWeaponDamage = intensity;
        else if (spellId === 'sorceryBypassArmor') mods.bypassArmor = intensity;
        else if (spellId === 'sorceryAccelerate') mods.speed = intensity;
        else if (spellId === 'sorcerySlow') mods.speed = -Math.min(intensity, Math.max(0, target.moveBase - 1));
        if (clean.quick) {
          // «Стремительность» сокращает время сотворения; в пошаговом движке оно и так равно 1 ОД.
        }
        const rb = this._applyMagicMods(target, mods);
        this._addMagicEffect(target, {
          spellId, school: 'sorcery', name, sourceId: actor.uid, mods, rollback: rb,
          duration: `до ${actor.stats.pow * (1 + clean.duration)} мин.`,
          durationMinutes: actor.stats.pow * (1 + clean.duration),
          intensity,
        });
        if (spellId === 'sorceryResistDamage') text = `${target.name}: магическая броня ${intensity} AP во всех локациях (действует наибольшая из магической и обычной).`;
        else if (spellId === 'sorceryBoostDamage') text = `${target.name}: минимальный урон оружия — ${intensity} (без Модификатора урона).`;
        else if (spellId === 'sorceryBypassArmor') text = `${target.name}: атаки игнорируют до ${intensity} AP, включая магическую защиту.`;
        else if (spellId === 'sorceryAccelerate') text = `${target.name}: скорость +${intensity} м (теперь ${target.moveBase} м).`;
        else if (spellId === 'sorcerySlow') text = `${target.name}: скорость ${mods.speed} м (теперь ${target.moveBase} м, минимум 1).`;
        this._log({ type: 'magic', tone: 'gold', actorId: target.uid, title: `${name}: ${target.name}`, text });
      }
    }
    this._magicLogResult(actor, spell, check, paid, text);
    result.text = text;
    this._finishCast(actor);
    return result;
  }

  // ── Анимизм: воззвание к связанному духу ──

  castSpirit(spiritId, { actorId, targetId } = {}) {
    const actor = this._assertActive(actorId ?? this.state.activeActor);
    this._assertAP(actor, 1);
    normalizeMagic(actor);
    if (actor.conditions.casting) throw new BattleError('Боец уже занят сотворением другого заклинания.');
    if (actor.conditions.blockCastTurns > 0) throw new BattleError(`Серьёзное ранение: нельзя начинать заклинания ещё ${actor.conditions.blockCastTurns} ход(ов).`);
    const m = actor.magic;
    const spirit = getSpirit(spiritId);
    if (!spirit || !m.spells.spirits.includes(spiritId)) throw new BattleError(`${actor.name} не связан с духом «${spirit?.name ?? spiritId}».`);
    const binding = m.skills.binding;
    if (binding <= 0) throw new BattleError('Нет навыка «Связывание».');
    const limit = bindingLimit(binding);
    if (spirit.pow > limit) throw new BattleError(`Дух «${spirit.name}» (POW ${spirit.pow}) превышает предел связывания: 3 × критический диапазон Связывания = ${limit}.`);
    if (actor.mp.current < 1) throw new BattleError('Недостаточно MP для воззвания (нужно 1 MP; при критическом успехе — 0).');
    const ability = spirit.ability;
    const hostile = Boolean(spirit.hostile);
    const target = this._magicTarget(actor, targetId, { enemyOnly: hostile, allyOnly: !hostile, maxRange: spirit.pow });
    if (hostile) {
      if (isOut(target)) throw new BattleError('Цель уже выведена из боя.');
      if (this._wardSpiritsValue(target) >= spirit.intensity) {
        throw new BattleError(`Цель защищена «Духовным блоком»: дух Интенсивности ${spirit.intensity} не может на неё воздействовать.`);
      }
    }
    const bindingGrade = this._baseConditionGrade(actor, { ranged: false });
    let check;
    let preSave = null;
    let preAutoFail = false;
    let spiritOpp = null;
    if (hostile) {
      const key = ability.resist ?? 'willpower';
      preAutoFail = key === 'evade' && (target.ap.current <= 0 || target.conditions.surprised || target.conditions.grappledBy || target.conditions.entangled);
      if (preAutoFail) {
        check = checkSkill(binding, this.rng, { grade: bindingGrade });
      } else {
        spiritOpp = opposedCheck(binding, target.skills[key] ?? 0, this.rng, {
          attGrade: bindingGrade, defGrade: this._baseConditionGrade(target, { ranged: false }),
        });
        check = spiritOpp.attacker;
        preSave = spiritOpp.defender;
      }
    } else {
      check = checkSkill(binding, this.rng, { grade: bindingGrade });
    }
    const success = check.tierNum >= 2;
    const broken = check.tier === 'fumble';
    const paid = check.tier === 'crit' ? 0 : 1;
    actor.mp.current = Math.max(0, actor.mp.current - paid);
    const result = { ok: true, success, check, cost: paid, spirit: spirit.name, spiritId, intensity: spirit.intensity, hostile, targetId: target.uid, text: '', broken };
    let text = '';
    if (broken) {
      m.spells.spirits = m.spells.spirits.filter((id) => id !== spiritId);
      text = `Критический провал: связь с духом «${spirit.name}» разорвана навсегда (дух исключён из связанных).`;
    } else if (!success) {
      text = 'Дух игнорирует воззвание; потрачено 1 MP, ход завершён.';
    } else if (!hostile) {
      if (ability.kind === 'bless') {
        const mods = {};
        for (const key of ['styleMul', 'evadeMul', 'speed', 'armor', 'dmSteps', 'wardSpirits']) {
          if (ability[key] !== undefined) mods[key] = ability[key];
        }
        const prevDmLabel = target.dm.label;
        this._applyMagicRemoveBySpell(target, 'animism', spiritId);
        const rb = this._applyMagicMods(target, mods);
        this._addMagicEffect(target, { spellId: spiritId, school: 'animism', name: spirit.name, sourceId: actor.uid, mods, rollback: rb, duration: 'Сцена', intensity: spirit.intensity });
        const parts = [];
        if (mods.styleMul) parts.push(`боевой стиль ×${mods.styleMul}`);
        if (mods.evadeMul) parts.push(`Уклонение ×${mods.evadeMul}`);
        if (mods.speed) parts.push(`скорость ${mods.speed > 0 ? '+' : ''}${mods.speed} м (${target.moveBase} м)`);
        if (mods.armor) parts.push(`магическая броня ${mods.armor} AP`);
        if (mods.dmSteps) parts.push(`Модификатор урона ${prevDmLabel} → ${target.dm.label}`);
        if (mods.wardSpirits) parts.push(`защита от духов Интенсивностью до ${mods.wardSpirits}`);
        text = `${spirit.name} нисходит на ${target.name}: ${parts.join(', ')}.`;
        this._log({ type: 'magic', tone: 'moss', actorId: target.uid, title: `Дух-хранитель: ${spirit.name}`, text });
      } else if (ability.kind === 'heal') {
        const locKey = this._mostWoundedLocation(target);
        if (!locKey) text = `${target.name} не имеет ран, которые стоило бы лечить.`;
        else {
          const roll = rollFormula(ability.formula, this.rng);
          const healed = this._restoreLocationHp(target, locKey, roll.total);
          const loc = locationByKey(target, locKey);
          if (ability.stabilize) {
            target.conditions.bleeding = false;
            if (target.conditions.dying) { target.conditions.dying = null; target.conditions.stabilized = true; }
          }
          text = `${spirit.name} лечит ${target.name}: ${loc?.name ?? locKey} +${healed} ОЗ (${ability.formula} = ${roll.total})${ability.stabilize ? ', кровотечение и умирание остановлены' : ''}.`;
          this._log({ type: 'magic', tone: 'moss', actorId: target.uid, title: `Дух-лекарь: ${spirit.name}`, text });
          result.healed = healed; result.locKey = locKey;
        }
      }
    } else {
      // Враждебный дух: цель сопротивляется навыком из описания.
      const resistKey = ability.resist ?? 'willpower';
      const label = resistKey === 'evade' ? 'Уклонение' : resistKey === 'endurance' ? 'Выносливость' : 'Сила воли';
      const save = preSave;
      const autoFail = preAutoFail;
      if (resistKey === 'evade' && !autoFail && save) this._spendAP(target, 1);
      const resisted = !autoFail && save && opposedWinner(check, save, 'b') !== 'a';
      result.resistCheck = save; result.autoFail = autoFail; result.resisted = Boolean(resisted);
      if (save) {
        this._log({
          type: 'check', tone: resisted ? 'steel' : 'blood', actorId: target.uid,
          title: `${label}: ${target.name}`,
          text: `${spirit.name}: бросок ${save.roll} против ${save.skill}% (${save.tierLabel}) против Связывания ${check.roll} (${check.tierLabel}). ${resisted ? 'Дух отражён.' : 'Дух преодолел защиту.'}${spiritOpp?.over100 ? ` Навык >100%: обоим −${spiritOpp.over100}%.` : ''}`,
          rolls: [{ who: target.name, side: target.side, label, roll: save.roll, target: save.skill, tier: save.tier, tierLabel: save.tierLabel }],
        });
      }
      if (resisted) {
        text = `${target.name} успешно сопротивляется (${label} ${save.roll}) — дух «${spirit.name}» не оказал эффекта.`;
      } else {
        text = this._applySpiritAbility(actor, target, spirit, check, result);
      }
    }
    this._magicLogResult(actor, { name: `Дух: ${spirit.name}` }, check, paid, text);
    result.text = text;
    this._finishCast(actor);
    return result;
  }

  _applySpiritAbility(actor, target, spirit, check, result) {
    const ability = spirit.ability;
    const extras = [];
    if (ability.kind === 'strike') {
      const roll = rollFormula(ability.formula, this.rng);
      const magicArmor = this._spellArmor(target);
      const hpDmg = Math.max(0, roll.total - magicArmor);
      const locRoll = rollDie(20, this.rng);
      const locKey = hitLocationFromRoll(target, locRoll);
      const loc = locationByKey(target, locKey);
      let applied = null;
      if (hpDmg > 0) applied = this._applyHpDamage(target, locKey, hpDmg, actor, { attackerCheck: check, forceFail: false });
      result.damage = roll.total; result.hpDamage = hpDmg; result.hitLocation = { key: locKey, name: loc?.name ?? locKey }; result.wound = applied;
      if (hpDmg > 0 && !target.conditions.dead) {
        if (ability.bleed) {
          if (target.flags?.undead) extras.push('кровотечение не действует на нежить');
          else { target.conditions.bleeding = true; extras.push('кровотечение'); }
        }
        if (ability.fatigue) { target.fatigue = Math.min(6, (target.fatigue || 0) + ability.fatigue); extras.push(`усталость +${ability.fatigue}`); }
        if (ability.root) { target.conditions.rootedTurns = Math.max(target.conditions.rootedTurns || 0, ability.root); extras.push(`удержание ${ability.root} х.`); }
        if (ability.blind) { target.conditions.blindedTurns = Math.max(target.conditions.blindedTurns || 0, ability.blind); extras.push(`слепота ${ability.blind} х.`); }
        if (ability.fear) { target.conditions.blockAttackTurns = Math.max(target.conditions.blockAttackTurns || 0, ability.fear); target.conditions.blockRangedTurns = Math.max(target.conditions.blockRangedTurns || 0, ability.fear); extras.push(`страх ${ability.fear} х.`); }
        if (ability.drainAp) { const before = target.ap.current; target.ap.current = Math.max(0, before - ability.drainAp); extras.push(`−${before - target.ap.current} ОД`); }
        if (ability.drainMp) {
          const take = Math.min(ability.drainMp, target.mp?.current ?? 0);
          if (take > 0) { target.mp.current -= take; actor.mp.current = Math.min(actor.mp.max, actor.mp.current + take); extras.push(`−${take} MP цели, анимисту +${take} MP`); }
        }
        if (ability.healSelf) {
          const locW = this._mostWoundedLocation(actor);
          const healed = locW ? this._restoreLocationHp(actor, locW, Math.floor(hpDmg / 2)) : 0;
          if (healed > 0) extras.push(`анимист +${healed} ОЗ`);
        }
      }
      const text = `${spirit.name}: ${ability.formula} = ${roll.total}${magicArmor ? ` − магическая броня ${magicArmor}` : ''} → ${hpDmg} ОЗ в ${loc?.name ?? locKey} (d20=${locRoll})${extras.length ? `; ${extras.join(', ')}` : ''}. Обычная броня и парирование не действуют.`;
      this._log({ type: 'damage', tone: hpDmg > 0 ? 'blood' : 'muted', actorId: target.uid, title: `Дух: ${spirit.name} → ${target.name}`, text });
      return text;
    }
    if (ability.kind === 'sap') {
      const apBefore = target.ap.current;
      target.ap.current = Math.max(0, apBefore - (ability.ap || 0));
      const take = Math.min(ability.mp || 0, target.mp?.current ?? 0);
      if (take > 0) { target.mp.current -= take; actor.mp.current = Math.min(actor.mp.max, actor.mp.current + take); }
      const text = `${spirit.name} истощает ${target.name}: −${apBefore - target.ap.current} ОД, −${take} MP (анимисту +${take} MP).`;
      this._log({ type: 'magic', tone: 'blood', actorId: target.uid, title: `Дух: ${spirit.name}`, text });
      return text;
    }
    if (ability.kind === 'fatigue') {
      const before = target.fatigue || 0;
      target.fatigue = Math.min(6, before + (ability.levels || 1));
      const text = `${spirit.name}: усталость ${target.name} +${target.fatigue - before} (теперь ${target.fatigue}).`;
      this._log({ type: 'magic', tone: 'blood', actorId: target.uid, title: `Дух: ${spirit.name}`, text });
      return text;
    }
    if (ability.kind === 'fear') {
      const turns = ability.turns || 1;
      target.conditions.blockAttackTurns = Math.max(target.conditions.blockAttackTurns || 0, turns);
      target.conditions.blockRangedTurns = Math.max(target.conditions.blockRangedTurns || 0, turns);
      const text = `${spirit.name}: ${target.name} охвачен страхом и не может атаковать и стрелять ${turns} свой следующий ход.`;
      this._log({ type: 'magic', tone: 'blood', actorId: target.uid, title: `Дух: ${spirit.name}`, text });
      return text;
    }
    if (ability.kind === 'blind') {
      const turns = ability.turns || 1;
      target.conditions.blindedTurns = Math.max(target.conditions.blindedTurns || 0, turns);
      const text = `${spirit.name}: ${target.name} ослеплён на ${turns} хода (−3 к навыкам в ближнем бою, −4 к дистанционным и Безнадёжно).`;
      this._log({ type: 'magic', tone: 'blood', actorId: target.uid, title: `Дух: ${spirit.name}`, text });
      return text;
    }
    if (ability.kind === 'root') {
      const turns = ability.turns || 1;
      target.conditions.rootedTurns = Math.max(target.conditions.rootedTurns || 0, turns);
      const text = `${spirit.name}: ${target.name} удерживается на месте ${turns} своих хода (не может двигаться и менять дистанцию).`;
      this._log({ type: 'magic', tone: 'blood', actorId: target.uid, title: `Дух: ${spirit.name}`, text });
      return text;
    }
    return `${spirit.name}: эффект не определён.`;
  }

  // ── Сводка магии для интерфейса ──

  magicInfo(actorId) {
    const actor = this.actor(actorId);
    if (!actor) return null;
    normalizeMagic(actor);
    const m = actor.magic;
    const eff = m.effects;
    const activeMystic = eff.filter((e) => e.school === 'mysticism');
    const rank = THEISM_RANKS.find((r) => r.id === m.theismRank) ?? THEISM_RANKS[0];
    const theismInt = Math.max(1, Math.floor(m.skills.devotion / 10));
    const invInt = Math.max(1, Math.floor(m.skills.invocation / 10));
    const limits = {
      theismIntensity: theismInt,
      bindingLimit: bindingLimit(m.skills.binding),
      shapingPool: Math.max(0, Math.ceil(m.skills.shaping / 10)),
      sorceryIntensity: invInt,
      mysticMaxIntensity: Math.floor(m.skills.mysticism / 20),
      mysticCapacity: Math.floor(m.skills.meditation / 10),
      mysticSum: activeMystic.reduce((s, e) => s + (e.intensity ?? 1), 0),
      mysticMaxActive: Math.floor((actor.stats.pow || 0) / 2),
      mysticActive: activeMystic.length,
    };
    const lists = {};
    for (const schoolDesc of SPELL_SCHOOLS) {
      const school = schoolDesc.id;
      lists[school] = Object.values(SPELL_LISTS[school]).map((spell) => {
        const known = m.spells[school].includes(spell.id);
        let reason = '';
        let costLabel = '';
        if (school === 'folk') {
          costLabel = '1 MP (крит — 0; крит. провал — 1d3)';
          if (!known) reason = 'Не изучено';
          else if (m.skills.folk <= 0) reason = 'Нет навыка «Народная магия»';
          else if (actor.mp.current < 1) reason = 'Недостаточно MP';
        } else if (school === 'theism') {
          const c = MIRACLE_RANK_COST[spell.rank] ?? 1;
          costLabel = `${c} MP из резерва преданности`;
          if (!known) reason = 'Не изучено';
          else if ((rank.level ?? 0) < c) reason = 'Недостаточный ранг в культе';
          else if (m.devotionReserve.current < c) reason = `В резерве преданности ${m.devotionReserve.current}/${m.devotionReserve.max} MP — нужно ${c}`;
        } else if (school === 'mysticism') {
          costLabel = `${spell.cost} MP`;
          if (!known) reason = 'Не изучено';
          else if (m.skills.mysticism <= 0) reason = 'Нет навыка «Мистицизм»';
          else if (limits.mysticMaxIntensity < (spell.intensity ?? 1)) reason = `Нужен Мистицизм ≥ ${(spell.intensity ?? 1) * 20}%`;
          else if (eff.some((e) => e.spellId === spell.id)) reason = 'Уже активно';
          else if (limits.mysticSum + (spell.intensity ?? 1) > limits.mysticCapacity) reason = `Нет медитативной вместимости (${limits.mysticSum}/${limits.mysticCapacity})`;
          else if (limits.mysticActive + 1 > limits.mysticMaxActive) reason = 'Достигнут предел активных талантов (POW/2)';
          else if (actor.mp.current < spell.cost) reason = `Недостаточно MP (${actor.mp.current}/${spell.cost})`;
        } else {
          costLabel = '1 MP + очки формирования';
          if (!known) reason = 'Не изучено';
          else if (m.skills.invocation <= 0) reason = 'Нет навыка «Призывание»';
          else if (actor.mp.current < 1) reason = 'Недостаточно MP';
        }
        return {
          id: spell.id, school, name: spell.name, desc: spell.desc, costLabel,
          known, available: !reason, reason, target: spell.target, rank: spell.rank, cost: spell.cost,
          intensity: school === 'theism' ? theismInt : school === 'sorcery' ? invInt : spell.intensity,
        };
      });
    }
    const spirits = m.spells.spirits.map((id) => {
      const sp = getSpirit(id);
      if (!sp) return null;
      let reason = '';
      if (m.skills.binding <= 0) reason = 'Нет навыка «Связывание»';
      else if (sp.pow > limits.bindingLimit) reason = `POW ${sp.pow} выше предела связывания ${limits.bindingLimit}`;
      else if (actor.mp.current < 1) reason = 'Недостаточно MP';
      return {
        id: sp.id, name: sp.name, type: sp.type, typeName: SPIRIT_TYPES[sp.type]?.name ?? sp.type,
        desc: sp.desc, pow: sp.pow, intensity: sp.intensity, hostile: sp.hostile,
        costLabel: '1 MP (крит — 0)', available: !reason, reason, known: true,
      };
    }).filter(Boolean);
    return {
      actorId: actor.uid, mp: { ...actor.mp }, reserve: { ...m.devotionReserve }, rankName: rank.name,
      skills: { ...m.skills }, limits, lists, spirits, effects: eff.map((e) => ({ ...e })),
    };
  }

  // ─────────────────────────── Укрытия, линия огня, толпа ───────────────────────────

  _coverAp(level) {
    return level === 'full' ? 8 : 5;
  }

  /** Укрытие цели от данного стрелка: частичное/полное, с учётом действия «Укрыться». */
  _coverAgainst(attacker, target) {
    const ax = attacker.pos.x, ay = attacker.pos.y, tx = target.pos.x, ty = target.pos.y;
    const taken = target.conditions.inCover?.key ?? null;
    let best = null;
    for (const o of this._obstacles()) {
      if (!o.cover || o.cover === 'none') continue;
      if (pointInObstacle(ax, ay, o)) continue; // стрелок прячется за тем же укрытием
      const proj = pointSegmentProjection(o.x, o.y, ax, ay, tx, ty);
      const onLine = proj.t > 0.04 && proj.t < 0.985 && segmentIntersectsObstacle(ax, ay, tx, ty, o, 0.22);
      const nearTarget = distancePointToObstacle(tx, ty, o) <= 1.2;
      const isTaken = Boolean(taken && taken === o.key && nearTarget);
      if (!nearTarget) continue;
      if (!onLine && !isTaken) continue;
      let level = o.cover === 'full' ? 'full' : 'half';
      // Приседание/действие «Укрыться» за частичным укрытием поднимает защиту до полной.
      if (isTaken) level = 'full';
      const cand = { level, ap: this._coverAp(level), key: o.key, material: o.cover, x: o.x, y: o.y, r: o.r ?? 0, kind: o.kind ?? 'circle', t: proj.t, taken: isTaken };
      if (!best || cand.t > best.t) best = cand;
    }
    return best ?? { level: 'none', ap: 0, key: null };
  }

  _locationCoveredBy(locKey, level) {
    if (level === 'full') return true;
    if (level !== 'half') return false;
    return ['rLeg', 'lLeg', 'abdomen', 'rFore', 'lFore', 'rear', 'front'].includes(locKey);
  }

  /** Проактивное действие «Укрыться»: свободное снятие укрытия или 1 ОД за вход в укрытие рядом. */
  takeCoverInfo(actorId) {
    const actor = this.actor(actorId);
    if (!actor) return { enabled: false, reason: 'Боец не найден' };
    if (actor.conditions.inCover) return { enabled: true, inCover: true, label: 'Покинуть укрытие (свободно)' };
    if (actor.conditions.prone || actor.conditions.grappledBy || actor.conditions.grappling) return { enabled: false, reason: 'Нельзя укрыться лёжа или в захвате' };
    const candidates = this._obstacles()
      .filter((o) => o.cover && o.cover !== 'none' && distancePointToObstacle(actor.pos.x, actor.pos.y, o) <= 0.95)
      .sort((a, b) => distancePointToObstacle(actor.pos.x, actor.pos.y, a) - distancePointToObstacle(actor.pos.x, actor.pos.y, b));
    if (!candidates.length) return { enabled: false, reason: 'Рядом нет укрытия (нужно вплотную к камню, дереву, стене или кругу препятствия)' };
    const o = candidates[0];
    return { enabled: true, inCover: false, obstacle: { ...o }, label: `Укрыться за препятствием (${o.cover === 'full' ? 'полное укрытие' : 'частичное → полное при приседании'}) · 1 ОД` };
  }

  takeCoverActive() {
    const actor = this._assertActive(this.state.activeActor);
    if (actor.conditions.inCover) {
      actor.conditions.inCover = null;
      this._log({ type: 'turn', tone: 'steel', actorId: actor.uid, title: `Покинуть укрытие: ${actor.name}`, text: 'Боец выходит из-за укрытия. Свободное действие.' });
      return { ok: true, left: true, label: 'Боец покинул укрытие.' };
    }
    const info = this.takeCoverInfo(actor.uid);
    if (!info.enabled) throw new BattleError(info.reason || 'Укрыться невозможно.');
    this._assertAP(actor, 1);
    this._spendAP(actor, 1);
    actor.conditions.inCover = { key: info.obstacle.key, cover: info.obstacle.cover, x: info.obstacle.x, y: info.obstacle.y, r: info.obstacle.r ?? 0, kind: info.obstacle.kind ?? 'circle', round: this.state.round };
    this._log({ type: 'turn', tone: 'steel', actorId: actor.uid, title: `Укрытие: ${actor.name}`, text: `${actor.name} укрывается за препятствием. Пока боец не двигается, дистанционные атаки через это укрытие считают его полностью укрытым (−1 ступень на бросок, укрытие поглощает до ${this._coverAp('full')} урона).` });
    this._completeActiveTurn(actor);
    return { ok: true, cover: { ...actor.conditions.inCover } };
  }

  _clearCoverOnMove(actor) {
    if (actor.conditions.inCover) actor.conditions.inCover = null;
    if (actor.conditions.crouching) actor.conditions.crouching = false;
  }

  // ─────────────────────────── Бой двумя оружиями ───────────────────────────

  /** Партнёр для второго оружия: свободная рука, не природное, на категорию меньше (или оба Маленькие). */
  _pairedPartners(actor, weaponUid) {
    const first = actor.weapons.find((w) => w.uid === weaponUid);
    if (!first || first.natural || first.kind !== 'melee' || first.fallbackUnarmed || first.hands?.length !== 1) return [];
    if (this.weaponUnavailable(actor, first)) return [];
    return actor.weapons.filter((w) => {
      if (w.uid === first.uid || w.natural || w.kind !== 'melee' || w.fallbackUnarmed || w.hands?.length !== 1) return false;
      if (w.hands[0] === first.hands[0]) return false;
      if (this.weaponUnavailable(actor, w)) return false;
      const smallOk = first.size === 0 && w.size === 0;
      return smallOk || Math.min(first.size, w.size) < Math.max(first.size, w.size);
    });
  }

  _hasPairedStyleTrait(actor, weapon) {
    const style = actor.styles.find((s) => s.id === weapon.styleId) ?? actor.styles.find((s) => s.unarmed) ?? null;
    return /Пан или пропал|парн(ое|ые|ая|ых)/i.test(style?.trait ?? '');
  }

  /** Стрельба в толпу/ближний бой: штраф и возможные посторонние цели. */
  _crowdInfo(attacker, target) {
    const ax = attacker.pos.x, ay = attacker.pos.y, tx = target.pos.x, ty = target.pos.y;
    const bystanders = [];
    for (const b of this.state.actors) {
      if (b.uid === attacker.uid || b.uid === target.uid || isOut(b)) continue;
      const nearTarget = geoDistance(b.pos, target.pos) <= 1.05;
      const proj = pointSegmentProjection(b.pos.x, b.pos.y, ax, ay, tx, ty);
      const onLine = proj.t > 0.04 && proj.t < 0.97 && proj.dist <= 0.9;
      if (nearTarget || onLine) bystanders.push({ uid: b.uid, name: b.name, nearTarget, onLine, distToLine: proj.dist });
    }
    if (!bystanders.length) return { penalty: 0, bystanders: [] };
    const nearMelee = bystanders.filter((b) => b.nearTarget).length;
    const penalty = bystanders.length >= 2 || nearMelee >= 2 ? 2 : 1;
    return { penalty, bystanders };
  }

  _strayCheckTargets(attacker, target, bystanders, isRanged) {
    const a = Math.hypot(attacker.pos.x - target.pos.x, attacker.pos.y - target.pos.y) || 1;
    const out = [];
    for (const b of bystanders) {
      if (!isRanged) continue;
      const bx = b.pos.x, by = b.pos.y;
      const nearTarget = geoDistance(b, target) <= 1.05;
      const proj = pointSegmentProjection(bx, by, attacker.pos.x, attacker.pos.y, target.pos.x, target.pos.y);
      const onLine = proj.t > 0.04 && proj.t < 0.97 && proj.dist <= 0.9;
      if (nearTarget || onLine) out.push(b);
    }
    return out;
  }

  // ─────────────────────────── Стойка, приседание, пассивный блок ───────────────────────────

  _guardPresets(actor, weapon) {
    const locs = actor.locations || [];
    if (weapon.kind === 'shield') {
      const humanoid = ['abdomen', 'chest', 'head', 'rArm', 'lArm'].every((key) => locs.some((l) => l.key === key));
      if (!humanoid) return [];
      const order = ['rLeg', 'lLeg', 'abdomen', 'chest', 'rArm', 'lArm', 'head'];
      const names = Object.fromEntries(locs.map((l) => [l.key, l.name]));
      const capacity = Math.min(order.length, weapon.passive * (actor.conditions.crouching ? 2 : 1));
      const windows = [];
      if (capacity <= 2) windows.push({ id: 'torso', from: 2 }, { id: 'low', from: 0 });
      else windows.push({ id: 'low', from: 0 }, { id: 'torso', from: 2 });
      if (capacity >= 4) windows.push({ id: 'high', from: Math.max(0, order.length - capacity) });
      const seen = new Set();
      const presets = [];
      const labels = {
        low: capacity <= 2 ? 'Ноги' : capacity <= 3 ? 'Низ' : capacity <= 4 ? 'Стена/низ' : capacity <= 5 ? 'Осадная стойка: низ и корпус' : 'Низ и корпус (присев)',
        torso: capacity <= 2 ? 'Корпус' : capacity <= 3 ? 'Верх' : capacity <= 4 ? 'Корпус' : capacity <= 5 ? 'Корпус и голова' : 'Корпус, руки и голова (присев)',
        high: 'Верх и голова (присев)',
      };
      for (const w of windows) {
        const keys = order.slice(w.from, w.from + capacity).filter((k) => names[k]);
        const sig = keys.join('|');
        if (!keys.length || seen.has(sig)) continue;
        seen.add(sig);
        presets.push({ id: w.id, label: `${labels[w.id]}: ${keys.map((k) => names[k]).join(', ')}`, locs: keys });
      }
      return presets;
    }
    // Обычное оружие ближнего боя: пассивно охраняет одну локацию.
    const n = Math.max(1, Math.min(locs.length, weapon.passive || 1));
    if (n === 1) {
      return locs.filter((l) => !l.noWound && l.key !== 'unarmed').map((l) => ({ id: `loc:${l.key}`, label: l.name, locs: [l.key] }));
    }
    return locs.slice(0, locs.length).map((l, i) => ({ id: `loc:${l.key}`, label: l.name, locs: locs.filter((x) => !x.noWound).slice(i, i + n).map((x) => x.key) })).filter((p) => p.locs.length);
  }

  _guardOption(actor, weapon) {
    if (!weapon || weapon.natural || weapon.kind === 'natural' || weapon.fallbackUnarmed || weapon.unarmed) return null;
    if (weapon.kind !== 'shield' && weapon.kind !== 'melee') return null;
    if (this.weaponUnavailable(actor, weapon)) return null;
    const presets = this._guardPresets(actor, weapon);
    if (!presets.length) return null;
    const capacity = weapon.kind === 'shield' ? Math.min(7, weapon.passive * (actor.conditions.crouching ? 2 : 1)) : Math.max(1, weapon.passive || 1);
    return { weaponUid: weapon.uid, weaponName: weapon.name, kind: weapon.kind, passive: capacity, basePassive: weapon.kind === 'shield' ? weapon.passive : Math.max(1, weapon.passive || 1), size: weapon.size, presets };
  }

  toggleCrouchActive() {
    const actor = this._assertActive(this.state.activeActor);
    actor.conditions.crouching = !actor.conditions.crouching;
    let guardNote = '';
    if (actor.guard) {
      const opt = this.guardOptions(actor.uid).find((g) => g.weaponUid === actor.guard.weaponUid);
      const preset = opt?.presets.find((p) => p.id === actor.guard.presetId)
        || (actor.conditions.crouching ? null : opt?.presets.find((p) => p.locs.includes(actor.guard.locs[0])));
      if (preset) { actor.guard.locs = [...preset.locs]; actor.guard.presetId = preset.id; guardNote = ` Стойка обновлена: ${preset.label}.`; }
      else { actor.guard = null; guardNote = ' Прежняя стойка снята — выберите новую.'; }
    }
    this._log({ type: 'turn', tone: 'steel', actorId: actor.uid, title: `${actor.conditions.crouching ? 'Присесть' : 'Выпрямиться'}: ${actor.name}`, text: `${actor.name} ${actor.conditions.crouching ? 'приседает: щит при пассивном блоке прикрывает вдвое больше локаций' : 'выпрямляется'}. Свободное действие.${guardNote}` });
    return { ok: true, crouching: actor.conditions.crouching, guard: actor.guard };
  }

  // ─────────────────────────── Конный бой ───────────────────────────

  mountInfo(actorId) {
    const actor = this.actor(actorId);
    if (!actor) return { enabled: false, reason: 'Боец не найден' };
    if (!actor.mount) return { enabled: false, reason: 'У бойца нет скакуна' };
    if (actor.conditions.mounted) return { enabled: true, mounted: true, reason: '', mountName: actor.mount.name, label: 'Спешиться (1 ОД)' };
    if (actor.conditions.prone) return { enabled: false, reason: 'Сначала встаньте на ноги' };
    if (actor.conditions.grappledBy || actor.conditions.grappling) return { enabled: false, reason: 'Нельзя сесть в седло в захвате' };
    if (isOut(actor)) return { enabled: false, reason: 'Боец выведен из строя' };
    return { enabled: true, mounted: false, reason: '', mountName: actor.mount.name, label: `Сесть в седло: ${actor.mount.name} (1 ОД)` };
  }

  mountActive() {
    const actor = this._assertActive(this.state.activeActor);
    const info = this.mountInfo(actor.uid);
    if (!info.enabled) throw new BattleError(info.reason || 'Сесть в седло нельзя.');
    if (info.mounted) throw new BattleError('Боец уже верхом.');
    this._assertAP(actor, 1);
    this._spendAP(actor, 1);
    actor.conditions.mounted = true;
    actor.conditions.crouching = false;
    actor.conditions.inCover = null;
    actor.conditions.braced = false;
    if (actor.guard) actor.guard = null;
    const m = actor.mount;
    this._log({
      type: 'turn', tone: 'steel', actorId: actor.uid, title: `Верхом: ${actor.name}`,
      text: `${actor.name} садится на ${m.name}. Скорость — ${m.move} м; боевой стиль без черты «Конный бой»/«Копейщик на звере» ограничен навыком Верховой езды (${actor.riding}%). По пешему противнику локация попадания бросается d10+10.`,
    });
    this._completeActiveTurn(actor);
    return { ok: true, mounted: true };
  }

  dismountActive() {
    const actor = this._assertActive(this.state.activeActor);
    if (!actor.conditions.mounted) throw new BattleError('Боец не верхом.');
    this._assertAP(actor, 1);
    this._spendAP(actor, 1);
    actor.conditions.mounted = false;
    this._log({ type: 'turn', tone: 'steel', actorId: actor.uid, title: `Спешился: ${actor.name}`, text: `${actor.name} сходит с ${actor.mount?.name ?? 'скакуна'} на землю.` });
    this._completeActiveTurn(actor);
    return { ok: true, mounted: false };
  }

  _snapshotTurnConditions(actor) {
    const c = actor.conditions;
    actor.turnStart = {
      blockAttackTurns: c.blockAttackTurns || 0,
      blockCastTurns: c.blockCastTurns || 0,
      blockRangedTurns: c.blockRangedTurns || 0,
      blindedTurns: c.blindedTurns || 0,
      rootedTurns: c.rootedTurns || 0,
      stunnedLimbs: { ...(c.stunnedLimbs || {}) },
    };
  }

  _tickTurnConditions(actor) {
    const c = actor.conditions;
    // Состояния, наложенные на бойца в его же текущий ход (например, «Ослепить» или «Выманить на перерастяжку»),
    // должны действовать до конца его следующего хода, а не сгорать сразу при завершении этого.
    const start = actor.turnStart ?? null;
    const unchanged = (key) => !start || start[key] === c[key];
    if (c.blockAttackTurns > 0 && unchanged('blockAttackTurns')) c.blockAttackTurns = Math.max(0, c.blockAttackTurns - 1);
    if (c.blockCastTurns > 0 && unchanged('blockCastTurns')) c.blockCastTurns = Math.max(0, c.blockCastTurns - 1);
    if (c.blockRangedTurns > 0 && unchanged('blockRangedTurns')) c.blockRangedTurns = Math.max(0, c.blockRangedTurns - 1);
    if (c.blindedTurns > 0 && unchanged('blindedTurns')) c.blindedTurns = Math.max(0, c.blindedTurns - 1);
    if (c.rootedTurns > 0 && unchanged('rootedTurns')) c.rootedTurns = Math.max(0, c.rootedTurns - 1);
    for (const [loc, turns] of Object.entries(c.stunnedLimbs || {})) {
      if (start && start.stunnedLimbs?.[loc] !== turns) continue;
      if (turns <= 1) delete c.stunnedLimbs[loc];
      else c.stunnedLimbs[loc] = turns - 1;
    }
    actor.turnStart = null;
  }

  _completeActiveTurn(actor) {
    const s = this.state;
    if (s.flurry?.actorId === actor.uid) s.flurry = null;
    if (s.finished) {
      s.activeActor = null;
      return;
    }
    if (s.activeActor !== actor.uid) return;
    actor.actedThisCycle = true;
    s.actedThisCycle[actor.uid] = true;
    this._tickTurnConditions(actor);
    s.activeActor = null;
    if (this._evaluateVictory()) return;
    this._nextTurn();
  }

  _clearFlurryFor(actor) {
    if (this.state.flurry?.actorId === actor.uid) this.state.flurry = null;
  }

  _cleanupPendingRiposte() {
    const rp = this.state.pendingRiposte;
    if (!rp) return;
    const attacker = this.actor(rp.attackerId);
    const target = this.actor(rp.targetId);
    if (!attacker || !target || isOut(attacker) || isOut(target)) this.state.pendingRiposte = null;
  }

  flurryInfo(actorId) {
    const flurry = this.state.flurry;
    if (!flurry || flurry.actorId !== actorId) return { active: false };
    const target = this.actor(flurry.targetId);
    return { active: true, targetId: flurry.targetId, targetName: target?.name ?? 'цель', round: flurry.round };
  }

  /** Завершает Шквал, не тратя ОД и не давая дополнительной атаки. */
  finishFlurryActive() {
    const actor = this._assertActive(this.state.activeActor);
    if (this.state.flurry?.actorId !== actor.uid) throw new BattleError('Шквал сейчас не активен.');
    this.state.flurry = null;
    this._log({ type: 'turn', tone: 'steel', actorId: actor.uid, title: `Шквал завершён: ${actor.name}`, text: 'Боец заканчивает серию безоружных ударов.' });
    this._completeActiveTurn(actor);
    return { ok: true };
  }

  _assertActive(actorId, { allowRiposte = false } = {}) {
    const actor = this.actor(actorId);
    if (!actor) throw new BattleError('Боец не найден.');
    if (this.state.finished) throw new BattleError('Бой уже завершён.');
    if (this.state.activeActor !== actor.uid) throw new BattleError('Сейчас не ход этого бойца.');
    if (isOut(actor)) throw new BattleError('Боец не может действовать.');
    if (!allowRiposte && this.state.pendingRiposte?.targetId === actor.uid) {
      throw new BattleError('Сначала отразите Ремиз: противник проводит добивающую атаку.');
    }
    return actor;
  }

  _assertAP(actor, cost = 1) {
    if (actor.ap.current < cost) throw new BattleError('Недостаточно Очков действий.');
  }

  _spendAP(actor, cost = 1) {
    this._assertAP(actor, cost);
    actor.ap.current -= cost;
    if (actor.ap.current <= 0) actor.delaying = false;
  }

  _addFatigue(actor, delta, log = true) {
    const before = actor.fatigue;
    actor.fatigue = clamp(actor.fatigue + delta, 0, 9);
    if (actor.fatigue >= 7) {
      actor.conditions.incapacitated = true;
      actor.ap.current = 0;
    }
    if (actor.fatigue >= 8) actor.conditions.unconscious = true;
    if (actor.fatigue >= 9) {
      actor.conditions.dead = true;
      actor.ap.current = 0;
    }
    if (actor.fatigue >= 7) actor.ap.max = 0;
    else actor.ap.max = Math.max(0, actor.apBase + fatigueInfo(actor.fatigue).ap);
    if (actor.ap.current > actor.ap.max) actor.ap.current = actor.ap.max;
    return actor.fatigue !== before;
  }

  // ─────────────────────────── доступность оружия и защита ───────────────────────────

  _obstacles() {
    const map = this.map;
    if (!this._obstacleCache || this._obstacleCache.map !== map) {
      this._obstacleCache = { map, list: obstaclesFromBlocked(map) };
    }
    return this._obstacleCache.list;
  }

  _isLimbLoc(locKey, actor = null) {
    if (actor) {
      const loc = locationByKey(actor, locKey);
      if (loc) return loc.type === 'limb';
    }
    return /^(rArm|lArm|rLeg|lLeg|rFore|lFore)$/.test(String(locKey || ''));
  }

  _entangledLeg(actor) {
    const e = actor.conditions.entangled;
    return Boolean(e && /^(rLeg|lLeg|rFore|lFore)$/.test(e.loc || ''));
  }

  _bodyPenalty(actor) {
    const c = actor.conditions;
    if (c.grappledBy && !this._isLimbLoc(c.grappledLoc, actor)) return true;
    if (c.entangled && !this._isLimbLoc(c.entangled.loc, actor)) return true;
    return false;
  }

  /** Штрафы от вонзённого оружия по таблице «Эффекты пронзания»: ступень зависит от SIZ жертвы и размера оружия. */
  _impalePenalty(actor) {
    let grade = 0;
    let worst = null;
    const row = Math.max(0, Math.floor((Math.max(1, Number(actor.stats.siz) || 1) - 1) / 10));
    for (const owner of this.state.actors) {
      for (const w of owner.weapons || []) {
        if (w.embeddedIn !== actor.uid) continue;
        const d = (w.size ?? 0) - row;
        // Таблица: разница размеров 2+ — «Недееспособный» (трактуем как «Безнадёжно», −4), далее −3, −2, −1.
        const g = d >= 2 ? -4 : d === 1 ? -3 : d === 0 ? -2 : d === -1 ? -1 : 0;
        if (g < grade) { grade = g; worst = w; }
      }
    }
    return { grade, weapon: worst };
  }

  _weaponHandsUnavailable(actor, weapon) {
    if (weapon.natural || weapon.fallbackUnarmed) return false;
    const e = actor.conditions.entangled;
    for (const hand of weapon.hands || []) {
      if (actor.conditions.disabledLimbs?.[hand]) return true;
      if ((actor.conditions.stunnedLimbs?.[hand] || 0) > 0) return true;
      if (e && e.loc === hand) return true;
    }
    return false;
  }

  weaponUnavailable(actor, weapon, { ignoreGuard = false } = {}) {
    if (!weapon) return true;
    if (weapon.broken || weapon.dropped) return true;
    if (weapon.embeddedIn) return true;
    if (weapon.grabbedBy) return true;
    if (weapon.entanglingTarget) return true;
    if (this._weaponHandsUnavailable(actor, weapon)) return true;
    if (actor.conditions.grappling && !weapon.fallbackUnarmed && !weapon.natural && (weapon.hands?.length || 0) > 1) return true;
    return false;
  }

  weaponParryAvailable(actor, weapon, incomingWeapon = null, { distance = null } = {}) {
    if (this.weaponUnavailable(actor, weapon)) return false;
    if (weapon.canParry === false) return false;
    if (weapon.kind === 'ranged' && !weapon.natural) return false;
    if (incomingWeapon && (incomingWeapon.kind === 'ranged' || incomingWeapon.ranged) && !(weapon.properties || []).includes('rangedParry')) {
      // «Отсечение стрел» позволяети парировать снаряды любым оружием и голыми руками.
      if (!this._hasMagicMod(actor, 'deflect')) return false;
    }
    if (distance !== null && incomingWeapon && incomingWeapon.kind !== 'ranged' && !incomingWeapon.ranged) {
      // Без оружия можно парировать, только если боец может дотянуться до атакующего (в пределах вытянутой руки).
      if ((weapon.fallbackUnarmed || weapon.unarmed) && distance > reachRadius(0) + 0.03) return false;
      // Слишком длинное оружие в тесном бою не успевает парировать короткое.
      const wCat = weapon.reach ?? 0;
      const inCat = incomingWeapon.reach ?? 0;
      if (wCat - inCat >= 2 && distance <= reachRadius(inCat) + 0.03) return false;
    }
    return true;
  }

  _parryWeapon(actor, weaponUid) {
    const w = actor.weapons.find((x) => x.uid === weaponUid);
    if (!w) throw new BattleError('Оружие для парирования не найдено.');
    return w;
  }

  styleFor(actor, weapon) {
    let style;
    if (weapon?.fallbackUnarmed || weapon?.unarmed) {
      const special = actor.styles.find((s) => s.unarmed || s.id === '__unarmed');
      if (special) return special;
      style = { id: '__unarmed', name: 'Бой без оружия', value: Math.max(actor.skills.unarmed ?? 0, actor.stats.str + actor.stats.dex) };
    } else {
      style = actor.styles.find((s) => s.id === weapon.styleId) ?? actor.styles[0] ?? { id: 'none', name: 'Боевой стиль', value: actor.stats.str + actor.stats.dex };
    }
    if (actor.conditions?.mounted && !/Конный бой|Копейщик на звере/i.test(style.trait ?? '')) {
      const ride = Math.max(0, Number(actor.riding) || 0);
      if (style.value > ride) return { ...style, value: ride, ridingCapped: true };
    }
    return style;
  }

  /** Боевой стиль, пригодный для парирования любым доступным оружием. */
  bestParryStyleValue(actor) {
    let best = 0;
    for (const w of actor.weapons) {
      if (this.weaponParryAvailable(actor, w)) best = Math.max(best, this.styleFor(actor, w).value);
    }
    return best;
  }

  _legsBlocked(actor) {
    const c = actor.conditions;
    const keys = new Set([...Object.keys(c.disabledLimbs || {}), ...Object.keys(c.stunnedLimbs || {})]);
    for (const loc of keys) {
      if (/(rLeg|lLeg|rFore|lFore)$/.test(loc)) return true;
    }
    return false;
  }

  _baseConditionGrade(actor, { ranged = false, rangedDefense = false, blindIsHopeless = false } = {}) {
    let grade = Math.min(fatigueGrade(actor.fatigue), 0);
    if (actor.encumbrance === 'burdened') grade = Math.min(grade, -1);
    if (actor.encumbrance === 'overloaded') grade = Math.min(grade, -2);
    if (actor.conditions.prone) grade = Math.min(grade, ranged ? -3 : -2);
    if (actor.conditions.blindedTurns > 0) grade = Math.min(grade, (ranged && blindIsHopeless) ? -4 : -3);
    if (this._bodyPenalty(actor)) grade = Math.min(grade, -1);
    const impale = this._impalePenalty(actor);
    if (impale.grade < 0) grade = Math.min(grade, impale.grade);
    return grade;
  }

  _rangedGradeDetails(attacker, target, weapon) {
    const distance = geoDistance(attacker.pos, target.pos);
    const band = rangeBand(distance, weapon);
    let base = this._baseConditionGrade(attacker, { ranged: true, blindIsHopeless: true });
    if (target.conditions.prone) base = Math.min(base, -2);
    let range = 0;
    if (band !== 'out') range = rangeGrade(distance, target.stats.siz);
    let aim = attacker.aimed ? 1 : 0;
    let grade = clamp(base + range + aim, -4, 2);
    return { distance, band, base, range, aim, grade };
  }

  _meleeGradeDetails(attacker) {
    return { grade: this._baseConditionGrade(attacker, { ranged: false }) };
  }

  /**
   * Встречный бросок, в котором одна сторона уже бросила (например, в основном обмене):
   * пересчитывает штраф навыка >100% для обоих и возвращает { attacker: существующая сторона, defender: новая сторона }.
   */
  _opposedRecheck(existing, next) {
    return opposedCheck(existing.baseSkill ?? existing.skill ?? 0, next.skill ?? 0, this.rng, {
      attGrade: existing.grade ?? 0,
      defGrade: next.grade ?? 0,
      attFixedRoll: existing.roll,
    });
  }

  _skillWithCondition(value, grade) {
    const factor = grade >= 2 ? 2 : grade === 1 ? 1.5 : grade === -1 ? 2 / 3 : grade === -2 ? 0.5 : grade === -3 ? 0.1 : grade <= -4 ? 0 : 1;
    return Math.max(0, Math.round(value * factor));
  }

  /** Максимальная категория досягаемости доступного рукопашного оружия (включая fists). */
  _maxMeleeReachCategory(actor) {
    let cat = 0;
    for (const w of actor.weapons) {
      if (w.kind === 'ranged') continue;
      if (this.weaponUnavailable(actor, w)) continue;
      cat = Math.max(cat, w.reach ?? 0);
    }
    return cat;
  }

  _longestMeleeWeapon(actor) {
    let best = null;
    for (const w of actor.weapons) {
      if (w.kind === 'ranged' || w.natural || w.fallbackUnarmed) continue;
      if (this.weaponUnavailable(actor, w)) continue;
      if (!best || (w.reach ?? 0) > (best.reach ?? 0) || ((w.reach ?? 0) === (best.reach ?? 0) && w.size > best.size)) best = w;
    }
    return best;
  }

  /** Взаимное положение пары по правилам досягаемости (разница в 2+ ступени). */
  _meleeAttackMode(attacker, target, weapon) {
    const d = geoDistance(attacker.pos, target.pos);
    const wCat = weapon.reach ?? 0;
    const tCat = this._maxMeleeReachCategory(target);
    const wR = reachRadius(wCat);
    const tR = reachRadius(tCat);
    const diff = wCat - tCat;
    const base = { distance: d, wCat, tCat, wR, tR, diff };
    if (diff >= 2) {
      if (d <= tR + 0.03) return { ...base, mode: 'haft' };
      if (d <= wR + 0.03) return { ...base, mode: 'normal' };
      return { ...base, mode: 'out' };
    }
    if (diff <= -2) {
      if (d <= wR + 0.03) return { ...base, mode: 'normal' };
      if (d <= tR + 0.03) return { ...base, mode: 'heldAtBay', targetWeapon: this._longestMeleeWeapon(target) };
      return { ...base, mode: 'out' };
    }
    if (d <= Math.max(wR, tR) + 0.03) return { ...base, mode: 'normal' };
    return { ...base, mode: 'out' };
  }

  /** Профиль стеснённого длинного оружия: удар древком/рукоятью 1d3+1, размер и досягаемость снижены. */
  _constrainedProfile(weapon, modeInfo) {
    return {
      ...weapon,
      name: `${weapon.name} (древком)`,
      damage: '1d3+1',
      size: Math.max(0, (weapon.size ?? 0) - modeInfo.diff),
      reach: Math.max(0, modeInfo.wCat - modeInfo.diff),
      effects: [],
      properties: [],
      constrained: true,
      originalName: weapon.name,
      ranged: undefined,
    };
  }

  /** Проверяет, как именно можно ударить этим оружием: по телу, древком или по оружию. */
  _attackProfileFor(attacker, target, baseWeapon, targetPart = 'body') {
    if (baseWeapon.kind === 'ranged' || baseWeapon.ranged) {
      if (targetPart !== 'body') return { ok: false, reason: 'Дистанционное оружие бьёт только по телу цели.' };
      return { ok: true, profile: baseWeapon, targetPart: 'body', mode: 'ranged', delivery: 'ranged' };
    }
    const modeInfo = this._meleeAttackMode(attacker, target, baseWeapon);
    if (modeInfo.mode === 'normal') {
      if (targetPart === 'weapon') return { ok: false, reason: 'Цель не удерживает вас на расстоянии — удар по телу доступнее.' };
      return { ok: true, profile: baseWeapon, targetPart: 'body', mode: 'normal', delivery: 'melee', modeInfo };
    }
    if (modeInfo.mode === 'haft') {
      if (targetPart === 'weapon') return { ok: false, reason: 'В тесном бою длинное оружие уже не удерживает дистанцию.' };
      return { ok: true, profile: this._constrainedProfile(baseWeapon, modeInfo), targetPart: 'body', mode: 'haft', delivery: 'melee', modeInfo };
    }
    if (modeInfo.mode === 'heldAtBay') {
      if (targetPart === 'weapon' && modeInfo.targetWeapon) {
        return { ok: true, profile: baseWeapon, targetPart: 'weapon', targetWeapon: modeInfo.targetWeapon, mode: 'weapon', delivery: 'melee', modeInfo };
      }
      return {
        ok: false,
        modeInfo,
        reason: modeInfo.targetWeapon
          ? 'Цель удерживает вас на длине оружия: сблизьтесь или атакуйте её оружие'
          : 'Цель удерживает вас на длине природного оружия: сблизьтесь действием «Изменить дистанцию» или достаньте дальнобойное оружие',
      };
    }
    return {
      ok: false,
      modeInfo,
      reason: `Вне досягаемости (${modeInfo.distance.toFixed(1)} м; предел — ${Math.max(modeInfo.wR, modeInfo.tR).toFixed(1)} м)`,
    };
  }

  /** Подробности всех атак активного бойца по выбранной цели. */
  attackOptions(attackerId, targetId) {
    const actor = this.actor(attackerId);
    const target = this.actor(targetId);
    if (!actor || !target) return [];
    const out = [];
    const dist = geoDistance(actor.pos, target.pos);
    const baseBlock = actor.conditions.blockAttackTurns > 0 ? 'Оглушение или Натиск: в этот ход нельзя атаковать' : '';
    for (const weapon of actor.weapons) {
      const style = this.styleFor(actor, weapon);
      const isRanged = weapon.kind === 'ranged' || Boolean(weapon.ranged);
      const base = {
        weaponUid: weapon.uid,
        weaponId: weapon.weaponId,
        name: weapon.name,
        label: weapon.name,
        kind: isRanged ? 'ranged' : 'melee',
        styleName: style.name,
        baseSkill: style.value,
        enabled: false,
        reason: '',
        skill: style.value,
        grade: 0,
        gradeText: '',
        distance: dist,
        band: null,
        damagePreview: weapon.damage,
        targetPart: 'body',
        key: `${weapon.uid}:body`,
        constrained: false,
        unarmed: Boolean(weapon.fallbackUnarmed || weapon.unarmed || weapon.weaponId === 'unarmedStrike'),
        fallbackUnarmed: Boolean(weapon.fallbackUnarmed),
        worldRadius: reachRadius(weapon.reach ?? 0),
      };
      const push = (info) => { out.push(info); };
      const blockedReason = baseBlock || (this.weaponUnavailable(actor, weapon) ? this._weaponUnavailableReason(actor, weapon) : '');
      if (blockedReason) {
        push({ ...base, reason: blockedReason });
        continue;
      }
      if (isRanged) {
        if (weapon.loaded === false) {
          const need = this._effectiveReload(weapon);
          push({ ...base, reason: weapon.reloadProgress > 0 ? `Перезаряжается (${weapon.reloadProgress}/${need})` : 'Не заряжено — нужно действие «Приготовить оружие»' });
          continue;
        }
        if (actor.conditions.blockRangedTurns > 0) {
          push({ ...base, reason: `Прижат огнём: нельзя стрелять ещё ${actor.conditions.blockRangedTurns} ход(ов)` });
          continue;
        }
        const gd = this._rangedGradeDetails(actor, target, weapon);
        const info = {
          ...base,
          enabled: true,
          grade: gd.grade,
          gradeText: gradeLabel(gd.grade),
          skill: this._skillWithCondition(style.value, gd.grade),
          distance: gd.distance,
          band: gd.band,
          rangeNote: gd.band === 'close' ? 'близкая' : gd.band === 'effective' ? 'эффективная' : 'дальняя (урон вдвое)',
          aimed: Boolean(actor.aimed),
          rangeGrade: gd.range,
          baseGrade: gd.base,
          cover: this._coverAgainst(actor, target),
        };
        if (gd.band === 'out') { info.enabled = false; info.reason = `Вне дальности (${gd.distance.toFixed(1)} м > ${weapon.ranged.range[2]} м)`; }
        else if (gd.grade <= -4) { info.enabled = false; info.reason = 'Слишком трудно (Безнадёжно)'; }
        push(info);
        continue;
      }
      const gd = this._meleeGradeDetails(actor);
      const skill = this._skillWithCondition(style.value, gd.grade);
      const bodyInfo = this._attackProfileFor(actor, target, weapon, 'body');
      if (bodyInfo.ok) {
        push({
          ...base,
          enabled: true,
          label: bodyInfo.mode === 'haft' ? bodyInfo.profile.name : weapon.name,
          constrained: bodyInfo.mode === 'haft',
          damagePreview: bodyInfo.profile.damage,
          grade: gd.grade,
          gradeText: gradeLabel(gd.grade),
          skill,
          reachNote: bodyInfo.mode === 'haft'
            ? 'Тесный бой: удар древком 1d3+1; размер оружия снижен, особые эффекты оружия недоступны'
            : `${REACH_CATEGORY_NAMES[weapon.reach ?? 0]}`,
        });
      } else {
        push({
          ...base,
          enabled: false,
          reason: bodyInfo.reason,
          grade: 0,
          gradeText: '',
          skill: 0,
        });
        if (bodyInfo.modeInfo?.mode === 'heldAtBay') {
          const wpInfo = this._attackProfileFor(actor, target, weapon, 'weapon');
          if (wpInfo.ok) {
            push({
              ...base,
              key: `${weapon.uid}:weapon`,
              targetPart: 'weapon',
              targetWeaponUid: wpInfo.targetWeapon.uid,
              name: weapon.name,
              label: `${weapon.name} → ${wpInfo.targetWeapon.name}`,
              enabled: true,
              reason: '',
              grade: gd.grade,
              gradeText: gradeLabel(gd.grade),
              skill,
              reachNote: `Удар по оружию «${wpInfo.targetWeapon.name}»: до тела не дотянуться, но его оружие — в зоне удара`,
            });
          }
        }
      }
      if ((weapon.properties || []).includes('thrown')) {
        const range = weapon.thrownRange || [5, 10, 20];
        const thrownProfile = {
          ...weapon,
          name: `${weapon.name} (бросок)`,
          ranged: { range, reload: 1, usesDm: true, power: 0, impaleSize: weapon.size },
        };
        const td = this._rangedGradeDetails(actor, target, thrownProfile);
        const tInfo = {
          ...base,
          key: `${weapon.uid}:thrown`,
          kind: 'ranged',
          thrown: true,
          name: `${weapon.name} — бросок`,
          label: `${weapon.name} — бросок`,
          targetPart: 'body',
          enabled: true,
          reason: '',
          grade: td.grade,
          gradeText: gradeLabel(td.grade),
          skill: this._skillWithCondition(style.value, td.grade),
          distance: td.distance,
          band: td.band,
          rangeNote: `${td.band === 'close' ? 'близкая' : td.band === 'effective' ? 'эффективная' : 'дальняя (урон вдвое)'} дистанция броска · добавляет Модификатор урона`,
        };
        if (td.band === 'out') { tInfo.enabled = false; tInfo.reason = `Вне дальности броска (${td.distance.toFixed(1)} м > ${range[2]} м)`; }
        else if (td.grade <= -4) { tInfo.enabled = false; tInfo.reason = 'Слишком трудно (Безнадёжно)'; }
        push(tInfo);
      }
    }
    const flurry = this.state.flurry;
    if (actor.conditions.noOffenseRound === this.state.round) {
      return out.map((info) => ({ ...info, enabled: false, reason: 'Внезапность: до конца раунда нельзя совершать наступательные действия' }));
    }
    if (actor.conditions.outmaneuveredBy === target.uid && actor.conditions.outmaneuveredRound === this.state.round) {
      return out.map((info) => ({ ...info, enabled: false, reason: 'Вы перехитрены: до конца раунда не можете атаковать этого противника' }));
    }
    if (flurry && flurry.actorId === attackerId) {
      const pairedPartner = (info) => {
        if (!flurry.paired || !flurry.lastWeaponUid) return false;
        if (info.weaponUid === flurry.lastWeaponUid) return false;
        const w = actor.weapons.find((x) => x.uid === info.weaponUid);
        if (!w) return false;
        const partners = this._pairedPartners(actor, flurry.lastWeaponUid);
        return partners.some((p) => p.uid === w.uid) && this._hasPairedStyleTrait(actor, w);
      };
      return out
        .filter((info) => info.enabled && info.targetPart === 'body' && info.kind !== 'ranged' && (info.fallbackUnarmed || pairedPartner(info)))
        .map((info) => ({ ...info, flurry: true, reachNote: info.fallbackUnarmed ? 'Шквал: дополнительная безоружная атака (1 ОД)' : `Шквал: дополнительная атака вторым оружием (${info.label}) · 1 ОД` }));
    }
    return out;
  }

  _weaponUnavailableReason(actor, weapon) {
    if (weapon.broken) return 'Оружие сломано';
    if (weapon.dropped) return 'Оружие выбито';
    if (weapon.embeddedIn) return `Вонзено в ${this.actor(weapon.embeddedIn)?.name ?? 'цель'} — нужно извлечь`;
    if (weapon.grabbedBy) return 'Захвачено противником — нужно вырвать';
    if (weapon.entanglingTarget) return `Удерживает опутанного: ${this.actor(weapon.entanglingTarget)?.name ?? 'противник'}`;
    if (!weapon.natural) {
      for (const hand of weapon.hands || []) {
        const loc = locationByKey(actor, hand);
        if (actor.conditions.disabledLimbs?.[hand]) return `${loc?.name ?? 'Рука'} не действует`;
        if ((actor.conditions.stunnedLimbs?.[hand] || 0) > 0) return `${loc?.name ?? 'Рука'} оглушена`;
        if (actor.conditions.entangled?.loc === hand) return `${loc?.name ?? 'Рука'} опутана`;
      }
      if (actor.conditions.grappling && (weapon.hands?.length || 0) > 1) return 'Руки заняты захватом — двуручное оружие недоступно';
    }
    return 'Недоступно';
  }

  /** Варианты реакции для входящей атаки (для окна защитника). */
  defenseOptions(exchange) {
    const target = this.actor(exchange.targetId);
    const attacker = this.actor(exchange.attackerId);
    const baseWeapon = attacker.weapons.find((w) => w.uid === exchange.weaponUid);
    if (target.conditions.surprised) {
      return {
        options: [], surprised: true, grade: 0,
        incomingName: baseWeapon?.name ?? 'атака',
        incomingKind: exchange.isRanged || exchange.thrown || baseWeapon?.kind === 'ranged' ? 'ranged' : 'melee',
        distance: geoDistance(attacker.pos, target.pos),
        targetPart: exchange.targetPart ?? 'body',
        profile: baseWeapon,
      };
    }
    let profileInfo = baseWeapon ? this._attackProfileFor(attacker, target, baseWeapon, exchange.targetPart ?? 'body') : { ok: false };
    if (exchange.thrown && baseWeapon) {
      const range = baseWeapon.thrownRange || [5, 10, 20];
      profileInfo = {
        ok: true, targetPart: 'body', mode: 'ranged', delivery: 'ranged',
        profile: {
          ...baseWeapon, name: `${baseWeapon.name} (бросок)`, thrown: true,
          ranged: { range, reload: 1, usesDm: true, power: 0, impaleSize: baseWeapon.size },
        },
      };
    }
    const incoming = profileInfo.ok ? profileInfo.profile : baseWeapon;
    const distance = geoDistance(attacker.pos, target.pos);
    const grade = this._baseConditionGrade(target, { ranged: false });
    const options = [];
    for (const w of target.weapons) {
      if (!this.weaponParryAvailable(target, w, incoming, { distance })) continue;
      const style = this.styleFor(target, w);
      const skill = this._skillWithCondition(style.value, grade);
      const unarmed = Boolean(w.fallbackUnarmed || w.unarmed);
      options.push({
        type: 'parry',
        weaponUid: w.uid,
        name: unarmed ? 'Парировать без оружия' : w.kind === 'shield' ? `Прикрыться: ${w.name}` : `Парировать: ${w.name}`,
        short: w.name,
        skill,
        baseSkill: style.value,
        grade,
        gradeText: gradeLabel(grade),
        note: unarmed ? `Боевой стиль «${style.name}» · размер ${sizeLabel(w.size)} · только вплотную` : `Боевой стиль «${style.name}» · размер ${sizeLabel(w.size)}`,
      });
    }
    const evadeBase = target.skills.evade ?? 0;
    const evadeSkill = this._skillWithCondition(evadeBase, grade);
    if (!target.conditions.grappledBy && !target.conditions.entangled) {
      options.push({
        type: 'evade',
        name: 'Уклониться',
        short: 'Уклонение',
        skill: evadeSkill,
        baseSkill: evadeBase,
        grade,
        gradeText: gradeLabel(grade),
        note: `Уклонение${target.conditions.prone ? ' · уже лежит' : (target.locations.some((l) => l.key === 'rArm') && target.locations.some((l) => l.key === 'lArm')) ? ' · после уклонения вы окажетесь лежащим' : ' · нечеловекообразный: падаете только при провале броска'} · размер вашего оружия не важен`,
      });
    }
    const incomingName = profileInfo.ok
      ? (profileInfo.mode === 'haft' ? incoming.name : baseWeapon.name)
      : (baseWeapon?.name ?? 'атака');
    return {
      options,
      grade,
      incomingName: profileInfo.mode === 'weapon' ? `${incomingName} → ${profileInfo.targetWeapon?.name}` : incomingName,
      incomingKind: profileInfo.delivery === 'ranged' || exchange.isRanged || exchange.thrown || baseWeapon?.kind === 'ranged' ? 'ranged' : 'melee',
      distance,
      targetPart: exchange.targetPart ?? 'body',
      profile: incoming,
    };
  }

  // ─────────────────────────── бросок атаки/защиты ───────────────────────────

  attackRoll({ attackerId, targetId, weaponUid, targetPart = 'body', defense = { type: 'none' }, thrown = false }) {
    const s = this.state;
    if (s.pendingExchange) throw new BattleError('Сначала завершите текущий обмен ударами.');
    const attacker = this._assertActive(attackerId);
    const target = this.actor(targetId);
    if (!target) throw new BattleError('Цель не найдена.');
    if (target.uid === attacker.uid) throw new BattleError('Нельзя атаковать себя.');
    if (target.side === attacker.side) throw new BattleError('Нельзя атаковать союзника.');
    if (isOut(target)) throw new BattleError('Цель уже выведена из боя.');
    if (attacker.conditions.outmaneuveredBy === target.uid && attacker.conditions.outmaneuveredRound === this.state.round) {
      throw new BattleError('Вы перехитрены: до конца раунда не можете атаковать этого противника.');
    }
    if (attacker.conditions.noOffenseRound === s.round) {
      throw new BattleError('Внезапность: до конца раунда нельзя совершать наступательные действия.');
    }
    this._assertAP(attacker, 1);
    const baseWeapon = attacker.weapons.find((w) => w.uid === weaponUid);
    if (!baseWeapon) throw new BattleError('Оружие не найдено.');
    if (this.weaponUnavailable(attacker, baseWeapon)) throw new BattleError(this._weaponUnavailableReason(attacker, baseWeapon));
    const flurry = s.flurry;
    const unarmedBase = Boolean(baseWeapon.fallbackUnarmed || baseWeapon.unarmed || baseWeapon.weaponId === 'unarmedStrike');
    if (flurry && flurry.actorId === attacker.uid) {
      const pairedPartner = Boolean(flurry.paired && flurry.lastWeaponUid && baseWeapon.uid !== flurry.lastWeaponUid
        && this._pairedPartners(attacker, flurry.lastWeaponUid).some((p) => p.uid === baseWeapon.uid)
        && this._hasPairedStyleTrait(attacker, baseWeapon));
      if ((!unarmedBase && !pairedPartner) || targetPart !== 'body') {
        throw new BattleError('Шквал: доступна только безоружная атака либо атака вторым оружием из парной пары (черта «Пан или пропал»).');
      }
    }
    if (attacker.conditions.blockAttackTurns > 0) throw new BattleError('Сейчас боец не может атаковать (оглушение или Натиск).');
    const isThrown = Boolean(thrown);
    let profileInfo;
    if (isThrown) {
      if (baseWeapon.kind === 'ranged') throw new BattleError('Это оружие уже дистанционное.');
      if (!(baseWeapon.properties || []).includes('thrown')) throw new BattleError('Этим оружием нельзя метнуть.');
      if (targetPart !== 'body') throw new BattleError('Бросок возможен только в тело цели.');
      const range = baseWeapon.thrownRange || [5, 10, 20];
      profileInfo = {
        ok: true, targetPart: 'body', mode: 'ranged', delivery: 'ranged',
        profile: {
          ...baseWeapon, name: `${baseWeapon.name} (бросок)`, thrown: true,
          ranged: { range, reload: 1, usesDm: true, power: 0, impaleSize: baseWeapon.size },
        },
      };
    } else {
      profileInfo = this._attackProfileFor(attacker, target, baseWeapon, targetPart);
      if (!profileInfo.ok) throw new BattleError(profileInfo.reason || 'Цель вне досягаемости.');
    }
    const weapon = profileInfo.profile;
    const isRanged = profileInfo.delivery === 'ranged';
    const dist = geoDistance(attacker.pos, target.pos);
    let attackGrade;
    let band = 'melee';
    let useAim = false;
    if (isRanged) {
      if (baseWeapon.loaded === false) throw new BattleError('Оружие не заряжено.');
      if (attacker.conditions.blockRangedTurns > 0) throw new BattleError('Боец прижат огнём и не может стрелять в этот ход.');
      const gd = this._rangedGradeDetails(attacker, target, weapon);
      if (gd.band === 'out') throw new BattleError('Цель вне дальности оружия.');
      if (gd.grade <= -4) throw new BattleError('Атака невозможна: слишком большая сложность.');
      attackGrade = gd.grade;
      band = gd.band;
      useAim = Boolean(attacker.aimed);
    } else {
      attackGrade = this._meleeGradeDetails(attacker).grade;
    }
    // «Меткий выстрел»: действует, пока цель в пределах дальности чуда (10 × Интенсивность) и оружия.
    const trueshotFx = isRanged ? this._magicEffects(attacker).find((e) => e.mods?.trueshot) : null;
    const trueshotActive = Boolean(trueshotFx) && dist <= 10 * (trueshotFx.intensity ?? 1) + 0.05;
    // Укрытие цели и стрельба в толпу (только для дистанционных/метательных атак).
    const cover = isRanged && profileInfo.mode !== 'weapon' ? this._coverAgainst(attacker, target) : { level: 'none', ap: 0, key: null };
    if (isRanged && cover.level === 'full' && !trueshotActive) attackGrade -= 1;
    const crowd = isRanged && profileInfo.mode !== 'weapon' ? this._crowdInfo(attacker, target) : { penalty: 0, bystanders: [] };
    if (crowd.penalty && !trueshotActive) attackGrade -= crowd.penalty;
    const gradeWithoutCrowd = attackGrade + (trueshotActive ? 0 : crowd.penalty);
    if (isRanged && attackGrade <= -4) throw new BattleError(`Атака невозможна: слишком большая сложность (${cover.level === 'full' ? 'цель в полном укрытии, ' : ''}${crowd.penalty ? 'стрельба в толпу, ' : ''}итог «Безнадёжно»).`);

    let defenseSpec = { type: defense?.type ?? 'none', weaponUid: defense?.weaponUid ?? null };
    if (!['none', 'parry', 'evade'].includes(defenseSpec.type)) throw new BattleError('Неизвестный тип защиты.');
    if (defenseSpec.type !== 'none' && target.conditions.surprised) {
      throw new BattleError('Цель застигнута врасплох и не может защищаться до наступления своей инициативы.');
    }
    let parryWeapon = null;
    if (defenseSpec.type === 'parry') {
      if (isOut(target)) throw new BattleError('Цель не может защищаться.');
      if (target.ap.current <= 0) throw new BattleError('У защищающегося нет Очков действий для реакции.');
      parryWeapon = target.weapons.find((w) => w.uid === defenseSpec.weaponUid);
      if (!this.weaponParryAvailable(target, parryWeapon, weapon, { distance: dist })) throw new BattleError('Этим оружием нельзя парировать данную атаку.');
    }
    if (defenseSpec.type === 'evade') {
      if (isOut(target)) throw new BattleError('Цель не может защищаться.');
      if (target.ap.current <= 0) throw new BattleError('У защищающегося нет Очков действий для реакции.');
      if (target.conditions.grappledBy || target.conditions.entangled) throw new BattleError('Связанный захватом или опутыванием боец не может уклоняться.');
    }

    // Траты ОД.
    if (flurry && flurry.actorId === attacker.uid) s.flurry = null;
    this._spendAP(attacker, 1);
    if (defenseSpec.type !== 'none') this._spendAP(target, 1);
    if (parryWeapon && target.guard?.weaponUid === parryWeapon.uid) target.guard = null;
    if (attacker.guard?.weaponUid === baseWeapon.uid) attacker.guard = null;
    if (isRanged && attacker.aimed) attacker.aimed = false;
    if (attacker.conditions.inCover) attacker.conditions.inCover = null;

    const attStyle = this.styleFor(attacker, baseWeapon);
    let defBase = 0;
    let defGrade = 0;
    let defenseName = 'Не защищается';
    if (defenseSpec.type === 'parry') {
      defBase = this.styleFor(target, parryWeapon).value;
      defGrade = this._baseConditionGrade(target, { ranged: false });
      defenseName = `Парирование (${parryWeapon.name})`;
    } else if (defenseSpec.type === 'evade') {
      defBase = target.skills.evade ?? 0;
      defGrade = this._baseConditionGrade(target, { ranged: false });
      defenseName = 'Уклонение';
    }

    let attackerCheck;
    let defenderCheck;
    if (defenseSpec.type === 'none') {
      attackerCheck = checkSkill(attStyle.value, this.rng, { grade: attackGrade });
      defenderCheck = {
        auto: true, baseSkill: 0, grade: 0, groupLabel: 'Автопровал', skill: 0, roll: 0, critThreshold: 0,
        tier: 'fail', tierNum: TIER.fail.num, tierLabel: 'Автопровал (не защищается)',
      };
    } else {
      ({ attacker: attackerCheck, defender: defenderCheck } = opposedCheck(attStyle.value, defBase, this.rng, {
        attGrade: attackGrade,
        defGrade: defGrade,
      }));
    }
    let trueshotApplied = false;
    if (isRanged && attackerCheck.tier === 'fail' && !isOut(attacker) && trueshotActive) {
      // «Меткий выстрел»: провалившийся бросок дистанционной атаки считается обычным успехом; крит. провал не исправляется.
      attackerCheck.tier = 'success';
      attackerCheck.tierNum = TIER.success.num;
      attackerCheck.tierLabel = 'Успех (Меткий выстрел)';
      attackerCheck.trueshot = true;
      trueshotApplied = true;
    }
    // Стрельба в толпу: провал, который был бы успехом без штрафа, поражает постороннего.
    let strayTarget = null;
    if (isRanged && crowd.penalty > 0 && attackerCheck.tier === 'fail') {
      const would = checkSkill(attStyle.value, this.rng, { grade: Math.min(2, gradeWithoutCrowd), fixedRoll: attackerCheck.roll });
      if (would.tierNum >= 2 && crowd.bystanders.length) {
        const pool = [];
        for (const b of crowd.bystanders) {
          const actorB = this.actor(b.uid);
          if (!actorB || isOut(actorB)) continue;
          if (b.nearTarget) pool.push(actorB);
          else {
            const proj = pointSegmentProjection(actorB.pos.x, actorB.pos.y, attacker.pos.x, attacker.pos.y, target.pos.x, target.pos.y);
            if (proj.t > 0.04 && proj.t < 0.97 && proj.dist <= 0.9) pool.push(actorB);
          }
        }
        if (pool.length) {
          strayTarget = pool[Math.min(pool.length - 1, rollDie(pool.length, this.rng) - 1)];
          attackerCheck = { ...attackerCheck, tier: 'success', tierNum: TIER.success.num, tierLabel: 'Успех (посторонняя цель)' };
          defenderCheck = {
            auto: true, baseSkill: 0, grade: 0, groupLabel: 'Автопровал', skill: 0, roll: 0, critThreshold: 0,
            tier: 'fail', tierNum: TIER.fail.num, tierLabel: 'Застигнут врасплох (посторонний)',
          };
        }
      }
    }
    let diff = strayTarget ? { winner: null, effects: 0, diff: 1 } : differential(attackerCheck, defenderCheck);
    let surpriseBonus = 0;
    let firstSurpriseAttack = false;
    if (!strayTarget && target.conditions.surprised) {
      firstSurpriseAttack = !target.conditions.surpriseUsed;
      target.conditions.surpriseUsed = true;
      if (attackerCheck.tierNum >= 2) {
        surpriseBonus = 1;
        diff = { ...diff, effects: diff.effects + 1, winner: 'attacker' };
      }
    }
    const evaded = defenseSpec.type === 'evade'
      && !(attackerCheck.tierNum >= 2 && opposedWinner(attackerCheck, defenderCheck, 'b') === 'a');
    s.exchangeSeq += 1;
    const exchange = {
      id: s.exchangeSeq,
      attackerId: attacker.uid,
      targetId: strayTarget ? strayTarget.uid : target.uid,
      originalTargetId: strayTarget ? target.uid : null,
      stray: Boolean(strayTarget),
      firstSurpriseAttack,
      cover: { level: cover.level, ap: cover.ap, key: cover.key ?? null },
      crowdPenalty: crowd.penalty,
      crowdBystanders: crowd.bystanders.map((b) => b.name),
      weaponUid: weapon.uid,
      defense: { ...defenseSpec, weaponUid: parryWeapon?.uid ?? null, name: defenseName },
      attackerCheck,
      defenderCheck,
      attackerTier: attackerCheck.tier,
      defenderTier: defenderCheck.tier,
      attackerSuccess: attackerCheck.tierNum >= 2,
      defenderSuccess: !defenderCheck.auto && defenderCheck.tierNum >= 2,
      diff,
      attackProfile: structuredClone(weapon),
      baseWeaponUid: baseWeapon.uid,
      targetPart: profileInfo.targetPart,
      targetWeaponUid: profileInfo.targetWeapon?.uid ?? null,
      mode: profileInfo.mode,
      delivery: profileInfo.delivery,
      constrained: profileInfo.mode === 'haft',
      distance: dist,
      band,
      isRanged,
      evaded,
      surpriseBonus,
      thrown: isThrown,
      trueshot: trueshotApplied,
      aimUsed: useAim,
      over100Penalty: attackerCheck.over100Penalty ?? defenderCheck.over100Penalty ?? 0,
      attackerStyleName: attStyle.name,
      targetWasProne: Boolean(target.conditions.prone),
      createdAt: Date.now(),
    };
    if (exchange.cover.level === 'full') exchange.attackerCheck = { ...attackerCheck };
    s.pendingExchange = exchange;
    s.stats.attacks += 1;
    if (attackerCheck.tier === 'crit') s.stats.crits += 1;
    if (attackerCheck.tier === 'fumble') s.stats.fumbles += 1;
    if (defenderCheck.tier === 'fumble' && !defenderCheck.auto) s.stats.fumbles += 1;

    const logTarget = strayTarget ?? target;
    this._log({
      type: 'attack',
      tone: 'steel',
      title: profileInfo.mode === 'weapon' ? `${attacker.name} → оружие ${logTarget.name}` : `${attacker.name} → ${logTarget.name}`,
      text: `${weapon.name}${profileInfo.mode === 'weapon' ? ` против ${profileInfo.targetWeapon?.name ?? 'оружия'}` : ''} · ${defenseName}${band === 'far' ? ' · дальняя дистанция' : ''}${attackGrade !== 0 ? ` · ${gradeLabel(attackGrade)}` : ''}${profileInfo.mode === 'haft' ? ' · тесный бой (древком)' : ''}${surpriseBonus ? ' · внезапность: +1 спецэффект' : ''}${cover.level === 'full' ? ' · цель в полном укрытии (−1 ступень)' : cover.level === 'half' ? ' · цель за частичным укрытием' : ''}${crowd.penalty ? ` · стрельба в толпу (−${crowd.penalty})` : ''}${strayTarget ? ` · провал без штрафа за толпу — снаряд попал в постороннего: ${strayTarget.name}` : ''}`,
      rolls: [
        {
          who: attacker.name,
          side: attacker.side,
          label: 'атака',
          roll: attackerCheck.roll,
          target: attackerCheck.skill,
          tier: attackerCheck.tier,
          tierLabel: attackerCheck.tierLabel,
        },
        {
          who: target.name,
          side: target.side,
          label: 'защита',
          roll: defenderCheck.auto ? '—' : defenderCheck.roll,
          target: defenderCheck.auto ? '—' : defenderCheck.skill,
          tier: defenderCheck.tier,
          tierLabel: defenderCheck.tierLabel,
          auto: defenderCheck.auto,
        },
      ],
    });
    return exchange;
  }

  // ─────────────────────────── спецэффекты ───────────────────────────

  _usefulArmorAt(actor, locKey) {
    const a = actor.armor?.[locKey];
    return a ? a.ap > 0 : false;
  }

  _anyArmor(actor) {
    return Object.values(actor.armor || {}).some((a) => a.ap > 0);
  }

  _hasSeriousWound(actor) {
    return actor.locations.some((loc) => (actor.hp[loc.key] ?? 0) < 1);
  }

  _isDisadvantaged(actor) {
    if (actor.conditions.prone) return true;
    if (actor.conditions.blockAttackTurns > 0) return true;
    if (this._hasSeriousWound(actor)) return true;
    const offensive = actor.weapons.some((w) => !w.natural && !this.weaponUnavailable(actor, w));
    return !offensive;
  }

  _disarmTargetWeapon(exchange, side) {
    const { attacker, target } = { attacker: this.actor(exchange.attackerId), target: this.actor(exchange.targetId) };
    if (side === 'attacker') {
      const preferred = exchange.targetPart === 'weapon' ? exchange.targetWeaponUid : exchange.defense.type === 'parry' ? exchange.defense.weaponUid : null;
      const list = target.weapons.filter((w) => !w.natural && !w.broken && !w.dropped && !w.grabbedBy && !w.embeddedIn);
      return list.find((w) => w.uid === preferred) ?? list[0] ?? null;
    }
    const w = attacker.weapons.find((x) => x.uid === (exchange.baseWeaponUid ?? exchange.weaponUid));
    return w && !w.natural && !w.broken && !w.dropped ? w : null;
  }

  _takeWeaponTarget(exchange, side) {
    const attacker = this.actor(exchange.attackerId);
    const target = this.actor(exchange.targetId);
    const usable = (w) => w && !w.natural && w.kind !== 'natural' && !w.broken && !w.dropped && !w.grabbedBy && !w.embeddedIn && !w.entanglingTarget;
    if (side === 'attacker') {
      const preferred = exchange.targetPart === 'weapon' ? exchange.targetWeaponUid : exchange.defense.type === 'parry' ? exchange.defense.weaponUid : null;
      const list = target.weapons.filter(usable);
      return list.find((w) => w.uid === preferred) ?? list[0] ?? null;
    }
    const w = attacker.weapons.find((x) => x.uid === (exchange.baseWeaponUid ?? exchange.weaponUid));
    return usable(w) ? w : null;
  }

  _disarmResistGrade(exchange, side) {
    const attacker = this.actor(exchange.attackerId);
    const target = this.actor(exchange.targetId);
    if (side === 'attacker') {
      const targetWeapon = this._disarmTargetWeapon(exchange, 'attacker');
      const attackerWeapon = attacker.weapons.find((w) => w.uid === exchange.weaponUid);
      if (!targetWeapon || !attackerWeapon) return 0;
      return clamp(targetWeapon.size - attackerWeapon.size, -4, 2);
    }
    const parry = target.weapons.find((w) => w.uid === exchange.defense.weaponUid);
    const attackerWeapon = attacker.weapons.find((w) => w.uid === exchange.weaponUid);
    if (!parry || !attackerWeapon) return 0;
    // Защитник обезоруживает парирующим оружием: чем крупнее оно относительно оружия атакующего, тем легче.
    return clamp(parry.size - attackerWeapon.size, -4, 2);
  }

  _effectiveReload(weapon) {
    if (!weapon?.ranged) return 0;
    return Math.max(1, (weapon.ranged.reload ?? 1) - (weapon.reloadBonus ?? 0));
  }

  _reachGapInfo(a, b) {
    const dist = geoDistance(a.pos, b.pos);
    const aCat = this._maxMeleeReachCategory(a);
    const bCat = this._maxMeleeReachCategory(b);
    const diff = Math.abs(aCat - bCat);
    const shortCat = Math.min(aCat, bCat);
    const longCat = Math.max(aCat, bCat);
    const shortR = reachRadius(shortCat);
    const longR = reachRadius(longCat);
    return {
      dist, aCat, bCat, diff, shortCat, longCat, shortR, longR,
      shortId: aCat < bCat ? a.uid : bCat < aCat ? b.uid : null,
      longId: aCat > bCat ? a.uid : bCat > aCat ? b.uid : null,
      outer: diff >= 2 && dist > shortR + 0.03 && dist <= longR + 0.03,
      inside: diff >= 2 && dist <= shortR + 0.03,
    };
  }

  /** Вторая цель позади первой на линии выстрела (для Сквозного пробития). */
  _findThroughTarget(attacker, primary) {
    const dx = primary.pos.x - attacker.pos.x;
    const dy = primary.pos.y - attacker.pos.y;
    const len = Math.hypot(dx, dy);
    if (len < 0.05) return null;
    const ux = dx / len;
    const uy = dy / len;
    let best = null;
    let bestAlong = Infinity;
    for (const enemy of this.enemiesInFight(attacker)) {
      if (enemy.uid === primary.uid) continue;
      const vx = enemy.pos.x - primary.pos.x;
      const vy = enemy.pos.y - primary.pos.y;
      const along = vx * ux + vy * uy;
      if (along < 0.1 || along > 2.6) continue;
      const perp = Math.abs(vx * uy - vy * ux);
      if (perp > Math.max(0.45, 0.28 + along * 0.18)) continue;
      if (along < bestAlong) { bestAlong = along; best = enemy; }
    }
    return best;
  }

  /** Смещение локации «Метким выстрелом» на более уязвимую соседнюю область. */
  _shiftAimedLocation(target, locKey) {
    const keys = new Set(target.locations.map((l) => l.key));
    const vectors = {
      rArm: ['chest', 'front', 'head', 'rear'],
      lArm: ['chest', 'front', 'head', 'rear'],
      rLeg: ['abdomen', 'rear', 'front', 'chest', 'head'],
      lLeg: ['abdomen', 'rear', 'front', 'chest', 'head'],
      rFore: ['chest', 'front', 'rear', 'head'],
      lFore: ['chest', 'front', 'rear', 'head'],
      rear: ['chest', 'front', 'head', 'abdomen'],
      front: ['chest', 'head', 'rear', 'abdomen'],
      abdomen: ['chest', 'head', 'front'],
      chest: ['head', 'front'],
    };
    const candidates = vectors[locKey] ?? [];
    for (const key of candidates) if (keys.has(key) && key !== locKey) return key;
    const loc = locationByKey(target, locKey);
    if (!loc?.vital) {
      const vital = target.locations.find((l) => l.vital);
      if (vital) return vital.key;
    }
    return locKey;
  }

  _braceTargetSiz(actor) {
    return actor.conditions.braced ? actor.stats.siz * 1.5 : actor.stats.siz;
  }

  _canWithdraw(target, attacker) {
    if (target.conditions.prone || this._legsBlocked(target) || this._entangledLeg(target)) return false;
    if (target.conditions.grappledBy) return false;
    if (target.conditions.mounted && target.mount) {
      const enemySpeed = Math.max(walkSpeed(attacker), attacker.conditions.mounted && attacker.mount ? attacker.mount.move : 0);
      if (target.mount.move > enemySpeed) return true; // конный свободно выходит из соприкосновения с более медленным врагом
    }
    return geoDistance(target.pos, attacker.pos) <= Math.max(reachRadius(this._maxMeleeReachCategory(target)), reachRadius(this._maxMeleeReachCategory(attacker))) + 0.05;
  }

  getEffectOptions(exchange = this.state.pendingExchange) {
    if (!exchange) return null;
    const attacker = this.actor(exchange.attackerId);
    const target = this.actor(exchange.targetId);
    const baseWeapon = attacker.weapons.find((w) => w.uid === (exchange.baseWeaponUid ?? exchange.weaponUid))
      ?? attacker.weapons.find((w) => w.uid === exchange.weaponUid);
    const weapon = exchange.attackProfile ? { ...baseWeapon, ...exchange.attackProfile } : baseWeapon;
    const parryWeapon = exchange.defense.type === 'parry' ? target.weapons.find((w) => w.uid === exchange.defense.weaponUid) : null;
    const defSuccess = exchange.defenderSuccess;
    const attSuccess = Boolean(exchange.attackerSuccess && !exchange.evaded);
    const attCrit = exchange.attackerCheck.tier === 'crit';
    const defCrit = exchange.defenderCheck.tier === 'crit';
    const isRanged = Boolean(exchange.isRanged || exchange.delivery === 'ranged');
    const bodyHit = (exchange.targetPart ?? 'body') === 'body';
    const closeEnough = isRanged ? (attCrit && exchange.band === 'close') : true;
    const unarmed = Boolean(weapon.fallbackUnarmed || weapon.unarmed || weapon.natural || weapon.kind === 'natural' || weapon.weaponId === 'unarmedStrike');
    const gap = this._reachGapInfo(attacker, target);
    const dist = geoDistance(attacker.pos, target.pos);
    const weaponCanBeGrabbed = baseWeapon && !baseWeapon.natural && baseWeapon.kind !== 'natural' && !baseWeapon.broken && !baseWeapon.grabbedBy && !baseWeapon.embeddedIn;
    const targetParryNonNatural = parryWeapon && !parryWeapon.natural && parryWeapon.kind !== 'natural' && !parryWeapon.fallbackUnarmed;
    const parryDamageable = exchange.defense.type === 'parry' && Boolean(targetParryNonNatural) && !parryWeapon.broken;
    const zero = (id, name, side, extra = {}) => ({ id, name, side, cost: 1, enabled: false, reason: '', desc: EFFECT_DESCRIPTIONS[id] ?? '', stackable: false, maxCount: 1, ...extra });
    const set = (opt, enabled, reason = '') => ({ ...opt, enabled: Boolean(enabled), reason: enabled ? '' : reason });
    const bodyReason = bodyHit ? '' : 'Удар направлен по оружию, а не по телу';
    const targetFumbled = exchange.defenderCheck.tier === 'fumble' && !exchange.defenderCheck.auto;
    const attFumbled = exchange.attackerCheck.tier === 'fumble';

    const A = [];
    const dice = meleeDie(weapon);
    A.push(set(zero('maxDamage', 'Максимальный урон', 'attacker', { stackable: true, maxCount: dice, group: 'offense' }), attCrit && dice > 0, !attCrit ? 'Только при критическом успехе атаки' : 'У оружия нет костей урона'));
    A.push(set(zero('bypassParry', 'Обход парирования', 'attacker', { group: 'offense' }), attCrit && defSuccess && exchange.defense.type === 'parry', !attCrit ? 'Только при критическом успехе атаки' : 'Нужно успешное парирование защитника'));
    A.push(set(zero('bypassArmor', 'Обход брони', 'attacker', { group: 'offense' }), attCrit && bodyHit && this._anyArmor(target), !attCrit ? 'Только при критическом успехе атаки' : bodyReason || 'У цели нет брони'));
    A.push(set(zero('chooseLocation', 'Выбор локации', 'attacker', { group: 'offense', locations: target.locations.map((l) => ({ key: l.key, name: l.name })) }), attSuccess && bodyHit && closeEnough, !bodyHit ? bodyReason : isRanged ? 'Из лука — только критический успех на близкой дистанции' : 'Нужна успешная атака'));
    A.push(set(zero('impale', 'Пронзание', 'attacker', { group: 'offense', onWound: true }), attSuccess && bodyHit && weapon.effects.includes('impale'), !bodyHit ? bodyReason : !weapon.effects.includes('impale') ? 'Оружие не колющее' : 'Нужна успешная атака'));
    A.push(set(zero('bleed', 'Кровотечение', 'attacker', { group: 'offense', onWound: true, needsCheck: true }), attSuccess && bodyHit && weapon.effects.includes('bleed'), !bodyHit ? bodyReason : !weapon.effects.includes('bleed') ? 'Оружие не наносит режущих ран' : 'Нужна успешная атака'));
    A.push(set(zero('stun', 'Оглушение локации', 'attacker', { group: 'offense', onWound: true, needsCheck: true }), attSuccess && bodyHit && weapon.effects.includes('stun'), !bodyHit ? bodyReason : !weapon.effects.includes('stun') ? 'Нужно ударно-дробящее оружие или щит' : 'Нужна успешная атака'));
    A.push(set(zero('sunder', 'Раскалывание', 'attacker', { group: 'offense' }), attSuccess && bodyHit && weapon.effects.includes('sunder') && this._anyArmor(target), !bodyHit ? bodyReason : !weapon.effects.includes('sunder') ? 'Оружие не подходит для раскалывания' : 'Нужна успешная атака и броня у цели'));
    A.push(set(zero('entangle', 'Опутывание', 'attacker', { group: 'offense', special: true }), attSuccess && bodyHit && weapon.effects.includes('entangle') && !target.conditions.entangled && !baseWeapon.entanglingTarget, !bodyHit ? bodyReason : !weapon.effects.includes('entangle') ? 'Нужно опутывающее оружие (кнут, сеть, цепь, болас)' : target.conditions.entangled ? 'Цель уже опутана' : baseWeapon.entanglingTarget ? 'Оружие уже удерживает противника' : 'Нужна успешная атака'));
    A.push(set(zero('damageWeapon', 'Повреждение оружия', 'attacker', { group: 'offense', special: true }), attSuccess && bodyHit && Boolean(parryDamageable), !bodyHit ? bodyReason : !parryDamageable ? 'Нужно успешное парирование обычным оружием или щитом' : 'Нужна успешная атака'));
    const disarmTarget = this._disarmTargetWeapon(exchange, 'attacker');
    const strOk = target.stats.str <= attacker.stats.str * 2;
    A.push(set(zero('disarm', 'Обезоружить противника', 'attacker', { group: 'offense', needsCheck: true }), attSuccess && Boolean(disarmTarget) && strOk, !disarmTarget ? 'У цели нет оружия, которое можно выбить' : !strOk ? 'Цель слишком сильна (STR больше удвоенной STR атакующего)' : !attSuccess ? 'Нужна успешная атака' : ''));
    const pushSizOk = target.stats.siz * (target.conditions.braced ? 2 : 1) <= attacker.stats.siz * 2;
    A.push(set(zero('push', 'Толчок', 'attacker', { group: 'offense' }), attSuccess && bodyHit && weapon.effects.includes('push') && pushSizOk, !bodyHit ? bodyReason : !weapon.effects.includes('push') ? 'Нужен щит или ударно-дробящее оружие' : !pushSizOk ? 'Цель слишком велика для толчка (с учётом упора)' : 'Нужна успешная атака'));
    A.push(set(zero('press', 'Натиск', 'attacker', { group: 'offense' }), attSuccess && bodyHit, !bodyHit ? bodyReason : 'Нужна успешная атака'));
    A.push(set(zero('surrender', 'Принудить к сдаче', 'attacker', { group: 'offense', needsCheck: true }), attSuccess && bodyHit && this._isDisadvantaged(target), !bodyHit ? bodyReason : !attSuccess ? 'Нужна успешная атака' : 'Цель должна быть беспомощной или в невыгодном положении (лежит, ранена, обезоружена)'));
    A.push(set(zero('grab', 'Захват', 'attacker', { group: 'offense', special: true }), attSuccess && bodyHit && unarmed && !attacker.conditions.grappling && !target.conditions.grappledBy, !bodyHit ? bodyReason : !unarmed ? 'Доступно только для атаки без оружия или хватающей конечностью' : attacker.conditions.grappling ? 'Персонаж уже удерживает противника' : target.conditions.grappledBy ? 'Цель уже захвачена' : 'Нужна успешная атака'));
    const pairedPartners = !unarmed ? this._pairedPartners(attacker, baseWeapon.uid).filter((w) => this._hasPairedStyleTrait(attacker, w) || this._hasPairedStyleTrait(attacker, baseWeapon)) : [];
    const flurryAllowed = unarmed || pairedPartners.length > 0;
    A.push(set(zero('flurry', 'Шквал', 'attacker', { group: 'offense', special: true }), attSuccess && bodyHit && flurryAllowed && attacker.ap.current >= 1 && !attacker.conditions.blockAttackTurns,
      !bodyHit ? bodyReason : !flurryAllowed ? 'Доступно без оружия или парой оружия (второе в свободной руке на категорию меньше, черта стиля «Пан или пропал»)' : attacker.ap.current < 1 ? 'Нужно ещё 1 ОД на дополнительную атаку' : 'Нужна успешная атака'));
    const takeTarget = this._takeWeaponTarget(exchange, 'attacker');
    const grabCandidate = this._takeWeaponTarget(exchange, 'attacker');
    const unarmedReachOk = dist <= reachRadius(0) + 0.03;
    A.push(set(zero('takeWeapon', 'Отобрать оружие', 'attacker', { group: 'offense', needsCheck: true, special: true }), attSuccess && bodyHit && unarmed && unarmedReachOk && Boolean(takeTarget) && strOk, !bodyHit ? bodyReason : !unarmed ? 'Доступно только без оружия' : !unarmedReachOk ? 'Нужно быть вплотную к противнику (в пределах вытянутой руки)' : !takeTarget ? 'У цели нет подходящего оружия в руках' : !strOk ? 'Цель слишком сильна (STR больше удвоенной STR персонажа)' : 'Нужна успешная атака'));
    A.push(set(zero('closeDistance', 'Близкая дистанция', 'attacker', { group: 'offense', special: true }), attSuccess && gap.diff >= 2 && gap.outer && gap.shortId === attacker.uid, !attSuccess ? 'Нужна успешная атака' : gap.diff < 2 ? 'Нужна разница в досягаемости не меньше двух ступеней' : !gap.outer ? 'Бойцы уже не на длине длинного оружия' : 'Близкая дистанция выгодна более короткому оружию — у вас оно длиннее'));
    A.push(set(zero('grabWeapon', 'Захват оружия', 'attacker', { group: 'offense', special: true }), attCrit && Boolean(grabCandidate), !attCrit ? 'Только при критическом успехе атаки' : 'У цели нет оружия или щита, который можно зажать'));
    A.push(set(zero('trip', 'Опрокинуть противника', 'attacker', { group: 'offense', needsCheck: true }), attSuccess && bodyHit && !target.conditions.prone, !bodyHit ? bodyReason : target.conditions.prone ? 'Цель уже лежит' : 'Нужна успешная атака'));
    A.push(set(zero('scar', 'Оставить шрам', 'attacker', { group: 'offense' }), attSuccess && bodyHit, !bodyHit ? bodyReason : 'Нужна успешная атака'));
    A.push(set(zero('riposte', 'Ремиз', 'attacker', { group: 'offense', special: true }), attSuccess && bodyHit && !isRanged && (baseWeapon.size ?? 0) <= 0 && !target.conditions.dead, !bodyHit ? bodyReason : isRanged ? 'Только для рукопашного оружия' : (baseWeapon.size ?? 0) > 0 ? 'Нужно оружие размера Маленький (например, кинжал)' : 'Нужна успешная атака'));
    A.push(set(zero('pinDown', 'Прижать к земле', 'attacker', { group: 'offense', needsCheck: true }), isRanged && attSuccess && bodyHit, !isRanged ? 'Только для дистанционной атаки' : !attSuccess ? 'Нужна успешная атака' : 'Дистанционная атака' ));
    const throughTarget = isRanged && bodyHit ? this._findThroughTarget(attacker, target) : null;
    A.push(set(zero('throughAndThrough', 'Сквозное пробитие', 'attacker', { group: 'offense', special: true }), isRanged && attCrit && bodyHit && Boolean(throughTarget), !isRanged ? 'Только для дистанционного оружия' : !attCrit ? 'Только при критическом успехе' : !bodyHit ? bodyReason : !throughTarget ? 'Позади цели нет подходящего противника на линии выстрела' : ''));
    A.push(set(zero('rapidReload', 'Быстрая перезарядка', 'attacker', { group: 'offense', special: true, stackable: true, maxCount: Math.max(1, (baseWeapon.ranged?.reload ?? 1) - 1) }), isRanged && baseWeapon.kind === 'ranged' && (baseWeapon.ranged?.reload ?? 0) >= 2 && (baseWeapon.reloadBonus ?? 0) < (baseWeapon.ranged.reload - 1), !isRanged ? 'Только для дистанционного оружия' : (baseWeapon.ranged?.reload ?? 0) < 2 ? 'Перезарядка этого оружия уже занимает 1 действие или меньше' : 'Перезарядка уже ускорена до предела'));
    A.push(set(zero('aimedShot', 'Меткий выстрел', 'attacker', { group: 'offense', special: true }), isRanged && attSuccess && bodyHit, !isRanged ? 'Только для дистанционного оружия' : !bodyHit ? bodyReason : 'Нужна успешная атака'));
    const attStyleDef = attacker.styles.find((s) => s.id === baseWeapon.styleId) ?? this.styleFor(attacker, baseWeapon);
    const hasKillTrait = /Убийств/i.test(attStyleDef?.trait ?? '');
    A.push(set(zero('killSilently', 'Убить бесшумно', 'attacker', { group: 'offense', special: true }),
      attSuccess && bodyHit && !isRanged && !unarmed && (baseWeapon.size ?? 0) <= 0 && hasKillTrait && target.conditions.surprised && Boolean(exchange.firstSurpriseAttack),
      !bodyHit ? bodyReason : isRanged ? 'Только для оружия ближнего боя' : !hasKillTrait ? 'Нужна черта боевого стиля «Убийство»' : (baseWeapon.size ?? 0) > 0 ? 'Нужно Маленькое оружие (например, кинжал)' : !target.conditions.surprised ? 'Цель не застигнута врасплох' : !exchange.firstSurpriseAttack ? 'Это не первая атака по застигнутой врасплох цели' : 'Нужна успешная атака'));
    const coverCandidate = this.takeCoverInfo(attacker.uid);
    A.push(set(zero('diveCover', 'Нырнуть в укрытие', 'attacker', { group: 'offense', special: true }),
      isRanged && bodyHit && !attacker.conditions.inCover && Boolean(coverCandidate.obstacle ?? coverCandidate.inCover),
      !isRanged ? 'Только для дистанционной атаки' : !bodyHit ? bodyReason : attacker.conditions.inCover ? 'Боец уже в укрытии' : coverCandidate.inCover ? '' : 'Нужно стоять или приседать вплотную к укрытию'));
    const techWeapon = ['firearm', 'siege'].some((p) => (baseWeapon.properties || []).includes(p));
    A.push(set(zero('bypassCover', 'Обход укрытия', 'attacker', { group: 'offense', special: true }),
      isRanged && techWeapon && exchange.cover?.level && exchange.cover.level !== 'none',
      !isRanged ? 'Только для дистанционной атаки' : !techWeapon ? 'Только для огнестрельного или осадного оружия' : (!exchange.cover || exchange.cover.level === 'none') ? 'Цель не в укрытии' : ''));
    A.push(set(zero('toppleEnemy', 'Свалить врага', 'attacker', { group: 'offense', special: true, onWound: true, needsCheck: true }),
      isRanged && attSuccess && bodyHit && techWeapon,
      !isRanged ? 'Только для дистанционной атаки' : !techWeapon ? 'Только для осадного или огнестрельного оружия' : !bodyHit ? bodyReason : 'Нужна успешная атака'));
    A.push(set(zero('forceFail', 'Принудить к провалу', 'attacker', { group: 'utility', needsCheck: true }), targetFumbled, 'Противник должен критически провалить защиту'));

    const D = [];
    D.push(set(zero('randomInjury', 'Случайная травма', 'defender', { group: 'defense' }), attFumbled, 'Только если атакующий критически провалился'));
    D.push(set(zero('standUp', 'Вскочить', 'defender', { group: 'defense' }), target.conditions.prone && !this._legsBlocked(target), !target.conditions.prone ? 'Защищающийся не лежит' : 'Ноги не держат'));
    D.push(set(zero('blind', 'Ослепить противника', 'defender', { group: 'defense', needsCheck: true }), defCrit && exchange.defense.type === 'parry' && exchange.defenderSuccess, !defCrit ? 'Только при критическом успехе защиты' : 'Нужно парирование'));
    D.push(set(zero('enhancedParry', 'Усиленное парирование', 'defender', { group: 'defense' }), defCrit && exchange.defense.type === 'parry' && exchange.defenderSuccess, !defCrit ? 'Только при критическом успехе защиты' : 'Нужно парирование'));
    D.push(set(zero('grabWeapon', 'Захват оружия', 'defender', { group: 'defense' }), defCrit && weaponCanBeGrabbed, !defCrit ? 'Только при критическом успехе защиты' : 'Оружие атакующего нельзя схватить'));
    const defCanDamageAttWeapon = exchange.defense.type === 'parry' && parryWeapon && !parryWeapon.broken && !parryWeapon.natural && weaponCanBeGrabbed;
    D.push(set(zero('damageWeapon', 'Повреждение оружия', 'defender', { group: 'defense' }), defCanDamageAttWeapon, !defCanDamageAttWeapon ? 'Нужно парирование исправным оружием или щитом' : ''));
    const defDisarmSource = parryWeapon && !parryWeapon.natural && !parryWeapon.broken && !parryWeapon.fallbackUnarmed;
    const attackerStrOk = attacker.stats.str <= target.stats.str * 2;
    D.push(set(zero('disarm', 'Обезоружить противника', 'defender', { group: 'defense', needsCheck: true }), defDisarmSource && weaponCanBeGrabbed && attackerStrOk, !defDisarmSource ? 'Нужно парирование оружием или щитом' : !attackerStrOk ? 'Атакующий слишком силён' : 'Оружие атакующего нельзя выбить'));
    D.push(set(zero('overextend', 'Выманить на перерастяжку', 'defender', { group: 'defense' }), exchange.defenderSuccess && bodyHit, !bodyHit ? bodyReason : 'Нужен успешный бросок защиты'));
    D.push(set(zero('surrender', 'Принудить к сдаче', 'defender', { group: 'defense', needsCheck: true }), exchange.defenderSuccess && bodyHit && this._isDisadvantaged(attacker), !bodyHit ? bodyReason : !exchange.defenderSuccess ? 'Нужна успешная защита' : 'Атакующий должен быть в невыгодном положении'));
    D.push(set(zero('brace', 'Устоять', 'defender', { group: 'defense' }), exchange.defenderSuccess && bodyHit, !bodyHit ? bodyReason : 'Нужна успешная защита'));
    const defCanTake = exchange.defense.type === 'parry' && Boolean(parryWeapon && (parryWeapon.fallbackUnarmed || parryWeapon.unarmed)) && bodyHit && weaponCanBeGrabbed && attacker.stats.str <= target.stats.str * 2;
    D.push(set(zero('takeWeapon', 'Отобрать оружие', 'defender', { group: 'defense', needsCheck: true, special: true }), defCanTake, !bodyHit ? bodyReason : exchange.defense.type !== 'parry' || !(parryWeapon?.fallbackUnarmed || parryWeapon?.unarmed) ? 'Нужно парировать без оружия вплотную к атакующему' : !weaponCanBeGrabbed ? 'Оружие атакующего нельзя отобрать' : attacker.stats.str > target.stats.str * 2 ? 'Атакующий слишком силён' : ''));
    D.push(set(zero('slipFree', 'Выскользнуть', 'defender', { group: 'defense' }), defCrit && exchange.defenderSuccess && Boolean(target.conditions.grappledBy || target.conditions.entangled || target.weapons.some((w) => w.grabbedBy)), !defCrit ? 'Только при критическом успехе защиты' : 'Боец не удерживается Захватом, Опутыванием или Захватом оружия'));
    D.push(set(zero('withdraw', 'Отход', 'defender', { group: 'defense' }), exchange.defenderSuccess && this._canWithdraw(target, attacker), 'Нужна успешная защита и возможность отойти (не лежа, не опутаны ноги, без Захвата)'));
    D.push(set(zero('closeDistance', 'Близкая дистанция', 'defender', { group: 'defense', special: true }), exchange.defenderSuccess && gap.diff >= 2 && gap.outer && gap.shortId === target.uid, !exchange.defenderSuccess ? 'Нужна успешная защита' : gap.diff < 2 ? 'Нужна разница в досягаемости не меньше двух ступеней' : !gap.outer ? 'Бойцы уже не на длине длинного оружия' : 'Близкая дистанция выгодна более короткому оружию — у вас оно длиннее'));
    D.push(set(zero('openDistance', 'Открыть дистанцию', 'defender', { group: 'defense', special: true }), exchange.defenderSuccess && gap.diff >= 2 && gap.inside && gap.longId === target.uid, !exchange.defenderSuccess ? 'Нужна успешная защита' : gap.diff < 2 ? 'Нужна разница в досягаемости не меньше двух ступеней' : !gap.inside ? 'Бойцы уже не в тесном соприкосновении' : 'Открыть дистанцию выгодно более длинному оружию — у вас оно короче'));
    D.push(set(zero('trip', 'Опрокинуть противника', 'defender', { group: 'defense', needsCheck: true }), exchange.defenderSuccess && bodyHit && !attacker.conditions.prone, !bodyHit ? bodyReason : attacker.conditions.prone ? 'Противник уже лежит' : 'Нужна успешная защита'));
    D.push(set(zero('scar', 'Оставить шрам', 'defender', { group: 'defense' }), exchange.defenderSuccess && bodyHit, !bodyHit ? bodyReason : 'Нужна успешная защита'));
    D.push(set(zero('weaponMalfunction', 'Отказ оружия', 'defender', { group: 'defense', special: true }), attFumbled && isRanged && baseWeapon.kind === 'ranged' && !baseWeapon.broken, !attFumbled ? 'Только если атакующий критически провалился' : !isRanged ? 'Только против дистанционного оружия' : 'Оружие уже неисправно'));
    D.push(set(zero('forceFail', 'Принудить к провалу', 'defender', { group: 'utility', needsCheck: true }), attFumbled, 'Атакующий должен критически провалиться'));

    // Подменить цель: кандидат — любой другой боец в досягаемости атакующего (ближний бой) или на линии огня (дистанционно).
    const substituteCandidates = [];
    if (attFumbled) {
      for (const c of this.state.actors) {
        if (c.uid === attacker.uid || c.uid === target.uid || isOut(c)) continue;
        if (isRanged) {
          const proj = pointSegmentProjection(c.pos.x, c.pos.y, attacker.pos.x, attacker.pos.y, target.pos.x, target.pos.y);
          if (proj.t > 0.05 && proj.t < 0.98 && proj.dist <= 0.8) substituteCandidates.push({ value: c.uid, label: c.name });
        } else if (geoDistance(attacker.pos, c.pos) <= reachRadius(baseWeapon.reach ?? 0) + 0.05) {
          substituteCandidates.push({ value: c.uid, label: c.name });
        }
      }
    }
    D.push(set(zero('substituteTarget', 'Подменить цель', 'defender', {
      group: 'defense', special: true,
      params: substituteCandidates.length ? [{ key: 'newTargetId', label: 'Кого задеть вместо себя', options: substituteCandidates }] : [],
    }), attFumbled && substituteCandidates.length > 0, !attFumbled ? 'Только при критическом провале атакующего' : 'Рядом нет подходящей новой цели'));
    const counters = A.filter((o) => !['forceFail'].includes(o.id)).map((o) => ({ value: o.id, label: o.name }));
    D.push(set(zero('prepareCounter', 'Подготовить контрприём', 'defender', {
      group: 'defense', special: true, stackable: true, maxCount: 1,
      params: counters.length ? [
        { key: 'counterEffectId', label: 'Какой эффект противника предугадать', options: counters },
        { key: 'counterMoveId', label: 'Автоматический контрманёвр', options: [{ value: 'disarm', label: 'Выбить оружие атакующего' }, { value: 'trip', label: 'Опрокинуть атакующего' }] },
      ] : [],
    }), exchange.defenderSuccess && counters.length > 0, !exchange.defenderSuccess ? 'Нужна успешная защита' : 'У атакующего нет доступных эффектов для предугадывания'));

    // Расширения спецэффектов: добавляют свои пункты в общий список без правки этой функции.
    const extensionCtx = {
      battle: this, exchange, attacker, target, weapon, baseWeapon, parryWeapon,
      attackerCheck: exchange.attackerCheck, defenderCheck: exchange.defenderCheck,
      attSuccess, defSuccess, attCrit, defCrit, isRanged, bodyHit, unarmed,
      targetPart: exchange.targetPart ?? 'body',
    };
    for (const def of getEffectExtensions()) {
      const list = def.side === 'attacker' ? A : D;
      const opt = zero(def.id, def.name, def.side, {
        group: def.group,
        stackable: Boolean(def.stackable),
        maxCount: def.maxCount ?? (def.stackable ? 99 : 1),
        special: Boolean(def.special),
        desc: def.desc || EFFECT_DESCRIPTIONS[def.id] || '',
      });
      if (typeof def.params === 'function') opt.params = def.params(extensionCtx) || [];
      const enabled = Boolean(def.available(extensionCtx));
      const reason = enabled ? '' : (typeof def.reason === 'function' ? def.reason(extensionCtx) : (def.reason ?? 'Недоступно'));
      list.push(set(opt, enabled, reason));
    }

    const winner = exchange.diff.winner;
    if (exchange.stray) {
      return {
        attacker: A, defender: D, counts: { attacker: 0, defender: 0 }, winner: null,
        winnerName: `Посторонняя цель: ${target.name}`, effects: 0, stray: true,
      };
    }
    return {
      attacker: A,
      defender: D,
      counts: { attacker: winner === 'attacker' ? exchange.diff.effects : 0, defender: winner === 'defender' ? exchange.diff.effects : 0 },
      winner,
      winnerName: winner === 'attacker' ? attacker.name : winner === 'defender' ? target.name : null,
      effects: exchange.diff.effects,
    };
  }

  _normalizeChosen(exchange, choices, side) {
    const catalog = this.getEffectOptions(exchange)[side];
    const limit = this.getEffectOptions(exchange).counts[side];
    const list = choices?.[side] ?? [];
    if (!Array.isArray(list)) throw new BattleError('Некорректный список эффектов.');
    const result = [];
    let total = 0;
    for (const raw of list) {
      const id = typeof raw === 'string' ? raw : raw.id;
      const count = Math.max(1, Number(raw?.count ?? 1));
      const opt = catalog.find((o) => o.id === id);
      if (!opt) throw new BattleError(`Неизвестный спецэффект: ${id}`);
      if (!opt.enabled) throw new BattleError(`Эффект «${opt.name}» сейчас недоступен: ${opt.reason}`);
      if (!opt.stackable && count > 1) throw new BattleError(`Эффект «${opt.name}» нельзя брать несколько раз.`);
      if (count > (opt.maxCount ?? 1)) throw new BattleError(`Эффект «${opt.name}» можно взять не более ${opt.maxCount ?? 1} раз.`);
      total += count;
      result.push({ ...raw, id, count, location: raw?.location ?? null, name: opt.name });
    }
    if (total > limit) throw new BattleError(`Можно выбрать не более ${limit} спецэффектов.`);
    if (result.some((e) => e.id === 'chooseLocation') && !result.find((e) => e.id === 'chooseLocation')?.location) {
      throw new BattleError('Для «Выбора локации» укажите локацию.');
    }
    if (side === 'attacker') {
      const chosenLoc = result.find((e) => e.id === 'chooseLocation')?.location;
      const target = this.actor(exchange.targetId);
      if (chosenLoc && (!target || !locationByKey(target, chosenLoc))) {
        throw new BattleError('Выбранная локация недоступна для этой цели.');
      }
    }
    if (side === 'defender') {
      const opts = this.getEffectOptions(exchange);
      for (const e of result) {
        if (e.id === 'prepareCounter') {
          if (!opts.attacker.some((o) => o.id === e.counterEffectId)) throw new BattleError('Для контрприёма выберите эффект, доступный атакующему.');
          if (!['disarm', 'trip'].includes(e.counterMoveId)) throw new BattleError('Для контрприёма выберите контрманёвр: выбить оружие или опрокинуть.');
        }
        if (e.id === 'substituteTarget') {
          const opt = opts.defender.find((o) => o.id === 'substituteTarget');
          if (!opt?.params?.[0]?.options?.some((c) => c.value === e.newTargetId)) throw new BattleError('Новая цель для подмены должна быть в досягаемости атакующего (или на линии огня).');
        }
      }
    }
    const map = {};
    for (const e of result) {
      if (map[e.id]) map[e.id].count += e.count;
      else map[e.id] = { ...e };
      if (e.id === 'chooseLocation') map[e.id].location = e.location;
    }
    if (side === 'attacker' && map.damageWeapon && map.bypassParry) {
      throw new BattleError('Нельзя одновременно обойти парирование и повредить парирующее оружие.');
    }
    return { list: result, map, total };
  }

  // ─────────────────────────── урон и раны ───────────────────────────

  _rollWeaponDamageSet(attacker, weapon, { maxDamage = 0, holdBack = false, ranged = false, applyBuff = true } = {}) {
    const weaponRoll = rollFormula(weapon.damage, this.rng, { maximize: maxDamage });
    const dmRoll = rollFormula(attacker.dm.formula, this.rng);
    let weaponTotal = weaponRoll.total;
    if (applyBuff) {
      const minDamage = this._minWeaponDamage(attacker);
      if (minDamage > 0 && weaponTotal < minDamage) {
        weaponTotal = Math.min(minDamage, Math.max(weaponTotal, minDamage));
      }
    }
    let fireRoll = null;
    const fb = applyBuff ? weapon.fireBuff : null;
    if (fb && ((fb.mode === 'ranged' && ranged) || (fb.mode === 'melee' && !ranged))) {
      fireRoll = rollFormula('1d3', this.rng);
      weaponTotal += fireRoll.total;
    }
    let total = weaponTotal + dmRoll.total;
    if (total < 0) total = 0;
    const raw = total;
    if (holdBack) total = halveDamage(total);
    return {
      raw,
      total,
      heldBack: holdBack,
      weaponRoll,
      dmRoll,
      fireRoll,
      text: `${weaponRoll.text}${fireRoll ? ` + огонь ${fireRoll.text.replace(/^1d3\s*=\s*/, '')}` : ''}${dmRoll.formula === '0' ? '' : ` ${dmRoll.total >= 0 ? '+' : '−'} ${Math.abs(dmRoll.total)}`}${holdBack ? ' · сдержанный удар (÷2)' : ''} = ${total}`,
    };
  }

  _rollAttackDamage(attacker, weapon, { maxDamage = 0, impale = false, holdBack = false, ranged = false } = {}) {
    const first = this._rollWeaponDamageSet(attacker, weapon, { maxDamage, holdBack, ranged });
    if (!impale) {
      return {
        raw: first.raw,
        afterHalving: first.total,
        text: first.text,
        weaponRoll: first.weaponRoll,
        dmRoll: first.dmRoll,
        impale: null,
      };
    }
    const second = this._rollWeaponDamageSet(attacker, weapon, { maxDamage, holdBack, ranged });
    const chosen = second.raw > first.raw ? second : first;
    return {
      raw: chosen.raw,
      afterHalving: chosen.total,
      text: `${chosen.text} · Пронзание: из двух бросков (${first.raw} / ${second.raw}) выбран лучший`,
      weaponRoll: chosen.weaponRoll,
      dmRoll: chosen.dmRoll,
      impale: { first: first.raw, second: second.raw, chosen: chosen.raw },
    };
  }

  _applyHpDamage(target, locKey, damage, source, { attackerCheck = null, forceFail = false, direct = false } = {}) {
    const loc = locationByKey(target, locKey);
    if (!loc) throw new BattleError('Локация не найдена.');
    if (damage <= 0) return { damage: 0, skipped: true };
    const before = target.hp[locKey];
    const maxHp = target.maxHp[locKey];
    const wBefore = woundLevel(before, maxHp);
    const after = before - damage;
    target.hp[locKey] = after;
    target.damageTaken += damage;
    source.damageDealt += damage;
    this.state.stats.damageDealt += damage;
    if (target.conditions.casting) this._interruptCasting(target, 'Рана во время сотворения. ');
    const wAfter = woundLevel(after, maxHp);
    target.conditions.lastWound = { loc: locKey, level: wAfter, amount: damage };
    const res = {
      targetId: target.uid,
      locKey,
      locName: loc.name,
      damage,
      hpBefore: before,
      hpAfter: after,
      maxHp,
      woundBefore: wBefore,
      woundAfter: wAfter,
      serious: wAfter === 'serious' || wAfter === 'heavy',
      heavy: wAfter === 'heavy',
      disabledLimb: false,
      struckProne: false,
      unconscious: false,
      dead: false,
      bleeding: false,
      saved: false,
      stable: false,
    };
    this._log({
      type: 'damage',
      tone: wAfter === 'heavy' ? 'blood' : wAfter === 'serious' ? 'blood' : 'steel',
      actorId: target.uid,
      title: `${target.name} получает ${damage} урона`,
      text: `${loc.name}: ${before} → ${after} ОЗ${wAfter !== 'light' ? ` · ${woundLabel(wAfter)} ранение` : ' · лёгкое ранение'}`,
    });
    if (wAfter === 'light' && wBefore === 'heavy') {
      // Не должно происходить без лечения, но оставляем безопасную ветку.
      return res;
    }
    if (target.conditions.dead) return res;

    // Нежить игнорирует последствия серьёзных ран.
    if (target.flags?.undead) {
      if (wAfter === 'heavy') {
        if (loc.vital) {
          target.conditions.dead = true;
          target.conditions.incapacitated = true;
          target.conditions.unconscious = true;
          target.conditions.dying = null;
          res.dead = true;
          this.state.stats.kills += 1;
          this._log({ type: 'wound', tone: 'blood', actorId: target.uid, title: `${target.name} уничтожен`, text: `Тяжёлое ранение жизненно важной локации «${loc.name}» разрушает связь с телом.` });
        } else {
          target.conditions.disabledLimbs[locKey] = true;
          res.disabledLimb = true;
          if (/(rLeg|lLeg)$/.test(locKey) && !this._legsOtherwiseOk(target)) target.conditions.prone = true;
          this._log({ type: 'wound', tone: 'blood', actorId: target.uid, title: `Нежить: ${loc.name} разрушена`, text: 'Серьёзные раны не тревожат мертвеца, но он лишился конечности.' });
        }
      }
      return res;
    }

    const compareEndurance = (check) => {
      if (forceFail || !attackerCheck) return { resisted: false, check };
      const grade = Math.min(fatigueGrade(target.fatigue), 0);
      const opp = this._opposedRecheck(attackerCheck, { skill: target.skills.endurance ?? 0, grade });
      const end = opp.defender;
      const resisted = opposedWinner(opp.attacker, end, 'a') === 'b';
      this._log({
        type: 'check',
        tone: resisted ? 'steel' : 'blood',
        actorId: target.uid,
        title: `Выносливость: ${target.name}`,
        text: `Бросок ${end.roll} против ${end.skill}% — ${end.tierLabel} (встречный против ${opp.attacker.roll}, ${opp.attacker.tierLabel}). ${resisted ? 'Сопротивление удалось.' : 'Сопротивление провалено.'}${opp.over100 ? ` Навык >100%: обоим −${opp.over100}%.` : ''}`,
        rolls: [{ who: target.name, side: target.side, label: 'Выносливость', roll: end.roll, target: end.skill, tier: end.tier, tierLabel: end.tierLabel }],
      });
      return { resisted, check: end };
    };

    if (wAfter === 'heavy' && !target.conditions.incapacitated) {
      target.conditions.incapacitated = true;
      target.conditions.incapFromWound = true;
      target.conditions.prone = true;
      this.state.stats.heavyWounds += 1;
      if (loc.vital) {
        target.conditions.unconscious = true;
        res.unconscious = true;
        const { resisted } = compareEndurance(attackerCheck);
        if (!resisted) {
          target.conditions.dead = true;
          target.conditions.dying = null;
          res.dead = true;
          this.state.stats.kills += 1;
          this._log({
            type: 'wound',
            tone: 'blood',
            actorId: target.uid,
            title: `${target.name} погибает`,
            text: `Тяжёлое ранение локации «${loc.name}». Провал Выносливости — мгновенная смерть.`,
          });
        } else {
          res.stable = true;
          const rounds = 2 * target.healingRate;
          target.conditions.dying = { kind: 'vital', roundsLeft: rounds, woundRound: this.state.round };
          this._log({
            type: 'wound',
            tone: 'blood',
            actorId: target.uid,
            title: `${target.name} тяжело ранен`,
            text: `${loc.name}: тяжёлое ранение. Боец без сознания и недееспособен. Без помощи погибнет через ${rounds} раунд(ов) от кровопотери. Нужна Первая помощь.`,
          });
        }
      } else {
        const { resisted } = compareEndurance(attackerCheck);
        if (!resisted) {
          target.conditions.unconscious = true;
          res.unconscious = true;
        }
        const minutes = 5 * target.healingRate;
        target.conditions.dying = { kind: 'limb', roundsLeft: minutes * 12, woundRound: this.state.round, minutes };
        res.stable = true;
        this._log({
          type: 'wound',
          tone: 'blood',
          actorId: target.uid,
          title: `${target.name}: тяжёлое ранение`,
          text: `${loc.name}: боец физически недееспособен${res.unconscious ? ' и без сознания' : ''}. Без обработки Первой помощью погибнет от кровотечения и шока через ${minutes} мин.`,
        });
      }
      return res;
    }

    if (wAfter === 'serious' && !target.conditions.incapacitated) {
      this.state.stats.wounds += 1;
      const turns = d3(this.rng);
      target.conditions.blockAttackTurns = Math.max(target.conditions.blockAttackTurns, turns);
      target.conditions.blockCastTurns = Math.max(target.conditions.blockCastTurns || 0, turns);
      this._log({
        type: 'wound',
        tone: 'blood',
        actorId: target.uid,
        title: `${target.name}: серьёзное ранение (${loc.name})`,
        text: `Боль и оглушение: ${turns} ход(а) нельзя атаковать и начинать заклинания (защищаться можно).`,
      });
      if (loc.type === 'limb') {
        const { resisted } = compareEndurance(attackerCheck);
        if (!resisted) {
          target.conditions.disabledLimbs[locKey] = true;
          res.disabledLimb = true;
          if (/(rLeg|lLeg|rFore|lFore)$/.test(locKey)) {
            target.conditions.prone = true;
            res.struckProne = true;
          }
          this._log({
            type: 'wound',
            tone: 'blood',
            actorId: target.uid,
            title: `Конечность не действует: ${loc.name}`,
            text: `${target.name} проваливает Выносливость. ${/(Leg|Fore|leg|fore)/.test(locKey) ? 'Нога подкосилась — боец падает.' : 'Рука безжизненно опускается; всё, что в ней было, выпадает.'}`,
          });
        }
      } else if (loc.vital) {
        const { resisted } = compareEndurance(attackerCheck);
        if (!resisted) {
          target.conditions.unconscious = true;
          res.unconscious = true;
          this._log({
            type: 'wound',
            tone: 'blood',
            actorId: target.uid,
            title: `${target.name} без сознания`,
            text: `Серьёзное ранение локации «${loc.name}» и провал Выносливости. Без дальнейшего лечения боец не вернётся в строй.`,
          });
        }
      }
    }
    return res;
  }

  _legsOtherwiseOk(actor) {
    // Используется только для нежити: проверяет, есть ли ещё целая нога.
    const legs = actor.locations.filter((l) => /(rLeg|lLeg)$/.test(l.key));
    return legs.some((l) => !actor.conditions.disabledLimbs?.[l.key] && (actor.hp[l.key] ?? 0) > 0);
  }

  _applyWeaponDamage(weapon, rawDamage, sourceName = '') {
    if (!weapon || weapon.natural || weapon.kind === 'natural') return { applied: 0, broken: false, skipped: true };
    const beforeHp = weapon.hp;
    const applied = Math.max(0, rawDamage - (weapon.ap ?? 0));
    weapon.hp = Math.max(0, weapon.hp - applied);
    const broken = weapon.hp <= 0;
    if (broken) {
      weapon.broken = true;
      weapon.grabbedBy = null;
      for (const actor of this.state.actors) {
        if (actor.guard?.weaponUid === weapon.uid) actor.guard = null;
      }
    }
    return { applied, beforeHp, afterHp: weapon.hp, broken };
  }

  _resolveEnduranceAgainstCheck(target, attackerCheck, { forceFail = false, gradeAdjust = 0, reason = '' } = {}) {
    if (forceFail) {
      this._log({
        type: 'check',
        tone: 'blood',
        actorId: target.uid,
        title: `Выносливость: ${target.name}`,
        text: `${reason ? `${reason}. ` : ''}Автоматический провал — «Принудить к провалу».`,
      });
      return { ok: false, check: null, autoFail: true };
    }
    if (this._hasMagicMod(target, 'pain')) {
      this._log({
        type: 'check',
        tone: 'moss',
        actorId: target.uid,
        title: `Выносливость: ${target.name}`,
        text: `${reason ? `${reason}. ` : ''}Контроль боли — автоматический успех, несмотря на травму.`,
      });
      return { ok: true, check: null, auto: true, pain: true };
    }
    const grade = clamp(Math.min(fatigueGrade(target.fatigue), 0) + gradeAdjust, -4, 2);
    const opp = this._opposedRecheck(attackerCheck, { skill: target.skills.endurance ?? 0, grade });
    const check = opp.defender;
    const ok = opposedWinner(opp.attacker, check, 'a') === 'b';
    this._log({
      type: 'check',
      tone: ok ? 'steel' : 'blood',
      actorId: target.uid,
      title: `Выносливость: ${target.name}`,
      text: `${reason ? `${reason}. ` : ''}Бросок ${check.roll} против ${check.skill}% (${check.tierLabel}) против ${opp.attacker.roll} (${opp.attacker.tierLabel}). ${ok ? 'Сопротивление удалось.' : 'Сопротивление провалено.'}${opp.over100 ? ` Навык >100%: обоим −${opp.over100}%.` : ''}`,
      rolls: [{ who: target.name, side: target.side, label: 'Выносливость', roll: check.roll, target: check.skill, tier: check.tier, tierLabel: check.tierLabel }],
    });
    return { ok, check };
  }

  _resolveWillpowerAgainstCheck(target, attackerCheck, { forceFail = false, reason = '' } = {}) {
    if (forceFail) return { ok: false, autoFail: true, check: null };
    const grade = Math.min(fatigueGrade(target.fatigue), 0);
    const opp = this._opposedRecheck(attackerCheck, { skill: target.skills.willpower ?? 0, grade });
    const check = opp.defender;
    const ok = opposedWinner(opp.attacker, check, 'a') === 'b';
    this._log({
      type: 'check',
      tone: ok ? 'steel' : 'blood',
      actorId: target.uid,
      title: `Сила воли: ${target.name}`,
      text: `${reason ? `${reason}. ` : ''}Бросок ${check.roll} против ${check.skill}% (${check.tierLabel}) против ${opp.attacker.roll} (${opp.attacker.tierLabel}). ${ok ? 'Воля выдержала.' : 'Цель сдаётся.'}${opp.over100 ? ` Навык >100%: обоим −${opp.over100}%.` : ''}`,
      rolls: [{ who: target.name, side: target.side, label: 'Сила воли', roll: check.roll, target: check.skill, tier: check.tier, tierLabel: check.tierLabel }],
    });
    return { ok, check };
  }

  /** Сопротивление Опрокидыванию: Грубая сила, Уклонение или Акробатика; четвероногие могут использовать Атлетику на ступень легче. */
  _tripDefenseOption(target) {
    const baseGrade = this._baseConditionGrade(target, { ranged: false });
    const legs = (target.locations || []).filter((l) => /^(rLeg|lLeg|rFore|lFore|rear|front)$/.test(l.key) && l.type === 'limb').length;
    const options = [
      { key: 'brawn', label: 'Грубая сила', base: target.skills.brawn ?? 0, grade: baseGrade },
      { key: 'evade', label: 'Уклонение', base: target.skills.evade ?? 0, grade: baseGrade },
    ];
    if ((target.skills.acrobatics ?? 0) > 0) options.push({ key: 'acrobatics', label: 'Акробатика', base: target.skills.acrobatics, grade: baseGrade });
    if (legs >= 4) options.push({ key: 'athletics', label: 'Атлетика (четвероногое)', base: target.skills.athletics ?? 0, grade: clamp(baseGrade + 1, -4, 2) });
    options.sort((a, b) => this._skillWithCondition(b.base, b.grade) - this._skillWithCondition(a.base, a.grade));
    return options[0];
  }

  _resolveTripAgainstCheck(target, sourceCheck, { forceFail = false, reason = 'Опрокинуть противника' } = {}) {
    if (target.conditions.prone) return { ok: true, check: null, already: true };
    if (forceFail) {
      this._log({
        type: 'check', tone: 'blood', actorId: target.uid, title: `${reason}: ${target.name}`,
        text: 'Автоматический провал — «Принудить к провалу». Цель падает ничком.',
      });
      return { ok: false, check: null, autoFail: true };
    }
    const best = this._tripDefenseOption(target);
    const opp = this._opposedRecheck(sourceCheck, { skill: best.base, grade: best.grade });
    const check = opp.defender;
    const sourceOk = opp.attacker.tierNum >= 2;
    const ok = !sourceOk || opposedWinner(opp.attacker, check, 'a') === 'b';
    this._log({
      type: 'check', tone: ok ? 'steel' : 'blood', actorId: target.uid, title: `${reason}: ${target.name}`,
      text: `${best.label} ${check.roll} против ${check.skill}% (${check.tierLabel}) против ${opp.attacker.roll} (${opp.attacker.tierLabel}). ${!sourceOk ? 'Исходный бросок не удался — цель устояла.' : ok ? 'Цель устояла на ногах.' : 'Цель падает ничком!'}${opp.over100 ? ` Навык >100%: обоим −${opp.over100}%.` : ''}`,
      rolls: [{ who: target.name, side: target.side, label: best.label, roll: check.roll, target: check.skill, tier: check.tier, tierLabel: check.tierLabel }],
    });
    return { ok, check, option: best };
  }

  _applyStunLocation(target, locKey, turns) {
    const loc = locationByKey(target, locKey);
    if (!loc || target.conditions.dead) return;
    if (loc.type === 'limb') {
      target.conditions.stunnedLimbs[locKey] = Math.max(target.conditions.stunnedLimbs[locKey] || 0, turns);
      const isLeg = /^(rLeg|lLeg|rFore|lFore)$/.test(locKey) || /(leg|нога|лапа|foot|paw)/i.test(loc.name);
      this._log({
        type: 'wound', tone: 'steel', actorId: target.uid,
        title: `${isLeg ? 'Нога' : 'Конечность'} оглушена: ${target.name}`,
        text: `${loc.name} не действует ${turns} ход(ов)${isLeg ? ': боец не может двигаться' : /^rArm$/.test(locKey) ? ': оружие в правой руке недоступно' : /^lArm$/.test(locKey) ? ': оружие в левой руке недоступно' : ' и не может использоваться для захватов и оружия этой конечности'}.`,
      });
    } else {
      target.conditions.blockAttackTurns = Math.max(target.conditions.blockAttackTurns || 0, turns);
      this._log({
        type: 'wound',
        tone: 'steel',
        actorId: target.uid,
        title: `Оглушение: ${target.name}`,
        text: `${loc.name}: ${turns} ход(ов) боец может только защищаться.`,
      });
    }
  }

  // ─────────────────────────── захваты, опутывание и перемещение тел ───────────────────────────

  _applyEntangle(attacker, target, weapon, locKey, result) {
    if (!weapon || weapon.entanglingTarget || target.conditions.entangled) return false;
    const loc = locationByKey(target, locKey);
    target.conditions.entangled = {
      by: attacker.uid,
      weaponUid: weapon.uid,
      loc: locKey,
      locName: loc?.name ?? locKey,
      round: this.state.round,
    };
    weapon.entanglingTarget = target.uid;
    this._log({
      type: 'effect', tone: 'steel', actorId: attacker.uid, title: `Опутывание: ${target.name}`,
      text: `${attacker.name} опутывает ${loc?.name ?? locKey} оружием «${weapon.name}». ${
        /(rLeg|lLeg|rFore|lFore)$/.test(locKey) ? 'Пойманная нога не даёт жертве двигаться.' :
        /(rArm|lArm)$/.test(locKey) ? 'Опутанная рука не может использовать то, что держит.' :
        'Опутаны голова или корпус: все проверки навыков жертвы на одну ступень сложнее.'
      } В свой следующий ход владелец может потратить 1 ОД, чтобы попытаться опрокинуть жертву.`,
    });
    if (result) result.entangled = true;
    return true;
  }

  _startGrapple(attacker, target, result) {
    if (attacker.conditions.grappling || target.conditions.grappledBy) return false;
    const loc = target.locations.find((l) => l.key === 'chest' || l.key === 'front')
      ?? target.locations.find((l) => l.vital)
      ?? target.locations[0];
    attacker.conditions.grappling = target.uid;
    attacker.conditions.grapplingLoc = loc?.key ?? 'chest';
    target.conditions.grappledBy = attacker.uid;
    target.conditions.grappledLoc = loc?.key ?? 'chest';
    this._log({
      type: 'effect', tone: 'steel', actorId: attacker.uid, title: `Захват: ${target.name}`,
      text: `${attacker.name} хватает ${target.name} (${loc?.name ?? 'корпус'}). Жертва не может менять дистанцию и выходить из боя, пока не вырвется встречным броском Грубой силы; все её проверки навыков на одну ступень сложнее.`,
    });
    if (result) result.grappled = true;
    return true;
  }

  _releaseAllRestraints(actor, reason = '') {
    const freed = [];
    if (actor.conditions.grappledBy) {
      const captor = this.actor(actor.conditions.grappledBy);
      if (captor?.conditions.grappling === actor.uid) {
        delete captor.conditions.grappling;
        delete captor.conditions.grapplingLoc;
      }
      delete actor.conditions.grappledBy;
      delete actor.conditions.grappledLoc;
      freed.push('Захват');
    }
    if (actor.conditions.grappling) {
      const held = this.actor(actor.conditions.grappling);
      if (held?.conditions.grappledBy === actor.uid) {
        delete held.conditions.grappledBy;
        delete held.conditions.grappledLoc;
      }
      delete actor.conditions.grappling;
      delete actor.conditions.grapplingLoc;
      freed.push('удержание');
    }
    if (actor.conditions.entangled) {
      const ent = actor.conditions.entangled;
      const captor = this.actor(ent.by);
      const weapon = captor?.weapons.find((w) => w.uid === ent.weaponUid);
      if (weapon && weapon.entanglingTarget === actor.uid) weapon.entanglingTarget = null;
      freed.push(`Опутывание (${ent.locName || 'локация'})`);
      delete actor.conditions.entangled;
    }
    for (const w of actor.weapons) {
      if (w.grabbedBy) {
        const captor = this.actor(w.grabbedBy);
        w.grabbedBy = null;
        freed.push(`Захват оружия (${w.name}${captor ? '' : ''})`);
      }
      if (w.entanglingTarget) {
        const held = this.actor(w.entanglingTarget);
        if (held?.conditions.entangled?.weaponUid === w.uid) delete held.conditions.entangled;
        w.entanglingTarget = null;
      }
    }
    return freed;
  }

  _cleanupRestraints() {
    for (const actor of this.state.actors) {
      const c = actor.conditions;
      if (c.grappledBy) {
        const captor = this.actor(c.grappledBy);
        if (!captor || isOut(captor) || isOut(actor) || captor.conditions.grappling !== actor.uid) {
          if (captor?.conditions.grappling === actor.uid) { delete captor.conditions.grappling; delete captor.conditions.grapplingLoc; }
          delete c.grappledBy; delete c.grappledLoc;
        }
      }
      if (c.grappling) {
        const held = this.actor(c.grappling);
        if (!held || isOut(held) || isOut(actor) || held.conditions.grappledBy !== actor.uid) {
          if (held?.conditions.grappledBy === actor.uid) { delete held.conditions.grappledBy; delete held.conditions.grappledLoc; }
          delete c.grappling; delete c.grapplingLoc;
        }
      }
      if (c.entangled) {
        const e = c.entangled;
        const captor = this.actor(e.by);
        const weapon = captor?.weapons.find((w) => w.uid === e.weaponUid);
        if (!captor || isOut(captor) || isOut(actor) || !weapon || weapon.broken || weapon.dropped) {
          if (weapon && weapon.entanglingTarget === actor.uid) weapon.entanglingTarget = null;
          delete c.entangled;
        }
      }
      for (const w of actor.weapons) {
        if (w.grabbedBy) {
          const captor = this.actor(w.grabbedBy);
          if (!captor || isOut(captor) || w.broken || w.dropped) w.grabbedBy = null;
        }
        if (w.entanglingTarget) {
          const held = this.actor(w.entanglingTarget);
          if (!held || isOut(held) || w.broken || w.dropped || held.conditions.entangled?.weaponUid !== w.uid) w.entanglingTarget = null;
        }
      }
    }
  }

  _transferWeapon(from, to, weapon) {
    if (!weapon || !from.weapons.includes(weapon)) return weapon?.name ?? 'оружие';
    from.weapons = from.weapons.filter((w) => w.uid !== weapon.uid);
    if (from.guard?.weaponUid === weapon.uid) from.guard = null;
    if (from.conditions.entangled?.weaponUid === weapon.uid) delete from.conditions.entangled;
    for (const a of this.state.actors) {
      if (a.conditions.entangled?.by === from.uid && a.conditions.entangled?.weaponUid === weapon.uid) delete a.conditions.entangled;
    }
    weapon.uid = `taken-${weapon.uid}-${from.uid}-${this.state.exchangeSeq}`;
    weapon.grabbedBy = null;
    weapon.entanglingTarget = null;
    weapon.embeddedIn = null;
    weapon.embeddedLoc = null;
    weapon.dropped = false;
    weapon.styleId = to.styles.slice().sort((a, b) => b.value - a.value)[0]?.id ?? '__unarmed';
    if (!Array.isArray(weapon.hands) || weapon.hands.length === 0) {
      if (weapon.kind === 'shield') weapon.hands = ['lArm'];
      else if ((weapon.properties || []).includes('twoHanded') || weapon.kind === 'ranged') weapon.hands = ['rArm', 'lArm'];
      else weapon.hands = ['rArm'];
    }
    if (weapon.kind === 'ranged' && weapon.loaded === false) {
      weapon.loaded = true;
      weapon.reloadProgress = 0;
    }
    to.weapons.push(weapon);
    this._log({ type: 'effect', tone: 'steel', actorId: to.uid, title: `Оружие захвачено: ${to.name}`, text: `${to.name} теперь владеет предметом «${weapon.name}» и может использовать его в бою.` });
    return weapon.name;
  }

  _bodies(ignoreUid = null, extraIgnore = []) {
    const ignore = new Set(extraIgnore.filter(Boolean));
    return this.state.actors
      .filter((a) => a.uid !== ignoreUid && !ignore.has(a.uid) && !isOut(a))
      .map((a) => ({ x: a.pos.x, y: a.pos.y, r: 0.48, uid: a.uid }));
  }

  _displaceBy(actor, dirX, dirY, distance) {
    const map = this.map;
    const obstacles = this._obstacles();
    const bodies = this._bodies(actor.uid);
    const test = (nx, ny) => insideBounds(nx, ny, map, MAP_MARGIN)
      && !collidesWithObstacle(nx, ny, obstacles, ACTOR_RADIUS)
      && !bodies.some((b) => Math.hypot(nx - b.x, ny - b.y) < 0.5);
    const res = slideDisplacement(actor.pos, { x: dirX, y: dirY }, distance, test, { step: 0.05 });
    if (res.moved > 0.01) {
      actor.pos = roundPos(res.pos);
      if (actor.guard) actor.guard = null;
      actor.aimed = false;
      actor.conditions.braced = false;
      this._clearCoverOnMove(actor);
    }
    return res;
  }

  /** Поставить бойца на заданном расстоянии от центра, по возможности ближе к текущему направлению. */
  _placeAtDistance(mover, center, desired, { maxMove = Infinity, allowReverse = false } = {}) {
    if (desired <= 0.2) return { ok: false, reason: 'Слишком малая дистанция' };
    const map = this.map;
    const obstacles = this._obstacles();
    const bodies = this._bodies(mover.uid, [center.uid]).filter((b) => Math.hypot(b.x - center.pos.x, b.y - center.pos.y) > 0.01);
    const angle0 = Math.atan2(mover.pos.y - center.pos.y, mover.pos.x - center.pos.x);
    const rawOffsets = [0, 15, -15, 30, -30, 45, -45, 60, -60, 75, -75, 90, -90, 110, -110, 135, -135, 160, -160];
    if (allowReverse) rawOffsets.push(180);
    for (const deg of rawOffsets) {
      const a = angle0 + (deg * Math.PI) / 180;
      const cand = { x: center.pos.x + Math.cos(a) * desired, y: center.pos.y + Math.sin(a) * desired };
      if (!insideBounds(cand.x, cand.y, map, MAP_MARGIN)) continue;
      if (collidesWithObstacle(cand.x, cand.y, obstacles, ACTOR_RADIUS)) continue;
      const moveDist = geoDistance(mover.pos, cand);
      if (moveDist > maxMove + 0.05) continue;
      if (bodies.some((b) => Math.hypot(cand.x - b.x, cand.y - b.y) < 0.5)) continue;
      if (straightPathBlocked(mover.pos, cand, obstacles, bodies, ACTOR_RADIUS)) continue;
      const from = { ...mover.pos };
      mover.pos = roundPos(cand);
      if (mover.guard) mover.guard = null;
      mover.aimed = false;
      if (moveDist > 0.01) mover.conditions.braced = false;
      return { ok: true, pos: mover.pos, moved: moveDist, from };
    }
    return { ok: false, reason: 'Нет свободного места на нужной дистанции' };
  }

  _applyDistanceEffect(mode, attacker, target, result) {
    const gap = this._reachGapInfo(attacker, target);
    if (gap.diff < 2 || !gap.shortId) return { ok: false };
    const shortActor = this.actor(gap.shortId);
    const longActor = gap.shortId === attacker.uid ? target : attacker;
    if (!this._canShift(shortActor)) return { ok: false };
    if (mode === 'close') {
      const smaller = Math.min(gap.aCat, gap.bCat);
      const desired = Math.max(0.35, reachRadius(smaller) - 0.18);
      if (gap.dist <= reachRadius(smaller) + 0.03) return { ok: false };
      const res = this._placeAtDistance(shortActor, longActor, desired, { maxMove: walkSpeed(shortActor) + 0.5 });
      if (!res.ok) return { ok: false };
      this._log({
        type: 'effect', tone: 'steel', actorId: shortActor.uid, title: `Близкая дистанция: ${shortActor.name}`,
        text: `${shortActor.name} сокращает дистанцию до ${desired.toFixed(2)} м от ${longActor.name}. Длинное оружие противника стеснено: им нельзя нормально парировать и бить придётся древком.`,
      });
      if (result) result.distanceChange = { mode: 'close', by: shortActor.uid, distance: desired };
      return { ok: true, movedName: shortActor.name };
    }
    if (mode === 'open') {
      if (gap.inside === false && gap.dist > gap.shortR + 0.03) return { ok: false };
      if (!this._canShift(longActor)) return { ok: false };
      const desired = Math.max(gap.shortR + 0.35, reachRadius(gap.longCat) - 0.15);
      if (desired > reachRadius(gap.longCat) - 0.02) return { ok: false };
      const res = this._placeAtDistance(longActor, shortActor, desired, { maxMove: walkSpeed(longActor) + 0.5, allowReverse: true });
      if (!res.ok) return { ok: false };
      this._log({
        type: 'effect', tone: 'steel', actorId: longActor.uid, title: `Открыть дистанцию: ${longActor.name}`,
        text: `${longActor.name} отходит на дистанцию ${desired.toFixed(2)} м от ${shortActor.name} — снова на длину своего оружия.`,
      });
      if (result) result.distanceChange = { mode: 'open', by: longActor.uid, distance: desired };
      return { ok: true, movedName: longActor.name };
    }
    return { ok: false };
  }

  _withdrawFrom(actor, enemy, result) {
    if (!this._canWithdraw(actor, enemy)) return { ok: false, moved: 0 };
    if (!this._canShift(actor)) return { ok: false, moved: 0 };
    const enemyCat = this._maxMeleeReachCategory(enemy);
    const ownCat = this._maxMeleeReachCategory(actor);
    const desired = Math.max(reachRadius(enemyCat), reachRadius(ownCat)) + 0.28;
    const res = this._placeAtDistance(actor, enemy, desired, { maxMove: walkSpeed(actor) + 0.05 });
    if (!res.ok) {
      this._log({ type: 'effect', tone: 'muted', actorId: actor.uid, title: `Отход не удался: ${actor.name}`, text: 'Не хватает свободы манёвра или скорости, чтобы выйти из досягаемости противника.' });
      return { ok: false, moved: 0 };
    }
    this._log({
      type: 'effect', tone: 'steel', actorId: actor.uid, title: `Отход: ${actor.name}`,
      text: `${actor.name} автоматически отходит от ${enemy.name} на ${res.moved.toFixed(2)} м и разрывает соприкосновение с ним (дистанция ${desired.toFixed(2)} м).`,
    });
    if (result) result.withdrew = { from: enemy.uid, distance: desired };
    return { ok: true, moved: res.moved };
  }

  _canShift(actor) {
    if ((actor.conditions.rootedTurns ?? 0) > 0) return false;
    if (actor.conditions.prone || this._legsBlocked(actor) || this._entangledLeg(actor)) return false;
    if (actor.conditions.grappledBy || actor.conditions.grappling) return false;
    return true;
  }

  _pushTarget(attacker, target, weapon, rawDamage, res) {
    if (target.conditions.dead) return;
    const distance = weapon.kind === 'shield' ? Math.floor(rawDamage / 2) : Math.floor(rawDamage / 3);
    if (distance <= 0) {
      this._log({ type: 'effect', tone: 'muted', title: 'Толчок', text: `Урон слишком мал, чтобы сдвинуть ${target.name}.` });
      return;
    }
    const dx = target.pos.x - attacker.pos.x;
    const dy = target.pos.y - attacker.pos.y;
    if (Math.hypot(dx, dy) < 0.01) return;
    const disp = this._displaceBy(target, dx, dy, distance);
    if (disp.moved > 0.01) {
      this._log({ type: 'effect', tone: 'steel', title: 'Толчок', text: `${target.name} отброшен на ${disp.moved.toFixed(1)} м.` });
    }
    if (disp.blocked) {
      const grade = clamp(Math.min(fatigueGrade(target.fatigue), 0) - 1, -4, 2);
      const check = checkSkill(target.skills.athletics ?? 0, this.rng, { grade });
      const ok = check.tierNum >= 2;
      this._log({
        type: 'check', tone: ok ? 'steel' : 'blood', actorId: target.uid, title: `Толчок в препятствие: ${target.name}`,
        text: `${ok ? 'Удержался на ногах.' : 'Не удержался и упал.'} Атлетика (Трудно): ${check.roll} против ${check.skill}% — ${check.tierLabel}.`,
        rolls: [{ who: target.name, side: target.side, label: 'Атлетика', roll: check.roll, target: check.skill, tier: check.tier, tierLabel: check.tierLabel }],
      });
      if (!ok) target.conditions.prone = true;
    }
    if (res) res.pushed = disp.moved;
  }

  _applyKnockback(attacker, target, rawDamage, result) {
    if (target.conditions.dead || isOut(target)) return { moved: 0, fell: false };
    let effSiz = this._braceTargetSiz(target);
    let unseated = false;
    if (target.conditions.mounted && target.mount) {
      const rc = checkSkill(Math.max(0, Number(target.riding) || 0), this.rng, { grade: clamp(Math.min(fatigueGrade(target.fatigue), 0), -4, 2) });
      if (rc.tierNum >= 2) effSiz += target.mount.siz;
      else {
        // Провал Верховой езды при Отбрасывании: всадник выбит из седла.
        target.conditions.mounted = false;
        target.conditions.prone = true;
        unseated = true;
      }
      this._log({
        type: 'check', tone: rc.tierNum >= 2 ? 'steel' : 'muted', actorId: target.uid,
        title: `Верховая езда (Отбрасывание): ${target.name}`,
        text: `Бросок ${rc.roll} против ${rc.skill}% — ${rc.tierLabel}. ${rc.tierNum >= 2 ? `Всадник удерживает седло: SIZ скакуна ${target.mount.siz} прибавляется к его SIZ при Отбрасывании.` : 'Удержать скакуна не удалось — всадник выбит из седла и падает ничком.'}`,
        rolls: [{ who: target.name, side: target.side, label: 'Верховая езда', roll: rc.roll, target: rc.skill, tier: rc.tier, tierLabel: rc.tierLabel }],
      });
    }
    if (rawDamage <= effSiz + 1e-6) return { moved: 0, fell: unseated, unseated };
    const distance = Math.ceil((rawDamage - effSiz) / 5);
    const dx = target.pos.x - attacker.pos.x;
    const dy = target.pos.y - attacker.pos.y;
    if (Math.hypot(dx, dy) < 0.01) return { moved: 0, fell: false };
    const disp = this._displaceBy(target, dx, dy, distance);
    let fell = false;
    if (target.conditions.dead) return { moved: disp.moved, fell: false };
    // Лёгкая Акробатика или обычная Атлетика — цель вправе выбрать лучший для себя вариант.
    let baseGrade = clamp(Math.min(fatigueGrade(target.fatigue), 0) + (disp.blocked ? -1 : 0)
      - (target.encumbrance === 'burdened' ? 1 : target.encumbrance === 'overloaded' ? 2 : 0)
      - (this._bodyPenalty(target) ? 1 : 0), -4, 2);
    const acroBase = Number.isFinite(target.skills.acrobatics) && target.skills.acrobatics > 0 ? target.skills.acrobatics : null;
    const acroGrade = acroBase === null ? null : clamp(baseGrade + 1, -4, 2);
    const athBase = target.skills.athletics ?? 0;
    const acroWins = acroBase !== null && this._skillWithCondition(acroBase, acroGrade) > this._skillWithCondition(athBase, baseGrade);
    const baseSkill = acroWins ? acroBase : athBase;
    const label = acroWins ? 'Акробатика' : 'Атлетика';
    const grade = acroWins ? acroGrade : baseGrade;
    const check = checkSkill(baseSkill, this.rng, { grade });
    const ok = check.tierNum >= 2;
    this._log({
      type: 'check', tone: ok ? 'steel' : 'blood', actorId: target.uid, title: `Отбрасывание: ${target.name}`,
      text: `Урон ${rawDamage} превысил ${target.conditions.braced ? 'увеличенный упором ' : ''}SIZ ${target.conditions.braced ? `(эфф. ${effSiz.toFixed(1)})` : target.stats.siz} на ${(rawDamage - effSiz).toFixed(1)} → отброшен на ${distance} м${disp.blocked ? ' (путь упёрся в препятствие)' : ''}. ${label}${grade ? ` (${gradeLabel(grade)})` : ''}: ${check.roll} против ${check.skill}% — ${check.tierLabel}. ${ok && !unseated ? 'Удержался на ногах.' : 'Падает ничком.'}`,
      rolls: [{ who: target.name, side: target.side, label, roll: check.roll, target: check.skill, tier: check.tier, tierLabel: check.tierLabel }],
    });
    if (unseated || !ok) {
      target.conditions.prone = true; fell = true;
      if (target.conditions.mounted) {
        target.conditions.mounted = false;
        this._log({ type: 'effect', tone: 'blood', actorId: target.uid, title: `Всадник выбит из седла: ${target.name}`, text: `${target.name} падает на землю; скакун больше не несёт его.` });
      }
    }
    return { moved: disp.moved, fell, distance, blocked: disp.blocked, unseated };
  }

  _applyThroughAndThrough(attacker, primary, result, ex) {
    const secondary = this._findThroughTarget(attacker, primary);
    if (!secondary) return;
    const half = Math.max(1, Math.ceil(result.hpDamage / 2));
    const locRoll = rollDie(20, this.rng);
    const locKey = hitLocationFromRoll(secondary, locRoll);
    const loc = locationByKey(secondary, locKey);
    const armor = secondary.armor[locKey] || { ap: 0 };
    const hpDamage = Math.max(0, half - (armor.ap ?? 0));
    let applied = null;
    if (hpDamage > 0) {
      applied = this._applyHpDamage(secondary, locKey, hpDamage, attacker, { attackerCheck: ex.attackerCheck, forceFail: false });
    }
    result.through = {
      targetId: secondary.uid, name: secondary.name, targetName: secondary.name, locKey, locName: loc?.name ?? locKey, locRoll,
      half, armor: armor.ap ?? 0, hpDamage, wound: applied,
    };
    this._log({
      type: 'effect', tone: hpDamage > 0 ? 'blood' : 'muted', title: `Сквозное пробитие: ${secondary.name}`,
      text: `Снаряд проходит сквозь ${primary.name} и летит дальше. d20=${locRoll} → ${loc?.name ?? locKey}: половина прошедшего урона ${result.hpDamage} → ${half}, броня −${armor.ap ?? 0} → ${hpDamage} ОЗ. Особые эффекты на вторую цель не переносятся.`,
    });
  }

  // ─────────────────────────── разрешение обмена ───────────────────────────

  applyExchange(exchangeId, choices = {}) {
    const s = this.state;
    const ex = s.pendingExchange;
    if (!ex) throw new BattleError('Нет активного обмена ударами.');
    if (exchangeId !== undefined && exchangeId !== ex.id) throw new BattleError('Устаревший обмен ударами.');
    const attacker = this.actor(ex.attackerId);
    const target = this.actor(ex.targetId);
    const baseWeapon = attacker.weapons.find((w) => w.uid === (ex.baseWeaponUid ?? ex.weaponUid)) ?? attacker.weapons.find((w) => w.uid === ex.weaponUid);
    const weapon = ex.attackProfile ? { ...baseWeapon, ...ex.attackProfile } : baseWeapon;
    const parryWeapon = ex.defense.type === 'parry' ? target.weapons.find((w) => w.uid === ex.defense.weaponUid) : null;
    const isRanged = Boolean(ex.isRanged);
    const isThrown = Boolean(ex.thrown);
    const targetPart = ex.targetPart ?? 'body';
    const bodyHit = targetPart === 'body';
    const targetWeaponForAttack = targetPart === 'weapon' ? target.weapons.find((w) => w.uid === ex.targetWeaponUid) : null;
    const options = this.getEffectOptions(ex);
    const chosenA = this._normalizeChosen(ex, choices, 'attacker');
    const chosenD = this._normalizeChosen(ex, choices, 'defender');
    const A = chosenA.map;
    const D = chosenD.map;
    const attCount = options.counts.attacker;
    const defCount = options.counts.defender;
    if (chosenA.total > attCount) throw new BattleError('У атакующего недостаточно спецэффектов для такого выбора.');
    if (chosenD.total > defCount) throw new BattleError('У защищающегося недостаточно спецэффектов для такого выбора.');
    s.stats.effects += chosenA.total + chosenD.total;
    // Подготовить контрприём: либо срабатывает заранее заготовленная ловушка, либо защитник закладывает новую.
    const counterNotes = [];
    let counterInfo = null;
    const counterName = (m) => (m === 'disarm' ? 'выбить оружие' : 'опрокинуть атакующего');
    // Сначала проверяются ранее заготовленные ловушки против выбранных сейчас эффектов атакующего.
    const storedCounters = Array.isArray(target.conditions.counters) ? target.conditions.counters : [];
    for (const anticipated of Object.keys(A)) {
      const idx = storedCounters.findIndex((c) => c.by === target.uid && c.effectId === anticipated && c.targetId === attacker.uid);
      if (idx < 0) continue;
      const prepared = storedCounters.splice(idx, 1)[0];
      target.conditions.counters = storedCounters;
      A[anticipated].count -= 1;
      if (A[anticipated].count <= 0) delete A[anticipated];
      const effectName = options.attacker.find((o) => o.id === anticipated)?.name ?? prepared.effectName ?? anticipated;
      if (prepared.move === 'disarm') {
        if (baseWeapon && !baseWeapon.natural) {
          baseWeapon.dropped = true;
          if (attacker.guard?.weaponUid === baseWeapon.uid) attacker.guard = null;
        }
        counterNotes.push(`Контрприём (${target.name}): предугаданный эффект «${effectName}» сорван, ${attacker.name} роняет ${baseWeapon.name}`);
      } else {
        attacker.conditions.prone = true;
        counterNotes.push(`Контрприём (${target.name}): предугаданный эффект «${effectName}» сорван, ${attacker.name} опрокинут на землю`);
      }
      counterInfo = { triggered: { effectId: anticipated, effectName, move: prepared.move, by: target.name } };
      this._log({ type: 'effect', tone: 'gold', actorId: target.uid, title: `Контрприём: ${target.name}`, text: counterNotes[counterNotes.length - 1] });
      break;
    }
    if (D.prepareCounter) {
      const anticipated = D.prepareCounter.counterEffectId;
      const move = D.prepareCounter.counterMoveId;
      const effectName = options.attacker.find((o) => o.id === anticipated)?.name ?? anticipated;
      storedCounters.push({ effectId: anticipated, effectName, move, by: target.uid, targetId: attacker.uid, round: s.round });
      target.conditions.counters = storedCounters;
      counterNotes.push(`Подготовить контрприём: заготовлена ловушка против «${effectName}» (${counterName(move)}). Если ${attacker.name} применит этот эффект — он будет сорван и заменён автоматическим контрманёвром.`);
      counterInfo = { ...(counterInfo ?? {}), prepared: { effectId: anticipated, effectName, move, targetId: attacker.uid } };
      this._log({ type: 'effect', tone: 'gold', actorId: target.uid, title: `Подготовить контрприём: ${target.name}`, text: `${target.name} втайне готовится к эффекту «${effectName}»: ${counterName(move)}.` });
    }
    const forceFailAtt = Boolean(A.forceFail);
    const forceFailDef = Boolean(D.forceFail);
    const bypassParry = Boolean(A.bypassParry);
    const bypassArmor = Boolean(A.bypassArmor);
    const enhancedParry = Boolean(D.enhancedParry);
    const maxDamage = A.maxDamage?.count ?? 0;
    const holdBack = Boolean(choices.holdBack);
    const result = {
      exchangeId: ex.id,
      attackerId: attacker.uid,
      targetId: target.uid,
      chosenAttacker: chosenA.list,
      chosenDefender: chosenD.list,
      effects: [],
      notes: [],
      damage: null,
      hitLocation: null,
      hpDamage: 0,
      weaponDamage: null,
      targetOut: false,
      attackerOut: false,
      outcome: '',
    };
    let weaponStrikeDone = false;
    let entangleApplied = false;
    let skipKnockback = Boolean(D.brace);
    let flurryPending = false;
    const addEffect = (text) => {
      result.effects.push(text);
      result.notes.push(text);
    };
    for (const t of counterNotes) addEffect(t);
    if (counterInfo?.triggered) result.counterTriggered = counterInfo.triggered;
    if (counterInfo?.prepared) result.counterPrepared = counterInfo.prepared;

    // Расширения спецэффектов: onSelect — до расчёта урона.
    const extBaseCtx = {
      battle: this, state: s, exchange: ex, attacker, target, weapon, baseWeapon, parryWeapon,
      result, A, D, addEffect, log: (entry) => this._log(entry), rng: this.rng,
      isRanged, isThrown, bodyHit, locKey: null, loc: null, hpDamage: 0,
    };
    for (const id of [...Object.keys(A), ...Object.keys(D)]) {
      const def = getEffectExtension(id);
      if (typeof def?.onSelect === 'function') def.onSelect(extBaseCtx);
    }

    // Подменить цель: критический провал атакующего перенаправляется в постороннего.
    if (D.substituteTarget) {
      const newTarget = this.actor(D.substituteTarget.newTargetId);
      if (!newTarget) throw new BattleError('Новая цель подмены не найдена.');
      const locRoll = rollDie(20, this.rng);
      const locKey = hitLocationFromRoll(newTarget, locRoll);
      const loc = locationByKey(newTarget, locKey);
      if (isRanged && baseWeapon.kind === 'ranged') { baseWeapon.loaded = false; baseWeapon.reloadProgress = 0; }
      if (isThrown) { baseWeapon.dropped = true; baseWeapon.reloadProgress = 0; }
      if (attacker.conditions.inCover) attacker.conditions.inCover = null;
      const dmg = this._rollAttackDamage(attacker, weapon, { holdBack: false, ranged: Boolean(isRanged || isThrown) });
      const armor = newTarget.armor[locKey] || { ap: 0 };
      const covered = baseWeapon.natural || baseWeapon.kind === 'natural' ? 0 : Math.max(armor.ap ?? 0, this._spellArmor(newTarget));
      const hpDmg = Math.max(0, dmg.afterHalving - covered);
      let applied = null;
      const fakeCheck = { ...ex.attackerCheck, tier: 'success', tierNum: TIER.success.num, tierLabel: 'Успех (подмена цели)' };
      if (hpDmg > 0) applied = this._applyHpDamage(newTarget, locKey, hpDmg, attacker, { attackerCheck: fakeCheck, forceFail: false });
      result.targetId = newTarget.uid;
      result.substituted = true;
      result.substitutedFor = target.uid;
      result.hitLocation = { key: locKey, name: loc?.name ?? locKey, roll: locRoll, chosen: false };
      result.damage = {
        raw: dmg.raw, afterHoldBack: dmg.afterHalving, afterHalving: dmg.afterHalving, afterRange: dmg.afterHalving,
        afterParry: dmg.afterHalving, afterGuard: dmg.afterHalving, afterCover: dmg.afterHalving, coverAbsorbed: 0,
        armorAbsorbed: Math.max(0, dmg.afterHalving - hpDmg), afterArmor: hpDmg, hpDamage: hpDmg, text: dmg.text, notes: [],
        weaponRoll: dmg.weaponRoll, dmRoll: dmg.dmRoll,
      };
      result.hpDamage = hpDmg;
      result.wound = applied;
      result.targetOut = isOut(newTarget);
      result.attackerOut = isOut(attacker);
      addEffect(`Подмена цели: ${target.name} отклоняет удар в ${newTarget.name} — ${loc?.name ?? locKey}, ${hpDmg} урона (×0 спецэффектов).`);
      this._log({ type: 'damage', tone: hpDmg > 0 ? 'blood' : 'muted', title: `Подмена цели: ${attacker.name} → ${newTarget.name}`, text: `Критический провал ${attacker.name} обращён против постороннего: ${dmg.text} · броня ${covered} → ${hpDmg} ОЗ в ${loc?.name ?? locKey}.` });
      result.outcome = isOut(newTarget) ? `${newTarget.name} выведен из боя` : hpDmg > 0 ? `Удар перенаправлен в ${newTarget.name}` : `Удар перенаправлен в ${newTarget.name}, но броня выдержала`;
      this._cleanupRestraints();
      this._cleanupPendingRiposte();
      s.pendingExchange = null;
      const ended = this._evaluateVictory();
      if (!ended && s.activeActor === attacker.uid) this._completeActiveTurn(attacker);
      result.finished = s.finished;
      result.winner = s.winner;
      return result;
    }
    const evaded = Boolean(ex.evaded);
    const evaderHumanoid = target.locations.some((l) => l.key === 'rArm') && target.locations.some((l) => l.key === 'lArm');
    const evaderFailed = !ex.defenderCheck.auto && ex.defenderCheck.tierNum < 2;
    if (ex.defense.type === 'evade' && ex.kind !== 'closingCounter' && (evaderHumanoid || evaderFailed)) {
      const wasProne = target.conditions.prone;
      target.conditions.prone = true;
      result.evadeProne = true;
      if (!wasProne) addEffect(`${target.name} уходит перекатом и оказывается лежащим`);
    }
    // Выстрел расходует заряд, даже если атака не достигла цели или защитник увернулся.
    if (isRanged && baseWeapon.kind === 'ranged') {
      baseWeapon.loaded = false;
      baseWeapon.reloadProgress = 0;
      if (attacker.guard?.weaponUid === baseWeapon.uid) attacker.guard = null;
    }
    // Метательное оружие покидает руку при любом исходе броска: попало, вонзилось или упало рядом с целью.
    if (isThrown) {
      baseWeapon.dropped = true;
      baseWeapon.reloadProgress = 0;
      if (attacker.guard?.weaponUid === baseWeapon.uid) attacker.guard = null;
      result.thrown = true;
      this._log({
        type: 'effect',
        title: `Бросок: ${attacker.name}`,
        text: `${baseWeapon.name} покидает руку. ${target.name} в ${geoDistance(attacker.pos, target.pos).toFixed(1)} м.${(baseWeapon.effects || []).includes('impale') ? ' При Пронзании оружие останется в ране.' : ''}`,
      });
    }

    // 1. Защитные эффекты защищающегося.
    if (D.randomInjury) {
      addEffect('Случайная травма');
      const roll = rollDie(20, this.rng);
      const locKey = hitLocationFromRoll(attacker, roll);
      const dmg = this._rollWeaponDamageSet(attacker, baseWeapon, {});
      const bypass = Boolean(baseWeapon.natural || baseWeapon.kind === 'natural');
      const armor = attacker.armor[locKey];
      const hpDmg = bypass ? dmg.raw : Math.max(0, dmg.raw - (armor?.ap ?? 0));
      this._log({
        type: 'effect',
        tone: 'blood',
        title: `Случайная травма: ${attacker.name}`,
        text: `Защита ${target.name} разворачивает оружие. d20=${roll} → ${locationByKey(attacker, locKey)?.name}. Урон ${dmg.text}${bypass ? ' · без брони' : ` · броня ${armor?.ap ?? 0}`} → ${hpDmg} ОЗ.`,
      });
      if (hpDmg > 0) {
        const r = this._applyHpDamage(attacker, locKey, hpDmg, target, { attackerCheck: ex.defenderCheck, forceFail: false });
        result.selfDamage = r;
        result.attackerOut = isOut(attacker);
      }
      if (attacker.conditions.dead) result.attackerOut = true;
    }
    if (D.standUp) {
      target.conditions.prone = false;
      addEffect(`Вскочить: ${target.name} встаёт на ноги`);
      this._log({ type: 'effect', tone: 'steel', actorId: target.uid, title: 'Вскочить', text: `${target.name} воспользовался брешью и поднялся.` });
    }
    if (D.blind) {
      addEffect('Ослепить противника');
      const useEvade = !(parryWeapon && parryWeapon.kind === 'shield');
      const baseSkill = useEvade ? (attacker.skills.evade ?? 0) : this.styleFor(attacker, weapon).value;
      const grade = Math.min(fatigueGrade(attacker.fatigue), 0);
      const opp = this._opposedRecheck(ex.defenderCheck, { skill: baseSkill, grade });
      const check = opp.defender;
      const defended = !forceFailDef && opposedWinner(opp.attacker, check, 'a') === 'b';
      this._log({
        type: 'check',
        tone: defended ? 'steel' : 'blood',
        actorId: attacker.uid,
        title: `Ослепление: ${attacker.name}`,
        text: `${useEvade ? 'Уклонение' : 'Боевой стиль'} ${check.roll} против ${check.skill}% (${check.tierLabel}) против парирования ${ex.defenderCheck.roll} (${ex.defenderCheck.tierLabel}). ${defended ? 'Удалось отвернуться.' : 'Ослеплён!'}${opp.over100 ? ` Навык >100%: обоим −${opp.over100}%.` : ''}`,
        rolls: [{ who: attacker.name, side: attacker.side, label: useEvade ? 'Уклонение' : 'Стиль', roll: check.roll, target: check.skill, tier: check.tier, tierLabel: check.tierLabel }],
      });
      if (!defended) {
        const turns = d3(this.rng);
        attacker.conditions.blindedTurns = Math.max(attacker.conditions.blindedTurns, turns);
        this._log({ type: 'wound', tone: 'blood', actorId: attacker.uid, title: `${attacker.name} ослеплён`, text: `Следующие ${turns} ход(ов) атаки и защита получают «Геркулесову» сложность.` });
      }
    }
    if (D.grabWeapon) {
      addEffect(`Захват оружия: ${baseWeapon.name}`);
      baseWeapon.grabbedBy = target.uid;
      baseWeapon.grabbedByRound = s.round;
      this._log({
        type: 'effect',
        tone: 'steel',
        actorId: attacker.uid,
        title: `Захват оружия: ${baseWeapon.name}`,
        text: `${target.name} зажимает оружие. ${attacker.name} должен в свой ход потратить ОД и вырвать его действием «Вырваться».`,
      });
    }
    if (D.damageWeapon) {
      addEffect(`Повреждение оружия: ${baseWeapon.name}`);
      const dmg = this._rollAttackDamage(attacker, baseWeapon, { maxDamage: 0, impale: false, holdBack: false });
      const wr = this._applyWeaponDamage(baseWeapon, dmg.afterHalving, target.name);
      result.weaponDamage = { ...wr, weaponName: baseWeapon.name, raw: dmg.afterHalving, text: dmg.text, side: 'defender' };
      this._log({
        type: 'effect',
        tone: 'blood',
        title: `Оружие трещит: ${baseWeapon.name}`,
        text: `${target.name} направляет удар в оружие. Урон ${dmg.afterHalving} − AP ${baseWeapon.ap ?? 0} → −${wr.applied} ОЗ оружия. Осталось ${wr.afterHp}/${baseWeapon.maxHp}${wr.broken ? ' · ОРУЖИЕ СЛОМАНО' : ''}.`,
      });
    }
    if (D.disarm) {
      addEffect(`Обезоружить: ${baseWeapon.name}`);
      const resistGrade = this._disarmResistGrade(ex, 'defender');
      let resisted = false;
      if (!forceFailDef) {
        const style = this.styleFor(attacker, baseWeapon);
        const opp = this._opposedRecheck(ex.defenderCheck, { skill: style.value, grade: resistGrade });
        const check = opp.defender;
        resisted = opposedWinner(opp.attacker, check, 'a') === 'b';
        this._log({
          type: 'check',
          tone: resisted ? 'steel' : 'blood',
          actorId: attacker.uid,
          title: `Обезоруживание: ${attacker.name}`,
          text: `Боевой стиль ${check.roll} против ${check.skill}% (${check.tierLabel}${resistGrade ? `, ${gradeLabel(resistGrade)}` : ''}) против ${ex.defenderCheck.roll} (${ex.defenderCheck.tierLabel}). ${resisted ? 'Оружие удержано.' : 'Оружие выбито!'}${opp.over100 ? ` Навык >100%: обоим −${opp.over100}%.` : ''}`,
          rolls: [{ who: attacker.name, side: attacker.side, label: 'Стиль', roll: check.roll, target: check.skill, tier: check.tier, tierLabel: check.tierLabel }],
        });
      }
      if (!resisted) {
        this._dropWeapon(attacker, baseWeapon, `${target.name} выбивает ${baseWeapon.name}`);
      } else {
        addEffect(`Оружие удержано (${baseWeapon.name})`);
      }
    }
    if (D.overextend) {
      attacker.conditions.blockAttackTurns = Math.max(attacker.conditions.blockAttackTurns || 0, 1);
      addEffect(`Выманить на перерастяжку: ${attacker.name} не сможет атаковать в следующий ход`);
      this._log({ type: 'effect', tone: 'steel', actorId: attacker.uid, title: 'Перерастяжка', text: `${target.name} отступает в сторону: следующая попытка атаки ${attacker.name} сорвана.` });
    }
    if (D.brace) {
      skipKnockback = true;
      addEffect(`Устоять: ${target.name} гасит Отбрасывание`);
      this._log({ type: 'effect', tone: 'steel', actorId: target.uid, title: 'Устоять', text: `${target.name} упирается и полностью избегает Отбрасывания от этого удара.` });
    }
    if (D.trip && bodyHit) {
      addEffect('Опрокинуть противника');
      const tr = this._resolveTripAgainstCheck(attacker, ex.defenderCheck, { forceFail: forceFailDef });
      if (!tr.ok) {
        attacker.conditions.prone = true;
        addEffect(`${attacker.name} падает ничком`);
        addEffect('Упавший теряет стойку щита и прицеливание');
        if (attacker.guard) attacker.guard = null;
        attacker.aimed = false;
      }
    }
    if (D.scar) {
      addEffect('Оставить шрам');
      const loc = attacker.locations.find((l) => l.key === 'head') ?? attacker.locations.find((l) => l.vital) ?? attacker.locations[0];
      if (loc) {
        attacker.conditions.scars = [...(attacker.conditions.scars || []), { loc: loc.key, locName: loc.name, by: target.name, round: s.round }];
        result.scars = attacker.conditions.scars;
        this._log({ type: 'effect', tone: 'blood', actorId: attacker.uid, title: `Шрам: ${attacker.name}`, text: `${target.name} оставляет памятный шрам на локации «${loc.name}».` });
      }
    }
    if (D.slipFree) {
      const freed = this._releaseAllRestraints(target, 'Выскользнуть');
      addEffect(freed.length ? `Выскользнуть: ${freed.join(', ')}` : 'Выскользнуть');
      this._log({ type: 'effect', tone: 'gold', actorId: target.uid, title: `Выскользнуть: ${target.name}`, text: freed.length ? `${target.name} освобождается: ${freed.join(', ')}.` : 'Захватов не осталось.' });
    }
    if (D.withdraw) {
      const wd = this._withdrawFrom(target, attacker, result);
      addEffect(wd.moved ? `Отход: ${target.name} выходит из соприкосновения (${wd.moved.toFixed(1)} м)` : 'Отход не удался: нет свободного места');
    }
    if (D.closeDistance) {
      const cd = this._applyDistanceEffect('close', attacker, target, result);
      addEffect(cd.ok ? `Близкая дистанция: ${cd.movedName} сокращает дистанцию` : 'Близкая дистанция не удалась');
    }
    if (D.openDistance) {
      const od = this._applyDistanceEffect('open', attacker, target, result);
      addEffect(od.ok ? `Открыть дистанцию: ${od.movedName} отходит на длину оружия` : 'Открыть дистанцию не удалось');
    }
    if (D.weaponMalfunction && baseWeapon) {
      baseWeapon.broken = true;
      baseWeapon.malfunction = true;
      if (attacker.guard?.weaponUid === baseWeapon.uid) attacker.guard = null;
      addEffect(`Отказ оружия: ${baseWeapon.name}`);
      this._log({
        type: 'effect', tone: 'blood', actorId: attacker.uid, title: `Отказ оружия: ${baseWeapon.name}`,
        text: `Критический провал вывел оружие из строя. ${attacker.name} не сможет пользоваться им, пока не починит вне боя.`,
      });
    }
    if (D.takeWeapon) {
      const taken = baseWeapon;
      const takenCandidate = this._takeWeaponTarget(ex, 'defender');
      let resisted = false;
      if (takenCandidate) {
        if (!forceFailDef) {
          const style = this.styleFor(attacker, takenCandidate);
          const opp = this._opposedRecheck(ex.defenderCheck, { skill: style.value, grade: this._baseConditionGrade(attacker, { ranged: false }) });
          const check = opp.defender;
          resisted = opposedWinner(opp.attacker, check, 'a') === 'b';
          this._log({
            type: 'check', tone: resisted ? 'steel' : 'blood', actorId: attacker.uid, title: `Отобрать оружие: ${attacker.name}`,
            text: `Боевой стиль ${check.roll} против ${check.skill}% (${check.tierLabel}) против броска защиты ${ex.defenderCheck.roll} (${ex.defenderCheck.tierLabel}). ${resisted ? 'Оружие удержано.' : 'Оружие вырвано из рук!'}${opp.over100 ? ` Навык >100%: обоим −${opp.over100}%.` : ''}`,
            rolls: [{ who: attacker.name, side: attacker.side, label: 'Стиль', roll: check.roll, target: check.skill, tier: check.tier, tierLabel: check.tierLabel }],
          });
        }
        if (!resisted) {
          const nm = this._transferWeapon(attacker, target, takenCandidate);
          addEffect(`Отобрать оружие: ${nm} переходит к ${target.name}`);
        } else addEffect(`Оружие удержано (${takenCandidate.name})`);
      }
    }
    let surrenderedByDefender = false;
    if (D.surrender) {
      addEffect('Принудить к сдаче');
      const wp = this._resolveWillpowerAgainstCheck(attacker, ex.defenderCheck, { forceFail: forceFailDef, reason: `Требование ${target.name} сложить оружие` });
      if (!wp.ok) {
        this._surrenderActor(attacker, `${target.name} принуждает к сдаче`);
        surrenderedByDefender = true;
        result.attackerSurrendered = true;
      }
    }

    // 2. Атакующие эффекты, не зависящие от урона.
    let surrenderedByAttacker = false;
    let redirectWeaponDamage = false;
    if (A.surrender && !isOut(target)) {
      addEffect('Принудить к сдаче');
      const wp = this._resolveWillpowerAgainstCheck(target, ex.attackerCheck, { forceFail: forceFailAtt, reason: `${attacker.name} требует сдаться` });
      if (!wp.ok) {
        this._surrenderActor(target, `${attacker.name} принуждает к сдаче`);
        surrenderedByAttacker = true;
        result.targetSurrendered = true;
      }
    }
    if (A.press && !isOut(target)) {
      target.conditions.blockAttackTurns = Math.max(target.conditions.blockAttackTurns || 0, 1);
      addEffect(`Натиск: ${target.name} не сможет атаковать в следующий ход`);
      this._log({ type: 'effect', tone: 'steel', actorId: target.uid, title: 'Натиск', text: `${target.name} вынужден только защищаться до своего следующего хода.` });
    }
    if (A.damageWeapon) {
      redirectWeaponDamage = true;
      addEffect(`Повреждение оружия: ${parryWeapon?.name ?? 'парирующее оружие'}`);
    }
    if (A.disarm) {
      addEffect('Обезоружить противника');
      const disarmWeapon = this._disarmTargetWeapon(ex, 'attacker');
      if (disarmWeapon) {
        const resistGrade = this._disarmResistGrade(ex, 'attacker');
        let resisted = false;
        if (!forceFailAtt) {
          const style = this.styleFor(target, disarmWeapon);
          const opp = this._opposedRecheck(ex.attackerCheck, { skill: style.value, grade: resistGrade });
          const check = opp.defender;
          resisted = opposedWinner(opp.attacker, check, 'a') === 'b';
          this._log({
            type: 'check',
            tone: resisted ? 'steel' : 'blood',
            actorId: target.uid,
            title: `Обезоруживание: ${target.name}`,
            text: `Боевой стиль ${check.roll} против ${check.skill}% (${check.tierLabel}${resistGrade ? `, ${gradeLabel(resistGrade)}` : ''}) против ${ex.attackerCheck.roll} (${ex.attackerCheck.tierLabel}). ${resisted ? 'Оружие удержано.' : 'Оружие выбито!'}${opp.over100 ? ` Навык >100%: обоим −${opp.over100}%.` : ''}`,
            rolls: [{ who: target.name, side: target.side, label: 'Стиль', roll: check.roll, target: check.skill, tier: check.tier, tierLabel: check.tierLabel }],
          });
        }
        if (!resisted) this._dropWeapon(target, disarmWeapon, `${attacker.name} выбивает ${disarmWeapon.name}`);
        else addEffect(`Оружие удержано (${disarmWeapon.name})`);
      }
    }
    if (A.trip && bodyHit && !isOut(target)) {
      addEffect('Опрокинуть противника');
      const tr = this._resolveTripAgainstCheck(target, ex.attackerCheck, { forceFail: forceFailAtt });
      if (!tr.ok) {
        target.conditions.prone = true;
        if (target.guard) target.guard = null;
        target.aimed = false;
        addEffect(`${target.name} падает ничком`);
      }
    }
    if (A.scar) {
      addEffect('Оставить шрам');
    }
    if (A.riposte && bodyHit && !isRanged && !isOut(target) && !isOut(attacker)) {
      s.riposteSeq = (s.riposteSeq || 0) + 1;
      s.pendingRiposte = {
        id: s.riposteSeq, attackerId: attacker.uid, targetId: target.uid, weaponUid: baseWeapon.uid,
        round: s.round, cycle: s.cycle, weaponName: baseWeapon.name,
      };
      addEffect(`Ремиз: ${attacker.name} приготовил добивающую атаку ${baseWeapon.name} в следующий ход ${target.name}`);
      this._log({
        type: 'effect', tone: 'steel', actorId: attacker.uid, title: `Ремиз: ${attacker.name}`,
        text: `Серия добивающих ударов ${baseWeapon.name}. В свой следующий ход ${target.name} вынужден будет превратить проактивное действие в реакцию: ответить на атаку ${attacker.name} (защита стоит 1 ОД) или принять удар.`,
      });
    }
    if (A.grabWeapon) {
      const gw = this._takeWeaponTarget(ex, 'attacker');
      const victimWeapon = gw && !gw.broken && !gw.dropped && !gw.grabbedBy && !gw.embeddedIn ? gw : null;
      if (victimWeapon) {
        victimWeapon.grabbedBy = attacker.uid;
        victimWeapon.grabbedByRound = s.round;
        addEffect(`Захват оружия: ${victimWeapon.name}`);
        this._log({
          type: 'effect', tone: 'steel', actorId: attacker.uid, title: `Захват оружия: ${victimWeapon.name}`,
          text: `${attacker.name} зажимает оружие противника телом или позицией. ${target.name} сможет освободить его в свой ход действием «Вырваться» (встречный бросок Грубой силы).`,
        });
      } else {
        addEffect('Захват оружия не удался: предмет уже недоступен');
      }
    }
    if (A.takeWeapon && bodyHit) {
      const takeTarget = this._takeWeaponTarget(ex, 'attacker');
      if (takeTarget) {
        let resisted = false;
        if (!forceFailAtt) {
          const style = this.styleFor(target, takeTarget);
          const opp = this._opposedRecheck(ex.attackerCheck, { skill: style.value, grade: this._baseConditionGrade(target, { ranged: false }) });
          const check = opp.defender;
          resisted = opposedWinner(opp.attacker, check, 'a') === 'b';
          this._log({
            type: 'check', tone: resisted ? 'steel' : 'blood', actorId: target.uid, title: `Отобрать оружие: ${target.name}`,
            text: `Боевой стиль ${check.roll} против ${check.skill}% (${check.tierLabel}) против броска атаки ${ex.attackerCheck.roll} (${ex.attackerCheck.tierLabel}). ${resisted ? 'Оружие удержано.' : 'Оружие вырвано из рук!'}${opp.over100 ? ` Навык >100%: обоим −${opp.over100}%.` : ''}`,
            rolls: [{ who: target.name, side: target.side, label: 'Стиль', roll: check.roll, target: check.skill, tier: check.tier, tierLabel: check.tierLabel }],
          });
        }
        if (!resisted) {
          const nm = this._transferWeapon(target, attacker, takeTarget);
          addEffect(`Отобрать оружие: ${nm} переходит к ${attacker.name}`);
        } else addEffect(`Оружие удержано (${takeTarget.name})`);
      }
    }
    if (A.grab && bodyHit && !target.conditions.dead) {
      this._startGrapple(attacker, target, result);
      addEffect(`Захват: ${target.name} удерживается (${attacker.name})`);
    }
    if (A.flurry && bodyHit && !isOut(attacker) && attacker.ap.current >= 1) {
      const unarmedAtk = Boolean(weapon.fallbackUnarmed || weapon.unarmed || weapon.natural || weapon.kind === 'natural' || weapon.weaponId === 'unarmedStrike');
      const partners = unarmedAtk ? [] : this._pairedPartners(attacker, baseWeapon.uid).filter((w) => this._hasPairedStyleTrait(attacker, w) || this._hasPairedStyleTrait(attacker, baseWeapon));
      const paired = !unarmedAtk && partners.length > 0;
      s.flurry = { actorId: attacker.uid, targetId: target.uid, round: s.round, lastWeaponUid: baseWeapon.uid, paired };
      flurryPending = true;
      if (paired) {
        addEffect(`Шквал: доступна дополнительная атака вторым оружием (${partners.map((w) => w.name).join(' / ')}) за 1 ОД`);
        this._log({ type: 'effect', tone: 'gold', actorId: attacker.uid, title: `Шквал (пара оружия): ${attacker.name}`, text: `Черта «Пан или пропал» позволяет немедленно ударить вторым оружием (${partners.map((w) => w.name).join(' / ')}) за 1 ОД. Следующая атака серии должна чередовать оружие.` });
      } else {
        addEffect('Шквал: доступна дополнительная атака без оружия за 1 ОД');
        this._log({ type: 'effect', tone: 'gold', actorId: attacker.uid, title: `Шквал: ${attacker.name}`, text: 'Можно немедленно провести ещё одну атаку без оружия (кулаком, локтем, коленом или ногой) за 1 ОД, не дожидаясь следующего хода.' });
      }
    }
    if (A.closeDistance) {
      const cd = this._applyDistanceEffect('close', attacker, target, result);
      addEffect(cd.ok ? `Близкая дистанция: ${cd.movedName} сокращает дистанцию` : 'Близкая дистанция не удалась');
    }
    if (A.openDistance) {
      const od = this._applyDistanceEffect('open', attacker, target, result);
      addEffect(od.ok ? `Открыть дистанцию: ${od.movedName} отходит на длину оружия` : 'Открыть дистанцию не удалось');
    }
    if (A.pinDown && isRanged) {
      const wp = this._resolveWillpowerAgainstCheck(target, ex.attackerCheck, { forceFail: forceFailAtt, reason: 'Прижать к земле' });
      if (!wp.ok) {
        target.conditions.blockRangedTurns = Math.max(target.conditions.blockRangedTurns || 0, 1);
        addEffect(`Прижать к земле: ${target.name} не сможет стрелять в свой следующий ход`);
        this._log({ type: 'effect', tone: 'steel', actorId: target.uid, title: `Прижат огнём: ${target.name}`, text: 'Провал Силы воли. В свой следующий ход цель не может стрелять, хотя может укрываться, перезаряжать оружие и двигаться.' });
      } else addEffect(`Прижать к земле не удалось: ${target.name} выдержал(а) волю`);
    }
    if (A.rapidReload && baseWeapon?.ranged) {
      const maxBonus = Math.max(0, (baseWeapon.ranged.reload ?? 1) - 1);
      baseWeapon.reloadBonus = Math.min(maxBonus, (baseWeapon.reloadBonus ?? 0) + (A.rapidReload.count ?? 1));
      addEffect(`Быстрая перезарядка: ${baseWeapon.name} — следующая перезарядка ${this._effectiveReload(baseWeapon)} ход(а)`);
      this._log({ type: 'effect', tone: 'steel', actorId: attacker.uid, title: `Быстрая перезарядка: ${baseWeapon.name}`, text: `Следующая перезарядка потребует ${this._effectiveReload(baseWeapon)} действи(я) «Приготовить оружие».` });
    }

    // 3. Повреждение оружия атакующим — весь удар уходит в предмет, а не во владельца.
    if (redirectWeaponDamage && parryWeapon) {
      const dmg = this._rollAttackDamage(attacker, weapon, { maxDamage, impale: false, holdBack });
      const wr = this._applyWeaponDamage(parryWeapon, dmg.afterHalving, attacker.name);
      result.weaponDamage = { ...wr, weaponName: parryWeapon.name, raw: dmg.afterHalving, text: dmg.text, side: 'attacker' };
      this._log({
        type: 'effect',
        tone: 'blood',
        title: `Удар по оружию: ${parryWeapon.name}`,
        text: `Урон ${dmg.text} → ${dmg.afterHalving} − AP ${parryWeapon.ap ?? 0} → −${wr.applied} ОЗ оружия. Осталось ${wr.afterHp}/${parryWeapon.maxHp}${wr.broken ? ' · СЛОМАНО' : ''}.`,
      });
      if (result.weaponDamage.broken) addEffect(`${parryWeapon.name} сломано`);
      else addEffect(`${parryWeapon.name}: −${wr.applied} ОЗ (осталось ${wr.afterHp})`);
      result.damage = { raw: dmg.afterHalving, afterHalving: dmg.afterHalving, parried: 0, afterParry: dmg.afterHalving, armor: 0, hpDamage: 0, toWeapon: true, text: dmg.text };
    }

    // 3b. Удар по оружию, которым противник удерживает дистанцию.
    if (ex.attackerSuccess && !evaded && targetPart === 'weapon' && targetWeaponForAttack && !surrenderedByAttacker && !surrenderedByDefender) {
      weaponStrikeDone = true;
      const dmg = this._rollAttackDamage(attacker, weapon, { maxDamage, impale: false, holdBack });
      let current = dmg.afterHalving;
      const notes = [];
      if (ex.defense.type === 'parry' && ex.defenderSuccess && !bypassParry) {
        if (enhancedParry) {
          current = 0;
          notes.push('усиленное парирование: удар отведён');
        } else {
          const before = current;
          current = applyParryReduction(current, weapon.size, parryWeapon?.size ?? 0);
          if (current === 0) notes.push('парирование отразило удар по оружию');
          else if (current < before) notes.push(`парирование снизило урон по оружию до ${current}`);
          else notes.push('парирование не снизило урон по оружию');
        }
      }
      const wr = this._applyWeaponDamage(targetWeaponForAttack, current, attacker.name);
      result.weaponDamage = { ...wr, weaponName: targetWeaponForAttack.name, raw: current, text: dmg.text, side: 'target' };
      result.damage = {
        raw: dmg.raw, afterHoldBack: dmg.afterHalving, afterRange: dmg.afterHalving, afterParry: current, afterGuard: current,
        afterArmor: 0, hpDamage: 0, armorAbsorbed: 0, toWeapon: true, text: dmg.text, notes,
      };
      this._log({
        type: 'effect', tone: wr.broken ? 'blood' : 'steel', title: `Удар по оружию: ${targetWeaponForAttack.name}`,
        text: `${attacker.name} бьёт по оружию, удерживающему его на дистанции. Урон ${dmg.text}${notes.length ? ` · ${notes.join('; ')}` : ''} → ${current} − AP ${targetWeaponForAttack.ap ?? 0} → −${wr.applied} ОЗ оружия. Осталось ${wr.afterHp}/${targetWeaponForAttack.maxHp}${wr.broken ? ' · ОРУЖИЕ СЛОМАНО' : ''}.`,
      });
      addEffect(wr.broken ? `${targetWeaponForAttack.name} сломано` : `${targetWeaponForAttack.name}: −${wr.applied} ОЗ (осталось ${wr.afterHp})`);
    }

    // 4. Обычный удар.
    if (ex.attackerSuccess && !evaded && bodyHit && !weaponStrikeDone && !redirectWeaponDamage && !surrenderedByAttacker && !surrenderedByDefender) {
      const chosenLoc = A.chooseLocation?.location ?? null;
      // Конный воин по пешему существу бьёт по таблице d10+10 (локации 11–20).
      const locationRoll = attacker.conditions.mounted && !target.conditions.mounted
        ? 10 + rollDie(10, this.rng)
        : rollDie(20, this.rng);
      let locKey = chosenLoc || hitLocationFromRoll(target, locationRoll);
      let aimedFromKey = null;
      if (A.aimedShot) {
        const shifted = this._shiftAimedLocation(target, locKey);
        if (shifted !== locKey) { aimedFromKey = locKey; locKey = shifted; }
      }
      const loc = locationByKey(target, locKey);
      result.hitLocation = {
        key: locKey, name: loc?.name ?? '—', roll: chosenLoc ? null : locationRoll, chosen: Boolean(chosenLoc),
        aimedShift: aimedFromKey ? { from: aimedFromKey, fromName: locationByKey(target, aimedFromKey)?.name, to: loc?.name } : null,
      };
      if (A.entangle && bodyHit && !target.conditions.entangled && !target.conditions.dead) {
        entangleApplied = this._applyEntangle(attacker, target, baseWeapon, locKey, result);
        if (entangleApplied) addEffect(`Опутывание: ${loc?.name ?? locKey} (${baseWeapon.name})`);
      }
      const dmg = this._rollAttackDamage(attacker, weapon, {
        maxDamage,
        impale: Boolean(A.impale),
        holdBack,
        ranged: Boolean(isRanged || isThrown),
      });
      let current = dmg.afterHalving;
      const stages = {
        raw: dmg.raw,
        afterHoldBack: dmg.afterHalving,
        afterRange: dmg.afterHalving,
        afterParry: dmg.afterHalving,
        afterGuard: dmg.afterHalving,
        afterArmor: dmg.afterHalving,
        hpDamage: 0,
        armorAbsorbed: 0,
        sunder: null,
      };
      const notes = [];
      // Дальняя дистанция.
      if (ex.band === 'far') {
        current = halveDamage(current);
        stages.afterRange = current;
        notes.push('дальняя дистанция: урон вдвое');
      }
      // Парирование.
      let parryFactor = 1;
      if (ex.defense.type === 'parry' && ex.defenderSuccess && !bypassParry) {
        if (enhancedParry) {
          parryFactor = 0;
          current = 0;
          notes.push('усиленное парирование: весь урон отражён');
        } else {
          const before = current;
          current = applyParryReduction(current, weapon.size, parryWeapon.size);
          parryFactor = before > 0 ? current / before : 1;
          if (current === 0) notes.push(`парирование (${parryWeapon.name}): урон отражён полностью`);
          else if (current < before) notes.push(`парирование (${parryWeapon.name}): урон снижен вдвое до ${current}`);
          else notes.push(`парирование (${parryWeapon.name}): оружие слишком мало, урон не снижен`);
        }
      } else if (ex.defense.type === 'parry' && ex.defenderSuccess && bypassParry) {
        notes.push('обход парирования: защита не снижает урон');
      }
      stages.afterParry = current;
      // Пассивный блок щитом (если он не использован для активного парирования).
      const guard = target.guard;
      let guardApplied = false;
      if (guard && current > 0) {
        const gw = target.weapons.find((w) => w.uid === guard.weaponUid);
        const guardIsParryWeapon = ex.defense.type === 'parry' && ex.defense.weaponUid === guard.weaponUid;
        if (gw && !guardIsParryWeapon && !this.weaponUnavailable(target, gw, { ignoreGuard: true }) && guard.locs.includes(locKey)) {
          const before = current;
          current = applyParryReduction(current, weapon.size, gw.size);
          guardApplied = true;
          parryFactor *= before > 0 ? current / before : 1;
          if (current === 0) notes.push(`пассивный блок (${gw.name}): удар остановлен`);
          else if (current < before) notes.push(`пассивный блок (${gw.name}): урон снижен до ${current}`);
          else notes.push(`пассивный блок (${gw.name}): щит слишком мал`);
        }
      }
      stages.afterGuard = current;
      // Укрытие: скрытые локации принимают удар на себя (прочность укрытия — 5 для частичного, 8 для полного).
      let coverAbsorbed = 0;
      if (ex.cover && ex.cover.level !== 'none' && !A.bypassCover && current > 0 && this._locationCoveredBy(locKey, ex.cover.level)) {
        const cap = ex.cover.ap || this._coverAp(ex.cover.level);
        coverAbsorbed = Math.min(current, cap);
        if (coverAbsorbed > 0) {
          current -= coverAbsorbed;
          notes.push(current === 0 ? `укрытие (${ex.cover.level === 'full' ? 'полное' : 'частичное'}) поглотило весь удар (${coverAbsorbed})` : `укрытие поглотило ${coverAbsorbed}, остаток ${current}`);
          if (current === 0) stages.coverStopped = true;
        }
      }
      stages.coverAbsorbed = coverAbsorbed;
      stages.afterCover = current;
      // Броня и раскалывание.
      const armor = target.armor[locKey] || { ap: 0, maxAp: 0, natural: false };
      const armorBefore = armor.ap;
      const spellAp = this._spellArmor(target);
      const magicBypass = this._magicArmorBypass(attacker);
      // Обычная броня и магическая защита не складываются: действует наибольшее значение.
      const coveredAp = Math.max(armor.ap, spellAp);
      const effectiveAp = bypassArmor ? 0 : Math.max(0, coveredAp - magicBypass);
      let hpDamage = 0;
      if (current > 0) {
        if (A.sunder && !bypassArmor && effectiveAp > 0) {
          const excess = Math.max(0, current - effectiveAp);
          const newEffective = Math.max(0, effectiveAp - excess);
          const newWorn = Math.max(0, Math.min(armor.ap, newEffective));
          armor.ap = newWorn;
          // Излишек сверх AP сначала уменьшает саму броню; в ОЗ проходит только то, что осталось после её разрушения.
          hpDamage = Math.max(0, excess - effectiveAp);
          stages.sunder = { before: armorBefore, after: armor.ap, hpDamage, effectiveBefore: effectiveAp, effectiveAfter: newEffective };
          stages.armorAbsorbed = Math.max(0, current - hpDamage);
          notes.push(`Раскалывание: броня ${armorBefore}${spellAp ? ` (+${spellAp} маг.)` : ''} → ${newEffective} AP${hpDamage > 0 ? `, ${hpDamage} урона прошло в ОЗ` : ', урон ушёл в броню'}`);
          this._log({
            type: 'effect',
            tone: 'blood',
            title: `Раскалывание брони: ${loc.name}`,
            text: `${target.name}: Очки брони ${armorBefore}${spellAp ? ` (+${spellAp} магической)` : ''} → ${newEffective} AP${armor.natural ? ' (природная защита)' : ''}. ${hpDamage > 0 ? `Остаток ${hpDamage} проходит в Очки здоровья.` : 'Удар приняла на себя защита.'}`,
          });
        } else {
          const ap = effectiveAp;
          hpDamage = Math.max(0, current - ap);
          stages.armorAbsorbed = current - hpDamage;
          if ((bypassArmor || magicBypass) && coveredAp > 0) notes.push(`обход брони: AP ${coveredAp}${magicBypass ? ` (в т. ч. магической ${magicBypass})` : ''} → ${ap}`);
          else if (spellAp > armor.ap) notes.push(`магическая броня −${spellAp}`);
          else if (armor.ap > 0) notes.push(`броня −${armor.ap}`);
        }
        // «Защита» (народная магия): первый урон, прошедший через броню, уменьшается на 1d3, затем эффект снимается.
        const wardIdx = this._magicEffects(target).findIndex((e) => e.mods?.ward);
        if (hpDamage > 0 && wardIdx >= 0) {
          const ward = target.magic.effects[wardIdx];
          const reduction = rollDie(3, this.rng);
          const absorbed = Math.min(hpDamage, reduction);
          hpDamage -= absorbed;
          target.magic.effects.splice(wardIdx, 1);
          notes.push(`«Защита»: −${absorbed} урона (1d3=${reduction}), заклинание рассеялось`);
          this._log({
            type: 'magic',
            tone: 'moss',
            actorId: target.uid,
            title: `Защита: ${target.name}`,
            text: `Первый урон, прошедший через броню, уменьшен на ${absorbed} (1d3=${reduction}). Заклинание «Защита» рассеялось.`,
          });
        }
      }
      // Расширения спецэффектов: modifyDamage — можно изменить hpDamage, stages и notes до применения урона.
      for (const id of [...Object.keys(A), ...Object.keys(D)]) {
        const def = getEffectExtension(id);
        if (typeof def?.modifyDamage !== 'function') continue;
        const mctx = {
          ...extBaseCtx, stages, locKey, loc, dmg, notes, location: loc,
          hpDamage, armorBefore, effectiveAp, coveredAp, spellAp,
        };
        def.modifyDamage(mctx);
        if (Number.isFinite(mctx.hpDamage)) hpDamage = Math.max(0, Math.round(mctx.hpDamage));
      }
      stages.afterArmor = hpDamage;
      stages.hpDamage = hpDamage;
      result.damage = { ...stages, text: dmg.text, weaponRoll: dmg.weaponRoll, dmRoll: dmg.dmRoll, impale: dmg.impale ?? null, notes };
      result.rawDamage = dmg;

      // Итоговая карточка урона.
      const chain = [
        `урон ${dmg.afterHalving}`,
        ex.band === 'far' ? `дистанция → ${stages.afterRange}` : null,
        ex.defenderSuccess && ex.defense.type === 'parry' && !bypassParry ? `парирование → ${stages.afterParry}` : null,
        guardApplied ? `пассивный блок → ${stages.afterGuard}` : null,
        bypassArmor ? 'броня обойдена' : null,
        A.sunder ? null : `броня −${bypassArmor ? 0 : armorBefore} → ${hpDamage} ОЗ`,
      ].filter(Boolean).join(' · ');
      this._log({
        type: 'damage',
        tone: hpDamage > 0 ? 'blood' : 'muted',
        title: `Расчёт урона: ${attacker.name} → ${target.name}`,
        text: `${weapon.name} → ${loc.name}${result.hitLocation.roll ? ` (d20=${result.hitLocation.roll})` : ' (выбор локации)'} · ${dmg.text} · ${notes.length ? `${notes.join('; ')} · ` : ''}итог: ${hpDamage} ОЗ.`,
      });
      if (hpDamage > 0) {
        const silentKill = Boolean(A.killSilently);
        const wasCastingBeforeHit = target.conditions.casting;
        const applied = this._applyHpDamage(target, locKey, hpDamage, attacker, {
          attackerCheck: ex.attackerCheck,
          forceFail: forceFailAtt || silentKill,
        });
        result.hpDamage = applied.damage;
        result.wound = applied;
        if (wasCastingBeforeHit && !target.conditions.casting) {
          result.spellDisrupted = ALL_SPELLS[wasCastingBeforeHit.spellId]?.name ?? wasCastingBeforeHit.spellId;
          addEffect(`Испортить заклинание: «${result.spellDisrupted}» сорвано ранением`);
        }
        s.stats.hits += 1;
        addEffect(`${loc.name}: ${applied.damage} урона → ${applied.hpAfter} ОЗ${applied.woundAfter !== 'light' ? ` (${woundLabel(applied.woundAfter)})` : ''}`);
        if (silentKill) {
          result.silentKill = true;
          target.conditions.silencedRound = s.round;
          addEffect('Убить бесшумно: цель не может поднять тревогу до конца раунда; при тяжёлом/серьёзном ранении Выносливость провалена автоматически');
        }
        if (A.scar) {
          target.conditions.scars = [...(target.conditions.scars || []), { loc: locKey, locName: loc.name, by: attacker.name, round: s.round }];
          result.scars = target.conditions.scars;
          addEffect(`Шрам на локации «${loc.name}» останется навсегда`);
          this._log({ type: 'effect', tone: 'blood', actorId: target.uid, title: `Шрам: ${target.name}`, text: `${attacker.name} оставляет памятный шрам на локации «${loc.name}».` });
        }
        // Эффекты, срабатывающие при ранении.
        if (A.bleed && !target.conditions.dead) {
          if (target.flags?.undead) addEffect('Кровотечение не действует на нежить');
          else {
            const e = this._resolveEnduranceAgainstCheck(target, ex.attackerCheck, { forceFail: forceFailAtt, reason: 'Кровотечение' });
            if (!e.ok) {
              target.conditions.bleeding = true;
              addEffect(`Кровотечение: ${target.name} теряет силы в начале каждого раунда`);
              this._log({ type: 'wound', tone: 'blood', actorId: target.uid, title: `Кровотечение у ${target.name}`, text: 'Рана кровоточит. В начале каждого раунда — +1 уровень усталости, пока Первая помощь не остановит кровь.' });
            }
          }
        }
        if (A.stun && !target.conditions.dead) {
          const e = this._resolveEnduranceAgainstCheck(target, ex.attackerCheck, { forceFail: forceFailAtt, reason: 'Оглушение локации' });
          if (!e.ok) {
            this._applyStunLocation(target, locKey, hpDamage);
            addEffect(`Оглушение локации «${loc.name}» на ${hpDamage} ход(ов)`);
          }
        }
        if (A.impale && !target.conditions.dead) {
          if (isRanged && !isThrown) {
            addEffect(`Пронзание: снаряд вонзается в ${loc.name}`);
            this._log({
              type: 'effect',
              tone: 'blood',
              actorId: attacker.uid,
              title: `Пронзание: ${attacker.name}`,
              text: `Снаряд из ${baseWeapon.name} глубоко застрял в ${loc.name} (${target.name}). Выдернуть его в свой следующий ход стрелок не может; это доступно лишь тому, кто окажется с жертвой в ближнем бою.`,
            });
          } else if (!attacker.weapons.includes(baseWeapon) || baseWeapon.broken || (!isThrown && baseWeapon.dropped)) {
            addEffect('Пронзание: оружие уже выбито или сломано — вонзить его в рану нечем');
          } else {
            baseWeapon.embeddedIn = target.uid;
            baseWeapon.embeddedLoc = locKey;
            if (attacker.guard?.weaponUid === baseWeapon.uid) attacker.guard = null;
            addEffect(`Пронзание: ${baseWeapon.name} вонзается в ${loc.name}`);
            this._log({
              type: 'effect',
              tone: 'blood',
              actorId: attacker.uid,
              title: `Пронзание: ${baseWeapon.name}`,
              text: `Оружие застряло в ${loc.name} (${target.name}). Пока оно в ране, им нельзя ни атаковать, ни парировать. Выдернуть его можно только в ближнем бою с жертвой, действием «Приготовить оружие» и проверкой Грубой силы (сопротивляющаяся цель — встречный бросок).`,
            });
          }
        }
      } else if (A.bleed || A.stun || A.impale) {
        addEffect('Условие ранения не выполнено: урон не прошёл через броню');
      }
      if (A.toppleEnemy) {
        if (result.hpDamage > 0 && !isOut(target)) {
          const shock = this._resolveEnduranceAgainstCheck(target, ex.attackerCheck, { forceFail: forceFailAtt, reason: 'Свалить врага' });
          if (!shock.ok) {
            target.conditions.incapacitated = true;
            target.conditions.shock = true;
            target.conditions.shockUntilRound = s.round + Math.ceil((60 / Math.max(1, target.healingRate)) * 12);
            addEffect(`Свалить врага: ${target.name} в шоке и недееспособен (Первая помощь или магия; само пройдёт через ~${Math.round(60 / Math.max(1, target.healingRate))} мин)`);
            this._log({ type: 'wound', tone: 'blood', actorId: target.uid, title: `Свалить врага: ${target.name}`, text: `Провал Выносливости против броска попадания ${ex.attackerCheck.roll}. ${target.name} не может продолжать бой.` });
          } else {
            addEffect(`Свалить врага: ${target.name} устоял на ногах`);
          }
        } else {
          addEffect('Свалить врага: рана не нанесена');
        }
      }
      if (A.diveCover) {
        const ci = this.takeCoverInfo(attacker.uid);
        if (ci.enabled && ci.obstacle) {
          attacker.conditions.inCover = { key: ci.obstacle.key, cover: ci.obstacle.cover, x: ci.obstacle.x, y: ci.obstacle.y, r: ci.obstacle.r, round: s.round };
          addEffect(`Нырнуть в укрытие: ${attacker.name} снова за препятствием`);
          this._log({ type: 'effect', tone: 'steel', actorId: attacker.uid, title: `Нырнуть в укрытие: ${attacker.name}`, text: 'Стрелок немедленно укрывается за соседним препятствием, не дожидаясь своего следующего хода.' });
        }
      }
      // Толчок работает от выброшенного урона до вычетов.
      if (A.push) {
        this._pushTarget(attacker, target, weapon, dmg.raw, result);
        addEffect('Толчок');
      }
      if (A.throughAndThrough && result.hpDamage > 0) {
        this._applyThroughAndThrough(attacker, target, result, ex);
      }
      if (!skipKnockback && !target.conditions.dead) {
        const kb = this._applyKnockback(attacker, target, dmg.raw, result);
        result.knockback = kb;
        if (kb.moved > 0 || kb.fell) addEffect(`Отбрасывание: ${kb.moved.toFixed(1)} м${kb.fell ? ', цель падает' : ''}`);
      }
      // Если оружие сломано защитником при парировании — оно всё ещё нанесло удар, но уже сломано.
      result.damageText = chain;
    } else if (ex.attackerSuccess && !redirectWeaponDamage) {
      if (surrenderedByAttacker) {
        this._log({ type: 'effect', tone: 'gold', title: 'Удар не нанесён', text: 'Цель сдалась — урон не требуется.' });
      } else if (surrenderedByDefender) {
        this._log({ type: 'effect', tone: 'gold', title: 'Атака остановлена', text: `${attacker.name} сдаётся, удар не нанесён.` });
      }
    }
    // Расширения спецэффектов: onFinish — после всех эффектов обмена, до завершения хода.
    for (const id of [...Object.keys(A), ...Object.keys(D)]) {
      const def = getEffectExtension(id);
      if (typeof def?.onFinish === 'function') def.onFinish({ ...extBaseCtx, hpDamage: result.hpDamage, stages: result.damage });
    }
    // Толчок при перенаправленном ударе по оружию не имеет смысла.
    // 5. Завершение.
    if (baseWeapon?.embeddedIn) {
      // Вонзённое оружие могло быть также захвачено/сломано — приоритет у извлечения.
      baseWeapon.grabbedBy = null;
    }
    this._cleanupRestraints();
    this._cleanupPendingRiposte();
    result.targetOut = isOut(target);
    const targetDead = target.conditions.dead;
    const attackerDead = attacker.conditions.dead;
    if (targetDead || attackerDead) {
      result.outcome = targetDead && attackerDead ? 'Оба бойца падают' : targetDead ? `${target.name} погибает` : `${attacker.name} погибает`;
    } else if (isOut(target)) {
      result.outcome = `${target.name} выведен из боя`;
    } else if (isOut(attacker)) {
      result.outcome = `${attacker.name} выведен из боя`;
    } else if (result.weaponDamage?.broken) {
      result.outcome = `${result.weaponDamage.weaponName} сломано`;
    } else if (weaponStrikeDone) {
      result.outcome = 'Удар по оружию';
    } else if (evaded) {
      result.outcome = target.conditions.prone && ex.defense.type === 'evade' && !ex.attackerSuccess
        ? 'Атака мимо: цель уклоняется и оказывается лежащей'
        : 'Цель уклоняется: урон полностью избегнут';
    } else if (result.hpDamage === 0 && ex.attackerSuccess) {
      result.outcome = 'Удар не пробил защиту';
    } else if (!ex.attackerSuccess) {
      result.outcome = ex.attackerCheck.tier === 'fumble' ? 'Критический провал атакующего' : 'Атака мимо';
    } else {
      result.outcome = 'Удар нанесён';
    }
    result.flurryPending = flurryPending;
    result.weaponStrike = weaponStrikeDone;
    s.pendingExchange = null;
    // Проверка победы до передачи хода.
    const ended = this._evaluateVictory();
    if (ex.kind === 'closingCounter') {
      const closer = this.actor(ex.closing.closerId);
      if (!ended) this._finishClosing(ex, result);
      if (!s.finished && closer && s.activeActor === closer.uid && !flurryPending) {
        this._completeActiveTurn(closer);
      }
      result.finished = s.finished;
      result.winner = s.winner;
      return result;
    }
    if (ex.kind === 'riposte') {
      if (!ended && s.activeActor === target.uid) {
        this._completeActiveTurn(target);
      }
      result.finished = s.finished;
      result.winner = s.winner;
      return result;
    }
    if (!ended && s.activeActor === attacker.uid && !flurryPending) {
      this._completeActiveTurn(attacker);
    }
    // Если активный боец погиб от Случайной травмы, _completeActiveTurn всё равно завершит его ход.
    result.finished = s.finished;
    result.winner = s.winner;
    return result;
  }

  _dropWeapon(actor, weapon, text) {
    if (!weapon || weapon.natural) return;
    weapon.dropped = true;
    if (actor.guard?.weaponUid === weapon.uid) actor.guard = null;
    weapon.grabbedBy = null;
    if (weapon.entanglingTarget) {
      const held = this.actor(weapon.entanglingTarget);
      if (held?.conditions.entangled?.weaponUid === weapon.uid) delete held.conditions.entangled;
      weapon.entanglingTarget = null;
    }
    if (weapon.embeddedIn) {
      weapon.embeddedIn = null;
      weapon.embeddedLoc = null;
    }
    this._log({
      type: 'effect',
      tone: 'blood',
      actorId: actor.uid,
      title: `${weapon.name} выбито`,
      text: `${text}. Оружие падает под ноги. Чтобы снова взять его в руки, нужно два действия «Приготовить оружие».`,
    });
  }

  _surrenderActor(actor, reason) {
    actor.conditions.surrendered = true;
    actor.delaying = false;
    actor.guard = null;
    this.state.stats.surrenders += 1;
    this._log({
      type: 'wound',
      tone: 'gold',
      actorId: actor.uid,
      title: `${actor.name} сдаётся`,
      text: `${reason}. Боец выходит из схватки.`,
    });
  }

  // ─────────────────────────── проактивные действия ───────────────────────────

  passActive() {
    const actor = this._assertActive(this.state.activeActor);
    this._spendAP(actor, 1);
    this._clearFlurryFor(actor);
    this._log({ type: 'turn', tone: 'muted', actorId: actor.uid, title: `Замешкался: ${actor.name}`, text: 'Ход потрачен впустую.' });
    this._completeActiveTurn(actor);
    return { ok: true };
  }

  delayActive() {
    const actor = this._assertActive(this.state.activeActor);
    this._clearFlurryFor(actor);
    actor.delaying = true;
    actor.actedThisCycle = true;
    this.state.actedThisCycle[actor.uid] = true;
    this._log({
      type: 'turn',
      tone: 'steel',
      actorId: actor.uid,
      title: `Задержка: ${actor.name}`,
      text: 'Боец сохраняет Очки действий для реакций. Если не использует отложенное действие до следующего хода, одно ОД сгорит.',
    });
    this.state.activeActor = null;
    this._tickTurnConditions(actor);
    if (!this._evaluateVictory()) this._nextTurn();
    return { ok: true };
  }

  surrenderActive() {
    const actor = this._assertActive(this.state.activeActor);
    this._clearFlurryFor(actor);
    this._surrenderActor(actor, 'Боец сам складывает оружие');
    if (!this._evaluateVictory()) this._completeActiveTurn(actor);
    return { ok: true };
  }

  // ── свободное перемещение по полю (координаты в метрах) ──

  contactsOf(actor) {
    if (isOut(actor)) return [];
    const ownReach = reachRadius(this._maxMeleeReachCategory(actor));
    return this.enemiesInFight(actor).filter((enemy) => {
      const enemyReach = reachRadius(this._maxMeleeReachCategory(enemy));
      return geoDistance(actor.pos, enemy.pos) <= Math.max(ownReach, enemyReach) + 0.03;
    });
  }

  _destinationError(actor, x, y) {
    if (!Number.isFinite(x) || !Number.isFinite(y)) return 'Некорректные координаты.';
    const map = this.map;
    if (!insideBounds(x, y, map, MAP_MARGIN)) return 'Точка за пределами поля боя.';
    if (collidesWithObstacle(x, y, this._obstacles(), ACTOR_RADIUS)) return 'Здесь препятствие или занятое место.';
    if (this._bodies(actor.uid).some((b) => Math.hypot(x - b.x, y - b.y) < 0.5)) return 'Слишком близко к другому бойцу.';
    return '';
  }

  moveInfo(actorId) {
    const actor = this.actor(actorId);
    if (!actor) return { enabled: false, reason: 'Боец не найден' };
    if (actor.conditions.prone) return { enabled: false, reason: 'Сначала нужно встать на ноги' };
    if ((actor.conditions.rootedTurns ?? 0) > 0) return { enabled: false, reason: 'Магия или дух удерживают вас на месте' };
    if (actor.conditions.grappledBy) return { enabled: false, reason: 'Вы удерживаемы захватом — сначала вырвитесь' };
    if (actor.conditions.grappling) return { enabled: false, reason: 'Вы удерживаете противника захватом — сначала отпустите его' };
    if (actor.conditions.mounted && actor.mount) {
      if (this.contactsOf(actor).length) return { enabled: false, reason: 'Вы в соприкосновении: используйте «Изменить дистанцию»' };
      return { enabled: true, reason: '', speed: actor.mount.move, pos: { ...actor.pos } };
    }
    if (this._legsBlocked(actor) || this._entangledLeg(actor)) return { enabled: false, reason: 'Ноги не действуют или опутаны' };
    if (this.contactsOf(actor).length) return { enabled: false, reason: 'Вы в соприкосновении: используйте «Изменить дистанцию»' };
    if (walkSpeed(actor) <= 0) return { enabled: false, reason: 'Скорость перемещения равна нулю' };
    return { enabled: true, reason: '', speed: walkSpeed(actor), pos: { ...actor.pos } };
  }

  canMoveTo(actorOrId, x, y) {
    const actor = typeof actorOrId === 'string' ? this.actor(actorOrId) : actorOrId;
    if (!actor) return { ok: false, reason: 'Боец не найден' };
    const info = this.moveInfo(actor.uid);
    if (!info.enabled) return { ok: false, reason: info.reason };
    const target = { x, y };
    const dist = geoDistance(actor.pos, target);
    if (dist < 0.04) return { ok: false, reason: 'Выберите точку дальше от бойца.' };
    if (dist > info.speed + 0.02) return { ok: false, reason: `Слишком далеко: ${dist.toFixed(1)} м при скорости ${info.speed} м.` };
    const destErr = this._destinationError(actor, x, y);
    if (destErr) return { ok: false, reason: destErr };
    const obstacles = this._obstacles();
    const bodies = this._bodies(actor.uid);
    if (straightPathBlocked(actor.pos, target, obstacles, bodies, ACTOR_RADIUS) === null) {
      return { ok: true, distance: dist, path: [{ ...actor.pos }, { x, y }], around: false };
    }
    // Прямой отрезок перекрыт — ищем обход по полю достижимости (с учётом длины пути, а не только радиуса).
    const field = this._moveField(actor, info.speed);
    const route = pathFromField(field, target);
    if (!route) return { ok: false, reason: 'Путь перекрыт препятствием или другим бойцом: обхода в пределах скорости нет.' };
    if (route.distance > info.speed + 0.03) return { ok: false, reason: `Слишком далеко в обход: ${route.distance.toFixed(1)} м при скорости ${info.speed} м.` };
    return { ok: true, distance: route.distance, path: route.path, around: true };
  }

  _moveField(actor, speed) {
    const obstacles = this._obstacles();
    const bodies = this._bodies(actor.uid);
    const obstacleSig = obstacles.map((o) => `${o.kind ?? 'circle'}:${o.x},${o.y},${o.r ?? ''},${o.w ?? ''},${o.h ?? ''},${o.points?.length ?? ''}`).join(';');
    const bodySig = bodies.map((b) => `${b.uid}:${b.x},${b.y}`).join(';');
    const key = `${this.state.mapId}|${actor.pos.x},${actor.pos.y},${speed}|${obstacleSig}|${bodySig}`;
    if (this._moveFieldCache?.key === key) return this._moveFieldCache.field;
    const field = buildMoveField({ actorPos: actor.pos, speed, map: this.map, obstacles, bodies });
    this._moveFieldCache = { key, field };
    this._moveReachCache = null;
    return field;
  }

  /** Область, достижимая за скорость перемещения с обходом препятствий: контуры для пунктирного оверлея. */
  moveReachInfo(actorId) {
    const actor = this.actor(actorId);
    if (!actor) return null;
    const info = this.moveInfo(actorId);
    if (!info.enabled) return null;
    const field = this._moveField(actor, info.speed);
    if (this._moveReachCache?.field !== field) {
      const loops = reachableOutline(field, info.speed);
      this._moveReachCache = { field, loops, pathData: outlineToPathData(loops) };
    }
    return { speed: info.speed, loops: this._moveReachCache.loops, pathData: this._moveReachCache.pathData };
  }

  /** Зона обстрела/видимости бойца: круг максимальной дальности его метательного/стрелкового оружия с вырезами за укрытиями. */
  fireZone(actorId, weaponUid = null) {
    const actor = this.actor(actorId);
    if (!actor || isOut(actor)) return null;
    const weapons = actor.weapons.filter((w) => (w.kind === 'ranged' || w.ranged || (w.properties || []).includes('thrown'))
      && !this.weaponUnavailable(actor, w) && (!weaponUid || w.uid === weaponUid));
    const ranges = weapons.map((w) => Number(w.ranged?.range?.[2] ?? w.thrownRange?.[2])).filter((v) => Number.isFinite(v) && v > 0);
    if (!ranges.length) return null;
    const range = Math.max(...ranges);
    const blockers = this._obstacles().filter((o) => o.cover && o.cover !== 'none');
    const polygon = visibilityPolygon(actor.pos, range, blockers, { rays: 360 });
    return { range, polygon, pathData: polygonPathData(polygon) };
  }

  moveActiveTo(x, y) {
    const actor = this._assertActive(this.state.activeActor);
    this._assertAP(actor, 1);
    const check = this.canMoveTo(actor, x, y);
    if (!check.ok) throw new BattleError(check.reason);
    const from = { ...actor.pos };
    actor.pos = roundPos({ x, y });
    if (actor.guard) actor.guard = null;
    actor.aimed = false;
    actor.conditions.braced = false;
    this._interruptCasting(actor, 'Движение во время сотворения. ');
    this._clearCoverOnMove(actor);
    this._clearFlurryFor(actor);
    this._spendAP(actor, 1);
    this._log({
      type: 'turn',
      tone: 'steel',
      actorId: actor.uid,
      title: `Перемещение: ${actor.name}`,
      text: `Прошёл ${check.distance.toFixed(2)} м${check.around ? ' (в обход препятствий)' : ''}: (${from.x.toFixed(2)}, ${from.y.toFixed(2)}) → (${actor.pos.x.toFixed(2)}, ${actor.pos.y.toFixed(2)}). Пассивное прикрытие, прицеливание, упор, укрытие и приседание сброшены.`,
    });
    this._completeActiveTurn(actor);
    return { ok: true, distance: check.distance, path: check.path, around: check.around };
  }

  // ── упор (Упереться) ──

  braceInfo(actorId) {
    const actor = this.actor(actorId);
    if (!actor) return { enabled: false, reason: '' };
    if (actor.conditions.braced) return { enabled: false, reason: 'Боец уже уперся' };
    return { enabled: true, reason: '' };
  }

  braceActive() {
    const actor = this._assertActive(this.state.activeActor);
    this._assertAP(actor, 1);
    if (actor.conditions.braced) throw new BattleError('Боец уже уперся.');
    this._clearFlurryFor(actor);
    this._spendAP(actor, 1);
    actor.conditions.braced = true;
    this._log({
      type: 'turn', tone: 'steel', actorId: actor.uid, title: `Упереться: ${actor.name}`,
      text: 'Боец принимает твёрдую стойку. Для Отбрасывания его SIZ считается на 50% больше, для Толчка — удвоенным. Упор теряется при перемещении.',
    });
    this._completeActiveTurn(actor);
    return { ok: true };
  }

  // ── перехитряние: групповой встречный бросок Уклонения против всех, кто в соприкосновении ──

  outmaneuverInfo(actorId) {
    const actor = this.actor(actorId);
    if (!actor) return { enabled: false, reason: '', contacts: [] };
    const contacts = this.contactsOf(actor).filter((e) => !isOut(e));
    if (contacts.length < 2) return { enabled: false, reason: 'Нужно соприкосновение с двумя или более противниками', contacts };
    if (!this._canShift(actor)) return { enabled: false, reason: 'Нельзя маневрировать: боец лежит, без ног или удерживается захватом', contacts };
    return { enabled: true, reason: '', contacts, evaders: contacts.filter((e) => e.ap.current > 0).map((e) => e.name) };
  }

  outmaneuverActive() {
    const actor = this._assertActive(this.state.activeActor);
    this._assertAP(actor, 1);
    const info = this.outmaneuverInfo(actor.uid);
    if (!info.enabled) throw new BattleError(info.reason || 'Перехитрить сейчас невозможно.');
    this._spendAP(actor, 1);
    this._clearFlurryFor(actor);
    const s = this.state;
    const aGrade = this._baseConditionGrade(actor, { ranged: false });
    let aCheck = checkSkill(actor.skills.evade ?? 0, this.rng, { grade: aGrade });
    const rolls = [{ who: actor.name, side: actor.side, label: 'Уклонение (перехитряет)', roll: aCheck.roll, target: aCheck.skill, tier: aCheck.tier, tierLabel: aCheck.tierLabel }];
    const results = [];
    for (const enemy of info.contacts) {
      let check = null;
      let beaten = false;
      if (enemy.ap.current > 0) {
        this._spendAP(enemy, 1);
        // Противник должен превзойти бросок маневрирующего; >100% учитывается у обоих.
        const opp = opposedCheck(actor.skills.evade ?? 0, enemy.skills.evade ?? 0, this.rng, {
          attGrade: aGrade, defGrade: this._baseConditionGrade(enemy, { ranged: false }), attFixedRoll: aCheck.roll,
        });
        aCheck = opp.attacker;
        rolls[0] = { who: actor.name, side: actor.side, label: 'Уклонение (перехитряет)', roll: aCheck.roll, target: aCheck.skill, tier: aCheck.tier, tierLabel: aCheck.tierLabel, over100Penalty: opp.over100 };
        check = opp.defender;
        beaten = opposedWinner(aCheck, check, 'a') === 'b';
        rolls.push({ who: enemy.name, side: enemy.side, label: 'Уклонение (пытается загнать)', roll: check.roll, target: check.skill, tier: check.tier, tierLabel: check.tierLabel });
      }
      if (beaten) {
        enemy.conditions.outmaneuveredBy = null;
        enemy.conditions.outmaneuveredRound = 0;
      } else {
        enemy.conditions.outmaneuveredBy = actor.uid;
        enemy.conditions.outmaneuveredRound = s.round;
      }
      results.push({ uid: enemy.uid, name: enemy.name, check, beaten, apSpent: Boolean(check), blocked: !beaten });
    }
    const blocked = results.filter((r) => r.blocked);
    const allBeaten = blocked.length === results.length;
    this._log({
      type: 'check', tone: allBeaten ? 'gold' : 'steel', actorId: actor.uid,
      title: `Перехитряние: ${actor.name}`,
      text: `Групповой встречный бросок Уклонения (1 ОД). ${actor.name}: ${aCheck.roll} против ${aCheck.skill}% (${aCheck.tierLabel}). ${results.map((r) => `${r.name}: ${r.check ? `${r.check.roll} против ${r.check.skill}% (${r.check.tierLabel})${r.beaten ? ' — превзошёл, может атаковать' : ' — не превзошёл, не может атаковать'}` : 'нет ОД — не может атаковать'}`).join('; ')}.${allBeaten ? ` ${actor.name} переиграл всех: до конца раунда он может безопасно сражаться с одним выбранным противником или выйти из боя.` : ''}`,
      rolls,
    });
    this._completeActiveTurn(actor);
    return { ok: true, actorRoll: aCheck, results, blocked: blocked.map((r) => r.uid), allBeaten };
  }

  // ── внезапность: настройка до первых действий первого раунда ──

  canAdjustSurprise() {
    const s = this.state;
    if (s.finished || s.round !== 1) return false;
    if (s.pendingExchange || s.pendingRiposte) return false;
    if (s.stats.attacks > 0) return false;
    if (s.actors.some((a) => a.actedThisCycle)) return false;
    return s.actors.every((a) => a.ap.current === a.ap.max);
  }

  surpriseInfo() {
    const s = this.state;
    return {
      canAdjust: this.canAdjustSurprise(),
      actors: this.getOrder().map((a) => ({
        uid: a.uid, name: a.name, side: a.side, initiative: a.initiative,
        marked: a.conditions.noOffenseRound === s.round || Boolean(a.conditions.surprised),
        stillSurprised: Boolean(a.conditions.surprised),
      })),
    };
  }

  setSurpriseState(desired = {}) {
    const s = this.state;
    if (!this.canAdjustSurprise()) {
      throw new BattleError('Настройка внезапности доступна только в начале первого раунда, до первых действий.');
    }
    let changed = false;
    for (const actor of s.actors) {
      if (!(actor.uid in desired)) continue;
      const want = Boolean(desired[actor.uid]);
      const was = actor.conditions.noOffenseRound === s.round;
      if (want === was) continue;
      changed = true;
      if (want) {
        actor.initiative -= 10;
        actor.conditions.surprised = true;
        actor.conditions.surpriseUsed = false;
        actor.conditions.noOffenseRound = s.round;
      } else {
        actor.initiative += 10;
        actor.conditions.surprised = false;
        actor.conditions.surpriseUsed = false;
        actor.conditions.noOffenseRound = 0;
      }
    }
    const markedNames = s.actors.filter((a) => a.conditions.noOffenseRound === s.round).map((a) => a.name);
    s.order = s.actors.slice().sort(actorInitiativeSort).map((a) => a.uid);
    s.activeActor = null;
    s.actedThisCycle = {};
    s.cycle = 1;
    for (const a of s.actors) { a.actedThisCycle = false; a.delaying = false; }
    if (changed) {
      this._log({
        type: 'turn', tone: 'steel', title: 'Внезапность',
        text: markedNames.length
          ? `Застигнуты врасплох: ${markedNames.join(', ')}. Они получают −10 к инициативе, не могут защищаться до наступления своей инициативы, первая успешная атака по ним даёт +1 спецэффект, а до конца раунда они не могут совершать наступательные действия.`
          : 'Отметки внезапности сняты; инициатива и порядок восстановлены.',
      });
    }
    this._nextTurn();
    return this.surpriseInfo();
  }

  // ── изменение дистанции: сближение, открытие дистанции, разрыв ──

  changeDistanceInfo(actorId) {
    const actor = this.actor(actorId);
    if (!actor) return [];
    const canShift = this._canShift(actor);
    return this.contactsOf(actor).map((enemy) => {
      const gap = this._reachGapInfo(actor, enemy);
      const modes = [{ id: 'break', label: 'Разорвать соприкосновение', desc: 'Выйти из досягаемости этого противника.' }];
      if (gap.outer && gap.shortId === actor.uid) modes.push({ id: 'close', label: 'Сблизиться', desc: 'Шагнуть внутрь длинного оружия: теперь его владелец стеснён.' });
      if (gap.inside && gap.longId === actor.uid) modes.push({ id: 'open', label: 'Открыть дистанцию', desc: 'Отойти на длину своего длинного оружия.' });
      const enemyWeapons = enemy.weapons
        .filter((w) => w.kind !== 'ranged' && !this.weaponUnavailable(enemy, w))
        .map((w) => ({ uid: w.uid, name: w.name, reach: w.reach ?? 0 }));
      return {
        uid: enemy.uid,
        name: enemy.name,
        art: enemy.art,
        side: enemy.side,
        distance: gap.dist,
        actorReachCat: gap.aCat,
        enemyReachCat: gap.bCat,
        actorReachName: REACH_CATEGORY_NAMES[gap.aCat] ?? '—',
        enemyReachName: REACH_CATEGORY_NAMES[gap.bCat] ?? '—',
        relation: gap.inside ? 'inside' : gap.outer ? 'outer' : 'neutral',
        relationText: gap.inside
          ? (gap.longId === actor.uid ? 'вы в тесном бою: длинное оружие стеснено' : 'вы прижаты к телу противника')
          : gap.outer
            ? (gap.shortId === actor.uid ? 'вас удерживают на длине оружия' : 'вы удерживаете противника на длине оружия')
            : 'обычное соприкосновение',
        modes,
        enemyAp: enemy.ap.current,
        canEvadeResist: enemy.ap.current > 0,
        canCounter: modes.some((m) => m.id === 'close') && enemy.ap.current > 0 && enemy.conditions.blockAttackTurns <= 0 && enemyWeapons.length > 0,
        enemyWeapons,
        canShift,
        shiftReason: canShift ? '' : 'Нельзя сменить дистанцию: боец лежит, без ног или удерживается захватом',
      };
    });
  }

  /** Встречный бросок атакующего противника против Уклонения сближающегося. */
  _closingCounterRoll(closer, enemy, weapon) {
    const profileInfo = this._attackProfileFor(enemy, closer, weapon, 'body');
    if (!profileInfo.ok) throw new BattleError(profileInfo.reason || 'Противник не может атаковать сближающегося.');
    const profile = profileInfo.profile;
    const dist = geoDistance(enemy.pos, closer.pos);
    const attStyle = this.styleFor(enemy, weapon);
    const attGrade = this._meleeGradeDetails(enemy).grade;
    const defGrade = this._baseConditionGrade(closer, { ranged: false });
    const { attacker: attackerCheck, defender: defenderCheck } = opposedCheck(attStyle.value, closer.skills.evade ?? 0, this.rng, { attGrade, defGrade });
    const who = opposedWinner(attackerCheck, defenderCheck, 'b');
    const attHits = who === 'a' && attackerCheck.tierNum >= 2;
    const rawDiff = differential(attackerCheck, defenderCheck);
    const diff = { winner: attHits ? 'attacker' : null, effects: attHits ? rawDiff.effects : 0, diff: rawDiff.diff };
    const s = this.state;
    s.exchangeSeq += 1;
    const ex = {
      id: s.exchangeSeq,
      kind: 'closingCounter',
      closing: { closerId: closer.uid, enemyId: enemy.uid, weaponUid: weapon.uid },
      attackerId: enemy.uid,
      targetId: closer.uid,
      weaponUid: weapon.uid,
      baseWeaponUid: weapon.uid,
      attackProfile: structuredClone(profile),
      targetPart: 'body',
      targetWeaponUid: null,
      mode: profileInfo.mode,
      delivery: 'melee',
      constrained: profileInfo.mode === 'haft',
      defense: { type: 'evade', weaponUid: null, name: 'Уклонение при сближении' },
      attackerCheck,
      defenderCheck,
      attackerTier: attackerCheck.tier,
      defenderTier: defenderCheck.tier,
      attackerSuccess: attHits,
      defenderSuccess: defenderCheck.tierNum >= 2,
      evaded: !attHits,
      diff,
      distance: dist,
      band: 'melee',
      isRanged: false,
      aimUsed: false,
      over100Penalty: attackerCheck.over100Penalty ?? defenderCheck.over100Penalty ?? 0,
      attackerStyleName: attStyle.name,
      targetWasProne: Boolean(closer.conditions.prone),
      createdAt: Date.now(),
      closingAttack: true,
    };
    s.pendingExchange = ex;
    s.stats.attacks += 1;
    if (attackerCheck.tier === 'crit') s.stats.crits += 1;
    if (attackerCheck.tier === 'fumble') s.stats.fumbles += 1;
    this._log({
      type: 'attack', tone: 'steel', title: `${enemy.name} атакует на сближении → ${closer.name}`,
      text: `${weapon.name} · встречный бросок против Уклонения сближающегося · ${attHits ? 'сближающийся получает удар' : 'атака не достигает цели'}`,
      rolls: [
        { who: enemy.name, side: enemy.side, label: 'атака на сближении', roll: attackerCheck.roll, target: attackerCheck.skill, tier: attackerCheck.tier, tierLabel: attackerCheck.tierLabel },
        { who: closer.name, side: closer.side, label: 'Уклонение', roll: defenderCheck.roll, target: defenderCheck.skill, tier: defenderCheck.tier, tierLabel: defenderCheck.tierLabel },
      ],
    });
    return ex;
  }

  _breakContact(actor, enemy) {
    if (!this._canShift(actor)) return { ok: false, moved: 0 };
    const reach = Math.max(reachRadius(this._maxMeleeReachCategory(actor)), reachRadius(this._maxMeleeReachCategory(enemy)));
    const desired = reach + 0.3;
    const res = this._placeAtDistance(actor, enemy, desired, { maxMove: walkSpeed(actor) + 0.05, allowReverse: true });
    if (!res.ok) {
      this._log({ type: 'effect', tone: 'muted', actorId: actor.uid, title: `Разрыв не удался: ${actor.name}`, text: 'Не хватает свободы манёвра или скорости, чтобы выйти из соприкосновения.' });
      return { ok: false, moved: 0 };
    }
    this._log({
      type: 'turn', tone: 'steel', actorId: actor.uid, title: `${actor.name} разрывает соприкосновение`,
      text: `Отходит от ${enemy.name} на дистанцию ${desired.toFixed(2)} м (вне досягаемости).`,
    });
    return { ok: true, moved: res.moved, distance: desired };
  }

  changeDistanceActive(enemyId, mode = 'break', { enemyReaction = 'evade', counterWeaponUid = null } = {}) {
    const actor = this._assertActive(this.state.activeActor);
    this._assertAP(actor, 1);
    this._clearFlurryFor(actor);
    const enemy = this.actor(enemyId);
    if (!enemy || enemy.side === actor.side || isOut(enemy)) throw new BattleError('Выберите противника в соприкосновении.');
    const info = this.changeDistanceInfo(actor.uid).find((e) => e.uid === enemyId);
    if (!info) throw new BattleError('Этот противник не в соприкосновении с вами.');
    const modeInfo = info.modes.find((m) => m.id === mode);
    if (!modeInfo) throw new BattleError('Эта смена дистанции сейчас недоступна для выбранного противника.');
    if (!info.canShift) throw new BattleError(info.shiftReason || 'Нельзя изменить дистанцию.');
    let reaction = enemyReaction || 'evade';
    if (reaction === 'attack') {
      if (mode !== 'close' || !info.canCounter) throw new BattleError('Противник не может атаковать вас на сближении.');
      const counterWeapon = enemy.weapons.find((w) => w.uid === counterWeaponUid);
      if (!counterWeapon || counterWeapon.kind === 'ranged' || this.weaponUnavailable(enemy, counterWeapon)) throw new BattleError('Выберите подходящее рукопашное оружие для контратаки.');
      this._spendAP(actor, 1);
      this._spendAP(enemy, 1);
      const ex = this._closingCounterRoll(actor, enemy, counterWeapon);
      return { pendingExchange: true, exchange: ex, mode };
    }
    if (reaction !== 'evade') reaction = 'none';
    this._spendAP(actor, 1);
    let success = true;
    let auto = false;
    let aCheck = null;
    let eCheck = null;
    if (reaction === 'evade' && enemy.ap.current > 0) {
      this._spendAP(enemy, 1);
      const aGrade = this._baseConditionGrade(actor, { ranged: false });
      const eGrade = this._baseConditionGrade(enemy, { ranged: false });
      ({ attacker: aCheck, defender: eCheck } = opposedCheck(actor.skills.evade ?? 0, enemy.skills.evade ?? 0, this.rng, { attGrade: aGrade, defGrade: eGrade }));
      success = opposedWinner(aCheck, eCheck, 'b') === 'a';
      this._log({
        type: 'check', tone: success ? 'steel' : 'blood', actorId: actor.uid,
        title: `Изменение дистанции (${modeInfo.label.toLowerCase()}): ${actor.name} ↔ ${enemy.name}`,
        text: `Встречный бросок Уклонения. ${success ? `${actor.name} добивается своего.` : `${enemy.name} сохраняет прежнюю дистанцию.`}`,
        rolls: [
          { who: actor.name, side: actor.side, label: 'Уклонение', roll: aCheck.roll, target: aCheck.skill, tier: aCheck.tier, tierLabel: aCheck.tierLabel },
          { who: enemy.name, side: enemy.side, label: 'Уклонение', roll: eCheck.roll, target: eCheck.skill, tier: eCheck.tier, tierLabel: eCheck.tierLabel },
        ],
      });
    } else {
      auto = true;
      this._log({
        type: 'turn', tone: 'steel', actorId: actor.uid,
        title: `Изменение дистанции: ${actor.name}`,
        text: reaction === 'evade' && enemy.ap.current <= 0
          ? `${enemy.name} не может сопротивляться (нет ОД) — попытка автоматически успешна.`
          : `${enemy.name} не мешает изменить дистанцию.`,
      });
    }
    let moved = false;
    let movedName = null;
    if (success) {
      this._interruptCasting(actor, 'Смена дистанции во время сотворения. ');
      this._clearCoverOnMove(actor);
      if (mode === 'close') {
        const r = this._applyDistanceEffect('close', actor, enemy, null);
        moved = r.ok;
        movedName = r.movedName ?? null;
        if (!r.ok) this._log({ type: 'effect', tone: 'muted', actorId: actor.uid, title: 'Сближение не удалось', text: 'Не удалось найти свободное место на нужной дистанции.' });
      } else if (mode === 'open') {
        const r = this._applyDistanceEffect('open', actor, enemy, null);
        moved = r.ok;
        movedName = r.movedName ?? null;
        if (!r.ok) this._log({ type: 'effect', tone: 'muted', actorId: actor.uid, title: 'Открыть дистанцию не удалось', text: 'Не удалось найти свободное место на нужной дистанции.' });
      } else {
        const r = this._breakContact(actor, enemy);
        moved = r.ok;
        movedName = moved ? actor.name : null;
      }
    }
    this._completeActiveTurn(actor);
    return { pendingExchange: false, success, auto, moved, movedName, mode, aCheck, eCheck };
  }

  _finishClosing(ex, result) {
    const closer = this.actor(ex.closing?.closerId);
    const enemy = this.actor(ex.closing?.enemyId);
    if (!closer || !enemy || isOut(closer) || isOut(enemy)) return { ok: false };
    const r = this._applyDistanceEffect('close', closer, enemy, result);
    if (result) result.closingFinished = r;
    return r;
  }

  // ── Ремиз: отложенная добивающая атака в следующий ход цели ──

  riposteInfo() {
    const s = this.state;
    const rp = s.pendingRiposte;
    if (!rp || s.activeActor !== rp.targetId) return null;
    const attacker = this.actor(rp.attackerId);
    const target = this.actor(rp.targetId);
    if (!attacker || !target || isOut(attacker) || isOut(target)) return null;
    const weapon = attacker.weapons.find((w) => w.uid === rp.weaponUid);
    if (!weapon || this.weaponUnavailable(attacker, weapon)) return null;
    const profile = this._attackProfileFor(attacker, target, weapon, 'body');
    if (!profile.ok) return null;
    const info = this.defenseOptions({ attackerId: attacker.uid, targetId: target.uid, weaponUid: weapon.uid, targetPart: 'body' });
    return {
      ...rp, attackerName: attacker.name, targetName: target.name, targetController: target.controller,
      weaponName: weapon.name, incomingName: info.incomingName, distance: info.distance,
      options: info.options || [], targetAp: target.ap.current, targetLuck: target.luck,
    };
  }

  resolveRiposte(defense = { type: 'none' }) {
    const s = this.state;
    const rp = s.pendingRiposte;
    if (!rp) throw new BattleError('Ремиз сейчас не активен.');
    const target = this._assertActive(rp.targetId, { allowRiposte: true });
    const attacker = this.actor(rp.attackerId);
    const fizzle = (reason) => {
      s.pendingRiposte = null;
      this._log({
        type: 'turn', tone: 'muted', actorId: target.uid, title: `Ремиз сорван: ${attacker?.name ?? 'противник'}`,
        text: `${reason || 'Добивающая атака невозможна.'} ${target.name} действует как обычно.`,
      });
      return { fizzled: true, reason: reason || 'Добивающая атака невозможна.' };
    };
    if (!attacker || isOut(attacker)) return fizzle('Противник больше не может атаковать.');
    const baseWeapon = attacker.weapons.find((w) => w.uid === rp.weaponUid);
    if (!baseWeapon || this.weaponUnavailable(attacker, baseWeapon)) return fizzle('Оружие для добивающей атаки больше недоступно.');
    const profileInfo = this._attackProfileFor(attacker, target, baseWeapon, 'body');
    if (!profileInfo.ok) return fizzle(profileInfo.reason);
    const weapon = profileInfo.profile;
    const defenseSpec = { type: defense?.type ?? 'none', weaponUid: defense?.weaponUid ?? null };
    if (!['none', 'parry', 'evade'].includes(defenseSpec.type)) throw new BattleError('Неизвестный тип защиты.');
    let parryWeapon = null;
    const distance = geoDistance(attacker.pos, target.pos);
    if (defenseSpec.type === 'parry') {
      if (target.ap.current <= 0) throw new BattleError('Нет Очков действий для реакции на Ремиз.');
      parryWeapon = target.weapons.find((w) => w.uid === defenseSpec.weaponUid);
      if (!this.weaponParryAvailable(target, parryWeapon, weapon, { distance })) throw new BattleError('Этим оружием нельзя парировать Ремиз.');
    }
    if (defenseSpec.type === 'evade' && target.ap.current <= 0) throw new BattleError('Нет Очков действий для реакции на Ремиз.');
    if (defenseSpec.type === 'evade' && (target.conditions.grappledBy || target.conditions.entangled)) throw new BattleError('Связанный захватом или опутыванием боец не может уклоняться.');
    if (defenseSpec.type !== 'none') this._spendAP(target, 1);
    if (parryWeapon && target.guard?.weaponUid === parryWeapon.uid) target.guard = null;
    const attStyle = this.styleFor(attacker, baseWeapon);
    const attackGrade = this._meleeGradeDetails(attacker).grade;
    let defBase = 0;
    let defGrade = 0;
    let defenseName = 'Не защищается';
    if (defenseSpec.type === 'parry') {
      defBase = this.styleFor(target, parryWeapon).value;
      defGrade = this._baseConditionGrade(target, { ranged: false });
      defenseName = `Парирование (${parryWeapon.name})`;
    } else if (defenseSpec.type === 'evade') {
      defBase = target.skills.evade ?? 0;
      defGrade = this._baseConditionGrade(target, { ranged: false });
      defenseName = 'Уклонение';
    }
    let attackerCheck;
    let defenderCheck;
    if (defenseSpec.type === 'none') {
      attackerCheck = checkSkill(attStyle.value, this.rng, { grade: attackGrade });
      defenderCheck = {
        auto: true, baseSkill: 0, grade: 0, groupLabel: 'Автопровал', skill: 0, roll: 0, critThreshold: 0,
        tier: 'fail', tierNum: TIER.fail.num, tierLabel: 'Автопровал (не защищается)',
      };
    } else {
      ({ attacker: attackerCheck, defender: defenderCheck } = opposedCheck(attStyle.value, defBase, this.rng, { attGrade: attackGrade, defGrade }));
    }
    const diff = differential(attackerCheck, defenderCheck);
    const evaded = defenseSpec.type === 'evade'
      && !(attackerCheck.tierNum >= 2 && opposedWinner(attackerCheck, defenderCheck, 'b') === 'a');
    s.exchangeSeq += 1;
    const exchange = {
      id: s.exchangeSeq,
      kind: 'riposte',
      riposte: true,
      attackerId: attacker.uid,
      targetId: target.uid,
      weaponUid: weapon.uid,
      defense: { ...defenseSpec, weaponUid: parryWeapon?.uid ?? null, name: defenseName },
      attackerCheck,
      defenderCheck,
      attackerTier: attackerCheck.tier,
      defenderTier: defenderCheck.tier,
      attackerSuccess: attackerCheck.tierNum >= 2,
      defenderSuccess: !defenderCheck.auto && defenderCheck.tierNum >= 2,
      evaded,
      diff,
      attackProfile: structuredClone(weapon),
      baseWeaponUid: baseWeapon.uid,
      targetPart: 'body',
      targetWeaponUid: null,
      mode: profileInfo.mode,
      delivery: 'melee',
      constrained: profileInfo.mode === 'haft',
      distance,
      band: 'melee',
      isRanged: false,
      aimUsed: false,
      over100Penalty: attackerCheck.over100Penalty ?? defenderCheck.over100Penalty ?? 0,
      attackerStyleName: attStyle.name,
      targetWasProne: Boolean(target.conditions.prone),
      createdAt: Date.now(),
    };
    s.pendingRiposte = null;
    s.pendingExchange = exchange;
    s.stats.attacks += 1;
    if (attackerCheck.tier === 'crit') s.stats.crits += 1;
    if (attackerCheck.tier === 'fumble') s.stats.fumbles += 1;
    if (defenderCheck.tier === 'fumble' && !defenderCheck.auto) s.stats.fumbles += 1;
    this._log({
      type: 'attack', tone: 'steel', title: `${attacker.name} — Ремиз → ${target.name}`,
      text: `${weapon.name} · ${defenseName} · добивающая атака в ход цели${attackGrade !== 0 ? ` · ${gradeLabel(attackGrade)}` : ''}${profileInfo.mode === 'haft' ? ' · тесный бой (древком)' : ''}`,
      rolls: [
        { who: attacker.name, side: attacker.side, label: 'Ремиз', roll: attackerCheck.roll, target: attackerCheck.skill, tier: attackerCheck.tier, tierLabel: attackerCheck.tierLabel },
        { who: target.name, side: target.side, label: 'защита', roll: defenderCheck.auto ? '—' : defenderCheck.roll, target: defenderCheck.auto ? '—' : defenderCheck.skill, tier: defenderCheck.tier, tierLabel: defenderCheck.tierLabel, auto: defenderCheck.auto },
      ],
    });
    return exchange;
  }

  standUpInfo(actorId) {
    const actor = this.actor(actorId);
    if (!actor) return { enabled: false, reason: '' };
    if (!actor.conditions.prone) return { enabled: false, reason: 'Боец не лежит' };
    if (actor.conditions.grappledBy) return { enabled: false, reason: 'Вы удерживаемы захватом — сначала вырвитесь' };
    if (this._legsBlocked(actor) || this._entangledLeg(actor)) return { enabled: false, reason: 'Ноги не держат или опутаны — встать нельзя' };
    if (actor.conditions.incapacitated) return { enabled: false, reason: 'Тяжёлое ранение — боец не может встать' };
    const contacts = this.contactsOf(actor);
    return { enabled: true, reason: '', contested: contacts.length > 0, enemies: contacts.map((e) => e.name) };
  }

  standUpActive() {
    const actor = this._assertActive(this.state.activeActor);
    this._assertAP(actor, 1);
    const info = this.standUpInfo(actor.uid);
    if (!info.enabled) throw new BattleError(info.reason || 'Нельзя встать.');
    this._clearFlurryFor(actor);
    this._spendAP(actor, 1);
    const contacts = this.contactsOf(actor);
    if (!contacts.length) {
      actor.conditions.prone = false;
      this._log({ type: 'turn', tone: 'steel', actorId: actor.uid, title: `${actor.name} встаёт`, text: 'Противников в соприкосновении нет — действие автоматически успешно.' });
      this._completeActiveTurn(actor);
      return { ok: true, success: true };
    }
    const enemy = contacts[0];
    const ownBase = Math.max(actor.skills.athletics ?? 0, actor.skills.brawn ?? 0);
    const ownName = (actor.skills.athletics ?? 0) >= (actor.skills.brawn ?? 0) ? 'Атлетика' : 'Грубая сила';
    const ownGrade = clamp(Math.min(fatigueGrade(actor.fatigue), 0) - 2 - (actor.encumbrance === 'burdened' ? 1 : actor.encumbrance === 'overloaded' ? 2 : 0), -4, 2);
    const enemyGrade = clamp(Math.min(fatigueGrade(enemy.fatigue), 0) - (enemy.encumbrance === 'burdened' ? 1 : enemy.encumbrance === 'overloaded' ? 2 : 0), -4, 2);
    const { attacker: aCheck, defender: eCheck } = opposedCheck(ownBase, enemy.skills.brawn ?? 0, this.rng, { attGrade: ownGrade, defGrade: enemyGrade });
    const success = opposedWinner(aCheck, eCheck, 'b') === 'a';
    this._log({
      type: 'check', tone: success ? 'steel' : 'blood', actorId: actor.uid,
      title: `Встать на ноги: ${actor.name} против ${enemy.name}`,
      text: success ? `${actor.name} вырывается и встаёт.` : `${enemy.name} не даёт подняться.`,
      rolls: [
        { who: actor.name, side: actor.side, label: ownName, roll: aCheck.roll, target: aCheck.skill, tier: aCheck.tier, tierLabel: aCheck.tierLabel },
        { who: enemy.name, side: enemy.side, label: 'Грубая сила', roll: eCheck.roll, target: eCheck.skill, tier: eCheck.tier, tierLabel: eCheck.tierLabel },
      ],
    });
    if (success) actor.conditions.prone = false;
    this._completeActiveTurn(actor);
    return { ok: true, success };
  }

  // ── прикрытие щитом (пассивный блок) ──

  guardOptions(actorId) {
    const actor = this.actor(actorId);
    if (!actor) return [];
    const out = [];
    for (const weapon of actor.weapons) {
      const opt = this._guardOption(actor, weapon);
      if (opt) out.push(opt);
    }
    return out;
  }

  setGuardActive(weaponUid, presetId) {
    const actor = this._assertActive(this.state.activeActor);
    const option = this.guardOptions(actor.uid).find((g) => g.weaponUid === weaponUid);
    if (!option) throw new BattleError('Это оружие не может держать пассивный блок.');
    const preset = option.presets.find((p) => p.id === presetId);
    if (!preset) throw new BattleError('Неизвестный вариант прикрытия.');
    this._clearFlurryFor(actor);
    actor.guard = { weaponUid, locs: [...preset.locs], presetId };
    this._log({
      type: 'turn',
      tone: 'steel',
      actorId: actor.uid,
      title: `Стойка: ${actor.name}`,
      text: `${option.weaponName} пассивно прикрывает: ${preset.label}${actor.conditions.crouching && option.kind === 'shield' ? ' (присев — двойное число локаций)' : ''}. Активное парирование этим предметом или удар им снимут стойку.`,
    });
    return { ok: true, guard: actor.guard };
  }

  clearGuard() {
    const actor = this._assertActive(this.state.activeActor);
    if (!actor.guard) throw new BattleError('Прикрытие уже не установлено.');
    actor.guard = null;
    this._log({ type: 'turn', tone: 'muted', actorId: actor.uid, title: `Стойка снята: ${actor.name}`, text: 'Оружие снова свободно для активной атаки и парирования.' });
    return { ok: true };
  }

  // ── приготовление, перезарядка, извлечение, подбор ──

  prepareInfo(actorId) {
    const actor = this.actor(actorId);
    if (!actor) return { enabled: false, reason: '', pending: [], unreachable: [] };
    const pending = [];
    const unreachable = [];
    // Вонзённое оружие может извлечь любой боец в ближнем бою с жертвой — не только его владелец.
    for (const owner of this.state.actors) {
      for (const w of owner.weapons) {
        if (w.natural || !w.embeddedIn) continue;
        const victim = this.actor(w.embeddedIn);
        if (!victim) {
          w.embeddedIn = null;
          w.embeddedLoc = null;
          continue;
        }
        const dist = geoDistance(actor.pos, victim.pos);
        const reach = Math.max(reachRadius(this._maxMeleeReachCategory(actor)), reachRadius(this._maxMeleeReachCategory(victim)));
        const inReach = dist <= reach + 0.05;
        const hostile = !isOut(victim);
        const item = {
          type: 'extract',
          weaponUid: w.uid,
          ownerId: owner.uid,
          ownerName: owner.name,
          weaponName: w.name,
          targetId: victim.uid,
          targetName: victim.name,
          targetLoc: w.embeddedLoc,
          distance: dist,
          reach,
          inReach,
          hostile,
          label: inReach
            ? `Извлечь ${w.name} из ${victim.name} (${hostile ? 'встречный бросок Грубой силы' : 'проверка Грубой силы'})`
            : `${w.name} вонзено в ${victim.name}: слишком далеко (${dist.toFixed(1)} м > ${reach.toFixed(1)} м) — сначала подойдите в ближний бой`,
        };
        if (inReach) pending.push(item);
        else unreachable.push(item);
      }
    }
    for (const w of actor.weapons) {
      if (w.natural || w.embeddedIn) continue;
      if (w.dropped && !w.broken) {
        pending.push({ type: 'recover', weaponUid: w.uid, weaponName: w.name, label: `Подобрать ${w.name}${w.recoverProgress ? ' (2/2)' : ' (1/2)'}` });
      } else if (w.kind === 'ranged' && w.loaded === false && !w.broken) {
        const need = this._effectiveReload(w);
        pending.push({ type: 'reload', weaponUid: w.uid, weaponName: w.name, need, label: `Перезарядить ${w.name} (${w.reloadProgress}/${need})` });
      }
    }
    return {
      enabled: pending.length > 0,
      reason: pending.length ? '' : unreachable.length ? unreachable[0].label : 'Нечего готовить',
      pending,
      unreachable,
    };
  }

  prepareActive() {
    const actor = this._assertActive(this.state.activeActor);
    this._assertAP(actor, 1);
    const info = this.prepareInfo(actor.uid);
    if (!info.enabled) {
      if (info.unreachable?.length) throw new BattleError(info.unreachable[0].label);
      throw new BattleError('Нечего готовить: нет выбитого, вонзённого или незаряженного оружия.');
    }
    const task = info.pending[0];
    const weaponOwner = this.actor(task.ownerId ?? actor.uid);
    const weapon = weaponOwner?.weapons.find((w) => w.uid === task.weaponUid);
    if (!weapon) throw new BattleError('Этого оружия больше нет в ране.');
    this._spendAP(actor, 1);
    this._clearFlurryFor(actor);
    let result = { ok: true, task };
    if (task.type === 'extract') {
      const victim = this.actor(weapon.embeddedIn);
      const dist = victim ? geoDistance(actor.pos, victim.pos) : Infinity;
      const reach = victim ? Math.max(reachRadius(this._maxMeleeReachCategory(actor)), reachRadius(this._maxMeleeReachCategory(victim))) : 0;
      if (!victim || dist > reach + 0.05) {
        this._completeActiveTurn(actor);
        throw new BattleError(task.label || 'До вонзённого оружия нельзя дотянуться.');
      }
      const target = victim;
      const locKey = weapon.embeddedLoc;
      const hostile = !isOut(target);
      const aGrade = this._baseConditionGrade(actor, { ranged: false });
      const vGrade = this._baseConditionGrade(target, { ranged: false });
      let success = false;
      let check = null;
      let aCheck = null;
      let vCheck = null;
      if (hostile) {
        ({ attacker: aCheck, defender: vCheck } = opposedCheck(actor.skills.brawn ?? 0, target.skills.brawn ?? 0, this.rng, { attGrade: aGrade, defGrade: vGrade }));
        success = opposedWinner(aCheck, vCheck, 'b') === 'a';
        check = aCheck;
      } else {
        check = checkSkill(actor.skills.brawn ?? 0, this.rng, { grade: aGrade });
        success = check.tierNum >= 2;
      }
      if (success) {
        weapon.embeddedIn = null;
        weapon.embeddedLoc = null;
        weapon.grabbedBy = null;
        weapon.dropped = false;
        let extra = 0;
        let extraRoll = null;
        let applied = null;
        if (!target.conditions.dead && target.hp[locKey] !== undefined) {
          extraRoll = rollFormula(weapon.damage, this.rng);
          extra = halveDamage(Math.max(0, extraRoll.total));
          if (extra > 0) {
            applied = this._applyHpDamage(target, locKey, extra, actor, {
              attackerCheck: aCheck ?? { tier: check.tier, tierNum: check.tierNum, roll: check.roll, skill: check.skill, tierLabel: check.tierLabel },
              forceFail: false,
            });
            result.extraDamage = applied;
          }
        }
        result.extraRaw = extraRoll?.total ?? 0;
        result.extra = extra;
        result.hitLocation = { key: locKey, name: locationByKey(target, locKey)?.name ?? locKey };
        result.targetName = target.name;
        result.extractedWeapon = weapon.name;
        if (weaponOwner && weaponOwner.uid !== actor.uid) {
          this._transferWeapon(weaponOwner, actor, weapon);
          result.takenBy = actor.name;
        }
        const rolls = [{ who: actor.name, side: actor.side, label: 'Грубая сила', roll: check.roll, target: check.skill, tier: check.tier, tierLabel: check.tierLabel }];
        if (hostile && vCheck) rolls.push({ who: target.name, side: target.side, label: 'Грубая сила (сопротивление)', roll: vCheck.roll, target: vCheck.skill, tier: vCheck.tier, tierLabel: vCheck.tierLabel });
        this._log({
          type: 'check',
          tone: 'steel',
          actorId: actor.uid,
          title: `Извлечение: ${weapon.name}`,
          text: hostile
            ? `Встречный бросок Грубой силы: ${actor.name} ${check.roll} (${check.tierLabel}) против ${target.name} ${vCheck.roll} (${vCheck.tierLabel}). Оружие вырвано из ${locationByKey(target, locKey)?.name ?? 'раны'}${extra > 0 ? `: дополнительный урон ${extra} (половина от ${extraRoll.total}, без Модификатора урона и брони)` : ''}.`
            : `Грубая сила: ${check.roll} против ${check.skill}% — ${check.tierLabel}. Оружие извлечено из ${locationByKey(target, locKey)?.name ?? 'раны'}${extra > 0 ? `: дополнительный урон ${extra} (половина от ${extraRoll.total}, без Модификатора урона и брони)` : ''}.`,
          rolls,
        });
        result.success = true;
      } else {
        const rolls = [{ who: actor.name, side: actor.side, label: 'Грубая сила', roll: check.roll, target: check.skill, tier: check.tier, tierLabel: check.tierLabel }];
        if (hostile && vCheck) rolls.push({ who: target.name, side: target.side, label: 'Грубая сила (сопротивление)', roll: vCheck.roll, target: vCheck.skill, tier: vCheck.tier, tierLabel: vCheck.tierLabel });
        this._log({
          type: 'check',
          tone: 'muted',
          actorId: actor.uid,
          title: `Извлечение не удалось: ${weapon.name}`,
          text: hostile
            ? `Встречный бросок Грубой силы проигран (${check.roll} ${check.tierLabel} против ${vCheck.roll} ${vCheck.tierLabel}). ${target.name} удерживает оружие в ране; можно попробовать снова в следующий ход.`
            : `Грубая сила: ${check.roll} против ${check.skill}% — ${check.tierLabel}. Оружие осталось в ране; можно попробовать снова в следующий ход.`,
          rolls,
        });
        result.success = false;
      }
    } else if (task.type === 'recover') {
      weapon.recoverProgress = (weapon.recoverProgress || 0) + 1;
      if (weapon.recoverProgress >= 2) {
        weapon.dropped = false;
        weapon.recoverProgress = 0;
        this._log({ type: 'turn', tone: 'steel', actorId: actor.uid, title: `Оружие в руках: ${actor.name}`, text: `${weapon.name} поднято и готово к бою.` });
        result.done = true;
      } else {
        this._log({ type: 'turn', tone: 'steel', actorId: actor.uid, title: `Подбор оружия: ${actor.name}`, text: `${weapon.name}: первое действие (наклониться и схватить). Нужно ещё одно «Приготовить оружие», чтобы вернуть стойку.` });
        result.done = false;
      }
    } else if (task.type === 'reload') {
      const need = this._effectiveReload(weapon);
      weapon.reloadProgress = (weapon.reloadProgress || 0) + 1;
      if (weapon.reloadProgress >= need) {
        weapon.loaded = true;
        weapon.reloadProgress = 0;
        weapon.reloadBonus = 0;
        this._log({ type: 'turn', tone: 'steel', actorId: actor.uid, title: `Оружие заряжено: ${actor.name}`, text: `${weapon.name} готово к выстрелу (${need}/${need}).` });
        result.done = true;
      } else {
        this._log({ type: 'turn', tone: 'steel', actorId: actor.uid, title: `Перезарядка: ${actor.name}`, text: `${weapon.name}: ${weapon.reloadProgress}/${need}. Нужно ещё ${need - weapon.reloadProgress} ход(а).` });
        result.done = false;
      }
    }
    this._completeActiveTurn(actor);
    return result;
  }

  // ── прицеливание ──

  aimInfo(actorId) {
    const actor = this.actor(actorId);
    if (!actor) return { enabled: false, reason: '' };
    if (actor.aimed) return { enabled: false, reason: 'Уже прицеливается' };
    const ranged = actor.weapons.some((w) => w.kind === 'ranged' && !this.weaponUnavailable(actor, w) && w.loaded !== false);
    return { enabled: ranged, reason: ranged ? '' : 'Нет заряженного дистанционного оружия' };
  }

  aimActive() {
    const actor = this._assertActive(this.state.activeActor);
    this._assertAP(actor, 1);
    const info = this.aimInfo(actor.uid);
    if (!info.enabled) throw new BattleError(info.reason || 'Нельзя прицелиться.');
    this._clearFlurryFor(actor);
    actor.aimed = true;
    this._spendAP(actor, 1);
    this._log({
      type: 'turn',
      tone: 'steel',
      actorId: actor.uid,
      title: `Прицеливание: ${actor.name}`,
      text: 'Следующий выстрел получит на одну ступень сложности легче (в пределах «Очень легко»). Перемещение и выстрел сбросят прицел.',
    });
    this._completeActiveTurn(actor);
    return { ok: true };
  }

  // ── вырваться из захвата, опутывания или захвата оружия ──

  escapeInfo(actorId) {
    const actor = this.actor(actorId);
    if (!actor) return { enabled: false, reason: '', items: [] };
    const items = [];
    if (actor.conditions.grappledBy) {
      const captor = this.actor(actor.conditions.grappledBy);
      items.push({
        type: 'grapple', key: 'grapple',
        label: `Вырваться из захвата: ${captor?.name ?? '—'}`,
        captorId: actor.conditions.grappledBy, captorName: captor?.name ?? '—',
        note: 'Встречный бросок Грубой силы против лучшего из Грубой силы и Без оружия захватившего',
      });
    }
    if (actor.conditions.entangled) {
      const e = actor.conditions.entangled;
      const captor = this.actor(e.by);
      const w = captor?.weapons.find((x) => x.uid === e.weaponUid);
      items.push({
        type: 'entangle', key: 'entangle',
        label: `Освободиться от опутывания: ${e.locName || locationByKey(actor, e.loc)?.name || e.loc}`,
        captorId: e.by, captorName: captor?.name ?? '—', weaponName: w?.name ?? 'оружие',
        note: 'Встречный бросок Грубой силы',
      });
    }
    for (const w of actor.weapons) {
      if (!w.grabbedBy) continue;
      const captor = this.actor(w.grabbedBy);
      items.push({
        type: 'weapon', key: `weapon:${w.uid}`, weaponUid: w.uid, weaponName: w.name,
        label: `Вырвать ${w.name} из захвата: ${captor?.name ?? '—'}`,
        captorId: w.grabbedBy, captorName: captor?.name ?? '—',
        note: 'Встречный бросок Грубой силы',
      });
    }
    return { enabled: items.length > 0, reason: items.length ? '' : 'Вас никто не удерживает', items };
  }

  escapeActive(keyOrType = null) {
    const actor = this._assertActive(this.state.activeActor);
    this._assertAP(actor, 1);
    const info = this.escapeInfo(actor.uid);
    if (!info.enabled) throw new BattleError(info.reason || 'Нечего вырывать.');
    const targetItem = info.items.find((i) => i.key === keyOrType)
      ?? info.items.find((i) => i.type === keyOrType)
      ?? info.items[0];
    this._spendAP(actor, 1);
    this._clearFlurryFor(actor);
    let success = false;
    let captor = null;
    let aCheck = null;
    let cCheck = null;
    let weapon = null;
    if (targetItem.type === 'grapple') {
      captor = this.actor(actor.conditions.grappledBy);
      if (!captor || isOut(captor)) {
        success = true;
        if (captor?.conditions.grappling === actor.uid) { delete captor.conditions.grappling; delete captor.conditions.grapplingLoc; }
        delete actor.conditions.grappledBy;
        delete actor.conditions.grappledLoc;
        this._log({ type: 'turn', tone: 'steel', actorId: actor.uid, title: `Захват освобождён: ${actor.name}`, text: 'Захвативший не может удерживать.' });
      } else {
        const aGrade = this._baseConditionGrade(actor, { ranged: false });
        const cGrade = this._baseConditionGrade(captor, { ranged: false });
        const captorBest = Math.max(captor.skills.brawn ?? 0, this.styleFor(captor, captor.weapons.find((w) => w.fallbackUnarmed)).value);
        ({ attacker: aCheck, defender: cCheck } = opposedCheck(actor.skills.brawn ?? 0, captorBest, this.rng, { attGrade: aGrade, defGrade: cGrade }));
        success = opposedWinner(aCheck, cCheck, 'b') === 'a';
        if (success) {
          if (captor.conditions.grappling === actor.uid) { delete captor.conditions.grappling; delete captor.conditions.grapplingLoc; }
          delete actor.conditions.grappledBy;
          delete actor.conditions.grappledLoc;
        }
      }
    } else if (targetItem.type === 'entangle') {
      const e = actor.conditions.entangled;
      captor = this.actor(e.by);
      weapon = captor?.weapons.find((x) => x.uid === e.weaponUid) ?? null;
      if (!captor || isOut(captor) || !weapon) {
        success = true;
      } else {
        const aGrade = this._baseConditionGrade(actor, { ranged: false });
        const cGrade = this._baseConditionGrade(captor, { ranged: false });
        ({ attacker: aCheck, defender: cCheck } = opposedCheck(actor.skills.brawn ?? 0, captor.skills.brawn ?? 0, this.rng, { attGrade: aGrade, defGrade: cGrade }));
        success = opposedWinner(aCheck, cCheck, 'b') === 'a';
      }
      if (success) {
        if (weapon?.entanglingTarget === actor.uid) weapon.entanglingTarget = null;
        delete actor.conditions.entangled;
      }
    } else if (targetItem.type === 'weapon') {
      weapon = actor.weapons.find((w) => w.uid === targetItem.weaponUid);
      captor = this.actor(weapon?.grabbedBy);
      if (!captor || isOut(captor)) {
        success = true;
      } else {
        const aGrade = clamp(Math.min(fatigueGrade(actor.fatigue), 0) - (actor.encumbrance === 'burdened' ? 1 : actor.encumbrance === 'overloaded' ? 2 : 0), -4, 2);
        const cGrade = clamp(Math.min(fatigueGrade(captor.fatigue), 0) - (captor.encumbrance === 'burdened' ? 1 : captor.encumbrance === 'overloaded' ? 2 : 0), -4, 2);
        ({ attacker: aCheck, defender: cCheck } = opposedCheck(actor.skills.brawn ?? 0, captor.skills.brawn ?? 0, this.rng, { attGrade: aGrade, defGrade: cGrade }));
        success = opposedWinner(aCheck, cCheck, 'b') === 'a';
      }
      if (success && weapon) weapon.grabbedBy = null;
    }
    const rolls = [];
    if (aCheck) rolls.push({ who: actor.name, side: actor.side, label: 'Грубая сила', roll: aCheck.roll, target: aCheck.skill, tier: aCheck.tier, tierLabel: aCheck.tierLabel });
    if (cCheck) rolls.push({ who: captor.name, side: captor.side, label: 'Сопротивление', roll: cCheck.roll, target: cCheck.skill, tier: cCheck.tier, tierLabel: cCheck.tierLabel });
    const subject = targetItem.type === 'grapple' ? 'захват' : targetItem.type === 'entangle' ? `опутывание (${targetItem.weaponName})` : `оружие ${targetItem.weaponName}`;
    if (!aCheck) {
      this._log({ type: 'turn', tone: 'steel', actorId: actor.uid, title: `Освобождение: ${actor.name}`, text: `Захвативший не может удерживать — ${subject} снято.` });
    } else {
      this._log({
        type: 'check',
        tone: success ? 'steel' : 'blood',
        actorId: actor.uid,
        title: `Вырваться: ${actor.name} ↔ ${captor.name}`,
        text: `${subject}: ${success ? (targetItem.type === 'weapon' ? 'оружие вырвано!' : 'освобождение удалось!') : 'захват удержан.'}`,
        rolls,
      });
    }
    this._completeActiveTurn(actor);
    return { ok: true, success, type: targetItem.type };
  }

  // ── свободное отпускание захвата (не требует ОД и не заканчивает ход) ──

  releaseHoldsInfo(actorId) {
    const actor = this.actor(actorId);
    if (!actor) return { enabled: false, holds: [], reason: '' };
    const holds = [];
    if (actor.conditions.grappling) {
      const t = this.actor(actor.conditions.grappling);
      holds.push({ type: 'grapple', label: `Отпустить захват: ${t?.name ?? 'противник'}` });
    }
    for (const w of actor.weapons) {
      if (w.entanglingTarget) {
        const t = this.actor(w.entanglingTarget);
        holds.push({ type: 'entangle', weaponUid: w.uid, label: `Освободить от ${w.name}: ${t?.name ?? 'противник'}` });
      }
    }
    for (const other of this.state.actors) {
      for (const w of other.weapons) {
        if (w.grabbedBy === actor.uid) holds.push({ type: 'weaponGrab', weaponUid: w.uid, ownerId: other.uid, label: `Разжать захват оружия: ${w.name} (${other.name})` });
      }
    }
    return { enabled: holds.length > 0, holds, reason: holds.length ? '' : 'Вы никого и ничего не удерживаете' };
  }

  releaseHoldsActive() {
    const actor = this._assertActive(this.state.activeActor);
    const info = this.releaseHoldsInfo(actor.uid);
    if (!info.enabled) throw new BattleError(info.reason || 'Вы никого и ничего не удерживаете.');
    const freed = [];
    if (actor.conditions.grappling) {
      const t = this.actor(actor.conditions.grappling);
      if (t?.conditions.grappledBy === actor.uid) { delete t.conditions.grappledBy; delete t.conditions.grappledLoc; freed.push(`захват ${t.name}`); }
      delete actor.conditions.grappling;
      delete actor.conditions.grapplingLoc;
    }
    for (const w of actor.weapons) {
      if (w.entanglingTarget) {
        const t = this.actor(w.entanglingTarget);
        if (t?.conditions.entangled?.weaponUid === w.uid) delete t.conditions.entangled;
        freed.push(`опутывание ${w.name} (${t?.name ?? 'противник'})`);
        w.entanglingTarget = null;
      }
    }
    for (const other of this.state.actors) {
      for (const w of other.weapons) {
        if (w.grabbedBy === actor.uid) { w.grabbedBy = null; freed.push(`захват ${w.name} (${other.name})`); }
      }
    }
    this._clearFlurryFor(actor);
    this._log({ type: 'turn', tone: 'steel', actorId: actor.uid, title: `Освобождение рук: ${actor.name}`, text: `Добровольно отпущено: ${freed.join(', ')}.` });
    return { ok: true, freed };
  }

  // ── рывок опутывающим оружием: попытка опрокинуть жертву за 1 ОД ──

  entangleTripInfo(actorId) {
    const actor = this.actor(actorId);
    if (!actor) return { enabled: false, reason: '', targets: [] };
    const targets = [];
    for (const w of actor.weapons) {
      if (!w.entanglingTarget) continue;
      const target = this.actor(w.entanglingTarget);
      if (!target || isOut(target)) continue;
      if (target.conditions.prone) {
        targets.push({ weaponUid: w.uid, weaponName: w.name, targetId: target.uid, targetName: target.name, alreadyProne: true, label: `${target.name} уже лежит` });
      } else {
        targets.push({ weaponUid: w.uid, weaponName: w.name, targetId: target.uid, targetName: target.name, alreadyProne: false, label: `Рывок (${w.name}): опрокинуть ${target.name} (встречный бросок Грубой силы) · 1 ОД` });
      }
    }
    const usable = targets.filter((t) => !t.alreadyProne);
    return { enabled: usable.length > 0, reason: usable.length ? '' : targets.length ? 'Цель уже лежит' : 'Нет опутанных противников', targets };
  }

  entangleTripActive(weaponUid = null) {
    const actor = this._assertActive(this.state.activeActor);
    this._assertAP(actor, 1);
    const info = this.entangleTripInfo(actor.uid);
    const item = info.targets.find((t) => t.weaponUid === weaponUid && !t.alreadyProne) ?? info.targets.find((t) => !t.alreadyProne);
    if (!item) throw new BattleError(info.reason || 'Некого опрокидывать.');
    const target = this.actor(item.targetId);
    const weapon = actor.weapons.find((w) => w.uid === item.weaponUid);
    this._spendAP(actor, 1);
    this._clearFlurryFor(actor);
    const source = checkSkill(actor.skills.brawn ?? 0, this.rng, { grade: this._baseConditionGrade(actor, { ranged: false }) });
    this._log({
      type: 'check', tone: 'steel', actorId: actor.uid, title: `Рывок опутыванием: ${actor.name} → ${target.name}`,
      text: `${weapon?.name || 'Опутывающее оружие'} натянуто. ${actor.name} тянет и толкает: Грубая сила ${source.roll} против ${source.skill}% (${source.tierLabel}).`,
      rolls: [{ who: actor.name, side: actor.side, label: 'Грубая сила (рывок)', roll: source.roll, target: source.skill, tier: source.tier, tierLabel: source.tierLabel }],
    });
    const tr = this._resolveTripAgainstCheck(target, source, { reason: 'Рывок опутыванием' });
    if (!tr.ok) {
      target.conditions.prone = true;
      if (target.guard) target.guard = null;
      target.aimed = false;
      this._log({ type: 'effect', tone: 'blood', actorId: target.uid, title: `${target.name} опрокинут`, text: `${actor.name} рывком опутывающего оружия валит ${target.name} на землю.` });
    }
    this._completeActiveTurn(actor);
    return { ok: true, success: !tr.ok, targetName: target.name, weaponName: weapon?.name };
  }

  // ── сжатие захвата: урон, равный Модификатору урона, по захваченной локации ──

  _grappleUnarmedSkill(actor) {
    return Math.max(actor.skills.brawn ?? 0, this.styleFor(actor, actor.weapons.find((w) => w.fallbackUnarmed || w.unarmed)).value);
  }

  grappleDamageInfo(actorId) {
    const actor = this.actor(actorId);
    if (!actor) return { enabled: false, reason: '', target: null };
    if (!actor.conditions.grappling) return { enabled: false, reason: 'Боец никого не удерживает захватом', target: null };
    const target = this.actor(actor.conditions.grappling);
    if (!target || isOut(target)) return { enabled: false, reason: 'Захваченный уже выведен из боя', target: null };
    if (target.conditions.grappledBy !== actor.uid) return { enabled: false, reason: 'Захват неактивен', target: null };
    const locKey = actor.conditions.grapplingLoc || target.conditions.grappledLoc || 'chest';
    const loc = locationByKey(target, locKey);
    return {
      enabled: true, reason: '', targetId: target.uid, targetName: target.name, locKey,
      label: `Сжать захват: ${target.name} (${loc?.name ?? locKey}) · урон ${actor.dm.label === '0' ? '0' : actor.dm.label} · 1 ОД`,
    };
  }

  grappleDamageActive() {
    const actor = this._assertActive(this.state.activeActor);
    this._assertAP(actor, 1);
    const info = this.grappleDamageInfo(actor.uid);
    if (!info.enabled) throw new BattleError(info.reason || 'Некого сжимать.');
    const target = this.actor(info.targetId);
    this._spendAP(actor, 1);
    this._clearFlurryFor(actor);
    const aBase = this._grappleUnarmedSkill(actor);
    const dBase = this._grappleUnarmedSkill(target);
    const aGrade = this._baseConditionGrade(actor, { ranged: false });
    const dGrade = this._baseConditionGrade(target, { ranged: false });
    const { attacker: aCheck, defender: dCheck } = opposedCheck(aBase, dBase, this.rng, { attGrade: aGrade, defGrade: dGrade });
    const success = opposedWinner(aCheck, dCheck, 'b') === 'a';
    const formula = actor.dm.formula || '0';
    let raw = 0;
    if (success) {
      const parsed = parseFormula(formula.replace(/^\+/, '') || '0');
      raw = parsed.length ? Math.max(0, rollFormula(formula.replace(/^\+/, '') || '0', this.rng).total) : 0;
    }
    const loc = locationByKey(target, info.locKey);
    this._log({
      type: 'check', tone: success ? 'blood' : 'steel', actorId: actor.uid,
      title: `Сжатие захвата: ${actor.name} → ${target.name}`,
      text: `${loc?.name ?? info.locKey}. Встречный бросок: ${aBase}% → ${aCheck.roll} (${aCheck.tierLabel}) против ${dBase}% → ${dCheck.roll} (${dCheck.tierLabel}). ${success ? `Захват сжат: урон ${actor.dm.label} = ${raw}.` : 'Противник заблокировал сжатие.'}`,
      rolls: [
        { who: actor.name, side: actor.side, label: 'Захват', roll: aCheck.roll, target: aCheck.skill, tier: aCheck.tier, tierLabel: aCheck.tierLabel },
        { who: target.name, side: target.side, label: 'Сопротивление', roll: dCheck.roll, target: dCheck.skill, tier: dCheck.tier, tierLabel: dCheck.tierLabel },
      ],
    });
    let applied = null;
    if (success && raw > 0) {
      applied = this._applyHpDamage(target, info.locKey, raw, actor, { attackerCheck: aCheck, forceFail: false });
    }
    this._completeActiveTurn(actor);
    return { ok: true, success, damage: applied?.damage ?? 0, locName: loc?.name ?? info.locKey, targetName: target.name };
  }

  // ── первая помощь ──

  firstAidCandidates(actorId) {
    const healer = this.actor(actorId);
    if (!healer) return [];
    const out = [];
    for (const other of this.state.actors) {
      if (other.conditions.dead || other.conditions.fled) continue;
      const distance = geoDistance(healer.pos, other.pos);
      if (other.uid !== healer.uid && distance > 1.05) continue;
      if (!other.conditions.bleeding && !other.conditions.dying && !other.conditions.shock) continue;
      out.push({
        uid: other.uid,
        name: other.name,
        bleeding: other.conditions.bleeding,
        dying: Boolean(other.conditions.dying),
        shock: Boolean(other.conditions.shock),
        label: `${other.name}${other.uid === healer.uid ? ' (себе)' : ''} — ${[other.conditions.bleeding ? 'остановить кровотечение' : null, other.conditions.dying ? 'стабилизировать тяжёлую рану' : null, other.conditions.shock ? 'вывести из шока' : null].filter(Boolean).join(', ')}`,
      });
    }
    return out;
  }

  firstAidActive(targetId) {
    const healer = this._assertActive(this.state.activeActor);
    this._assertAP(healer, 1);
    const candidates = this.firstAidCandidates(healer.uid);
    const target = candidates.find((c) => c.uid === targetId);
    if (!target) throw new BattleError('Эта цель не нуждается в помощи или слишком далеко (нужно ≤ 1 м).');
    const patient = this.actor(targetId);
    this._spendAP(healer, 1);
    this._clearFlurryFor(healer);
    const grade = this._baseConditionGrade(healer, { ranged: false });
    const check = checkSkill(healer.skills.firstAid ?? 0, this.rng, { grade });
    const success = check.tierNum >= 2;
    let text = '';
    if (success) {
      const wasBleeding = patient.conditions.bleeding;
      const wasDying = Boolean(patient.conditions.dying);
      const wasShock = Boolean(patient.conditions.shock);
      if (wasBleeding) patient.conditions.bleeding = false;
      if (wasDying) {
        patient.conditions.dying = null;
        patient.conditions.stabilized = true;
      }
      if (wasShock) {
        patient.conditions.shock = false;
        patient.conditions.incapacitated = false;
        patient.conditions.shockUntilRound = null;
      }
      text = `${wasBleeding ? 'Кровотечение остановлено. ' : ''}${wasDying ? 'Тяжёлая рана стабилизирована — боец не умрёт, но остаётся недееспособным. ' : ''}${wasShock ? 'Шок от «Свалить врага» снят — боец снова может действовать.' : ''}`.trim();
    } else {
      text = 'Помощь не удалась; можно попробовать снова в следующий ход, пока состояние не ухудшилось.';
    }
    this._log({
      type: 'check',
      tone: success ? 'moss' : 'muted',
      actorId: healer.uid,
      title: `Первая помощь: ${patient.name}`,
      text: `Бросок ${check.roll} против ${check.skill}% — ${check.tierLabel}. ${text}`,
      rolls: [{ who: healer.name, side: healer.side, label: 'Первая помощь', roll: check.roll, target: check.skill, tier: check.tier, tierLabel: check.tierLabel }],
    });
    this._completeActiveTurn(healer);
    return { ok: true, success, text };
  }

  // ── удача ──

  useLuckForAP(actorId) {
    const actor = this.actor(actorId);
    if (!actor) throw new BattleError('Боец не найден.');
    if (this.state.finished) throw new BattleError('Бой уже завершён.');
    if (isOut(actor)) throw new BattleError('Боец выведен из боя.');
    if (actor.ap.current > 0) throw new BattleError('Отчаянное усилие нужно, только когда Очки действий исчерпаны.');
    if (actor.luck <= 0) throw new BattleError('Очки удачи закончились.');
    actor.luck -= 1;
    actor.ap.current += 1;
    actor.ap.max = Math.max(actor.ap.max, actor.ap.current);
    this._log({
      type: 'turn',
      tone: 'gold',
      actorId: actor.uid,
      title: `Отчаянное усилие: ${actor.name}`,
      text: 'Потрачено 1 Очко удачи. Боец получает +1 ОД и может совершить действие или реакцию.',
    });
    return { ok: true, ap: actor.ap.current, luck: actor.luck };
  }

  softenWoundInfo(actorId) {
    const actor = this.actor(actorId);
    if (!actor) return { enabled: false, reason: '' };
    if (actor.luck <= 0) return { enabled: false, reason: 'Нет Очков удачи' };
    if (!actor.conditions.incapFromWound || actor.conditions.dead) return { enabled: false, reason: 'Нет свежего тяжёлого ранения' };
    const lw = actor.conditions.lastWound;
    if (!lw || lw.level !== 'heavy') return { enabled: false, reason: 'Нет тяжёлого ранения' };
    return { enabled: true, reason: `Смягчить «${locationByKey(actor, lw.loc)?.name ?? lw.loc}» до серьёзного ранения` };
  }

  softenWound(actorId) {
    const actor = this.actor(actorId);
    const info = this.softenWoundInfo(actorId);
    if (!info.enabled) throw new BattleError(info.reason || 'Нельзя смягчить ранение.');
    const lw = actor.conditions.lastWound;
    const loc = locationByKey(actor, lw.loc);
    const maxHp = actor.maxHp[lw.loc];
    actor.luck -= 1;
    const before = actor.hp[lw.loc];
    // Урон снижается до одного Очка меньше порога тяжёлого ранения.
    actor.hp[lw.loc] = -maxHp + 1;
    actor.conditions.incapacitated = actor.conditions.incapFromWound ? false : actor.conditions.incapacitated;
    actor.conditions.incapFromWound = false;
    actor.conditions.unconscious = false;
    actor.conditions.prone = false;
    actor.conditions.dying = null;
    actor.conditions.stabilized = false;
    actor.conditions.lastWound = { loc: lw.loc, level: 'serious', amount: Math.max(0, before - actor.hp[lw.loc]) };
    actor.ap.max = Math.max(0, actor.apBase + fatigueInfo(actor.fatigue).ap);
    actor.ap.current = Math.min(actor.ap.current, actor.ap.max);
    this.state.stats.heavyWounds = Math.max(0, this.state.stats.heavyWounds - 1);
    this._log({
      type: 'wound',
      tone: 'gold',
      actorId: actor.uid,
      title: `Удача спасает: ${actor.name}`,
      text: `Потрачено 1 Очко удачи. Тяжёлое ранение «${loc?.name ?? lw.loc}» превращено в серьёзное (${before} → ${actor.hp[lw.loc]} ОЗ).`,
    });
    return { ok: true, hp: actor.hp[lw.loc] };
  }

  /**
   * Универсальная проверка навыка для Ведущего (например, Атлетика, Восприятие).
   * Возвращает результат и пишет карточку в журнал.
   */
  rollSkillCheck(actorId, skillId, base, label = '', grade = 0) {
    const actor = this.actor(actorId);
    if (!actor) throw new BattleError('Боец не найден.');
    const baseSkill = base ?? actor.skills[skillId] ?? 0;
    const effectiveGrade = clamp(grade, -4, 2);
    const check = checkSkill(baseSkill, this.rng, { grade: effectiveGrade });
    this._log({
      type: 'check',
      tone: check.tier === 'fumble' ? 'blood' : check.tier === 'crit' ? 'gold' : 'steel',
      actorId: actor.uid,
      title: `${label || skillId}: ${actor.name}`,
      text: `Бросок ${check.roll} против ${check.skill}% · ${gradeLabel(effectiveGrade)} · ${check.tierLabel}`,
      rolls: [{ who: actor.name, side: actor.side, label: label || skillId, roll: check.roll, target: check.skill, tier: check.tier, tierLabel: check.tierLabel }],
    });
    return check;
  }
}

// ─────────────────────────── фабрики боя ───────────────────────────

function resolveControllerName(controllerId, map, fallback) {
  return map?.[controllerId] ?? fallback ?? controllerById(controllerId).name;
}

export function createBattleFromScenario(scenarioId, { rng = Math.random, controllerNames = {} } = {}) {
  const scenario = getScenario(scenarioId);
  if (!scenario) throw new Error(`Сценарий не найден: ${scenarioId}`);
  const actors = scenario.combatants.map((c) => {
    return makeCombatant(c.templateId, {
      uid: c.uid,
      name: c.name,
      side: c.side,
      controller: c.controller,
      controllerName: resolveControllerName(c.controller, controllerNames),
      pos: { ...c.pos },
    });
  });
  return Battle.fromActors({
    mode: scenario.mode ?? (scenario.tutorial ? 'tutorial' : 'scenario'),
    scenarioId: scenario.id,
    title: scenario.title,
    subtitle: scenario.subtitle,
    description: scenario.description,
    goal: scenario.goal,
    objectiveSide: scenario.objectiveSide,
    mapId: scenario.mapId,
    tutorial: Boolean(scenario.tutorial),
  }, actors, rng);
}

export function createCustomBattle({ mapId = 'stones', title = 'Свой бой', roster = [], controllerNames = {} }, { rng = Math.random } = {}) {
  const map = getMap(mapId);
  if (!roster.length) throw new Error('В собственном бою должен быть хотя бы один боец.');
  const occupied = new Set();
  const placed = [];
  const actors = [];
  const counters = {};
  for (const entry of roster) {
    const templateId = entry.templateId;
    const side = entry.side ?? 'blue';
    const pos = entry.pos ? { x: entry.pos.x, y: entry.pos.y } : spawnForSide(map, side, occupied, placed);
    if (!pos) throw new Error('На карте не хватает свободного места для всех бойцов.');
    occupied.add(`${pos.x},${pos.y}`);
    placed.push(pos);
    counters[templateId] = (counters[templateId] || 0) + 1;
    const controller = entry.controller ?? 'gm';
    const actor = makeCombatant(templateId, {
      uid: entry.uid ?? `${templateId}-${counters[templateId]}-${actors.length}`,
      name: entry.name,
      side,
      controller,
      controllerName: resolveControllerName(controller, controllerNames),
      pos,
    });
    actors.push(actor);
  }
  return Battle.fromActors({
    mode: 'custom',
    scenarioId: null,
    title,
    subtitle: `${map.name} · ${map.subtitle}`,
    description: 'Собственный сценарий: все бойцы управляются вручную.',
    goal: 'Выведите из боя всех противников.',
    objectiveSide: 'blue',
    mapId: map.id,
    tutorial: false,
  }, actors, rng);
}

function spawnForSide(map, side, occupied, placed = []) {
  const cells = spawnCells(map, side);
  for (const c of cells) {
    const center = { x: c.x + 0.5, y: c.y + 0.5 };
    if (occupied.has(`${center.x},${center.y}`)) continue;
    if (placed.some((p) => Math.hypot(p.x - center.x, p.y - center.y) < 0.65)) continue;
    return center;
  }
  return null;
}

/** Восстанавливает бой из сохранения localStorage. */
export function restoreBattle(state, rng = Math.random) {
  const copy = prepareSavedState(state);
  return new Battle(copy, rng);
}
