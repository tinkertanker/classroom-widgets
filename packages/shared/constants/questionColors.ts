// Teacher question-card colors, one family per option index.
// Values are complete literal Tailwind class strings (same contract as
// pollColors.ts) so Tailwind's content scanner can extract them.
type Shade = 50 | 100 | 200 | 300 | 400 | 500 | 600 | 700 | 800 | 900;
type ShadeWithOpacity = `${Shade}` | `${Shade}/${number}`;
type ColorUtility<Prefix extends 'bg' | 'border' | 'text'> = `${Prefix}-${string}-${ShadeWithOpacity}`;

export type TailwindColorClass<Prefix extends 'bg' | 'border' | 'text'> =
  | ColorUtility<Prefix>
  | `${ColorUtility<Prefix>} dark:${ColorUtility<Prefix>}`;

export interface QuestionColorToken {
  readonly bg: TailwindColorClass<'bg'>;
}

export const questionColors = [
  {
    // Option A
    bg: 'bg-sage-100 dark:bg-sage-900/30',
  },
  {
    // Option B
    bg: 'bg-terracotta-100 dark:bg-terracotta-900/30',
  },
  {
    // Option C
    bg: 'bg-sky-100 dark:bg-sky-900/30',
  },
  {
    // Option D
    bg: 'bg-amber-100 dark:bg-amber-900/30',
  },
  {
    // Option E
    bg: 'bg-dusty-rose-100 dark:bg-dusty-rose-900/30',
  },
] as const satisfies readonly [QuestionColorToken, ...QuestionColorToken[]];

export const getQuestionColor = (index: number) => {
  return questionColors[index % questionColors.length];
};
