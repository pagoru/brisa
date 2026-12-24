# AI Completion

The gray text that suggests how the code goes on. The official plugin uses Ollama on this computer; another plugin can bring another model.

```ts api
export interface PluginApis { ai: Ai }
export interface Ai {
  /** People pick it in Settings > AI Completion. */
  addModel(model: AiModel): Off;
  /** Adds text that the model sees, such as the types of a library. */
  addContext(context: (file: OpenFile) => string | Promise<string>): Off;
  readonly on: State<boolean>;
}
export interface AiModel {
  id: string;
  name: string;
  /** Said in Settings. Code that leaves the computer must be said here. */
  about: string;
  complete(ask: { before: string; after: string; language: string; path: string }, signal: AbortSignal): Promise<string | undefined>;
}
```

```rust api
impl Brisa { pub fn ai(&self) -> Result<Ai>; }
impl Ai {
    pub fn add_model(&self, id: &str, name: &str, about: &str, complete: impl Fn(AiAsk) -> Result<Option<String>> + 'static) -> Off;
    pub fn add_context(&self, context: impl Fn(&OpenFile) -> Result<String> + 'static) -> Off;
    pub fn on(&self) -> State<bool>;
}
pub struct AiAsk { pub before: String, pub after: String, pub language: String, pub path: String }
```

## Example

```rust
use brisa_api::prelude::*;

#[derive(Deserialize)]
struct Answer {
    content: String,
}

#[brisa_api::plugin]
fn start(brisa: Brisa) -> Result<()> {
    let host = brisa.clone();
    brisa.ai()?.add_model("llama", "llama.cpp", "A llama.cpp server on this computer", move |ask| {
        let body = json!({ "input_prefix": ask.before, "input_suffix": ask.after, "n_predict": 64 });
        let answer: Answer = host
            .net()
            .fetch(Request {
                method: "POST".into(),
                url: "http://127.0.0.1:8080/infill".into(),
                headers: vec![("Content-Type".into(), "application/json".into())],
                body: body.to_string().into_bytes(),
            })?
            .json()?;
        Ok(Some(answer.content))
    });
    Ok(())
}
```
