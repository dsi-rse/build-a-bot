# Day 4: Reasoning

## ▶ [Open the app: dsi-rse.github.io/build-a-bot/day4](https://dsi-rse.github.io/build-a-bot/day4/)

The **Full Toolbox** has every piece, in sections. Your bots from Days 2 and 3 are in the tabs. (Use the double-square button on a tab to copy a bot before changing it.)

A *reasoning loop* makes an LLM think before it answers. Instead of answering the user's question at once, the bot asks the LLM for one step of the solution at a time, adding each step to the transcript, until the LLM says it's done. Then it asks for the final answer, which is written with all of those steps in front of it. Reasoning models do something like this internally. Today you'll build it out of pieces you already know.

The pieces you'll need, besides the Day 2 and 3 ones:

- **last message contains** (Stopping Conditions): true if the LLM's last message contains its text. "whole word" and "case-sensitive" make the match stricter. It goes in a **repeat**'s "until" notch, or an **if**'s notch.
- **times** (Stopping Conditions): in a repeat's "until", true once the repeat has gone around that many times.
- **not**, **and**, **or** (Boolean Operators): combine conditions. A condition plugs into the notch on the right of "not", or into the gaps of "and" and "or".
- **if** and **if … else** (Control Structures): if the condition in the notch on its right is true, the pieces in its (first) mouth run; otherwise the transcript goes through unchanged (or through the "else" mouth).

## Problem 1: a chatbot that reasons

Build a chatbot that, for every user message, runs a reasoning loop:

1. a system prompt that asks for the first step,
2. the LLM's first step,
3. again and again: a system prompt that asks for the next step, and the LLM's next step, **until** the LLM writes `END REASONING`,
4. a system prompt that asks for the final answer, and the LLM's final answer.

Use these three system prompts:

```
Write only your first step, then stop: you will be asked for the next one. When you have the answer and have checked it, write "END REASONING" on a line by itself.
```

```
Write only your next step, then stop. If you have the answer and have checked it, write "END REASONING" instead.
```

```
Now write your final answer to the user, who hasn't seen your reasoning. Make the answer complete on its own.
```

Test it with this problem:

```
What is 58 × 67 × 13?
```

(The answer is 50,518.) Ask your Day 2 chatbot, which doesn't reason, the same question, several times. How often is each one right? Watch the reasoning in the Transcript tab as it runs: how many steps does it take, and are they really one step each?

Then try a logic puzzle (it takes a minute or two to reason through):

```
Five people, Ana, Ben, Cal, Dee, and Eli, sit in a row of five chairs, numbered 1 to 5 from left to right. Ben is not in an end chair. Ana sits immediately to the left of Cal. Dee sits somewhere to the right of Ben, but not next to him. Eli sits somewhere to the right of Cal. Who sits in each chair?
```

(The answer: Ana in 1, Cal in 2, Ben in 3, Eli in 4, Dee in 5.)

## Problem 2: reasoning effort

Some problems would keep the LLM reasoning for a long time, and a loop that never writes `END REASONING` would run forever. Change your bot so that it reasons for **at most 5 steps**, then writes its final answer anyway.

Does it still get the problem right?

## Problem 3: reasoning only when it's needed

First, say something simple to your reasoning chatbot:

```
Hello!
```

What happens? A chatbot that always reasons spends several rounds deciding how to answer "Hello!".

Change your bot so that **the LLM decides** whether to reason. Give it a system prompt at the start of the conversation like this one:

```
If the user gives you a difficult problem, write "BEGIN REASONING" on a line by itself and you will be prompted to break it down into steps. Otherwise, just respond normally.
```

and make the reasoning loop run only when the LLM's reply contains `BEGIN REASONING`. Otherwise its reply *is* the answer.

Test it with `Hello!`, with the problem from Problem 1, with

```
What is 4837 × 2963?
```

(the answer is 14,332,031), and with questions of your own. Does it choose well? Is it right more often when it reasons?

Does reasoning always help? Try this one, with and without reasoning:

```
A farmer needs to cross a river with a goat. His boat can carry him and one animal. How does he get across with the goat in the fewest trips?
```

This is the hardest problem of the week.

**Bonus:** make the bot hide the reasoning steps in all three problems, so that after each answer the conversation has only the user's messages and the final answers, just like an ordinary chatbot's. (The steps should still be there while it's reasoning, of course.)
