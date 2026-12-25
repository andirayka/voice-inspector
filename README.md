# voice-inspector

An inspector has both hands full and no signal. This Android app turns one spoken sentence into a
filled-in inspection record in airplane mode: speech recognition and a small language model both run
on the phone. The model sometimes invents things, so plain code checks every value against the words
that were really said, and a person confirms before anything is saved.

**Status: built and unit tested. The full emulator check and the phone checks have not been run yet.**

## How it works

```
 voice ──► Whisper base.en ──► transcript ──► Qwen3 0.6B ──► proposal ──► checks ──► person ──► record
           on the phone                       on the phone     (JSON)     (code)    confirms   (SQLite)
                                 │                                          │
                                 └────────── was each value said? ──────────┘
```

| Step | Who decides | Where |
| --- | --- | --- |
| Which words were said | speech model | [`src/engine/speech.ts`](src/engine/speech.ts) |
| Which words belong to which field | language model, forced into a JSON shape | [`src/engine/extractor.ts`](src/engine/extractor.ts) |
| Whether a value was really said, and what is missing or unclear | code | [`src/domain/review.ts`](src/domain/review.ts) |
| Which date "Friday" is | code | [`src/domain/dueDate.ts`](src/domain/dueDate.ts) |
| Whether it is saved | the inspector | [`src/ui/ReviewScreen.tsx`](src/ui/ReviewScreen.tsx) |

Forcing the output into JSON makes it parseable. It does not make it true. In an early test the
language model heard "The handrail on floor two, sorry, floor four, is broken" and returned the due
date "Tuesday", a word that appeared only in the instructions. The check finds no "Tuesday" in the
transcript, removes it and asks.

The draft is written to SQLite after every step. If Android ends the app while the model works, the
next start goes on from the last finished step, and it never saves by itself.

## Run it

You need Node 24 or newer, the Android SDK, and an arm64 device or emulator with Android 8 or newer.

```bash
npm ci
npm run build:apk
adb install -r android/app/build/outputs/apk/release/app-release.apk
```

The first start downloads about 800 MB of models. After that, turn on airplane mode. No microphone?
The home screen has four computer-spoken samples.

## Verify it

```bash
npm run check               # types and unit tests
npm run verify:emulator     # needs a rooted emulator image (Google APIs, not Google Play)
npm run measure:accuracy    # macOS only, because it uses the "say" voices
```

`verify:emulator` works in airplane mode and reads the saved records from the app's database. It
covers a complete sentence, a double tap on Confirm, an open question, the process killed during the
model step and during the review, a corrected place, and Cancel.

`measure:accuracy` runs 30 fixed sentences and reports the number that matters most: values that
were wrong **and** passed without a question.

## Known limits

- A value that was said but belongs elsewhere passes the check. "Extinguisher by room 5, the one on
  floor 2 is broken" can be saved with "room 5". That is why a person confirms, and can tap a value to
  correct it.
- "Other" cannot be checked against a word, so it is only refused when a listed item was named.
- The checks are short lists of English words, so they can miss a phrasing. When they are unsure they
  ask: every negation, also a plain "not working" or "no damage", costs the inspector one extra tap.
- English only. Accents, noise and distance from the microphone have not been tested.
- The library that runs the models sends anonymous download statistics by default. The app turns
  that off. Hugging Face still sees the model download itself.
- Android only.

## Still to do on a real phone

Speed, memory, heat and the microphone only mean something on a phone:

```bash
adb shell dumpsys meminfo com.andirayka.voiceinspector   # during "Filling in the record"
```

## More

[Decisions](docs/decisions.md) · [Interview notes](docs/interview-notes.md) · [MIT license](LICENSE)
