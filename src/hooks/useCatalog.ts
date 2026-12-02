import { useEffect, useSyncExternalStore } from 'react';
import { CatalogState, catalogService } from '@/services/playout/catalogService';

/** The music database; redraws when it changes. */
export const useCatalog = (): CatalogState => {
  useEffect(() => {
    void catalogService.load();
  }, []);
  return useSyncExternalStore(catalogService.subscribe, catalogService.getState, catalogService.getState);
};
