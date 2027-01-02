import { Fragment, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { apiFetch, Button, inputClass, sendModuleMessage, useAuthRole, useUserEvents } from '@ologicos/sdk';
import { base, errCode, RANGES, severityTone, usePolled, type Message } from './api';

const MAX_LIVE = 500;
// Le style commun impose w-full : on le retire pour que les filtres tiennent sur une ligne.
const field = inputClass.replace('w-full ', '');
interface Filter { range: string; severity: string; q: string; action: string; dport: string; source: string }
const EMPTY: Filter = { range: '24h', severity: '', q: '', action: '', dport: '', source: '' };

const query = (f: Filter, cursor?: string) => new URLSearchParams(Object.entries({ ...f, cursor: cursor ?? '' }).filter(([, v]) => v)).toString();

export function Logs({ id }: { id: string }) {
  const { t } = useTranslation('mod:syslog-server');
  const canLive = useAuthRole(['admin', 'operator']); // le cœur refuse les messages temps réel des viewers
  const [filter, setFilter] = useState<Filter>(EMPTY);
  const [older, setOlder] = useState<{ key: string; messages: Message[]; cursor: string | null } | null>(null);
  const [live, setLive] = useState<{ messages: Message[]; omitted: number } | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const stream = useRef<string | null>(null);
  const dport = /^\d{0,5}$/.test(filter.dport) ? filter.dport : '';
  const key = query({ ...filter, dport });
  const { data, error, reload } = usePolled<{ messages: Message[]; cursor: string | null }>(`${base}/instances/${id}/messages?${key}`, 0);

  const stop = () => {
    const s = stream.current; stream.current = null; setLive(null);
    if (s) void sendModuleMessage('syslog-server', 'syslog-server.live-unsubscribe', { streamId: s }).catch(() => {});
  };
  // Changer de serveur ou de filtre arrête le direct : il suivrait l'ancien filtre.
  useEffect(() => { stop(); setOlder(null); }, [id, key]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => stop(), []); // eslint-disable-line react-hooks/exhaustive-deps

  useUserEvents('syslog-server', (e) => {
    const p = e.payload as { streamId?: string; messages?: Message[]; dropped?: number; ended?: boolean };
    if (e.type !== 'syslog-server.live' || !p.streamId || p.streamId !== stream.current) return;
    if (p.ended) { stream.current = null; setLive(null); setNotice(t('logs.liveEnded')); void reload(); return; }
    setLive((cur) => (cur ? { messages: [...[...(p.messages ?? [])].reverse(), ...cur.messages].slice(0, MAX_LIVE), omitted: cur.omitted + (p.dropped ?? 0) } : cur));
  });

  const start = async () => {
    setNotice(null);
    try {
      const { streamId } = await sendModuleMessage<{ streamId: string }>('syslog-server', 'syslog-server.live-subscribe', { instanceId: id, filter });
      stream.current = streamId; setLive({ messages: [], omitted: 0 });
    } catch (e) { setNotice(t(`errors.${errCode(e)}`, { defaultValue: errCode(e) })); }
  };

  const page = older && older.key === key ? older : null;
  const rows = [...(live?.messages ?? []), ...(data?.messages ?? []), ...(page?.messages ?? [])];
  const cursor = page ? page.cursor : data?.cursor ?? null;
  const more = async () => {
    if (!cursor) return;
    try {
      const r = await apiFetch<{ messages: Message[]; cursor: string | null }>(`${base}/instances/${id}/messages?${query({ ...filter, dport }, cursor)}`);
      setOlder({ key, messages: [...(page?.messages ?? []), ...r.messages], cursor: r.cursor });
    } catch (e) { setNotice(t(`errors.${errCode(e)}`, { defaultValue: errCode(e) })); }
  };
  const set = (k: keyof Filter, v: string) => setFilter((f) => ({ ...f, [k]: v }));

  return (
    <div className="flex flex-col gap-2 p-3" data-testid="syslog-logs">
      <div className="flex flex-wrap items-center gap-2">
        <select className={`${field} w-32`} aria-label={t('logs.range')} value={filter.range} onChange={(e) => set('range', e.target.value)}>
          {RANGES.map((r) => <option key={r} value={r}>{t(`logs.ranges.${r}`)}</option>)}<option value="">{t('logs.allRange')}</option></select>
        <select className={`${field} w-52`} aria-label={t('logs.severity')} value={filter.severity} onChange={(e) => set('severity', e.target.value)}>
          <option value="">{t('logs.allSeverities')}</option>{[0, 1, 2, 3, 4, 5, 6].map((s) => <option key={s} value={s}>{t('logs.atLeast', { level: t(`severity.${s}`) })}</option>)}</select>
        <select className={`${field} w-40`} aria-label={t('logs.action')} value={filter.action} onChange={(e) => set('action', e.target.value)}>
          <option value="">{t('logs.anyAction')}</option><option value="block">{t('logs.actions.block')}</option><option value="pass">{t('logs.actions.pass')}</option></select>
        <input className={`${field} w-44`} inputMode="numeric" placeholder={t('logs.dport')} aria-label={t('logs.dport')} value={filter.dport} onChange={(e) => set('dport', e.target.value)} />
        <input className={`${field} w-36`} placeholder={t('logs.source')} aria-label={t('logs.source')} value={filter.source} onChange={(e) => set('source', e.target.value.trim())} />
        <input className={`${field} min-w-48 flex-1`} placeholder={t('logs.search')} aria-label={t('logs.search')} value={filter.q} onChange={(e) => set('q', e.target.value)} data-testid="syslog-search" />
        <Button onClick={() => { setOlder(null); return reload(); }}>{t('logs.refresh')}</Button>
        {canLive && <Button onClick={() => (live ? stop() : void start())} data-testid="syslog-live">{live ? t('logs.stopLive') : t('logs.live')}</Button>}
      </div>
      {notice && <p className="text-sm text-hud-warn" role="status">{notice}</p>}
      {error && <p className="text-sm text-hud-danger" role="alert">{t(`errors.${error}`, { defaultValue: error })}</p>}
      {live && live.omitted > 0 && <p className="text-xs text-hud-warn">{t('logs.omitted', { count: live.omitted })}</p>}
      <table className="w-full text-xs">
        <thead><tr className="text-left text-hud-muted"><th>{t('logs.time')}</th><th>{t('logs.severity')}</th><th>{t('logs.source')}</th><th>{t('logs.app')}</th><th>{t('logs.message')}</th></tr></thead>
        <tbody>
          {rows.map((m) => (
            <Fragment key={m.id}>
              <tr className="cursor-pointer border-t border-hud-border/40 align-top" onClick={() => setOpen(open === m.id ? null : m.id)}>
                <td className="whitespace-nowrap pr-2">{new Date(m.receivedAt).toLocaleString()}</td>
                <td className={`pr-2 ${severityTone(m.severity)}`}>{t(`severity.${m.severity}`)}</td>
                <td className="whitespace-nowrap pr-2">{m.sourceName ?? m.host ?? m.sourceIp}</td>
                <td className="pr-2">{m.app ?? ''}</td>
                <td className="w-full max-w-0 truncate font-mono">
                  {m.fw ? <span><span className={m.fw.action === 'pass' ? 'text-hud-ok' : 'text-hud-danger'}>{t(`logs.actions.${m.fw.action}`, { defaultValue: m.fw.action })}</span>{` ${m.fw.iface ?? ''} ${m.fw.dir} ${m.fw.proto ?? ''} ${m.fw.src}${m.fw.sport != null ? `:${m.fw.sport}` : ''} → ${m.fw.dst}${m.fw.dport != null ? `:${m.fw.dport}` : ''}`}</span> : m.message}
                </td>
              </tr>
              {open === m.id && <tr><td colSpan={5} className="whitespace-pre-wrap break-all border-t border-hud-border/40 p-2 font-mono">{`${m.sourceIp} · ${m.transport.toUpperCase()}\n${m.message}`}</td></tr>}
            </Fragment>
          ))}
        </tbody>
      </table>
      {rows.length === 0 && data && <p className="text-sm text-hud-muted">{t('logs.none')}</p>}
      {cursor && <div><Button onClick={() => void more()}>{t('logs.more')}</Button></div>}
    </div>
  );
}
