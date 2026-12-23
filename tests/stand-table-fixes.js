// Обращения №3–№5: напоминание о таланте, благословение везения, мгновенные области. Без живого мира и зависимостей.
const fs = require("fs"), vm = require("vm"), assert = require("assert"), path = require("path");
const SRC = process.env.HR_SRC || path.join(__dirname, "..", "scripts", "table-fixes.js");

class HTMLElement {
  constructor(tag, cls = "") {
    this.tag = tag; this.set = new Set(cls.split(" ").filter(Boolean)); this.dataset = {}; this.kids = []; this.parent = null; this.on = {}; this.textContent = "";
    this.classList = { add: (...c) => c.forEach(x => this.set.add(x)), contains: c => this.set.has(c) };
  }
  set className(v) { this.set = new Set(v.split(" ")); }
  append(...k) { for (const x of k) { x.parent = this; this.kids.push(x); } }
  after(...k) { const at = this.parent.kids.indexOf(this) + 1; for (const x of k) x.parent = this.parent; this.parent.kids.splice(at, 0, ...k); }
  addEventListener(n, f) { this.on[n] = f; }
  *all() { for (const k of this.kids) { yield k; yield* k.all(); } }
  querySelectorAll(s) { const [t, c] = s.split("."); return [...this.all()].filter(e => (!t || e.tag === t) && e.set.has(c)); }
  querySelector(s) { return this.querySelectorAll(s)[0] ?? null; }
}

function load({ isGM = true } = {}) {
  const hooks = {}, values = {}, log = { errors: [], warns: [], chat: [], order: [] };
  const Hooks = { on(n, f) { (hooks[n] ||= []).push(f); }, once(n, f) { this.on(n, f); } };
  const ctx = {
    Hooks, HTMLElement, console: { error: (...a) => log.errors.push(a) }, document: { createElement: t => new HTMLElement(t) },
    game: { user: { isGM }, system: { id: "wfrp4e" }, settings: { register: (m, k, d) => { values[k] = d.default; }, get: (m, k) => values[k] } },
    ui: { notifications: { warn: t => log.warns.push(t) } },
    ChatMessage: { getSpeaker: o => o, create: async d => { log.order.push("chat"); log.chat.push(d); } },
    foundry: { utils: { escapeHTML: s => s.replace(/</g, "&lt;") } }
  };
  vm.createContext(ctx); vm.runInContext(fs.readFileSync(SRC, "utf8"), ctx);
  const fire = (n, ...a) => (hooks[n] || []).forEach(f => f(...a));
  fire("init");
  return { values, log, fire };
}

const card = (...links) => { const root = new HTMLElement("li"), body = new HTMLElement("div", "message-content"); root.append(body); body.append(...links.map(c => new HTMLElement("a", c))); return root; };
const render = (t, message, root) => { t.fire("renderChatMessageHTML", message, root); t.fire("renderChatMessage", message, [root]); return root; };
const talent = (name, max, advances = 1, flags) => ({ name, flags, system: { max: { value: max }, advances: { value: advances } } });
const fighter = (talents, extra = {}) => ({ name: "Боец", itemTypes: { talent: talents }, hasPlayerOwner: true, isOwner: true, effects: [], ...extra });
const note = root => root.querySelectorAll("span.homerule-strike-note").map(n => n.textContent);

let n = 0;
const ok = (value, want, label) => { assert.deepStrictEqual(value, want, label); n++; };

