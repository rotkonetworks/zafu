import { lazy, Suspense, type ComponentType } from 'react';
import { Button } from '@repo/ui/components/ui/button';
import {
  EXPERIMENTS,
  setExperiment,
  useExperiment,
  useExperimentsRead,
  type Experiment,
} from '../hooks/experiments';

/**
 * A screen that is an experiment: while it is off, its chunk is never loaded
 * and a link or a typed path finds only this, with one tap to turn it on.
 * Checked on every render, so the router caching the route changes nothing.
 */
export const experimentGate = (
  id: Experiment,
  load: () => Promise<ComponentType>,
): ComponentType => {
  const Screen = lazy(() => load().then(Component => ({ default: Component })));
  const Gate = () => {
    const on = useExperiment(id);
    if (!useExperimentsRead()) {
      return null;
    }
    return on ? (
      <Suspense fallback={null}>
        <Screen />
      </Suspense>
    ) : (
      <div className='flex flex-col gap-3 p-4'>
        <p className='text-body text-fg-muted'>{EXPERIMENTS[id].label} is off · an experiment</p>
        <Button variant='secondary' onClick={() => void setExperiment(id, true)}>
          turn on
        </Button>
      </div>
    );
  };
  return Gate;
};
