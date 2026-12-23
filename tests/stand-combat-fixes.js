// Возврат раунда. Заглушка библиотеки повторяет её учёт ходов и раундов вместе с ошибкой; HR_LIB подставляет настоящий класс.
const fs = require("fs"), vm = require("vm"), assert = require("assert"), path = require("path");
const SRC = process.env.HR_SRC || path.join(__dirname, "..", "scripts", "combat-fixes.js");
const wait = () => new Promise(r => setTimeout(r, 2));
let n = 0;
const ok = (value, want, label) => { assert.deepStrictEqual(value, want, label); n++; };

class Stub {
  static trackers = {};
  static combatStart(combat) { for (const c of combat.combatants) c.actor.runScripts("startRound", {}); this.trackers[combat.id] = { endTurn: {}, startTurn: {} }; }
  static async updateCombat(combat, update, options) {
    if ("turn" in update || "round" in update) for (const c of combat.combatants) c.actor.runScripts("updateCombat", { update });
    if (options.direction !== 1) return;
    const t = this.trackers[combat.id] ??= { endTurn: {}, startTurn: {} };
    const last = combat.combatants.get(combat.previous.combatantId), now = combat.combatant;
    if (last && !(t.endTurn[last.id] >= combat.round)) { last.actor.runScripts("endTurn", {}); t.endTurn[last.id] = combat.round; }
    if (now && !(t.startTurn[now.id] >= combat.round)) { now.actor.runScripts("startTurn", {}); t.startTurn[now.id] = combat.round; }
    if (update.round) for (const name of ["endRound", "startRound"]) if (!t[name] < combat.round) {
      for (const c of combat.combatants) c.actor.runScripts(name, {}); t[name] = combat.round;
    }
  }
}

function world({ gm = true, library = true, size = 2, patch = true } = {}) {
  const w = { log: [], warns: [], errors: [], sent: [], other: 0, store: {} };
  let user = { isGM: gm };
  const flags = {};
  const fighters = Array.from({ length: size }, (_, i) => ({ id: "c" + i, actor: { runScripts: (name, args) => { w.log.push([name, i, w.combat.round]); if (args.update) w.seen = args.update.round; return []; } } }));
  const combatants = Object.assign(fighters, { get: id => fighters.find(f => f.id === id) });
  w.combat = { id: "b", round: 0, turn: null, combatants, previous: {}, getFlag: (m, k) => flags[k], get combatant() { return combatants[this.turn]; } };
  w.client = () => {
    const events = {};
    const Hooks = w.Hooks = { events, on(k, fn) { (events[k] ||= []).push({ fn }); }, once(k, fn) { this.on(k, fn); }, callAll() {} };
    const ctx = vm.createContext({ Hooks, console: { warn: t => w.warns.push(t), error: (...a) => w.errors.push(a) }, localStorage: { getItem: k => w.store[k] ?? null, setItem(k, v) { if (w.full) throw new Error("нет места"); w.store[k] = v; } }, hasProperty$2: (o, k) => k in o,
      foundry: { utils: { deepClone: structuredClone, setProperty: (o, p, v) => { const k = p.split("."), last = k.pop(); k.reduce((x, y) => x[y] ??= {}, o)[last] = v; } } },
      game: { get user() { return user; }, system: { id: "wfrp4e" }, world: { id: "мир" }, combats: new Map(w.gone ? [] : [["b", w.combat]]) } });
    let Library = class extends Stub { static trackers = {}; };
    if (process.env.HR_LIB) Library = vm.runInContext(cut(fs.readFileSync(process.env.HR_LIB, "utf8")) + "\nCombatHelpers", ctx);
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
  w.as = isGM => { user = { isGM }; };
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
function cut(text) { const l = text.split(/\r?\n/), i = l.findIndex(x => x.startsWith("class CombatHelpers")); return l.slice(i, l.findIndex((x, k) => k > i && /^}/.test(x)) + 1).join("\n"); }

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
  w = await half(); w.hidden = true; w.client(); ok([w.errors, w.warns], [[], []], "запись есть, класса нет");
  w = world(); w.hidden = true; w.client(); await w.start(); await w.next(); ok([w.errors, w.rounds("endRound")], [[], [2]], "класс библиотеки недоступен");
  w = await half(); w.store["wfrp4e-homerules.turns.мир"] = JSON.stringify({ b: { startTurn: { c0: 3 }, endTurn: {} } }); w.early = { startTurn: { c1: 2 }, endTurn: {} }; w.client(); ok(w.library.trackers.b, { startTurn: { c1: 2 }, endTurn: {} }, "живой учёт запись не заменяет");

  for (const stale of [{ startTurn: { c1: 4 }, endTurn: {} }, { startTurn: {}, endTurn: { c1: 4 } }]) {
    w = await half(); w.store["wfrp4e-homerules.turns.мир"] = JSON.stringify({ b: stale }); w.client(); ok(w.library.trackers.b, undefined, "отметка из будущего");
  }

  w = world({ library: false }); ok(w.warns.length, 1, "нет обработчика: предупреждение"); await w.start(); await w.next();
  console.log(`Все проверки прошли: ${n}`);
})().catch(e => { console.error(e); process.exit(1); });
