// Танцы с мечом, урон из меню чата. Без живого мира и зависимостей.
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

/* Танцы */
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
