// Чистые функции отрисовки HTML для игрового экрана. Без побочных эффектов и без прямого доступа к DOM.
import {
  fatigueInfo, gradeLabel, isOut, sizeLabel, walkSpeed, woundLevel,
} from '../core/rules.js';
import { REACH_CATEGORY_NAMES, reachRadius } from '../core/geometry.js';
import { ROSTER_LIST, getRosterList } from '../data/roster.js';
import {
  CONTROLLERS, MAPS, SIDES, SCENARIOS, controllerById, getMap, sideById,
} from '../data/scenarios.js';
import { esc, icon } from './icons.js';
import { obstacleShapeSvg } from './shapes.js';
import { ALL_SPELLS, SPIRITS, SPELL_SCHOOLS, THEISM_RANKS, getSpell, getSpirit } from '../data/magic.js';
import { SHEET_SKILLS } from '../data/skills.js';
import { WEAPON_EFFECT_SHORT_LABELS, PROPERTY_LABELS } from '../data/weapons.js';

export { MAPS, ROSTER_LIST, CONTROLLERS, SIDES, SCENARIOS };

const SIDE_VAR = (side) => `var(--${side === 'red' ? 'red' : 'blue'})`;

export function pctHp(actor) {
  let cur = 0;
  let max = 0;
  for (const loc of actor.locations) {
    max += loc.maxHp;
    cur += Math.max(0, actor.hp[loc.key] ?? 0);
  }
  return max > 0 ? Math.max(0, Math.min(100, Math.round((cur / max) * 100))) : 0;
}

export function statusBadges(actor) {
  const c = actor.conditions;
  const out = [];
  if (c.dead) return [{ icon: 'skull', tone: 'blood', title: 'Погиб', short: 'Погиб' }];
  if (c.surrendered) return [{ icon: 'hand', tone: 'gold', title: 'Сдался и вышел из боя', short: 'Сдался' }];
  if (c.incapacitated) out.push({ icon: 'alert', tone: 'blood', title: 'Тяжёлое ранение — недееспособен', short: 'Тяжёлая рана' });
  if (c.unconscious) out.push({ icon: 'eye', tone: 'steel', title: 'Без сознания', short: 'Без сознания' });
  if (c.bleeding) out.push({ icon: 'drop', tone: 'blood', title: 'Кровотечение: +1 усталость в начале раунда', short: 'Кровотечение' });
  if (c.blindedTurns > 0) out.push({ icon: 'eye', tone: 'steel', title: `Ослеплён ещё ${c.blindedTurns} ход(ов)`, short: 'Ослеплён' });
  if (c.blockAttackTurns > 0) out.push({ icon: 'sparkle', tone: 'steel', title: `Не может атаковать ещё ${c.blockAttackTurns} ход(ов)`, short: 'Оглушение' });
  if (c.blockRangedTurns > 0) out.push({ icon: 'target', tone: 'steel', title: `Прижат огнём: нельзя стрелять ещё ${c.blockRangedTurns} ход(ов)`, short: 'Прижат огнём' });
  if (c.noOffenseRound > 0) out.push({ icon: 'eye', tone: 'gold', title: c.surprised ? 'Застигнут врасплох: до своей инициативы не может защищаться; первая успешная атака по нему даёт +1 спецэффект' : 'Внезапность: до конца раунда нельзя совершать наступательные действия', short: 'Внезапность' });
  if (c.grappledBy) out.push({ icon: 'hand', tone: 'blood', title: 'Удерживается захватом: нельзя менять дистанцию и выходить из боя', short: 'В захвате' });
  else if (c.grappling) out.push({ icon: 'hand', tone: 'muted', title: 'Удерживает противника захватом', short: 'Держит' });
  if (c.entangled) out.push({ icon: 'drop', tone: 'steel', title: `Опутана локация: ${c.entangled.locName || c.entangled.loc}`, short: 'Опутан' });
  if (c.braced) out.push({ icon: 'shield', tone: 'moss', title: 'Уперся: SIZ против Отбрасывания +50%, против Толчка ×2', short: 'Упор' });
  if (c.outmaneuveredBy) out.push({ icon: 'target', tone: 'gold', title: 'Вы перехитрены: до конца раунда не можете атаковать этого противника', short: 'Перехитрён' });
  if (c.prone && !c.incapacitated) out.push({ icon: 'move', tone: 'gold', title: 'Лежит ничком', short: 'Лежит' });
  const stunned = Object.values(c.stunnedLimbs || {}).filter((v) => v > 0).length;
  if (stunned) out.push({ icon: 'sparkle', tone: 'moss', title: `Оглушённые конечности: ${stunned}`, short: 'Конечность' });
  const disabled = Object.values(c.disabledLimbs || {}).filter(Boolean).length;
  if (disabled) out.push({ icon: 'alert', tone: 'blood', title: `Недействующие конечности: ${disabled}`, short: 'Увечье' });
  return out;
}

export function rollChipsHtml(rolls, max = 3) {
  if (!rolls || !rolls.length) return '';
  return rolls.slice(0, max).map((r) => {
    if (r.total !== undefined && r.total !== null) {
      return `<span class="mini-roll"><b>${esc(r.who)}</b> ${esc(r.total)}${r.bonus !== undefined ? ` <span class="muted">(${r.roll}${r.bonus >= 0 ? '+' : '−'}${Math.abs(r.bonus)})</span>` : ''}</span>`;
    }
    const tier = r.tier === 'crit' ? ' is-crit' : r.tier === 'fumble' ? ' is-fumble' : '';
    return `<span class="mini-roll${tier}">${esc(r.who ? String(r.who).split(' ')[0] : '')}${r.label ? ` · ${esc(r.label)}` : ''}: <b>${esc(r.roll)}</b>${r.target && r.target !== '—' ? ` / ${esc(r.target)}%` : ''}${r.tierLabel ? ` · ${esc(r.tierLabel)}` : ''}</span>`;
  }).join('');
}

export function scenarioCardsHtml() {
  const cards = SCENARIOS.map((sc) => {
    const map = getMap(sc.mapId);
    const iconName = sc.id === 'duel' ? 'sword' : sc.id === 'bridge' ? 'bow' : 'paw';
    const pips = [1, 2, 3].map((i) => `<span class="diff-pip${i <= sc.difficulty ? ' is-on' : ''}"></span>`).join('');
    return `<button class="scenario-card" type="button" data-scenario="${sc.id}" aria-label="Начать сценарий: ${esc(sc.title)}">
      <span class="scenario-card-bg" style="background-image:url('${map.image}')"></span>
      <span class="scenario-card-top">
        <span class="scenario-badge">${icon(iconName)}${esc(sc.badge)}</span>
        <span class="scenario-number">${sc.number}</span>
      </span>
      <span class="scenario-card-body">
        <span class="scenario-card-sub">${esc(sc.subtitle)}</span>
        <span class="scenario-card-title">${esc(sc.title)}</span>
        <span class="scenario-card-desc">${esc(sc.description)}</span>
        <span class="scenario-card-meta">
          <span class="scenario-meta-group">
            <span class="scenario-meta-item">${icon('user')}${sc.combatants.length} бойца</span>
            <span class="scenario-meta-item" title="Сложность">${pips}</span>
          </span>
          <span class="scenario-go">${sc.players === 1 ? 'Один на один' : 'На отряд'} ${icon('arrow-right')}</span>
        </span>
      </span>
    </button>`;
  }).join('');
  const custom = `<button class="scenario-card scenario-card--custom" type="button" data-action="open-builder" aria-label="Собрать свой бой">
    <span class="scenario-card-bg"></span>
    <span class="custom-emblem">${icon('helmet')}</span>
    <span class="scenario-card-top">
      <span class="scenario-badge">${icon('grid')}Конструктор</span>
      <span class="scenario-number">04</span>
    </span>
    <span class="scenario-card-body">
      <span class="scenario-card-sub">Ваш стол, ваши правила</span>
      <span class="scenario-card-title">Собрать свой бой</span>
      <span class="scenario-card-desc">Любая карта, бойцы из бестиария и собственные герои или существа из редактора. Назначьте сторону и управляющего каждому.</span>
      <span class="scenario-card-meta">
        <span class="scenario-meta-group">
          <span class="scenario-meta-item">${icon('helmet')}${getRosterList().length} шаблонов</span>
          <span class="scenario-meta-item">${icon('shield')}до 12 бойцов</span>
        </span>
        <span class="scenario-go">Настроить ${icon('arrow-right')}</span>
      </span>
    </span>
  </button>`;
  return cards + custom;
}

