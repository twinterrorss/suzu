// Sending ESF to IS ESF and refreshing their status: NCALayer signs on the user's computer,
// requests go through our proxy (scripts/esf-proxy.mjs).
import { useEffect, useRef, useState } from 'react';
import { CheckCircle2, KeyRound, Loader2, PlugZap, XCircle } from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import { useDemoMode } from '@/contexts/demo';
import { countOf, track, trackFailure } from '@/lib/analytics';
import { applyRemote, invoiceXml, type Esf, type EsfCompany } from '@/utils/esf';
import { ESF_ENVIRONMENTS, proxyTransport, refreshInvoices, sendInvoices, type EsfEnvironment, type EsfSigner } from '@/utils/esfApi';
import { chooseKey, NcaLayer, ncaLayerSigner, type KeyFile } from '@/utils/ncalayer';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  mode: 'send' | 'refresh';
  esfs: Esf[];
  company: EsfCompany;
  /** Saves ESF updated from the IS ESF answer. */
  onResults: (updated: Esf[]) => Promise<boolean>;
}

const ENV_KEY = 'suzu.esf.environment';
const readEnvironment = (): EsfEnvironment => { try { return localStorage.getItem(ENV_KEY) === 'test' ? 'test' : 'prod'; } catch { return 'prod'; } };
const message = (error: unknown) => error instanceof Error ? error.message : 'Неизвестная ошибка';

