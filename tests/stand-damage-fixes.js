// Потеря урона и кнопки состояний. Заглушка повторяет порядок действий системы; HR_SYS=<wfrp4e.js> подставляет настоящие методы.
const fs = require("fs"), vm = require("vm"), assert = require("assert"), path = require("path");
const SRC = process.env.HR_SRC || path.join(__dirname, "..", "scripts", "damage-fixes.js");
const wait = (ms = 0) => new Promise(r => setTimeout(r, ms));
let n = 0, finished = false;
process.on("exit", code => { if (!finished && !code) { console.error("Стенд оборвался после проверки", n); process.exitCode = 1; } });
process.on("unhandledRejection", e => { console.error(e); process.exit(1); });
const ok = (value, want, label) => { assert.deepStrictEqual(value, want, label); n++; };

const STUB = `
  async applyDamage(damage, { opposedTest, damageType, loc = "body", weaponProperties = {}, createMessage = false } = {}) {
    if (!damage && !opposedTest?.result.damage?.value) return "<b>Error</b>";
    if (loc == "roll") loc = (await game.wfrp4e.tables.rollTable("hitloc", { hideDSN: true })).result;
    let newWounds = this.status.wounds.value;
    await Promise.all(this.runScripts("preTakeDamage", {}));
    let loss = damage || opposedTest.result.damage.value;
    if (damageType === 0) {
      const { layers } = this.status.armour[loc], ap = { value: 0, ignored: 0, details: [] }, roll = opposedTest?.attackerTest.result, q = weaponProperties.qualities ?? {};
      let zzap = q.zzap ? 1 : 0;
      for (const l of layers) {
        ap.value += l.value; zzap = q.zzap ? 1 : 0;
        if ((roll?.critical && q.impale && l.weakpoints) || ((roll?.roll % 2 == 0 || roll?.critical) && l.partial)) ap.ignored += l.value;
        else if (q.zzap && l.metal) zzap += l.value;
      }
      ap.ignored += zzap; if (zzap) ap.details.push(game.i18n.format("BREAKDOWN.Zzap", { ignored: zzap }));
      this.runScripts("computeTakeDamageModifiers", { opposedTest, weaponProperties, AP: { layers }, modifiers: { ap } });
      loss = Math.max(1, loss - Math.max(0, ap.value - ap.ignored));
      this.lines = ap.details;
    }
    const args = { actor: this, opposedTest, loc, totalWoundLoss: loss, critModifier: 0, abort: false, ward: this.status.ward.value, wardRoll: 5 };
    await Promise.all(this.runScripts("takeDamage", args));
    Hooks.call("wfrp4e:applyDamage", args);
    if (args.abort) return "" + args.abort;
    newWounds -= args.totalWoundLoss;
    let msg = "урон " + args.totalWoundLoss;
    if (newWounds <= 0) msg += '<a class="critical-roll">';
    if (newWounds <= 0) newWounds = 0;
    if (args.ward > 0 && args.wardRoll >= args.ward) return msg;
    if (args.totalWoundLoss > 0) await this.applyEffect({});
    this.update({ "system.status.wounds.value": newWounds });
    if (!createMessage) return msg;
    ChatMessage.create({ content: msg });
  }
  async applyBasicDamage(damage, { damageType, loc = "body", suppressMsg = false } = {}) { return this.applyDamage(damage, { damageType, loc, createMessage: !suppressMsg }); }
  setWounds(val) { return this.update({ "system.status.wounds.value": val }); }
  modifyWounds(val) { return this.setWounds(this.status.wounds.value + val); }`;
const BUTTON = `async _onConditionScript(ev, target) { let combatant = game.combat.combatants.get(target.dataset.combatantId); let effect = combatant.actor.hasCondition(target.dataset.condId); this.update(await effect.scripts[0].execute({ suppressMessage: true })); }`;
const BLEED = `await actor.applyBasicDamage(effect.conditionValue, { damageType: 3, suppressMsg: true }); if (actor.status.wounds.value == 0 && !actor.hasCondition("unconscious")) await actor.addCondition("unconscious"); if (args.suppressMessage) return { content: "кровь" };`;

