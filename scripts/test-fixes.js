/**
 * Заплатки проверок wfrp4e 10.2.1: пересчёт уже брошенной проверки.
 *
 * 1. Продолжительная проверка. +1 УУ за удачу, переброс и правка броска прибавляли
 *    результат к накопленному ещё раз: +3, затем +4 давали 7. Помним, сколько проверка
 *    внесла, и перед повторным зачётом возвращаем это назад.
 *
 * 2. Развеивание. Система вычитала УУ развеивания из бонуса заклинателя навсегда,
 *    поэтому переброс развеивания складывался с прежним, а после +1 УУ заклинателя
 *    вычитание пропадало. Держим УУ развеивания отдельно (`homeruleDispel`) и вычитаем
 *    при каждом расчёте один раз. +1 УУ за удачу у развеивающего тоже доходит до
 *    заклинания, а переброшенное заклинание получает развеивание на новую карточку.
 *
 * 3. Ингредиент. Пересчёт заклинания тратил ещё один, а если тот был последним, снимал
 *    защиту от неудачного колдовства.
 */
(() => {
const MODULE = "wfrp4e-homerules";
const PALM_TAG = "homerulesPalmDispel"; // Длань Воланса, homerules.js

const isNumber = value => value !== null && value !== "" && Number.isFinite(Number(value));
const dataOf = message => message?.type === "test" ? message._source.system.testData : undefined;
const nextOf = id => game.messages.contents.findLast(message => dataOf(message)?.context?.previousMessage === id);

/** Последний переброс проверки или сама карточка. */
function latest(message) {
  for (let next = message; next; next = nextOf(message.id)) message = next;
  return message;
}

function patchExtended(proto) {
  const original = proto.handleExtendedTest;
  proto.handleExtendedTest = async function (...args) {
    const uuid = this.options.extended;
    const item = fromUuidSync(uuid);
    if (!item) return original.apply(this, args);
    const given = this.context.homeruleExtended;
    if (given?.uuid === uuid && given.change) {
      const before = item.system.SL.current - given.change;
      await item.update({ "system.SL.current": item.system.negativePossible.value ? before : Math.max(0, before) });
    }
    const start = item.system.SL.current;
    const result = await original.apply(this, args);
    // Завершённая проверка могла сброситься или удалиться: считаем по тому, что осталось.
    this.context.homeruleExtended = { uuid, change: (fromUuidSync(uuid)?.system.SL.current ?? start) - start };
    return result;
  };
}

function patchCast(proto) {
  const { computeResult, postTest, addSL, edit } = proto;
  const ingredient = Object.getOwnPropertyDescriptor(proto, "hasIngredient").get;

  proto.updateDispel = function (dispelTest) {
    const last = latest(this.message);
    if (last && last.id !== this.context.messageId) return last.system.test.updateDispel(dispelTest);
    this.context.homeruleDispel = parseInt(dispelTest.result.SL) || 0;
    this.preData.dispel = { ...dispelTest.result };
    this.preData.roll = Math.trunc(this.result.roll);
    return this.roll();
  };

  proto.computeResult = async function (...args) {
    const dispel = this.context.homeruleDispel;
    if (dispel === undefined) return computeResult.apply(this, args);
    const { preData, context } = this;
    const field = isNumber(preData.SL) ? "SL" : "slBonus";
    const unopposed = context.unopposed;
    preData[field] = Number(preData[field] || 0) - dispel;
    context.dispelComputed = true;
    // Бросок 01–05 даёт заклинателю не меньше +1, но до вычитания, а не после него.
    context.unopposed = true;
    try {
      return await computeResult.apply(this, args);
    }
    finally {
      preData[field] += dispel;
      preData.dispel = { ...preData.dispel, SL: dispel }; // система сменила знак на месте
      context.unopposed = unopposed;
    }
  };

  // Обе правки отталкиваются от УУ на карточке, где развеивание уже вычтено.
  proto.addSL = function (SL) {
    return addSL.call(this, SL + (this.context.homeruleDispel ?? 0));
  };
  proto.edit = function (data) {
    const dispel = this.context.homeruleDispel;
    return edit.call(this, dispel && isNumber(data.SL) ? { ...data, SL: Number(data.SL) + dispel } : data);
  };

  proto.postTest = async function (...args) {
    const { context } = this;
    const edited = context.edited;
    if (context.messageId) context.edited = true; // карточка уже есть: ингредиент потрачен
    else context.homeruleIngredient ||= this.hasIngredient;
    try {
      return await postTest.apply(this, args);
    }
    finally {
      context.edited = edited;
    }
  };
  Object.defineProperty(proto, "hasIngredient", {
    configurable: true,
    get() { return ingredient.call(this) || Boolean(this.context.homeruleIngredient && this.item.ingredient); }
  });
}

Hooks.once("ready", () => {
  const { TestWFRP, CastTest } = game.wfrp4e?.rolls ?? {};
  for (const [patch, proto] of [[patchExtended, TestWFRP?.prototype], [patchCast, CastTest?.prototype]]) {
    try {
      if (proto) patch(proto);
    }
    catch (e) {
      console.error(MODULE + " | заплатка проверок не встала:", e);
    }
  }
});

/** Система передаёт развеивание заклинанию, только когда карточка появляется. */
Hooks.on("updateChatMessage", message => {
  const data = dataOf(message);
  const castId = data?.context?.dispel ?? data?.preData?.options?.[PALM_TAG];
  if (!castId || nextOf(message.id)) return;
  const cast = latest(game.messages.get(castId));
  const applied = dataOf(cast)?.context?.homeruleDispel;
  if (applied === undefined || applied === (parseInt(data.result.SL) || 0)) return;
  if (game.user.id === warhammer.utility.getActiveDocumentOwner(cast)?.id) cast.system.test.updateDispel(message.system.test);
});
})();
