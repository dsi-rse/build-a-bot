// Runs a program: walks the Blockly blocks directly (no code generation), so it can pause for the
// user, stream from the LLM, show which block is running, and remember what every block produced.
import * as text from "./text.js";
import { timeNow, calculate } from "./tools.js";
import { complete } from "./openrouter.js";

class Stop { constructor(value) { this.value = value; } }

// hooks: {
//   signal                 AbortSignal (the stop button)
//   ask(prompt) → Promise<string>   show the prompt to the user and wait for a reply
//   onValue(value)         the transcript, as it flows
//   onStream(block, text)  an LLM completion as it grows
//   onResult(block, value) any block's newest output
//   onActive(block, on)    a block starts / finishes running
// }
export class Interpreter {
  constructor(hooks) {
    this.h = hooks;
    this.last = new Map();   // block id -> its last output
  }

  async run(start) {
    try {
      const v = await this.statement(start, "");
      return await this.stack(start.getNextBlock(), v);
    } catch (e) {
      if (e instanceof Stop) return e.value;
      throw e;
    }
  }

  check() {
    if (this.h.signal.aborted) throw new DOMException("stopped", "AbortError");
  }

  record(block, value) {
    this.last.set(block.id, value);
    if (this.h.onResult) this.h.onResult(block, value);
    return value;
  }

  async stack(block, value) {
    for (; block; block = block.getNextBlock()) {
      if (!block.isEnabled()) continue;
      value = await this.statement(block, value);
    }
    return value;
  }

  // a loop's pass: also gives the page a moment, so a loop with nothing to wait for can still be stopped
  async pass(body, value) {
    const v = await this.stack(body, value);
    await new Promise((r) => setTimeout(r, 0));
    this.check();
    return v;
  }

  async statement(b, value) {
    this.check();
    const plain = !["bot_forever", "bot_repeat_until", "bot_if", "bot_if1", "bot_start"].includes(b.type);
    if (plain) this.h.onActive(b, true);
    try {
      let out;
      switch (b.type) {
        case "bot_start": out = await this.str(b, "TEXT", ""); break;
        case "bot_append": out = value + (await this.str(b, "TEXT", value)); break;
        case "bot_replace": out = await this.str(b, "TEXT", value); break;
        case "bot_forever": {
          const body = b.getInputTargetBlock("DO");
          for (;;) { value = await this.pass(body, value); this.record(b, value); }
        }
        case "bot_repeat_until": {
          const body = b.getInputTargetBlock("DO");
          while (!(await this.cond(b, "COND", value))) { value = await this.pass(body, value); this.record(b, value); }
          out = value;
          break;
        }
        case "bot_if1":
        case "bot_if":
          out = await this.stack(b.getInputTargetBlock((await this.cond(b, "COND", value)) ? "DO" : "ELSE"), value);
          break;
        case "bot_stop": throw new Stop(value);
        default: throw this.fail(b, "this block doesn't go in a stack");
      }
      this.record(b, out);
      if (this.h.onValue) this.h.onValue(out);
      return out;
    } finally {
      if (plain) this.h.onActive(b, false);
    }
  }

  fail(block, msg) {
    const e = new Error(msg);
    e.block = block;
    return e;
  }

  // the string from a block's input (an empty slot is "")
  async str(b, name, input) {
    const t = b.getInputTargetBlock(name);
    return t ? this.reporter(t, input) : "";
  }

  async reporter(b, input) {
    this.check();
    let out;
    switch (b.type) {
      case "bot_text": out = b.getFieldValue("TEXT"); break;
      case "bot_input": out = input; break;
      case "bot_join": out = (await this.str(b, "A", input)) + (await this.str(b, "B", input)); break;
      case "bot_trim": out = (await this.str(b, "TEXT", input)).trim(); break;
      case "bot_part": out = text.part(await this.str(b, "TEXT", input), b.getFieldValue("WHICH"), await this.match(b, "MATCH", input)); break;
      case "bot_template": {
        const values = {};
        for (const v of b.vars) values[v] = await this.str(b, "V_" + v, input);
        out = text.fillTemplate(b.getFieldValue("TEMPLATE"), values);
        break;
      }
      case "bot_complete": {
        const prompt = await this.str(b, "TEXT", input);
        const stop = await this.match(b, "STOP", input);
        this.h.onActive(b, true);
        try {
          out = await complete({
            prompt, model: b.getFieldValue("MODEL"), temperature: b.getFieldValue("TEMP"), stop,
            signal: this.h.signal, onText: (t) => this.h.onStream && this.h.onStream(b, t),
          });
        } catch (e) {
          if (e.name === "AbortError") throw e;
          throw this.fail(b, e.message);
        } finally { this.h.onActive(b, false); }
        break;
      }
      case "bot_ask": {
        const prompt = await this.str(b, "TEXT", input);
        this.h.onActive(b, true);
        try { out = await this.h.ask(prompt); } finally { this.h.onActive(b, false); }
        break;
      }
      case "bot_time": out = timeNow(); break;
      case "bot_calc": out = calculate(await this.str(b, "TEXT", input)); break;
      default: throw this.fail(b, "this block doesn't give text");
    }
    return this.record(b, out);
  }

  async match(b, name, input) {
    const t = b.getInputTargetBlock(name);
    if (!t) return null;
    if (t.type === "bot_match") return { str: t.getFieldValue("STR"), word: t.getFieldValue("WORD") === "TRUE", cs: t.getFieldValue("CASE") === "TRUE" };
    if (t.type === "bot_match_or") return { any: [await this.match(t, "A", input), await this.match(t, "B", input)].filter(Boolean) };
    throw this.fail(t, "not a match");
  }

  async cond(b, name, input) {
    const t = b.getInputTargetBlock(name);
    if (!t) throw this.fail(b, "needs a condition");
    let out;
    if (t.type === "bot_test") out = text.test(await this.str(t, "TEXT", input), t.getFieldValue("HOW"), await this.match(t, "MATCH", input));
    else if (t.type === "bot_not") out = !(await this.cond(t, "COND", input));
    else throw this.fail(t, "not a condition");
    this.record(t, out ? "true" : "false");
    return out;
  }
}
