// Преимущество защитнику, танцы с мечом, урон из меню чата. Без живого мира и зависимостей.
const fs = require("fs"), vm = require("vm"), assert = require("assert"), path = require("path");
const SRC = process.env.HR_SRC || path.join(__dirname, "..", "scripts", "opposed-fixes.js");
const settle = () => new Promise(r => setTimeout(r, 5));
let n = 0;
const ok = (value, want, label) => { assert.deepStrictEqual(value, want, label); n++; };

function load({ me = "gm", activeGM = "gm", Handler = class {} } = {}) {
  const hooks = {}, own = {}, sys = { useGroupAdvantage: true, groupAdvantageValues: { players: 2, enemies: 0 } }, errors = [];
  const Hooks = { on(k, f) { (hooks[k] ||= []).push(f); }, once(k, f) { this.on(k, f); } };
  const fire = (k, ...a) => (hooks[k] || []).forEach(f => f(...a));
  const users = { gm: { id: "gm", isGM: true }, gm2: { id: "gm2", isGM: true }, pl: { id: "pl" } };
  const messages = { contents: [], get(id) { return this.contents.find(m => m.id === id); } };
  const add = (id, type, system, extra = {}) => {
    const m = { id, uuid: "ChatMessage." + id, type, system, _source: { system }, flags: {}, author: "gm", updates: [],
      getFlag(s, k) { return this.flags[k]; }, async setFlag(s, k, v) { await null; this.flags[k] = v; },
      canUserModify(u) { return Boolean(u.isGM) || u.id === this.author; },
      async update(d) { this.updates.push(d); this.content = d.content; for (const k in d) if (k.startsWith("flags.")) this.flags[k.split(".").pop()] = d[k]; }, ...extra };
    messages.contents.push(m); return m;
  };
  const combat = { active: true, started: true, combatants: [] };
  const ctx = { Hooks, console: { error: (...a) => errors.push(a) }, game: {
    user: users[me], users: { activeGM: users[activeGM], get: id => users[id] }, messages, combats: [combat],
    settings: { register: (m, k, d) => { own[k] = d.default; }, get: (m, k) => m === "wfrp4e" ? structuredClone(sys[k]) : own[k] },
    wfrp4e: { opposedHandler: Handler, utility: { async updateGroupAdvantage(v) { await settle(); Object.assign(sys.groupAdvantageValues, v); } } } } };
  vm.createContext(ctx); vm.runInContext(fs.readFileSync(SRC, "utf8"), ctx);
  fire("init"); fire("ready");
  return { own, sys, errors, messages, add, combat, fire, Handler, users };
}

/* 1. Преимущество */
function duel(options) {
  const t = load(options);
  const hero = { uuid: "Actor.hero", advantageGroup: "players" }, orc = { uuid: "Actor.orc", advantageGroup: "enemies" };
  t.combat.combatants = [{ actor: null }, { actor: hero }, { actor: orc }];
  t.add("h1", "handler", {});
  let i = 0;
  t.result = (winner, { attack = {}, defence = {}, result = {}, unopposed = false, handler = "h1", swap = false, type = "opposed" } = {}) => {
    const [a, d] = swap ? [hero, orc] : [orc, hero];
    t.fire("createChatMessage", t.add("r" + i++, type, { handlerId: handler, opposedTest: { result: { winner },
      attackerTest: { actor: a, context: {}, data: { preData: { options: attack }, result: { options: result } } },
      defenderTest: { actor: d, context: { unopposed }, data: { preData: { options: defence } } } } }), {}, "pl");
  };
  t.pool = async () => { for (let k = 0; k < 6; k++) await settle(); assert.deepStrictEqual(t.errors, []); return [t.sys.groupAdvantageValues.players, t.sys.groupAdvantageValues.enemies]; };
  return t;
}
const after = async (winner, how, options, prepare) => { const t = duel(options); prepare?.(t); t.result(winner, how); return t.pool(); };

