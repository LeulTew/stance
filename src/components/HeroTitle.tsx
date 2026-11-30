import { motion } from 'motion/react';
import { useState } from 'react';

/*
 * Home title effects, ported to motion/react from React Bits (reactbits.dev, MIT + Commons Clause)
 * using the defaults in the text-motion-reactbits skill catalog, sped up for a title that is
 * seen on every visit. One effect plays per Home open, in rotation.
 *   SplitText: chars opacity 0→1, y 40→0, power3.out, stagger .05 (here .7s / .03).
 *   BlurText:  words blur 10→5→0, opacity 0→.5→1, y −50→5→0, .35/step, stagger .2 (here .25 / .12).
 *   Shuffle:   each char is a clipped strip of glyphs that rolls to the real one, .35 power3.out, .03.
 * All visual copy is aria-hidden; the h1's aria-label carries the real text.
 */

export const HERO_LINES = ['I wanna know', 'where u stand?'] as const;
export type HeroEffect = 'split' | 'blur' | 'shuffle';
const EFFECTS: HeroEffect[] = ['split', 'blur', 'shuffle'];
const POWER3_OUT = [0.215, 0.61, 0.355, 1] as const;
const CHARS = HERO_LINES.join('').replace(/ /g, '').length;
const WORDS = HERO_LINES.join(' ').split(' ').length;

/** When each effect has finished, in ms. Home holds briefly after this, then shrinks the title. */
export const HERO_END_MS: Record<HeroEffect, number> = {
  split: Math.round(((CHARS - 1) * 0.03 + 0.7) * 1000),
  blur: Math.round(((WORDS - 1) * 0.12 + 0.5) * 1000),
  shuffle: Math.round(((CHARS - 1) * 0.03 + 0.35 + 0.1) * 1000),
};

const KEY = 'stance_hero_fx';
/** Next effect in the rotation; stored so each open of Home gets a different one. */
export function nextHeroEffect(): HeroEffect {
  try {
    const n = (Number(localStorage.getItem(KEY)) || 0) % EFFECTS.length;
    localStorage.setItem(KEY, String(n + 1));
    return EFFECTS[n];
  } catch {
    return EFFECTS[Math.floor(Math.random() * EFFECTS.length)];
  }
}

const GLYPHS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ?!';
const isU = (word: string) => word === 'u';

/** Lays out the two lines as whole words, calling `renderChar` with a running letter index. */
function Lines({ renderWord }: { renderWord: (word: string, wordIndex: number, charStart: number) => React.ReactNode }) {
  let c = 0;
  let w = 0;
  return (
    <>
      {HERO_LINES.map((line) => (
        <span key={line} className="block pb-[0.06em]" aria-hidden="true">
          {line.split(' ').flatMap((word, i) => {
            const node = <span key={word + i} className={`inline-block whitespace-nowrap ${isU(word) ? 'text-volt' : ''}`}>{renderWord(word, w, c)}</span>;
            c += word.length;
            w += 1;
            return i ? [' ', node] : [node];
          })}
        </span>
      ))}
    </>
  );
}

function SplitText() {
  return (
    <Lines
      renderWord={(word, _w, start) =>
        [...word].map((ch, i) => (
          <motion.span
            key={i}
            className="inline-block"
            initial={{ opacity: 0, transform: 'translateY(40px)' }}
            animate={{ opacity: 1, transform: 'translateY(0px)' }}
            transition={{ duration: 0.7, delay: (start + i) * 0.03, ease: POWER3_OUT }}
          >
            {ch}
          </motion.span>
        ))
      }
    />
  );
}

function BlurText() {
  return (
    <Lines
      renderWord={(word, w) => (
        <motion.span
          className="inline-block"
          initial={{ filter: 'blur(10px)', opacity: 0, transform: 'translateY(-50px)' }}
          animate={{
            filter: ['blur(10px)', 'blur(5px)', 'blur(0px)'],
            opacity: [0, 0.5, 1],
            transform: ['translateY(-50px)', 'translateY(5px)', 'translateY(0px)'],
          }}
          transition={{ duration: 0.5, times: [0, 0.5, 1], delay: w * 0.12, ease: 'linear' }}
        >
          {word}
        </motion.span>
      )}
    />
  );
}

/** One slot-machine column: three random glyphs then the real letter, rolled into view. */
function ShuffleChar({ ch, delay }: { ch: string; delay: number }) {
  // Random glyphs are picked once per mount so the strip doesn't change mid-roll.
  const [strip] = useState(() => Array.from({ length: 3 }, () => GLYPHS[Math.floor(Math.random() * GLYPHS.length)]));
  return (
    <span className="relative inline-block overflow-hidden align-bottom" style={{ height: '1em', lineHeight: 1 }}>
      <span className="invisible">{ch}</span>
      <motion.span
        className="absolute inset-x-0 top-0 flex flex-col items-center"
        initial={{ transform: 'translateY(0%)' }}
        animate={{ transform: 'translateY(-75%)' }}
        transition={{ duration: 0.35, delay, ease: POWER3_OUT }}
      >
        {strip.map((g, i) => (
          <span key={i} className="block h-[1em] opacity-60">{g}</span>
        ))}
        <span className="block h-[1em]">{ch}</span>
      </motion.span>
    </span>
  );
}

function Shuffle() {
  return (
    <Lines
      renderWord={(word, _w, start) => [...word].map((ch, i) => <ShuffleChar key={i} ch={ch} delay={(start + i) * 0.03} />)}
    />
  );
}

export function HeroTitleText({ effect }: { effect: HeroEffect }) {
  if (effect === 'blur') return <BlurText />;
  if (effect === 'shuffle') return <Shuffle />;
  return <SplitText />;
}
