//! The attributes of `brisa-api`. They leave the function as it is, and add what Brisa calls.
use proc_macro::{TokenStream, TokenTree};

fn name_of(item: &TokenStream) -> Option<String> {
    let mut tokens = item.clone().into_iter();
    tokens.find(|it| matches!(it, TokenTree::Ident(word) if word.to_string() == "fn"))?;
    tokens.next().map(|it| it.to_string())
}

fn with(item: TokenStream, more: impl Fn(&str) -> String) -> TokenStream {
    let Some(name) = name_of(&item) else {
        return "compile_error!(\"This goes on a function\");".parse().unwrap();
    };
    let mut all = item;
    all.extend(more(&name).parse::<TokenStream>().unwrap());
    all
}

/// On the function that starts the plugin: `fn start(brisa: Brisa) -> Result<()>`.
#[proc_macro_attribute]
pub fn plugin(_: TokenStream, item: TokenStream) -> TokenStream {
    with(item, |name| {
        format!("#[unsafe(no_mangle)] pub extern \"C\" fn brisa_start() -> u64 {{ ::brisa_api::host::start({name}) }}")
    })
}

/// On work that runs beside the plugin: `fn count(brisa: Brisa, job: Job, input: String) -> Result<usize>`.
#[proc_macro_attribute]
pub fn job(_: TokenStream, item: TokenStream) -> TokenStream {
    with(item, |name| {
        format!("#[unsafe(no_mangle)] pub extern \"C\" fn brisa_job_{name}(at: *mut u8, length: usize) -> u64 {{ ::brisa_api::host::job(at, length, {name}) }}")
    })
}