// ─────────────────────────── Трекер бойцов ───────────────────────────
export function rosterHtml(battle, ui) {
  const order = battle.getOrder();
  return order.map((actor, index) => {
    const ctrl = controllerById(actor.controller);
    const side = sideById(actor.side);
    const active = battle.state.activeActor === actor.uid;
    const selected = ui.selectedId === actor.uid;
    const out = isOut(actor);
    const badges = statusBadges(actor);
    const classes = ['roster-card', active ? 'is-active' : '', selected ? 'is-selected' : '', out ? 'is-out' : ''].filter(Boolean).join(' ');
    const tags = badges.slice(0, 2).map((b) => `<span class="mini-wound mini-wound--${b.tone === 'blood' ? 'serious' : 'status'}">${icon(b.icon)}${esc(b.short)}</span>`).join('');
    const pips = Array.from({ length: Math.max(1, actor.ap.max) }, (_, i) => `<span class="ap-pip${i < actor.ap.current ? ' is-full' : ' is-used'}"></span>`).join('');
    return `<button type="button" class="${classes}" data-actor-uid="${esc(actor.uid)}" style="--sidec:${SIDE_VAR(actor.side)};--owner-c:${ctrl.color}" aria-pressed="${selected}" title="${esc(actor.fullName || actor.name)} — управляет ${esc(ctrl.name)}">
      <span class="roster-portrait"><img src="${actor.art}" alt="" draggable="false"></span>
      <span class="roster-main">
        <span class="roster-name">${esc(actor.name)}</span>
        <span class="roster-owner"><span class="owner-dot"></span>${active ? `${icon('crown', 'owner-crown')}` : ''}${esc(actor.controllerName || ctrl.name)}</span>
        <span class="roster-tags">${tags}</span>
      </span>
      <span class="roster-side">
        <span class="roster-init" title="Инициатива: d10 + бонус ${actor.initiativeBonus} = ${actor.initiative}">${actor.initiative}</span>
        <span class="roster-ap" title="Очки действий: ${actor.ap.current} из ${actor.ap.max}">${pips}</span>
      </span>
    </button>`;
  }).join('');
}

// ─────────────────────────── Панель хода ───────────────────────────
export function getTurnState(battle, actor) {
  const contacts = battle.contactsOf(actor);
  const moveInfo = battle.moveInfo(actor.uid);
  const prepInfo = battle.prepareInfo(actor.uid);
  const guardOptions = battle.guardOptions(actor.uid);
  const standInfo = battle.standUpInfo(actor.uid);
  const aimInfo = battle.aimInfo(actor.uid);
  const escapeInfo = battle.escapeInfo(actor.uid);
  const changeDistance = battle.changeDistanceInfo(actor.uid);
  const braceInfo = battle.braceInfo(actor.uid);
  const outmaneuverInfo = battle.outmaneuverInfo(actor.uid);
  const releaseHoldsInfo = battle.releaseHoldsInfo(actor.uid);
  const entangleTrip = battle.entangleTripInfo(actor.uid);
  const grappleDamage = battle.grappleDamageInfo(actor.uid);
  const flurryInfo = battle.flurryInfo(actor.uid);
  const firstAidCandidates = battle.firstAidCandidates(actor.uid);
  const enemies = battle.enemiesInFight(actor);
  const attackTargets = [];
  let attackReason = '';
  if (actor.ap.current < 1) attackReason = 'Нет Очков действий';
  else if (actor.conditions.blockAttackTurns > 0) attackReason = 'Оглушение или Натиск: сейчас нельзя атаковать';
  else {
    for (const enemy of enemies) {
      if (battle.attackOptions(actor.uid, enemy.uid).some((w) => w.enabled)) attackTargets.push(enemy.uid);
    }
    if (!attackTargets.length) attackReason = 'Ни одна цель не в досягаемости подходящего оружия';
  }
  return {
    contacts, moveInfo, prepInfo, guardOptions, standInfo, aimInfo, escapeInfo,
    changeDistance, braceInfo, outmaneuverInfo, releaseHoldsInfo, entangleTrip, grappleDamage, flurryInfo, firstAidCandidates, attackTargets, attackReason,
  };
}

function apPips(current, max, label = 'ОД') {
  const n = Math.max(1, max);
  return Array.from({ length: n }, (_, i) => `<span class="ap-pip${i < current ? ' is-full' : ' is-used'}"></span>`).join('');
}

function moreItem(action, iconName, title, sub, { disabled = false, danger = false, open = false } = {}) {
  return `<button class="more-item${danger ? ' more-item--danger' : ''}" type="button" role="menuitem" data-turn-action="${action}" title="${esc(sub || title)}" ${disabled ? 'disabled' : ''} ${open ? 'data-open="1"' : ''}>
    <span class="more-item-icon">${icon(iconName)}</span>
    <span class="more-item-text"><strong>${esc(title)}</strong>${sub ? `<small>${esc(sub)}</small>` : ''}</span>
  </button>`;
}

