import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const readSource = (relativePath: string) =>
  readFileSync(fileURLToPath(new URL(relativePath, import.meta.url)), 'utf8');

const CONSUMERS = [
  { name: 'Questions.tsx', source: readSource('./Questions.tsx') },
  {
    name: 'QuestionsActivity.tsx',
    source: readSource('../../../../../student/components/QuestionsActivity.tsx')
  }
];

describe('question colour consumers', () => {
  // Interpolating a whole token object stringifies to "[object Object]", which
  // is what the teacher widget used to emit as a className.
  it.each(CONSUMERS)('$name never interpolates a whole colour object', ({ source }) => {
    const colourVariables = [
      ...source.matchAll(/(?:const|let)\s+([A-Za-z_$][\w$]*)\s*=\s*get(?:Student)?QuestionColor\s*\(/g)
    ].map((match) => match[1]);

    expect(colourVariables.length).toBeGreaterThan(0);

    for (const variable of colourVariables) {
      // `${colour}` is the bug; `${colour.bg}` is the fix.
      const bareInterpolation = new RegExp(`\\$\\{\\s*${variable}\\s*\\}`);
      expect(source, `bare \${${variable}} interpolation`).not.toMatch(bareInterpolation);
    }
  });
});
