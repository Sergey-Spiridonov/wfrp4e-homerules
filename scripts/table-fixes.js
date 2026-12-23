/**
 * Три обращения из-за стола.
 *
 * Обращение №3. Талант «Безжалостный удар»: напоминание под ссылкой на бросок травмы.
 *   Талант бывает двух редакций. В Книге правил он добавляет урон к травме, во
 *   «Всеоружии» разрешает бросить на травму дважды. Различаем по максимуму таланта:
 *   во «Всеоружии» это 1, в Книге правил — рейтинг инициативы.
 *
 * Обращение №4. «Благословение везения»: в системе эффект пустой, без скрипта, поэтому
 *   значок на персонаже появлялся, но ничего не давал. На карточке проваленной проверки
 *   добавляем переброс: он снимает благословение и пункта удачи не тратит.
 *
 * Обращение №5. «Двухвостая комета» и другие мгновенные эффекты по области
 *   срабатывали дважды. Библиотека раздаёт эффект, когда токены оказываются в области, и
 *   ещё раз при любом изменении самой области. Automated Animations сразу после установки
 *   меняет области видимость. Мгновенный эффект на персонаже не остаётся, и проверка
 *   «уже наложен» его не ловит. Для таких изменений ставим `skipRegionCheck` —
 *   выключатель самой библиотеки.
 */
(() => {
const MODULE = "wfrp4e-homerules";
const STRIKE_SETTING = "strikeToInjureReminder";
const FORTUNE_SETTING = "blessingOfFortune";
const STRIKE = ["безжалостный удар", "strike to injure"];
const FORTUNE = ["благословение везения", "blessing of fortune"];

Hooks.once("init", () => {
  game.settings.register(MODULE, STRIKE_SETTING, {
    name: "Безжалостный удар: напоминание у броска травмы",
    hint: "Если травму наносит обладатель таланта «Безжалостный удар», под ссылкой на бросок травмы появляется напоминание, что даёт талант. О таланте персонажа ведущего напоминание видит только ведущий.",
    scope: "world", config: true, type: Boolean, default: true
  });
  game.settings.register(MODULE, FORTUNE_SETTING, {
    name: "Благословение везения: переброс проваленной проверки",
    hint: "Пока на персонаже действует «Благословение везения», на карточке его проваленной проверки есть ссылка на переброс. Переброс снимает благословение, пункт удачи не тратится, новый результат окончательный.",
    scope: "world", config: true, type: Boolean, default: true
  });
});

/** Babele подменяет имя переводом, исходное прячет во флаг: смотрим оба. */
const named = (doc, names) => [doc?.name, doc?.flags?.babele?.originalName]
  .some(name => name && names.includes(name.trim().toLowerCase()));

function onRender(message, element) {
  const root = element instanceof HTMLElement ? element : element?.[0];
  if (!root || root.dataset.homeruleTableFixes) return; // хук зовётся под двумя именами
  root.dataset.homeruleTableFixes = "1";
  for (const part of [remindStrike, offerReroll]) {
    try {
      part(message, root);
    }
    catch (e) {
      console.error(MODULE + " | не удалось разобрать карточку:", e);
    }
  }
}
Hooks.on("renderChatMessageHTML", onRender);
Hooks.on("renderChatMessage", onRender);

/* ---------- №3: Безжалостный удар ---------- */

function strikeText(actor, afterDamage) {
  const talents = (actor?.itemTypes?.talent ?? []).filter(talent => named(talent, STRIKE));
  if (!talents.length) return "";
  if (talents.some(talent => String(talent.system?.max?.value ?? "").trim() === "1")) {
    return "бросьте на травму дважды и выберите результат.";
  }
  const level = talents.reduce((sum, talent) => sum + (Number(talent.system?.advances?.value) || 0), 0);
  if (!level) return "";
  // При удачном попадании уровень прибавляет скрипт системы, при уходе здоровья ниже нуля — никто.
  return afterDamage
    ? `прибавьте к урону от травмы ${level}.`
    : `+${level} к урону от травмы, система уже учла.`;
}

function remindStrike(message, root) {
  if (!game.settings.get(MODULE, STRIKE_SETTING)) return;
  const links = [...root.querySelectorAll("a.critical-roll")];
  if (!links.length) return;
  const opposed = message.type === "opposed";
  const actor = opposed ? message.system?.opposedTest?.attackerTest?.actor : message.system?.test?.actor;
  if (!actor || (!game.user.isGM && !actor.hasPlayerOwner)) return;
  const text = strikeText(actor, opposed);
  if (!text) return;
  const note = document.createElement("span");
  note.classList.add("homerule-strike-note");
  note.textContent = `Безжалостный удар (${actor.name}): ${text}`;
  links[links.length - 1].after(note);
}

/* ---------- №4: Благословение везения ---------- */

const blessingOn = actor => [...(actor?.effects ?? [])].find(effect => !effect.disabled && named(effect, FORTUNE));

/** Благословение касается проверок после него, а не провалов до него. */
function blessingFor(message, test) {
  if (!test?.failed || test.context?.homeruleBlessing || !test.actor?.isOwner) return null;
  const effect = blessingOn(test.actor);
  const since = effect?._stats?.createdTime;
  return effect && !(since && message.timestamp < since) ? effect : null;
}

function offerReroll(message, root) {
  if (!game.settings.get(MODULE, FORTUNE_SETTING) || message.type !== "test") return;
  if (!blessingFor(message, message.system?.test)) return;
  const link = document.createElement("a");
  link.classList.add("action-link", "homerule-blessing");
  link.textContent = "Перебросить: Благословение везения";
  link.addEventListener("click", event => {
    event.preventDefault();
    event.stopPropagation();
    return reroll(message, link);
  });
  (root.querySelector(".message-content") ?? root).append(link);
}

async function reroll(message, link) {
  if (link.dataset.spent) return;
  const test = message.system?.test;
  const effect = blessingFor(message, test);
  if (!effect) return ui.notifications.warn("Благословения везения на персонаже уже нет.");
  link.dataset.spent = "1";
  link.classList.add("nulled");
  const actor = test.actor;
  await effect.delete();
  await ChatMessage.create({
    speaker: ChatMessage.getSpeaker({ actor }),
    flavor: "Благословение везения",
    content: `<p><strong>${foundry.utils.escapeHTML(actor.name)}</strong> перебрасывает проваленную проверку. Новый результат окончательный.</p>`
  });
  // Результат окончательный: и наш переброс, и переброс системы за удачу на новой карточке закрыты.
  test.context.homeruleBlessing = true;
  test.context.fortuneUsedReroll = true;
  await test.reroll();
}

/* ---------- №5: мгновенные эффекты по области ---------- */

Hooks.on("preUpdateRegion", (region, changes, options) => {
  const flags = region.flags?.[game.system.id];
  if (!flags?.instantaneous || !flags.effectData) return;
  if (["shapes", "elevation", "levels", "flags"].some(key => key in changes)) return;
  options.skipRegionCheck = true;
});
})();