(async () => {
  /* №3 */
  const attack = actor => ({ type: "test", system: { test: { actor } } });
  const wound = actor => ({ type: "opposed", system: { test: { actor: fighter([]) }, opposedTest: { attackerTest: { actor } } } });
  const twice = ["Безжалостный удар (Боец): бросьте на травму дважды и выберите результат."];
  let t = load();
  const uia = fighter([talent("Безжалостный удар", "1")]);
  ok(note(render(t, attack(uia), card("critical-roll"))), twice, "удачное попадание, «Всеоружие», один раз на два хука");
  ok(note(render(t, wound(uia), card("critical-roll"))), twice, "карточка урона: талант атакующего");
  ok(note(render(t, attack(fighter([talent("Перевод", "1", 1, { babele: { originalName: "Strike to Injure" } })])), card("critical-roll"))), twice, "имя из Babele");
  const core = fighter([talent("Безжалостный удар", "i"), talent("Strike to Injure", "i", 2)]);
  ok(note(render(t, wound(core), card("critical-roll"))), ["Безжалостный удар (Боец): прибавьте к урону от травмы 3."], "Книга правил: уровни складываются");
  ok(note(render(t, attack(core), card("critical-roll"))), ["Безжалостный удар (Боец): +3 к урону от травмы, система уже учла."], "Книга правил: удачное попадание");
  ok(note(render(t, attack(fighter([talent("Безжалостный удар", "i", 0)])), card("critical-roll"))), [], "нулевой уровень");
  ok(note(render(t, attack(uia), card("fumble-roll"))), [], "нет ссылки на травму");
  ok(note(render(t, attack(fighter([talent("Убийственный удар", "1")])), card("critical-roll"))), [], "другой талант");
  ok(note(render(t, { type: "base", system: {} }, card("critical-roll"))), [], "урон без проверки");
  const two = render(t, attack(uia), card("critical-roll", "critical-roll"));
  ok([note(two).length, two.kids[0].kids.at(-1).set.has("homerule-strike-note")], [1, true], "две ссылки — одна строка, после последней");
  const npc = fighter([talent("Безжалостный удар", "1")], { hasPlayerOwner: false });
  ok(note(render(t, attack(npc), card("critical-roll"))), twice, "ведущий видит талант своего персонажа");
  ok(note(render(load({ isGM: false }), attack(npc), card("critical-roll"))), [], "игрок не видит талант персонажа ведущего");
  ok(note(render(load({ isGM: false }), attack(uia), card("critical-roll"))), twice, "игрок видит талант персонажа игрока");
  t.values.strikeToInjureReminder = false;
  ok(note(render(t, attack(uia), card("critical-roll"))), [], "напоминание выключено");
  ok(t.log.errors, [], "№3 без ошибок");

  /* №4 */
  const setup = ({ failed = true, name = "Благословение везения", created = 100, time = 200, context = {}, ...actor } = {}, options) => {
    const s = load(options);
    const a = fighter([], actor);
    const effect = { name, disabled: false, _stats: { createdTime: created }, delete: async () => { s.log.order.push("delete"); await null; a.effects = a.effects.filter(e => e !== effect); } };
    a.effects = [{ name: "Горение" }, effect];
    const test = { failed, actor: a, context, reroll: async () => { s.log.order.push("reroll " + JSON.stringify(test.context)); } };
    const message = { type: "test", timestamp: time, system: { test } };
    const draw = () => render(s, message, card()).querySelectorAll("a.homerule-blessing");
    return { ...s, a, effect, test, message, draw };
  };
  const click = link => link.on.click({ preventDefault() {}, stopPropagation() {} });
  let b = setup(), links = b.draw();
  ok(links.map(l => l.textContent), ["Перебросить: Благословение везения"], "провал под благословением: одна ссылка");
  await Promise.all([click(links[0]), click(links[0])]);
  ok(b.log.order, ["delete", "chat", 'reroll {"homeruleBlessing":true,"fortuneUsedReroll":true}'], "сняли, сообщили, перебросили — и только раз");
  ok([links[0].set.has("nulled"), b.a.effects.length], [true, 1], "ссылка погашена, чужой эффект цел");
  ok(b.draw().length, 0, "благословения больше нет");
  ok(setup({ failed: false }).draw().length, 0, "успех не перебрасывают");
  ok(setup({ name: "Blessing of Fortune" }).draw().length, 1, "английское имя");
  ok(setup({ name: "Благословение битвы" }).draw().length, 0, "другое благословение");
  ok(setup({ created: 300 }).draw().length, 0, "провал до благословения");
  ok(setup({ isOwner: false }).draw().length, 0, "чужой персонаж");
  ok(setup({ context: { homeruleBlessing: true } }).draw().length, 0, "переброшенный результат окончательный");
  ok(setup({ context: { fortuneUsedReroll: true } }).draw().length, 1, "после переброса за удачу благословение ещё действует");
  b = setup(); b.effect.disabled = true; ok(b.draw().length, 0, "выключенный эффект");
  b = setup(); b.message.type = "opposed"; ok(b.draw().length, 0, "только карточка проверки");
  b = setup(); b.values.blessingOfFortune = false; ok(b.draw().length, 0, "настройка выключена");
  b = setup(); links = b.draw(); b.a.effects = []; await click(links[0]);
  ok([b.log.order, b.log.warns.length], [[], 1], "сняли раньше щелчка: переброса нет");
  b = setup({ name: "Благословение везения" }); b.a.name = "<b>"; await click(b.draw()[0]);
  ok(b.log.chat[0].content.includes("<strong>&lt;b></strong>"), true, "имя экранировано");
  b = setup(); Object.defineProperty(b.test, "actor", { get() { throw new Error("нет актёра"); } }); b.draw();
  ok(b.log.errors.length, 1, "сбой карточки не выходит наружу");

  /* №5 */
  const skip = (flags, changes) => { const o = {}; load().fire("preUpdateRegion", { flags }, changes, o, "gm"); return o.skipRegionCheck ?? false; };
  const instant = { wfrp4e: { instantaneous: true, effectData: {} } };
  ok(skip(instant, { visibility: 1 }), true, "видимость мгновенной области");
  ok(skip({ wfrp4e: { instantaneous: false, effectData: {} } }, { visibility: 1 }), false, "длящаяся область");
  ok(skip({ wfrp4e: { instantaneous: true, effectData: null } }, { visibility: 1 }), false, "эффект уже роздан");
  ok(skip({}, { visibility: 1 }), false, "обычная область");
  for (const key of ["shapes", "elevation", "levels", "flags"]) ok(skip(instant, { visibility: 1, [key]: {} }), false, "меняется " + key);
  console.log(`Все проверки прошли: ${n}`);
})().catch(e => { console.error(e); process.exit(1); });
