/** Worker: reads the requests, and raises the interrupt flag when an editing one arrives (see `interrupt.ts`). */
import { PRIORITY } from "./queue.ts";
import { raise } from "./interrupt.ts";

declare const self: {
  onmessage: ((event: { data: SharedArrayBuffer }) => void) | null;
  postMessage: (message: unknown) => void;
};

self.onmessage = async ({ data: shared }) => {
  let buffer = "";
  for await (const chunk of Deno.stdin.readable.pipeThrough(new TextDecoderStream())) {
    buffer += chunk;
    for (let end; (end = buffer.indexOf("\n")) >= 0;) {
      const line = buffer.slice(0, end);
      buffer = buffer.slice(end + 1);
      const request = JSON.parse(line);
      // First hand it over, then raise the flag: the thread that checks must find the request waiting.
      self.postMessage(request);
      if (PRIORITY[request.method] === 0) raise(shared);
    }
  }
  self.postMessage(null);
};
