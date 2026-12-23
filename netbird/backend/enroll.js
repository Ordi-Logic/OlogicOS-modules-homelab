// Enrôlement d'un pair : clé de configuration à usage unique (24 h) créée à la demande. La clé ne figure jamais dans une ligne de
// commande journalisée, un événement ou une réponse MCP ; seule la méthode « commande à copier » l'affiche, une fois, à l'opérateur.
import { NbError, VERSIONS, assertHostname, assertId, plainIp } from './validate.js';
import { q, resolveHost, runScript, dockerCall, dockerClient } from './hosts.js';
import { operate } from './resources.js';

const KEY_TTL = 86_400;
const CONTAINER = 'netbird-client';
const WIN_EXE = 'C:\\Program Files\\NetBird\\netbird.exe';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function oneOffKey(api, label, groups) {
  const autoGroups = (groups ?? []).map(assertId);
  const k = await operate(api, 'setup-keys', 'create', { data: { name: `ologicos ${label}`.slice(0, 100), type: 'one-off', expires_in: KEY_TTL, auto_groups: autoGroups, usage_limit: 1 } });
  if (typeof k?.key !== 'string' || !/^[A-Za-z0-9._-]{8,200}$/.test(k.key)) throw new NbError('PROTOCOL');
  return k.key;
}

/** Dernière ligne JSON de `netbird status --json` → { ip, connected }. */
export function parseStatus(text) {
  const line = String(text ?? '').split('\n').map((l) => l.trim()).reverse().find((l) => l.startsWith('{'));
  try { const s = JSON.parse(line); return { ip: plainIp(s.netbirdIp), connected: s.management?.connected === true }; } catch { return { ip: null, connected: false }; }
}

async function linux(ctx, host, { key, url, hostname }) {
  const args = `--management-url ${q(url)}${hostname ? ` --hostname ${q(hostname)}` : ''}`;
  const out = await runScript(ctx, host, `set -e
umask 077
command -v curl >/dev/null 2>&1 || exit 93
f="$(mktemp)"; i="$(mktemp)"; trap 'rm -f "$f" "$i"' EXIT
cat > "$f"
if ! command -v netbird >/dev/null 2>&1; then
  curl -fsSL https://pkgs.netbird.io/install.sh -o "$i"
  sh "$i" >/dev/null 2>&1
fi
netbird up --setup-key-file "$f" ${args} >/dev/null
sleep 3
netbird status --json`, { stdin: key, timeoutMs: 600_000, failCode: 'ENROLL_FAILED' });
  return parseStatus(out);
}