export function moreMenuHtml(battle, actor, st, ui) {
  const ap = actor.ap.current;
  const guardPreset = actor.guard
    ? st.guardOptions.find((g) => g.weaponUid === actor.guard.weaponUid)?.presets.find((p) => p.id === actor.guard.presetId)
    : null;
  const groups = [
    { id: 'position', title: 'Стойка и позиция', items: [] },
    { id: 'magic', title: 'Магия', items: [] },
    { id: 'combat', title: 'Оружие и приёмы', items: [] },
    { id: 'turn', title: 'Ход', items: [] },
  ];
  const add = (groupId, html) => {
    const group = groups.find((g) => g.id === groupId);
    if (group) group.items.push(html);
  };

  // Стойка и позиция: защита, укрытие, верховая езда, устойчивость.
  if (st.guardOptions.length) {
    add('position', moreItem('guard', 'shieldHalf', actor.guard ? 'Сменить стойку' : 'Пассивный блок',
      actor.guard ? `Сейчас: ${guardPreset?.label ?? 'прикрытие установлено'} · бесплатно` : 'Щит или оружие охраняет локации · бесплатно'));
    if (actor.guard) add('position', moreItem('unguard', 'shield', 'Снять стойку', 'Оружие снова можно парировать'));
  }
  add('position', moreItem('crouch', 'shieldHalf', actor.conditions.crouching ? 'Выпрямиться' : 'Присесть',
    actor.conditions.crouching ? 'Бесплатно' : 'Присев, щит прикрывает вдвое больше локаций'));
  const coverInfo = battle.takeCoverInfo(actor.uid);
  add('position', moreItem('takeCover', 'shield', coverInfo.inCover ? 'Покинуть укрытие' : 'Укрыться',
    coverInfo.inCover ? 'Свободное действие' : (coverInfo.enabled ? 'Занять укрытие рядом · 1 ОД' : coverInfo.reason),
    { disabled: !coverInfo.enabled || (!coverInfo.inCover && ap < 1) }));
  if (actor.mount) {
    const mi = battle.mountInfo(actor.uid);
    add('position', moreItem('mount', 'paw', mi.mounted ? `Спешиться (${mi.mountName})` : `Сесть в седло: ${mi.mountName}`,
      mi.reason || (mi.mounted ? 'Скорость снова пешая · 1 ОД' : `Скорость ${actor.mount.move} м, стиль ограничен Верховая езда ${actor.riding}% · 1 ОД`),
      { disabled: !mi.enabled || (!mi.mounted && ap < 1) }));
  }
  add('position', moreItem('brace', 'shield', actor.conditions.braced ? 'Упор уже принят' : 'Упереться',
    st.braceInfo.enabled ? 'SIZ +50% против Отбрасывания · 1 ОД' : st.braceInfo.reason,
    { disabled: !st.braceInfo.enabled || ap < 1 }));
  add('position', moreItem('standUp', 'move', 'Встать на ноги',
    st.standInfo.enabled ? (st.standInfo.contested ? 'Встречный бросок · 1 ОД' : 'Автоматически · 1 ОД') : st.standInfo.reason,
    { disabled: !st.standInfo.enabled || ap < 1 }));

  // Магия: воззвания, подготовка чар и снятие эффектов.
  if (actor.conditions.casting) {
    const cast = actor.conditions.casting;
    const castName = cast.spellId ? (ALL_SPELLS[cast.spellId]?.name ?? cast.spellId) : cast.spellId;
    add('magic', moreItem('continueCast', 'sparkle', `Продолжить каст: ${castName}`,
      `Осталось ходов: ${cast.turnsLeft} · 1 ОД · ранение или движение прервут`,
      { disabled: ap < 1 || battle.state.activeActor !== actor.uid }));
    add('magic', moreItem('abortCast', 'x', 'Прервать сотворение', 'Отказаться от каста · бесплатно'));
  }
  const knowsMagic = actor.magic && (
    Object.values(actor.magic.skills || {}).some((v) => v > 0)
    || Object.values(actor.magic.spells || {}).some((list) => Array.isArray(list) && list.length > 0)
    || (actor.magic.effects || []).length > 0
  );
  if (knowsMagic) {
    const effCount = (actor.magic.effects || []).length;
    add('magic', moreItem('magic', 'sparkle', 'Магия', `MP ${actor.mp?.current ?? 0}/${actor.mp?.max ?? 0}${effCount ? ` · эффектов: ${effCount}` : ''} · заклинания и духи`));
  }

  // Оружие и приёмы: подготовка, захваты, помощь, специальные действия.
  add('combat', moreItem('aim', 'target', 'Прицелиться', st.aimInfo.enabled ? 'Следующий выстрел легче · 1 ОД' : st.aimInfo.reason, { disabled: !st.aimInfo.enabled }));
  if (st.flurryInfo.active) {
    add('combat', moreItem('finishFlurry', 'sword', 'Завершить Шквал', 'Освободить ход · бесплатно'));
  }
  if (st.outmaneuverInfo?.contacts?.length >= 2) {
    add('combat', moreItem('outmaneuver', 'move', 'Перехитрить',
      st.outmaneuverInfo.enabled ? `Против ${st.outmaneuverInfo.contacts.length} врагов · 1 ОД` : st.outmaneuverInfo.reason,
      { disabled: !st.outmaneuverInfo.enabled || ap < 1 }));
  }
  add('combat', moreItem('prepare', 'reload', st.prepInfo.pending.some((p) => p.type === 'extract') ? 'Извлечь или приготовить оружие' : 'Приготовить или перезарядить',
    st.prepInfo.pending[0]?.label ?? st.prepInfo.reason, { disabled: !st.prepInfo.enabled }));
  if (st.escapeInfo.enabled) {
    add('combat', moreItem('escape', 'hand', 'Вырваться', `${st.escapeInfo.items[0].label} · 1 ОД`, { disabled: ap < 1 }));
  }
  if (st.releaseHoldsInfo.enabled) {
    add('combat', moreItem('releaseHolds', 'hand', 'Отпустить захват', 'Освободить удерживаемое · бесплатно'));
  }
  if (st.grappleDamage?.enabled) {
    add('combat', moreItem('grappleDamage', 'hand', 'Сжать захват', st.grappleDamage.label, { disabled: ap < 1 }));
  }
  if (st.entangleTrip?.enabled) {
    add('combat', moreItem('entangleTrip', 'swap', 'Рывок опутыванием', `${st.entangleTrip.targets.find((t) => !t.alreadyProne)?.label ?? 'Опрокинуть опутанного'}`, { disabled: ap < 1 }));
  }
  add('combat', moreItem('firstAid', 'bandage', 'Первая помощь',
    st.firstAidCandidates.length ? `Целей рядом: ${st.firstAidCandidates.length} · 1 ОД` : 'Нет раненых в пределах 1 м',
    { disabled: !st.firstAidCandidates.length || ap < 1 }));

  // Ход: реакции, пропуск, сдача.
  add('turn', moreItem('delay', 'hourglass', 'Задержка хода', 'Сохранить ОД для реакций'));
  add('turn', moreItem('pass', 'skip', 'Пропустить ход', 'Потратить 1 ОД', { disabled: ap < 1 }));
  add('turn', moreItem('surrender', 'hand', 'Сложить оружие', 'Сдаться и выйти из боя', { danger: true }));

  const visible = groups.filter((g) => g.items.length > 0);
  return `<div class="more-groups">${visible.map((g) => `<section class="more-group" data-more-group="${g.id}" role="group" aria-label="${g.title}">
    <div class="more-group-title">${g.title}</div>
    <div class="more-group-items">${g.items.join('')}</div>
  </section>`).join('')}</div>`;
}

