import { useState } from 'react';
import { cn } from '@repo/ui/lib/utils';
import { generateValidationFields } from '../state/seed-phrase/mnemonic';

/** three asked words plus six others from the same phrase, shuffled once. */
const makePool = (phrase: string[], answers: string[]) => {
  const rest = [...new Set(phrase)].filter(w => !answers.includes(w));
  const shuffle = <T,>(xs: T[]) => xs.sort(() => Math.random() - 0.5);
  return shuffle([...new Set(answers), ...shuffle(rest).slice(0, 6)]);
};

/**
 * The 3-word check: the only proof zafu accepts that a phrase lives outside
 * this browser. Used by onboarding and by settings > recovery phrase.
 * Tapping the last word again after a failed onPass retries it.
 */
export const PhraseCheck = ({
  phrase,
  busy,
  failNote,
  onPass,
}: {
  phrase: string[];
  busy?: boolean;
  failNote?: string;
  onPass: () => void;
}) => {
  const [asks] = useState(() => generateValidationFields(phrase, 3));
  const [pool] = useState(() =>
    makePool(
      phrase,
      asks.map(a => a.word),
    ),
  );
  const [done, setDone] = useState(0);
  const [wrong, setWrong] = useState(false);

  const cur = asks[Math.min(done, 2)]!;
  const pick = (word: string) => {
    if (word !== cur.word) {
      setWrong(true);
      return;
    }
    setWrong(false);
    if (done >= 2) {
      setDone(3);
      onPass();
      return;
    }
    setDone(done + 1);
  };

  const note =
    failNote ?? (wrong ? "that one doesn't match · please check your paper once more" : '');
  return (
    <div className='flex flex-col gap-[22px]'>
      <div className='flex items-baseline justify-between'>
        <span className='text-base text-fg-high'>tap word #{cur.index + 1}</span>
        <span className='text-label text-fg-muted'>{Math.min(done, 3)} of 3</span>
      </div>
      <div className='grid grid-cols-3 gap-2.5'>
        {pool.map((word, i) => (
          <button
            key={word}
            type='button'
            autoFocus={i === 0}
            disabled={busy}
            onClick={() => pick(word)}
            className='h-14 border border-border-soft bg-elev-1 text-[15px] text-fg-high transition-colors hover:border-border-hard hover:bg-elev-2 focus-visible:border-zigner-gold focus-visible:outline-none'
          >
            {word}
          </button>
        ))}
      </div>
      <span className={cn('h-[18px] text-label', note ? 'text-warning' : 'text-fg-muted')}>
        {note || 'from the words you wrote down'}
      </span>
    </div>
  );
};
