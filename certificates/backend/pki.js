// Clés, CSR, autorité interne et certificats auto-signés. Aucune E/S.
import { randomBytes, webcrypto, X509Certificate } from 'node:crypto';
import { isIP } from 'node:net';
import * as x509 from '@peculiar/x509';

x509.cryptoProvider.set(webcrypto);

const DAY_MS = 86_400_000;
const EC = { name: 'ECDSA', namedCurve: 'P-256' };
const RSA = { name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' };

const toPem = (label, der) => `-----BEGIN ${label}-----\n${Buffer.from(der).toString('base64').match(/.{1,64}/g).join('\n')}\n-----END ${label}-----\n`;
const fromPem = (pem) => Buffer.from(pem.replace(/-----[^-]+-----|\s/g, ''), 'base64');

const generateKeys = (keyType) => webcrypto.subtle.generateKey(keyType === 'rsa' ? RSA : EC, true, ['sign', 'verify']);
const exportKey = async (keys) => toPem('PRIVATE KEY', await webcrypto.subtle.exportKey('pkcs8', keys.privateKey));
const signingOf = (keyType) => (keyType === 'rsa' ? { name: 'RSASSA-PKCS1-v1_5' } : { name: 'ECDSA', hash: 'SHA-256' });
const serial = () => `01${randomBytes(15).toString('hex')}`;
/** CN facultatif (64 caractères au plus) : les noms qui font foi sont dans le SAN. */
const subjectOf = (name) => (name && name.length <= 64 ? `CN=${name.replace(/[,+="\\<>#;]/g, '')}` : '');
const altNames = (names) => new x509.SubjectAlternativeNameExtension(names.map((value) => ({ type: isIP(value) ? 'ip' : 'dns', value })), false);

export function certInfo(pem) {
  const c = new X509Certificate(pem);
  return { notBefore: new Date(c.validFrom).toISOString(), notAfter: new Date(c.validTo).toISOString(), issuer: c.issuer.replace(/\n/g, ', '), fingerprint: c.fingerprint256 };
}

export async function createCa({ name, years = 10, now = new Date() }) {
  const keys = await generateKeys('ec');
  const cert = await x509.X509CertificateGenerator.createSelfSigned({
    serialNumber: serial(), name: subjectOf(String(name).slice(0, 64)) || 'CN=OlogicOS CA',
    notBefore: new Date(now.getTime() - 60_000), notAfter: new Date(now.getTime() + years * 365 * DAY_MS),
    signingAlgorithm: signingOf('ec'), keys,
    extensions: [
      new x509.BasicConstraintsExtension(true, 0, true),
      new x509.KeyUsagesExtension(x509.KeyUsageFlags.keyCertSign | x509.KeyUsageFlags.cRLSign, true),
      await x509.SubjectKeyIdentifierExtension.create(keys.publicKey),
    ],
  });
  return { certificatePem: `${cert.toString('pem')}\n`, privateKeyPem: await exportKey(keys) };
}

/**
 * Certificat serveur signé par `ca` ({ certificatePem, privateKeyPem }) ou auto-signé (`ca` absent).
 * @returns {{ certificatePem, privateKeyPem }} — `certificatePem` contient la chaîne (feuille puis CA).
 */
export async function issueLocal({ names, ca = null, days = 397, keyType = 'ec', now = new Date() }) {
  const keys = await generateKeys(keyType);
  const base = {
    serialNumber: serial(),
    notBefore: new Date(now.getTime() - 60_000), notAfter: new Date(now.getTime() + days * DAY_MS),
    extensions: [
      new x509.BasicConstraintsExtension(false, undefined, true),
      new x509.KeyUsagesExtension(x509.KeyUsageFlags.digitalSignature | (keyType === 'rsa' ? x509.KeyUsageFlags.keyEncipherment : 0), true),
      new x509.ExtendedKeyUsageExtension([x509.ExtendedKeyUsage.serverAuth], false),
      altNames(names),
      await x509.SubjectKeyIdentifierExtension.create(keys.publicKey),
    ],
  };
  const subject = subjectOf(names[0]);
  let cert;
  if (ca) {
    const issuer = new x509.X509Certificate(ca.certificatePem);
    const signingKey = await webcrypto.subtle.importKey('pkcs8', fromPem(ca.privateKeyPem), EC, false, ['sign']);
    base.extensions.push(await x509.AuthorityKeyIdentifierExtension.create(issuer));
    // Un certificat ne dépasse jamais l'autorité qui le signe.
    if (base.notAfter > issuer.notAfter) base.notAfter = issuer.notAfter;
    cert = await x509.X509CertificateGenerator.create({ ...base, subject, issuer: issuer.subject, publicKey: keys.publicKey, signingKey, signingAlgorithm: signingOf('ec') });
  } else {
    cert = await x509.X509CertificateGenerator.createSelfSigned({ ...base, name: subject, keys, signingAlgorithm: signingOf(keyType) });
  }
  const chain = ca ? ca.certificatePem : '';
  return { certificatePem: `${cert.toString('pem')}\n${chain}`, privateKeyPem: await exportKey(keys) };
}

/** Clé et demande de signature (DER) pour ACME. */
export async function createCsr({ names, keyType = 'ec' }) {
  const keys = await generateKeys(keyType);
  const csr = await x509.Pkcs10CertificateRequestGenerator.create({ name: subjectOf(names[0]), keys, signingAlgorithm: signingOf(keyType), extensions: [altNames(names)] });
  return { der: Buffer.from(csr.rawData), privateKeyPem: await exportKey(keys) };
}