export function turnbarHtml(battle, ui) {
  const state = battle.state;
  if (state.finished) {
    const side = state.winner === 'draw' ? null : sideById(state.winner);
    return `<div class="turnbar turnbar-finished">
      <div class="finish-msg">
        <span class="finish-crown">${icon(state.winner === 'draw' ? 'shield' : 'trophy')}</span>
        <div><strong>${state.winner === 'draw' ? 'Ничья' : `Победа: ${esc(side.name)}`}</strong><span>Бой завершён · раунд ${state.round} · ${esc(state.goal || '')}</span></div>
      </div>
      <div class="turn-actions"><button class="action-btn action-btn--primary" type="button" data-turn-action="victory">${icon('flag')} Итоги боя</button></div>
    </div>`;
  }
  const actor = battle.getActive();
  if (!actor) {
    return `<div class="turnbar"><div class="turn-actor"><div class="turn-actor-meta"><span class="turn-eyebrow">Ожидание</span><span class="turn-name">Ход не назначен</span></div></div></div>`;
  }
  const ctrl = controllerById(actor.controller);
  const side = sideById(actor.side);
  const st = getTurnState(battle, actor);
  const ap = actor.ap.current;
  const canAttack = st.attackTargets.length > 0;
  const attackLabel = ui.mode === 'target' ? 'Выберите цель…' : 'Атаковать';
  const attackDisabled = ap < 1 || !canAttack || (actor.conditions.blockAttackTurns > 0);
  const attackTitle = st.attackReason || `Атаковать · 1 ОД · доступно целей: ${st.attackTargets.length}`;

  let second = '';
  if (st.contacts.length) {
    second = `<button class="action-btn" type="button" data-turn-action="disengage" title="Изменить дистанцию: сблизиться, открыть дистанцию или разорвать соприкосновение · 1 ОД">${icon('swap')} Дистанция</button>`;
  } else if (actor.conditions.prone) {
    second = `<button class="action-btn" type="button" data-turn-action="standUp" ${!st.standInfo.enabled || ap < 1 ? 'disabled' : ''} title="${esc(st.standInfo.reason || 'Встать на ноги · 1 ОД')}">${icon('move')} Встать</button>`;
  } else {
    const moveDisabled = !st.moveInfo.enabled || ap < 1;
    second = `<button class="action-btn" type="button" data-turn-action="move" ${moveDisabled ? 'disabled' : ''} title="${esc(moveDisabled ? (st.moveInfo.reason || 'Недостаточно ОД') : `Перемещение до ${st.moveInfo.speed} м · 1 ОД`)}">${icon('move')} ${ui.mode === 'move' ? 'Куда идти…' : 'Движение'}</button>`;
  }
  let third = '';
  if (st.prepInfo.enabled) {
    third = `<button class="action-btn" type="button" data-turn-action="prepare" ${ap < 1 ? 'disabled' : ''} title="${esc(st.prepInfo.pending[0]?.label ?? '')}">${icon('reload')} Готовить</button>`;
  } else if (st.guardOptions.length) {
    third = `<button class="action-btn" type="button" data-turn-action="guard" title="Пассивный блок: щит или охрана локации оружием — свободное действие">${icon('shieldHalf')} ${actor.guard ? 'Стойка' : 'Блок'}</button>`;
  } else if (st.standInfo.enabled && !st.contacts.length) {
    third = `<button class="action-btn" type="button" data-turn-action="standUp" ${ap < 1 ? 'disabled' : ''} title="Встать на ноги · 1 ОД">${icon('move')} Встать</button>`;
  } else if (st.aimInfo.enabled) {
    third = `<button class="action-btn" type="button" data-turn-action="aim" ${ap < 1 ? 'disabled' : ''} title="Прицелиться · 1 ОД">${icon('target')} Прицел</button>`;
  }
  if (st.flurryInfo.active) {
    second = `<button class="action-btn" type="button" data-turn-action="finishFlurry" title="Закончить Шквал и завершить ход, не тратя ОД">${icon('check')} Завершить ход</button>`;
  }
  const moreMenu = ui.moreOpen ? `<div class="more-menu" role="menu">${moreMenuHtml(battle, actor, st, ui)}</div>` : '';
  const tags = [];
  if (actor.delaying) tags.push('<span class="chip chip--gold chip--sm">Задержка</span>');
  if (actor.conditions.blockAttackTurns > 0) tags.push('<span class="chip chip--blood chip--sm">Не может атаковать</span>');
  if (actor.aimed) tags.push('<span class="chip chip--steel chip--sm">Прицеливается</span>');
  if (actor.guard) tags.push('<span class="chip chip--gold chip--sm">Щит в стойке</span>');
  if (actor.conditions.braced) tags.push('<span class="chip chip--moss chip--sm">Упор</span>');
  if (actor.conditions.grappledBy) tags.push('<span class="chip chip--blood chip--sm">В захвате</span>');
  if (actor.conditions.grappling) tags.push('<span class="chip chip--gold chip--sm">Держит захват</span>');
  if (actor.conditions.entangled) tags.push('<span class="chip chip--steel chip--sm">Опутан</span>');
  if (actor.conditions.crouching) tags.push('<span class="chip chip--moss chip--sm">Приседает</span>');
  if (actor.conditions.inCover) tags.push('<span class="chip chip--steel chip--sm">В укрытии</span>');
  if (actor.conditions.mounted) tags.push('<span class="chip chip--gold chip--sm">Верхом</span>');
  if (actor.conditions.casting) tags.push(`<span class="chip chip--gold chip--sm">Готовит каст · ${actor.conditions.casting.turnsLeft} х.</span>`);
  if ((actor.conditions.rootedTurns ?? 0) > 0) tags.push(`<span class="chip chip--steel chip--sm">Удерживается ${actor.conditions.rootedTurns} х.</span>`);
  if (actor.conditions.blindedTurns > 0) tags.push(`<span class="chip chip--blood chip--sm">Ослеплён ${actor.conditions.blindedTurns} х.</span>`);
  if ((actor.magic?.effects || []).length) tags.push(`<span class="chip chip--gold chip--sm">${icon('sparkle')} Эффектов: ${actor.magic.effects.length}</span>`);
  if (st.flurryInfo.active) tags.push('<span class="chip chip--blood chip--sm">Шквал</span>');
  return `<div class="turnbar${ui.mode !== 'idle' ? ' is-targeting' : ''}">
    <div class="turn-actor">
      <div class="turn-portrait" style="--sidec:${SIDE_VAR(actor.side)}"><img src="${actor.art}" alt="" draggable="false"></div>
      <div class="turn-actor-meta">
        <span class="turn-eyebrow"><span class="live-dot"></span>Ход бойца</span>
        <span class="turn-name" title="${esc(actor.fullName || actor.name)}">${esc(actor.name)}</span>
        <span class="turn-owner">
          <span>Управляет: <strong>${esc(actor.controllerName || ctrl.name)}</strong></span>
          <span class="turn-ap" title="Очки действий: ${actor.ap.current} из ${actor.ap.max}"><span class="turn-ap-label">ОД</span>${apPips(actor.ap.current, actor.ap.max)}</span>
          ${tags.join('')}
        </span>
      </div>
    </div>
    <div class="turn-actions">
      <button class="action-btn action-btn--primary${ui.mode === 'target' ? ' is-open' : ''}" type="button" data-turn-action="attack" ${attackDisabled ? 'disabled' : ''} title="${esc(attackTitle)}">${icon('sword')} ${esc(attackLabel)}</button>
      ${second}
      ${third}
      <span class="more-wrap">
        <button class="action-btn action-btn--quiet${ui.moreOpen ? ' is-open' : ''}" type="button" data-turn-action="more" aria-haspopup="true" aria-expanded="${ui.moreOpen}">${icon('chevron-down')} Ещё</button>
        ${moreMenu}
      </span>
    </div>
  </div>`;
}

// ─────────────────────────── Поле и токены ───────────────────────────
export function tokenHtml(battle, actor, ui) {
  const map = getMap(battle.state.mapId);
  const active = battle.getActive();
  const out = isOut(actor);
  const hp = pctHp(actor);
  const hpColor = hp > 60 ? '#8fb28c' : hp > 30 ? '#d8a55f' : '#d26455';
  const badges = statusBadges(actor);
  const ctrl = controllerById(actor.controller);
  const attacking = ui.mode === 'target' && active?.uid !== actor.uid && active?.side !== actor.side;
  const targetable = attacking && !out && battle.attackOptions(active.uid, actor.uid).some((w) => w.enabled);
  const targetCover = attacking && active && !out && actor.uid !== active.uid && actor.side !== active.side ? battle._coverAgainst(active, actor) : null;
  const classes = ['token', `token--${actor.side}`];
  if (actor.uid === battle.state.activeActor) classes.push('is-active');
  if (ui.selectedId === actor.uid) classes.push('is-selected');
  if (out) classes.push('is-out');
  if (targetable) classes.push('is-targetable');
  if (ui.mode === 'target' && !targetable && actor.uid !== active?.uid) classes.push('is-ally-dim');
  if (ui.mode === 'move' && actor.uid === active?.uid) classes.push('is-moving-source');
  const left = (actor.pos.x / map.cols) * 100;
  const top = (actor.pos.y / map.rows) * 100;
  const badgeHtml = badges.slice(0, 4).map((b) => `<span class="tstat tstat--${b.tone}" title="${esc(b.title)}">${icon(b.icon)}</span>`).join('');
  const statusLine = badges.map((b) => b.short).join(', ');
  const coverBadge = targetCover && targetCover.level !== 'none'
    ? `<span class="token-cover">${icon('shieldHalf')}${targetCover.level === 'full' ? 'Полное укрытие' : 'Частичное укрытие'}</span>`
    : '';
  return `<button type="button" class="${classes.join(' ')}" data-token-uid="${esc(actor.uid)}" style="left:${left.toFixed(4)}%;top:${top.toFixed(4)}%;--hp:${hp}%;--hpcol:${hpColor}" aria-label="${esc(actor.name)} — ${out ? 'выведен из боя' : statusLine || 'в строю'}; управляет ${esc(ctrl.name)}" title="${esc(actor.name)}${badges.length ? ` · ${esc(statusLine)}` : ''}">
    <span class="token-pulse"></span>
    <span class="token-ring"></span>
    <span class="token-disc"><img src="${actor.art}" alt="" draggable="false"></span>
    <span class="token-active-mark">${icon('crown')}</span>
    <span class="token-statuses">${badgeHtml}</span>
    <span class="token-ctl">${esc(ctrl.short)}</span>
    <span class="token-name">${esc(actor.name)}</span>
    ${coverBadge}
  </button>`;
}

