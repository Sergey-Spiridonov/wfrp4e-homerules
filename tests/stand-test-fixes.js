// Продолжительные проверки, развеивание, ингредиенты. Заглушки повторяют поведение wfrp4e 10.2.1 вместе с ошибками.
const fs = require("fs"), vm = require("vm"), assert = require("assert"), path = require("path");
const SRC = process.env.HR_SRC || path.join(__dirname, "..", "scripts", "test-fixes.js");
const wait = () => new Promise(r => setTimeout(r, 2)), copy = o => structuredClone(o);
let n = 0;
const ok = (value, want, label) => { assert.deepStrictEqual(value, want, label); n++; };

function world({ me = "gm", rolls = true } = {}) {
  const hooks = {}, contents = [], errors = [], dice = [], w = { contents, errors, dice, calls: 0 };
  const Hooks = { on(k, f) { (hooks[k] ||= []).push(f); }, once(k, f) { this.on(k, f); } };
  const fire = (k, ...a) => (hooks[k] || []).forEach(f => f(...a));
  const get = id => contents.find(m => m.id === id);
  w.herb = { left: 5 };
  class TestWFRP {
    constructor(data) { this.data = data; }
    get preData() { return this.data.preData; } get result() { return this.data.result; }
    get context() { return this.data.context; } get options() { return this.preData.options; }
    get message() { return get(this.context.messageId); }
    async roll() {
      this.data.result = {}; this.result.roll = isNaN(this.preData.roll) ? dice.shift() : this.preData.roll;
      await this.computeResult(); await this.postTest(); this.save();
    }
    save() {
      let m = this.message;
      if (m) { m._source.system.testData = copy(this.data); return fire("updateChatMessage", m, {}, {}, "gm"); }
      const C = this.constructor;
      m = { id: this.context.messageId = "m" + contents.length, type: "test", _source: { system: { testData: copy(this.data) } } };
      m.system = { get test() { return new C(copy(m._source.system.testData)); } };
      contents.push(m);
      if (this.context.dispel) get(this.context.dispel).system.test.updateDispel(m.system.test);
    }
    async computeResult() {
      const p = this.preData, base = Math.floor(p.target / 10) - Math.floor(this.result.roll / 10);
      let SL = Number.isFinite(p.SL) ? p.SL : base + p.slBonus;
      if (this.result.roll <= 5 && SL < 1 && !this.context.unopposed) SL = 1;
      this.result.SL = (SL > 0 ? "+" : "") + SL;
    }
    async postTest() { if (this.options.extended) await this.handleExtendedTest(); }
    async handleExtendedTest() {
      const s = w.item?.system; if (!s) return;
      const SL = Number(this.result.SL);
      if (s.failingDecreases || SL > 0) s.SL.current += SL;
      if (!s.negativePossible.value && s.SL.current < 0) s.SL.current = 0;
      if (s.SL.current >= s.SL.target) { if (s.completion === "reset") s.SL.current = 0; if (s.completion === "remove") w.item = null; }
      return "зачтено";
    }
    reroll() { this.context.previousMessage = this.context.messageId; this.context.reroll = true; delete this.preData.roll; delete this.preData.SL; this.context.messageId = ""; return this.roll(); }
    addSL(SL) { this.preData.SL = Math.trunc(this.result.SL) + SL; this.preData.slBonus = 0; this.preData.roll = this.result.roll; return this.roll(); }
    edit(data) { Object.assign(this.preData, data); this.context.edited = true; return this.roll(); }
  }
  class CastTest extends TestWFRP {
    get item() { return { ingredient: w.herb }; }
    get hasIngredient() { return Boolean(w.herb) && w.herb.left > 0; }
    async computeResult() {
      w.calls++;
      if (w.fail) throw new Error("сбой расчёта");
      if (this.preData.dispel && !this.context.dispelComputed) { this.preData.slBonus -= parseInt(this.preData.dispel.SL); this.context.dispelComputed = true; }
      await super.computeResult();
      if (this.preData.dispel) { this.result.dispel = this.preData.dispel; this.result.dispel.SL *= -1; }
      this.result.safe = this.hasIngredient;
    }
    async postTest() { if (this.hasIngredient && w.herb.left > 0 && !this.context.edited && !this.context.reroll) w.herb.left--; }
    updateDispel(t) { this.preData.dispel = t.result; this.preData.roll = this.result.roll; this.context.dispelComputed = false; this.roll(); }
  }
  class WomCastTest extends CastTest {}
  const ctx = vm.createContext({ Hooks, console: { error: (...a) => errors.push(a) }, fromUuidSync: () => w.item,
    warhammer: { utility: { getActiveDocumentOwner: () => ({ id: "gm" }) } },
    game: { user: { id: me }, messages: { contents, get }, wfrp4e: rolls ? { rolls: { TestWFRP, CastTest } } : undefined } });
  vm.runInContext(fs.readFileSync(SRC, "utf8"), ctx); fire("ready");
  const make = async (C, roll, target, preData = {}, context = {}) => { dice.push(roll); await new C({ preData: { target, slBonus: 0, options: {}, ...preData }, result: {}, context }).roll(); await wait(); return contents.at(-1); };
  w.cast = (roll = 14, pre, target = 70) => make(WomCastTest, roll, target, { cast: true, ...pre });
  w.dispel = (m, roll) => make(TestWFRP, roll, 70, {}, { dispel: m.id });
  w.palm = async (m, roll) => { const p = await make(TestWFRP, roll, 70, { options: { homerulesPalmDispel: m.id } }); m.system.test.updateDispel(p.system.test); await wait(); return p; };
  w.extended = (roll) => make(TestWFRP, roll, 70, { options: { extended: "x" } });
  w.plus = async m => { m.system.test.addSL(1); await wait(); };
  w.again = async (m, roll) => { dice.push(roll); m.system.test.reroll(); await wait(); return contents.at(-1); };
  w.edit = async (m, d) => { m.system.test.edit(d); await wait(); };
  w.spell = () => { const r = contents.filter(m => m._source.system.testData.preData.cast).at(-1)._source.system.testData.result; return [Number(r.SL), r.dispel && r.dispel.SL + 0]; };
  w.fire = fire;
  return w;
}
const item = (current = 0, o = {}) => ({ system: { SL: { current, target: o.target ?? 10 }, failingDecreases: o.decreases ?? true, negativePossible: { value: Boolean(o.negative) }, completion: o.completion },
  async update(d) { await null; this.system.SL.current = d["system.SL.current"]; } });

