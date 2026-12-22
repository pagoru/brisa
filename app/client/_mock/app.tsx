import "./ipc";
import { setLayout } from "./layout";
import { showSettings } from "../project";
import "../main";
const start = setInterval(() => {
  if (!(window as any).dock) return;
  clearInterval(start);
  setTimeout(() => showSettings("rail"), 400);
}, 50);
addEventListener("message", ({ data }) => { if (data?.layout) { setLayout(data.layout); showSettings("rail"); } });
