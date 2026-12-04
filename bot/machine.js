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
// memory. Schedules are built with explicit stacks and step() evaluates one piece, so nothing here
// uses JavaScript's own stack in proportion to how long or deep a program runs.
import { paramsOf } from "./pieces.js";

const B = window.Blockly;
const BOUND = -1;   // in a body's schedule: this input is the transcript going into the body

export class ProgramError extends Error {
  constructor(message, block) { super(message); this.block = block; }
}
// thrown into a piece that's waiting (e.g. for the user) when the program is started over
export class Cancelled extends Error {}

export const findStart = (ws) => ws.getAllBlocks(false).find((b) => b.isStart_);
const valueInputs = (block) => block.inputList.filter((i) => i.connection && i.connection.type === B.ConnectionType.INPUT_VALUE);
// the inputs that feed a piece (not its body)
const feeding = (block) => valueInputs(block).filter((i) => !(block.piece.body && i.name === block.piece.body.name));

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
        inputs: inputs.map((inp) => { const c = inp.connection.targetBlock(); return c ? c.id : null; }),
      };
      if (block.piece.body) {
        const inner = block.getInputTargetBlock(block.piece.body.name);
        node.body = inner ? compile(inner, true) : null;
      }
      order.push(node);
    }
  }
  for (const node of order) node.inputs = node.inputs.map((id) => (id == null ? null : index.get(id)));
  if (bind) {
    // up the chain's first inputs to the top: an empty first slot there is the body's input
    let node = order[order.length - 1];
    while (node.inputs.length && node.inputs[0] != null) node = order[node.inputs[0]];
    if (node.inputs.length) node.inputs[0] = BOUND;
  }
  return order;
}

const frame = (order, bound, repeat) => ({ order, values: new Array(order.length), next: 0, bound, repeat });

export class Machine {
  // takes a snapshot of the program that START feeds; `outside` is passed to the pieces (see pieces.js)
  constructor(ws, outside) {
    this.outside = outside;
    const start = findStart(ws);
    if (!start) throw new ProgramError("there's no START");
    this.frames = [frame(compile(start.getRootBlock(), false))];
  }
  get done() {
    const f = this.frames[0];
    return this.frames.length === 1 && f.next >= f.order.length;
  }
  // the value the program ended with (or the latest one in the main line)
  get result() { const f = this.frames[0]; return f.values[f.next - 1]; }
  // one step: evaluates the next piece, enters a body, or goes around again; returns
  // { block, value, type }. begin(block) is called first.
  async step(begin) {
    const f = this.frames[this.frames.length - 1];
    if (f.next >= f.order.length) {
      // a body is done: its result goes around again, in a frame that replaces this one
      const result = f.values[f.order.length - 1], r = f.repeat;
      if (begin) begin(r.block);
      this.frames[this.frames.length - 1] = frame(f.order, result, r);
      return { block: r.block, value: result, type: r.piece.body.type };
    }
    const node = f.order[f.next];
    if (begin) begin(node.block);
    const missing = node.inputs.findIndex((i) => i == null);
    if (missing >= 0) {
      const inputs = feeding(node.block), inp = inputs[missing];
      const def = node.piece.inputs.find((p) => p.name === inp.name) || {};
      throw new ProgramError(inputs.length > 1 ? `nothing is plugged into “${def.label || inp.name}”` : "nothing is plugged in on top", node.block);
    }
    const args = node.inputs.map((i) => (i === BOUND ? f.bound : f.values[i]));
    if (node.piece.control === "repeat") {
      if (!node.body) throw new ProgramError("there's nothing in the repeat", node.block);
      f.values[f.next++] = undefined;   // (forever: nothing comes out)
      this.frames.push(frame(node.body, args[0], node));
      return { block: node.block, value: args[0], type: node.piece.body.type };
    }
    let value;
    try {
      value = await node.piece.run(args, node.params, this.outside);
    } catch (e) {
      throw e instanceof ProgramError || e instanceof Cancelled ? e : new ProgramError(e.message, node.block);
    }
    f.values[f.next++] = value;
    return { block: node.block, value, type: node.piece.output.type };
  }
}
