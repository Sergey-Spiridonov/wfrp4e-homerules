"""Мутации test-fixes.js: каждая поломка должна уронить стенд."""
import os, subprocess, sys, tempfile
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SRC = (ROOT / "scripts/test-fixes.js").read_text(encoding="utf-8")
MUT = [
    ("if (!item) return original.apply(this, args);", ""), ("given?.uuid === uuid && ", "given && "), ("item.system.SL.current - given.change", "item.system.SL.current"),
    ("item.system.negativePossible.value ? before : Math.max(0, before)", "before"), ("item.system.negativePossible.value ? before : ", ""),
    ("?.system.SL.current ?? start) - start", "?.system.SL.current ?? start)"), ("fromUuidSync(uuid)?.system", "fromUuidSync(uuid).system"), ("    return result;\n", ""),
    ("if (last && last.id !== this.context.messageId) return last.system.test.updateDispel(dispelTest);", ""), (" = parseInt(dispelTest.result.SL) || 0;", " = 0;"),
    ("this.preData.roll = Math.trunc(this.result.roll);", ""), ("if (dispel === undefined) return computeResult.apply(this, args);", ""), ('isNumber(preData.SL) ? "SL" : "slBonus"', '"slBonus"'),
    ("|| 0) - dispel;", "|| 0);"), ("context.dispelComputed = true;", ""), ("context.unopposed = true;", ""),
    ("preData[field] += dispel;", ""), ("preData.dispel = { ...preData.dispel, SL: dispel };", ""), ("context.unopposed = unopposed;", ""),
    ("SL + (this.context.homeruleDispel ?? 0)", "SL"), ("Number(data.SL) + dispel", "Number(data.SL)"), ("dispel && isNumber(data.SL)", "dispel"), ('value !== null && ', ""),
    ("if (context.messageId) context.edited = true;", "if (false) ;"), ("else context.homeruleIngredient ||= this.hasIngredient;", ""), ("context.edited = edited;", ""),
    (" && this.item.ingredient)", ")"), ("ingredient.call(this) || ", ""), ("message?.type === \"test\" ? message._source.system.testData : undefined", "message._source.system.testData"),
    ("for (let next = message; next; next = nextOf(message.id)) message = next;", ""), (" ?? data?.preData?.options?.[PALM_TAG]", ""), (" || nextOf(message.id)) return;", ") return;"),
    ("latest(game.messages.get(castId))", "game.messages.get(castId)"), ("applied === undefined || ", ""), (" || applied === (parseInt(data.result.SL) || 0)", ""),
    ("game.user.id === warhammer.utility.getActiveDocumentOwner(cast)?.id", "true"), ("if (proto) patch(proto);", "patch(proto);"),
]

def run(item):
    i, (old, new) = item
    assert SRC.count(old) == 1, f"мутация {i}: «{old}» встречается {SRC.count(old)} раз"
    with tempfile.TemporaryDirectory() as tmp:
        file = Path(tmp) / "m.js"
        file.write_text(SRC.replace(old, new), encoding="utf-8")
        code = subprocess.run(["node", str(ROOT / "tests/stand-test-fixes.js")], env={**os.environ, "HR_SRC": str(file)}, capture_output=True).returncode
    return i, old, code

sys.stdout.reconfigure(encoding="utf-8")
with ThreadPoolExecutor(6) as pool:
    alive = [(i, old) for i, old, code in pool.map(run, enumerate(MUT)) if code == 0]
print(f"поймано {len(MUT) - len(alive)} из {len(MUT)}", *alive, sep="\n")
sys.exit(bool(alive))
