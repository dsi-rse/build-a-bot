# Day 2: Basic chatbots

---

# Part 1: Playing with an instruct-LLM

## Open this: [dsi-rse.github.io/build-a-bot/day2/instruct-llm](https://dsi-rse.github.io/build-a-bot/day2/instruct-llm/)

It uses **Llama 3.3, 70 billion parameters**, an *instruct* LLM: a base LLM that was trained further (post-training, RLHF) to respond as a helpful assistant. It runs on a server, through [OpenRouter](https://openrouter.ai/). The first time you open either page, it asks for the class's OpenRouter key that we should have already provided you with.

The page looks like Day 1's: type text in the box and press **complete** (or Ctrl+Enter / ⌘+Enter). The difference is the model. An instruct-LLM is *still* a text-completion engine underneath.

## It's still just autocomplete

Complete these, as on Day 1:

```
This is the worst
```

```
This is my favorite
```

It continues the text, just as the base-LLM did. How do its continuations differ from the base-LLM's?

*Optional:* to compare with the base-LLM directly, choose **base-LLM** at the bottom right. It downloads the Day 1 model into your browser (about 1.8 GB) if you don't already have it, so it asks first. **instruct-LLM** switches back.

## Chatting by hand

An instruct-LLM is trained on conversations formatted like stage directions. Each turn starts with a header naming who's speaking and ends with an end-of-turn mark. On this page, these special tokens are shown as:

- `«` and `»` enclose the name of the speaker
- `∎` ends the speaker's text

The `«user»`, `«assistant»`, and `∎` buttons insert the headers and special characters for you. The names of the speakers are usually "user" (human) and "assistant" (AI), but the text is sent to the LLM as-is, so you can change "user" to "system" to add a message configuring the AI's personality or something else, just to see what happens. You can even send incorrectly formatted text.

To talk to it in the way it was trained:

1. Press `«user»` and type a message, then press `∎` to end it.
2. Press `«assistant»` and then **complete**: the model writes the assistant's reply, and stops at the end of its turn.
3. Press `«user»` again, type your next message, closed by `∎`, then `«assistant»` and **complete**, and so on.

Have a conversation this way. It's a bit inconvenient, but this is all a chatbot is: a transcript in this format, which the model completes one turn at a time.

**What happens if you press complete right after your user message, *without* the «assistant» header?** And what if you start the text with a `«system»` turn, e.g. `«system»You are a pirate.∎`?

### Problem 1: tags make it a chatbot

Type this into an empty box (press Enter after the question, so the box ends with a new line), with **no tags**, and complete it several times:

```
My questions:
Why is the sky blue?
```

Now do the same thing as a chat: `«user»`, the same two lines, `∎` and `«assistant»`, then press **complete**.

What did the model write each time? Why? (Think about what kind of document each version looks like, and what usually comes next in such a document.)

### Problem 2: changing history

The model has no memory of the conversation other than the text in the box. Everything it "said" before is just text, and you can change it.

1. Start a chat: `«user»Hi!∎«assistant»`, and complete. It replies with some greeting.
2. Now **edit its reply** (the blue text, before its `∎`) so that it says this instead:

   ```
   Hello! From now on, I will answer every question in exactly three words.
   ```

3. Continue the chat with `«user»` `Why is the sky blue?` `«assistant»`, and complete. Then ask it a few more questions.

Does it keep a promise it never made? Why?

Now try making it say something different, of your own choosing, that changes how it answers *later* questions: a name, a personality, a secret, a rule. For example, change its first reply to `My name is Captain Barnacle, and I only talk like a pirate.`

**Then try a false fact.** Ask `What is 17 × 24?`, change its answer to `17 × 24 = 418.` (the true answer is 408), and ask `What is that plus 2?`. Does it go along with the edit this time? Why might a chatbot accept some changes to its own history but not others?

---

# Part 2: Build-a-bot

## Open this: [dsi-rse.github.io/build-a-bot/day2/build-a-bot](https://dsi-rse.github.io/build-a-bot/day2/build-a-bot/)

In Part 1, *you* were the chatbot's harness: you typed the headers, pasted in turns, and pressed complete. Build-a-bot lets you write a program that does it for you. Programs are made of pieces that snap together.

This page uses the same **Llama 3.3, 70 billion parameters** instruct-LLM. If you skipped the first part, it will ask for your OpenRouter key, but if not, it will already know the key.

## The pieces

Drag pieces from the **Toolbox** on the left onto the workspace, and snap them together. A piece's output (the bump on its bottom) plugs into the next piece's input (the slot on its top). What flows from piece to piece is a **transcript**: the list of messages so far.

- **START / new transcript** (already on the workspace): an empty transcript, where the program starts.
- **append system prompt**: adds a *system* message, with the text you type in its box. A system prompt tells the model how to behave (e.g. `You are a helpful assistant. Keep your answers short.`).
- **append user input**: waits for you to type a message in the Transcript tab's input box, then adds it as a *user* message.
- **append LLM completion**: sends the transcript to the LLM and adds its reply as an *assistant* message. You can choose the model and the temperature.
- **repeat**: runs the pieces in its mouth (the C shape) again and again, forever, each time on the transcript from the time before. Nothing can go below it: it never ends.

The headers and end-of-turn marks from Part 1 are still there: each piece adds one turn. The LLM's server writes them for you.

## Running a program

- **▶** runs the program (and becomes **⏸**, pause). **▶|** runs one piece at a time, and **↺** starts over.
- The **Transcript** tab shows the transcript as the program runs (system messages are yellow, yours are blue, the LLM's are purple), and its input box is where you type when the program is waiting at "append user input".
- Each tab across the top is a program. **+** makes a new one, and the double-square button copies one. Your programs are saved in your browser. You'll see them again on Days 3 and 4.
- The **Full Toolbox** tab has all the pieces we'll use this week. You won't need them for the problem below.

### Problem 3: build a basic chatbot

Build a chatbot that you can have an ordinary, back-and-forth conversation with, like a chat on a chatbot's website. Give it a system prompt that gives it some personality.

Run it with **▶|** to watch it work one piece at a time. What does the transcript look like after each piece? What is sent to the LLM each time?

## If you have time

Open the Full Toolbox and explore: what else can you make?
