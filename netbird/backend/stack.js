// Pile NetBird auto-hébergée : description UNIQUE des conteneurs et fichiers, rendue soit en Docker Compose (machine Linux),
// soit en appels d'API (hôte Docker). Format aligné sur `getting-started.sh` de la version épinglée (VERSIONS) : à revalider
// avant de changer de version majeure. YAML généré en JSON (sous-ensemble valide) : aucune injection par concaténation.
import { randomBytes } from 'node:crypto';
import { VERSIONS } from './validate.js';

const SUBNET = '172.30.0.0/24';
const PROXY_IP = '172.30.0.10';
export const NETWORK = 'netbird';
export const LABEL = 'ologicos.netbird';

export const newSecrets = () => ({
  authSecret: randomBytes(32).toString('base64').replaceAll('=', ''),
  storeKey: randomBytes(32).toString('base64'), // Go exige le remplissage `=`
  sessionKey: randomBytes(32).toString('base64'),
});

export function serverConfig({ domain, secrets, tls, trustedProxy }) {
  const url = `https://${domain}`;
  return JSON.stringify({ server: {
    listenAddress: ':80', exposedAddress: `${url}:443`, stunPorts: [3478], metricsPort: 9090, healthcheckAddress: ':9000', logLevel: 'info', logFile: 'console',
    authSecret: secrets.authSecret, dataDir: '/var/lib/netbird',
    auth: { issuer: `${url}/oauth2`, signKeyRefreshEnabled: true, sessionCookieEncryptionKey: secrets.sessionKey, dashboardRedirectURIs: [`${url}/nb-auth`, `${url}/nb-silent-auth`], cliRedirectURIs: ['http://localhost:53000/'] },
    reverseProxy: { trustedHTTPProxies: tls === 'traefik' ? [`${PROXY_IP}/32`] : trustedProxy ? [`${trustedProxy}/32`] : [] },
    store: { engine: 'sqlite', encryptionKey: secrets.storeKey },
  } }, null, 2);
}

/** Traefik en fournisseur « fichier » : pas de socket Docker monté. */
export function traefikRoutes(domain) {
  const host = `Host(\`${domain}\`)`;
  const tls = { certResolver: 'letsencrypt' };
  const router = (rule, service, priority) => ({ rule, service, priority, entryPoints: ['websecure'], tls });
  const grpc = ['/signalexchange.SignalExchange/', '/management.ManagementService/', '/management.ProxyService/'].map((p) => `PathPrefix(\`${p}\`)`).join(' || ');
  const api = ['/relay', '/ws-proxy/', '/api', '/oauth2'].map((p) => `PathPrefix(\`${p}\`)`).join(' || ');
  return JSON.stringify({ http: {
    routers: { dashboard: router(host, 'dashboard', 1), grpc: router(`${host} && (${grpc})`, 'h2c', 100), backend: router(`${host} && (${api})`, 'server', 100) },
    services: {
      dashboard: { loadBalancer: { servers: [{ url: 'http://dashboard:80' }] } },
      server: { loadBalancer: { servers: [{ url: 'http://netbird-server:80' }] } },
      h2c: { loadBalancer: { servers: [{ url: 'h2c://netbird-server:80' }] } },
    },
  } }, null, 2);
}

const dashboardEnv = (domain) => {
  const url = `https://${domain}`;
  return {
    NETBIRD_MGMT_API_ENDPOINT: url, NETBIRD_MGMT_GRPC_API_ENDPOINT: url, AUTH_AUDIENCE: 'netbird-dashboard', AUTH_CLIENT_ID: 'netbird-dashboard', AUTH_CLIENT_SECRET: '',
    AUTH_AUTHORITY: `${url}/oauth2`, USE_AUTH0: 'false', AUTH_SUPPORTED_SCOPES: 'openid profile email groups', AUTH_REDIRECT_URI: '/nb-auth', AUTH_SILENT_REDIRECT_URI: '/nb-silent-auth',
    NGINX_SSL_PORT: '443', LETSENCRYPT_DOMAIN: 'none',
  };
};

const traefikCommand = (email) => [
  '--log.level=INFO', '--providers.file.filename=/etc/traefik/dynamic.yml',
  '--entrypoints.web.address=:80', '--entrypoints.websecure.address=:443', '--entrypoints.websecure.allowACMEByPass=true',
  // Flux gRPC de longue durée : aucun délai.
  '--entrypoints.websecure.transport.respondingTimeouts.readTimeout=0', '--entrypoints.websecure.transport.respondingTimeouts.writeTimeout=0',
  '--entrypoints.websecure.transport.respondingTimeouts.idleTimeout=0', '--serverstransport.forwardingtimeouts.responseheadertimeout=0s', '--serverstransport.forwardingtimeouts.idleconntimeout=0s',
  '--entrypoints.web.http.redirections.entrypoint.to=websecure', '--entrypoints.web.http.redirections.entrypoint.scheme=https',
  `--certificatesresolvers.letsencrypt.acme.email=${email}`, '--certificatesresolvers.letsencrypt.acme.storage=/letsencrypt/acme.json', '--certificatesresolvers.letsencrypt.acme.tlschallenge=true',
];

