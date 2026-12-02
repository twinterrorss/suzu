// A small ZIP reader over a File/Blob. It reads only the central directory and then each entry on
// demand, so a multi-gigabyte 1C data_dump.zip never has to fit in memory; .xlsx files are ZIPs too.
// Supports stored and deflated entries and ZIP64 sizes; encrypted or split archives are refused.

export interface ZipEntry { name: string; method: number; compressedSize: number; size: number; headerOffset: number }

const EOCD = 0x06054b50, EOCD64 = 0x06064b50, LOCATOR64 = 0x07064b50, CENTRAL = 0x02014b50, LOCAL = 0x04034b50;

async function bytes(blob: Blob, start: number, end: number): Promise<DataView> {
  return new DataView(await blob.slice(start, end).arrayBuffer());
}
const u64 = (view: DataView, at: number) => Number(view.getBigUint64(at, true));

export class ZipError extends Error {}

export async function openZip(blob: Blob): Promise<Map<string, ZipEntry>> {
  // The end record is in the last 22 bytes plus a comment of up to 64 KB.
  const tailStart = Math.max(0, blob.size - 22 - 0xffff);
  const tail = await bytes(blob, tailStart, blob.size);
  let at = -1;
  for (let i = tail.byteLength - 22; i >= 0; i--) if (tail.getUint32(i, true) === EOCD) { at = i; break; }
  if (at < 0) throw new ZipError('Файл не является ZIP-архивом или повреждён');
  let count = tail.getUint16(at + 10, true);
  let dirSize = tail.getUint32(at + 12, true);
  let dirOffset = tail.getUint32(at + 16, true);
  if (count === 0xffff || dirSize === 0xffffffff || dirOffset === 0xffffffff) {
    if (at < 20 || tail.getUint32(at - 20, true) !== LOCATOR64) throw new ZipError('Повреждённый ZIP64-архив');
    const record = await bytes(blob, u64(tail, at - 20 + 8), u64(tail, at - 20 + 8) + 56);
    if (record.getUint32(0, true) !== EOCD64) throw new ZipError('Повреждённый ZIP64-архив');
    count = u64(record, 32); dirSize = u64(record, 40); dirOffset = u64(record, 48);
  }
  if (dirOffset + dirSize > blob.size) throw new ZipError('Архив неполный: возможно, файл скачался не до конца');
  const dir = await bytes(blob, dirOffset, dirOffset + dirSize);
  const entries = new Map<string, ZipEntry>();
  const decoder = new TextDecoder('utf-8');
  const cp866 = (() => { try { return new TextDecoder('ibm866'); } catch { return decoder; } })();
  let p = 0;
  for (let i = 0; i < count; i++) {
    if (dir.getUint32(p, true) !== CENTRAL) throw new ZipError('Повреждённый каталог ZIP-архива');
    const flags = dir.getUint16(p + 8, true);
    if (flags & 1) throw new ZipError('Архив защищён паролем');
    const method = dir.getUint16(p + 10, true);
    let compressedSize = dir.getUint32(p + 20, true), size = dir.getUint32(p + 24, true);
    const nameLength = dir.getUint16(p + 28, true), extraLength = dir.getUint16(p + 30, true), commentLength = dir.getUint16(p + 32, true);
    let headerOffset = dir.getUint32(p + 42, true);
    const nameBytes = new Uint8Array(dir.buffer, dir.byteOffset + p + 46, nameLength);
    // Bit 11 marks UTF-8 names; older Windows archivers write cp866.
    const name = (flags & 0x800 ? decoder : cp866).decode(nameBytes);
    for (let e = p + 46 + nameLength; e < p + 46 + nameLength + extraLength;) {
      const id = dir.getUint16(e, true), length = dir.getUint16(e + 2, true);
      if (id === 1) {
        let q = e + 4;
        if (size === 0xffffffff) { size = u64(dir, q); q += 8; }
        if (compressedSize === 0xffffffff) { compressedSize = u64(dir, q); q += 8; }
        if (headerOffset === 0xffffffff) headerOffset = u64(dir, q);
      }
      e += 4 + length;
    }
    if (!name.endsWith('/')) entries.set(name.replace(/\\/g, '/'), { name, method, compressedSize, size, headerOffset });
    p += 46 + nameLength + extraLength + commentLength;
  }
  return entries;
}

/** The entry's uncompressed bytes as a stream. */
export async function entryStream(blob: Blob, entry: ZipEntry): Promise<ReadableStream<Uint8Array>> {
  const header = await bytes(blob, entry.headerOffset, entry.headerOffset + 30);
  if (header.getUint32(0, true) !== LOCAL) throw new ZipError('Повреждённая запись ZIP-архива: ' + entry.name);
  const start = entry.headerOffset + 30 + header.getUint16(26, true) + header.getUint16(28, true);
  const raw = blob.slice(start, start + entry.compressedSize).stream() as ReadableStream<Uint8Array>;
  if (entry.method === 0) return raw;
  if (entry.method === 8) return raw.pipeThrough(new DecompressionStream('deflate-raw') as unknown as ReadableWritablePair<Uint8Array, Uint8Array>);
  throw new ZipError('Неподдерживаемый способ сжатия в архиве: ' + entry.name);
}

/** Reads a whole entry as text; meant for small files such as the parts of an .xlsx. */
export async function entryText(blob: Blob, entry: ZipEntry, limit = 200 * 1024 * 1024): Promise<string> {
  if (entry.size > limit) throw new ZipError('Слишком большой файл в архиве: ' + entry.name);
  return new Response(await entryStream(blob, entry)).text();
}
