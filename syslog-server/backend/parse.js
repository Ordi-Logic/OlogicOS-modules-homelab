/** Messages syslog (RFC 3164, RFC 5424) et cadrage TCP (RFC 6587). Tout ce qui arrive est non fiable : tailles bornées, jamais d'exception. */

export const MAX_MESSAGE = 16 * 1024;
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
// eslint-disable-next-line no-control-regex
const CONTROL = /[\x00-\x08\x0a-\x1f\x7f]+/g;
const clip = (s, n) => (s && s !== '-' ? s.slice(0, n) : null);
const isoDate = (s) => { if (!s || s === '-') return null; const d = new Date(s); return Number.isNaN(d.getTime()) ? null : d; };

/** Données structurées 5424 : retourne l'index qui suit (`]` échappés dans les valeurs entre guillemets). */
function skipStructured(s) {
  if (s[0] === '-') return 1;
  let i = 0;
  while (s[i] === '[') {
    let quoted = false;
    for (i += 1; i < s.length; i++) {
      if (quoted && s[i] === '\\') i++;
      else if (s[i] === '"') quoted = !quoted;
      else if (!quoted && s[i] === ']') break;
    }
    i++;
  }
  return i;
}

function parse5424(body) {
  const m = /^1 (\S+) (\S+) (\S+) (\S+) (\S+) (.*)$/s.exec(body);
  if (!m) return null;
  const [, ts, host, app, pid, msgId, rest] = m;
  const end = skipStructured(rest);
  const data = rest[0] === '-' ? null : rest.slice(0, end);
  const text = rest.slice(end).replace(/^ /, '').replace(/^\uFEFF/, '');
  return { format: 'rfc5424', deviceTime: isoDate(ts), host: clip(host, 255), app: clip(app, 48), pid: clip(pid, 32), msgId: clip(msgId, 32), text: data ? `${data}${text ? ` ${text}` : ''}` : text };
}

/** `Mmm dd hh:mm:ss` (heure locale, sans année) ou horodatage ISO, puis hôte facultatif et `tag[pid]:`. */
function parse3164(body, now) {
  let deviceTime = null; let rest = body;
  const bsd = /^([A-Z][a-z]{2}) {1,2}(\d{1,2}) (\d\d):(\d\d):(\d\d) /.exec(body);
  if (bsd && MONTHS.includes(bsd[1])) {
    deviceTime = new Date(now.getFullYear(), MONTHS.indexOf(bsd[1]), +bsd[2], +bsd[3], +bsd[4], +bsd[5]);
    if (deviceTime.getTime() - now.getTime() > 2 * 86_400_000) deviceTime.setFullYear(now.getFullYear() - 1);
    rest = body.slice(bsd[0].length);
  } else {
    const iso = /^(\d{4}-\d\d-\d\dT\S+) /.exec(body);
    if (iso) { deviceTime = isoDate(iso[1]); rest = body.slice(iso[0].length); }
  }
  let host = null;
  if (deviceTime) {
    const h = /^([A-Za-z0-9_.:-]{1,255}) /.exec(rest);
    if (h && !h[1].endsWith(':')) { host = h[1]; rest = rest.slice(h[0].length); }
  }
  const tag = /^([A-Za-z0-9_./-]{1,48})(?:\[([^\]\s]{1,32})\])?: ?/.exec(rest);
  if (tag) rest = rest.slice(tag[0].length);
  return { format: deviceTime || tag ? 'rfc3164' : 'raw', deviceTime, host, app: tag?.[1] ?? null, pid: tag?.[2] ?? null, msgId: null, text: rest };
}

export function parseMessage(data, { now = new Date() } = {}) {
  let s = (Buffer.isBuffer(data) ? data.subarray(0, MAX_MESSAGE).toString('utf8') : String(data).slice(0, MAX_MESSAGE));
  s = s.replace(/[\r\n\0]+$/, '').replace(CONTROL, ' ');
  if (!s.trim()) return null;
  let pri = 13; // user.notice quand l'appareil n'envoie pas de priorité
  const p = /^<(\d{1,3})>/.exec(s);
  if (p && +p[1] <= 191) { pri = +p[1]; s = s.slice(p[0].length); }
  const r = parse5424(s) ?? parse3164(s, now);
  return { facility: pri >> 3, severity: pri & 7, deviceTime: r.deviceTime, host: r.host, app: r.app, pid: r.pid, msgId: r.msgId, message: r.text, format: r.format };
}

/**
 * Découpe un flux TCP/TLS en messages : comptage d'octets (`123 <…`) ou séparateur saut de ligne / NUL, choisi à chaque trame.
 * Une trame trop longue est tronquée (séparateur) ou ignorée (comptage) sans jamais grossir le tampon.
 */
export function createFramer({ maxFrame = MAX_MESSAGE } = {}) {
  let buf = Buffer.alloc(0);
  let skip = 0;          // octets à jeter (trame comptée trop longue)
  let skipLine = false;  // jeter jusqu'au prochain séparateur

  const delimiter = () => { const a = buf.indexOf(10); const b = buf.indexOf(0); return a < 0 ? b : b < 0 ? a : Math.min(a, b); };

  return {
    push(chunk) {
      buf = buf.length ? Buffer.concat([buf, chunk]) : chunk;
      const out = [];
      for (;;) {
        if (skip) { const n = Math.min(skip, buf.length); skip -= n; buf = buf.subarray(n); if (skip) break; }
        if (!buf.length) break;
        if (skipLine) {
          const i = delimiter();
          if (i < 0) { buf = Buffer.alloc(0); break; }
          skipLine = false; buf = buf.subarray(i + 1); continue;
        }
        const head = buf.subarray(0, 9).toString('latin1');
        const counted = /^([1-9]\d{0,6}) </.exec(head);
        if (counted) {
          const len = +counted[1]; const start = counted[1].length + 1;
          if (len > maxFrame) { skip = start + len; continue; }
          if (buf.length < start + len) break;
          out.push(buf.subarray(start, start + len)); buf = buf.subarray(start + len); continue;
        }
        if (/^[1-9]\d{0,6} ?$/.test(head)) break; // longueur incomplète
        const i = delimiter();
        if (i < 0) {
          if (buf.length > maxFrame) { out.push(buf.subarray(0, maxFrame)); skipLine = true; buf = Buffer.alloc(0); }
          break;
        }
        if (i > 0) out.push(buf.subarray(0, Math.min(i, maxFrame)));
        buf = buf.subarray(i + 1);
      }
      buf = buf.length ? Buffer.from(buf) : Buffer.alloc(0); // ne pas retenir le gros tampon d'origine
      return out;
    },
    /** Fin de connexion : dernière ligne sans saut de ligne. */
    end() { const rest = skip || skipLine ? Buffer.alloc(0) : buf; buf = Buffer.alloc(0); return rest.length ? [rest] : []; },
  };
}
