/**
 * Потерянный урон, свойство «Zzap» и кнопки состояний (wfrp4e 10.2.1).
 *
 * applyDamage читает здоровье в начале расчёта, а в конце записывает готовый итог и не ждёт
 * записи. Всё, что изменило здоровье за это время, затиралось: второй урон подряд, удар или
 * лечение, пока открыто окно проверки от эффекта оружия. По той же причине кровотечение
 * видело прежнее здоровье и лишало сознания на раунд позже.
 *
 * Расчёт системы не трогаем. Перехватываем только его последнюю запись: вычитаем урон из
 * здоровья, которое есть сейчас, пишем по очереди и отдаём результат после записи. Запись
 * узнаём по значению: здоровье на входе минус урон из хука wfrp4e:applyDamage. Лечение и
 * прочие modifyWounds идут через ту же очередь.
 *
 * «Zzap» снимает 1 КБ и весь металл, но система обнуляла счёт на каждом слое брони, и от
 * металла учитывался только последний. Добавляем пропущенные слои перед скриптами
 * computeTakeDamageModifiers: броня уже разобрана, а урон ещё не посчитан.
 *
 * Кнопка состояния искала бойца только в текущем бою и после его конца падала с ошибкой.
 * Ищем во всех боях, а в сообщении храним актёра на случай, если боя уже нет.
 */
