import { useEffect, useSyncExternalStore } from 'react';
import { PlannerState, plannerService } from '@/services/playout/plannerService';

/** The format planner; redraws when it changes. */
export const usePlanner = (): PlannerState => {
  useEffect(() => {
    void plannerService.load();
  }, []);
  return useSyncExternalStore(plannerService.subscribe, plannerService.getState, plannerService.getState);
};
