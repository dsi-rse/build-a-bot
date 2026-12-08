// The machine that runs a program, one piece at a time.
//
// A program is the tree of pieces that START feeds: its root is the piece that START's output leads
// to, at the bottom. Every piece in that tree is evaluated once, after the pieces that feed it, inputs
// left to right (which is top to bottom on the screen). A piece whose output feeds several others
// would also be evaluated once (the schedule is memoized), so the same machine works for a DAG.
//
// A piece with a body (repeat) is a function applied to the function in its mouth. The body is
// compiled into a schedule of its own, whose first slot (at the top of the mouth) is bound to the
// transcript going in. Running it pushes a frame; when the body is done, its result goes around
// again in a new frame that *replaces* the old one (a tail call), so repeating forever takes constant
// memory. With a condition in its "until" notch, each time around ends by evaluating the condition
// (its own frame; a slot of it that's fed from above gets the second output, e.g. the Message, of the
// body's last piece), and when it's true, the repeat is done: its output is that time's transcript.
//
// "only last message" is a C too, without a condition: its body runs once, in a frame of its own,
// and its output is the transcript going in plus the last message of the body's result.
//
// "if" is a C (and "if … else" an E, with a second mouth): its predicate, in a notch on the right of
// its top arm, is evaluated first (its own frame; a slot of it that's fed from above gets the second
// output of a piece above the if), and then the function in the first mouth runs (if it's true) or the
// one in the second (if it's false and there is one), in a frame of its own; with nothing to run, the
// transcript goes through as it is.
//
// "append tool result" is control too: if the transcript's last message is a tool call, it runs the
// tool in its gaps with that name in a frame of its own (the tool's slot is bound to the call's
// arguments), and then adds the result. Its hook (its second output) is whether the last message
// wasn't a tool call; when it's the last piece in a repeat's mouth, the hook fills the first empty
// Boolean slot of the condition (or is the condition, if there's none).
//
// Schedules are built with explicit stacks and step() evaluates one piece, so nothing here uses
// JavaScript's own stack in proportion to how long or deep a program runs.
import { paramsOf, hookPairs } from "./pieces.js";
import { addMessage } from "./transcript.js";
import { toolCall, BAD_CALL, UNKNOWN_TOOL } from "./toolcall.js";

const BOUND = -1;       // in a body's schedule: this input is the transcript going into the body
const FROM_ABOVE = -2;  // (while compiling) a slot fed from above
const PRED = -4;        // an if's predicate notch (its predicate has a schedule of its own: node.pred)
// in a condition's schedule: the k-th slot fed from above (left to right) is input fromAbove(k); it
// gets the Message of the k-th piece with one on the body's spine, from the bottom up
const fromAbove = (k) => -100 - k, isFromAbove = (i) => i != null && i <= -100, fromAboveK = (i) => -100 - i;
// in a condition's schedule: an empty Boolean slot that the k-th hook goes into (left to right; the
// hooks on the spine that feeds the condition, from the bottom up: see hookPairs)
const hookIn = (k) => -50 - k, isHookIn = (i) => i != null && i <= -50 && i > -100, hookK = (i) => -50 - i;
const firstTop = (piece) => piece.inputs.findIndex((d) => !d.side && !d.fromAbove);
const predOf = (piece) => piece.inputs.find((d) => d.pred);

// an error at a piece; site is where on it: the name of a slot (or of a C's mouth), "fromAbove" (a slot
// fed by the piece above), "field:NAME" (a parameter's widget), or nothing (the piece)
export class ProgramError extends Error {
  constructor(message, block, site) { super(message); this.block = block; this.site = site; }
}
const MISSING = "missing input!";
// thrown into a piece that's waiting (e.g. for the user) when the program is started over
export class Cancelled extends Error {}

export const findStart = (ws) => ws.getAllBlocks(false).find((b) => b.isStart_);
// the inputs that plug into a piece (not its body, nor its stop condition, nor an if's predicate)
const feeding = (block) => block.piece.inputs.filter((d) => !d.fromAbove && !d.pred).map((d) => block.getInput(d.name));

// The pieces with Messages as second outputs on a spine (following first inputs up from order[i]),
// from the bottom up (or, with hooks, the pieces with hooks). It doesn't go above a C: what's above
// it is the C's business (an if's predicate reads the pieces above the if), and the renderer lines up
// a plug with one slot only.
function spineFrom(order, i, hooks) {
  const out = [];
  while (i != null && i >= 0) {
    const node = order[i], f = firstTop(node.piece), s = node.piece.secondary;
    if (s && (hooks ? s.hook : s.type === "Message")) out.push(i);
    if (node.piece.body || f < 0) break;
    i = node.inputs[f];
  }
  return out;
}
// the empty slots of a condition that hooks go into ("id:name" → k), and whether the first hook is
// the condition itself (in its empty notch)
function hookSlots(c) {
  const pairs = hookPairs(c);
  return { map: new Map(pairs.filter((p) => !p.notch).map((p, k) => [p.block.id + ":" + p.name, k])), notch: pairs.length > 0 && !!pairs[0].notch, hooks: pairs.map((p) => p.hook) };
}