(() => {
const MODULE = "wfrp4e-homerules";
const WOUNDS = "system.status.wounds.value";
const ACTOR = "conditionActor";
const WRITE_WAIT = 3000;

const hits = new WeakMap(); // актёр → незаконченные нанесения урона
const writes = new WeakMap(); // актёр → последняя запись здоровья

const atMost = promise => {
  let timer;
  const limit = new Promise(resolve => { timer = setTimeout(resolve, WRITE_WAIT); });
  return Promise.race([promise, limit]).finally(() => clearTimeout(timer));
};

/* ---------- Урон ---------- */

Hooks.on("wfrp4e:applyDamage", args => {
  const hit = hits.get(args.actor)?.find(h => !h.args && h.opposedTest === args.opposedTest);
  if (hit) hit.args = args;
});

const left = (wounds, args) => Math.max(0, wounds - args.totalWoundLoss);

function fixDamage(proto) {
  const { update, applyDamage } = proto;

  // Скрипт перед записью может сам наносить урон, поэтому предыдущую запись ждём не вечно.
  const write = (actor, change) => {
    const job = atMost(writes.get(actor)).then(() => update.call(actor, { [WOUNDS]: change(actor.status.wounds.value) }));
    writes.set(actor, job.catch(() => {}));
    return job;
  };

  proto.update = function (data, ...rest) {
    const only = !rest.length && data && Object.keys(data).length === 1;
    const hit = only && hits.get(this)?.find(h => h.args && !h.write && left(h.base, h.args) === data[WOUNDS]);
    if (!hit) return update.call(this, data, ...rest);
    return hit.write = write(this, wounds => {
      hit.lateCritical = left(hit.base, hit.args) > 0 && left(wounds, hit.args) === 0;
      hit.excess = hit.args.totalWoundLoss - wounds;
      return left(wounds, hit.args);
    });
  };

  proto.modifyWounds = function (value) {
    return write(this, wounds => wounds + value);
  };

  proto.applyDamage = async function (damage, options = {}) {
    // Место удара система бросает до чтения здоровья: бросаем сами, чтобы запомнить то же число.
    if (options.loc === "roll" && damage) options = { ...options, loc: (await game.wfrp4e.tables.rollTable("hitloc", { hideDSN: true })).result };
    const hit = { base: this.status.wounds.value, opposedTest: options.opposedTest };
    const list = hits.get(this) ?? [];
    hits.set(this, list);
    list.push(hit);
    let message;
    try {
      message = await applyDamage.call(this, damage, options);
      await hit.write;
    }
    catch (e) {
      if (!hit.write) throw e;
      console.error(`${MODULE} | здоровье «${this.name}» не записано:`, e);
    }
    finally {
      list.splice(list.indexOf(hit), 1);
    }
    if (!hit.lateCritical) return message;
    const link = criticalLink(this, hit);
    if (typeof message === "string") return `${message}<br>${link}`;
    await ChatMessage.create({ content: link, speaker: { alias: this.name } });
    return message;
  };
}

/** Здоровье кончилось из-за другого удара, пришедшего во время расчёта: система ссылку на травму не дала. */
function criticalLink(actor, { args, excess }) {
  const { modifier, table } = actor.system.computeCriticalAt(args.loc, { modifier: args.critModifier, excessWounds: excess });
  return `<a data-action="clickTable" class="action-link critical-roll" data-modifier="${modifier}" data-table="${table}"><i class="fas fa-list"></i> ${game.i18n.localize("Critical")} ${modifier < 0 ? "" : "+"}${modifier}</a>`;
}

/* ---------- «Zzap» ---------- */

function countZzapLayers({ weaponProperties, opposedTest, AP, modifiers }) {
  const qualities = weaponProperties?.qualities;
  if (!qualities?.zzap || !AP?.layers) return;
  const { roll, critical } = opposedTest?.attackerTest.result ?? {};
  // Слабые места и неполную броню система уже сняла отдельной строкой.
  const counted = layer => (critical && qualities.impale && layer.weakpoints) || ((critical || roll % 2 === 0) && layer.partial);
  const values = AP.layers.map(layer => (layer.metal && !counted(layer) ? layer.value : 0));
  const last = values.pop();
  const missed = values.reduce((sum, value) => sum + value, 0);
  const line = ignored => game.i18n.format("BREAKDOWN.Zzap", { ignored });
  const index = modifiers.ap.details.indexOf(line(1 + last));
  if (!missed || index < 0) return; // нечего добавлять или система уже считает верно
  modifiers.ap.ignored += missed;
  modifiers.ap.details[index] = line(1 + last + missed);
}

function fixZzap(proto) {
  const { runScripts } = proto;
  proto.runScripts = function (trigger, args, ...rest) {
    if (trigger === "computeTakeDamageModifiers") countZzapLayers(args);
    return runScripts.call(this, trigger, args, ...rest);
  };
}

/* ---------- Кнопки состояний ---------- */

const findCombatant = id => game.combats.find(combat => combat.combatants.has(id))?.combatants.get(id);

Hooks.on("preCreateChatMessage", message => {
  const id = message.content?.match(/data-action="conditionScript" data-combatant-id="(\w+)"/)?.[1];
  const actor = id && findCombatant(id)?.actor;
  if (actor) message.updateSource({ [`flags.${MODULE}.${ACTOR}`]: actor.uuid });
});

const running = new Set();

async function applyCondition(ev, target) {
  if (running.has(this.id)) return; // второе нажатие, пока первое не закончилось
  running.add(this.id);
  try {
    const actor = findCombatant(target.dataset.combatantId)?.actor ?? await fromUuid(this.getFlag(MODULE, ACTOR));
    const effect = actor?.isOwner && actor.hasCondition(target.dataset.condId);
    if (!effect) return ui.notifications.error(game.i18n.localize("CONDITION.ApplyError"));
    const result = await effect.scripts[0].execute({ suppressMessage: true });
    if (game.user.isGM) await this.update(result);
    else await SocketHandlers.call("updateMessage", { id: this.id, updateData: result }, "GM");
  }
  finally {
    running.delete(this.id);
  }
}

Hooks.once("ready", () => {
  const actor = CONFIG.Actor.documentClass.prototype;
  if (actor.applyDamage && actor.modifyWounds) fixDamage(actor);
  else console.warn(MODULE + " | нанесение урона в системе не найдено, потеря урона не исправлена");
  fixZzap(actor);
  const message = CONFIG.ChatMessage.documentClass;
  if (message._onConditionScript) message._onConditionScript = applyCondition;
  else console.warn(MODULE + " | обработчик кнопок состояний не найден, кнопки после боя не исправлены");
});
})();