/* 2. Танцы */
class Dance {
  constructor(t) { this.sl = 2; this.t = t; }
  async _performMeleeTest() { throw new Error("повторный бросок"); }
  async _performUsage() {
    const test = await this._performMeleeTest();
    this.t.made.push([test.failed, test.result.baseSL]);
    this.t.add("c" + this.t.made.length, "wfrp4e-helf.technique", { testMessageUuid: test.message.uuid, item: { system: this }, sl: Math.max(0, test.result.baseSL) }, { author: this.t.me });
  }
}
const roll = (outcome, roll, baseSL, SL = baseSL, context = {}) => ({ testData: { result: { outcome, roll, baseSL, SL: (SL > 0 ? "+" : "") + SL }, context } });
function dancing(first, options, author = "pl") {
  const t = load({ me: "pl", ...options }); t.made = []; t.me = options?.me ?? "pl";
  t.add("t1", "test", roll(...first));
  t.card = t.add("c0", "wfrp4e-helf.technique", { testMessageUuid: "ChatMessage.t1", item: { system: new Dance(t) }, sl: Math.max(0, first[2]) }, { author });
  t.reroll = (id, prev, ...r) => t.fire("createChatMessage", t.add(id, "test", roll(...r, r[2], { previousMessage: prev })), {}, "pl");
  t.change = (id, ...r) => { const m = t.messages.get(id), o = {}; t.fire("preUpdateChatMessage", m, {}, o); m._source = { system: roll(...r) }; t.fire("updateChatMessage", m, {}, o, "pl"); };
  t.done = async () => { await settle(); assert.deepStrictEqual(t.errors, []); return t.made; };
  return t;
}

