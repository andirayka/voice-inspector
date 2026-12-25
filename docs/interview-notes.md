# Interview notes

**1. Why not call a cloud model?**
There is no signal in a stairwell, and a voice recording is private. The cost is a download of about
800 MB and a weaker model. See [decisions.md](decisions.md).

**2. How do you stop the model from making things up?**
You cannot stop it, so the design expects it. Each text value must appear in the transcript as whole
words, and items and conditions need a supporting word with no negation before it. Anything else is
removed and asked.
See `checkSpoken` in [`review.ts`](../src/domain/review.ts).

**3. The output is forced into a JSON schema. Isn't that enough?**
No. The schema controls the shape. "Tuesday" is a valid string and can still be wrong.

**4. What still gets through?**
A value that was said but belongs to something else, and phrasings that the word lists miss. A person confirms every record for that reason,
and `wrongAndUnasked` in [`score.ts`](../src/eval/score.ts) counts it.

**5. What happens when Android kills the app during the model step?**
Each finished step is already in SQLite. The next start loads the draft and goes on from there. See
`continueDraft` in [`useFlow.ts`](../src/ui/useFlow.ts).

**6. How do you handle memory?**
One model at a time, freed in a `finally` block, with runs queued so that a cancelled run and a new
one never overlap. See [`engine/index.ts`](../src/engine/index.ts).

**7. Does this block the JavaScript thread?**
The models run on a separate worklet thread, so Cancel keeps working. Preparing the JSON rules does
block it: the library reads the whole tokenizer on the JavaScript thread. The app does that once and
keeps the result. I have not measured how long that first time takes on a phone. See
[`extractor.ts`](../src/engine/extractor.ts).

**8. What would you do before shipping it?**
Test real voices with noise and accents, measure memory and heat on cheap phones, check free space
before the download, and collect the corrections people make, with their permission, to find the
sentences that fail.
