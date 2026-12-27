// Collections du module : `certificates` (un document par certificat) et `state` (compte ACME, autorité interne).
import { CertError } from './errors.js';

const col = (ctx, iid, name) => {
  if (!ctx.db) throw new CertError('STORAGE_UNAVAILABLE', 503);
  return ctx.db.forInstance(iid).collection(name);
};

export const listCerts = async (ctx, iid) => (await col(ctx, iid, 'certificates').find({}, { sort: { createdAt: 1 } }).toArray()).map(({ _id, instanceId, ...c }) => c);
export async function getCert(ctx, iid, certId) {
  const doc = await col(ctx, iid, 'certificates').findOne({ certId: String(certId) });
  if (!doc) throw new CertError('NOT_FOUND', 404);
  const { _id, instanceId, ...c } = doc;
  return c;
}
// Pas d'`insertOne` : les insertions des collections déclarées sont mises en tampon (métriques), un certificat doit être écrit tout de suite.
export const insertCert = (ctx, iid, doc) => col(ctx, iid, 'certificates').updateOne({ certId: doc.certId }, { $set: doc }, { upsert: true });
export const updateCert = (ctx, iid, certId, set) => col(ctx, iid, 'certificates').updateOne({ certId }, { $set: { ...set, updatedAt: new Date() } });
export const deleteCert = (ctx, iid, certId) => col(ctx, iid, 'certificates').deleteOne({ certId });

/** Valeur chiffrée (clé maître) liée à l'instance et à son usage. */
export async function loadSecret(ctx, iid, key) {
  const doc = await col(ctx, iid, 'state').findOne({ key });
  return doc ? JSON.parse(ctx.crypto.decrypt(doc.payload, `${key}:${iid}`)) : null;
}
export const saveSecret = (ctx, iid, key, value) => col(ctx, iid, 'state').updateOne({ key }, { $set: { payload: ctx.crypto.encrypt(JSON.stringify(value), `${key}:${iid}`), ts: new Date() } }, { upsert: true });
