// Example programs, in Blockly's JSON serialization, built with a few helpers.

const b = (type, fields, inputs, extra) => {
  const o = { type };
  if (fields) o.fields = fields;
  if (inputs) o.inputs = Object.fromEntries(Object.entries(inputs).map(([k, v]) => [k, { block: v }]));
  if (extra) o.extraState = extra;
  return o;
};
// statements, chained by "next"
const seq = (...blocks) => {
  for (let i = blocks.length - 2; i >= 0; i--) blocks[i].next = { block: blocks[i + 1] };
  return blocks[0];
};
const txt = (t) => b("bot_text", { TEXT: t });
const input = () => b("bot_input");
const m = (str, word = false, cs = false) => b("bot_match", { STR: str, WORD: word, CASE: cs });
const or = (x, y) => b("bot_match_or", null, { A: x, B: y });
const part = (which, match, of) => b("bot_part", { WHICH: which }, { MATCH: match, TEXT: of });
const ends = (match, of = input()) => b("bot_test", { HOW: "ends with" }, { TEXT: of, MATCH: match });
const not = (c) => b("bot_not", null, { COND: c });
const complete = (stop, temp = 0.7) => b("bot_complete", { MODEL: "meta-llama/llama-3.3-70b-instruct", TEMP: temp }, { TEXT: input(), STOP: stop });
const template = (t, vars) => b("bot_template", { TEMPLATE: t }, Object.fromEntries(Object.entries(vars).map(([k, v]) => ["V_" + k, v])), { vars: Object.keys(vars) });
const forever = (body) => b("bot_forever", null, { DO: body });
const repeatUntil = (c, body) => b("bot_repeat_until", null, { COND: c, DO: body });
const ifElse = (c, yes, no) => (no ? b("bot_if", null, { COND: c, DO: yes, ELSE: no }) : b("bot_if1", null, { COND: c, DO: yes }));
const append = (x) => b("bot_append", null, { TEXT: x });
const start = (t) => b("bot_start", null, { TEXT: txt(t) });

// show the user what the assistant just said: the text between the last "Assistant:" and the
// "User:" the model wrote at the end
const lastReply = () => b("bot_trim", null, { TEXT: part("before last", m("User:"), part("after last", m("Assistant:"), input())) });
const userTurn = () => append(template(" {reply}\nAssistant:", { reply: b("bot_ask", null, { TEXT: lastReply() }) }));
// the model wrote neither "User:" nor a tool call (it just stopped): give the turn back to the user
const endTurn = () => ifElse(not(ends(m("User:"))), append(txt("\nUser:")));

const program = (top) => ({ blocks: { languageVersion: 0, blocks: [Object.assign(top, { x: 30, y: 30 })] } });

export const EXAMPLES = {
  "chatbot": program(seq(
    start("A conversation between a user and a helpful, friendly assistant.\n\nAssistant: Hi! What can I do for you?\nUser:"),
    forever(seq(
      userTurn(),
      append(complete(m("User:"))),
      endTurn(),
    )),
  )),

  "chatbot + time": program(seq(
    start("A conversation between a user and a helpful, friendly assistant. The assistant has a clock: " +
      "whenever it writes [time], the current date and time appear right after it.\n\n" +
      "Assistant: Hi! What can I do for you?\nUser:"),
    forever(seq(
      userTurn(),
      append(complete(or(m("User:"), m("[time]")))),
      repeatUntil(not(ends(m("[time]"))), seq(
        append(b("bot_join", null, { A: txt(" "), B: b("bot_time") })),
        append(complete(or(m("User:"), m("[time]")))),
      )),
      endTurn(),
    )),
  )),

  "chatbot + calculator": program(seq(
    start("A conversation between a user and a helpful, friendly assistant. The assistant has a calculator: " +
      "it writes an arithmetic expression in brackets, like [calculate 12 * (3 + 4)], and the answer appears right after it, " +
      "like RESULT: 84 or ERROR: (what went wrong). It uses the calculator for any arithmetic.\n\n" +
      "Assistant: Hi! What can I do for you?\nUser:"),
    forever(seq(
      userTurn(),
      append(complete(or(m("User:"), m("]")))),
      repeatUntil(not(ends(m("]"))), seq(
        append(b("bot_join", null, { A: txt(" "), B: b("bot_calc", null, { TEXT: part("before last", m("]"), part("after last", m("[calculate"), input())) }) })),
        append(complete(or(m("User:"), m("]")))),
      )),
      endTurn(),
    )),
  )),
};
