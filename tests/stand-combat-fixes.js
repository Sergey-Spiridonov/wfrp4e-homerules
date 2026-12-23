// Возврат раунда. Заглушка библиотеки повторяет её учёт ходов и раундов вместе с ошибкой; HR_LIB подставляет настоящий класс.
const fs = require("fs"), vm = require("vm"), assert = require("assert"), path = require("path");
const SRC = process.env.HR_SRC || path.join(__dirname, "..", "scripts", "combat-fixes.js");
const wait = () => new Promise(r => setTimeout(r, 2));
let n = 0;
const ok = (value, want, label) => { assert.deepStrictEqual(value, want, label); n++; };

class Stub {
  static trackers = {};
  static async updateCombat(combat, update, options) {
    if ("turn" in update || "round" in update) for (const c of combat.combatants) c.actor.runScripts("updateCombat", { update });
    if (options.direction !== 1) return;
    const t = this.trackers[combat.id] ??= { end: {}, start: {} };
    const last = combat.combatants.get(combat.previous.combatantId), now = combat.combatant;
    if (last && !(t.end[last.id] >= combat.round)) { last.actor.runScripts("endTurn", {}); t.end[last.id] = combat.round; }
    if (now && !(t.start[now.id] >= combat.round)) { now.actor.runScripts("startTurn", {}); t.start[now.id] = combat.round; }
    if (update.round) for (const name of ["endRound", "startRound"]) if (!t[name] < combat.round) {
      for (const c of combat.combatants) c.actor.runScripts(name, {}); t[name] = combat.round;
    }
  }
}

function world({ gm = true, library = true, size = 2, patch = true } = {}) {
  const w = { log: [], warns: [], sent: [], other: 0 };
  let user = { isGM: gm };
  const flags = {};
  const fighters = Array.from({ length: size }, (_, i) => ({ id: "c" + i, actor: { runScripts: (name, args) => { w.log.push([name, i, w.combat.round]); if (args.update) w.seen = args.update.round; return []; } } }));
  const combatants = Object.assign(fighters, { get: id => fighters.find(f => f.id === id) });
  w.combat = { id: "b", round: 0, turn: null, combatants, previous: {}, getFlag: (m, k) => flags[k], get combatant() { return combatants[this.turn]; } };
  w.client = () => {
    const events = {};
    const Hooks = w.Hooks = { events, on(k, fn) { (events[k] ||= []).push({ fn }); }, once(k, fn) { this.on(k, fn); }, callAll() {} };
    const ctx = vm.createContext({ Hooks, console: { warn: t => w.warns.push(t) }, hasProperty$2: (o, k) => k in o,
      foundry: { utils: { deepClone: structuredClone, setProperty: (o, p, v) => { const k = p.split("."), last = k.pop(); k.reduce((x, y) => x[y] ??= {}, o)[last] = v; } } },
      game: { get user() { return user; }, system: { id: "wfrp4e" } } });
    let Library = class extends Stub { static trackers = {}; };
    if (process.env.HR_LIB) Library = vm.runInContext(cut(fs.readFileSync(process.env.HR_LIB, "utf8")) + "\nCombatHelpers", ctx);
    Hooks.on("updateCombat", function first() { w.other++; });
    if (library) Hooks.on("updateCombat", Library.updateCombat.bind(Library));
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
    for (const e of w.Hooks.events.updateCombat) await e.fn(w.combat, diff, options, "u");
    await wait();
  };
  w.start = () => update({ round: 1, turn: 0 }, {});
  w.next = () => update({ round: w.combat.round + 1, turn: 0 }, { direction: 1 });
  w.back = () => update({ round: w.combat.round - 1, turn: size - 1 }, { direction: -1 });
  w.turn = () => w.combat.turn + 1 < size ? update({ turn: w.combat.turn + 1 }, { direction: 1 }) : w.next();
  w.touch = () => update({ active: true }, {});
  w.rounds = name => { const list = w.log.filter(([k, i]) => k === name && i === 0).map(e => e[2]); return list; };
  return w;
}
function cut(text) { const l = text.split(/\r?\n/), i = l.findIndex(x => x.startsWith("class CombatHelpers")); return l.slice(i, l.findIndex((x, k) => k > i && /^}/.test(x)) + 1).join("\n"); }

(async () => {
  let w = world({ patch: false }); await w.start(); await w.next(); await w.back(); await w.next();
  ok(w.rounds("endRound"), [2, 2], "без заплатки конец раунда повторяется");

  w = world(); await w.start(); await w.next(); await w.next(); ok([w.rounds("endRound"), w.rounds("startRound")], [[2, 3], [2, 3]], "обычный ход боя");
  await w.back(); await w.next(); ok([w.rounds("endRound"), w.rounds("startRound")], [[2, 3], [2, 3]], "назад и вперёд: повтора нет");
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

  w = world({ library: false }); ok(w.warns.length, 1, "нет обработчика: предупреждение"); await w.start(); await w.next();
  console.log(`Все проверки прошли: ${n}`);
})().catch(e => { console.error(e); process.exit(1); });