(async () => {
  let w, c, d, m;
  /* Продолжительные */
  const start = (...a) => { w = world(); w.item = item(...a); }, now = () => w.item?.system.SL.current;
  start(); m = await w.extended(41); ok(now(), 3, "первый зачёт"); await w.plus(m); ok(now(), 4, "+1 УУ"); await w.plus(m); ok(now(), 5, "ещё +1 УУ");
  start(); m = await w.extended(41); await w.extended(51); await w.plus(m); ok(now(), 6, "чужая проверка между ними цела");
  start(1); m = await w.extended(99); ok(now(), 0, "не ниже нуля"); await w.again(m, 51); ok(now(), 3, "вернулось столько, сколько отняли");
  start(0, { negative: true }); m = await w.extended(99); await w.again(m, 51); ok(now(), 2, "отрицательное накопление");
  start(0, { negative: true }); m = await w.extended(41); w.item.system.SL.current = 1; await w.plus(m); ok(now(), 2, "уходит ниже нуля, если можно");
  start(); m = await w.extended(41); w.item.system.SL.current = 1; await w.plus(m); ok(now(), 4, "и не уходит, если нельзя");
  start(0, { decreases: false }); m = await w.extended(99); await w.again(m, 51); ok(now(), 2, "провал не отнимал");
  start(7, { completion: "reset" }); m = await w.extended(41); ok(now(), 0, "сброс"); await w.plus(m); ok(now(), 0, "после сброса заново не копится");
  start(7, { target: 11, completion: "remove" }); m = await w.extended(41); await w.plus(m); ok(w.item, null, "+1 УУ завершает"); await w.plus(m); ok(w.errors, [], "предмета уже нет");
  start(); m = await w.extended(41); const t = m.system.test; t.context.homeruleExtended.uuid = "другая"; await t.handleExtendedTest(); ok(now(), 6, "другая проверка не отменяет эту");
  ok(await t.handleExtendedTest(), "зачтено", "ответ системы передан");

  /* Развеивание */
  const fight = async (roll, pre) => { w = world(); c = await w.cast(14, pre); d = roll && await w.dispel(c, roll); };
  await fight(41); ok(w.spell(), [3, -3], "вычли");
  await w.plus(d); ok(w.spell(), [2, -4], "+1 УУ развеивающему"); await w.plus(c); ok(w.spell(), [3, -4], "+1 УУ заклинателю");
  await fight(); await w.plus(c); await w.dispel(c, 21); ok(w.spell(), [2, -5], "после +1 УУ заклинателя");
  await fight(90); ok(w.spell(), [8, 2], "неудачное развеивание"); d = await w.again(d, 31); ok(w.spell(), [2, -4], "переброс развеивания"); await w.plus(d); ok(w.spell(), [1, -5], "и +1 УУ к нему");
  await fight(41); m = d; await w.again(d, 21); await w.edit(m, { roll: 41 }); ok(w.spell(), [1, -5], "прежняя карточка развеивания не возвращается");
  await fight(41); await w.again(c, 24); ok(w.spell(), [2, -3], "переброс заклинания"); await w.again(d, 51); ok(w.spell(), [3, -2], "развеивание находит новую карточку");
  await fight(41); await w.again(c, 24); await w.plus(d); ok(w.spell(), [1, -4], "и +1 УУ находит"); await w.edit(d, { SL: 3, roll: 41 }); ok(w.spell(), [2, -3], "и правка обратно");
  await fight(41); await w.plus(c); await w.again(c, 24); ok(w.spell(), [2, -3], "+1 УУ, затем переброс заклинания");
  await fight(41); await w.edit(c, { SL: 1, roll: 14 }); ok(w.spell(), [1, -3], "ведущий выставил УУ"); await w.edit(c, { SL: null, target: 80 }); ok(w.spell(), [4, -3], "ведущий сменил порог");
  await fight(41, { slBonus: 2 }); ok(w.spell(), [5, -3], "бонус таланта");
  w = world(); c = await w.cast(3, {}, 60); await w.dispel(c, 1); ok(w.spell(), [-1, -7], "бросок 03 развеиванию не помеха");
  await fight(14); await w.plus(c); ok(w.spell(), [1, -6], "порядок не важен");
  await fight(71); ok(w.spell(), [6, 0], "развеивание на 0"); await w.plus(d); ok(w.spell(), [5, -1], "+1 УУ к нулю");
  w = world(); c = await w.cast(); d = await w.palm(c, 41); ok(w.spell(), [3, -3], "Длань"); await w.plus(d); ok(w.spell(), [2, -4], "+1 УУ Длани");
  await fight(41); let calls = w.calls; await w.edit(d, { roll: 41 }); ok(w.calls, calls, "УУ прежний: заклинание не пересчитываем");
  await fight(); m = await w.dispel(await w.cast(24), 41); calls = w.calls; m._source.system.testData.context.dispel = c.id; w.fire("updateChatMessage", m); await wait(); ok(w.calls, calls, "ещё не развеивали: ждём карточку");
  w.fire("updateChatMessage", { id: "z", type: "base", _source: {} }); m._source.system.testData.context.dispel = "нет"; w.fire("updateChatMessage", m); ok(w.errors, [], "обычные сообщения и удалённое заклинание");
  w = world({ me: "pl" }); c = await w.cast(); d = await w.dispel(c, 41); await w.plus(d); ok(w.spell(), [3, -3], "чужой клиент не пересчитывает");
  await fight(41); m = c.system.test; w.fail = true; await assert.rejects(m.computeResult()); ok([m.preData.slBonus, m.preData.dispel.SL, m.context.unopposed], [0, 3, undefined], "сбой расчёта не портит данные");

  /* Ингредиент */
  await fight(41); await w.plus(c); ok(w.herb.left, 4, "тратится один");
  await w.edit(c, { roll: 14 }); ok([w.herb.left, c._source.system.testData.context.edited], [4, true], "правка ведущего");
  await fight(41); ok(c._source.system.testData.context.edited, undefined, "пометка правки не остаётся");
  w = world(); w.herb.left = 1; c = await w.cast(); await w.dispel(c, 41); ok([w.herb.left, c._source.system.testData.result.safe], [0, true], "последний ингредиент защищает");
  w = world(); w.herb.left = 0; c = await w.cast(); w.herb.left = 3; await w.dispel(c, 41); ok(w.herb.left, 3, "появившийся позже не тратится");
  w = world(); w.herb.left = 0; c = await w.cast(); await w.dispel(c, 41); ok(c._source.system.testData.result.safe, false, "без ингредиента защиты нет");
  w = world(); w.herb.left = 1; c = await w.cast(); w.herb = null; await w.dispel(c, 41); ok(c._source.system.testData.result.safe, false, "ингредиент сняли с заклинания");
  ok(world({ rolls: false }).errors, [], "нет классов системы");
  console.log(`Все проверки прошли: ${n}`);
})().catch(e => { console.error(e); process.exit(1); });
