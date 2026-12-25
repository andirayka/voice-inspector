# Decisions

## 1. The model copies words, and code decides

The language model returns the spoken words for each field. Code checks that they were said, turns
"Friday" into a date, and finds what is missing. A small model is good at finding the right words and
bad at arithmetic and at admitting that it does not know.

An item or condition the model leaves out is always a question. Rejected: letting code fill it in when
the sentence seems to name one. I tried it, and "the emergency light has stopped working" was filled in
as OK. An extra question costs a tap; a wrong record can hide a broken light. For the same reason every
negation is asked, and so is a date whose neighbouring words change it, such as "next Friday" when the
model returns only "Friday".

Rejected: asking the model for a confidence score. It is one more value the model can invent.

## 2. One model in memory at a time

Whisper is freed before the language model loads, and a cancelled run finishes freeing its model
before the next one loads (`alone` in [`src/engine/index.ts`](../src/engine/index.ts)). This costs a
load on every sentence, and is meant to keep the peak at the larger model instead of the sum of both.

Rejected: keeping both loaded for speed. Android ends large apps first, and a killed app is slower
than a model load.

## 3. Qwen3 0.6B

Three models ran on the same 12 practice sentences, on an emulator with 2.5 GB of memory:

| Model | Time per sentence | What happened |
| --- | --- | --- |
| LFM2.5 350M | 0.5–0.9 s | often returned nothing, or joined words with underscores |
| **Qwen3 0.6B** | **0.9–2.0 s** | most fields right, three sentences left empty |
| LFM2.5 1.2B | 2.7–15.7 s | filled gaps with inventions such as "immediate repair needed" |

The largest model made the emulator swap memory, which explains part of its time. These are emulator
numbers and were used only to choose a model. Memory per model has not been measured on its own yet,
so this choice is provisional.

An empty item, condition or location becomes a question, and so does an empty due date when a day was
named. A left-out problem is asked only for damage. An invented one becomes a wrong record unless it is caught. That
makes a model that leaves gaps the better choice here.

## 4. The practice sentences are not the test sentences

The prompt was tuned on 12 practice sentences. The 30 sentences in
[`src/eval/cases.ts`](../src/eval/cases.ts) are only for measuring. Tuning on them would make the
result look better than it is.

## 5. A draft after every step, and one transaction to confirm

The record takes the draft's id, so a double tap or a kill in the middle cannot make two records. The
voice recording is deleted once the record is confirmed or discarded, and at startup every other
recording than the current draft's is deleted, so a kill at the wrong moment leaves none behind. The
draft keeps the day it was recorded: "tomorrow" said on 25 December means 26 December even if the app
is reopened later. An answer typed in the review counts from the day it is typed.

Rejected: running the models in a background service. The work takes seconds, and the inspector is
waiting for the answer on the screen.
