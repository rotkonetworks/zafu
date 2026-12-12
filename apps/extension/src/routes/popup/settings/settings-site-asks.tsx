import { useEffect, useState } from 'react';
import { RowGroup } from '@repo/ui/components/ui/row';
import { CAPABILITY_META, REQUESTABLE, type Capability } from '@repo/storage-chrome/capabilities';
import { PopupPath } from '../paths';
import { SettingsScreen } from './settings-screen';
import { OptionsRow } from './sheet-options';
import { useExplain } from './settings-explain';
import { getCapabilityModes, setCapabilityMode } from '../../../state/capability-modes';
import {
  DEFAULT_ON,
  withDefault,
  type CapabilityMode,
  type CapabilityModeMap,
} from '../../../utils/capability-decision';

/**
 * What zafu offers sites at all, one row per kind of request a site can make
 * today. `off` here is the global "zafu does not do this"; a denial on one
 * site's row is a decision about that site only. Passkeys are a feature of
 * zafu's own, switched under features, so they are not here.
 */
export const SITE_ASKS = [...REQUESTABLE].filter(c => c !== 'passkey');

const MODES: readonly { value: CapabilityMode; label: string; desc: string }[] = [
  { value: 'unset', label: 'ask', desc: 'the first site to ask brings one question' },
  { value: 'enabled', label: 'on', desc: 'each site still asks for its own permission' },
  { value: 'disabled', label: 'off', desc: 'zafu declines for every site, without asking' },
];

export const SettingsSiteAsks = () => {
  const [modes, setModes] = useState<CapabilityModeMap | null>(null);
  const { explainProps, sheet } = useExplain();

  useEffect(() => {
    void getCapabilityModes().then(setModes);
  }, []);

  const set = (cap: Capability, mode: CapabilityMode): void => {
    setModes(m => (m ? { ...m, [cap]: mode } : m));
    void setCapabilityMode(cap, mode);
  };

  return (
    <SettingsScreen title='what sites may ask' backPath={PopupPath.SETTINGS_SITES}>
      {modes && (
        <RowGroup>
          {SITE_ASKS.map(cap => (
            <OptionsRow
              key={cap}
              label={CAPABILITY_META[cap].label}
              description={CAPABILITY_META[cap].description}
              value={withDefault(cap, modes[cap] ?? 'unset')}
              // on by default: there is no "ask" to go back to
              options={DEFAULT_ON.has(cap) ? MODES.filter(m => m.value !== 'unset') : MODES}
              onPick={mode => set(cap, mode)}
              {...explainProps('sites.asks')}
            />
          ))}
        </RowGroup>
      )}
      {sheet}
    </SettingsScreen>
  );
};
