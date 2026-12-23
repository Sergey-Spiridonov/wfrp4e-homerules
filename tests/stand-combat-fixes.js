// Возврат раунда. Заглушка библиотеки повторяет её учёт ходов и раундов вместе с ошибкой; HR_LIB подставляет настоящий класс.
const fs = require("fs"), vm = require("vm"), assert = require("assert"), path = require("path");
const SRC = process.env.HR_SRC || path.join(__dirname, "..", "scripts", "combat-fixes.js");
const wait = () => new Promise(r => setTimeout(r, 2));
let n = 0, finished = false;
process.on("exit", code => { if (!finished && !code) { console.error("Стенд оборвался, не дойдя до конца, после проверки", n); process.exitCode = 1; } });
const ok = (value, want, label) => { assert.deepStrictEqual(value, want, label); n++; };

// Упрощённый обработчик системы; HR_SYS подставляет настоящий.
const systemCheck = ctx => ({ async checkEndRoundConditions(combat) {
  for (const turn of combat.turns) {
    for (const e of turn.actor.effects.contents.filter(x => x.system.condition.trigger == "endRound")) await ctx.ChatMessage.create({ content: `data-cond-id="${e.conditionId}"`, speaker: { alias: turn.token.name } });
    for (const e of turn.actor.effects.contents.filter(x => x.isCondition)) if (["deafened", "blinded"].includes(e.conditionId) && combat.round % 2 == e.flags.wfrp4e.roundReceived % 2) await turn.actor.removeCondition(e.conditionId);
  }
} }).checkEndRoundConditions;

class Stub {
  static trackers = {};
  static combatStart(combat) { for (const c of combat.combatants) c.actor.runScripts("startRound", {}); this.trackers[combat.id] = { endTurn: {}, startTurn: {} }; }
  static async updateCombat(combat, update, options) {
    if ("turn" in update || "round" in update) for (const c of combat.combatants) c.actor.runScripts("updateCombat", { update });
    if (options.direction !== 1) return;
    const t = this.trackers[combat.id] ??= { endTurn: {}, startTurn: {} };
    const last = combat.combatants.get(combat.previous.combatantId), now = combat.combatant;
    if (last && !(t.endTurn[last.id] >= combat.round)) { await Promise.all(last.actor.runScripts("endTurn", {})); t.endTurn[last.id] = combat.round; }
    if (now && !(t.startTurn[now.id] >= combat.round)) { await Promise.all(now.actor.runScripts("startTurn", {})); t.startTurn[now.id] = combat.round; }
    if (update.round) for (const name of ["endRound", "startRound"]) if (!t[name] < combat.round) {
      for (const c of combat.combatants) await Promise.all(c.actor?.runScripts(name, {}) || []); t[name] = combat.round;
      if (name === "endRound") this.endRound.forEach(fn => fn(combat, update, options));
    }
  }
}

