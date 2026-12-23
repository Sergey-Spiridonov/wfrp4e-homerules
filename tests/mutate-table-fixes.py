"""Мутации table-fixes.js: каждая поломка должна уронить стенд."""
import os, subprocess, sys, tempfile
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SRC = (ROOT / "scripts/table-fixes.js").read_text(encoding="utf-8")
MUT = [
    ('=== "1")) {', '=== "2")) {'), ("doc?.flags?.babele?.originalName", "null"), (".trim().toLowerCase()));", ".trim()));"),
    ('if (!level) return "";', ""), ("return afterDamage\n", "return !afterDamage\n"), ("sum + (", "0 * sum + ("),
    ("opposedTest?.attackerTest?.actor :", "test?.actor :"), ("!game.user.isGM && !actor.hasPlayerOwner", "false"),
    ("if (!root || root.dataset.homeruleTableFixes) return;", "if (!root) return;"), ("links[links.length - 1]", "links[0]"),
    ("if (!game.settings.get(MODULE, STRIKE_SETTING)) return;", ""), ("!game.settings.get(MODULE, FORTUNE_SETTING) || ", ""),
    (' || message.type !== "test"', ""), ("!effect.disabled && ", ""), ("!test?.failed || ", ""),
    ("test.context?.homeruleBlessing || ", ""), ("!test.actor?.isOwner", "false"), ("message.timestamp < since", "false"),
    ("if (link.dataset.spent) return;", ""), ('link.classList.add("nulled");', ""), ("await effect.delete();", ""),
    ("test.context.homeruleBlessing = true;", ""), ("test.context.fortuneUsedReroll = true;", ""), ("await test.reroll();", ""),
    ("foundry.utils.escapeHTML(actor.name)", "actor.name"), ("!flags?.instantaneous || ", ""), (" || !flags.effectData", ""),
    ("options.skipRegionCheck = true;", ""), ('"shapes", ', ""), ('"elevation", ', ""), ('"levels", ', ""), (', "flags"]', "]"),
]

def run(item):
    i, (old, new) = item
    assert SRC.count(old) == 1, f"мутация {i}: «{old}» встречается {SRC.count(old)} раз"
    with tempfile.TemporaryDirectory() as tmp:
        file = Path(tmp) / "m.js"
        file.write_text(SRC.replace(old, new), encoding="utf-8")
        code = subprocess.run(["node", str(ROOT / "tests/stand-table-fixes.js")], env={**os.environ, "HR_SRC": str(file)}, capture_output=True).returncode
    return i, old, code

sys.stdout.reconfigure(encoding="utf-8")
with ThreadPoolExecutor(6) as pool:
    alive = [(i, old) for i, old, code in pool.map(run, enumerate(MUT)) if code == 0]
print(f"поймано {len(MUT) - len(alive)} из {len(MUT)}", *alive, sep="\n")
sys.exit(bool(alive))
