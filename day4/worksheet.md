# Day 4: Reasoning

---

## Open this: [dsi-rse.github.io/build-a-bot/day4](https://dsi-rse.github.io/build-a-bot/day4/)

A *reasoning loop* makes an LLM think before it answers. Instead of answering the user's question at once, the bot asks the LLM for one step of the solution at a time, adding each step to the transcript, until the LLM says it's done. Then it asks for the final answer, which is written with all of those steps in front of it. Reasoning models do something like this internally. Today you'll build it out of pieces you already know.

The pieces you'll need, besides the Day 2 and 3 ones:

- **last message contains** (Stopping Conditions): true if the LLM's last message contains its text. "whole word" and "case-sensitive" make the match stricter. It goes in a **repeat** block's "until" notch, or an **if** block's notch.
- **# times** (Stopping Conditions): in a repeat's "until", true once the repeat has gone around that many times.
- **not**, **and**, **or** (Boolean Operators): combine conditions. A condition plugs into the notch on the right of "not", or into the gaps of "and" and "or".
- **if** and **if … else** (Control Structures): if the condition in the notch on its right is true, the pieces in its (first) mouth run; otherwise the transcript goes through unchanged (or through the "else" mouth).

### Example of a reasoning loop

| **Role** | **Stage** | **Message** |
|:--------:|:--------:|:------------|
| user | | **(Example)** “A $40 shirt is 25% off, and there's an 8% sales tax. How much do I pay?” |
| system | begin reasoning | “Write only your first step, then stop: you will be asked for the next one. When you have the answer and have checked it, write "END REASONING" on a line by itself.” |
| assistant | | “First, the discount: 25% of $40 is $10, so the sale price is $40 − $10 = $30.” |
| system | continue reasoning | “Write only your next step, then stop. If you have the answer and have checked it, write "END REASONING" instead.” |
| assistant | | “Next, the tax: 8% of $30 is $2.40.” |
| system | continue reasoning | “Write only your next step, then stop. If you have the answer and have checked it, write "END REASONING" instead.” |
| assistant | | “Adding them, $30 + $2.40 = $32.40.” |
| system | continue reasoning | “Write only your next step, then stop. If you have the answer and have checked it, write "END REASONING" instead.” |
| assistant | | “Checking another way: paying 75% of the price, plus 8% on top, is $40 × 0.75 × 1.08 = $30 × 1.08 = $32.40. It matches.” |
| system | continue reasoning | “Write only your next step, then stop. If you have the answer and have checked it, write "END REASONING" instead.” |
| assistant | | “END REASONING” |
| system | end reasoning | “Now write your final answer to the user, who hasn't seen your reasoning. Make the answer complete on its own.” |
| assistant | | “You'll pay $32.40. The 25% discount takes $10 off, making the shirt $30, and 8% tax on $30 adds $2.40.” |
| user | | **Only sees the last Assistant message, the solution of the problem, then asks another question.** |

### Problem 1: a chatbot that reasons

A reasoning loop has the following steps:

1. **user:** asks question
2. **system:** begin reasoning prompt
3. **assistant:** the LLM's step or “END REASONING”
4. **system:** continue reasoning prompt
5. go to 2 unless the LLM said “END REASONING”
6. **system:** end reasoning prompt
7. **assistant:** writes response to user, summarizing its final result
8. **user:** gets response, asks another question

The begin reasoning, continue reasoning, and end reasoning prompts should be separate "append system prompt" blocks with the following messages.

Test it with this problem:

```
What is 58 × 67 × 13?
```

(The answer is 50,518.) Ask your Day 2 chatbot, which doesn't reason, the same question, several times. How often is each one right? Watch the reasoning in the Transcript tab as it runs: how many steps does it take, and are they really one step each?

Then try a logic puzzle (it takes a minute or two to reason through):

```
Five people, Ana, Ben, Cal, Dee, and Eli, sit in a row of five chairs, numbered 1 to 5 from left to right. Ben is not in an end chair. Ana sits immediately to the left of Cal. Dee sits somewhere to the right of Ben, but not next to him. Eli sits somewhere to the right of Cal. Who sits in each chair?
```

(Correct answer: Ana in chair 1, Cal in chair 2, Ben in chair 3, Eli in chair 4, Dee in chair 5. Sometimes, the Llama model swaps chairs 4 and 5 even with reasoning.)

### Problem 2: reasoning effort

Some problems would keep the LLM reasoning for a long time, and a loop that never writes `END REASONING` would run forever. Change your bot so that it reasons for **at most 5 steps**, then writes its final answer anyway.

Does it still get the problem right?

### Problem 3: reasoning only when it's needed

Now say something simple to your reasoning chatbot:

```
Hello!
```

What happens?

Change your bot so that **the LLM decides** whether to reason. Give it the following system prompt at the very beginning of execution:

```
If the user gives you a difficult problem, write "BEGIN REASONING" on a line by itself and you will be prompted to break it down into steps. Otherwise, just respond normally.
```

Then make the reasoning loop run only when the LLM's reply contains `BEGIN REASONING`. Otherwise its reply *is* the answer.

Test it with `Hello!`, with the problem from Problem 1, with

```
What is 4837 × 2963?
```

(the answer is 14,332,031), and with questions of your own. Does it choose well? Is it right more often when it reasons?

---

## If you have time

Make the bot hide the reasoning steps in all three problems, so that after each answer the conversation has only the user's messages and the final answers, just like an ordinary chatbot's. (The steps should still be there while it's reasoning, of course.)

Does reasoning always help? Try this one, with and without reasoning:

```
A farmer needs to cross a river with a goat. His boat can carry him and one animal. How does he get across with the goat in the fewest trips?
```

Also, ask us any questions about AI you may be wondering about!
