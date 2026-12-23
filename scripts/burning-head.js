/** Anchored spell line for WFRP 4e / Foundry 14. No damage or conditions are applied. */
(() => {
    const ID = "wfrp4e-homerules";
    const KEY = "burningHeadLine";
    const WIDTH = 2 / 3; // yards; visual footprint of the projectile
    let active = null;
    const pending = new Set();

    function enabled() {
        return Number(game.release?.generation) >= 14 && game.settings.get(ID, KEY)
            && !game.settings.get("wfrp4e", "editionSettings")?.use5e;
    }

    function isHead(item) {
        return item?.type === "spell" && ["горящая голова", "burning head", "the burning head"]
            .includes(item.name?.trim().toLowerCase());
    }

    function geometry(start, angle, length, width) {
        const dx = Math.cos(angle), dy = Math.sin(angle);
        const end = {x: start.x + dx * length, y: start.y + dy * length};
        const nx = -dy * width / 2, ny = dx * width / 2;
        return {start: {...start}, end, width, points: [
            start.x + nx, start.y + ny, end.x + nx, end.y + ny,
            end.x - nx, end.y - ny, start.x - nx, start.y - ny
        ]};
    }

    function fromRegion(region) {
        const shape = region.shapes?.[0];
        const p = shape?.points;
        if (shape?.type !== "polygon" || p?.length !== 8 || !Array.from(p).every(Number.isFinite)) return null;
        return {start: {x: (p[0]+p[6])/2, y: (p[1]+p[7])/2},
            end: {x: (p[2]+p[4])/2, y: (p[3]+p[5])/2},
            width: Math.hypot(p[0]-p[6], p[1]-p[7])};
    }

    function context(message) {
        if (!enabled() || message.isContentVisible === false) return null;
        if (!["test", "magic"].includes(message.type)) return null;
        const test = message.system?.test;
        if (message.type === "test" && test?.result?.castOutcome !== "success") return null;
        if (test?.result?.castOutcome && test.result.castOutcome !== "success") return null;
        const item = test?.spell ?? test?.item ?? message.system?.item;
        const actor = test?.actor ?? message.system?.actor;
        if (!isHead(item) || !actor || (!game.user.isGM && !actor.isOwner)) return null;
        const speaker = test?.context?.speaker?.token ? test.context.speaker : message.speaker;
        let range = message.type === "magic" ? message.system.testData?.range?.value : undefined;
        range ??= test?.result?.overcast?.usage?.range?.current;
        if (range == null || range === "") {
            const text = message.type === "magic" ? message.system.testData?.range?.text : null;
            const formula = text || item.system.computeSpellPrayerFormula?.("range", {actor});
            range = /^\s*(\d+(?:[.,]\d+)?)(?:\s|$)/.exec(String(formula))?.[1]?.replace(",", ".");
        }
        range = Number(range);
        if (!Number.isFinite(range) || range <= 0) return null;
        // A magic-use card and its casting test describe the same cast.
        const castId = message.system?.sourceData?.test || message.id;
        return {item, actor, speaker, range, castId};
    }

    function sourceToken(ctx) {
        if (!canvas.ready || !canvas.scene) return null;
        if (ctx.speaker?.scene && ctx.speaker.scene !== canvas.scene.id) return null;
        if (ctx.speaker?.token) {
            const token = canvas.tokens.get(ctx.speaker.token);
            return token?.actor?.uuid === ctx.actor.uuid ? token : null;
        }
        const tokens = canvas.tokens.placeables.filter(t => t.actor?.uuid === ctx.actor.uuid);
        return tokens.length === 1 ? tokens[0] : null;
    }

    function existing(castId) {
        return canvas.scene?.regions.contents.find(r => r.getFlag(ID, KEY)?.castId === castId);
    }

    function regionData(ctx, token, geo) {
        return {name: ctx.item.name, color: "#ff7030", visibility: 3,
            shapes: [{type: "polygon", points: geo.points, hole: false}],
            flags: {[ID]: {[KEY]: {castId: ctx.castId, sourceToken: token.document.uuid,
                itemUuid: ctx.item.uuid, range: ctx.range, width: WIDTH}}}};
    }

    function targetLine(data, sourceId) {
        const region = new CONFIG.Region.documentClass(data, {parent: canvas.scene});
        const targets = canvas.tokens.placeables.filter(t => t.id !== sourceId && t.actor
            && (game.user.isGM || t.isVisible) && t.document.testInsideRegion(region));
        canvas.tokens.setTargets(targets.map(t => t.id));
    }

    async function animate(region) {
        const geo = fromRegion(region);
        if (!geo) throw new Error("Геометрия линии изменена: нужен прямой четырёхугольник.");
        if (!game.modules.get("sequencer")?.active || !game.modules.get("JB2A_DnD5e")?.active
            || typeof Sequence === "undefined") {
            ui.notifications.info("Линия размещена. Для полёта нужны Sequencer и бесплатная библиотека JB2A.");
            return;
        }
        const pixels = Math.hypot(geo.end.x-geo.start.x, geo.end.y-geo.start.y);
        const duration = Math.min(4500, Math.max(1600, pixels / canvas.grid.size * 100));
        const base = "modules/JB2A_DnD5e/Library/";
        const sequence = new Sequence();
        for (const [file, scale, opacity, z] of [
            ["3rd_Level/Fireball/FireballLoopNoDebris_01_Orange_800x800.webm", 2.2, 0.85, 1],
            ["Generic/Marker/MarkerSkull_01_Dark_Orange_400x400.webm", 1.4, 1, 2]
        ]) {
            sequence.effect().file(base+file).atLocation(geo.start)
                .moveTowards(geo.end, {rotate: false, ease: "linear"})
                .size(geo.width / canvas.grid.size * scale, {gridUnits: true})
                .duration(duration).opacity(opacity).zIndex(z).fadeIn(100).fadeOut(180);
        }
        await sequence.play();
    }

    async function place(message) {
        const ctx = context(message);
        if (!ctx) return;
        if (active || pending.has(ctx.castId)) return;
        const token = sourceToken(ctx);
        if (!token) return ui.notifications.warn("Откройте сцену с жетоном заклинателя из этой карточки.");
        if (existing(ctx.castId)) return ui.notifications.info("Линия уже размещена. Для нового направления удалите прежнюю область; для повтора нажмите «Повторить полёт».");
        if (!CONFIG.Region.documentClass.canUserCreate(game.user)) return ui.notifications.warn("Нет права создавать области. Разместить линию может ведущий.");
        const scene = canvas.scene;
        const initialLayer = canvas.activeLayer;
        const start = {...token.center};
        const pixelsPerYard = canvas.grid.size / canvas.grid.distance;
        const previousTargets = Array.from(game.user.targets).map(t => t.id);
        const graphics = new PIXI.Graphics();
        canvas.controls.addChild(graphics);
        let geo = geometry(start, 0, ctx.range*pixelsPerYard, WIDTH*pixelsPerYard);
        const view = canvas.app.view;
        pending.add(ctx.castId);
        let finished = false;
        const clean = (restore, restoreLayer = true) => {
            if (finished) return;
            finished = true;
            canvas.stage.off("pointermove", move);
            canvas.stage.off("pointerdown", confirm);
            view.removeEventListener("contextmenu", cancel, true);
            document.removeEventListener("keydown", keydown, true);
            Hooks.off("canvasTearDown", teardown);
            graphics.parent?.removeChild(graphics);
            graphics.destroy();
            if (restoreLayer && canvas.scene === scene) initialLayer?.activate();
            if (restore && canvas.scene === scene) canvas.tokens.setTargets(previousTargets);
            pending.delete(ctx.castId);
            active = null;
        };
        const draw = () => {
            graphics.clear().lineStyle(2, 0xff7030, 0.9).beginFill(0xff7030, 0.2)
                .drawPolygon(geo.points).endFill();
            graphics.lineStyle(2, 0xffcc88, 1).moveTo(start.x,start.y).lineTo(geo.end.x,geo.end.y);
            targetLine(regionData(ctx, token, geo), token.id);
        };
        const move = event => {
            event.stopPropagation();
            const point = event.getLocalPosition ? event.getLocalPosition(canvas.controls)
                : event.data.getLocalPosition(canvas.controls);
            let angle = Math.atan2(point.y-start.y, point.x-start.x);
            if (event.shiftKey || event.data?.originalEvent?.shiftKey) angle = Math.round(angle/(Math.PI/12))*Math.PI/12;
            geo = geometry(start,angle,ctx.range*pixelsPerYard,WIDTH*pixelsPerYard);
            draw();
        };
        const cancel = event => {event?.preventDefault?.(); event?.stopPropagation?.(); clean(true);};
        const keydown = event => {if (event.key === "Escape") cancel(event);};
        const teardown = () => clean(false, false);
        const confirm = async event => {
            const button = event.button ?? event.data?.button ?? 0;
            if (button === 2) return cancel(event);
            if (button !== 0 || finished) return;
            event.stopPropagation();
            if (!context(message) || canvas.scene !== scene || sourceToken(ctx) !== token
                || token.center.x !== start.x || token.center.y !== start.y) {
                clean(true);
                return ui.notifications.warn("Жетон или сцена изменились. Разместите линию заново.");
            }
            const data = regionData(ctx, token, geo);
            clean(false);
            pending.add(ctx.castId);
            let region;
            try {
                region = await CONFIG.Region.documentClass.create(data, {parent:scene});
                if (!region) throw new Error("Region creation was cancelled");
                if (region && canvas.scene === scene) await animate(region);
            } catch (error) {
                if (!region && canvas.scene === scene) canvas.tokens.setTargets(previousTargets);
                console.error(ID+" | burning head", error);
                ui.notifications.error(region ? "Линия создана, но анимация не воспроизвелась." : "Не удалось создать линию.");
            } finally {pending.delete(ctx.castId);}
        };
        active = {cancel};
        canvas.regions.activate();
        canvas.stage.on("pointermove", move);
        canvas.stage.on("pointerdown", confirm);
        view.addEventListener("contextmenu", cancel, true);
        document.addEventListener("keydown", keydown, true);
        Hooks.on("canvasTearDown", teardown);
        try {draw();} catch (error) {clean(true); throw error;}
        ui.notifications.info("Начало линии закреплено на заклинателе. Мышь — направление, Shift — шаг 15°, щелчок — подтвердить, Escape или правая кнопка — отменить.");
    }

    function render(message, element) {
        const root = element instanceof HTMLElement ? element : element?.[0];
        const ctx = context(message);
        if (!root || !ctx || root.querySelector(".hr-burning-head")) return;
        const row = document.createElement("div"); row.className="hr-burning-head";
        for (const [label, action] of [
            [`Разместить линию (${ctx.range} ярд.)`, () => place(message)],
            ["Повторить полёт", async () => {
                const current = context(message);
                if (!current) return;
                const region = existing(current.castId);
                if (region) await animate(region);
                else ui.notifications.info("Сначала разместите линию этой карточки.");
            }]
        ]) {
            const button=document.createElement("button"); button.type="button"; button.textContent=label;
            button.addEventListener("click", event => {
                event.preventDefault(); event.stopPropagation();
                Promise.resolve(action()).catch(error => {console.error(ID,error); ui.notifications.error("Не удалось показать линию заклинания.");});
            });
            row.append(button);
        }
        (root.querySelector(".card-buttons") || root).append(row);
    }

    Hooks.once("init", () => game.settings.register(ID,KEY,{
        name:"Горящая голова: линия из карточки заклинания",
        hint:"Foundry 14, WFRP 4e. Направление линии выбирается мышью; начало закреплено на заклинателе. После размещения возможна анимация через Sequencer и бесплатную JB2A. Урон и состояния не применяются.",
        scope:"world",config:true,type:Boolean,default:true,
        onChange: () => active?.cancel()
    }));
    Hooks.on("renderChatMessageHTML",render);
    Hooks.on("renderChatMessage",render);
    // AA 8's documented workflow hook runs before its macro-only branch.
    // Suppress only that workflow's premature macro; never write item flags.
    Hooks.on("aa.preDataSanitize",(handler,data) => {
        if (enabled() && isHead(handler.item) && data.macro?.enable && data.macro.playWhen === "2") {
            handler.runMacro = () => {};
        }
    });
    Hooks.once("ready",() => {
        const mod=game.modules.get(ID); mod.api ??= {};
        mod.api.burningHead={enabled,isHead,geometry,fromRegion,context,sourceToken,regionData,place,animate};
    });
})();
