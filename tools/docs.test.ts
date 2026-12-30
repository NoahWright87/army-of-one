import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

/** Why: agents/writing-docs.md. Code points at docs by name, so the names have to stay true. */
const root = resolve(__dirname, '..');
const files = execFileSync('git', ['ls-files', '-co', '--exclude-standard'], {
  cwd: root,
  encoding: 'utf8',
})
  .split('\n')
  .filter((f) => /\.(ts|mjs|js|md)$/.test(f) && existsSync(resolve(root, f)))
  .map((f) => ({ file: f, text: readFileSync(resolve(root, f), 'utf8') }));

describe('docs', () => {
  it('every link to a file in this repo leads somewhere', () => {
    const broken: string[] = [];
    for (const { file, text } of files) {
      const links = file.endsWith('.md')
        ? [...text.matchAll(/\]\((?!\w+:|#)([^)#\s]+)/g)].map((m) =>
            resolve(root, dirname(file), m[1]!),
          )
        : [];
      const named = [...text.matchAll(/\b(?:agents|docs|todos)\/[\w./-]+\.md\b/g)].map((m) =>
        resolve(root, m[0]),
      );
      for (const path of file === 'agents/writing-docs.md' ? links : [...links, ...named])
        if (!existsSync(path)) broken.push(`${file} -> ${path.slice(root.length + 1)}`);
    }
    expect(broken).toEqual([]);
  });

  it('no numbered decisions or phase labels: say why, or link to a page by name', () => {
    const tag = /\[(?:D|Q|E|AQ)\d+[a-z]?\]|\bPHASE\d+/;
    const found = files.flatMap(({ file, text }) =>
      text.split('\n').flatMap((line, i) => (tag.test(line) ? [`${file}:${i + 1}`] : [])),
    );
    expect(found).toEqual([]);
  });

  it('AGENTS.md stays short: every session loads all of it', () => {
    const agents = files.find((f) => f.file === 'AGENTS.md')!.text;
    expect(agents.split('\n').length).toBeLessThan(200);
  });
});
