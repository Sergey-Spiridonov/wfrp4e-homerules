/**
 * Окно листа персонажа: две починки.
 *
 * Обращение №7. Лист, вынесенный в отдельное окно модулем PopOut!, после закрытия
 *   больше не открывался. PopOut! 2.24 берёт у приложения метод `bringToTop`, а у
 *   ApplicationV2 в Foundry 14 его нет (есть `bringToFront`). Обработчик падал уже
 *   после переезда листа в новое окно, модуль не запоминал, что вынес, и при
 *   закрытии не возвращал лист: тот оставался «открытым» в уничтоженном окне.
 *   Добавляем недостающее имя. Если метод появится в ядре или в PopOut!, его не трогаем.
 *
 * Обращение №6. Раскрытое в листе описание закрывалось при любой перерисовке.
 *   Система вставляет описание прямо в разметку (`_toggleDropdownAt`), а перерисовка
 *   заменяет разметку целиком. Перед заменой запоминаем раскрытые блоки, после —
 *   переносим их содержимое в те же строки нового листа. Раскрытое живёт до закрытия листа.
 */
(() => {
const MODULE = "wfrp4e-homerules";
const KEEP_SETTING = "keepDescriptions";

Hooks.once("init", () => {
  game.settings.register(MODULE, KEEP_SETTING, {
    name: "Лист: не закрывать раскрытые описания",
    hint: "Описание качества оружия, таланта, заклинания или предмета, раскрытое в листе, остаётся раскрытым, когда лист обновляется, например после броска.",
    scope: "client", config: true, type: Boolean, default: true
  });
});

/* ---------- №7: PopOut! и Foundry 14 ---------- */

function addBringToTop(ApplicationV2) {
  const proto = ApplicationV2?.prototype;
  if (!proto || typeof proto.bringToTop === "function" || typeof proto.bringToFront !== "function") return false;
  Object.defineProperty(proto, "bringToTop", {
    configurable: true, writable: true, enumerable: false,
    value: function bringToTop() { return this.bringToFront(); }
  });
  return true;
}

Hooks.once("setup", () => {
  if (game.modules.get("popout")?.active) addBringToTop(foundry.applications?.api?.ApplicationV2);
});

/* ---------- №6: раскрытые описания ---------- */

const BLOCKS = ".dropdown-content, .group-actions";
/** @type {WeakMap<object, {blocks: Map<string, HTMLElement[]>, scroll: Map<HTMLElement, number>}>} */
const snapshots = new WeakMap();

/**
 * Блоки листа по ключу «часть листа | вид | предмет». Одна вещь может стоять в
 * нескольких строках (доспех на разных зонах), поэтому под ключом — список по порядку.
 */
function collect(root) {
  const found = new Map();
  for (const block of root.querySelectorAll(BLOCKS)) {
    const part = block.closest("[data-application-part]")?.dataset.applicationPart ?? "";
    const actions = block.classList.contains("group-actions");
    const row = actions ? null : block.closest(".list-row, .overview-content");
    if (!actions && !row) continue;
    const id = row?.dataset.uuid ?? row?.dataset.id;
    // Строку без предмета после перерисовки надёжно не узнать; единственный блок обзора — можно.
    if (!actions && !id && !row.classList.contains("overview-content")) continue;
    const key = [part, actions ? "actions" : "row", id ?? ""].join("|");
    if (!found.has(key)) found.set(key, []);
    found.get(key).push(block);
  }
  return found;
}

function remember(app) {
  snapshots.delete(app);
  const root = app.element;
  if (!root?.querySelectorAll || !game.settings.get(MODULE, KEEP_SETTING)) return;
  const blocks = collect(root);
  // Прокрутку читаем сейчас: у вынутой из документа разметки она всегда нулевая.
  const scroll = new Map();
  for (const list of blocks.values()) for (const block of list) {
    if (!block.classList.contains("expanded")) continue;
    for (let el = block.parentElement; el; el = el.parentElement) {
      if (el.scrollTop) scroll.set(el, el.scrollTop);
      if (el === root) break;
    }
  }
  snapshots.set(app, { blocks, scroll });
}

function restore(app) {
  const snapshot = snapshots.get(app);
  snapshots.delete(app);
  const root = app.element;
  if (!snapshot || !root) return;
  const current = collect(root);
  const restored = [];
  for (const [key, before] of snapshot.blocks) {
    const after = current.get(key);
    // Число строк предмета изменилось — непонятно, какая из них какая.
    if (after?.length !== before.length) continue;
    before.forEach((old, i) => {
      const fresh = after[i];
      if (old === fresh || !old.classList.contains("expanded") || !fresh.classList.contains("collapsed")) return;
      fresh.style.transition = "none";
      fresh.replaceChildren(...old.childNodes);
      fresh.classList.replace("collapsed", "expanded");
      if (fresh.classList.contains("group-actions")) {
        root.querySelector("[data-action='groupActions'] i")?.classList.replace("fa-chevron-down", "fa-chevron-up");
      }
      restored.push([old, fresh]);
    });
  }
  if (!restored.length) return;
  // Раскладка с раскрытыми блоками уже без анимации; только теперь прокрутка не упрётся в короткий лист.
  void root.offsetHeight;
  for (const [old, fresh] of restored) {
    let from = old.parentElement;
    let to = fresh.parentElement;
    while (from && to) {
      const top = snapshot.scroll.get(from);
      if (top) to.scrollTop = top;
      if (to === root) break;
      from = from.parentElement;
      to = to.parentElement;
    }
    // Выше заменённой части листа элементы прежние: старая ветка до них не доходит.
    for (; to; to = to.parentElement) {
      const top = snapshot.scroll.get(to);
      if (top) to.scrollTop = top;
      if (to === root) break;
    }
    fresh.style.transition = "";
  }
}

function guarded(action) {
  return app => {
    try { action(app); }
    // Лист должен открываться, даже если описания вернуть не удалось.
    catch (error) { console.error(MODULE + " | раскрытые описания:", error); }
  };
}

Hooks.on("preRenderActorSheetV2", guarded(remember));
Hooks.on("renderActorSheetV2", guarded(restore));
})();