/** Векторный слой поля: кольцо досягаемости выбранного бойца, дальность движения и призрак точки назначения. */
export function fieldOverlayHtml(battle, ui) {
  const map = getMap(battle.state.mapId);
  const active = battle.getActive();
  const selected = battle.actor(ui.selectedId) || active || battle.state.actors[0];
  const focus = ui.mode === 'move' && active ? active : selected;
  const parts = [];
  for (const o of map.obstacles || []) {
    parts.push(obstacleShapeSvg(o, { className: 'field-obstacle' }));
  }
  const hoverZone = ui.hoverWeapon ? battle.fireZone(ui.hoverWeapon.actorId, ui.hoverWeapon.weaponUid) : null;
  const fire = hoverZone ?? (ui.mode === 'target' && active ? battle.fireZone(active.uid) : null);
  if (fire?.pathData) parts.push(`<path class="field-fire-zone${hoverZone ? ' is-hover' : ''}" d="${fire.pathData}"></path>`);
  if (focus && !isOut(focus)) {
    const cat = battle._maxMeleeReachCategory(focus);
    const r = reachRadius(cat);
    const rr = Number(r.toFixed(2));
    parts.push(`<circle class="field-reach field-reach--${focus.side}" cx="${focus.pos.x}" cy="${focus.pos.y}" r="${rr}"></circle>`);
    if (ui.mode === 'target' && active && focus.uid === active.uid) {
      for (const enemy of battle.enemiesInFight(active)) {
        const opts = battle.attackOptions(active.uid, enemy.uid);
        if (!opts.some((o) => o.enabled)) continue;
        const enemyReach = reachRadius(battle._maxMeleeReachCategory(enemy));
        parts.push(`<circle class="field-enemy-reach" cx="${enemy.pos.x}" cy="${enemy.pos.y}" r="${Number(enemyReach.toFixed(2))}"></circle>`);
      }
    }
  }
  if (ui.mode === 'move' && active) {
    const reach = battle.moveReachInfo(active.uid);
    if (reach?.pathData) parts.push(`<path class="field-move-range" d="${reach.pathData}" fill-rule="evenodd"></path>`);
    const g = ui.moveGhost;
    if (g) {
      if (g.ok && Array.isArray(g.path) && g.path.length > 1) {
        const pts = g.path.map((p) => `${Number(p.x.toFixed(3))},${Number(p.y.toFixed(3))}`).join(' ');
        parts.push(`<polyline class="field-move-line is-ok" points="${pts}" fill="none"></polyline>`);
      } else {
        parts.push(`<line class="field-move-line${g.ok ? ' is-ok' : ' is-bad'}" x1="${active.pos.x}" y1="${active.pos.y}" x2="${g.x}" y2="${g.y}"></line>`);
      }
      parts.push(`<circle class="field-move-ghost${g.ok ? ' is-ok' : ' is-bad'}" cx="${g.x}" cy="${g.y}" r="0.28"></circle>`);
      parts.push(`<g class="field-move-tip${g.ok ? '' : ' is-bad'}" transform="translate(${Math.max(0.2, Math.min(map.cols - 3.9, g.x + 0.35))} ${Math.min(map.rows - 0.06, g.y + 0.45)})"><rect x="0" y="-0.26" width="3.4" height="0.36" rx="0.08"></rect><text x="0.12" y="-0.02">${g.ok ? `${g.distance.toFixed(2)} м · 1 ОД` : esc(g.reason || 'Нельзя')}</text></g>`);
    }
  }
  if (!parts.length) return '';
  return `<svg class="field-svg" viewBox="0 0 ${map.cols} ${map.rows}" preserveAspectRatio="none" aria-hidden="true">${parts.join('')}</svg>`;
}

export function mapMarksHtml(map) {
  return `<div class="map-chip">${map.terrainLabels.map((t) => `<span>${esc(t)}</span>`).join('')}</div>`;
}

// ─────────────────────────── Хроника ───────────────────────────
export function feedHtml(battle) {
  const items = battle.state.log.slice(-3).reverse();
  if (!items.length) return '<div class="feed-empty">Бой ещё не начался — здесь появятся броски и события.</div>';
  return items.map((entry, i) => {
    const title = entry.title ? `<div class="feed-title">${esc(entry.title)}</div>` : '';
    const text = entry.text ? `<div class="feed-text">${esc(entry.text)}</div>` : '';
    const rolls = entry.rolls?.length ? `<div class="feed-rolls">${rollChipsHtml(entry.rolls, 2)}</div>` : '';
    return `<div class="feed-item tone-${entry.tone || 'neutral'}${i === 0 ? ' feed-item--new' : ''}">
      <div class="feed-item-head"><span class="feed-dot"></span><span class="muted">Р${entry.round}·Ц${entry.cycle}</span></div>
      ${title}${rolls}${text}
    </div>`;
  }).join('');
}

// ─────────────────────────── Лист бойца ───────────────────────────
const STD_SKILLS = SHEET_SKILLS.map((s) => [s.id, s.label]);

function healthPct(cur, max) {
  return Math.max(0, Math.min(100, Math.round((cur / max) * 100)));
}

function weaponState(battle, actor, weapon, out) {
  if (out) return { text: 'Боец вне боя', tone: 'bad', icon: 'lock' };
  if (weapon.broken) return { text: 'Сломано', tone: 'bad', icon: 'alert' };
  if (weapon.dropped) return { text: `Выбито · подобрано ${weapon.recoverProgress || 0}/2`, tone: 'bad', icon: 'alert' };
  if (weapon.embeddedIn) return { text: `Вонзено в ${battle.actor(weapon.embeddedIn)?.name ?? 'цель'} — извлечь`, tone: 'bad', icon: 'alert' };
  if (weapon.grabbedBy) return { text: `Захвачено: ${battle.actor(weapon.grabbedBy)?.name ?? '—'} — вырвать`, tone: 'bad', icon: 'alert' };
  if (weapon.entanglingTarget) return { text: `Опутывает: ${battle.actor(weapon.entanglingTarget)?.name ?? 'противник'} — отпустить`, tone: 'bad', icon: 'alert' };
  if (battle.weaponUnavailable(actor, weapon)) return { text: battle._weaponUnavailableReason(actor, weapon), tone: 'bad', icon: 'alert' };
  if (weapon.kind === 'ranged' && weapon.loaded === false) {
    return { text: `Не заряжено · ${weapon.reloadProgress || 0}/${battle._effectiveReload(weapon)}`, tone: 'warn', icon: 'reload' };
  }
  if (actor.guard?.weaponUid === weapon.uid) {
    const preset = battle.guardOptions(actor.uid).find((g) => g.weaponUid === weapon.uid)?.presets.find((p) => p.id === actor.guard.presetId);
    return { text: `Стойка: ${preset?.label ?? 'прикрытие'}`, tone: 'warn', icon: 'shieldHalf' };
  }
  if (weapon.fallbackUnarmed) return { text: 'Кулаки, локти, колени · Шквал, захват', tone: 'ok', icon: 'check' };
  if (weapon.natural) return { text: 'Природное оружие', tone: 'ok', icon: 'check' };
  if (weapon.kind === 'ranged') return { text: 'Заряжено', tone: 'ok', icon: 'check' };
  return { text: 'Готово к бою', tone: 'ok', icon: 'check' };
}

