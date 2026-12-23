"""Мутации opposed-fixes.js: каждая поломка должна уронить стенд."""
import os, subprocess, sys, tempfile
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SRC = (ROOT / "scripts/opposed-fixes.js").read_text(encoding="utf-8")
MUT = [
    ('type: Boolean, default: true', 'type: Boolean, default: false'), ("...test?.data?.preData?.options, ", ""), (", ...test?.data?.result?.options", ""),
    ("combat.active && ", ""), (" && combat.started", ""), ("combatant.actor?.uuid", "combatant.actor.uuid"),
    ("if (!handler || !defender", "if (!defender"), (' && !defenderTest.context.unopposed', ""), ("!isBatter && ", ""), ("!isTrick && ", ""),
    (" && !optionsOf(defenderTest).preventAdvantage", ""), ("fighting(attackerTest.actor) && ", ""), (" && fighting(defender)", ""),
    ("if (won === awarded) return;", ""), ('if (!won && opposed.result.winner === "defender") return;', ""), ("Math.max(0, ", "("),
    ("(won ? 1 : -1)", "1"), ("await handler.setFlag(MODULE, AWARDED, won);", ""), ("|| !isActiveGM()) return;", ") return;"),
    ('message.type !== "opposed" || ', ""), ("!game.settings.get(MODULE, SETTING) || ", ""), (' || !game.settings.get("wfrp4e", "useGroupAdvantage")', ""),
    ("queue = queue.then(() => settleDefence(message)).catch(report);", "settleDefence(message).catch(report);"),
    ("&& !card.getFlag(MODULE, REPLACED) ", ""), ('=== "failure"', '=== "success"'), ('card.canUserModify(user, "update")', "true"),
    ("return doer?.id === game.user.id;", "return true;"), ('if (typeof dance?._performUsage !== "function" ', "if (false "),
    ("[`flags.${MODULE}.${REPLACED}`]: true", ""), ('["failed", "roll", "baseSL", "SL"].every', '["roll", "baseSL", "SL"].every'),
    ('"baseSL", "SL"].every', '"baseSL"].every'), ("return;\n  const card = danceCard(message.id);", ";\n  const card = danceCard(message.id);"),
    ("now.roll === before.roll && now.baseSL === before.baseSL", "false"), ("(card.system.sl || before.baseSL)", "before.baseSL"), ("+ now.SL - before.SL", ""),
    ("message._source.system.testData?.context?.previousMessage", "0"), (' || typeof handler.updateOpposedMessage === "function"', ""), ("if (!handler || typeof", "if (typeof"), ("?.updateResultMessage?.(text)", "?.updateResultMessage?.()"),
    ("game.messages.get(id)?.system", "game.messages.get(id).system"),
]

def run(item):
    i, (old, new) = item
    assert SRC.count(old) == 1, f"мутация {i}: «{old}» встречается {SRC.count(old)} раз"
    with tempfile.TemporaryDirectory() as tmp:
        file = Path(tmp) / "m.js"
        file.write_text(SRC.replace(old, new), encoding="utf-8")
        code = subprocess.run(["node", str(ROOT / "tests/stand-opposed-fixes.js")], env={**os.environ, "HR_SRC": str(file)}, capture_output=True).returncode
    return i, old, code

sys.stdout.reconfigure(encoding="utf-8")
with ThreadPoolExecutor(6) as pool:
    alive = [(i, old) for i, old, code in pool.map(run, enumerate(MUT)) if code == 0]
print(f"поймано {len(MUT) - len(alive)} из {len(MUT)}", *alive, sep="\n")
sys.exit(bool(alive))
