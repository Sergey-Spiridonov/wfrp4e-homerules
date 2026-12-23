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
 */
(() => {
const MODULE = "wfrp4e-homerules";
const PASSED = "passedRound";

const passedRound = combat => combat.getFlag(MODULE, PASSED) ?? 0;

Hooks.on("preUpdateCombat", (combat, changes, options) => {
  if (!game.user.isGM || !Number.isInteger(changes.round)) return;
  const passed = passedRound(combat);
  let next = passed;
  if (options.direction === -1) next = Math.max(passed, combat.round);
  else if (!options.direction) next = 0; // бой начат заново
  if (next !== passed) foundry.utils.setProperty(changes, `flags.${MODULE}.${PASSED}`, next);
});

Hooks.once("ready", () => {
  const entry = Hooks.events.updateCombat?.find(({ fn }) => fn.name === "bound updateCombat");
  if (!entry) return console.warn(MODULE + " | обработчик раундов библиотеки не найден, повтор эффектов не исправлен");
  const original = entry.fn;
  entry.fn = (combat, update, options, ...rest) => {
    const repeat = options.direction === 1 && update.round <= passedRound(combat);
    return original(combat, repeat ? { ...update, round: 0 } : update, options, ...rest);
  };
});
})();