function weaponHtml(battle, actor, weapon, out) {
  const dmApplies = weapon.kind !== 'ranged' || weapon.ranged?.usesDm;
  const dm = dmApplies && actor.dm.formula !== '0' ? `<small>${esc(actor.dm.label)}</small>` : '';
  const style = battle.styleFor(actor, weapon);
  const state = weaponState(battle, actor, weapon, out);
  const meta = [];
  meta.push(`<span class="tag-rule">${esc(sizeLabel(weapon.size))}</span>`);
  if (weapon.kind === 'ranged' || weapon.ranged) {
    meta.push(`<span class="tag-rule">Дальность ${weapon.ranged.range.join('/')} м</span>`);
    meta.push(`<span class="tag-rule">Заряд: ${battle._effectiveReload(weapon)} хода</span>`);
  } else {
    const reachCat = weapon.reach ?? 0;
    meta.push(`<span class="tag-rule">Досягаемость: ${esc(REACH_CATEGORY_NAMES[reachCat] || '—')} · ${reachRadius(reachCat).toFixed(1)} м</span>`);
  }
  for (const e of weapon.effects || []) meta.push(`<span class="tag-rule tag-rule--blood">${esc(WEAPON_EFFECT_SHORT_LABELS[e] || e)}</span>`);
  for (const p of weapon.properties || []) meta.push(`<span class="tag-rule">${esc(PROPERTY_LABELS[p] || p)}</span>`);
  if (!weapon.natural) meta.push(`<span class="tag-rule">Прочность ${weapon.hp}/${weapon.maxHp} · AP ${weapon.ap}</span>`);
  const guardClass = state.tone === 'ok' ? ' weapon-state--ok' : state.tone === 'warn' ? ' weapon-state--warn' : '';
  const distanceWeapon = weapon.kind === 'ranged' || Boolean(weapon.ranged) || (weapon.properties || []).includes('thrown');
  return `<div class="weapon-card${distanceWeapon ? ' weapon-card--ranged' : ''}${state.tone === 'bad' ? ' is-unavailable' : ''}" data-weapon-uid="${esc(weapon.uid)}" data-weapon-actor="${esc(actor.uid)}" title="${esc(weapon.description || '')}">
    <div class="weapon-top">
      <div><div class="weapon-name">${esc(weapon.name)}</div></div>
      <div class="weapon-dmg" title="Базовый урон оружия${dm ? ' и модификатор урона' : ''}">${esc(weapon.damage)}${dm}</div>
    </div>
    <div class="weapon-meta">${meta.join('')}</div>
    <div class="weapon-state${guardClass}">${icon(state.icon)}${esc(state.text)} <span class="muted" style="margin-left:auto">${esc(style.name)} ${style.value}%</span></div>
  </div>`;
}

function inspectorAlertsHtml(battle, actor) {
  const c = actor.conditions;
  const alerts = [];
  const info = actor.fatigue;
  if (c.dead) {
    alerts.push(`<div class="insp-alert"><span>${icon('skull')}</span><div><strong>Боец погиб</strong>${actor.name} выбыл из схватки. Его тело остаётся на поле.</div></div>`);
  } else if (c.surrendered) {
    alerts.push(`<div class="insp-alert insp-alert--gold"><span>${icon('hand')}</span><div><strong>Сдался</strong>Боец сложил оружие и больше не участвует в бою.</div></div>`);
  } else {
    if (c.incapacitated) {
      const soften = battle.softenWoundInfo(actor.uid);
      let dyingText = '';
      if (c.dying) {
        const unit = c.dying.kind === 'vital' ? `раунд(ов)` : `мин. (${Math.ceil(c.dying.roundsLeft / 12)} мин)`;
        dyingText = `<br>Без помощи погибнет через ${c.dying.kind === 'vital' ? c.dying.roundsLeft : Math.ceil(c.dying.roundsLeft / 12)} ${unit}. Нужна Первая помощь.`;
      } else if (c.stabilized) {
        dyingText = '<br>Состояние стабилизировано Первой помощью; боец остаётся недееспособным.';
      }
      alerts.push(`<div class="insp-alert"><span>${icon('alert')}</span><div><strong>Тяжёлое ранение — недееспособен</strong>Боец не может действовать и не защищается.${dyingText}${soften.enabled ? `<br><button class="btn btn-sm btn-gold" type="button" data-insp-action="soften">${icon('clover')} Смягчить ранение · 1 удача</button>` : ''}</div></div>`);
    }
    if (c.unconscious && !c.incapacitated) {
      alerts.push(`<div class="insp-alert"><span>${icon('eye')}</span><div><strong>Без сознания</strong>Боец не может действовать и защищаться, пока ранение не будет обработано.</div></div>`);
    }
    if (c.bleeding) {
      alerts.push(`<div class="insp-alert"><span>${icon('drop')}</span><div><strong>Кровотечение</strong>В начале каждого раунда — +1 уровень усталости. Остановить кровь можно Первой помощью.</div></div>`);
    }
    if (c.blockAttackTurns > 0) {
      alerts.push(`<div class="insp-alert insp-alert--gold"><span>${icon('sparkle')}</span><div><strong>Оглушение или Натиск</strong>Ещё ${c.blockAttackTurns} ход(ов) нельзя атаковать. Защищаться, двигаться и готовить оружие можно.</div></div>`);
    }
    if (c.blockRangedTurns > 0) {
      alerts.push(`<div class="insp-alert insp-alert--gold"><span>${icon('target')}</span><div><strong>Прижат огнём</strong>Ещё ${c.blockRangedTurns} ход(ов) нельзя стрелять из дистанционного оружия. В ближнем бою и в защите ограничений нет.</div></div>`);
    }
    if (c.noOffenseRound > 0 && c.noOffenseRound === battle.state.round) {
      alerts.push(`<div class="insp-alert insp-alert--gold"><span>${icon('eye')}</span><div><strong>Внезапность</strong>${c.surprised ? 'До наступления своей инициативы боец не может защищаться; первая успешная атака по нему даёт нападающему +1 спецэффект. ' : ''}До конца раунда нельзя совершать наступательные действия; защищаться и двигаться можно. −10 к инициативе уже учтено.</div></div>`);
    }
    if (c.grappledBy) {
      const captor = battle.actor(c.grappledBy);
      alerts.push(`<div class="insp-alert insp-alert--gold"><span>${icon('hand')}</span><div><strong>Захват: ${esc(captor?.name || 'противник')} удерживает вас</strong>Нельзя менять дистанцию и выходить из боя. Руки заняты: двуручное оружие недоступно. Освободиться — действие «Вырваться» (встречный бросок Грубой силы) или эффект «Выскользнуть».</div></div>`);
    } else if (c.grappling) {
      const held = battle.actor(c.grappling);
      alerts.push(`<div class="insp-alert insp-alert--gold"><span>${icon('hand')}</span><div><strong>Вы удерживаете: ${esc(held?.name || 'противник')}</strong>Пока держите, нельзя двигаться и менять дистанцию; захваченный также скован. Отпустить можно бесплатно из меню «Ещё».</div></div>`);
    }
    if (c.entangled) {
      const e = c.entangled;
      const captor = battle.actor(e.by);
      const w = captor?.weapons.find((x) => x.uid === e.weaponUid);
      const leg = /(rLeg|lLeg)$/.test(e.loc || '');
      alerts.push(`<div class="insp-alert insp-alert--gold"><span>${icon('drop')}</span><div><strong>Опутывание: ${esc(e.locName || e.loc)}</strong>${w?.name || 'Оружие'} ${esc(captor?.name || 'противника')} удерживает локацию. ${leg ? 'Нога поймана — движение и смена дистанции невозможны.' : battle._isLimbLoc(e.loc) ? 'Рука не может использовать оружие.' : 'Все проверки навыков на одну ступень сложнее.'} Освободиться — «Вырваться» (встречный бросок Грубой силы).</div></div>`);
    }
    if (c.braced) {
      alerts.push(`<div class="insp-alert insp-alert--gold"><span>${icon('shield')}</span><div><strong>Упор</strong>SIZ считается на 50% больше против Отбрасывания, Толчок отбрасывает вдвое меньше. Упор пропадает после перемещения, смены дистанции или падения.</div></div>`);
    }
    if (c.outmaneuveredBy && c.outmaneuveredRound === battle.state.round) {
      const by = battle.actor(c.outmaneuveredBy);
      alerts.push(`<div class="insp-alert insp-alert--gold"><span>${icon('target')}</span><div><strong>${esc(by?.name || 'Противник')} перехитрил вас</strong>До конца текущего раунда вы не можете атаковать этого противника: союзники или рельеф мешают вам подступиться. Можно выбрать другую цель, переместиться или изменить дистанцию.</div></div>`);
    }
    if (c.scars?.length) {
      alerts.push(`<div class="insp-alert"><span>${icon('alert')}</span><div><strong>Шрамы</strong>${c.scars.map((s) => `${esc(s.locName || s.loc || '—')}${s.by ? ` — ${esc(s.by)}` : ''}`).join('; ')}. Остаются навсегда.</div></div>`);
    }
    if (c.blindedTurns > 0) {
      alerts.push(`<div class="insp-alert insp-alert--gold"><span>${icon('eye')}</span><div><strong>Ослепление</strong>Ещё ${c.blindedTurns} ход(ов) проверки атаки и защиты — «Геркулесово» (лук — «Безнадёжно»).</div></div>`);
    }
    if ((c.rootedTurns ?? 0) > 0) {
      alerts.push(`<div class="insp-alert insp-alert--gold"><span>${icon('sparkle')}</span><div><strong>Удерживается на месте</strong>Ещё ${c.rootedTurns} ход(ов) нельзя перемещаться и менять дистанцию: дух или магия держат вас.</div></div>`);
    }
    if (c.crouching) {
      alerts.push(`<div class="insp-alert insp-alert--gold"><span>${icon('shieldHalf')}</span><div><strong>Боец присел</strong>Пока действует пассивный блок щитом, он прикрывает вдвое больше локаций. Движение или смена дистанции снимают приседание.</div></div>`);
    }
    if (c.inCover) {
      alerts.push(`<div class="insp-alert insp-alert--gold"><span>${icon('shield')}</span><div><strong>В укрытии</strong>Стрелки по ту сторону препятствия считают вас в полном укрытии (−1 ступень к атаке, укрытие поглощает до 8 урона). Атака из укрытия или движение его снимают.</div></div>`);
    }
    if (c.mounted && actor.mount) {
      alerts.push(`<div class="insp-alert insp-alert--gold"><span>${icon('paw')}</span><div><strong>Верхом: ${esc(actor.mount.name)}</strong>Скорость ${actor.mount.move} м; атаки по пешим — локация d10+10. Боевой стиль без черты «Конный бой»/«Копейщик на звере» ограничен Верховой ездой (${actor.riding}%). При Отбрасывании успешная Верховая езда прибавляет SIZ скакуна.</div></div>`);
    }
    if (c.casting) {
      const cast = c.casting;
      alerts.push(`<div class="insp-alert insp-alert--gold"><span>${icon('sparkle')}</span><div><strong>Готовит заклинание: ${esc(ALL_SPELLS[cast.spellId]?.name ?? cast.spellId)}</strong>Осталось ходов: ${cast.turnsLeft}. В свой ход — «Ещё → Продолжить каст» (1 ОД за ход); ранение или движение прервут сотворение без траты MP.</div></div>`);
    }
    if (c.counters?.length) {
      alerts.push(`<div class="insp-alert insp-alert--gold"><span>${icon('target')}</span><div><strong>Заготовленные контрприёмы</strong>${c.counters.map((x) => `против «${esc(x.effectName ?? x.effectId)}» — ${x.move === 'disarm' ? 'выбить оружие' : 'опрокинуть атакующего'}`).join('; ')}. Сработают автоматически, когда противник применит предугаданный эффект.</div></div>`);
    }
    const imp = battle._impalePenalty(actor);
    if (imp.grade < 0 && imp.weapon) {
      alerts.push(`<div class="insp-alert"><span>${icon('alert')}</span><div><strong>Вонзённое оружие: ${esc(imp.weapon.name)}</strong>Все проверки навыков — «${esc(gradeLabel(imp.grade))}». Оружие можно извлечь только в ближнем бою с жертвой действием «Приготовить оружие» (встречный бросок Грубой силы, если жертва сопротивляется).</div></div>`);
    }
    const magicEffs = actor.magic?.effects || [];
    if (magicEffs.length) {
      const names = magicEffs.map((e) => `${esc(e.name)}${e.targetId !== actor.uid ? ` → ${esc(battle.actor(e.targetId)?.name ?? '')}` : ''}${e.sourceId !== actor.uid ? ` (${esc(battle.actor(e.sourceId)?.name ?? 'источник')})` : ''}`).join('; ');
      alerts.push(`<div class="insp-alert insp-alert--gold"><span>${icon('sparkle')}</span><div><strong>Активная магия</strong>${names}. Снять свою магию можно свободным действием в меню «Ещё → Магия».</div></div>`);
    }
    if (c.prone && !c.incapacitated) {
      alerts.push(`<div class="insp-alert insp-alert--gold"><span>${icon('move')}</span><div><strong>Боец лежит ничком</strong>Нужно встать (1 ОД). В соприкосновении с врагом — встречный бросок Атлетики или Грубой силы против его Грубой силы. Бой лёжа: «Очень трудно».</div></div>`);
    }
    if (!isOut(actor) && actor.ap.current === 0 && actor.luck > 0 && !battle.state.finished) {
      alerts.push(`<div class="insp-alert insp-alert--gold"><span>${icon('clover')}</span><div><strong>Отчаянное усилие</strong>ОД исчерпаны. Потратьте 1 Очко удачи, чтобы получить +1 ОД для последней реакции.<br><button class="btn btn-sm btn-gold" type="button" data-insp-action="luckAp">Потратить удачу · +1 ОД</button></div></div>`);
    }
  }
  return alerts.join('');
}

