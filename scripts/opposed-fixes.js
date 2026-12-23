/**
 * Танцы с мечом и урон из меню чата.
 *
 * 1. Танец с мечом (модуль wfrp4e-helf) запоминает первую проверку, поэтому переброс и
 *    +1 УУ за удачу ничего не меняли. Выдаём новую карточку его же кодом, но с новой
 *    проверкой, а старую гасим, чтобы с неё не наложили прежний эффект.
 *
 * 2. Пункты «применить урон» в меню чата зовут OpposedHandler.updateOpposedMessage,
 *    которого в wfrp4e 10.2.1 нет: здоровье уходило, а карточка молчала.
 */
(() => {
const MODULE = "wfrp4e-homerules";
const DANCE = "wfrp4e-helf.technique";
const REPLACED = "techniqueReplaced";

const report = e => console.error(MODULE + " |", e);

/* ---------- 1. Танцы с мечом ---------- */

const danceCard = testId => game.messages.contents.findLast(card => card.type === DANCE
  && !card.getFlag(MODULE, REPLACED) && card.system.testMessageUuid?.endsWith("." + testId));

/** Из исходных данных: готовый тест система меняет на месте ещё до записи. */
function outcome(message) {
  const result = message._source.system.testData?.result ?? {};
  return { failed: result.outcome === "failure", roll: Number(result.roll), baseSL: Number(result.baseSL) || 0, SL: Number(result.SL) || 0 };
}

/** Карточку меняет один: автор броска, если она ему подвластна, иначе ведущий. */
function isMine(card, userId) {
  const user = game.users.get(userId);
  const doer = user && card.canUserModify(user, "update") ? user : game.users.activeGM;
  return doer?.id === game.user.id;
}

async function redance(card, message, failed, baseSL) {
  const dance = card.system.item?.system;
  if (typeof dance?._performUsage !== "function" || typeof dance._performMeleeTest !== "function") return;
  const test = { failed, result: { baseSL }, message };
  await Object.create(dance, { _performMeleeTest: { value: async () => test } })._performUsage();
  await card.update({
    content: "<p><em>Проверка изменилась: итог танца с мечом — в новой карточке.</em></p>",
    [`flags.${MODULE}.${REPLACED}`]: true
  });
}

Hooks.on("createChatMessage", (message, options, userId) => {
  const previous = message.type === "test" && message._source.system.testData?.context?.previousMessage;
  const card = previous && danceCard(previous);
  if (!card || !isMine(card, userId)) return;
  const now = outcome(message);
  redance(card, message, now.failed, now.baseSL).catch(report);
});

Hooks.on("preUpdateChatMessage", (message, changes, options) => {
  if (message.type === "test" && danceCard(message.id)) options.homeruleDance = outcome(message);
});

Hooks.on("updateChatMessage", (message, changes, options, userId) => {
  const before = options.homeruleDance;
  if (!before) return;
  const now = outcome(message);
  if (["failed", "roll", "baseSL", "SL"].every(key => now[key] === before[key])) return;
  const card = danceCard(message.id);
  if (!card || !isMine(card, userId)) return;
  // +1 УУ за удачу система пишет в SL и не трогает baseSL, на который смотрит танец.
  const added = now.roll === before.roll && now.baseSL === before.baseSL;
  const sl = added ? (card.system.sl || before.baseSL) + now.SL - before.SL : now.baseSL;
  redance(card, message, now.failed, sl).catch(report);
});

/* ---------- 2. Урон из меню чата ---------- */

Hooks.once("ready", () => {
  const handler = game.wfrp4e?.opposedHandler;
  if (!handler || typeof handler.updateOpposedMessage === "function") return;
  handler.updateOpposedMessage = (text, id) => game.messages.get(id)?.system?.updateResultMessage?.(text);
});
})();