export default function EsfSendDialog({ open, onOpenChange, mode, esfs, company, onResults }: Props) {
  const { isDemo } = useDemoMode();
  const [environment, setEnvironment] = useState<EsfEnvironment>(readEnvironment);
  const [layer, setLayer] = useState<NcaLayer | null>(null);
  const [password, setPassword] = useState('');
  const [auth, setAuth] = useState<KeyFile | null>(null);
  const [sign, setSign] = useState<KeyFile | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [results, setResults] = useState<Esf[] | null>(null);
  const layerRef = useRef<NcaLayer | null>(null);
  layerRef.current = layer;
  useEffect(() => () => layerRef.current?.close(), []);
  useEffect(() => { if (!open) { setResults(null); setError(null); } }, [open]);

  const step = async (label: string, fn: () => Promise<void>) => {
    setBusy(label); setError(null);
    try { await fn(); } catch (e) { setError(message(e)); } finally { setBusy(null); }
  };
  const connect = () => step('Подключаемся к NCALayer…', async () => {
    layer?.close();
    setLayer(await NcaLayer.connect());
  });
  const pick = (type: 'AUTH' | 'SIGN') => step(type === 'AUTH' ? 'Выберите ключ для входа в окне NCALayer…' : 'Выберите ключ для подписи в окне NCALayer…', async () => {
    if (!layer) throw new Error('Сначала подключите NCALayer');
    const key = await chooseKey(layer, type, password);
    if (type === 'AUTH') setAuth(key); else setSign(key);
  });
  const run = () => step(mode === 'send' ? 'Подписываем и отправляем…' : 'Запрашиваем статус…', async () => {
    try { await exchange(); track('esf_sent', { mode, result: 'ok', total: countOf(esfs.length) }); }
    catch (e) { track('esf_sent', { mode, result: 'failed', total: countOf(esfs.length) }); trackFailure(e, 'esf_send'); throw e; }
  });
  const exchange = async () => {
    if (!layer || !auth || !sign) throw new Error('Подключите NCALayer и выберите оба ключа');
    if (!company.bin_iin) throw new Error('Укажите ИИН/БИН в реквизитах компании');
    try { localStorage.setItem(ENV_KEY, environment); } catch { /* remembering the server is optional */ }
    const { data } = await supabase.auth.getSession();
    if (!data.session) throw new Error('Сессия приложения истекла — войдите снова');
    const transport = proxyTransport({ apiUrl: import.meta.env.VITE_SUPABASE_URL, environment, accessToken: data.session.access_token });
    const signer: EsfSigner = await ncaLayerSigner(layer, { auth, sign, password });
    let updated: Esf[];
    if (mode === 'send') {
      const outcomes = await sendInvoices({ transport, signer, tin: company.bin_iin, invoices: esfs.map(e => ({ num: e.num, xml: invoiceXml(e, company) })) });
      updated = esfs.map((e, i) => applyRemote(e, outcomes[i]));
    } else {
      const list = await refreshInvoices({ transport, signer, tin: company.bin_iin, ids: esfs.map(e => e.esfId ?? '').filter(Boolean) });
      updated = esfs.map(e => { const r = list.find(x => x.id === e.esfId); return r ? applyRemote(e, r) : e; });
    }
    setResults(updated);
    if (!(await onResults(updated))) throw new Error('Ответ ИС ЭСФ получен, но сохранить его не удалось. Обновите статус позже.');
  };

  const keyRow = (type: 'AUTH' | 'SIGN', key: KeyFile | null) => (
    <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border p-3">
      <div className="text-sm">
        <div className="font-medium">{type === 'AUTH' ? 'Ключ для входа (AUTH_…p12)' : 'Ключ для подписи (GOST…/RSA…p12)'}</div>
        <div className="text-muted-foreground" data-testid={`esf-key-${type}`}>{key ? key.name : 'не выбран'}</div>
      </div>
      <Button variant="outline" size="sm" disabled={!layer || Boolean(busy)} onClick={() => void pick(type)}><KeyRound className="h-4 w-4" />{key ? 'Сменить' : 'Выбрать'}</Button>
    </div>
  );

  return (
    <Dialog open={open} onOpenChange={next => { if (!busy) onOpenChange(next); }}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>{mode === 'send' ? `Отправить в ИС ЭСФ${esfs.length > 1 ? ` (${esfs.length})` : ''}` : 'Статус в ИС ЭСФ'}</DialogTitle>
          <DialogDescription>Подпись выполняется в NCALayer на вашем компьютере: ключ и пароль не передаются на сервер.</DialogDescription>
        </DialogHeader>
        {isDemo ? <Alert><AlertDescription>В деморежиме отправка недоступна.</AlertDescription></Alert> : results ? (
          <ul className="space-y-2" data-testid="esf-send-results">
            {results.map(e => (
              <li key={e.id} className="flex gap-2 text-sm">
                {e.status === 'failed' ? <XCircle className="h-4 w-4 text-destructive shrink-0 mt-0.5" /> : <CheckCircle2 className="h-4 w-4 text-green-600 shrink-0 mt-0.5" />}
                <span>ЭСФ № {e.num}: {e.status === 'registered' ? `зарегистрирован, рег. № ${e.registrationNumber}` : e.status === 'sent' ? 'принят, обрабатывается — обновите статус позже' : e.status === 'revoked' ? 'отозван или аннулирован' : `не принят — ${e.lastError}`}</span>
              </li>
            ))}
          </ul>
        ) : (
          <div className="space-y-4">
            <div className="space-y-1">
              <Label htmlFor="esf-environment">Сервер ИС ЭСФ</Label>
              <Select value={environment} onValueChange={v => setEnvironment(v as EsfEnvironment)}>
                <SelectTrigger id="esf-environment"><SelectValue /></SelectTrigger>
                <SelectContent>{Object.entries(ESF_ENVIRONMENTS).map(([k, v]) => <SelectItem key={k} value={k}>{v}</SelectItem>)}</SelectContent>
              </Select>
              {environment === 'prod' && mode === 'send' && <p className="text-xs text-muted-foreground">ЭСФ будет зарегистрирован в налоговой и попадёт к покупателю.</p>}
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border p-3">
              <div className="text-sm"><div className="font-medium">NCALayer</div><div className="text-muted-foreground" data-testid="esf-ncalayer">{layer ? 'подключён' : 'не подключён'}</div></div>
              <Button variant="outline" size="sm" disabled={Boolean(busy)} onClick={() => void connect()}><PlugZap className="h-4 w-4" />{layer ? 'Переподключить' : 'Подключить'}</Button>
            </div>
            <div className="space-y-1">
              <Label htmlFor="esf-password">Пароль ключей</Label>
              <Input id="esf-password" type="password" autoComplete="off" value={password} onChange={e => setPassword(e.target.value)} />
              <p className="text-xs text-muted-foreground">Передаётся только в NCALayer. Если оставить пустым, NCALayer спросит пароль сам при каждой подписи.</p>
            </div>
            {keyRow('AUTH', auth)}
            {keyRow('SIGN', sign)}
          </div>
        )}
        {busy && <p role="status" className="flex items-center gap-2 text-sm"><Loader2 className="h-4 w-4 animate-spin" />{busy}</p>}
        {error && <Alert variant="destructive"><AlertDescription data-testid="esf-send-error">{error}</AlertDescription></Alert>}
        <DialogFooter>
          {results
            ? <Button onClick={() => onOpenChange(false)}>Готово</Button>
            : <>
                <Button variant="outline" disabled={Boolean(busy)} onClick={() => onOpenChange(false)}>Отмена</Button>
                <Button disabled={Boolean(busy) || !layer || !auth || !sign || isDemo} onClick={() => void run()}>{mode === 'send' ? 'Подписать и отправить' : 'Обновить статус'}</Button>
              </>}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
