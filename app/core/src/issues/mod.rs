//! The Issues card. `branch` keeps issues as Markdown files on the repository's `issues` branch, without
//! checking it out; `github` reads and changes those of a GitHub repository. See docs/issues-card.md.

pub mod branch;
pub mod clipboard;
pub mod github;
mod images;
mod text;
#[cfg(test)]
mod tests;
