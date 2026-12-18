/** Each project has its own worker, created on the first question. */
import { State, type Index, type Question } from "./state";

const state = new State();

self.onmessage = ({ data }: MessageEvent<{ index: Index } | { id: number; question: Question }>) => {
  if ("index" in data) return state.update(data.index);
  const { id, question } = data;
  try {
    self.postMessage({ id, answer: state.answer(question) });
  } catch (e) {
    self.postMessage({ id, error: String(e) });
  }
};
