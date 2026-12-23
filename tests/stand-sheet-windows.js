// Окно листа: метод для PopOut! и раскрытые описания. Без живого мира и зависимостей.
const fs = require("fs"), vm = require("vm"), assert = require("assert"), path = require("path");
const SRC = process.env.HR_SRC || path.join(__dirname, "..", "scripts", "sheet-windows.js");

class El {
  constructor(cls = "", data = {}, kids = []) {
    this.set = new Set(cls.split(" ").filter(Boolean)); this.dataset = data; this.childNodes = []; this.parentElement = null; this.style = {}; this.top = 0;
    this.classList = { contains: c => this.set.has(c), replace: (a, b) => { if (!this.set.has(a)) return false; this.set.delete(a); this.set.add(b); return true; } };
    this.append(...kids);
  }
  append(...kids) { for (const k of kids) { if (k.parentElement) k.parentElement.childNodes = k.parentElement.childNodes.filter(x => x !== k); k.parentElement = this; this.childNodes.push(k); } }
  replaceChildren(...kids) { for (const k of this.childNodes) k.parentElement = null; this.childNodes = []; this.append(...kids); }
  get root() { return this.parentElement ? this.parentElement.root : this; }
  // Как в браузере: прокрутка есть только в документе и упирается в высоту содержимого.
  get offsetHeight() { return (this.set.has("collapsed") ? 0 : this.own ?? 0) + this.childNodes.reduce((s, k) => s + (this.set.has("collapsed") ? 0 : k.offsetHeight), 0); }
  get scrollTop() { return this.root.live ? this.top : 0; }
  set scrollTop(v) { this.top = Math.min(v, this.offsetHeight); }
  one(sel) {
    return sel.trim().split(/\s*,\s*/).some(s => s.startsWith("[")
      ? (m => { const k = m[1].replace(/-(\w)/g, (_, c) => c.toUpperCase()); return k in this.dataset && (m[2] === undefined || this.dataset[k] === m[2]); })(s.match(/^\[data-([\w-]+)(?:='([^']*)')?\]$/))
      : this.set.has(s.slice(1)));
  }
  *all() { for (const k of this.childNodes) { yield k; yield* k.all(); } }
  querySelectorAll(sel) { return [...this.all()].filter(e => e.one(sel)); }
  querySelector(sel) { // «[data-action='groupActions'] i» — единственный составной выбор
    const [a, b] = sel.split(" "); const hit = this.querySelectorAll(a)[0]; return (b ? hit?.childNodes[0] : hit) ?? null;
  }
  closest(sel) { for (let e = this; e; e = e.parentElement) if (e.one(sel)) return e; return null; }
}

function load({ popout = true, own } = {}) {
  const hooks = {}, values = {}, errors = [];
  const Hooks = { on(n, f) { (hooks[n] ||= []).push(f); }, once(n, f) { this.on(n, f); } };
  class ApplicationV2 { bringToFront() { this.front = (this.front ?? 0) + 1; return "front"; } }
  if (own) ApplicationV2.prototype.bringToTop = own;
  const ctx = { Hooks, ApplicationV2, foundry: { applications: { api: { ApplicationV2 } } }, console: { error: (...a) => errors.push(a) },
    game: { modules: new Map([["popout", { active: popout }]]), settings: { register: (m, k, d) => { values[k] = d.default; ctx.def = d; }, get: (m, k) => values[k] } } };
  vm.createContext(ctx); vm.runInContext(fs.readFileSync(SRC, "utf8"), ctx);
  const fire = (n, ...a) => (hooks[n] || []).forEach(f => f(...a));
  fire("init"); fire("setup");
  return { ctx, values, errors, fire, ApplicationV2 };
}

const row = (uuid, h = 10) => { const r = new El("list-row", uuid ? { uuid } : {}, [new El("dropdown-content collapsed")]); r.own = h; return r; };
const part = (name, ...kids) => new El("tab", { applicationPart: name }, kids);
const drop = (root, i = 0) => root.querySelectorAll(".dropdown-content")[i];
const open = (block, text) => { const n = new El("dropdown-container"); n.text = text; n.own = 100; block.replaceChildren(n); block.classList.replace("collapsed", "expanded"); return n; };
const sheet = (...parts) => { const element = new El("sheet", {}, parts); element.live = true; return { element }; };
const rerender = (t, app, ...parts) => { t.fire("preRenderActorSheetV2", app, {}, {}); const before = [...app.element.childNodes]; app.element.replaceChildren(...parts); app.before = before; t.fire("renderActorSheetV2", app, app.element, {}, {}); };

let passed = 0;
const test = (name, f) => { f(); passed++; };

test("bringToTop добавлен и зовёт bringToFront", () => {
  const { ApplicationV2 } = load(); const app = new ApplicationV2();
  assert.strictEqual(app.bringToTop.bind(app)(), "front"); assert.strictEqual(app.front, 1);
  assert(!Object.keys(ApplicationV2.prototype).includes("bringToTop"));
});
test("свой bringToTop не затирается", () => { const own = () => "own"; assert.strictEqual(load({ own }).ApplicationV2.prototype.bringToTop, own); });
test("без PopOut! ядро не трогаем", () => assert.strictEqual(load({ popout: false }).ApplicationV2.prototype.bringToTop, undefined));

test("раскрытое описание переживает перерисовку, соседнее не раскрывается", () => {
  const t = load(), app = sheet(part("combat", row("A"), row("B"))); const node = open(drop(app.element, 1), "ошеломляющее");
  rerender(t, app, part("combat", row("A"), row("B")));
  assert(drop(app.element, 0).set.has("collapsed")); assert(drop(app.element, 1).set.has("expanded"));
  assert.strictEqual(drop(app.element, 1).childNodes[0], node); assert.strictEqual(drop(app.element, 1).style.transition, "");
  rerender(t, app, part("combat", row("A"), row("B"))); assert.strictEqual(drop(app.element, 1).childNodes[0], node, "и вторую");
  assert.deepStrictEqual(t.errors, []);
});
test("порядок строк изменился — описание идёт за предметом", () => {
  const t = load(), app = sheet(part("combat", row("A"), row("B"))); open(drop(app.element, 0), "A");
  rerender(t, app, part("combat", row("B"), row("A")));
  assert(drop(app.element, 0).set.has("collapsed")); assert.strictEqual(drop(app.element, 1).childNodes[0].text, "A");
});
test("свёрнутое вручную остаётся свёрнутым", () => {
  const t = load(), app = sheet(part("combat", row("A"))); open(drop(app.element), "A"); drop(app.element).classList.replace("expanded", "collapsed");
  rerender(t, app, part("combat", row("A"))); assert(drop(app.element).set.has("collapsed"));
});
test("предмет удалён, число его строк изменилось, часть другая", () => {
  const t = load();
  let app = sheet(part("combat", row("A"))); open(drop(app.element), "A"); rerender(t, app, part("combat", row("B"))); assert(drop(app.element).set.has("collapsed"));
  app = sheet(part("combat", row("A"), row("A"))); open(drop(app.element, 1), "A"); rerender(t, app, part("combat", row("A"))); assert(drop(app.element).set.has("collapsed"));
  app = sheet(part("combat", row("A"))); open(drop(app.element), "A"); rerender(t, app, part("magic", row("A"))); assert(drop(app.element).set.has("collapsed"));
  assert.deepStrictEqual(t.errors, []);
});
test("доспех на двух зонах: раскрыта вторая строка", () => {
  const t = load(), app = sheet(part("combat", row("A"), row("A"))); open(drop(app.element, 1), "A"); rerender(t, app, part("combat", row("A"), row("A")));
  assert(drop(app.element, 0).set.has("collapsed")); assert(drop(app.element, 1).set.has("expanded"));
});
test("строка без предмета не угадывается, обзор существа восстанавливается", () => {
  const t = load(), over = () => new El("overview-content", {}, [new El("dropdown-content collapsed")]);
  const app = sheet(part("main", row(null), over())); open(drop(app.element, 0), "?"); open(drop(app.element, 1), "черта");
  rerender(t, app, part("main", row(null), over()));
  assert(drop(app.element, 0).set.has("collapsed")); assert(drop(app.element, 1).set.has("expanded"));
});
test("действия группы раскрыты вместе со стрелкой", () => {
  const t = load(), tab = () => part("combat", new El("", { action: "groupActions" }, [new El("fa-chevron-down")]), new El("group-actions collapsed"));
  const app = sheet(tab()); open(app.element.querySelector(".group-actions"), "действия"); rerender(t, app, tab());
  assert(app.element.querySelector(".group-actions").set.has("expanded")); assert(app.element.querySelector(".fa-chevron-up"));
});
test("прокрутка возвращается и в части листа, и над ней", () => {
  const t = load(), app = sheet(part("combat", row("A"))); app.element.own = 0; open(drop(app.element), "A");
  app.element.childNodes[0].scrollTop = 90; app.element.scrollTop = 80;
  t.fire("preRenderActorSheetV2", app, {}, {}); app.element.replaceChildren(part("combat", row("A"))); app.element.scrollTop = 80; assert.strictEqual(app.element.scrollTop, 10, "без описания лист короче");
  t.fire("renderActorSheetV2", app, app.element, {}, {});
  assert.strictEqual(app.element.childNodes[0].scrollTop, 90); assert.strictEqual(app.element.scrollTop, 80);
});
test("незаменённая часть не трогается, первая отрисовка и выключенная настройка безвредны", () => {
  const t = load(), app = sheet(part("combat", row("A"))); const node = open(drop(app.element), "A");
  t.fire("preRenderActorSheetV2", app, {}, {}); t.fire("renderActorSheetV2", app, app.element, {}, {}); assert.strictEqual(drop(app.element).childNodes[0], node);
  t.fire("preRenderActorSheetV2", { element: null }, {}, {}); t.fire("renderActorSheetV2", sheet(part("x")), null, {}, {});
  t.values.keepDescriptions = false; rerender(t, app, part("combat", row("A"))); assert(drop(app.element).set.has("collapsed"));
  assert.deepStrictEqual(t.errors, []); assert.strictEqual(t.ctx.def.scope, "client");
});
console.log(`прошло ${passed} сценариев окна листа`);
