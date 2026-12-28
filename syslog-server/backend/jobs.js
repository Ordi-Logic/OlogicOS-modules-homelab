import { runtime } from './state.js';

/** Toutes les 10 s : rapproche les écoutes, la rétention et les règles de la configuration, évalue la santé. */
export async function sync(instance) {
  return runtime.sync(instance);
}

/** Toutes les 10 min : applique le plafond de messages (la purge par âge est faite par l'index TTL). */
export async function prune(instance) {
  await runtime.prune(instance);
}
