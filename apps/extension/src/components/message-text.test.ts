import { describe, expect, it } from 'vitest';
import { splitLinks } from './message-text';

const T = 't1PTs8DQifJxg6HmUq7AgYYFNkbyQa1zjgf';

describe('splitLinks', () => {
  it('pulls a payment link out of a sentence, without its trailing punctuation', () => {
    expect(splitLinks(`pay me here: zcash:${T}?amount=0.5. thanks`)).toEqual([
      'pay me here: ',
      { uri: `zcash:${T}?amount=0.5` },
      '. thanks',
    ]);
  });

  it('handles several links and none', () => {
    expect(splitLinks(`zcash:${T} or ZCASH:${T}?amount=1`)).toEqual([
      { uri: `zcash:${T}` },
      ' or ',
      { uri: `ZCASH:${T}?amount=1` },
    ]);
    expect(splitLinks('no links here')).toEqual(['no links here']);
  });

  it('pulls out zafu: links too', () => {
    expect(splitLinks('swap here: zafu:swap?from=eth&to=zec.')).toEqual([
      'swap here: ',
      { uri: 'zafu:swap?from=eth&to=zec' },
      '.',
    ]);
  });

  it("pulls out an https link, as a site's invite carries it", () => {
    expect(splitLinks('join my enclave · https://09396cbf.tee.rotko.net/join/7.')).toEqual([
      'join my enclave · ',
      { uri: 'https://09396cbf.tee.rotko.net/join/7' },
      '.',
    ]);
  });

  it('leaves a plain http link as text', () => {
    expect(splitLinks('see http://example.com')).toEqual(['see http://example.com']);
  });
});
