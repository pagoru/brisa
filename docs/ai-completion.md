# Inline AI completion

Suggests how the code goes on, in gray after the cursor, with a model that runs on your computer in [Ollama](https://ollama.com). Off by default, and nothing is sent while it is off.

## Turn it on

1. Run Ollama and get a model: `ollama pull qwen2.5-coder:7b`.
2. Settings > AI > **Inline completion**.

| Setting | Default |
| --- | --- |
| `ai.completion.enabled` | `false` |
| `ai.completion.endpoint` | `http://localhost:11434` |
| `ai.completion.model` | `qwen2.5-coder:7b` |
| `ai.completion.length` | `long` |
| `ai.completion.keepLoaded` | `false` |

The model has to be able to fill a gap in code, as `qwen2.5-coder`, `starcoder2` and `codellama:code` can. One that cannot fails with a message, and never answers as in a chat.

## Length

**Length** in the AI Completion card, or in Settings > AI, applies from the next suggestion. The shorter ones come sooner, as the model is stopped there.

- **Short** (`short`): about 20 characters, up to the end of a word or of the line. Accepting it asks for the next piece.
- **Whole line** (`line`): up to the end of the line.
- **Several lines** (`long`): up to an empty line, or 128 tokens.

## Keep the model in memory

Ollama frees a model after five minutes without use, and loading it again can take most of a minute. **Keep in memory** in the AI Completion card, or in Settings > AI, loads it when Brisa opens and renews it every two minutes, so suggestions come fast after a pause too. The model takes several GB all that time. Each renewal lasts ten minutes, so Ollama frees the memory by then after Brisa closes, crashes, or the toggle goes off.

## Use

- It is asked when the typing pauses for 350 ms with the cursor at the end of a line, or before closing brackets. Typing on cancels the question.
- Only what fits the gap is shown: not a bracket, quote or line that is already after the cursor, nor a last line that the model left halfway.
- Tab or Right accepts. Esc dismisses. Typing what it says keeps the rest.
- The keys accept only while a suggestion shows; then Right does not move the cursor, so dismiss it first to step over a bracket. Shift+Right, Ctrl+Right and the like work as always.
- While the completion popup is open, Tab chooses from the popup and Right moves.

Settings > AI > **Keys that accept** changes them: × removes one, and **Add a key** takes the next key pressed. It refuses keys that writing needs and keys of another action. They are saved under the action `InsertInlineCompletionAction` in [your own keys](shortcuts.md#your-own-keys).

If Ollama is not running or lacks the model, one failed [background task](background-tasks.md) says what to do. It is not repeated until a completion works or a setting changes.

## Is it working?

While the setting is on, the rail and Search actions have the **AI Completion** card:

- Whether Ollama answers and its version, and whether the model is downloaded and in memory. The first answer after a pause is slower because the model is loaded.
- The last suggestion, the average, fastest and slowest times, and how many were accepted.
- A history of the last 100: when, how long it took, the file and what became of it. It is kept in memory only and is gone when Brisa closes.
- **Test** asks for a small completion, without needing a file.

The average leaves out the ones that typing cancelled. Turning the setting off closes the card.

## Privacy

The 4000 characters before the cursor and the 1500 after go to the address in the settings and nowhere else. A project's `brisa.json` cannot set any `ai.` key, so opening somebody's project never sends code anywhere. `.env` files are left out.

## Code

`app/client/ai/ghost.ts` (the gray text), `app/client/ai/fits.ts` (cuts an answer to the gap), `app/client/ai/inline.ts` (when to ask), `app/client/ai/keep.ts` (keeps the model loaded), `app/client/ai/activity.ts` and `AiCard.tsx` (the card), `app/core/src/ai.rs` (Ollama). Tests: `ai/ghost.test.ts`, `ai/fits.test.ts`, `ai/activity.test.ts`, `ai/keep.test.ts`, `settings/parse.test.ts`, and in `ai.rs`.
