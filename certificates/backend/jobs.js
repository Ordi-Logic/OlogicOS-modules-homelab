import { sweep } from './service.js';

export const renew = (instance, ctx, { signal } = {}) => sweep(ctx, instance, { signal });
