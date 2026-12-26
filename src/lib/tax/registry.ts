/**
 * Lightweight plugin registry for looking up TaxJurisdictionPlugins by id and tax year.
 */

import type { TaxJurisdictionPlugin, TaxRegistry } from './taxTypes.js';

function makeKey(id: string, taxYear: number): string {
  return `${id}:${taxYear}`;
}

/**
 * Creates a self-contained registry for jurisdiction tax plugins.
 */
export function createTaxRegistry(
  initialPlugins: readonly TaxJurisdictionPlugin[] = []
): TaxRegistry {
  const store = new Map<string, TaxJurisdictionPlugin>();

  const register = (plugin: TaxJurisdictionPlugin): void => {
    store.set(makeKey(plugin.id, plugin.taxYear), plugin);
  };

  for (const plugin of initialPlugins) {
    register(plugin);
  }

  return {
    register,
    get: (id: string, taxYear: number): TaxJurisdictionPlugin | undefined =>
      store.get(makeKey(id, taxYear)),
    has: (id: string, taxYear: number): boolean =>
      store.has(makeKey(id, taxYear)),
    list: (): TaxJurisdictionPlugin[] => Array.from(store.values()),
  };
}