async function docker(ctx, host, { key, url, hostname }, { stepMs = 3000 } = {}) {
  const client = dockerClient(ctx, host);
  const image = `netbirdio/netbird:${VERSIONS.client}`;
  const existing = await dockerCall(() => client.listContainers(), 'DOCKER_UNREACHABLE');
  if (existing.some((c) => String(c.Names?.[0] ?? '').replace(/^\//, '') === CONTAINER)) throw new NbError('ALREADY_ENROLLED');
  await dockerCall(() => client.pullImage(image), 'IMAGE_PULL_FAILED');
  const { id } = await dockerCall(() => client.createContainer({
    name: CONTAINER, Image: image, Env: [`NB_SETUP_KEY=${key}`, `NB_MANAGEMENT_URL=${url}`, ...(hostname ? [`NB_HOSTNAME=${hostname}`] : [])],
    HostConfig: {
      NetworkMode: 'host', CapAdd: ['NET_ADMIN', 'SYS_ADMIN', 'SYS_RESOURCE'], Devices: [{ PathOnHost: '/dev/net/tun', PathInContainer: '/dev/net/tun', CgroupPermissions: 'rwm' }],
      Binds: ['netbird-client:/var/lib/netbird'], RestartPolicy: { Name: 'unless-stopped' },
    },
  }), 'ENROLL_FAILED');
  await dockerCall(() => client.start(id), 'ENROLL_FAILED');
  let status = { ip: null, connected: false };
  for (let i = 0; i < 10 && !status.ip; i++) {
    await sleep(stepMs);
    const r = await client.exec(id, { cmd: ['netbird', 'status', '--json'], timeoutMs: 10_000 }).catch(() => null);
    if (r?.code === 0) status = parseStatus(r.stdout);
  }
  if (!status.ip) throw new NbError('ENROLL_FAILED');
  return status;
}

/** Windows via WinRM : identifiants fournis pour cet enrôlement seulement, jamais conservés. */
async function windows(ctx, win, { key, url, hostname }) {
  const msi = 'C:\\Windows\\Temp\\ologicos-netbird.msi';
  const keyFile = 'C:\\Windows\\Temp\\ologicos-netbird.key';
  const out = 'C:\\Windows\\Temp\\ologicos-netbird.json';
  const source = `https://github.com/netbirdio/netbird/releases/download/v${VERSIONS.client}/netbird_installer_${VERSIONS.client}_windows_amd64.msi`;
  const start = (file, args, extra = {}) => [{ name: 'Start-Process', params: { FilePath: file, ArgumentList: args, Wait: true, NoNewWindow: true, ...extra } }];
  const rm = (path) => [{ name: 'Remove-Item', params: { LiteralPath: path, Force: true, ErrorAction: 'SilentlyContinue' } }];
  let results;
  try {
    results = await ctx.connectors.winrm.run({
      host: win.host, port: win.port, useSsl: win.useSsl !== false, username: win.username, password: win.password, auth: 'negotiate',
      insecure: win.allowInsecureCert === true, ...(win.certSha256 ? { certSha256: win.certSha256 } : {}),
    }, [
      [{ name: 'Invoke-WebRequest', params: { Uri: source, OutFile: msi, UseBasicParsing: true } }],
      start('msiexec.exe', ['/i', msi, '/quiet', '/norestart']),
      [{ name: 'Set-Content', params: { LiteralPath: keyFile, Value: key, NoNewline: true } }],
      start(WIN_EXE, ['up', '--setup-key-file', keyFile, '--management-url', url, ...(hostname ? ['--hostname', hostname] : [])]),
      rm(keyFile), rm(msi),
      [{ name: 'Start-Sleep', params: { Seconds: 5 } }],
      start(WIN_EXE, ['status', '--json'], { RedirectStandardOutput: out }),
      [{ name: 'Get-Content', params: { LiteralPath: out, Raw: true } }],
      rm(out),
    ], { timeoutMs: 600_000 });
  } catch (e) { throw new NbError(e.code ?? 'CONNECT'); }
  const status = parseStatus(results[8]?.output?.join('\n'));
  if (!status.ip) throw new NbError('ENROLL_FAILED');
  return status;
}

export function manualCommands({ key, url, hostname }) {
  const host = hostname ? ` --hostname ${hostname}` : '';
  return {
    linux: `curl -fsSL https://pkgs.netbird.io/install.sh | sh\nsudo netbird up --setup-key ${key} --management-url ${url}${host}`,
    windows: `netbird up --setup-key ${key} --management-url ${url}${host}`,
    docker: `docker run -d --name ${CONTAINER} --restart unless-stopped --network host --cap-add NET_ADMIN --cap-add SYS_ADMIN --cap-add SYS_RESOURCE -v netbird-client:/var/lib/netbird -e NB_SETUP_KEY=${key} -e NB_MANAGEMENT_URL=${url}${hostname ? ` -e NB_HOSTNAME=${hostname}` : ''} netbirdio/netbird:${VERSIONS.client}`,
  };
}

/**
 * `request` : { method: 'ssh'|'docker'|'windows'|'manual', hostRef?, windows?, hostname?, groups? }.
 * → { method, host, ip, connected } ou, pour `manual`, { method, commands }.
 */
export async function enroll(ctx, api, request, { timing } = {}) {
  const { method } = request;
  if (!['ssh', 'docker', 'windows', 'manual'].includes(method)) throw new NbError('invalid_input');
  const hostname = assertHostname(request.hostname);
  // La cible est résolue AVANT de créer la clé : une erreur de saisie ne laisse pas de clé orpheline.
  const host = method === 'ssh' || method === 'docker' ? await resolveHost(ctx, { hostKind: method, hostRef: request.hostRef }) : null;
  if (method === 'windows' && !(request.windows?.host && request.windows.username && request.windows.password)) throw new NbError('invalid_input');
  const key = await oneOffKey(api, hostname ?? host?.name ?? request.windows?.host ?? 'manual', request.groups);
  const opts = { key, url: api.baseUrl, hostname };
  if (method === 'manual') return { method, commands: manualCommands(opts) };
  const status = method === 'ssh' ? await linux(ctx, host, opts) : method === 'docker' ? await docker(ctx, host, opts, timing) : await windows(ctx, request.windows, opts);
  return { method, host: host?.name ?? request.windows.host, ...status };
}
