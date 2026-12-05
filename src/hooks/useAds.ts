import { useEffect, useSyncExternalStore } from 'react';
import { AdsState, adsService } from '@/services/playout/adsService';

/** The commercials; redraws when they change. */
export const useAds = (): AdsState => {
  useEffect(() => {
    void adsService.load();
  }, []);
  return useSyncExternalStore(adsService.subscribe, adsService.getState, adsService.getState);
};