function world({ gm = true, library = true, size = 2, patch = true } = {}) {
  const w = { log: [], warns: [], errors: [], sent: [], other: 0, store: {}, buttons: [] };
  let user = { isGM: gm, isUniqueGM: gm };
  const flags = {};
  class Actor {}
  const fighters = Array.from({ length: size }, (_, i) => ({ id: "c" + i, name: "Б" + i, token: { name: "Б" + i }, actor: Object.assign(new Actor(), { name: "Б" + i, effects: { contents: [] }, removed: [], async removeCondition(id) { this.removed.push(id); }, run: (name, args) => { w.log.push([name, i, w.combat.round]); if (args.update) w.seen = args.update.round; return []; } }) }));
  const combatants = Object.assign(fighters, { get: id => fighters.find(f => f.id === id) });
  w.combat = { id: "b", round: 0, turn: null, combatants, turns: combatants, async setFlag(m, k, v) { w.writes = (w.writes || 0) + 1; flags[k] = v; }, previous: {}, getFlag: (m, k) => flags[k], get combatant() { return combatants[this.turn]; } };
  w.client = () => {
    const events = {};
    Actor.prototype.runScripts = function (name, args) { return this.run(name, args); };
    const Hooks = w.Hooks = { events, on(k, fn) { (events[k] ||= []).push({ fn }); }, once(k, fn) { this.on(k, fn); }, callAll() {} };
    const ctx = vm.createContext({ Hooks, console: { warn: t => w.warns.push(t), error: (...a) => w.errors.push(a) }, localStorage: { getItem: k => w.store[k] ?? null, setItem(k, v) { if (w.full) throw new Error("нет места"); w.store[k] = v; } }, hasProperty$2: (o, k) => k in o,
      foundry: { utils: { deepClone: structuredClone, setProperty: (o, p, v) => { const k = p.split("."), last = k.pop(); k.reduce((x, y) => x[y] ??= {}, o)[last] = v; } } },
      setTimeout: (f, ms) => setTimeout(f, ms / 100), clearTimeout, CONFIG: { Actor: { documentClass: Actor } }, Number: Object.assign(Number, { isNumeric: v => v !== null && v !== undefined && !isNaN(v) }),
      ChatMessage: { async create(d) { const id = (d.content.match(/data-cond-id="(\w+)"/) || [])[1]; if (id) w.buttons.push(`${d.speaker.alias}:${id}`); } },
      game: { users: { get activeGM() { return w.noGM ? null : { isSelf: user.isGM }; } }, i18n: { localize: t => t, format: t => t }, wfrp4e: { config: { conditions: {} } }, get user() { return user; }, system: { id: "wfrp4e" }, world: { id: "мир" }, combats: new Map(w.gone ? [] : [["b", w.combat]]) } });
    let Library = class extends Stub { static trackers = {}; };
    if (process.env.HR_LIB) Library = vm.runInContext(cut(fs.readFileSync(process.env.HR_LIB, "utf8")) + "\nCombatHelpers", ctx);
    let check = systemCheck(ctx);
    if (process.env.HR_SYS) check = vm.runInContext(cut(fs.readFileSync(process.env.HR_SYS, "utf8"), "class CombatHelpersWFRP") + "\nCombatHelpersWFRP.checkEndRoundConditions", ctx);
    Library.endRound = w.foreign ? [] : [check, function other() { w.otherRound = (w.otherRound || 0) + 1; }];
    if (!w.hidden) ctx.CombatHelpers = Library;
    if (w.early) Library.trackers.b = w.early;
    w.library = Library; w.ctx = ctx;
    Hooks.on("updateCombat", function first() { w.other++; });
    if (library) Hooks.on("updateCombat", Library.updateCombat.bind(Library));
    if (library) Hooks.on("updateCombat", (c, d, o) => { if (d.round === 1 && d.turn === 0 && !o.direction) Library.combatStart(c); });
    if (patch) vm.runInContext(fs.readFileSync(SRC, "utf8"), ctx);
    (events.ready || []).forEach(e => e.fn());
  };
  w.client();
  w.as = isGM => { user = { isGM, isUniqueGM: isGM }; };
  const update = async (changes, options) => {
    (w.Hooks.events.preUpdateCombat || []).forEach(e => e.fn(w.combat, changes, options));
    w.sent.push(Object.keys(changes).join());
    if (changes.flags) Object.assign(flags, changes.flags["wfrp4e-homerules"]);
    const diff = {}; for (const k of ["round", "turn"]) if (k in changes && changes[k] !== w.combat[k]) diff[k] = changes[k];
    w.combat.previous = { combatantId: w.combat.combatant?.id };
    Object.assign(w.combat, diff);
    await Promise.all(w.Hooks.events.updateCombat.map(e => e.fn(w.combat, diff, options, "u"))); // Foundry зовёт подряд, не дожидаясь
    await wait();
  };
  w.start = () => update({ round: 1, turn: 0 }, {});
  w.next = () => update({ round: w.combat.round + 1, turn: 0 }, { direction: 1 });
  w.back = () => update({ round: w.combat.round - 1, turn: size - 1 }, { direction: -1 });
  w.turn = () => w.combat.turn + 1 < size ? update({ turn: w.combat.turn + 1 }, { direction: 1 }) : w.next();
  w.turnLog = () => w.log.filter(e => /Turn/.test(e[0]));
  w.touch = () => update({ active: true }, {});
  w.rounds = name => { const list = w.log.filter(([k, i]) => k === name && i === 0).map(e => e[2]); return list; };
  return w;
}
function cut(text, head = "class CombatHelpers") { const l = text.split(/\r?\n/), i = l.findIndex(x => x.startsWith(head)); return l.slice(i, l.findIndex((x, k) => k > i && /^}/.test(x)) + 1).join("\n"); }

