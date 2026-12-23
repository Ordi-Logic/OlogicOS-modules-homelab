// Déploiement et maintenance du serveur sur une machine déclarée. Long : exécuté en tâche de fond, suivi par `deployState`.
import { NbError, VERSIONS, assertDomain, assertEmail, assertVersion, plainIp } from './validate.js';
import { q, resolveHost, runScript, dockerCall, dockerClient } from './hosts.js';
import { setupOwner } from './client.js';
import { NETWORK, LABEL, subnet, newSecrets, containers, composeFiles, dockerSpec } from './stack.js';

const DIR = '/opt/netbird';
const NAMES = ['netbird-server', 'netbird-dashboard', 'netbird-traefik'];
const READY_MS = 240_000;
const jobs = new Map();

export const deployState = (id) => jobs.get(id) ?? null;
export const forgetDeploy = (id) => jobs.delete(id);

const json = (v, fallback) => { try { return JSON.parse(v); } catch { return fallback; } };
export const stackOf = (instance) => json(instance.config?.stack, null);
const secretsOf = (instance) => json(instance.config?.stackSecrets, null);

export function normStack(input) {
  const tls = input.tls === 'external' ? 'external' : 'traefik';
  const trustedProxy = input.trustedProxy ? plainIp(input.trustedProxy) : null;
  if (input.trustedProxy && !trustedProxy) throw new NbError('invalid_input');
  return {
    domain: assertDomain(input.domain), email: assertEmail(input.email), tls, trustedProxy, bind: input.bind === '0.0.0.0' ? '0.0.0.0' : '127.0.0.1',
    versions: { server: VERSIONS.server, dashboard: VERSIONS.dashboard, traefik: VERSIONS.traefik },
  };
}

// ── Machine Linux ────────────────────────────────────────────────────────────
async function applySsh(ctx, host, instance, stack, secrets, opts) {
  await runScript(ctx, host, `set -e
command -v docker >/dev/null 2>&1 || exit 90
docker compose version >/dev/null 2>&1 || exit 91
for n in ${NAMES.join(' ')}; do
  if docker inspect "$n" >/dev/null 2>&1; then
    [ "$(docker inspect -f '{{index .Config.Labels "${LABEL}"}}' "$n")" = ${q(instance.id)} ] || exit 92
  fi
done
install -d -m 700 ${DIR}`);
  // Les fichiers (secrets compris) passent par stdin, jamais par la ligne de commande.
  for (const [name, content] of Object.entries(composeFiles(stack, secrets, { instanceId: instance.id, ...opts }))) {
    await runScript(ctx, host, `umask 077 && cat > ${DIR}/${name}`, { stdin: content });
  }
  await runScript(ctx, host, `cd ${DIR} && docker compose -p netbird up -d --remove-orphans`, { timeoutMs: 600_000, failCode: 'START_FAILED' });
}

