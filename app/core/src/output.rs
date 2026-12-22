//! What a terminal prints, on its way to the window. The window handles one piece at a time and asks
//! for the next: a task that prints without stopping would otherwise fill the window's only thread
//! with messages, and key presses would wait behind them. Docs: docs/threads.md.

use std::{
    sync::{Condvar, Mutex},
    time::{Duration, Instant},
};

/// The most the window gets at once.
const PIECE: usize = 64 * 1024;
/// How much may wait here. Past it nothing more is read, and the program that prints pauses.
const LIMIT: usize = 1024 * 1024;
/// A window that has not asked by then gets the next piece anyway, so a lost answer cannot stop a terminal.
const PATIENCE: Duration = Duration::from_secs(2);

#[derive(Default)]
struct State {
    data: Vec<u8>,
    /// When the window got a piece it has not answered yet.
    sent: Option<Instant>,
    /// The program ended: what is left is still shown.
    ended: bool,
    /// The terminal was closed: nobody wants the rest.
    closed: bool,
}

#[derive(Default)]
pub struct Output {
    state: Mutex<State>,
    changed: Condvar,
}

impl Output {
    /// Adds what was read, waiting while too much is queued. False once the terminal is closed.
    pub fn push(&self, data: &[u8]) -> bool {
        let state = self.state.lock().unwrap();
        let mut state = self
            .changed
            .wait_while(state, |s| !s.closed && s.data.len() >= LIMIT)
            .unwrap();
        state.data.extend_from_slice(data);
        self.changed.notify_all();
        !state.closed
    }

    /// The program ended.
    pub fn end(&self) {
        self.state.lock().unwrap().ended = true;
        self.changed.notify_all();
    }

    /// Waits until the program ended or the terminal was closed, for `limit` at most.
    pub fn settle(&self, limit: Duration) -> bool {
        let state = self.state.lock().unwrap();
        let (state, _) = self
            .changed
            .wait_timeout_while(state, limit, |s| !s.ended && !s.closed)
            .unwrap();
        state.ended || state.closed
    }

    /// The terminal was closed.
    pub fn close(&self) {
        self.state.lock().unwrap().closed = true;
        self.changed.notify_all();
    }

    /// The window is done with the last piece.
    pub fn ready(&self) {
        self.state.lock().unwrap().sent = None;
        self.changed.notify_all();
    }

    /// Waits for the next piece: everything printed since the last one, up to a limit. Empty at the end
    /// of the output, `None` once the terminal is closed.
    pub fn next(&self) -> Option<Vec<u8>> {
        let mut state = self.state.lock().unwrap();
        loop {
            if state.closed {
                return None;
            }
            let wait = state
                .sent
                .map(|at| PATIENCE.saturating_sub(at.elapsed()))
                .filter(|left| !left.is_zero());
            if let Some(left) = wait {
                state = self.changed.wait_timeout(state, left).unwrap().0;
            } else if !state.data.is_empty() {
                let size = state.data.len().min(PIECE);
                let piece = state.data.drain(..size).collect();
                state.sent = Some(Instant::now());
                self.changed.notify_all();
                return Some(piece);
            } else if state.ended {
                return Some(Vec::new());
            } else {
                state = self.changed.wait(state).unwrap();
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::Arc;

    #[test]
    fn gathers_what_comes_while_the_window_is_busy() {
        let output = Output::default();
        output.push(b"a");
        assert_eq!(output.next().unwrap(), b"a");
        output.push(b"b");
        output.push(b"c");
        output.ready();
        assert_eq!(output.next().unwrap(), b"bc");
    }

    #[test]
    fn waits_for_the_window() {
        let output = Arc::new(Output::default());
        output.push(b"a");
        output.next();
        output.push(b"b");
        let other = output.clone();
        let next = std::thread::spawn(move || other.next());
        std::thread::sleep(Duration::from_millis(100));
        assert!(!next.is_finished());
        output.ready();
        assert_eq!(next.join().unwrap().unwrap(), b"b");
    }

    #[test]
    fn loses_nothing_and_ends_last() {
        let output = Arc::new(Output::default());
        let all: Vec<u8> = (0..3 * LIMIT).map(|i| (i % 251) as u8).collect();
        let (from, printed) = (output.clone(), all.clone());
        let program = std::thread::spawn(move || {
            assert!(printed.chunks(7000).all(|part| from.push(part)));
            from.end();
        });
        let mut got = Vec::new();
        loop {
            let piece = output.next().unwrap();
            if piece.is_empty() {
                break;
            }
            assert!(piece.len() <= PIECE);
            got.extend(piece);
            output.ready();
        }
        program.join().unwrap();
        assert!(got == all);
    }

    #[test]
    fn closing_lets_go_of_both_sides() {
        let output = Arc::new(Output::default());
        output.push(&vec![0; LIMIT]);
        output.next();
        output.push(&vec![0; PIECE]);
        let (reader, sender) = (output.clone(), output.clone());
        let reader = std::thread::spawn(move || reader.push(b"more"));
        let sender = std::thread::spawn(move || sender.next());
        std::thread::sleep(Duration::from_millis(50));
        assert!(!reader.is_finished() && !sender.is_finished());
        output.close();
        assert!(!reader.join().unwrap());
        assert!(sender.join().unwrap().is_none());
    }
}