(async () => {
  let w = world({ patch: false }); await w.start(); await w.next(); await w.back(); await w.next();
  ok(w.rounds("endRound"), [2, 2], "без заплатки конец раунда повторяется");

  w = world(); await w.start(); await w.next(); await w.next(); ok([w.rounds("endRound"), w.rounds("startRound")], [[2, 3], [1, 2, 3]], "обычный ход боя");
  await w.back(); await w.next(); ok([w.rounds("endRound"), w.rounds("startRound")], [[2, 3], [1, 2, 3]], "назад и вперёд: повтора нет");
  await w.next(); ok(w.rounds("endRound"), [2, 3, 4], "новый раунд срабатывает");
  await w.back(); await w.back(); await w.back(); await w.next(); await w.next(); await w.next(); ok(w.rounds("endRound"), [2, 3, 4], "три раунда назад");
  await w.next(); ok(w.rounds("endRound"), [2, 3, 4, 5], "и дальше как обычно");
  await w.back(); await w.back(); await w.next(); await w.back(); await w.next(); await w.next(); ok(w.rounds("endRound"), [2, 3, 4, 5], "повторный откат не забывает дальний раунд");

  w = world(); await w.start(); await w.next(); await w.next(); await w.back(); w.client(); await w.next(); ok(w.rounds("endRound"), [2, 3], "после F5 помнит");
  await w.next(); ok(w.rounds("endRound"), [2, 3, 4], "после F5 новый раунд срабатывает");

  w = world(); await w.start(); for (let i = 0; i < 4; i++) await w.turn(); const turns = w.log.filter(e => /Turn/.test(e[0])).length;
  await w.back(); await w.turn(); ok([w.log.filter(e => /Turn/.test(e[0])).length, w.rounds("endRound")], [turns, [2, 3]], "ходы: повтора нет");
  await w.turn(); ok(w.log.filter(e => /Turn/.test(e[0])).length, turns + 2, "новый ход срабатывает");

  w = world(); await w.start(); await w.next(); await w.next(); await w.back(); ok(w.seen, 2, "шаг назад: скрипты видят номер раунда");
  await w.touch(); await w.next(); ok(w.rounds("endRound"), [2, 3], "посторонняя правка боя отметку не стирает");

  w = world({ size: 1 }); await w.start(); await w.next(); await w.back(); const seen = w.rounds("updateCombat").length; await w.next();
  ok(w.rounds("updateCombat").length, seen + 1, "один боец: скрипты обновления боя работают и при повторе");

  w = world(); await w.start(); await w.next(); await w.next(); await w.back(); await w.back(); await w.back(); await w.start(); await w.next();
  ok(w.rounds("endRound"), [2, 3, 2], "бой начат заново: счёт с начала");

  w = world(); await w.start(); await w.next(); await w.back(); w.as(false); w.sent.length = 0; await w.next(); await w.next();
  ok([w.sent, w.rounds("endRound")], [["round,turn", "round,turn"], [2, 3]], "игрок: лишних полей нет, повтора тоже");
  w.sent.length = 0; await w.back(); await w.start(); ok(w.sent, ["round,turn", "round,turn"], "игрок отметку не пишет никогда");
  w = world(); await w.start(); await w.next(); await w.turn(); ok(w.sent, ["round,turn", "round,turn", "turn"], "ведущий без отката тоже ничего не пишет");
  ok(w.other, 3, "чужой обработчик не тронут");

  /* Память о ходах */
  const half = async (options) => { const x = world(options); await x.start(); for (let i = 0; i < 5; i++) await x.turn(); return x; }; // раунд 3, ход второго
  const replay = async x => { await x.back(); await x.back(); const before = x.turnLog().length; for (let i = 0; i < 3; i++) await x.turn(); return x.turnLog().length - before; };
  w = await half({ patch: false }); w.client(); ok(await replay(w) > 0, true, "без заплатки F5 повторяет ходы");
  w = await half(); ok(await replay(w), 0, "без F5 повтора нет");
  w = await half(); w.client(); ok(await replay(w), 0, "после F5 повтора нет");
  w = await half(); await w.back(); w.client(); await w.back(); w.client(); let count = w.turnLog().length; for (let i = 0; i < 4; i++) await w.turn();
  ok(w.turnLog().length, count, "F5 посреди отката");
  await w.turn(); ok(w.turnLog().slice(count), [["endTurn", 1, 4], ["startTurn", 0, 4]], "новые ходы срабатывают");
  w = await half({ gm: false }); w.client(); w.as(true); await w.back(); w.client(); count = w.turnLog().length; await w.turn(); ok(w.turnLog().length, count, "страница игрока помнит тоже");

  w = await half(); w.store = { ...w.store }; const old = { ...w.store }; await w.back(); await w.back(); await w.back(); await w.start(); w.client(); count = w.turnLog().length; await w.turn();
  ok(w.turnLog().length, count + 2, "начатый заново бой: прежние ходы забыты");
  await w.start(); w.store = old; w.client(); count = w.turnLog().length; await w.turn(); ok(w.turnLog().length, count + 2, "заново без нас: устаревшая память отброшена");
  w = await half(); w.library.trackers.x = { startTurn: {}, endTurn: {} }; await w.turn(); ok(Object.keys(JSON.parse(w.store["wfrp4e-homerules.turns.мир"])), ["b"], "удалённые бои не копятся");
  w = await half(); w.gone = true; w.client(); ok([Object.keys(w.library.trackers), w.errors], [[], []], "боя больше нет");
  w = await half(); w.store = { "wfrp4e-homerules.turns.мир": "{" }; w.client(); ok(w.errors.length, 1, "испорченная запись"); await w.turn(); ok(w.rounds("endRound"), [2, 3, 4], "бой при этом идёт");
  w = world(); w.full = true; await w.start(); await w.next(); ok([w.errors.length > 0, w.rounds("endRound")], [true, [2]], "браузер не даёт писать: бой идёт");
  w = await half(); w.hidden = true; w.client(); ok([w.errors, w.warns.length], [[], process.env.HR_LIB ? 0 : 1], "запись есть, класса нет"); // настоящий класс спрятать нельзя
  w = world(); w.hidden = true; w.client(); await w.start(); await w.next(); ok([w.errors, w.rounds("endRound")], [[], [2]], "класс библиотеки недоступен");
  w = await half(); w.store["wfrp4e-homerules.turns.мир"] = JSON.stringify({ b: { startTurn: { c0: 3 }, endTurn: {} } }); w.early = { startTurn: { c1: 2 }, endTurn: {} }; w.client(); ok(w.library.trackers.b, { startTurn: { c1: 2 }, endTurn: {} }, "живой учёт запись не заменяет");

  for (const stale of [{ startTurn: { c1: 4 }, endTurn: {} }, { startTurn: {}, endTurn: { c1: 4 } }]) {
    w = await half(); w.store["wfrp4e-homerules.turns.мир"] = JSON.stringify({ b: stale }); w.client(); ok(w.library.trackers.b, undefined, "отметка из будущего");
  }

  /* Состояния в конце раунда */
  let effectId = 0;
  const hurt = (x, i, conditionId = "bleeding", extra = {}) => { const e = { id: "e" + effectId++, conditionId, isCondition: true, flags: { wfrp4e: {} }, system: { condition: { value: 1, trigger: ["blinded", "deafened"].includes(conditionId) ? undefined : "endRound" } }, ...extra }; x.combat.combatants[i].actor.effects.contents.push(e); return e; };
  const shown = x => x.buttons.splice(0);
  const long = () => new Promise(r => setTimeout(r, 25));
  const script = (x, i, trigger, run) => { const actor = x.combat.combatants[i].actor, base = actor.run; actor.run = (name, args) => name === trigger ? [run()] : base(name, args); };
  const fight = async (options = {}) => { const x = world({ size: 3, ...options }); hurt(x, 0); hurt(x, 1, "ablaze"); await x.start(); return x; };

  w = await fight(); ok(shown(w), [], "начало боя: кнопок нет"); await w.next(); ok(shown(w), ["Б0:bleeding", "Б1:ablaze"], "обычный раунд"); ok(w.otherRound, 1, "прочие обработчики раунда на месте");
  await w.turn(); ok(shown(w), [], "внутри раунда кнопок нет"); await w.next(); ok(shown(w), ["Б0:bleeding", "Б1:ablaze"], "следующий раунд");
  hurt(w, 2); await w.turn(); ok(shown(w), [], "ранен посреди раунда: кнопка только в конце"); await w.next(); ok(shown(w).length, 3, "и в конце она есть");
  w = await fight({ patch: false }); script(w, 2, "endRound", () => new Promise(() => {})); w.next(); await long(); ok(shown(w), [], "без заплатки окно глушит кнопки");
  for (const trigger of ["endTurn", "endRound", "startRound"]) {
    {
      w = await fight(); script(w, 0, trigger, () => new Promise(() => {})); w.next(); await wait(); if (trigger !== "startRound") ok(shown(w), [], trigger + ": сначала ждём эффекты"); await long(); ok(shown(w), ["Б0:bleeding", "Б1:ablaze"], trigger + ": окно не закрыто, кнопки есть");
      w = await fight(); script(w, 0, trigger, () => Promise.reject(new Error("сбой"))); await w.next().catch(() => {}); await wait(); ok(shown(w), ["Б0:bleeding", "Б1:ablaze"], trigger + ": сбой чужого эффекта");
    }
  }
  const ran = (x, name) => x.log.filter(e => e[0] === name && e[2] === x.combat.round).map(e => e[1]);
  w = await fight({ patch: false }); script(w, 0, "endRound", () => new Promise(() => {})); w.next(); await long(); ok(ran(w, "endRound"), [], "без заплатки окно задерживает эффекты следующих");
  w = await fight(); let finish, done = false; script(w, 0, "endRound", () => new Promise(r => { finish = r; }).then(() => { done = true; })); w.next(); await wait(); ok(ran(w, "endRound"), [], "сначала ждём эффект");
  await long(); ok([ran(w, "endRound"), ran(w, "startRound"), done], [[1, 2], [0, 1, 2], false], "окно открыто: у остальных эффекты сработали"); finish(); await wait(); ok(done, true, "сам эффект доработал после окна");
  await w.next(); ok(w.errors, [], "ошибок нет");
  for (const trigger of ["endTurn", "startTurn", "endRound", "startRound"]) for (const [kind, run] of [["окно", () => new Promise(() => {})], ["сбой", () => Promise.reject(new Error("сбой"))], ["сбой сразу", () => { throw new Error("сбой"); }]]) {
    w = await fight(); script(w, 0, trigger, run); w.next(); await long(); const label = `${trigger}, ${kind}: `;
    ok([ran(w, "endRound").slice(-2), ran(w, "startRound").slice(-2)], [[1, 2], [1, 2]], label + "эффекты следующих бойцов"); ok(w.errors.length, kind === "окно" ? 0 : 1, label + "запись об ошибке");
  }
  w = await fight({ size: 8 }); let opened = 0, atButton; for (let i = 0; i < 8; i++) script(w, i, "endRound", () => { opened++; return new Promise(() => {}); });
  const push = w.buttons.push; w.buttons.push = function (...a) { atButton ??= opened; return push.apply(this, a); }; await w.next(); ok([atButton < 8, opened], [true, 8], "много окон: кнопки не ждут всю очередь");
  w = await fight(); script(w, 2, "updateCombat", () => { throw new Error("сбой"); }); await w.next().catch(() => {}); await long(); ok(shown(w), ["Б0:bleeding", "Б1:ablaze"], "сбой в самой библиотеке: кнопки есть");
  w = await fight(); const pending = new Promise(() => {}); script(w, 0, "manual", () => pending); ok(w.combat.combatants[0].actor.runScripts("manual", {})[0] === pending, true, "прочие эффекты не тронуты");
  w = await fight(); script(w, 0, "endRound", () => 5); await w.next(); ok([ran(w, "endRound"), w.errors], [[1, 2], []], "эффект без ожидания");
  w = await fight(); hurt(w, 2); let cured = false; script(w, 2, "endRound", async () => { await wait(); if (!cured) w.combat.combatants[2].actor.effects.contents.pop(); cured = true; }); await w.next(); await long(); ok(shown(w), ["Б0:bleeding", "Б1:ablaze"], "эффект успел снять состояние: кнопки нет");
  w = await fight(); hurt(w, 2); w.combat.combatants[0].actor.effects = null; w.combat.combatants[1].token = null; await w.next(); await wait(); ok([shown(w), w.errors.length], [["Б1:ablaze", "Б2:bleeding"], 1], "сломанный боец не мешает, без жетона кнопка есть");
  w = await fight(); w.combat.combatants[2].actor.effects.contents.push({ id: "x", system: {} }); await w.next(); ok([shown(w), w.errors], [["Б0:bleeding", "Б1:ablaze"], []], "посторонний эффект без состояния");
  w = await fight(); w.combat.turns = [{ id: "z", name: "Нет", actor: null }, ...w.combat.combatants]; await w.next(); ok([shown(w), w.errors], [["Б0:bleeding", "Б1:ablaze"], []], "боец без актёра");

  w = await fight(); await w.next(); shown(w); await w.back(); await w.next(); ok(shown(w), [], "возврат: прежние состояния не повторяются");
  await w.back(); hurt(w, 2, "ablaze"); await w.next(); ok(shown(w), ["Б2:ablaze"], "возврат: новое состояние получает кнопку");
  await w.back(); w.client(); await w.next(); ok(shown(w), [], "возврат и F5"); await w.next(); ok(shown(w).length, 3, "новый раунд: кнопки у всех");
  await w.back(); await w.back(); await w.start(); await w.next(); ok(shown(w).length, 3, "бой начат заново: кнопки снова");
  w = await fight(); hurt(w, 2, "blinded", { flags: { wfrp4e: { roundReceived: 2 } } }); await w.next(); await w.back(); await w.next(); ok(w.combat.combatants[2].actor.removed, ["blinded"], "ослепление снимается один раз"); await w.next(); ok(w.combat.combatants[2].actor.removed, ["blinded"], "ослепление: чужой раунд");

  w = await fight({ gm: false }); await w.next(); ok([shown(w), w.writes], [[], undefined], "игрок кнопок не создаёт и в бой не пишет");
  w = await fight({ gm: false }); w.noGM = true; await w.next(); ok([shown(w), w.errors], [[], []], "ведущего нет в сети");
  w = world(); await w.start(); await w.next(); ok(w.writes, undefined, "состояний нет: в бой не пишем");
  w = await fight(); w.combat.setFlag = async () => { throw new Error("нет связи"); }; await w.next(); await wait(); ok([shown(w).length, w.errors.length], [2, 1], "запись не удалась: кнопки есть"); await w.next(); ok(shown(w).length, 2, "и очередь жива");
  w = await fight(); script(w, 0, "endRound", () => new Promise(() => {})); w.next(); await wait(); w.next(); await long(); await long(); ok(shown(w).length, 4, "два раунда подряд при открытых окнах");
  w = world(); w.foreign = true; w.client(); ok(w.warns.length, 1, "нет обработчика состояний: предупреждение"); hurt(w, 0); await w.start(); await w.next(); ok([w.rounds("endRound"), w.errors], [[2], []], "и бой идёт");

  w = world({ library: false }); ok(w.warns.length, 1, "нет обработчика: предупреждение"); await w.start(); await w.next();
  finished = true;
  console.log(`Все проверки прошли: ${n}`);
})().catch(e => { console.error(e); process.exit(1); });