const sys = process.env.HR_SYS && fs.readFileSync(process.env.HR_SYS, "utf8");
const lines = sys && sys.split(/\r?\n/);
const cut = (head, indent = "  ") => { const i = lines.findIndex(l => l.startsWith(indent + head)), end = indent + "}"; return lines.slice(i, lines.findIndex((l, k) => k > i && l.trimEnd() === end) + 1).join("\n"); };
const METHODS = sys ? ["async applyDamage(", "async applyBasicDamage(", "setWounds(", "modifyWounds("].map(h => cut(h)).join("\n") : STUB;
const CLICK = sys ? cut("static async _onConditionScript(", "    ").replace("static ", "") : BUTTON;
const bleedScript = () => { if (!sys) return BLEED; const q = sys.indexOf("script: `", sys.indexOf('id: "bleeding"')) + 8; let e = q + 1; while (sys[e] !== "`" || sys[e - 1] === "\\") e++; return vm.runInNewContext(sys.slice(q, e + 1)); };

function world({ patch = true, gm = true, broken = {} } = {}) {
  const w = { errors: [], warns: [], chat: [], rolls: 0, socket: [], combats: [], uuids: {}, warnings: [] };
  const events = {};
  const Hooks = { on: (k, f) => (events[k] ||= []).push(f), once: (k, f) => Hooks.on(k, f), call: (k, ...a) => (events[k] || []).forEach(f => f(...a)) };
  class Base { runScripts(k, a) { return this.scripts[k] ? [this.scripts[k](a)] : []; } async update(data = {}, operation) { w.updates = (w.updates || 0) + 1; if (this.beforeWrite) await this.beforeWrite(); await wait(4); if (this.refuse) throw new Error("нет прав"); if ("system.status.wounds.value" in data) this.status.wounds.value = data["system.status.wounds.value"]; this.last = [data, operation]; return this; } }
  const fromUuid = async id => (id && w.uuids[id]) || null;
  const game = { user: { id: "u", isGM: gm }, combats: { find: f => w.combats.find(f) }, get combat() { return w.combats[0] ?? null; }, i18n: { localize: x => x, format: (x, d) => (d?.ignored ? `${x} ${d.ignored}` : x) }, settings: { get: (m, k) => (k === "homebrew" ? {} : false) },
    wfrp4e: { config: { DAMAGE_TYPE: { NORMAL: 0, IGNORE_AP: 1, IGNORE_TB: 2, IGNORE_ALL: 3 } }, utility: { chatDataSetup: content => ({ content }) }, tables: { async rollTable() { w.rolls++; await wait(6); return { result: "head" }; } } } };
  const ctx = vm.createContext({ Hooks, game, fromUuid, setTimeout: (f, ms) => setTimeout(f, ms / 50), clearTimeout, CONFIG: { Actor: {}, ChatMessage: {}, Dice: { randomUniform: () => 0.5 } },
    foundry: { utils: { deepClone: x => (x === undefined ? x : structuredClone(x)), mergeObject: (a, b) => Object.assign(a, b) } }, WFRP_Audio: { PlayContextAudio() {} }, warhammer: { utility: { log() {} } }, getActiveDocumentOwner: () => game.user,
    ChatMessage: { create: async d => { w.chat.push(d.content); } }, ui: { notifications: { error: t => w.warnings.push(t) } }, SocketHandlers: { call: async (...a) => { w.socket.push(a); } }, Roll: class { async roll() { return { total: 9 }; } },
    console: { warn: t => w.warns.push(t), error: (...a) => w.errors.push(a) }, Base });
  const Actor = vm.runInContext(`(class extends Base {\n${METHODS}\n})`, ctx), Message = vm.runInContext(`(class { static ${CLICK} })`, ctx);
  if (broken.damage) delete Actor.prototype.applyDamage;
  if (broken.button) delete Message._onConditionScript;
  ctx.CONFIG.Actor.documentClass = Actor; ctx.CONFIG.ChatMessage.documentClass = Message;
  if (patch) vm.runInContext(fs.readFileSync(SRC, "utf8"), ctx);
  Hooks.call("ready");
  w.Hooks = Hooks; w.Message = Message;
  w.actor = (wounds, name = "Цель") => {
    const have = new Map(), armour = Object.fromEntries(["body", "head"].map(k => [k, { layers: [], value: 0 }]));
    return Object.assign(new Actor(), { type: "npc", name, uuid: name, isOwner: true, prototypeToken: { name }, status: { wounds: { value: wounds }, armour: { ...armour, shield: 0 }, ward: { value: 0 } }, characteristics: { t: { bonus: 0 } }, scripts: {}, have,
hasCondition: id => have.get(id), async addCondition(id) { have.set(id, {}); }, async removeCondition(id) { have.delete(id); }, async applyEffect() { await this.dialog?.(); },
      system: { status: {}, computeCriticalAt(loc, o) { this.asked = [loc, { ...o }]; return { modifier: o.modifier ?? 0, table: "crit" + loc }; } } });
  };
  w.fight = (...actors) => { const list = new Map(actors.map((actor, i) => ["c" + i, { actor }])); const c = { combatants: list }; w.combats.push(c); return c; };
  w.bleeding = (actor, value) => { const run = new (Object.getPrototypeOf(async () => {}).constructor)("args", ...(sys ? [] : ["actor", "effect"]), "game", "Roll", bleedScript()); const effect = { conditionValue: value, name: "Кровь" }; effect.scripts = [{ execute: args => run.call({ actor, effect, script: { message: m => m } }, args, ...(sys ? [] : [actor, effect]), game, ctx.Roll) }]; actor.have.set("bleeding", effect); return effect; };
  w.message = (id = "c0", cond = "bleeding") => { const flags = {}; const m = { id: "m" + Math.random(), content: `<a class="chat-button" data-action="conditionScript" data-combatant-id="${id}" data-cond-id="${cond}">`, updateSource(d) { for (const [k, v] of Object.entries(d)) flags[k] = v; }, getFlag: (mod, k) => flags[`flags.${mod}.${k}`], async update(d) { m.shown = d.content; } }; m.flags = flags; Hooks.call("preCreateChatMessage", m); m.click = () => Message._onConditionScript.call(m, {}, { dataset: { combatantId: id, condId: cond } }); return m; };
  w.dialog = actor => new Promise(open => { actor.dialog = () => { actor.dialog = null; return new Promise(close => open(close)); }; });
  return w;
}
const ALL = { damageType: 3 }, plain = a => a.status.wounds.value;
const opposed = value => ({ result: { hitloc: {}, damage: { value } }, attackerTest: { result: { roll: 11 }, damageEffects: [], message: {}, weapon: {} }, defenderTest: { context: {} } });

