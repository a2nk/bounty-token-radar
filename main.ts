import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { boardIssue, buildRadar, dataScript, parseSnapshot } from './lib/model.ts';
import { buildDossier } from './vendor/makefun-board.ts';

const here = dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);

function option(name: string, fallback: string): string {
  const equal = args.find((arg) => arg.startsWith(`--${name}=`));
  if (equal) return equal.slice(name.length + 3);
  const index = args.indexOf(`--${name}`);
  return index >= 0 && args[index + 1] ? args[index + 1]! : fallback;
}

const input = option('input', '/input');
const inputFile = input.endsWith('.json') ? input : join(input, 'snapshot.json');
if (!existsSync(inputFile)) throw new Error(`No snapshot at ${inputFile}; use --input <file|directory>.`);
const output = resolve(option('output', process.env.MAKEFUN_OUTPUT_DIR ?? '/output'));
const snapshot = parseSnapshot(readFileSync(inputFile, 'utf8'));
const { board, radar } = buildRadar(snapshot);
const issue = boardIssue(board, snapshot);
if (issue) throw new Error(`The board fails validation: ${issue}`);

mkdirSync(output, { recursive: true });
writeFileSync(join(output, 'board.json'), `${JSON.stringify({ rows: board })}\n`);
writeFileSync(join(output, 'data.js'), dataScript(radar));

const dashboardSource = join(here, 'dashboard');
const screenshotsSource = join(here, 'screenshots');
if (existsSync(dashboardSource)) cpSync(dashboardSource, join(output, 'dashboard'), { recursive: true });
if (existsSync(screenshotsSource)) cpSync(screenshotsSource, join(output, 'screenshots'), { recursive: true });

const screenshotNames = existsSync(join(output, 'screenshots'))
  ? readdirSync(join(output, 'screenshots')).filter((name) => statSync(join(output, 'screenshots', name)).isFile())
  : [];
if (existsSync(join(output, 'dashboard')) && screenshotNames.length >= 3) {
  writeFileSync(join(output, 'dossier.json'), buildDossier(output, { text_max_bytes: 65_536 }));
} else {
  process.stdout.write('token radar: dashboard and three final screenshots are needed before dossier generation.\n');
}
process.stdout.write(`token radar: scanned ${snapshot.protocols.length}; covered ${snapshot.watchlist.length}; wrote ${board.length} ranked rows and ${radar.live_size} live comparisons to ${output}\n`);
