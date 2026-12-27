// IP publique du site (maître ou satellite), lue sur cdn-cgi/trace : aucune donnée envoyée.
import { isIpv4, isIpv6 } from './records.js';

export const TRACE_V4 = 'https://api.cloudflare.com/cdn-cgi/trace';
export const TRACE_V6 = 'https://[2606:4700:4700::1111]/cdn-cgi/trace';

export async function lookupPublicIp(ctx, { ipv6 = false } = {}) {
  const get = async (url) => {
    try {
      const r = await ctx.connectors.rest.request({ url, method: 'GET', timeoutMs: 5000, maxBytes: 4096, responseType: 'text' });
      return /^ip=(.+)$/m.exec(String(r.body ?? ''))?.[1].trim() ?? '';
    } catch { return ''; }
  };
  const first = await get(TRACE_V4);
  let v6 = isIpv6(first) ? first : null;
  if (ipv6 && !v6) { const x = await get(TRACE_V6); v6 = isIpv6(x) ? x : null; }
  return { ipv4: isIpv4(first) ? first : null, ipv6: v6 };
}