// A schedule: the pieces that `root` needs, in order. With `bind`, the first slot at the top of the
// chain (following first inputs up from the root) is the body's input. `hooks`: the empty slots that
// are filled by hooks ("id:name" → k, see hookSlots).
function compile(root, bind, hooks) {
  const order = [], index = new Map(), stack = [[root, 0]];
  while (stack.length) {
    const top = stack[stack.length - 1], [block, k] = top;
    const inputs = feeding(block);
    if (k < inputs.length) {
      top[1]++;
      const child = inputs[k].connection.targetBlock();
      if (child && !index.has(child.id)) stack.push([child, 0]);
    } else {
      stack.pop();
      index.set(block.id, order.length);
      const node = {
        block, piece: block.piece, params: paramsOf(block),
        inputs: block.piece.inputs.map((d) => {
          if (d.fromAbove) return FROM_ABOVE;
          if (d.pred) return PRED;
          const c = block.getInputTargetBlock(d.name);
          if (!c && hooks && hooks.has(block.id + ":" + d.name)) return hookIn(hooks.get(block.id + ":" + d.name));
          return c ? c.id : null;
        }),
      };
      if (block.piece.body) {
        const inner = block.getInputTargetBlock(block.piece.body.name);
        node.body = inner ? compile(inner, true) : null;
        if (block.piece.stop) {
          const cond = block.getInputTargetBlock(block.piece.stop.name), hs = hookSlots(block);
          node.until = cond ? compile(cond, false, hs.map) : null;
          node.hookUntil = hs.notch;   // (the hook is the condition)
          if (node.body) for (const n of node.body) if (hs.hooks.includes(n.block)) n.hooked = true;
        }
      }
      if (block.piece.orelse) {   // (if … else: the second mouth)
        const inner = block.getInputTargetBlock(block.piece.orelse.name);
        node.orelse = inner ? compile(inner, true) : null;
      }
      const pd = predOf(block.piece);
      if (pd) {   // (if: its predicate; the pieces with hooks above it are already in this schedule)
        const c = block.getInputTargetBlock(pd.name), hs = hookSlots(block);
        node.pred = c ? compile(c, false, hs.map) : null;
        node.hookPred = hs.notch;
        for (const h of hs.hooks) if (index.has(h.id)) order[index.get(h.id)].hooked = true;
      }
      if (block.piece.gaps) {   // its tools, by name (the first one, if two have the same name)
        node.tools = new Map();
        for (const g of block.gapInputs()) {
          const t = g.connection.targetBlock();
          if (t && t.piece && t.piece.tool && !node.tools.has(t.piece.tool)) node.tools.set(t.piece.tool, compile(t, true));
        }
      }
      order.push(node);
    }
  }
  let k = 0;
  for (const node of order) node.inputs = node.inputs.map((id) => (id == null || isHookIn(id) || id === PRED ? id : id === FROM_ABOVE ? fromAbove(k++) : index.get(id)));
  // an if's predicate's slots fed from above get the Messages of the pieces above the if (and its
  // empty Boolean slots their hooks)
  for (const node of order) if (node.pred !== undefined) {
    node.predSpine = spineFrom(order, node.inputs[firstTop(node.piece)]);
    node.predHooks = spineFrom(order, node.inputs[firstTop(node.piece)], true);
  }
  if (bind) {
    // up the spine (first inputs on top) to its top: an empty first slot there is the body's input;
    // on the way, the pieces with Messages as second outputs, from the bottom up (not above a C)
    order.spine = spineFrom(order, order.length - 1);
    order.hookSpine = spineFrom(order, order.length - 1, true);
    let i = order.length - 1;
    for (;;) {
      const node = order[i], f = firstTop(node.piece);
      if (f < 0) break;
      if (node.inputs[f] == null) { node.inputs[f] = BOUND; break; }
      i = node.inputs[f];
    }
  }
  return order;
}

