/** Стенд окна «Оскверняющее воздействие»: node tests/stand-corruption-prompt.js */
const fs = require("fs"), path = require("path"), assert = require("assert");
const ru = { "CORRUPTION.Minor": "слабый", "CORRUPTION.Moderate": "сильный", "CORRUPTION.Major": "мощный", "NAME.Endurance": "Стойкость", "NAME.Cool": "Хладнокровие" };
let posted = [], errors = [], warns = [], answer = null, dialogs = 0, ready;
const module_ = { api: { old: 1 } };
globalThis.Hooks = { once: (name, fn) => { if (name === "ready") ready = fn; } };
globalThis.ui = { notifications: { error: m => errors.push(m), warn: m => warns.push(m) } };
globalThis.game = { user: { isGM: true }, i18n: { localize: k => ru[k] ?? k }, modules: { get: () => module_ } };
globalThis.CONFIG = { ChatMessage: { dataModels: { corruption: { createCorruptionMessage: (...a) => posted.push(a) } } } };
globalThis.foundry = {
    utils: { escapeHTML: s => s.replace(/&/g, "&amp;").replace(/</g, "&lt;") },
    applications: { api: { DialogV2: { prompt: async cfg => {
        dialogs++;
        if (!answer) return null;
        const elements = Object.fromEntries(Object.entries(answer).map(([k, value]) => [k, { value }]));
        return cfg.ok.callback({}, { form: { elements } });
    } } } }
};
(async () => {
    const src = fs.readFileSync(path.join(__dirname, "../scripts/corruption-prompt.js"), "utf8");
    const m = await import("data:text/javascript;base64," + Buffer.from(src).toString("base64"));
    let n = 0;
    const test = async (name, fn) => { posted = []; errors = []; warns = []; dialogs = 0; answer = null; await fn(); n++; console.log("ок:", name); };
    await test("api дополняется, а не затирается", () => { ready(); assert(module_.api.old && module_.api.openCorruptionPrompt && module_.api.postCorruption); });
    for (const [id, word] of [["Minor", "слабый"], ["Moderate", "сильный"], ["Major", "мощный"]])
        await test("степень " + id + " уходит переводом", async () => { answer = { strength: id, skill: "", source: "" }; assert(await m.openCorruptionPrompt()); assert.strictEqual(posted.length, 1); assert.strictEqual(posted[0][0], word); assert.strictEqual(posted[0][1].skill, undefined); });
    for (const [id, word] of [["Endurance", "Стойкость"], ["Cool", "Хладнокровие"]])
        await test("навык " + id + " уходит переводом", async () => { answer = { strength: "Minor", skill: id, source: "" }; await m.openCorruptionPrompt(); assert.strictEqual(posted[0][1].skill, word); });
    await test("источник обрезан и обезврежен", async () => { answer = { strength: "Minor", skill: "", source: " <b>камень " }; await m.openCorruptionPrompt(); assert.strictEqual(posted[0][1].source, "<b>камень"); assert.strictEqual(posted[0][2].flavor, "&lt;b>камень"); });
    await test("закрытое окно ничего не публикует", async () => { assert.strictEqual(await m.openCorruptionPrompt(), false); assert.strictEqual(posted.length, 0); });
    await test("игроку окно не открывается", async () => { game.user.isGM = false; answer = { strength: "Minor", skill: "", source: "" }; await m.openCorruptionPrompt(); game.user.isGM = true; assert(!dialogs && !posted.length && warns.length); });
    await test("неизвестная степень — ошибка", () => { assert.strictEqual(m.postCorruption({ strength: "minor" }), false); assert(errors.length && !posted.length); });
    await test("нет карточки в системе — ошибка", () => { const keep = CONFIG.ChatMessage.dataModels; CONFIG.ChatMessage.dataModels = {}; assert.strictEqual(m.postCorruption({ strength: "Minor" }), false); CONFIG.ChatMessage.dataModels = keep; assert(errors.length); });
    console.log("Прошло: " + n);
})().catch(e => { console.error(e); process.exit(1); });
