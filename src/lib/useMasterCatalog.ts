import { useMemo } from 'react';
import type { MasterCatalog } from '@/lib/requirementExtraction';
import { quotableItems } from '@/data/seedDecodification';
import { useApp } from '@/context/AppContext';

/**
 * The Item Master as every quoting surface should see it: the LIVE groups,
 * codes and decodification masters from app state, with the codes already
 * narrowed to what a document may put on a line.
 *
 * Reading the seed arrays directly — which the inbox modals used to do — means
 * an item code released this session never appears in the enquiry match or in
 * the "add catalogue item" picker. Everything downstream of the Item Master
 * goes through here instead, so releasing a code shows up immediately.
 */
export function useMasterCatalog(): MasterCatalog {
  const { itemGroups, itemCodes, decodificationMasters, productLimitations } = useApp();
  return useMemo(
    () => ({
      groups: itemGroups,
      codes: quotableItems(itemCodes),
      masters: decodificationMasters,
      // The limitation guide travels with the catalogue: a line cannot be read
      // against the family's rules unless the rules arrive with the family.
      limitations: productLimitations,
    }),
    [itemGroups, itemCodes, decodificationMasters, productLimitations]
  );
}
