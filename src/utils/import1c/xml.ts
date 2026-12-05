// A small streaming XML reader for 1C data dumps. The files inside data_dump.zip are tens or hundreds
// of megabytes, so they are never parsed whole: text is tokenized chunk by chunk and every element at
// `depth` (for 1C dump files, the object inside <DumpElement>) is handed over as a little tree and
// forgotten. Namespaces are dropped from names (`cc:Ref` → `Ref`); of the attributes only xsi:type and
// xsi:nil are kept, because 1C dumps carry the meaning of a value there.

export interface XNode {
  name: string;
  /** xsi:type without its prefix, e.g. "CatalogRef.Контрагенты". */
  type?: string;
  nil?: boolean;
  text: string;
  children: XNode[];
}

export class XmlError extends Error {}

const ENTITIES: Record<string, string> = { lt: '<', gt: '>', amp: '&', quot: '"', apos: "'" };
const decodeEntities = (text: string) => text.indexOf('&') < 0 ? text : text.replace(/&(#x[0-9a-fA-F]+|#\d+|\w+);/g, (whole, body: string) => {
  if (body[0] === '#') {
    const code = body[1] === 'x' || body[1] === 'X' ? parseInt(body.slice(2), 16) : parseInt(body.slice(1), 10);
    return Number.isFinite(code) ? String.fromCodePoint(code) : whole;
  }
  return ENTITIES[body] ?? whole;
});
const localName = (name: string) => { const i = name.indexOf(':'); return i < 0 ? name : name.slice(i + 1); };

/** Finds the `>` that ends a tag, skipping quoted attribute values. */
function tagEnd(buffer: string, from: number): number {
  let quote = '';
  for (let i = from; i < buffer.length; i++) {
    const c = buffer[i];
    if (quote) { if (c === quote) quote = ''; }
    else if (c === '"' || c === "'") quote = c;
    else if (c === '>') return i;
  }
  return -1;
}

function parseTag(body: string): { name: string; type?: string; nil?: boolean; selfClosing: boolean } {
  const selfClosing = body.endsWith('/');
  const content = selfClosing ? body.slice(0, -1) : body;
  const match = /^([^\s/>]+)/.exec(content);
  if (!match) throw new XmlError('Повреждённый XML: пустой тег');
  const tag: { name: string; type?: string; nil?: boolean; selfClosing: boolean } = { name: localName(match[1]), selfClosing };
  const attributes = /([\w:.-]+)\s*=\s*("([^"]*)"|'([^']*)')/g;
  for (let m = attributes.exec(content); m; m = attributes.exec(content)) {
    const name = localName(m[1]);
    const value = decodeEntities(m[3] ?? m[4] ?? '');
    if (name === 'type' && m[1].includes(':')) tag.type = localName(value);
    else if (name === 'nil' && value === 'true') tag.nil = true;
  }
  return tag;
}

/**
 * Elements at `depth` (the root element has depth 1) from a stream of UTF-8 bytes. A byte order
 * mark is skipped by TextDecoder.
 */
export async function* xmlElements(stream: ReadableStream<Uint8Array>, depth: number): AsyncGenerator<XNode> {
  const reader = stream.pipeThrough(new TextDecoderStream('utf-8') as unknown as ReadableWritablePair<string, Uint8Array>).getReader();
  const stack: XNode[] = [];
  let level = 0;
  let buffer = '';
  let done = false;
  const ready: XNode[] = [];
  try {
    while (!done) {
      const chunk = await reader.read();
      if (chunk.done) done = true; else buffer += chunk.value;
      let at = 0;
      for (;;) {
        const lt = buffer.indexOf('<', at);
        // Text without a following tag stays in the buffer: it may end in the middle of an entity.
        if (lt < 0) break;
        if (lt > at && stack.length) stack[stack.length - 1].text += decodeEntities(buffer.slice(at, lt));
        at = lt;
        if (buffer.startsWith('<!--', at)) {
          const end = buffer.indexOf('-->', at + 4);
          if (end < 0) break;
          at = end + 3; continue;
        }
        if (buffer.startsWith('<![CDATA[', at)) {
          const end = buffer.indexOf(']]>', at + 9);
          if (end < 0) break;
          if (stack.length) stack[stack.length - 1].text += buffer.slice(at + 9, end);
          at = end + 3; continue;
        }
        if (buffer.startsWith('<?', at) || buffer.startsWith('<!', at)) {
          const end = buffer.indexOf('>', at);
          if (end < 0) break;
          at = end + 1; continue;
        }
        const gt = tagEnd(buffer, at + 1);
        if (gt < 0) break;
        const body = buffer.slice(at + 1, gt).trim();
        at = gt + 1;
        if (body[0] === '/') {
          if (level === 0) throw new XmlError('Повреждённый XML: лишний закрывающий тег');
          if (level >= depth) {
            const node = stack.pop()!;
            if (node.name !== localName(body.slice(1).trim())) throw new XmlError(`Повреждённый XML: ожидался </${node.name}>`);
            if (node.children.length) node.text = '';
            if (stack.length) stack[stack.length - 1].children.push(node); else ready.push(node);
          }
          level--;
          continue;
        }
        const tag = parseTag(body);
        level++;
        if (level >= depth) {
          const node: XNode = { name: tag.name, text: '', children: [] };
          if (tag.type) node.type = tag.type;
          if (tag.nil) node.nil = true;
          if (tag.selfClosing) {
            if (stack.length) stack[stack.length - 1].children.push(node); else ready.push(node);
          } else stack.push(node);
        }
        if (tag.selfClosing) level--;
      }
      buffer = buffer.slice(at);
      if (buffer.length > 16 << 20) throw new XmlError('Повреждённый XML: слишком длинный текст без тегов');
      while (ready.length) yield ready.shift()!;
    }
    if (level !== 0 || buffer.trim()) throw new XmlError('XML-файл оборван: возможно, архив повреждён');
  } finally {
    reader.releaseLock();
  }
}

/** Text of the first child with this name, or '' when there is none. */
export const field = (node: XNode, name: string): string => node.children.find(c => c.name === name)?.text ?? '';
/** The first child with this name. */
export const child = (node: XNode, name: string): XNode | undefined => node.children.find(c => c.name === name);
/** Children with this name (rows of a tabular section, records of a register). */
export const all = (node: XNode, name: string): XNode[] => node.children.filter(c => c.name === name);
