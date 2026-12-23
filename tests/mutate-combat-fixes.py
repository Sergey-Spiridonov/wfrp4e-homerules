"""Мутации combat-fixes.js: каждая поломка должна уронить стенд."""
import os, subprocess, sys, tempfile
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SRC = (ROOT / "scripts/combat-fixes.js").read_text(encoding="utf-8")
MUT = [
    ("!game.user.isGM || ", ""), (" || !Number.isInteger(changes.round)", ""), ("=== -1) next", "=== 1) next"), ("Math.max(passed, combat.round)", "combat.round"),
    ("else if (!options.direction) next = 0;", ""), ("if (next !== passed) ", ""), ("options.direction === 1 && update.round <=", "update.round <="), ("update.round <= passedRound(combat)", "update.round < passedRound(combat)"),
    ("update.round <= passedRound(combat)", "false"), ("{ ...update, round: 0 }", "{}"), ("round: 0 }", "}"), ('fn.name === "bound updateCombat"', "true"), ("if (!entry) return console", "if (!entry) console"),
    ("  restoreTurns();\n", ""), (".finally(saveTurns)", ""), ("${game.world.id}", ""), ('typeof CombatHelpers === "undefined" ? undefined : ', ""),
    (".filter(([id]) => game.combats.has(id))", ""), ("if (!live) return;", ""), ("!combat || live[id]", "live[id]"), ("!combat || live[id]", "!combat"),
    ("Math.max(combat.round, passedRound(combat))", "combat.round"), ("Math.max(combat.round, passedRound(combat))", "passedRound(combat)"), ("marks.every(round => round <= reached)", "true"),
    ("...Object.values(tracker.startTurn), ", ""), (", ...Object.values(tracker.endTurn)", ""), ("?? {};\n    if", ";\n    if"),
    ("if (!options.direction && combat.getFlag(MODULE, SHOWN)?.length)", "if (false)"), ('effect.system?.condition?.trigger', 'effect.system.condition.trigger'), (' || ["blinded", "deafened"].includes(effect.conditionId)', ""),
    ("queue.splice(index, 1)[0]", "queue[index]"), ("queue.splice(index, 1)[0]", "queue.splice(0)[0]"), ("if (index >= 0) ", ""), ("if (!actor) continue;", ""), ("`${round}:${turn.id}.${effect.id}`", "effect.id"),
    (" && !shown.has(mark(e))", ""), ("turn.token ?? { name: turn.name }", "turn.token"), ("removeCondition: id => actor.removeCondition(id)", ""), ("await check({ round,", "await check({"), ("await combat.setFlag(MODULE, SHOWN, [...shown]);", ";"),
    ("fresh.forEach(e => shown.add(mark(e)));", ""), ("shown.size > before.length && ", ""), ("check && options.direction === 1", "options.direction === 1"), ("check && options.direction === 1 && update.round", "check && update.round"),
    ("options.direction === 1 && update.round && game", "options.direction === 1 && game"), (" && game.users.activeGM?.isSelf", ""), ("activeGM?.isSelf", "activeGM.isSelf"), ("atMost(effects.catch(() => {}))", "atMost(effects)"),
    ("atMost(effects.catch(() => {}))", "effects.catch(() => {})"), ("queue = queue.then(() => ready)", "queue = queue"), ("showConditions(check, combat, round))", "showConditions(check, combat, 0))"),
    ("        .catch(e => console.error(MODULE + \" | состояния в конце раунда не обработаны:\", e));", ";"),
    ("  limitEffectWaiting();\n  const", "  const"), ('"endTurn", "startTurn", "endRound", "startRound"]', '"startTurn", "endRound", "startRound"]'), ('"endTurn", "startTurn", "endRound", "startRound"]', '"endTurn", "endRound", "startRound"]'),
    ('"endTurn", "startTurn", "endRound", "startRound"]', '"endTurn", "startTurn", "startRound"]'), ('"endTurn", "startTurn", "endRound", "startRound"]', '"endTurn", "startTurn", "endRound"]'),
    ("if (!QUEUED.includes(trigger)) return original.call(this, trigger, ...args);", ""), ("Promise.resolve(effect).catch(report)", "Promise.resolve(effect)"), ("Promise.resolve(effect).catch(report)", "effect.catch(report)"),
    ("atMost(Promise.resolve(effect).catch(report))", "Promise.resolve(effect).catch(report)"), ("Promise.race([promise, limit])", "limit"), ("      report(e);\n      return [];", "      return [];"), ("      report(e);\n      return [];", "      throw e;"),
    ("getFlag(MODULE, PASSED) ?? 0", "getFlag(MODULE, PASSED)"),
]

def run(item):
    i, (old, new) = item
    assert SRC.count(old) == 1, f"мутация {i}: «{old}» встречается {SRC.count(old)} раз"
    with tempfile.TemporaryDirectory() as tmp:
        file = Path(tmp) / "m.js"
        file.write_text(SRC.replace(old, new), encoding="utf-8")
        code = subprocess.run(["node", str(ROOT / "tests/stand-combat-fixes.js")], env={**os.environ, "HR_SRC": str(file)}, capture_output=True).returncode
    return i, old, code

sys.stdout.reconfigure(encoding="utf-8")
with ThreadPoolExecutor(6) as pool:
    alive = [(i, old) for i, old, code in pool.map(run, enumerate(MUT)) if code == 0]
print(f"поймано {len(MUT) - len(alive)} из {len(MUT)}", *alive, sep="\n")
sys.exit(bool(alive))