(async () => {
  let w, a, close, p, text;
  w = world({ patch: false }); a = w.actor(20); await a.applyDamage(5, ALL); await a.applyDamage(4, ALL); await wait(20); ok(plain(a), 16, "без заплатки урон теряется");

  w = world(); a = w.actor(20); text = await a.applyDamage(5, ALL); ok([plain(a), /5/.test(text), /critical-roll/.test(text)], [15, true, false], "запись закончена к возврату");
  await a.applyDamage(4, ALL); ok(plain(a), 11, "два подряд");
  a = w.actor(24); for (let i = 0; i < 3; i++) await a.applyBasicDamage(8, { damageType: 3, loc: "roll", suppressMsg: true }); ok([plain(a), w.rolls], [0, 3], "три удара со случайным местом, бросок один на удар");
  a = w.actor(20); await Promise.all([a.applyDamage(5, ALL), a.applyDamage(4, ALL), a.applyDamage(3, ALL)]); ok(plain(a), 8, "три одновременно");
  a = w.actor(20); await Promise.all([a.applyDamage(5, { ...ALL, loc: "roll" }), a.applyDamage(4, ALL)]); ok(plain(a), 11, "место удара бросают, пока идёт другой урон");
  a = w.actor(20); const one = opposed(5), two = opposed(4); await Promise.all([a.applyDamage(null, { ...ALL, opposedTest: one }), a.applyDamage(null, { ...ALL, opposedTest: two })]); ok(plain(a), 11, "две встречные проверки");

  // Открытое окно
  a = w.actor(20); let opened = w.dialog(a); p = a.applyDamage(5, ALL); close = await opened; await a.applyDamage(6, ALL); ok(plain(a), 14, "окно открыто, второй удар прошёл"); close(); await p; ok(plain(a), 9, "окно закрыто, оба урона на месте");
  a = w.actor(20); opened = w.dialog(a); p = a.applyDamage(5, ALL); close = await opened; await a.modifyWounds(-7); await a.modifyWounds(3); close(); await p; ok(plain(a), 11, "лечение и снятие при открытом окне");
  a = w.actor(20); opened = w.dialog(a); p = a.applyDamage(5, ALL); close = await opened; await a.setWounds(12); close(); await p; ok(plain(a), 7, "правка здоровья на листе при открытом окне");
  a = w.actor(20); opened = w.dialog(a); p = a.applyDamage(5, ALL); close = await opened; await a.update({ "system.status.wounds.value": 15 }, { x: 1 }); ok(a.last[1], { x: 1 }, "чужая запись с параметрами проходит как есть"); await a.update({ "system.status.wounds.value": 15, name: "Я" }); ok(a.last[0].name, "Я", "запись с другими полями тоже"); close(); await p; ok(plain(a), 10, "и урон потом вычтен");
  const x = w.actor(20, "А"), y = w.actor(20, "Б"); opened = w.dialog(x); p = x.applyDamage(5, ALL); close = await opened; await y.applyDamage(6, ALL); await y.update({ "system.status.wounds.value": 15 }); close(); await p; ok([plain(x), plain(y)], [15, 15], "чужой актёр не задет");
  await x.update({ name: "В" }); await x.update(); ok([x.last[0], plain(x)], [{}, 15], "обычные записи не тронуты");
  await wait(5); await x.update({ "system.status.wounds.value": 3 }); ok(plain(x), 3, "после урона запись снова прямая");

  a = w.actor(20); a.scripts.takeDamage = args => (args.totalWoundLoss === 5 ? wait(30) : null); const slow = a.applyDamage(null, { ...ALL, opposedTest: one }); await a.modifyWounds(-3); await a.applyDamage(null, { ...ALL, opposedTest: two }); await slow; ok(plain(a), 8, "второй урон обогнал первый");
  a = w.actor(20); a.scripts.takeDamage = async () => { await a.setWounds(12); }; await a.applyDamage(5, ALL); ok(plain(a), 7, "скрипт меняет здоровье до расчёта");
  a = w.actor(20); let echo, once = false; a.beforeWrite = () => { if (once) return; once = true; echo = a.update({ "system.status.wounds.value": 15 }); }; await a.applyDamage(5, ALL); await echo; ok(plain(a), 15, "та же запись во время нашей урон не повторяет");

  // Травма
  const link = /critical-roll/;
  a = w.actor(10); text = await a.applyDamage(12, ALL); ok([plain(a), text.match(/critical-roll/g).length], [0, 1], "обычный нуль: одна ссылка");
  text = await a.applyDamage(2, ALL); ok(text.match(/critical-roll/g).length, 1, "по лежащему: одна ссылка");
  a = w.actor(10); opened = w.dialog(a); p = a.applyDamage(5, ALL); close = await opened; await a.applyDamage(8, ALL); close(); text = await p; ok([plain(a), link.test(text), a.system.asked], [0, true, ["body", { modifier: a.system.asked[1].modifier, excessWounds: 3 }]], "добил поздний урон: ссылка есть");
  a = w.actor(10); opened = w.dialog(a); w.chat.length = 0; p = a.applyDamage(5, { ...ALL, createMessage: true }); close = await opened; await a.applyDamage(8, ALL); close(); await p; ok(w.chat.map(t => link.test(t)), [false, true], "ссылка отдельным сообщением");
  a = w.actor(10); w.chat.length = 0; await a.applyBasicDamage(3, ALL); ok(w.chat.length, 1, "лишних сообщений нет");
  a = w.actor(10); opened = w.dialog(a); p = a.applyDamage(5, ALL); close = await opened; await a.modifyWounds(-5); close(); text = await p; ok([plain(a), link.test(text)], [0, true], "ровно в ноль");

  // Без записи
  a = w.actor(10); a.scripts.takeDamage = args => { args.abort = "отменено"; }; ok([await a.applyDamage(5, ALL), plain(a)], ["отменено", 10], "отмена скриптом"); a.scripts = {}; await a.update({ "system.status.wounds.value": 5 }); ok(plain(a), 5, "отменённый урон не висит");
  a = w.actor(10); a.status.ward.value = 3; await a.applyDamage(5, ALL); ok(plain(a), 10, "спасла защита"); 
  ok([/Error/.test(await a.applyDamage(0)), w.rolls, /Error/.test(await a.applyDamage(0, { loc: "roll" })), w.rolls], [true, 4, true, 4], "нет урона: ни записи, ни броска");
  a = w.actor(10); a.scripts.takeDamage = args => { args.totalWoundLoss = 2; }; await a.applyDamage(5, ALL); ok(plain(a), 8, "скрипт уменьшил урон");
  a = w.actor(10); a.scripts.takeDamage = async () => { throw new Error("скрипт"); }; await assert.rejects(a.applyDamage(5, ALL)); n++; a.scripts = {}; await a.applyDamage(5, ALL); ok(plain(a), 5, "после ошибки скрипта всё работает");
  a = w.actor(10); a.refuse = true; text = await a.applyDamage(5, ALL); ok([/5/.test(text), w.errors.length], [true, 1], "запись отклонена: ошибка в журнале"); await assert.rejects(a.modifyWounds(1)); n++; a.refuse = false; await a.applyDamage(5, ALL); ok(plain(a), 5, "и следующая запись проходит");
  a = w.actor(20); let nested = 0; a.beforeWrite = async () => { if (!nested++) await a.applyDamage(3, ALL); }; await a.applyDamage(5, ALL); ok([plain(a) <= 15, nested], [true, 2], "урон внутри записи не вешает очередь");
  a = w.actor(10); const back = await a.modifyWounds(-1); ok(back === a, true, "modifyWounds отдаёт актёра"); ok(w.errors.length, 1, "лишних ошибок нет");

  // Zzap: [слои брони, свойства, бросок, снято из 20, число в подсказке]
  const metal = (value, more) => ({ value, metal: true, source: { name: "броня" }, ...more }), soft = (value, more) => ({ ...metal(value, more), metal: false });
  const zap = async (layers, { qualities = { zzap: {} }, roll = 11, critical = false, patch = true, damage = 20, basic = false } = {}) => {
    const v = world({ patch }), t = v.actor(50), test = opposed(damage); Object.assign(test.attackerTest.result, { roll, critical }); let line, seen = 0;
    t.status.armour.body.layers = layers; t.scripts.computeTakeDamageModifiers = args => { seen++; line = args.modifiers.ap.details.filter(d => /Zzap/.test(d)).map(d => Number(d.split(" ")[1])); };
    await t.applyDamage(basic ? damage : null, { damageType: 0, weaponProperties: { qualities }, ...(basic ? {} : { opposedTest: test }) }); await wait(10);
    ok(seen, 1, "скрипты вызваны один раз"); return [50 - plain(t), ...line];
  };
  ok(await zap([metal(2), metal(2)], { patch: false }), [19, 3], "без заплатки: только последний слой");
  ok(await zap([metal(2), metal(2)]), [20, 5], "два слоя металла");
  ok(await zap([metal(2), metal(1), metal(3)]), [20, 7], "три слоя");
  ok(await zap([metal(2), soft(1)], { patch: false }), [18, 1], "без заплатки: кожа последней отменяет металл");
  ok(await zap([metal(2), soft(3)]), [18, 3], "металл под кожей: от кожи снят 1");
  ok(await zap([soft(3), metal(2)]), [18, 3], "металл поверх кожи: как было");
  ok(await zap([metal(4)]), [20, 5], "один слой: как было");
  ok(await zap([soft(2), soft(2)]), [17, 1], "без металла: как было");
  ok(await zap([]), [20, 1], "без брони");
  ok(await zap([metal(2), metal(2)], { basic: true }), [20, 5], "урон без встречной проверки");
  ok(await zap([metal(2), metal(2)], { qualities: {} }), [16], "обычное оружие броню не игнорирует");
  ok(await zap([metal(2, { partial: true }), metal(1), soft(3)], { roll: 12 }), [18, 2], "неполная броня второй раз не вычтена: чётный бросок");
  ok(await zap([metal(2, { partial: true }), soft(3)], { roll: 11 }), [18, 3], "неполная броня: нечётный бросок");
  ok(await zap([metal(2, { partial: true }), soft(3)], { critical: true }), [18, 1], "неполная броня: критический удар");
  ok(await zap([metal(2, { weakpoints: true }), soft(3)], { qualities: { zzap: {}, impale: {} }, critical: true }), [18, 1], "слабые места: вычтены отдельно");
  ok(await zap([metal(2, { weakpoints: true }), soft(3)], { critical: true }), [18, 3], "слабые места без пронзающего");
  ok(await zap([metal(2, { weakpoints: true }), soft(3)], { qualities: { zzap: {}, impale: {} } }), [18, 3], "слабые места без критического");
  { const v = world(), t = v.actor(9), ap = { ignored: 5, details: ["BREAKDOWN.Zzap 5"] }; t.runScripts("computeTakeDamageModifiers", { weaponProperties: { qualities: { zzap: {} } }, AP: { layers: [metal(2), metal(2)] }, modifiers: { ap } }); ok(ap, { ignored: 5, details: ["BREAKDOWN.Zzap 5"] }, "исправленную систему не трогаем");
    t.runScripts("takeDamage", { weaponProperties: { qualities: { zzap: {} } }, AP: { layers: [metal(2), metal(2)] }, modifiers: { ap: ap.details = ["BREAKDOWN.Zzap 3"] } }); t.runScripts("startTurn"); t.runScripts("computeTakeDamageModifiers", {}); t.runScripts("computeTakeDamageModifiers", { weaponProperties: { qualities: { zzap: {} } } }); n++; }

  // Кровотечение
  w = world({ patch: false }); a = w.actor(1); w.fight(a); w.bleeding(a, 1); await w.message().click(); await wait(20); ok([plain(a), !!a.have.get("unconscious")], [0, false], "без заплатки сознание не теряет");
  w = world(); a = w.actor(1); w.fight(a); w.bleeding(a, 1); let m = w.message(); await m.click(); ok([plain(a), !!a.have.get("unconscious"), typeof m.shown], [0, true, "string"], "на нуле сразу без сознания");
  a = w.actor(3); w.combats.length = 0; w.fight(a); w.bleeding(a, 1); await w.message().click(); ok([plain(a), !!a.have.get("unconscious")], [2, false], "выше нуля в сознании");

  // Кнопки
  w = world({ patch: false }); a = w.actor(9); w.fight(a); w.bleeding(a, 2); m = w.message(); w.combats.length = 0; await assert.rejects(m.click()); n++;
  w = world(); a = w.actor(9); w.uuids["Цель"] = a; w.fight(a); w.bleeding(a, 2); m = w.message(); ok(m.flags, { "flags.wfrp4e-homerules.conditionActor": "Цель" }, "актёр записан"); w.combats.length = 0; await m.click(); ok(plain(a), 7, "бой закончен");
  const other = w.actor(9, "Другой"); w.fight(); w.fight(other); w.bleeding(other, 1); m = w.message(); await m.click(); ok(plain(other), 8, "второй бой");
  w.combats.length = 0; w.fight(a); m = w.message(); w.combats[0].combatants.clear(); await m.click(); ok(plain(a), 5, "бойца убрали");
  w.fight(a); m = w.message(); await Promise.all([m.click(), m.click()]); ok(plain(a), 3, "двойное нажатие"); await m.click(); ok(plain(a), 1, "после завершения кнопка снова жива");
  delete w.uuids["Цель"]; w.combats.length = 0; m = w.message(); ok(m.flags, {}, "неизвестный боец не записан"); await m.click(); ok(w.warnings.length, 1, "актёра нет: предупреждение");
  w.fight(a); a.isOwner = false; await w.message().click(); a.isOwner = true; await w.message("c0", "ablaze").click(); ok([w.warnings.length, plain(a)], [3, 1], "чужой актёр и снятое состояние");
  const e = a.have.get("bleeding"); e.scripts = [{ execute: async () => { throw new Error("скрипт"); } }]; m = w.message(); await assert.rejects(m.click()); n++; w.bleeding(a, 1); await m.click(); ok(plain(a), 0, "после ошибки кнопка не заперта");
  const quiet = { content: undefined, updateSource() { throw new Error("лишнее"); } }; w.Hooks.call("preCreateChatMessage", quiet); w.Hooks.call("preCreateChatMessage", { ...quiet, content: "привет" }); n++;
  w = world({ gm: false }); a = w.actor(9); w.fight(a); w.bleeding(a, 1); m = w.message(); await m.click(); ok([w.socket.length, w.socket[0][0], w.socket[0][1].id === m.id, w.socket[0][1].updateData.content.length > 0, m.shown], [1, "updateMessage", true, true, undefined], "игрок просит ведущего обновить сообщение");

  w = world({ broken: { damage: true } }); ok(w.warns.length, 1, "система без applyDamage"); w = world({ broken: { button: true } }); ok(w.warns.length, 1, "система без кнопки"); w = world(); ok(w.warns.length, 0, "обычно предупреждений нет");
  finished = true; console.log("Урон и кнопки состояний: ок, проверок", n);
})().catch(e => { console.error(e); process.exit(1); });
