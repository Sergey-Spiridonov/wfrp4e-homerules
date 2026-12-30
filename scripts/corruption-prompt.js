/**
 * Удобство 11. Оскверняющее воздействие в чат — окно ведущего.
 *
 * Спрашивает степень, навык и источник, затем публикует штатную карточку системы
 * с кнопкой сопротивления. Проверку и начисление скверны ведёт сама система.
 *
 * Степень и навык передаются локализованными: система сравнивает их с переводом
 * CORRUPTION.* и NAME.*. С ключом «minor» в русском мире карточка появилась бы,
 * но провал не дал бы скверны.
 *
 * Файл ничего не делает при загрузке, кроме записи в api, поэтому макрос может
 * подключить его через import() без обновления страницы.
 */
const STRENGTHS = [
    { id: "Minor", label: "Слабое (до 1 пункта скверны)" },
    { id: "Moderate", label: "Сильное (до 2 пунктов скверны)" },
    { id: "Major", label: "Мощное (до 3 пунктов скверны)" }
];
const SKILLS = [
    { id: "", label: "На выбор игрока" },
    { id: "Endurance", label: "Стойкость: воздействие на тело" },
    { id: "Cool", label: "Хладнокровие: воздействие на дух" }
];

const options = list => list.map(({ id, label }) => `<option value="${id}">${label}</option>`).join("");

/** Опубликовать карточку. strength: Minor, Moderate, Major; skill: Endurance, Cool или пусто. */
export function postCorruption({ strength, skill = "", source = "" })
{
    const model = CONFIG.ChatMessage.dataModels?.corruption;
    if (typeof model?.createCorruptionMessage !== "function")
    {
        ui.notifications.error("Система не дала карточку оскверняющего воздействия.");
        return false;
    }
    if (!STRENGTHS.some(entry => entry.id === strength))
    {
        ui.notifications.error("Неизвестная степень оскверняющего воздействия.");
        return false;
    }
    const text = String(source ?? "").trim();
    model.createCorruptionMessage(
        game.i18n.localize("CORRUPTION." + strength).toLowerCase(),
        { skill: skill ? game.i18n.localize("NAME." + skill) : undefined, source: text },
        // Подзаголовок карточки выводится как HTML.
        { flavor: foundry.utils.escapeHTML(text) }
    );
    return true;
}

export async function openCorruptionPrompt()
{
    if (!game.user.isGM)
    {
        ui.notifications.warn("Оскверняющее воздействие объявляет ведущий.");
        return false;
    }
    const chosen = await foundry.applications.api.DialogV2.prompt({
        window: { title: "Оскверняющее воздействие" },
        content: `
            <div class="form-group"><label>Степень</label>
                <select name="strength" autofocus>${options(STRENGTHS)}</select></div>
            <div class="form-group"><label>Проверка</label>
                <select name="skill">${options(SKILLS)}</select></div>
            <div class="form-group"><label>Источник</label>
                <input type="text" name="source" placeholder="необязательно, увидят игроки"></div>`,
        ok: {
            label: "В чат",
            callback: (event, button) => ({
                strength: button.form.elements.strength.value,
                skill: button.form.elements.skill.value,
                source: button.form.elements.source.value
            })
        },
        rejectClose: false
    });
    return chosen?.strength ? postCorruption(chosen) : false;
}

Hooks.once("ready", () =>
{
    const module = game.modules.get("wfrp4e-homerules");
    if (module)
    {
        module.api = { ...(module.api ?? {}), openCorruptionPrompt, postCorruption };
    }
});
