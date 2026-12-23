/**
 * Повтор эффектов при возврате раунда (warhammer-lib 3.5.2).
 *
 * Библиотека отмечает раунд, для которого уже сработали эффекты его начала и конца, но
 * сверяет отметку условием `!tracker.endRound < combat.round`, а оно со второго раунда
 * истинно всегда. Ведущий возвращал раунд назад, шёл вперёд, и состояния, болезни и
 * проверки в конце раунда срабатывали заново.
 *
 * При шаге назад записываем в бой самый дальний раунд. Пока бой идёт вперёд до него,
 * обработчик библиотеки получает обновление без номера раунда: начало и конец раунда
 * он пропускает, а ходы считает как прежде. Запись лежит в бою и переживает F5.
 * Пишет её только ведущий: игроку сервер разрешает менять лишь ход и раунд, и лишнее
 * поле сорвало бы ему «Закончить ход».
 *
 * Ходы библиотека сверяет верно, но помнит их только до F5. Каждый клиент ведёт полный
 * учёт сам, поэтому копию кладём в localStorage браузера и возвращаем при загрузке.
 *
 * Кнопки состояний в конце раунда (кровотечение, огонь, яд) система выводит после всех
 * эффектов бойцов и одним проходом. Незакрытое окно проверки («Ошеломлён»), ошибка в чужом
 * эффекте или боец без актёра оставляли без кнопок остальных. Поэтому её обработчик
 * вызываем сами: не дольше секунды ждём эффекты и берём каждого бойца отдельно. Показанные
 * состояния записываем в бой: после возврата раунда кнопки получат только новые.
 *
 * Сами эффекты хода и раунда библиотека запускает по очереди и ждёт каждый до конца, так
 * что незакрытое окно у одного бойца задерживало регенерацию у следующих, а ошибка обрывала
 * очередь. Ждём каждый эффект не дольше секунды; сам он не отменяется и закончит, когда
 * окно подтвердят.
 */