export function inspectorHtml(battle, ui) {
  const actor = battle.actor(ui.selectedId) || battle.getActive() || battle.state.actors[0];
  if (!actor) return '';
  const ctrl = controllerById(actor.controller);
  const side = sideById(actor.side);
  const c = actor.conditions;
  const out = isOut(actor);
  const badges = [side.name, actor.kind === 'creature' ? 'Существо' : 'Человек'];
  if (out) badges.push(c.dead ? 'Погиб' : c.surrendered ? 'Сдался' : 'Выведен из боя');
  const sideStyle = SIDE_VAR(actor.side);
  const f = fatigueInfo(actor.fatigue);
  const fpips = Array.from({ length: 7 }, (_, i) => `<span class="fatigue-pip${i <= actor.fatigue ? ' is-on' : ''}${i >= 6 ? ' is-danger' : ''}"></span>`).join('');
  const fEffects = [];
  if (f.grade < 0) fEffects.push(`проверки — «${gradeLabel(f.grade)}»`);
  if (f.init) fEffects.push(`инициатива ${f.init}`);
  if (f.ap) fEffects.push(`ОД ${f.ap}`);
  if (f.move.flat || f.move.mult !== undefined) fEffects.push(`движение ${walkSpeed(actor)} м`);
  const fHint = actor.fatigue === 0 ? 'Штрафов от усталости нет.' : (fEffects.length ? `Сейчас: ${fEffects.join(' · ')}.` : 'Движение и проверки без штрафа.');
  const stats = `<div class="stats-strip">
    <div class="stat-tile stat-tile--ap${actor.ap.current === 0 ? ' stat-tile--low' : ''}" title="Очки действий: потратьте их на атаки, защиту и манёвры"><small>Очки действий</small><strong>${actor.ap.current}<span class="stat-sub">/${actor.ap.max}</span></strong></div>
    <div class="stat-tile" title="Очки удачи: отчаянное усилие или смягчение тяжёлого ранения"><small>Удача</small><strong>${actor.luck}<span class="stat-sub">/${actor.luckMax}</span></strong></div>
    <div class="stat-tile" title="Инициатива: d10 + бонус"><small>Инициатива</small><strong>${actor.initiative}</strong></div>
    <div class="stat-tile" title="Скорость ходьбы за раунд"><small>Скорость</small><strong>${walkSpeed(actor)}<span class="stat-sub">м</span></strong></div>
  </div>`;

  const locRows = actor.locations.map((loc) => {
    const hp = actor.hp[loc.key] ?? 0;
    const max = loc.maxHp;
    const lvl = woundLevel(hp, max);
    const armor = actor.armor[loc.key] || { ap: 0, maxAp: 0 };
    const disabled = Boolean(c.disabledLimbs?.[loc.key]) || (c.stunnedLimbs?.[loc.key] || 0) > 0;
    const cls = ['loc-row'];
    if (lvl === 'serious') cls.push('is-serious');
    else if (lvl === 'heavy') cls.push('is-heavy');
    else if (hp < max) cls.push('is-wounded');
    if (disabled) cls.push('is-disabled');
    const stunN = c.stunnedLimbs?.[loc.key];
    const locTitle = disabled ? `Конечность не действует${stunN ? ` (оглушена ещё ${stunN} ход(ов))` : ''}` : (c.blockAttackTurns > 0 ? `Оглушение локации: атаковать нельзя ещё ${c.blockAttackTurns} ход(ов)` : loc.name);
    return `<div class="${cls.join(' ')}" title="${esc(locTitle)}">
      <span class="loc-name">${esc(loc.name)}</span>
      <span class="loc-bar"><i style="width:${healthPct(hp, max)}%"></i></span>
      <span class="loc-num${hp < 0 ? ' is-negative' : ''}">${hp}/${max}</span>
      <span class="loc-ap${armor.ap === 0 ? ' is-zero' : ''}${armor.ap < armor.maxAp ? ' is-broken' : ''}" title="Очки брони (AP): ${armor.ap}${armor.maxAp > armor.ap ? ` из ${armor.maxAp}` : ''}${armor.natural ? ' · природная защита' : ''}">AP ${armor.ap}</span>
    </div>`;
  }).join('');

  const weapons = actor.weapons.map((w) => weaponHtml(battle, actor, w, out)).join('');
  const chars = [['STR', actor.stats.str, 'Сила'], ['CON', actor.stats.con, 'Телосложение'], ['SIZ', actor.stats.siz, 'Размер'], ['DEX', actor.stats.dex, 'Ловкость'], ['INT', actor.stats.int, 'Интеллект / Инстинкт'], ['POW', actor.stats.pow, 'Воля'], ['CHA', actor.stats.cha, 'Харизма']]
    .map(([abbr, val, label]) => `<div class="char-cell" title="${esc(label)}"><small>${abbr}</small><strong>${val}</strong></div>`).join('');
  const encName = actor.encumbrance === 'burdened' ? 'Обременён' : actor.encumbrance === 'overloaded' ? 'Перегружен' : '';
  const derived = `<div class="derived-line"><span>Мод. урона <b>${esc(actor.dm.label)}</b></span><span>Бонус иниц. <b>${actor.initiativeBonus}</b></span><span>Броня <b>−${actor.armorPenalty}</b> к иниц.</span><span>Нагрузка <b>${Number.isInteger(actor.loadEnc) ? actor.loadEnc : actor.loadEnc.toFixed(1).replace('.', ',')}</b> / ${actor.stats.str * 2}${encName ? ` · <b>${encName}</b>` : ''}</span></div>`;

  const stylesHtml = actor.styles.map((s) => `<div class="skill-row is-style"><span>${esc(s.name)}${s.trait ? ` <span class="muted">· ${esc(s.trait)}</span>` : ''}</span><b>${s.value}%</b></div>`).join('');
  const skillsHtml = STD_SKILLS.map(([id, label]) => `<div class="skill-row"><span>${label}</span><b>${actor.skills[id] ?? 0}%</b></div>`).join('');
  const m = actor.magic;
  let magicCard = '';
  if (m) {
    const knownSpells = SPELL_SCHOOLS.flatMap((school) => (m.spells?.[school.id] || []).map((id) => ({ school: school.id, spell: getSpell(school.id, id) }))).filter((x) => x.spell);
    const knownSpirits = (m.spells?.spirits || []).map((id) => getSpirit(id)).filter(Boolean);
    const effRows = (m.effects || []).map((e) => `<div class="skill-row"><span>${icon('sparkle')} ${esc(e.name)}${e.targetId !== actor.uid ? ` → ${esc(battle.actor(e.targetId)?.name ?? '')}` : ''}</span><b>${esc(battle.actor(e.sourceId)?.name ?? '—')}</b></div>`).join('');
    if (knownSpells.length || knownSpirits.length || effRows || Object.values(m.skills || {}).some((v) => v > 0)) {
      const rank = THEISM_RANKS.find((r) => r.id === m.theismRank);
      magicCard = `<div class="sheet-card">
        <div class="sheet-card-head"><div class="sheet-card-title">${icon('sparkle')}Магия</div><span class="sheet-card-note">MP ${actor.mp?.current ?? 0}/${actor.mp?.max ?? 0}${rank && m.theismRank !== 'lay' ? ` · резерв ${m.devotionReserve?.current ?? 0}/${m.devotionReserve?.max ?? 0} (${esc(rank.name)})` : ''}</span></div>
        ${effRows}
        ${knownSpells.length ? `<div class="magic-known"><small>Заклинания:</small> ${knownSpells.map((x) => `<span class="chip chip--sm">${esc(x.spell.name)}</span>`).join(' ')}</div>` : ''}
        ${knownSpirits.length ? `<div class="magic-known"><small>Связанные духи:</small> ${knownSpirits.map((s) => `<span class="chip chip--sm${s.hostile ? ' chip--blood' : ''}" title="${esc(s.desc)}">${esc(s.name)} · POW ${s.pow}</span>`).join(' ')}</div>` : ''}
      </div>`;
    }
  }
  const active = battle.state.activeActor === actor.uid;
  const heroChips = `<span class="chip" style="border-color:color-mix(in srgb, ${sideStyle} 58%, transparent);color:#e8e0d1">${icon('shield')}${esc(side.name)}</span>${actor.role ? `<span class="chip">${esc(actor.role)}</span>` : ''}${active ? `<span class="chip chip--gold">${icon('crown')}Ходит сейчас</span>` : ''}`;

  return `<div class="insp" style="--accent:${actor.accent};--sidec:${sideStyle}">
    <div class="insp-hero">
      <div class="insp-portrait"><img src="${actor.art}" alt="${esc(actor.name)}" draggable="false"><span class="insp-side-mark">${icon(actor.kind === 'creature' ? 'paw' : 'helmet')}</span></div>
      <div class="insp-hero-copy">
        <div class="insp-side-label">${heroChips}</div>
        <div class="insp-name" title="${esc(actor.fullName || actor.name)}">${esc(actor.name)}</div>
        <div class="insp-epithet">${esc(actor.epithet || actor.role || '')}</div>
        <div class="insp-owner">${icon('user')}Управляет: ${esc(actor.controllerName || ctrl.name)}</div>
      </div>
    </div>
    <div class="insp-alerts">${inspectorAlertsHtml(battle, actor)}</div>
    ${stats}
    <div class="sheet-card">
      <div class="sheet-card-head"><div class="sheet-card-title">${icon('sparkle')}Усталость</div><span class="sheet-card-legend muted" style="font-size:9.5px">${icon('clock')} ${esc(f.name)}</span></div>
      <div class="fatigue-row"><div class="fatigue-pips">${fpips}</div></div>
      <div class="fatigue-hint">${esc(fHint)}</div>
    </div>
    <div class="sheet-card">
      <div class="sheet-card-head"><div class="sheet-card-title">${icon('heart')}Локации и броня</div><span class="sheet-card-note">ОЗ · AP</span></div>
      <div class="loc-list">${locRows}</div>
    </div>
    <div class="sheet-card">
      <div class="sheet-card-head"><div class="sheet-card-title">${icon('sword')}Оружие и атаки</div><span class="sheet-card-note">${actor.weapons.length} в снаряжении</span></div>
      <div class="weapon-list">${weapons}</div>
    </div>
    <div class="sheet-card">
      <div class="sheet-card-head"><div class="sheet-card-title">${icon('user')}Характеристики</div><span class="sheet-card-note">${actor.kind === 'creature' ? 'INS заменяет INT' : '7 характеристик'}</span></div>
      <div class="char-grid">${chars}</div>
      ${derived}
    </div>
    <div class="sheet-card">
      <div class="sheet-card-head"><div class="sheet-card-title">${icon('d20')}Навыки</div><span class="sheet-card-note">d100</span></div>
      <div class="skills-grid">${stylesHtml}${skillsHtml}</div>
    </div>
    ${magicCard}
    <div class="sheet-card">
      <div class="blurb">${esc(actor.blurb || '')}</div>
    </div>
  </div>`;
}
