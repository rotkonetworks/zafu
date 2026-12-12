/**
 * The sites a falconed key was given to stay given: a relying party pins it
 * at sign-in and an app pins it before sealing, so dropping it later (the
 * experiment turned off) would lock the person out. Like a card's
 * `given.falconed`, once given it is always given; the list is in the backup.
 */
import { localExtStorage } from '@repo/storage-chrome/local';
import { pqContactsOn } from './mike';

/** this site gets the falconed key: given before, or post-quantum contacts on (and now remembered) */
export const siteGetsFalconed = async (origin: string): Promise<boolean> => {
  const given = (await localExtStorage.get('zidPqSites')) ?? [];
  if (given.includes(origin)) {
    return true;
  }
  if (!(await pqContactsOn())) {
    return false;
  }
  await localExtStorage.set('zidPqSites', [
    ...((await localExtStorage.get('zidPqSites')) ?? []),
    origin,
  ]);
  return true;
};
