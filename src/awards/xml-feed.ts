/** Stream an XML feed file, plain or gzipped, as element events with their paths. */

import { createReadStream } from "node:fs";
import { open } from "node:fs/promises";
import { createGunzip } from "node:zlib";
import { SaxesParser } from "saxes";

export interface XmlEvent {
  kind: "open" | "close";
  /** Element names from the root down to this element. */
  path: readonly string[];
  attributes: Readonly<Record<string, string>>;
  /** For a close event, the text directly inside the element, trimmed; empty for an open event. */
  text: string;
}

async function isGzip(path: string): Promise<boolean> {
  const file = await open(path, "r");
  try {
    const { buffer, bytesRead } = await file.read(Buffer.alloc(2), 0, 2, 0);
    return bytesRead === 2 && buffer[0] === 0x1f && buffer[1] === 0x8b;
  } finally {
    await file.close();
  }
}

/** Read a feed in chunks, so a large file never sits in memory whole, and yield each chunk's events in order. */
export async function* readXmlFeed(path: string): AsyncGenerator<XmlEvent[]> {
  const parser = new SaxesParser<{ xmlns: false; fileName: string }>({ xmlns: false, fileName: path });
  const stack: { name: string; attributes: Record<string, string>; text: string }[] = [];
  let events: XmlEvent[] = [];
  const names = () => stack.map(({ name }) => name);
  parser.on("opentag", (tag) => {
    const attributes = { ...tag.attributes };
    stack.push({ name: tag.name, attributes, text: "" });
    events.push({ kind: "open", path: names(), attributes, text: "" });
  });
  parser.on("text", (text) => {
    const top = stack.at(-1);
    if (top) top.text += text;
  });
  parser.on("closetag", () => {
    const path = names();
    const top = stack.pop();
    if (top) events.push({ kind: "close", path, attributes: top.attributes, text: top.text.trim() });
  });
  const take = () => {
    const taken = events;
    events = [];
    return taken;
  };
  // Check the file before opening the stream: a stream opened first would emit an unhandled error for a missing file.
  const gzipped = await isGzip(path);
  const raw = createReadStream(path);
  let stream: NodeJS.ReadableStream = raw;
  if (gzipped) {
    const gunzip = createGunzip();
    raw.on("error", (error) => gunzip.destroy(error));
    stream = raw.pipe(gunzip);
  }
  stream.setEncoding("utf8");
  try {
    for await (const chunk of stream) {
      parser.write(chunk as string);
      yield take();
    }
    parser.close();
    yield take();
  } finally {
    raw.destroy();
  }
}
