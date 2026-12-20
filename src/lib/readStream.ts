import type { ReadEvent } from "@/lib/pipeline/assess";

/**
 * Turn the NDJSON body of /api/assess back into ReadEvents, one per line, as
 * the bytes arrive. Chunk boundaries fall anywhere — mid-line, mid-character —
 * so this buffers until a newline rather than parsing each chunk.
 *
 * A stream that ends without a `done` or `error` event yields a synthetic
 * error: a connection cut mid-read must not look like a read that finished
 * with nothing in it.
 */
export async function* readEvents(
  body: ReadableStream<Uint8Array>,
): AsyncGenerator<ReadEvent, void, void> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let finished = false;

  const parse = (line: string): ReadEvent | null => {
    if (!line.trim()) return null;
    try {
      return JSON.parse(line) as ReadEvent;
    } catch {
      return { type: "error", message: "The server sent something unreadable." };
    }
  };

  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    let nl: number;
    while ((nl = buffer.indexOf("\n")) !== -1) {
      const e = parse(buffer.slice(0, nl));
      buffer = buffer.slice(nl + 1);
      if (!e) continue;
      if (e.type === "done" || e.type === "error") finished = true;
      yield e;
    }
  }
  buffer += decoder.decode();
  const tail = parse(buffer);
  if (tail) {
    if (tail.type === "done" || tail.type === "error") finished = true;
    yield tail;
  }
  if (!finished) {
    yield {
      type: "error",
      message: "The connection dropped before the read finished. Try again.",
    };
  }
}
