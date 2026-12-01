/** the live experiments setting (config/experiments has the table and the rule) */

import { useSyncExternalStore } from 'react';
import { localExtStorage } from '@repo/storage-chrome/local';
import { experimentIn, type Experiment, type ExperimentInputs } from '../config/experiments';

export { EXPERIMENT_IDS, EXPERIMENTS, type Experiment } from '../config/experiments';

/** unset until storage is read: until then every experiment is off */
let stored: ExperimentInputs | undefined;
const listeners = new Set<() => void>();
const apply = (next: ExperimentInputs) => {
  stored = next;
  listeners.forEach(l => l());
};

try {
  void Promise.all([localExtStorage.get('experiments'), localExtStorage.get('betaFeatures')]).then(
    ([experiments, betaFeatures]) => apply({ experiments, betaFeatures }),
  );
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'local' && ('experiments' in changes || 'betaFeatures' in changes)) {
      apply({
        experiments:
          'experiments' in changes ? changes['experiments']?.newValue : stored?.experiments,
        betaFeatures:
          'betaFeatures' in changes ? changes['betaFeatures']?.newValue : stored?.betaFeatures,
      });
    }
  });
} catch {
  // no extension storage (tests): the build's default stands
  stored = {};
}

/** for event handlers, loaders and other realms: the setting as last read */
export const experimentOn = (id: Experiment): boolean => !!stored && experimentIn(stored, id);

/** read from storage now: for a page that must not act on a default it hasn't read yet */
export const experimentOnNow = async (id: Experiment): Promise<boolean> =>
  experimentIn(
    {
      experiments: await localExtStorage.get('experiments'),
      betaFeatures: await localExtStorage.get('betaFeatures'),
    },
    id,
  );

const subscribe = (l: () => void) => (listeners.add(l), () => listeners.delete(l));

/** for screens: re-renders when the setting changes */
export const useExperiment = (id: Experiment): boolean =>
  useSyncExternalStore(subscribe, () => experimentOn(id));

/** for a screen that checks several: one subscription, one predicate */
export const useExperiments = (): ((id: Experiment) => boolean) => {
  const now = useSyncExternalStore(subscribe, () => stored);
  return id => !!now && experimentIn(now, id);
};

/** whether the setting has been read yet: a page that must not flash "off" waits for it */
export const useExperimentsRead = (): boolean =>
  useSyncExternalStore(subscribe, () => stored !== undefined);

export const setExperiment = async (id: Experiment, on: boolean): Promise<void> => {
  const experiments = (await localExtStorage.get('experiments')) ?? {};
  await localExtStorage.set('experiments', { ...experiments, [id]: on });
};

/**
 * Someone already using an experiment (a pool position, say) keeps it: on once,
 * unless they turned it off themselves, so their money never sits behind a
 * switch they did not know about.
 */
export const keepExperimentOn = async (id: Experiment): Promise<void> => {
  const experiments = (await localExtStorage.get('experiments')) ?? {};
  if (experiments[id] === undefined && !experimentOn(id)) {
    await localExtStorage.set('experiments', { ...experiments, [id]: true });
  }
};
