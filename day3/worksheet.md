# Day 3: Tool use

---

# Part 1: A chatbot that can read books

## Open this: [dsi-rse.github.io/build-a-bot/day3/chatbot](https://dsi-rse.github.io/build-a-bot/day3/chatbot/)

It's an ordinary chatbot: type a message at the bottom and press Enter (Shift+Enter makes a new line). At the top you can **restart** the conversation, choose the **model** and the **temperature**, and turn on the **Project Gutenberg tool**.

With the **Project Gutenberg tool** checked, the chatbot has a tool, `gutenberg`, that it can use to search the full text of books on [Project Gutenberg](https://www.gutenberg.org/) (about 75,000 public-domain books). The tool returns the passages that match. The conversation starts with a **system prompt** that tells the LLM how to use the tool. Read it! You can edit it (and **reset** it if you make a mistake). When the **Project Gutenberg tool** box is unchecked, there's no tool and no system prompt. Checking or unchecking it restarts the conversation.

### Problem 1: the same questions, without and with the tool

Ask each of these questions, first with the **Project Gutenberg tool unchecked**, then **checked**:

```
In Moby-Dick, what exactly is written on the marble tablet in memory of Captain Ezekiel Hardy in the Whaleman's Chapel?
```

```
In Dracula, what exactly does Jonathan Harker say about the "robber steak" he had for dinner?
```

```
In Pride and Prejudice, what exactly does Mr. Collins say about the chimney-piece at Rosings?
```

Ask each one a few times. Without the tool, how often is the answer right? What do the answers without the tool get wrong? What does the LLM do when its search finds nothing?

Also try:
- a question that isn't about a book (e.g. `Hello! How are you today?`), with the tool. Does it use the tool anyway?
- questions of your own, about books you know. What kinds of questions does the tool help with, and what kinds can't a text search answer?
- other models, using the menu at the top.

---

# Part 2: Build a chatbot with tools

## Open this: [dsi-rse.github.io/build-a-bot/day3/build-a-bot](https://dsi-rse.github.io/build-a-bot/day3/build-a-bot/)

Now you're ready do build your own tool-use loop. In these apps, a tool call is a message that consists of *only* a function call in square brackets, such as

```
[calculator(expression='48271 * 9137')]
```

and the tool's result is a message that starts with `RESULT:` (or `ERROR:`, if something was wrong with the call). Tool results are green.

The **Toolbox** tab has the following pieces, new since Day 2:

- **append tool result**: if the transcript's last message is a tool call, it calls that tool and adds the tool's result as a message (an `ipython` message: that's Llama's name for the role of a tool's result). Put the tools you want to allow in its gaps; it always has an empty gap at the end for one more. If the last message *isn't* a tool call, it adds nothing, and its **hook** (the little arm on its bottom right) is true. The hook reaches into the "until" of the repeat it's in.
- **repeat** with **until**: the same as Day 2's, except that it stops when the condition in its "until" notch is true, after each time around. Then the transcript continues through the bottom of the piece to any piece that is attached below it. A repeat whose "until" is empty repeats forever.
- **only last message**: runs the pieces in its mouth, then keeps only the last message they added, and throws away the rest. This allows you to hide the tool-loop from the user. Since it's easier to debug when you see everything, build a chatbot _without_ this piece before building one with it.
- **time()**: the current time (in UTC).
- **calculator(expression)**: arithmetic with `+`, `-`, `*`, `/`, `**` (power), `%` (remainder), and parentheses.
- **gutenberg(author, title, regex, N)**: the Part 1 tool.

The **Full Toolbox** tab has every piece, including the ones for Day 4.

### Problem 2: a chatbot with a clock and a calculator

Build a chatbot that uses `time` and `calculator` when it needs them. When the LLM calls a tool, the bot has to give it the result and let it continue, **as many times as it needs**, before it's the user's turn again. Use this system prompt:

````
If the user asks you for the time or to perform a calculation, call the corresponding tool by writing a message that consists of only the function call in square brackets:

```
[time()]
```

```
[calculator(expression='...')]
```

where the calculator expression can use numbers and `+`, `-`, `*`, `/`, `**`, `%`, `(`, `)` only.
````

(Copy all of it, including the lines with three backticks.)

Test it with these:

```
What time is it?
```

```
What time is it in Chicago?
```

```
What is 48271 × 9137?
```

```
What's 15% of 2348?
```

```
Hi there!
```

(The answers to the arithmetic are 441,052,127 and 352.2.) Try the arithmetic with your Day 2 chatbot too, which has no calculator. Is it right?

**Bonus:** the transcript now has the tool calls and their results in it, between the user's question and the answer. Change your bot so that, after each answer, only the question and the answer stay in the transcript, without the tool calls and results.

### Problem 3: a chatbot that reads books

Change your chatbot so that it uses the `gutenberg` tool only (no time, no calculator). You'll need a different system prompt: write one yourself, or borrow one.

Test it with the three questions from Part 1. Does it answer them as well as the Part 1 chatbot did?

## If you have time

Open the Full Toolbox and explore: what else can you make?
