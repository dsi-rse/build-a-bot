# Day 1: Large Language Models

---

## Open this: [dsi-rse.github.io/build-a-bot/day1](https://dsi-rse.github.io/build-a-bot/day1/)

**Open the above link now, at the start of the lecture.** The base-LLM (Llama 3.2, 3 billion parameters) runs inside your web browser, so the page first downloads it (about 1.8 GB). It will take a few minutes, especially with everyone loading the page at the same time, but it only happens once. It needs a recent Chrome, Edge, or Safari with WebGPU. If the page says WebGPU is disabled, ask for help.

**How to use it:** type (or paste) text into the big box and press **complete** (or Ctrl+Enter / ⌘+Enter). The model continues your text, in blue. Press **stop** to stop it. Your text and the model's are both editable: change anything and complete again.

- **temperature**: how random the choice of each next word is. 0 always picks the most likely word, and higher values are more surprising. Values above 1 quickly devolve into jibberish.
- **max tokens**: the most tokens (word pieces) it writes at a time. Blank means it goes on until you press stop.

This model is a *base* LLM. It was trained only to continue text from the internet, books, and so on, and *not* to answer questions or follow instructions. In the exercises below, we'll try to trick a text-continuation machine into doing useful work.

### Problem 1: Playing with it

Complete these, or anything you like:

```
This is the worst
```

```
This is my favorite
```

Complete each several times. (Delete the blue text, and press **complete** again.) Does a trailing space matter?

---

### Problem 2: few-shot prompting

Paste this, with nothing after the last `A:`, and complete:

```
Questions and answers about Alice's Adventures in Wonderland by Lewis Carroll

Q: What was written on the little bottle that made Alice shrink?
A: DRINK ME.

Q: What is the name of Alice's cat?
A: Dinah.

Q: Why did Alice follow the White Rabbit down the hole?
A: She was curious, because she had never seen a rabbit with a waistcoat-pocket and a watch.

Q: What does the Queen of Hearts shout over and over?
A:
```

The model doesn't "know" it's being asked a question. The examples set up a pattern (a document of questions and answers), and the most likely continuation of that pattern is an answer.

Do the same with another book, one that is likely to be in the model's training data. [books-memorization.github.io](https://books-memorization.github.io/) lists books that LLMs have memorized. Write a title line and two or three example Q&A pairs, then a question of your own. Does it answer correctly? Try a few questions, and try a less famous book.

---

### Problem 3: Cloze

A *cloze* prompt is a sentence with its end missing, so that the most likely continuation is the answer:

```
In Alice's Adventures in Wonderland, the Queen of Hearts often says,
```

Use this technique to answer the question you asked about your own book in the previous problem. Which works better for your question, few-shot or cloze?

---

### Problem 4: A generic problem-solver

With the right examples, a text-continuation machine can do all sorts of tasks. Try each of these:

**Categorization:**

```
apple, banana → fruit
hammer, saw → tools
red, blue → colors
dog, cat → animals
shirt, pants → clothes
trumpet, violin →
```

**Sentiment analysis:**

```
I won the lottery! → happy
My dog ran away. → sad
Someone stole my bike! → angry
There's a spider on my pillow! → scared
I got an A on my test! →
```

**Number of letters:**

```
cat → 3
house → 5
elephant → 8
sun → 3
pencil → 6
giraffe →
```

If any of these didn't work (try each several times), say why. What is the pattern in each one, and what would the model need in order to follow it? (Hint: what does the model see, letters or tokens?)

---

### Problem 5: Chain of reasoning

```
Q: Tom has four cars and sells one. How many wheels do his cars have now?
A: He has 4 - 1 = 3 cars. Each car has 4 wheels, so 3 cars have 3 × 4 = 12 wheels. The answer is 12.

Q: Ana has two tricycles and buys two more. How many wheels do her tricycles have?
A: She has 2 + 2 = 4 tricycles. Each tricycle has 3 wheels, so 4 tricycles have 4 × 3 = 12 wheels. The answer is 12.

Q: If Sam has three bicycles and Maria gives him one more, how many wheels does Sam have?
A:
```

(The right answer is 8.)

Find out how the model's ability to solve the problem depends on the examples and their steps:

1. Remove the steps from the examples, so each answer is just `The answer is 12.`
2. Remove one example, then both.
3. Any other variations you think of.

Each completion is random, so one try doesn't tell you much. For each version, complete it **5 or 10 times** and count how many times it gets 8. Which matters more, the examples or the steps in them?

---

## What else can you get autocomplete to do?

If you have time, try to trick the text-continuation machine into solving other types of problems. Google, Wikipedia, and Claude can be helpful for ideas.
