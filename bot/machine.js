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
// body's last piece), and when it's true, the repeat is done: its output is that time's transcript. Schedules are built with explicit stacks and step() evaluates one piece, so nothing here
// uses JavaScript's own stack in proportion to how long or deep a program runs.
import { paramsOf } from "./pieces.js";

const BOUND = -1;       // in a body's schedule: this input is the transcript going into the body
const FROM_ABOVE = -2;  // (while compiling) a slot fed from above
// in a condition's schedule: the k-th slot fed from above (left to right) is input fromAbove(k); it
// gets the second output of the k-th piece with one on the body's spine, from the bottom up
const fromAbove = (k) => -100 - k, isFromAbove = (i) => i != null && i <= -100, fromAboveK = (i) => -100 - i;
const firstTop = (piece) => piece.inputs.findIndex((d) => !d.side && !d.fromAbove);

// an error at a piece; site is where on it: the name of a slot (or of a C's mouth), "fromAbove" (a slot
// fed by the piece above), "field:NAME" (a parameter's widget), or nothing (the piece)
export class ProgramError extends Error {
  constructor(message, block, site) { super(message); this.block = block; this.site = site; }
}
const MISSING = "missing input!";
// thrown into a piece that's waiting (e.g. for the user) when the program is started over
export class Cancelled extends Error {}

export const findStart = (ws) => ws.getAllBlocks(false).find((b) => b.isStart_);
// the inputs that plug into a piece (not its body, nor its stop condition)
const feeding = (block) => block.piece.inputs.filter((d) => !d.fromAbove).map((d) => block.getInput(d.name));

// A schedule: the pieces that `root` needs, in order. With `bind`, the first slot at the top of the
// chain (following first inputs up from the root) is the body's input.
function compile(root, bind) {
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
          const c = block.getInputTargetBlock(d.name);
          return c ? c.id : null;
        }),
      };
      if (block.piece.body) {
        const inner = block.getInputTargetBlock(block.piece.body.name);
        node.body = inner ? compile(inner, true) : null;
        const cond = block.piece.stop && block.getInputTargetBlock(block.piece.stop.name);
        node.until = cond ? compile(cond, false) : null;
      }
      order.push(node);
    }
  }
  let k = 0;
  for (const node of order) node.inputs = node.inputs.map((id) => (id == null ? null : id === FROM_ABOVE ? fromAbove(k++) : index.get(id)));
  if (bind) {
    // up the spine (first inputs on top) to its top: an empty first slot there is the body's input;
    // on the way, the pieces with second outputs, from the bottom up
    order.spine = [];
    let i = order.length - 1;
    for (;;) {
      const node = order[i], f = firstTop(node.piece);
      if (node.piece.secondary) order.spine.push(i);
      if (f < 0) break;
      if (node.inputs[f] == null) { node.inputs[f] = BOUND; break; }
      i = node.inputs[f];
    }
  }
  return order;
}

// The first thing missing in a schedule, in running order (bodies and conditions included), as a
// ProgramError. available: how many slots fed from above get something (a condition's: as many as
// there are pieces with second outputs on its repeat's body's spine).
function check(order, available) {
  for (const node of order) {
    const empty = node.piece.params.find((p) => p.required && node.params[p.name] === "");
    if (empty) throw new ProgramError(empty.required, node.block, "field:" + empty.name);
    const i = node.inputs.findIndex((x) => x == null || (isFromAbove(x) && fromAboveK(x) >= available));
    if (i >= 0) {
      const d = node.piece.inputs[i];
      throw new ProgramError(MISSING, node.block, d.fromAbove ? "fromAbove" : d.name);
    }
    if (node.piece.control === "repeat") {
      if (!node.body) throw new ProgramError(MISSING, node.block, node.piece.body.name);
      check(node.body, 0);
      if (node.until) check(node.until, node.body.spine.length);
    }
  }
}

// kind: "main" (the program), "body" (a time around a repeat), or "cond" (its stop condition)
const frame = (kind, order, repeat, bound, fromAbove) =>
  ({ kind, order, repeat, bound, fromAbove, values: new Array(order.length), extra: new Array(order.length), next: 0 });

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
        const node = f.repeat, result = f.values[last];
        if (node.until && !f.checked) {   // evaluate the stop condition (its pieces are the next steps)
          f.checked = true;
          this.frames.push(frame("cond", node.until, node, undefined, node.body.spine.map((i) => f.extra[i])));
          continue;
        }
        if (begin) begin(node.block);   // around again, in a frame that replaces this one
        this.frames[this.frames.length - 1] = frame("body", node.body, node, result);
        return { block: node.block, value: result, type: node.piece.body.type };
      }
      if (f.kind === "cond") {
        const yes = f.values[last] === true;
        this.frames.pop();
        const bf = this.frames[this.frames.length - 1], node = bf.repeat, result = bf.values[bf.order.length - 1];
        if (begin) begin(node.block);
        if (yes) {   // done: the repeat's output is this time's transcript
          this.frames.pop();
          const pf = this.frames[this.frames.length - 1];
          pf.values[pf.next++] = result;
        } else this.frames[this.frames.length - 1] = frame("body", node.body, node, result);
        return { block: node.block, value: result, type: node.piece.body.type };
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
    const args = node.inputs.map((i) => (i === BOUND ? f.bound : isFromAbove(i) ? f.fromAbove[fromAboveK(i)] : f.values[i]));
    if (node.piece.control === "repeat") {   // (its output comes when its condition is true; see above)
      if (!node.body) throw new ProgramError(MISSING, node.block, node.piece.body.name);
      this.frames.push(frame("body", node.body, node, args[0]));
      return { block: node.block, value: args[0], type: node.piece.body.type };
    }
    let value;
    try {
      value = await node.piece.run(args, node.params, this.outside);
    } catch (e) {
      throw e instanceof ProgramError || e instanceof Cancelled ? e : new ProgramError(e.message, node.block);
    }
    if (node.piece.secondary) f.extra[f.next] = node.piece.secondary.of(value, node.params);
    f.values[f.next++] = value;
    return { block: node.block, value, type: node.piece.output.type };
  }
}
