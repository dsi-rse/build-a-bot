# Day 3: Tool use

Two apps today:

## ▶ [Part 1: a chatbot with a Project Gutenberg tool: dsi-rse.github.io/build-a-bot/day3/chatbot](https://dsi-rse.github.io/build-a-bot/day3/chatbot/)

## ▶ [Part 2: build-a-bot with tools: dsi-rse.github.io/build-a-bot/day3/build-a-bot](https://dsi-rse.github.io/build-a-bot/day3/build-a-bot/)

An LLM can't look anything up, run a calculation, or check the time: all it can do is write text. But a harness can read what it writes. If the LLM writes a message that is a **tool call**, the harness runs the tool and puts the **tool's result** into the transcript as a new message, and then the LLM writes its next message, which can use the result.

In these apps, a tool call is a message that consists of *only* a function call in square brackets, such as

```
[calculator(expression='48271 * 9137')]
```

and the tool's result is a message that starts with `RESULT:` (or `ERROR:`, if something was wrong with the call). Tool results are green.

---

# Part 1: A chatbot that can read books

This is an ordinary chatbot: type a message at the bottom and press Enter (Shift+Enter makes a new line). At the top you can choose the **model** and the **temperature**, start a **new conversation**, and check **Use Project Gutenberg**.

With **Use Project Gutenberg** checked, the chatbot has a tool, `gutenberg`, that searches the full text of the books on [Project Gutenberg](https://www.gutenberg.org/) (about 75,000 public-domain books) and returns the passages that match. The **system prompt** at the top of the conversation tells the LLM how to use it. Read it! You can edit it (and **reset** it). When the box is unchecked, there's no tool and the system prompt isn't sent (it's greyed out). Checking or unchecking it starts a new conversation.

## Problem: the same questions, without and with the tool

Ask each of these questions, first with **Use Project Gutenberg unchecked**, then (in a new conversation) **checked**:

```
In Moby-Dick, what exactly is written on the marble tablet in memory of Captain Ezekiel Hardy in the Whaleman's Chapel?
```

```
In Dracula, what exactly does Jonathan Harker say about the "robber steak" he had for dinner?
```

```
In Pride and Prejudice, what exactly does Mr. Collins say about the chimney-piece at Rosings?
```

Ask each one a few times. Without the tool, how often is the answer right? (Without the tool, you can't tell: that's the point. With the tool, compare the answer with the book's text in the green result.) What do the answers without the tool get wrong? What does the LLM do when its search finds nothing?

Also try:
- a question that isn't about a book (e.g. `Hello! How are you today?`), with the tool. Does it use the tool anyway?
- questions of your own, about books you know. What kinds of questions does the tool help with, and what kinds can't a text search answer?
- other models, using the menu at the top.

---

# Part 2: Build a chatbot with tools

The Toolbox has the pieces from Day 2 and these new ones:

- **append tool result**: if the transcript's last message is a tool call, it calls that tool and adds the tool's result as a message (an `ipython` message: that's Llama's name for the role of a tool's result). Put the tools you want to allow in its gaps; it always has an empty gap at the end for one more. If the last message *isn't* a tool call, it adds nothing, and its **hook** (the little arm on its bottom right) is true. The hook reaches into the "until" of the repeat it's in.
- **repeat** (with **until**): the same repeat as Day 2's, but it stops when the condition in its "until" notch is true, after each time around. Then the transcript goes on, out of its bottom. A repeat whose "until" is empty repeats forever.
- **only last message**: runs the pieces in its mouth, then keeps only the last message they added, and throws away the rest.
- **time()**: the current time (in UTC).
- **calculator(expression)**: arithmetic with `+`, `-`, `*`, `/`, `**` (power), `%` (remainder), and parentheses.
- **gutenberg(author, title, regex, N)**: the Part 1 tool.

Check **Show all** at the top of the Toolbox to see every piece, including ones for Day 4.

## Problem 1: a chatbot with a clock and a calculator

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

## Problem 2: a chatbot that reads books

Change your chatbot so that it uses the `gutenberg` tool only (no time, no calculator). You'll need a different system prompt: write one yourself, or borrow one.

Test it with the three questions from Part 1. Does it answer them as well as the Part 1 chatbot did?
