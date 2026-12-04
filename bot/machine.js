// The machine that runs a program, one piece at a time.
//
// A program is the tree of pieces that START feeds: its root is the piece that START's output leads
// to, at the bottom. Every piece in that tree is evaluated once, after the pieces that feed it, inputs
// left to right (which is top to bottom on the screen). A piece whose output feeds several others
// would also be evaluated once (the schedule is memoized), so the same machine works for a DAG.
//
// The schedule is built with an explicit stack, and step() evaluates one piece, so how deep a program
// goes never uses up JavaScript's stack. (Repetition, when it comes, will be recursive pieces that push
// more work onto the machine; tail calls will replace work rather than add to it.)
import { paramsOf } from "./pieces.js";

const B = window.Blockly;

export class ProgramError extends Error {
  constructor(message, block) { super(message); this.block = block; }
}

// thrown into a piece that's waiting (e.g. for the user) when the program is started over
export class Cancelled extends Error {}

export const findStart = (ws) => ws.getAllBlocks(false).find((b) => b.isStart_);

export class Machine {
  // takes a snapshot of the program that START feeds; `outside` is passed to the pieces (see pieces.js)
  constructor(ws, outside) {
    this.outside = outside;
    const start = findStart(ws);
    if (!start) throw new ProgramError("there's no START");
    const root = start.getRootBlock();
    const order = [], index = new Map(), stack = [[root, 0]];
    while (stack.length) {
      const top = stack[stack.length - 1], [block, k] = top;
      const inputs = valueInputs(block);
      if (k < inputs.length) {
        top[1]++;
        const child = inputs[k].connection.targetBlock();
        if (child && !index.has(child.id)) stack.push([child, 0]);
      } else {
        stack.pop();
        index.set(block.id, order.length);
        order.push({
          block, piece: block.piece, params: paramsOf(block),
          inputs: inputs.map((inp) => { const c = inp.connection.targetBlock(); return c ? c.id : null; }),
        });
      }
    }
    for (const node of order) node.inputs = node.inputs.map((id) => (id == null ? null : index.get(id)));
    this.order = order;
    this.values = new Array(order.length);
    this.next = 0;
  }
  get done() { return this.next >= this.order.length; }
  // evaluates the next piece: { block, value, type }; begin(block) is called first
  async step(begin) {
    const node = this.order[this.next];
    if (begin) begin(node.block);
    const missing = node.inputs.findIndex((i) => i == null);
    if (missing >= 0) {
      const inp = node.piece.inputs[missing];
      throw new ProgramError(node.piece.inputs.length > 1 ? `nothing is plugged into “${inp.label || inp.name}”` : "nothing is plugged in on top", node.block);
    }
    let value;
    try {
      value = await node.piece.run(node.inputs.map((i) => this.values[i]), node.params, this.outside);
    } catch (e) {
      throw e instanceof ProgramError || e instanceof Cancelled ? e : new ProgramError(e.message, node.block);
    }
    this.values[this.next++] = value;
    return { block: node.block, value, type: node.piece.output.type };
  }
}

const valueInputs = (block) => block.inputList.filter((i) => i.connection && i.connection.type === B.ConnectionType.INPUT_VALUE);