// The first thing missing in a schedule, in running order (bodies and conditions included), as a
// ProgramError. available: how many slots fed from above get something (a condition's: as many as
// there are pieces with Messages as second outputs on its repeat's body's spine).
function check(order, available) {
  for (const node of order) {
    const empty = node.piece.params.find((p) => p.required && node.params[p.name] === "");
    if (empty) throw new ProgramError(empty.required, node.block, "field:" + empty.name);
    const i = node.inputs.findIndex((x) => x == null || (isFromAbove(x) && fromAboveK(x) >= available));
    if (i >= 0) {
      const d = node.piece.inputs[i];
      throw new ProgramError(MISSING, node.block, d.fromAbove ? "fromAbove" : d.name);
    }
    if (node.piece.control === "only_last") {
      if (!node.body) throw new ProgramError(MISSING, node.block, node.piece.body.name);
      check(node.body, 0);
    }
    if (node.piece.control === "repeat") {
      if (!node.body) throw new ProgramError(MISSING, node.block, node.piece.body.name);
      check(node.body, 0);
      if (node.until) check(node.until, node.body.spine.length);
    }
    if (node.piece.control === "if") {   // (in running order: the predicate, then the mouths)
      if (!node.pred && !node.hookPred) throw new ProgramError(MISSING, node.block, predOf(node.piece).name);
      if (node.pred) check(node.pred, node.predSpine.length);
      if (!node.body) throw new ProgramError(MISSING, node.block, node.piece.body.name);
      check(node.body, 0);
      if (node.piece.orelse) {
        if (!node.orelse) throw new ProgramError(MISSING, node.block, node.piece.orelse.name);
        check(node.orelse, 0);
      }
    }
    if (node.tools) for (const t of node.tools.values()) check(t, 0);
  }
}

// kind: "main" (the program), "body" (a time around a repeat), "cond" (its stop condition), "scope"
// (the body of "only last message"), "pred" (an if's predicate), "branch" (the mouth an if runs), or
// "tool" (a tool that "append tool result" calls); owner: the C's or "append tool result"'s node;
// bound: what the body's (or tool's) first slot gets; more: fromAbove (the Messages for a condition),
// hooks (the hooks' values, for a condition, from the bottom up; hookValue, a predicate's that's a hook), entry (the transcript going into "only last message", or
// into an if, for its predicate's frame), count (which
// time around a repeat this is, from 1, for a body and its condition), transcript (going into "add
// tool result")
const frame = (kind, order, owner, bound, more) =>
  ({ kind, order, owner, bound, ...more, values: new Array(order.length), extra: new Array(order.length), next: 0 });

