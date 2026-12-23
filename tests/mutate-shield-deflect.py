"""Мутации отвода травмы щитом (homerules.js): каждая поломка должна уронить tests/stand.js."""
import os, subprocess, sys, tempfile
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SRC = (ROOT / "scripts/homerules.js").read_bytes().decode().replace("\r\n", "\n")
MUT = [
    ("isShield(item) ? CRIT_SHIELD_SETTING : CRIT_TRAIT_SETTING", "CRIT_TRAIT_SETTING"), ("Math.max(0, damage - durable) }", "damage }"), ("item.isEquipped && shieldState", "shieldState"), ("shieldState(item).left > 0", "true"),
    ("...shields].filter(deflectEnabled)", "...shields]"), ("const max = rating + durable;", "const max = rating;"), ("Math.max(0, before + delta));\n    if (after === before)\n    {\n        return null;\n    }\n    await item.update", "Math.max(0, before + 1));\n    if (after === before)\n    {\n        return null;\n    }\n    await item.update"),
    ("defender?.uuid !== target.uuid", "false"), ("handler?.target?.actor ?? handler?.defender", "handler.target?.actor ?? handler.defender"), ("if (handler.unopposed)", "if (false)"), ("if (!defence)\n", "if (false)\n"), ('!game.settings.get("wfrp4e", "uiaShields") && ', ""),
    ("(defence.weapon ?? defence.item)", "defence.weapon"), ("?.id !== shield.id", "?.id === undefined"), ("shield ? shieldRefusal(message.system.test, actor, trait) : \"\"", "shieldRefusal(message.system.test, actor, trait)"), ("    if (refusal)\n", "    if (false)\n"),
    ("link.dataset.spent || critDeflectedFor(message.id, actor)", "link.dataset.spent"), ("cards.length && !done", "false"), ("&& !protectors.includes(spent)", ""), ("protectors.push(spent);", ""), ("await stepProtectorDamage(trait, card.loc, -1);", "await stepArmourTraitDamage(trait, card.loc, -1);"),
    (" && (!item || deflectEnabled(item))", ""), ("protector && deflectEnabled(protector)", "protector"), ("${shieldState(trait).left}", "${step.max - step.after}"), ("!game.settings.get(MODULE, CRIT_TRAIT_SETTING) && !game", "!game.settings.get(MODULE, CRIT_TRAIT_SETTING) || !game"),
]

def run(item):
    i, (old, new) = item
    assert SRC.count(old) == 1, f"мутация {i}: «{old}» встречается {SRC.count(old)} раз"
    with tempfile.TemporaryDirectory() as tmp:
        file = Path(tmp) / "m.js"
        file.write_text(SRC.replace(old, new), encoding="utf-8")
        code = subprocess.run(["node", str(ROOT / "tests/stand.js")], env={**os.environ, "HR_SRC": str(file)}, capture_output=True, timeout=300).returncode
    return i, old, code

sys.stdout.reconfigure(encoding="utf-8")
with ThreadPoolExecutor(6) as pool:
    alive = [(i, old) for i, old, code in pool.map(run, enumerate(MUT)) if code == 0]
print(f"поймано {len(MUT) - len(alive)} из {len(MUT)}", *alive, sep="\n")
sys.exit(bool(alive))