(() => {
const MODULE = "wfrp4e-homerules";
const PASSED = "passedRound";
const SHOWN = "shownConditions";
const EFFECTS_WAIT = 1000;

const passedRound = combat => combat.getFlag(MODULE, PASSED) ?? 0;

Hooks.on("preUpdateCombat", (combat, changes, options) => {
  if (!game.user.isGM || !Number.isInteger(changes.round)) return;
  const passed = passedRound(combat);
  let next = passed;
  if (options.direction === -1) next = Math.max(passed, combat.round);
  else if (!options.direction) next = 0; // бой начат заново
  if (next !== passed) foundry.utils.setProperty(changes, `flags.${MODULE}.${PASSED}`, next);
  if (!options.direction && combat.getFlag(MODULE, SHOWN)?.length) foundry.utils.setProperty(changes, `flags.${MODULE}.${SHOWN}`, []);
});

/* ---------- Очередь эффектов ---------- */

const QUEUED = ["endTurn", "startTurn", "endRound", "startRound"];

const atMost = promise => {
  let timer;
  const limit = new Promise(resolve => { timer = setTimeout(resolve, EFFECTS_WAIT); });
  return Promise.race([promise, limit]).finally(() => clearTimeout(timer));
};

function limitEffectWaiting() {
  const proto = CONFIG.Actor.documentClass.prototype;
  const original = proto.runScripts;
  proto.runScripts = function (trigger, ...args) {
    if (!QUEUED.includes(trigger)) return original.call(this, trigger, ...args);
    const report = e => console.error(`${MODULE} | эффект «${trigger}» у «${this.name}» завершился ошибкой:`, e);
    try {
      return original.call(this, trigger, ...args).map(effect => atMost(Promise.resolve(effect).catch(report)));
    }
    catch (e) {
      report(e);
      return [];
    }
  };
}

/* ---------- Состояния в конце раунда ---------- */

const endsWithRound = effect => effect.system?.condition?.trigger === "endRound" || ["blinded", "deafened"].includes(effect.conditionId);

/** Забрать обработчик системы из очереди библиотеки, чтобы вызывать его самим. */
function takeConditionCheck() {
  const queue = typeof CombatHelpers === "undefined" ? [] : CombatHelpers.endRound;
  const index = queue.findIndex(fn => fn.name === "checkEndRoundConditions");
  if (index >= 0) return queue.splice(index, 1)[0];
  console.warn(MODULE + " | обработчик состояний системы не найден, кнопки в конце раунда не исправлены");
}

async function showConditions(check, combat, round) {
  const before = combat.getFlag(MODULE, SHOWN) ?? [];
  const shown = new Set(before);
  for (const turn of [...combat.turns]) {
    const actor = turn.actor;
    if (!actor) continue;
    const mark = effect => `${round}:${turn.id}.${effect.id}`;
    try {
      const fresh = actor.effects.contents.filter(e => endsWithRound(e) && !shown.has(mark(e)));
      if (!fresh.length) continue;
      const view = {
        id: turn.id,
        token: turn.token ?? { name: turn.name },
        actor: { effects: { contents: fresh }, token: actor.token, prototypeToken: actor.prototypeToken, removeCondition: id => actor.removeCondition(id) }
      };
      fresh.forEach(e => shown.add(mark(e)));
      await check({ round, turns: [view] });
    }
    catch (e) {
      console.error(`${MODULE} | состояния бойца «${turn.name}» не обработаны:`, e);
    }
  }
  if (shown.size > before.length && game.combats.has(combat.id)) await combat.setFlag(MODULE, SHOWN, [...shown]);
}

/* ---------- Память о ходах ---------- */

const storageKey = () => `${MODULE}.turns.${game.world.id}`;
const trackers = () => typeof CombatHelpers === "undefined" ? undefined : CombatHelpers.trackers;

function saveTurns() {
  try {
    const known = Object.entries(trackers() ?? {}).filter(([id]) => game.combats.has(id));
    localStorage.setItem(storageKey(), JSON.stringify(Object.fromEntries(known)));
  }
  catch (e) {
    console.error(MODULE + " | память о ходах не записана:", e);
  }
}

function restoreTurns() {
  try {
    const live = trackers();
    const saved = JSON.parse(localStorage.getItem(storageKey())) ?? {};
    if (!live) return;
    for (const [id, tracker] of Object.entries(saved)) {
      const combat = game.combats.get(id);
      if (!combat || live[id]) continue;
      // Отметка из будущего: пока страница была закрыта, бой начали заново.
      const reached = Math.max(combat.round, passedRound(combat));
      const marks = [...Object.values(tracker.startTurn), ...Object.values(tracker.endTurn)];
      if (marks.every(round => round <= reached)) live[id] = tracker;
    }
  }
  catch (e) {
    console.error(MODULE + " | память о ходах не прочитана:", e);
  }
}

Hooks.once("ready", () => {
  const entry = Hooks.events.updateCombat?.find(({ fn }) => fn.name === "bound updateCombat");
  if (!entry) return console.warn(MODULE + " | обработчик раундов библиотеки не найден, повтор эффектов не исправлен");
  const original = entry.fn;
  restoreTurns();
  limitEffectWaiting();
  const check = takeConditionCheck();
  let queue = Promise.resolve();
  entry.fn = (combat, update, options, ...rest) => {
    const repeat = options.direction === 1 && update.round <= passedRound(combat);
    const effects = Promise.resolve(original(combat, repeat ? { ...update, round: 0 } : update, options, ...rest)).finally(saveTurns);
    if (check && options.direction === 1 && update.round && game.users.activeGM?.isSelf) {
      const round = combat.round;
      const ready = atMost(effects.catch(() => {}));
      queue = queue.then(() => ready).then(() => showConditions(check, combat, round))
        .catch(e => console.error(MODULE + " | состояния в конце раунда не обработаны:", e));
    }
    return effects;
  };
});
})();
