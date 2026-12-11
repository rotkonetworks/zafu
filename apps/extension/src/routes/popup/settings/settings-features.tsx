import { Row } from '@repo/ui/components/ui/row';
import { localExtStorage } from '@repo/storage-chrome/local';
import { useStore } from '../../../state';
import { setCapabilityMode } from '../../../state/capability-modes';
import {
  EXPERIMENT_IDS,
  EXPERIMENTS,
  setExperiment,
  useExperiments,
} from '../../../hooks/experiments';
import { PopupPath } from '../paths';
import { Section, SettingsScreen } from './settings-screen';
import { useExplain, type ExplainId } from './settings-explain';
import { useStored } from './use-stored';

interface Feature {
  label: string;
  description: string;
  explain: ExplainId;
  /** undefined until its stored value is read: the row waits rather than flash "off" */
  useOn: () => boolean | undefined;
  set: (on: boolean) => void;
}

/** what zafu does on the pages you visit; each is off in the code while off */
const ON_PAGES: readonly Feature[] = [
  {
    label: 'passkeys',
    description: 'zafu as the passkey for sites you choose',
    explain: 'features.passkeys',
    useOn: () => {
      const modes = useStored('capabilityModes');
      return modes && modes.v?.['passkey'] === 'enabled';
    },
    set: on => void setCapabilityMode('passkey', on ? 'enabled' : 'disabled'),
  },
  {
    label: 'act as keplr',
    description: 'answers cosmos sites that only know keplr',
    explain: 'features.actAsKeplr',
    useOn: () => {
      const v = useStored('keplrCompat');
      return v && v.v === true;
    },
    set: on => void localExtStorage.set('keplrCompat', on),
  },
  {
    label: 'open zafu: links',
    description: 'a page can fill a screen · you review it',
    explain: 'privacy.zafuLinks',
    useOn: () => useStore(s => s.privacy.settings.openZafuLinks),
    set: on => void useStore.getState().privacy.setSetting('openZafuLinks', on),
  },
];

const FeatureRow = ({ f, explainProps }: { f: Feature; explainProps: Explain }) => {
  const on = f.useOn();
  return on === undefined ? null : (
    <Row
      type='toggle'
      label={f.label}
      description={f.description}
      checked={on}
      onChange={f.set}
      {...explainProps(f.explain)}
    />
  );
};

type Explain = (id: ExplainId) => { onExplain?: (label: string) => void };

/** features: every optional thing zafu does, one switch each */
export const SettingsFeatures = () => {
  const { explainProps, sheet } = useExplain();
  const experimentOn = useExperiments();
  return (
    <SettingsScreen title='features' category='features' home backPath={PopupPath.SETTINGS}>
      <div className='flex flex-col gap-4'>
        <Section title='on the pages you visit'>
          {ON_PAGES.map(f => (
            <FeatureRow key={f.label} f={f} explainProps={explainProps} />
          ))}
        </Section>
        <Section title='experiments'>
          {EXPERIMENT_IDS.map(id => (
            <Row
              key={id}
              type='toggle'
              label={EXPERIMENTS[id].label}
              description={EXPERIMENTS[id].note}
              checked={experimentOn(id)}
              onChange={v => void setExperiment(id, v)}
              {...explainProps('features.experiments')}
            />
          ))}
        </Section>
      </div>
      {sheet}
    </SettingsScreen>
  );
};