/**
 * `stack` : { domain, email, tls: 'traefik'|'external', bind, trustedProxy, versions }.
 * → conteneurs { name, service, image, env, command, ports[{host,container,proto,ip}], files{dir,name,content}, volumes{nom: chemin} }.
 */
export function containers(stack, secrets, { setupPat = false } = {}) {
  const v = { ...VERSIONS, ...stack.versions };
  const external = stack.tls === 'external';
  const bind = stack.bind || '127.0.0.1';
  const list = [
    {
      name: 'netbird-server', service: 'netbird-server', image: `netbirdio/netbird-server:${v.server}`,
      env: setupPat ? { NB_SETUP_PAT_ENABLED: 'true' } : {}, command: ['--config', '/etc/netbird/config.yaml'],
      ports: [{ host: 3478, container: 3478, proto: 'udp' }, ...(external ? [{ host: 8081, container: 80, proto: 'tcp', ip: bind }] : [])],
      file: { dir: '/etc/netbird', name: 'config.yaml', volume: 'netbird_config', content: serverConfig({ ...stack, secrets }) }, volumes: { netbird_data: '/var/lib/netbird' },
    },
    {
      name: 'netbird-dashboard', service: 'dashboard', image: `netbirdio/dashboard:${v.dashboard}`, env: dashboardEnv(stack.domain),
      ports: external ? [{ host: 8080, container: 80, proto: 'tcp', ip: bind }] : [], volumes: {},
    },
  ];
  if (!external) {
    list.push({
      name: 'netbird-traefik', service: 'traefik', image: `traefik:${v.traefik}`, env: {}, command: traefikCommand(stack.email), ip: PROXY_IP,
      ports: [{ host: 443, container: 443, proto: 'tcp' }, { host: 80, container: 80, proto: 'tcp' }],
      file: { dir: '/etc/traefik', name: 'dynamic.yml', volume: 'netbird_traefik_config', content: traefikRoutes(stack.domain) }, volumes: { netbird_letsencrypt: '/letsencrypt' },
    });
  }
  return list;
}

const published = (p) => `${p.ip ? `${p.ip}:` : ''}${p.host}:${p.container}/${p.proto}`;

/** Docker Compose (JSON) + fichiers à écrire à côté. Les noms de volumes sont explicites (identiques à l'API Docker). */
export function composeFiles(stack, secrets, { instanceId, setupPat = false }) {
  const list = containers(stack, secrets, { setupPat });
  const volumes = {};
  const services = {};
  const files = {};
  for (const c of list) {
    for (const name of Object.keys(c.volumes)) volumes[name] = { name };
    if (c.file) files[c.file.name] = c.file.content;
    services[c.service] = {
      image: c.image, container_name: c.name, restart: 'unless-stopped', labels: { [LABEL]: instanceId },
      networks: c.ip ? { [NETWORK]: { ipv4_address: c.ip } } : [NETWORK],
      ...(c.command ? { command: c.command } : {}), ...(Object.keys(c.env).length ? { environment: c.env } : {}), ...(c.ports.length ? { ports: c.ports.map(published) } : {}),
      volumes: [...Object.entries(c.volumes).map(([n, p]) => `${n}:${p}`), ...(c.file ? [`./${c.file.name}:${c.file.dir}/${c.file.name}:ro`] : [])],
      logging: { driver: 'json-file', options: { 'max-size': '100m', 'max-file': '2' } },
    };
  }
  files['docker-compose.yml'] = JSON.stringify({ services, volumes, networks: { [NETWORK]: { name: NETWORK, ipam: { config: [{ subnet: SUBNET }] } } } }, null, 2);
  return files;
}

/** Corps `createContainer` (API Engine) d'un conteneur de la pile. */
export function dockerSpec(c, instanceId) {
  const binds = Object.entries(c.volumes).map(([n, p]) => `${n}:${p}`);
  if (c.file) binds.push(`${c.file.volume}:${c.file.dir}`);
  return {
    name: c.name, Image: c.image, Labels: { [LABEL]: instanceId }, Env: Object.entries(c.env).map(([k, val]) => `${k}=${val}`), ...(c.command ? { Cmd: c.command } : {}),
    ExposedPorts: Object.fromEntries(c.ports.map((p) => [`${p.container}/${p.proto}`, {}])),
    HostConfig: {
      Binds: binds, RestartPolicy: { Name: 'unless-stopped' }, LogConfig: { Type: 'json-file', Config: { 'max-size': '100m', 'max-file': '2' } },
      PortBindings: Object.fromEntries(c.ports.map((p) => [`${p.container}/${p.proto}`, [{ HostPort: String(p.host), ...(p.ip ? { HostIp: p.ip } : {}) }]])),
    },
    NetworkingConfig: { EndpointsConfig: { [NETWORK]: { Aliases: [c.service], ...(c.ip ? { IPAMConfig: { IPv4Address: c.ip } } : {}) } } },
  };
}
export const subnet = SUBNET;
