"""Мутации damage-fixes.js: каждая поломка должна уронить стенд."""
import os, subprocess, sys, tempfile
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SRC = (ROOT / "scripts/damage-fixes.js").read_text(encoding="utf-8")
MUT = [
    ("?.find(h => !h.args && h.opposedTest === args.opposedTest)", "?.find(h => !h.args)"), ("!h.args && h.opposedTest", "h.opposedTest"), ("if (hit) hit.args = args;", ""),
    ("Math.max(0, wounds - args.totalWoundLoss)", "wounds - args.totalWoundLoss"), ("atMost(writes.get(actor))", "Promise.resolve()"), ("atMost(writes.get(actor))", "Promise.resolve(writes.get(actor))"),
    ("job.catch(() => {})", "job"), ("writes.set(actor, job.catch(() => {}));", ""), ("!rest.length && ", ""), ("data && Object", "Object"), ("Object.keys(data).length === 1", "true"),
    ("h.args && !h.write", "!h.write"), (" && !h.write", ""), (" && left(h.base, h.args) === data[WOUNDS]", ""), ("return update.call(this, data, ...rest)", "return update.call(this, data)"),
    ("return hit.write = write", "return write"), ("return left(wounds, hit.args);", "return left(hit.base, hit.args);"), ("left(hit.base, hit.args) > 0 && ", ""), (" && left(wounds, hit.args) === 0", ""),
    ("hit.args.totalWoundLoss - wounds", "0"), ("return write(this, wounds => wounds + value);", "write(this, wounds => wounds + value);"), ("wounds => wounds + value", "() => this.status.wounds.value + value - 1"),
    (' && damage) options', ") options"), ('if (options.loc === "roll" && damage)', "if (false)"), ("      await hit.write;\n", ""), ("if (!hit.write) throw e;", ""), ("if (!hit.write) throw e;", "throw e;"),
    ("list.splice(list.indexOf(hit), 1);", ""), ("if (!hit.lateCritical) return message;", ""), ("if (!hit.lateCritical) return message;", "return message;"), ('if (typeof message === "string") return', "if (true) return"),
    ("await ChatMessage.create({ content: link", "({ content: link"), ("hits.get(this) ?? []", "[]"), ("excessWounds: excess", "excessWounds: 0"), ("args.loc, {", '"head", {'),
    ("game.combats.find(combat => combat.combatants.has(id))", "[game.combat].find(combat => combat.combatants.has(id))"), ("message.content?.match", "message.content.match"), ("if (actor) message", "message"),
    ("if (running.has(this.id)) return;", ""), ("    running.delete(this.id);\n", ""), (" ?? await fromUuid(this.getFlag(MODULE, ACTOR))", ""), ("actor?.isOwner && ", "actor && "), ("actor?.isOwner", "actor.isOwner"),
    ("if (!effect) return", "if (!effect)"), ("{ suppressMessage: true }", "{}"), ("if (game.user.isGM) await", "await"), ("if (actor.applyDamage && actor.modifyWounds)", "if (true)"), ("if (message._onConditionScript)", "if (true)"),
    ("qualities?.zzap", "qualities.zzap"), (" || !AP?.layers", ""), ("critical && qualities.impale && layer.weakpoints", "critical && layer.weakpoints"), ("critical && qualities.impale && layer.weakpoints", "qualities.impale && layer.weakpoints"),
    ("(critical || roll % 2 === 0)", "(roll % 2 === 0)"), ("(critical || roll % 2 === 0)", "critical"), (" && layer.partial)", ")"), ("layer.metal && !counted", "!counted"), (" && !counted(layer)", ""), ("values.pop()", "values.at(-1)"),
    ("!missed || index < 0", "!missed"), ("modifiers.ap.ignored += missed;", ""), ("line(1 + last + missed);", "line(1 + last);"), ("opposedTest?.attackerTest.result ?? {}", "opposedTest.attackerTest.result"), ('if (trigger === "computeTakeDamageModifiers") count', "count"), ("  fixZzap(actor);\n", ""),
]

def run(item):
    i, (old, new) = item
    assert SRC.count(old) == 1, f"мутация {i}: «{old}» встречается {SRC.count(old)} раз"
    with tempfile.TemporaryDirectory() as tmp:
        file = Path(tmp) / "m.js"
        file.write_text(SRC.replace(old, new), encoding="utf-8")
        code = subprocess.run(["node", str(ROOT / "tests/stand-damage-fixes.js")], env={**os.environ, "HR_SRC": str(file)}, capture_output=True, timeout=60).returncode
    return i, old, code

sys.stdout.reconfigure(encoding="utf-8")
with ThreadPoolExecutor(6) as pool:
    alive = [(i, old) for i, old, code in pool.map(run, enumerate(MUT)) if code == 0]
print(f"поймано {len(MUT) - len(alive)} из {len(MUT)}", *alive, sep="\n")
sys.exit(bool(alive))