// ── Hôte Docker ──────────────────────────────────────────────────────────────
const nameOf = (c) => String(c.Names?.[0] ?? '').replace(/^\//, '');

async function applyDocker(ctx, host, instance, stack, secrets, opts) {
  const client = dockerClient(ctx, host);
  const list = containers(stack, secrets, opts);
  const existing = await dockerCall(() => client.listContainers(), 'DOCKER_UNREACHABLE');
  for (const c of existing) if (NAMES.includes(nameOf(c)) && c.Labels?.[LABEL] !== instance.id) throw new NbError('ALREADY_DEPLOYED');
  for (const c of list) await dockerCall(() => client.pullImage(c.image), 'IMAGE_PULL_FAILED');
  const networks = await dockerCall(() => client.listNetworks());
  if (!networks.some((n) => n.Name === NETWORK)) await dockerCall(() => client.createNetwork({ Name: NETWORK, Driver: 'bridge', IPAM: { Config: [{ Subnet: subnet }] }, Labels: { [LABEL]: instance.id } }));
  for (const c of list) {
    for (const volume of [...Object.keys(c.volumes), ...(c.file ? [c.file.volume] : [])]) await dockerCall(() => client.createVolume({ Name: volume }));
    const old = existing.find((e) => nameOf(e) === c.name);
    if (old) await dockerCall(() => client.remove(old.Id, { force: true }));
    const { id } = await dockerCall(() => client.createContainer(dockerSpec(c, instance.id)), 'START_FAILED');
    if (c.file) await dockerCall(() => client.putArchive(id, { path: c.file.dir, files: [{ name: c.file.name, content: c.file.content, mode: 0o600 }] }));
    await dockerCall(() => client.start(id), 'START_FAILED');
  }
}

const apply = (ctx, host, ...rest) => (host.kind === 'docker' ? applyDocker : applySsh)(ctx, host, ...rest);

async function waitReady(ctx, url, { readyMs = READY_MS, stepMs = 5000 } = {}) {
  const until = Date.now() + readyMs;
  do {
    try {
      const r = await ctx.connectors.rest.request({ url: `${url}/api/instance`, method: 'GET', timeoutMs: 5000, maxBytes: 65_536 });
      if (r.status === 200) return r.body;
    } catch { /* certificat pas encore émis, serveur en cours de démarrage */ }
    await new Promise((res) => setTimeout(res, stepMs));
  } while (Date.now() < until);
  throw new NbError('READY_TIMEOUT');
}

/**
 * Lance le déploiement. `owner` : { email, name, password } du premier compte NetBird (jamais conservé).
 * → état initial ; la suite est asynchrone.
 */
export async function startDeploy(ctx, instance, input, owner, { timing } = {}) {
  if (jobs.get(instance.id)?.status === 'running') throw new NbError('DEPLOY_IN_PROGRESS');
  if (instance.config?.mode !== 'deploy') throw new NbError('invalid_target');
  if (instance.config?.apiToken) throw new NbError('ALREADY_DEPLOYED');
  const stack = normStack(input);
  assertEmail(owner.email);
  if (typeof owner.password !== 'string' || owner.password.length < 8 || owner.password.length > 72) throw new NbError('weak_password');
  const host = await resolveHost(ctx, instance.config);
  const job = { status: 'running', step: 'containers', code: null, at: new Date().toISOString() };
  jobs.set(instance.id, job);
  const step = (s) => Object.assign(job, { step: s, at: new Date().toISOString() });
  // Secrets conservés d'un essai précédent : les volumes existants restent lisibles.
  const secrets = secretsOf(instance) ?? newSecrets();
  const url = `https://${stack.domain}`;

  job.done = (async () => {
    await ctx.instances.update(instance.id, { config: { serverUrl: url, stack: JSON.stringify(stack), stackSecrets: JSON.stringify(secrets) } });
    await apply(ctx, host, instance, stack, secrets, { setupPat: true });
    step('wait');
    await waitReady(ctx, url, timing);
    step('owner');
    let token;
    try { token = await setupOwner(ctx, url, { email: owner.email, name: String(owner.name || owner.email).slice(0, 80), password: owner.password }); } finally {
      // La route de création du premier compte est refermée même en cas d'échec.
      step('harden');
      await apply(ctx, host, instance, stack, secrets, { setupPat: false });
    }
    await ctx.instances.update(instance.id, { config: { apiToken: token, tokenExpiresAt: new Date(Date.now() + 365 * 86_400_000).toISOString() } });
    Object.assign(job, { status: 'completed', step: 'done' });
    ctx.events.emit('netbird.deploy.completed', { domain: stack.domain, host: host.name }, { instanceId: instance.id, severity: 'info', persist: true });
  })().catch((e) => {
    const code = e instanceof NbError ? e.code : 'DEPLOY_FAILED';
    Object.assign(job, { status: 'failed', code });
    ctx.events.emit('netbird.deploy.failed', { code, step: job.step }, { instanceId: instance.id, severity: 'warning', persist: true });
  });
  return publicState(job);
}

export const publicState = (job) => (job ? { status: job.status, step: job.step, code: job.code, at: job.at } : null);

function deployed(instance) {
  const stack = stackOf(instance);
  const secrets = secretsOf(instance);
  if (!stack || !secrets) throw new NbError('NOT_DEPLOYED');
  return { stack, secrets };
}

export async function upgrade(ctx, instance, { server, dashboard }) {
  const { stack, secrets } = deployed(instance);
  const versions = { ...stack.versions, ...(server ? { server: assertVersion(server).replace(/^v/, '') } : {}), ...(dashboard ? { dashboard: `v${assertVersion(dashboard).replace(/^v/, '')}` } : {}) };
  const next = { ...stack, versions };
  const host = await resolveHost(ctx, instance.config);
  await apply(ctx, host, instance, next, secrets, { setupPat: false });
  await ctx.instances.update(instance.id, { config: { stack: JSON.stringify(next) } });
  return versions;
}

export async function serverStatus(ctx, instance) {
  const { stack } = deployed(instance);
  const host = await resolveHost(ctx, instance.config);
  let states;
  if (host.kind === 'docker') {
    const all = await dockerCall(() => dockerClient(ctx, host).listContainers(), 'DOCKER_UNREACHABLE');
    states = all.filter((c) => c.Labels?.[LABEL] === instance.id).map((c) => ({ name: nameOf(c), state: c.State, image: c.Image }));
  } else {
    const out = await runScript(ctx, host, `docker ps -a --filter ${q(`label=${LABEL}=${instance.id}`)} --format '{{.Names}}|{{.State}}|{{.Image}}'`);
    states = out.trim().split('\n').filter(Boolean).map((l) => { const [name, state, image] = l.split('|'); return { name, state, image }; });
  }
  return { host: host.name, kind: host.kind, domain: stack.domain, tls: stack.tls, versions: stack.versions, containers: states };
}

export async function serverLogs(ctx, instance, service, tail = 200) {
  if (!NAMES.includes(service)) throw new NbError('invalid_input');
  const host = await resolveHost(ctx, instance.config);
  const n = Math.min(Math.max(Number(tail) || 200, 1), 1000);
  if (host.kind === 'docker') return dockerCall(async () => { const r = await dockerClient(ctx, host).logs(service, { tail: n, timestamps: false }); return r.lines.map((l) => l.text).join('\n'); });
  return runScript(ctx, host, `docker logs --tail ${n} ${q(service)} 2>&1`);
}

/** Archive des données et de la configuration dans le volume `netbird_backups` de la machine (contient la clé du store). */
export async function backup(ctx, instance) {
  deployed(instance);
  const host = await resolveHost(ctx, instance.config);
  const file = `netbird-${new Date().toISOString().replace(/[:.]/g, '-')}.tgz`;
  const image = `alpine:${VERSIONS.backup}`;
  const binds = ['netbird_data:/src/data:ro', 'netbird_backups:/backups'];
  const cmd = ['tar', 'czf', `/backups/${file}`, '-C', '/src', '.'];
  if (host.kind === 'ssh') {
    await runScript(ctx, host, `docker run --rm ${[...binds, `${DIR}:/src/config:ro`].map((b) => `-v ${b}`).join(' ')} ${image} ${cmd.map(q).join(' ')}`, { timeoutMs: 600_000, failCode: 'BACKUP_FAILED' });
  } else {
    const client = dockerClient(ctx, host);
    await dockerCall(() => client.pullImage(image), 'IMAGE_PULL_FAILED');
    const { id } = await dockerCall(() => client.createContainer({ Image: image, Cmd: cmd, HostConfig: { Binds: [...binds, 'netbird_config:/src/config:ro'] } }), 'BACKUP_FAILED');
    try {
      await dockerCall(() => client.start(id), 'BACKUP_FAILED');
      let state;
      const until = Date.now() + 600_000;
      do {
        await new Promise((r) => setTimeout(r, 1000));
        state = (await dockerCall(() => client.inspect(id))).State;
      } while (state?.Running && Date.now() < until);
      if (state?.Running || state?.ExitCode !== 0) throw new NbError('BACKUP_FAILED');
    } finally { await client.remove(id, { force: true }).catch(() => {}); }
  }
  return { file, volume: 'netbird_backups', host: host.name };
}
