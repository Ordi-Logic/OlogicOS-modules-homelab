// Machines cibles : uniquement des machines Linux (SSH) ou des hôtes Docker DÉJÀ déclarés dans OlogicOS. Seul l'id est stocké ;
// les identifiants sont relus à chaque opération et ne sont ni copiés ni journalisés.
import { NbError } from './validate.js';

export const q = (s) => `'${String(s).replaceAll('\'', '\'\\\'\'')}'`;
const MAX_OUTPUT = 2 * 1024 * 1024;

/** Liste sans secret des machines utilisables. */
export async function listHosts(ctx) {
  const [ssh, docker] = await Promise.all([ctx.federation?.list?.() ?? [], ctx.dockerHosts?.list?.() ?? []]);
  return [
    ...ssh.filter((h) => h.osType === 'linux').map((h) => ({ kind: 'ssh', ref: h.sourceInstanceId, name: h.name, host: h.host ?? null })),
    ...docker.map((h) => ({ kind: 'docker', ref: h.sourceInstanceId, name: h.name, host: h.host ?? null })),
  ];
}

/** → { kind: 'ssh'|'docker', target, name } avec identifiants déchiffrés (usage backend seul). */
export async function resolveHost(ctx, { hostKind, hostRef }) {
  if (!['ssh', 'docker'].includes(hostKind) || !hostRef) throw new NbError('invalid_target');
  try {
    if (hostKind === 'docker') { const t = await ctx.dockerHosts.resolve(hostRef); return { kind: 'docker', target: t, name: t.name }; }
    const t = await ctx.federation.resolve(hostRef);
    if (t.osType !== 'linux') throw new NbError('invalid_target');
    return {
      kind: 'ssh', name: t.name,
      target: { host: t.host, port: t.port, username: t.username, ...(t.privateKey ? { privateKey: t.privateKey, passphrase: t.passphrase } : { password: t.password }), ...(t.hostKeySha256 ? { hostKeySha256: t.hostKeySha256 } : {}) },
    };
  } catch (e) {
    throw e instanceof NbError ? e : new NbError('HOST_NOT_FOUND');
  }
}

const CODES = { 90: 'DOCKER_MISSING', 91: 'COMPOSE_MISSING', 92: 'ALREADY_DEPLOYED', 93: 'CURL_MISSING', 124: 'TIMEOUT' };

/** Script root sur une machine Linux. Secrets : par `stdin` uniquement. La sortie n'est jamais relayée. */
export async function runScript(ctx, host, script, { stdin, timeoutMs = 60_000, failCode = 'COMMAND_FAILED' } = {}) {
  const command = `if [ "$(id -u)" = 0 ]; then bash -c ${q(script)}; else sudo -n bash -c ${q(script)}; fi`;
  let r;
  try { r = await ctx.connectors.ssh.exec(host.target, command, { stdin, timeoutMs, maxBytes: MAX_OUTPUT }); } catch (e) { throw new NbError(e.code ?? 'CONNECT'); }
  if (r.code === 0) return r.stdout;
  const text = `${r.stderr}`;
  throw new NbError(/a password is required|sudo: not found/.test(text) ? 'SUDO_REQUIRED'
    : /port is already allocated|address already in use/.test(text) ? 'PORT_IN_USE'
    : CODES[r.code] ?? failCode);
}

export const dockerClient = (ctx, host) => ctx.connectors.docker.client(host.target);

/** Appel Docker : le code du connecteur est conservé, jamais le texte du démon. */
export async function dockerCall(fn, failCode = 'DOCKER_FAILED') {
  try { return await fn(); } catch (e) {
    if (e instanceof NbError) throw e;
    throw new NbError(/port is already allocated|address already in use/.test(e.message ?? '') ? 'PORT_IN_USE' : e.code ?? failCode);
  }
}
