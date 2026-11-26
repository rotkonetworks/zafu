/**
 * The new phrase and its 3-word check - Onb3Phrase and Onb4Check boards.
 * Covered until revealed, never copyable. The wallet is sealed once the
 * check passes, or straight away on "back up later" (the reminder then
 * stays until the check passes in settings > recovery phrase).
 */

import { useEffect, useRef, useState } from 'react';
import { Navigate } from 'react-router-dom';
import { cn } from '@repo/ui/lib/utils';
import { Button } from '@repo/ui/components/ui/button';
import { useStore } from '../../../state';
import { PhraseCheck } from '../../../components/phrase-check';
import { usePageNav } from '../../../utils/navigate';
import { PagePath } from '../paths';
import { ONBOARDING_GENERATE_LENGTH } from './flow';
import { useOnboarding } from '.';
import { useFinalizeOnboarding } from './password/hooks';
import { SEED_PHRASE_ORIGIN } from './password/types';

const useSeal = () => {
  const { password } = useOnboarding();
  const { finalize, error, loading } = useFinalizeOnboarding();
  return {
    password,
    error,
    loading,
    /** checked: the word check passed, so the new wallet starts backed up */
    seal: (checked = false) => finalize(SEED_PHRASE_ORIGIN.NEWLY_GENERATED, password, checked),
  };
};

export const GenerateSeedPhrase = () => {
  const navigate = usePageNav();
  const phrase = useStore(s => s.seedPhrase.generate.phrase);
  const generate = useStore(s => s.seedPhrase.generate.generateRandomSeedPhrase);
  const [revealed, setRevealed] = useState(false);
  const wroteIt = useRef<HTMLButtonElement>(null);
  const { password, error, loading, seal } = useSeal();

  useEffect(() => {
    if (!phrase.length) {
      generate(ONBOARDING_GENERATE_LENGTH);
    }
  }, [generate, phrase.length]);

  if (!password) {
    return <Navigate to={PagePath.CREATE_PASSWORD} replace />;
  }

  return (
    <div className='flex flex-col gap-5'>
      <h1 className='font-display text-[38px] text-fg-high'>your recovery phrase</h1>
      <p className='text-body text-fg-muted'>
        write the 24 words on paper, in order. they are the wallet.
      </p>

      <div className='relative border border-border-soft bg-elev-1'>
        <ol className='grid grid-cols-4 p-3.5'>
          {Array.from({ length: ONBOARDING_GENERATE_LENGTH }, (_, i) => (
            <li key={i} className='flex h-[34px] items-baseline gap-2 px-1.5 pt-2'>
              <span className='w-[18px] text-right text-[11px] text-fg-dim'>{i + 1}</span>
              <span className='text-body text-fg-high'>{revealed ? phrase[i] : ''}</span>
            </li>
          ))}
        </ol>
        {!revealed && (
          <button
            type='button'
            autoFocus
            onClick={() => {
              setRevealed(true);
              // the cover unmounts; keep the keyboard on the next step
              requestAnimationFrame(() => wroteIt.current?.focus());
            }}
            className='absolute inset-0 flex flex-col items-center justify-center gap-2.5 border-0 bg-elev-1 text-body text-fg-high focus-visible:outline-none'
          >
            <span className='i-ph-eye size-[22px] text-zigner-gold' aria-hidden='true' />
            tap to reveal
            <span className='text-[11px] text-fg-muted'>make sure nobody can see your screen</span>
          </button>
        )}
      </div>

      <Button
        ref={wroteIt}
        disabled={!revealed}
        className='h-14 w-full text-[15px]'
        onClick={() => navigate(PagePath.CHECK_SEED_PHRASE)}
      >
        i wrote it down
      </Button>
      <button
        type='button'
        disabled={loading}
        onClick={() => void seal()}
        className={cn(
          'self-center bg-transparent text-label transition-colors hover:text-fg-high',
          error ? 'text-warning' : 'text-fg-muted',
        )}
      >
        {error ?? 'back up later · zafu will remind you before you receive'}
      </button>
    </div>
  );
};

export const CheckSeedPhrase = () => {
  const phrase = useStore(s => s.seedPhrase.generate.phrase);
  const { password, error, loading, seal } = useSeal();

  if (!password || phrase.length === 0) {
    return <Navigate to={PagePath.CREATE_PASSWORD} replace />;
  }
  return (
    <div className='flex flex-col gap-[22px]'>
      <h1 className='font-display text-[38px] text-fg-high'>quick check</h1>
      <PhraseCheck phrase={phrase} busy={loading} failNote={error} onPass={() => void seal(true)} />
    </div>
  );
};
