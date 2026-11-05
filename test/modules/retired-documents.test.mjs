/*
These files have been retired.
A citation of one points at nothing, and a sweep by grep only finds the
spellings someone thought of, so this spec reads every tracked text file.
Cite current repository documentation or source.

v3/ is frozen and CHANGELOG.md is history.  The two exempt files are the ones
that handle a retired name on purpose, and this file names them too.
*/
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { extname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect } from 'chai';

const ROOT = fileURLToPath(new URL('../..', import.meta.url));

const RETIRED =
  /\bPLAN\.md\b|\bDEVELOPMENT_PROCESS\.md\b|\bEXECUTIVE_SUMMARY\.md\b|\bsrc\/README\.md\b|(?<![\w-])plan\/(?:rounds|INDEX)\b/;

const TEXT = new Set([
  '.csv',
  '.html',
  '.js',
  '.json',
  '.md',
  '.mjs',
  '.mts',
  '.ts',
  '.yml',
]);

const EXEMPT = new Set([
  'CHANGELOG.md',
  'scripts/status/document-links.mjs',
  'test/modules/retired-documents.test.mjs',
  'test/modules/status-markdown.test.mjs',
]);

/** Tracked and new text files that are not frozen history. */
function files() {
  return execFileSync(
    'git',
    ['ls-files', '--cached', '--others', '--exclude-standard'],
    { cwd: ROOT, encoding: 'utf8', maxBuffer: 1 << 26 },
  )
    .split('\n')
    .filter(
      (f) =>
        f !== '' &&
        !f.startsWith('v3/') &&
        !EXEMPT.has(f) &&
        TEXT.has(extname(f)),
    );
}

/** @returns `path:line` for each match in `text`. */
function citations(path, text) {
  return text.split('\n').flatMap((line, i) => {
    // The upstream workflow still names the retired support document.
    if (
      path === '.github/workflows/tests.yml' &&
      line.trim() ===
        '# measured value lives here and in the support sentence in src/README.md. A'
    ) {
      return [];
    }
    return RETIRED.test(line) ? [`${path}:${i + 1}`] : [];
  });
}

describe('retired documents', () => {
  it('finds a citation in each spelling', () => {
    for (const line of [
      'see PLAN.md',
      'DEVELOPMENT_PROCESS.md',
      'EXECUTIVE_SUMMARY.md',
      'src/README.md',
      '../../plan/rounds/x.md',
      'plan/INDEX.md',
    ]) {
      expect(citations('f', line), line).to.eql(['f:1']);
    }
    expect(citations('f', 'debug/network-plan.json')).to.eql([]);
    expect(citations('f', 'a README.md')).to.eql([]);
  });

  it('no file cites one', () => {
    const paths = files();

    expect(paths.length).to.be.greaterThan(200);

    const found = paths.flatMap((path) =>
      citations(path, readFileSync(join(ROOT, path), 'utf8')),
    );

    expect(found).to.eql([]);
  });
});
