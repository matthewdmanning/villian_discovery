/** Stream an XML feed file, plain or gzipped, as element events with their paths. */

import { createReadStream } from "node:fs";
import { open, readFile } from "node:fs/promises";
import { Readable } from "node:stream";
import { createGunzip } from "node:zlib";
import { SAXParser, SaxEventType, type Tag, type Text } from "sax-wasm";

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
  const stack: { name: string; attributes: Record<string, string>; text: string }[] = [];
  const names = () => stack.map(({ name }) => name);
  // Check the file before opening the stream: a stream opened first would emit an unhandled error for a missing file.
  const gzipped = await isGzip(path);
  const raw = createReadStream(path);
  let stream: NodeJS.ReadableStream = raw;
  if (gzipped) {
    const gunzip = createGunzip();
    raw.on("error", (error) => gunzip.destroy(error));
    stream = raw.pipe(gunzip);
  }

  const wasmUrl = new URL(import.meta.resolve("sax-wasm/lib/sax-wasm.wasm"));
  const wasmBytes = await readFile(wasmUrl);
  const parser = new SAXParser(SaxEventType.Text | SaxEventType.Cdata | SaxEventType.OpenTag | SaxEventType.CloseTag);
  await parser.prepareWasm(wasmBytes);

  const webStream = Readable.toWeb(stream) as ReadableStream<Uint8Array>;
  try {
    for await (const [event, detail] of parser.parse(webStream.getReader())) {
      if (event === SaxEventType.OpenTag) {
        const tag = detail as Tag;
        const attributes: Record<string, string> = {};
        for (const attribute of tag.attributes) {
          attributes[attribute.name.value] = attribute.value.value;
        }
        stack.push({ name: tag.name, attributes, text: "" });
        yield [{ kind: "open", path: names(), attributes, text: "" }];
      } else if (event === SaxEventType.Text || event === SaxEventType.Cdata) {
        const top = stack.at(-1);
        if (top) top.text += (detail as Text).value;
      } else if (event === SaxEventType.CloseTag) {
        const path = names();
        const tag = detail as Tag;
        if (
          !tag.selfClosing &&
          tag.closeStart.line === 0 &&
          tag.closeStart.character === 0 &&
          tag.closeEnd.line === 0 &&
          tag.closeEnd.character === 0
        ) {
          throw new Error(`Malformed XML in ${path}: unclosed <${tag.name}>.`);
        }
        const top = stack.pop();
        if (!top) throw new Error(`Malformed XML in ${path}: unmatched closing tag.`);
        const closeName = tag.name;
        if (closeName !== top.name) {
          throw new Error(`Malformed XML in ${path}: closing <${closeName}> does not match <${top.name}>.`);
        }
        yield [{ kind: "close", path, attributes: top.attributes, text: top.text.trim() }];
      }
    }
    if (stack.length > 0) {
      throw new Error(`Malformed XML in ${path}: unclosed <${stack.at(-1)?.name}>.`);
    }
  } finally {
    raw.destroy();
  }
}