export class Machine {
  // takes a snapshot of the program that START feeds; `outside` is passed to the pieces (see pieces.js)
  constructor(ws, outside) {
    this.outside = outside;
    const start = findStart(ws);
    if (!start) throw new ProgramError("there's no START");
    const main = compile(start.getRootBlock(), false);
    check(main, 0);   // what's missing stops the program before it starts (the first, in running order)
    this.frames = [frame("main", main)];
  }
  get done() {
    const f = this.frames[0];
    return this.frames.length === 1 && f.next >= f.order.length;
  }
  // the value the program ended with (or the latest one in the main line)
  get result() { const f = this.frames[0]; return f.values[f.next - 1]; }
  // one step: evaluates the next piece, enters a body, goes around again, or finishes a repeat;
  // returns { block, value, type }. begin(block) is called first.
  async step(begin) {
    let f;
    for (;;) {
      f = this.frames[this.frames.length - 1];
      if (f.next < f.order.length) break;   // a piece to evaluate
      const last = f.order.length - 1;
      if (f.kind === "body") {
        const node = f.owner;
        if (node.until && !f.checked) {   // evaluate the stop condition (its pieces are the next steps)
          f.checked = true;
          this.frames.push(frame("cond", node.until, node, undefined,
            { fromAbove: node.body.spine.map((i) => f.extra[i]), hooks: node.body.hookSpine.map((i) => f.extra[i]), count: f.count }));
          continue;
        }
        if (begin) begin(node.block);
        return this.endBody(node.hookUntil && f.extra[node.body.hookSpine[0]] === true);
      }
      if (f.kind === "cond") {
        const yes = f.values[last] === true;
        this.frames.pop();
        const node = this.frames[this.frames.length - 1].owner;
        if (begin) begin(node.block);
        return this.endBody(yes);
      }
      if (f.kind === "scope") {   // the transcript going in, and the body's last message
        const node = f.owner, result = f.values[last];
        this.frames.pop();
        if (begin) begin(node.block);
        const out = result.length > f.entry.length ? Object.freeze([...f.entry, result[result.length - 1]]) : f.entry;
        return this.finish(this.frames[this.frames.length - 1], node, out, undefined);
      }
      if (f.kind === "pred") {   // the predicate is done: into the mouth it chooses, or past the if
        const yes = (f.order.length ? f.values[last] : f.hookValue) === true, entry = f.entry;
        this.frames.pop();
        const pf = this.frames[this.frames.length - 1], node = pf.order[pf.next];
        if (begin) begin(node.block);
        const branch = yes ? node.body : node.orelse;
        if (!branch) return this.finish(pf, node, entry, undefined);
        this.frames.push(frame("branch", branch, node, entry));
        return { block: node.block, value: entry, type: "Transcript" };
      }
      if (f.kind === "branch") {   // the mouth's result is the if's output
        const node = f.owner, result = f.values[last];
        this.frames.pop();
        if (begin) begin(node.block);
        return this.finish(this.frames[this.frames.length - 1], node, result, undefined);
      }
      if (f.kind === "tool") {   // the tool's result goes in the transcript
        const result = f.values[last];
        this.frames.pop();
        const pf = this.frames[this.frames.length - 1], node = pf.order[pf.next];
        if (begin) begin(node.block);
        return this.finish(pf, node, addMessage(f.transcript, "ipython", result), false);
      }
      throw new ProgramError("the program is done");
    }
    const node = f.order[f.next];
    if (begin) begin(node.block);
    // (check() has found these before the program started; they're here in case)
    const missing = node.inputs.findIndex((i) => i == null);
    if (missing >= 0) throw new ProgramError(MISSING, node.block, node.piece.inputs[missing].name);
    const lacking = node.inputs.find((i) => isFromAbove(i) && !(f.fromAbove && fromAboveK(i) < f.fromAbove.length));
    if (lacking !== undefined) throw new ProgramError(MISSING, node.block, "fromAbove");
    const args = node.inputs.map((i) => (i === BOUND ? f.bound : isHookIn(i) ? f.hooks[hookK(i)] : isFromAbove(i) ? f.fromAbove[fromAboveK(i)] : f.values[i]));
    if (node.piece.control === "repeat") {   // (its output comes when its condition is true; see above)
      if (!node.body) throw new ProgramError(MISSING, node.block, node.piece.body.name);
      this.frames.push(frame("body", node.body, node, args[0], { count: 1 }));
      return { block: node.block, value: args[0], type: node.piece.body.type };
    }
    if (node.piece.control === "only_last") {
      if (!node.body) throw new ProgramError(MISSING, node.block, node.piece.body.name);
      this.frames.push(frame("scope", node.body, node, args[0], { entry: args[0] }));
      return { block: node.block, value: args[0], type: node.piece.body.type };
    }
    if (node.piece.control === "if") {   // (its predicate is the next steps)
      if (!node.pred && !node.hookPred) throw new ProgramError(MISSING, node.block, predOf(node.piece).name);
      const hooks = node.predHooks.map((i) => f.extra[i]);
      // (a hook in the empty notch is the predicate: a frame with nothing to run)
      this.frames.push(node.pred ? frame("pred", node.pred, node, undefined, { fromAbove: node.predSpine.map((i) => f.extra[i]), hooks, entry: args[0] })
        : frame("pred", [], node, undefined, { hookValue: hooks[0], entry: args[0] }));
      return { block: node.block, value: args[0], type: "Transcript" };
    }
    if (node.piece.control === "count") {   // (in a condition: how many times its repeat has gone around)
      if (f.kind !== "cond") throw new ProgramError("only works in a repeat's \"until\"", node.block);
      return this.finish(f, node, f.count >= node.params.N, undefined);
    }
    if (node.piece.control === "tools") {
      const t = args[0], m = t[t.length - 1], call = toolCall(m ? m.text : "");
      const hooked = !!node.hooked;   // (its hook goes into a condition)
      if (call.none) return this.finish(f, node, hooked ? t : addMessage(t, "ipython", BAD_CALL), true);
      if (call.bad) return this.finish(f, node, addMessage(t, "ipython", BAD_CALL), false);
      const tool = node.tools.get(call.name);
      if (!tool) return this.finish(f, node, addMessage(t, "ipython", UNKNOWN_TOOL), false);
      this.frames.push(frame("tool", tool, node, call.args, { transcript: t }));   // (the tool is the next step)
      return { block: node.block, value: t, type: "Transcript" };
    }
    let value;
    try {
      value = await node.piece.run(args, node.params, this.outside);
    } catch (e) {
      throw e instanceof ProgramError || e instanceof Cancelled ? e : new ProgramError(e.message, node.block);
    }
    return this.finish(f, node, value, node.piece.secondary ? node.piece.secondary.of(value, node.params) : undefined);
  }
  // the piece at f.next is done: its output and second output
  finish(f, node, value, extra) {
    f.extra[f.next] = extra;
    f.values[f.next++] = value;
    return { block: node.block, value, type: node.piece.output.type };
  }
  // the end of a time around a repeat: done (its output goes to the frame below), or around again,
  // in a frame that replaces this one (a tail call)
  endBody(done) {
    const bf = this.frames[this.frames.length - 1], node = bf.owner, result = bf.values[bf.order.length - 1];
    if (!done) {
      this.frames[this.frames.length - 1] = frame("body", node.body, node, result, { count: bf.count + 1 });
      return { block: node.block, value: result, type: node.piece.body.type };
    }
    this.frames.pop();
    return this.finish(this.frames[this.frames.length - 1], node, result, undefined);
  }
}
