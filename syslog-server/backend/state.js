import { createRuntime } from './runtime.js';

/** Un seul runtime par processus : les serveurs syslog des instances hébergées par ce nœud. */
export const runtime = createRuntime();