(async () => {
  ok(await after("defender"), [3, 0], "победа в защите");
  ok(await after("defender", { swap: true }), [2, 1], "враги тоже получают");
  ok(await after("attacker"), [2, 0], "атакующему платит GM Toolkit");
  ok(await after("defender", { unopposed: true }), [2, 0], "без защиты");
  ok(await after("defender", { attack: { tah: { isBatter: true } } }), [2, 0], "Таран платит сам");
  ok(await after("defender", { result: { tah: { isTrick: true } } }), [2, 0], "Уловка платит сама");
  ok(await after("defender", { attack: { preventAdvantage: true } }), [3, 0], "запрет атакующего защитника не касается");
  ok(await after("defender", { defence: { preventAdvantage: true } }), [2, 0], "запрет на самом защитнике");
  ok(await after("defender", { type: "test" }), [2, 0], "не карточка результата");
  ok(await after("defender", { handler: "нет" }), [2, 0], "нет карточки противостояния");
  ok(await after("defender", {}, { me: "pl" }), [2, 0], "игрок не пишет");
  ok(await after("defender", {}, { me: "gm2" }), [2, 0], "второй ведущий не пишет");
  ok(await after("defender", {}, {}, t => { t.own.defenderGroupAdvantage = false; }), [2, 0], "настройка выключена");
  ok(await after("defender", {}, {}, t => { t.sys.useGroupAdvantage = false; }), [2, 0], "личное преимущество");
  ok(await after("defender", {}, {}, t => { t.combat.started = false; }), [2, 0], "бой не начат");
  ok(await after("defender", {}, {}, t => { t.combat.active = false; }), [2, 0], "бой не текущий");
  ok(await after("defender", {}, {}, t => { t.combat.combatants.splice(1, 1); }), [2, 0], "защитник вне боя");
  ok(await after("defender", {}, {}, t => { t.combat.combatants.splice(2, 1); }), [2, 0], "атакующий вне боя");
  let t = duel();
  t.result("defender"); t.result("defender"); ok(await t.pool(), [3, 0], "пересчёт той же атаки: один раз");
  t.result("attacker"); ok(await t.pool(), [2, 0], "переброс отнял победу: +1 снят");
  t.result("defender"); ok(await t.pool(), [3, 0], "и вернул");
  t.combat.active = false; t.result("defender"); ok(await t.pool(), [3, 0], "пересчёт после боя не отнимает");
  t.combat.active = true; t.sys.groupAdvantageValues.players = 0; t.result("attacker"); ok(await t.pool(), [0, 0], "ниже нуля не уходит");
  t = duel(); t.add("h2", "handler", {}); t.result("defender"); t.result("defender", { handler: "h2" });
  ok(await t.pool(), [4, 0], "две атаки разом: оба +1 на месте");

  let d = dancing(["failure", 98, -2]); d.reroll("t2", "t1", "success", 7, 7);
  ok(await d.done(), [[false, 7]], "переброс: новая карточка с новым итогом");
  ok([d.card.flags.techniqueReplaced, d.card.content.includes("новой карточке")], [true, true], "старая погашена");
  ok(d.messages.get("c1").system.testMessageUuid, "ChatMessage.t2", "связана с новой проверкой");
  d.reroll("t3", "t2", "failure", 90, -1); ok((await d.done())[1], [true, -1], "второй переброс идёт от новой карточки");
  d.reroll("t4", "t1", "success", 5, 7); ok((await d.done()).length, 2, "погашенная не оживает");
  d = dancing(["success", 60, 1]); d.change("t1", "success", 60, 1, 2); ok(await d.done(), [[false, 2]], "+1 УУ за удачу");
  d = dancing(["success", 60, 1, 4]); d.change("t1", "success", 60, 1, 5); ok(await d.done(), [[false, 2]], "УУ таланта не примешивается");
  d.change("t1", "success", 60, 1, 6); ok((await d.done())[1], [false, 3], "прибавки складываются");
  d = dancing(["success", 60, 1]); d.change("t1", "success", 40, 3); ok(await d.done(), [[false, 3]], "ведущий исправил бросок");
  d = dancing(["success", 60, 1]); d.change("t1", "failure", 60, 1); ok(await d.done(), [[true, 1]], "исправлен исход");
  d = dancing(["success", 60, 1]); d.change("t1", "success", 60, 1); ok(await d.done(), [], "итог прежний: карточка одна");
  d = dancing(["success", 60, 1]); d.add("x", "test", roll("success", 1, 1)); d.change("x", "failure", 99, -5); d.reroll("y", "x", "success", 2, 2);
  ok(await d.done(), [], "проверка без танца");
  d = dancing(["success", 60, 1]); d.reroll("t2", undefined, "success", 7, 7); ok(await d.done(), [], "новая проверка, не переброс");
  const who = async (me, author) => { const x = dancing(["failure", 98, -2], { me }, author); x.reroll("t2", "t1", "success", 7, 7); return (await x.done()).length; };
  ok([await who("pl", "pl"), await who("gm", "pl")], [1, 0], "карточка игрока: делает игрок");
  ok([await who("pl", "gm"), await who("gm", "gm"), await who("gm2", "gm")], [0, 1, 0], "чужая карточка: делает текущий ведущий");
  d = dancing(["failure", 98, -2]); d.card.system.item = null; d.reroll("t2", "t1", "success", 7, 7); ok([await d.done(), d.card.updates], [[], []], "танец удалён: карточку не трогаем");

  const shown = [], h = load(); h.add("o1", "opposed", { updateResultMessage: x => shown.push(x) });
  h.Handler.updateOpposedMessage("7 урона", "o1"); h.Handler.updateOpposedMessage("7", "нет"); ok(shown, ["7 урона"], "урон из меню");
  const own = () => "система"; ok(load({ Handler: class { static updateOpposedMessage = own; } }).Handler.updateOpposedMessage, own, "метод системы не трогаем");
  ok(load({ Handler: null }).errors, [], "нет обработчика");
  console.log(`Все проверки прошли: ${n}`);
})().catch(e => { console.error(e); process.exit(1); });
