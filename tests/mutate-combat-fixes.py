"""Мутации combat-fixes.js: каждая поломка должна уронить стенд."""
import os, subprocess, sys, tempfile
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SRC = (ROOT / "scripts/combat-fixes.js").read_text(encoding="utf-8")
MUT = [
    ("!game.user.isGM || ", ""), (" || !Number.isInteger(changes.round)", ""), ("=== -1) next", "=== 1) next"), ("Math.max(passed, combat.round)", "combat.round"),
    ("else if (!options.direction) next = 0;", ""), ("if (next !== passed) ", ""), ("options.direction === 1 && ", ""), ("update.round <= passedRound(combat)", "update.round < passedRound(combat)"),
    ("update.round <= passedRound(combat)", "false"), ("{ ...update, round: 0 }", "{}"), ("round: 0 }", "}"), ('fn.name === "bound updateCombat"', "true"), ("if (!entry) return console", "if (!entry) console"),
    ("  restoreTurns();\n", ""), (".finally(saveTurns)", ""), ("${game.world.id}", ""), ('typeof CombatHelpers === "undefined" ? undefined : ', ""),
    (".filter(([id]) => game.combats.has(id))", ""), ("if (!live) return;", ""), ("!combat || live[id]", "live[id]"), ("!combat || live[id]", "!combat"),
    ("Math.max(combat.round, passedRound(combat))", "combat.round"), ("Math.max(combat.round, passedRound(combat))", "passedRound(combat)"), ("marks.every(round => round <= reached)", "true"),
    ("...Object.values(tracker.startTurn), ", ""), (", ...Object.values(tracker.endTurn)", ""), ("?? {};\n    if", ";\n    if"),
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
