// Build the complete static documentation artifact; never publish it.
import { spawnSync } from 'node:child_process';
import {
  copyFileSync,
  existsSync,
  lstatSync,
  mkdirSync,
  readlinkSync,
  readFileSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join, posix } from 'node:path';
import { fileURLToPath } from 'node:url';

import { getDocsModel } from '../documentation/site/src/lib/docs-model.mjs';

const ROOT = fileURLToPath(new URL('../', import.meta.url));
const OUTPUT = join(ROOT, 'site');

/** Copy only tracked runtime artifacts, preserving the frozen v3 site. */
export function copyV3Archive({ root = ROOT, output = OUTPUT } = {}) {
  const result = spawnSync(
    'git',
    ['ls-files', '-z', '--', 'v3/documentation'],
    { cwd: root, encoding: 'utf8' },
  );
  if (result.status !== 0)
    throw new Error('Could not enumerate tracked v3 documentation artifacts.', {
      cause: result.error,
    });
  const files = result.stdout.split('\0').filter(Boolean);
  const tracked = new Set(files);
  let copied = 0;
  const copy = (source, relative) => {
    if (!lstatSync(join(root, source)).isFile())
      throw new Error(`Archive artifact must be a regular file: ${source}`);
    const to = join(output, 'v3', relative);
    mkdirSync(dirname(to), { recursive: true });
    copyFileSync(join(root, source), to);
    copied++;
  };
  for (const source of files) {
    const relative = source.slice('v3/documentation/'.length);
    if (
      !/^(?:index\.html|versions\.json|(?:css|font|img|js|demos)\/)/.test(
        relative,
      )
    )
      continue;
    const from = join(root, source);
    if (!lstatSync(from).isSymbolicLink()) {
      copy(source, relative);
      continue;
    }
    // Historical gist URLs are tracked symlinks to demo directories. Flatten
    // only their tracked target files; copying a directory recursively would
    // also publish untracked local files and is not portable to static hosts.
    const target = posix.normalize(
      posix.join(posix.dirname(source), readlinkSync(from)),
    );
    if (!target.startsWith('v3/documentation/'))
      throw new Error(`Archive link escapes documentation: ${source}`);
    if (tracked.has(target)) {
      copy(target, relative);
      continue;
    }
    const children = files.filter((file) => file.startsWith(`${target}/`));
    if (children.length === 0)
      throw new Error(
        `Archive link has no tracked target artifacts: ${source}`,
      );
    for (const child of children)
      copy(child, `${relative}/${child.slice(target.length + 1)}`);
  }
  if (!existsSync(join(output, 'v3/index.html')))
    throw new Error('The tracked v3 documentation archive is missing.');
  // Archived demos historically loaded the v3 bundle through two relative
  // paths outside their own directories. Supply the frozen checked-in bundle
  // at those output-only aliases; no v3 build or source edit is needed.
  const bundle = join(root, 'v3/documentation/js/cytoscape.min.js');
  for (const relative of [
    'build/cytoscape.umd.js',
    'v3/demos/cytoscape.js/build/cytoscape.js',
  ]) {
    const to = join(output, relative);
    mkdirSync(dirname(to), { recursive: true });
    copyFileSync(bundle, to);
    copied++;
  }
  return copied;
}

export function buildDocsSite() {
  if (existsSync(OUTPUT) && lstatSync(OUTPUT).isSymbolicLink())
    throw new Error('Refusing to build into a symlinked site/ directory.');
  const model = getDocsModel();
  const modelPath = join(ROOT, 'build/docs-site/model.json');
  mkdirSync(dirname(modelPath), { recursive: true });
  writeFileSync(modelPath, JSON.stringify(model));

  const astroPackage = fileURLToPath(import.meta.resolve('astro/package.json'));
  const astro = JSON.parse(readFileSync(astroPackage, 'utf8'));
  const cli = join(dirname(astroPackage), astro.bin.astro);
  const result = spawnSync(
    process.execPath,
    [cli, 'build', '--root', 'documentation/site'],
    {
      cwd: ROOT,
      stdio: 'inherit',
      env: {
        ...process.env,
        ASTRO_TELEMETRY_DISABLED: '1',
        CYTOSCAPE_DOCS_MODEL: modelPath,
      },
    },
  );
  if (result.status !== 0)
    throw new Error(
      `Astro build failed (${result.status ?? result.signal ?? 'not started'}).`,
      { cause: result.error },
    );
  copyFileSync(
    join(ROOT, 'v3/documentation/img/cytoscape-logo.svg'),
    join(OUTPUT, 'docs-logo.svg'),
  );
  // Portable, origin-relative discovery outputs generated from the same census.
  writeFileSync(
    join(OUTPUT, 'docs/api.json'),
    JSON.stringify(
      {
        version: model.version,
        sourceRevision: model.sourceRevision,
        ...model.apiModel,
        topics: model.topics.map(({ id, title, url, parent }) => ({
          id,
          title,
          url,
          parent,
        })),
        pages: model.memberPages.map(({ name, slug, path }) => ({
          name,
          url: `/docs/api/${slug}/`,
          topicPath: path.map((part) => part.title),
        })),
      },
      null,
      2,
    ) + '\n',
  );
  writeFileSync(
    join(OUTPUT, 'docs/llms.txt'),
    [
      '# Cytoscape.js preview',
      '',
      'Generated API contracts; provisional directions remain marked. Source JSDoc is authoritative.',
      'Links are relative to this document. These outputs have not been evaluated for agent task success.',
      '',
      '- [Introduction](introduction/)',
      '- [Complete guide and API](reference/)',
      '- [Structured API JSON](api.json)',
      ...model.topics.map(
        ({ url, path }) =>
          `- [${path.map((part) => part.title).join(' > ')}](${url.replace(/^\/docs\//, '')})`,
      ),
      ...model.memberPages.map(({ name, slug }) => `- [${name}](api/${slug}/)`),
      '',
    ].join('\n'),
  );
  const archived = copyV3Archive();
  console.log(
    `Documentation: ${model.narrative.length} prose sections, ${model.api.members} API members; ${archived} archived v3 files → site/`,
  );
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1])
  buildDocsSite();
