// NCALayer client (the NUC RK signing application on the user's computer, wss://127.0.0.1:13579).
// IS ESF needs a RAW signature of the invoice XML, which only the legacy applet module of NCALayer
// produces (kz.gov.pki.knca.applet.MainApplet.signPlainData: Signature over the UTF-8 bytes with the
// certificate's algorithm, base64). Messages: {"method": name, "args": [...]}; replies carry
// `result` (or `responseObject` in older versions) and `errorCode` ("NONE" on success) or a `code`
// other than 200 with `message`. The key never leaves the computer.
import { certificateFromXmlDsig, type EsfSigner } from './esfApi';

export const NCALAYER_URL = 'wss://127.0.0.1:13579';
export const STORAGE = 'PKCS12';

export class NcaLayerError extends Error {
  constructor(message: string, readonly code?: string) { super(message); this.name = 'NcaLayerError'; }
}

const ERRORS: Record<string, string> = {
  CANCEL: 'Действие отменено в NCALayer',
  WRONG_PASSWORD: 'Неверный пароль ключа',
  EMPTY_KEY_LIST: 'В выбранном файле нет подходящего ключа',
  UNKNOWN_STORAGE: 'NCALayer не поддерживает этот тип хранилища',
  COMMON: 'NCALayer не смог выполнить операцию',
};

interface Reply { code?: string | number; message?: string; result?: unknown; responseObject?: unknown; errorCode?: string; secondResult?: unknown }

/** The value of a reply, or an error with a readable message. */
export function readReply(raw: string): string {
  let reply: Reply;
  try { reply = JSON.parse(raw) as Reply; } catch { throw new NcaLayerError('NCALayer вернул непонятный ответ'); }
  if (reply.code !== undefined && String(reply.code) !== '200') throw new NcaLayerError(reply.message || `Ошибка NCALayer (${reply.code})`, String(reply.code));
  if (reply.errorCode && reply.errorCode !== 'NONE') {
    const base = ERRORS[reply.errorCode] ?? `Ошибка NCALayer: ${reply.errorCode}`;
    const tries = reply.errorCode === 'WRONG_PASSWORD' && reply.result !== undefined && reply.result !== null ? ` (осталось попыток: ${reply.result})` : '';
    throw new NcaLayerError(base + tries, reply.errorCode);
  }
  const value = reply.responseObject ?? reply.result;
  if (typeof value !== 'string') throw new NcaLayerError('NCALayer не вернул результат');
  return value;
}

type Socket = Pick<WebSocket, 'send' | 'close' | 'readyState'> & {
  onopen: ((ev: Event) => unknown) | null; onmessage: ((ev: MessageEvent) => unknown) | null;
  onerror: ((ev: Event) => unknown) | null; onclose: ((ev: CloseEvent) => unknown) | null;
};

/** One connection; calls are queued because NCALayer answers them in order. */
export class NcaLayer {
  private queue: Promise<unknown> = Promise.resolve();
  private pending: { resolve: (v: string) => void; reject: (e: Error) => void } | null = null;

  private constructor(private socket: Socket) {
    socket.onmessage = ev => { const p = this.pending; this.pending = null; if (!p) return; try { p.resolve(readReply(String(ev.data))); } catch (e) { p.reject(e as Error); } };
    socket.onclose = () => { const p = this.pending; this.pending = null; p?.reject(new NcaLayerError('Соединение с NCALayer закрыто')); };
  }

  static connect(options: { url?: string; timeoutMs?: number; create?: (url: string) => Socket } = {}): Promise<NcaLayer> {
    const create = options.create ?? ((url: string) => new WebSocket(url) as unknown as Socket);
    return new Promise((resolve, reject) => {
      let socket: Socket;
      try { socket = create(options.url ?? NCALAYER_URL); } catch { reject(notRunning()); return; }
      const timer = setTimeout(() => { socket.close(); reject(notRunning()); }, options.timeoutMs ?? 4000);
      socket.onopen = () => { clearTimeout(timer); resolve(new NcaLayer(socket)); };
      socket.onerror = () => { clearTimeout(timer); reject(notRunning()); };
    });
  }

  /** A legacy applet method; the call waits for the user (file chooser, password) without a timeout. */
  call(method: string, args: string[]): Promise<string> {
    const run = () => new Promise<string>((resolve, reject) => {
      if (this.socket.readyState !== 1) { reject(new NcaLayerError('Соединение с NCALayer закрыто')); return; }
      this.pending = { resolve, reject };
      this.socket.send(JSON.stringify({ method, args }));
    });
    const next = this.queue.then(run, run);
    this.queue = next.catch(() => undefined);
    return next;
  }

  close() { this.socket.close(); }
}
const notRunning = () => new NcaLayerError('NCALayer не запущен. Установите его с pki.gov.kz, запустите и повторите.', 'NOT_RUNNING');

export interface KeyEntry { algorithm: string; name: string; serial: string; alias: string }
/** getKeys reply: lines «algorithm|CN|serial|alias». */
export function parseKeys(value: string): KeyEntry[] {
  return value.split('\n').map(l => l.trim()).filter(Boolean).map(line => {
    const [algorithm = '', name = '', serial = '', ...rest] = line.split('|');
    return { algorithm, name, serial, alias: rest.join('|') };
  }).filter(k => k.alias);
}
/** IIN (SERIALNUMBER=IIN…) and BIN (OU=BIN…) from a subject DN. */
export function subjectIds(dn: string): { iin: string | null; bin: string | null } {
  return { iin: /SERIALNUMBER=IIN(\d{12})/i.exec(dn)?.[1] ?? null, bin: /OU=BIN(\d{12})/i.exec(dn)?.[1] ?? null };
}

export interface KeyFile { path: string; alias: string; name: string }

/** Lets the user pick a .p12 file in NCALayer and finds the key of the given type in it. */
export async function chooseKey(layer: NcaLayer, type: 'AUTH' | 'SIGN', password: string): Promise<KeyFile> {
  const path = await layer.call('browseKeyStore', [STORAGE, 'P12', '']);
  if (!path) throw new NcaLayerError('Файл ключа не выбран', 'CANCEL');
  const keys = parseKeys(await layer.call('getKeys', [STORAGE, path, password, type]));
  if (!keys.length) throw new NcaLayerError(type === 'AUTH' ? 'В файле нет ключа для аутентификации (AUTH_…)' : 'В файле нет ключа для подписи (GOST…/RSA…)', 'EMPTY_KEY_LIST');
  return { path, alias: keys[0].alias, name: keys[0].name };
}

/** EsfSigner backed by NCALayer: the authentication key signs the ticket, the signing key signs invoices. */
export async function ncaLayerSigner(layer: NcaLayer, input: { auth: KeyFile; sign: KeyFile; password: string }): Promise<EsfSigner> {
  const { auth, sign, password } = input;
  const dn = await layer.call('getSubjectDN', [STORAGE, auth.path, auth.alias, password]);
  const { iin } = subjectIds(dn);
  if (!iin) throw new NcaLayerError('В сертификате ключа не найден ИИН');
  let certificate: string | null = null;
  return {
    iin,
    signAuthTicket: ticket => layer.call('signXml', [STORAGE, auth.path, auth.alias, password, ticket]),
    signInvoice: xml => layer.call('signPlainData', [STORAGE, sign.path, sign.alias, password, xml]),
    certificate: async () => {
      if (!certificate) {
        // The legacy module has no certificate export: an XMLDSig of a tiny document carries it.
        certificate = certificateFromXmlDsig(await layer.call('signXml', [STORAGE, sign.path, sign.alias, password, '<certificate/>']));
      }
      return certificate;
    },
  };
}
