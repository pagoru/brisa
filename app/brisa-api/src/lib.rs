//! What a plugin of Brisa in Rust is written with. The pages are in `docs/plugins` of Brisa, and in its
//! Plugin API panel: the names are those of TypeScript, in the way that Rust writes them.
//!
//! A plugin is WebAssembly that Brisa runs apart from everything else. It reaches the rest only through here.

mod api;
mod basics;
#[doc(hidden)]
pub mod host;
pub mod ui;

pub use api::*;
pub use basics::*;
pub use brisa_api_macros::{job, plugin};
pub use ui::{Tone, View};

/// All of it, with what else a plugin needs often.
pub mod prelude {
    pub use crate::api::*;
    pub use crate::basics::*;
    pub use crate::ui::{self, ChartKind, Tone, View};
    pub use serde::de::DeserializeOwned;
    pub use serde::{Deserialize, Serialize};
    pub use serde_json::{Value, json};
}
