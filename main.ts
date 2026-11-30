// Token launch radar, entry for make.fun's token-radar-01 (Node 22+, standard library only).
//
// Reads the sealed snapshot (/input/snapshot.json, or --input <file|dir>), fits a market-cap/TVL multiple
// on the protocols whose token already trades, tests every term of that fit out of sample, estimates
// launch odds from the peers' record, and ranks every pre-token protocol by
//     implied value = TVL x fitted multiple x launch odds.
// Writes board.json and data.js to the output directory (MAKEFUN_OUTPUT_DIR, default /output), copies
// dashboard/ and screenshots/ beside them and writes dossier.json last.
// No network, no clock, no randomness: two runs write the same bytes.
//
//   mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts --input <kit>/input/snapshot.json

import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseSnapshot } from './lib/snapshot.ts';
import { accountingIssue, boardIssue, buildRadar, dataScript } from './lib/radar.ts';
import { buildDossier } from './vendor/makefun-board.ts';

const here = fileURLToPath(new URL('.', import.meta.url));

function arg(name: string, fallback: string): string {
  const at = process.argv.indexOf(`--${name}`);
  if (at >= 0 && at + 1 < process.argv.length) return process.argv[at + 1]!;
  const joined = process.argv.find((a) => a.startsWith(`--${name}=`));
  return joined === undefined ? fallback : joined.slice(name.length + 3);
}

function fail(message: string, code = 1): never {
  process.stderr.write(`token radar: ${message}\n`);
  process.exit(code);
}

const inputArg = arg('input', '/input');
const inputFile = inputArg.endsWith('.json') ? inputArg : join(inputArg, 'snapshot.json');
if (!existsSync(inputFile)) fail(`no snapshot at ${inputFile}: pass --input <snapshot.json|directory>`, 2);
const out = arg('output', process.env.MAKEFUN_OUTPUT_DIR ?? '/output');

const snapshot = parseSnapshot(readFileSync(inputFile, 'utf8'));
const { board, radar } = buildRadar(snapshot);

/**
 * No name is special-cased: search the value model's own source and the page for the name or slug of
 * any ranked protocol, as a whole word. lib/farm.ts is left out on purpose: its fee table names chains,
 * and a chain can share its name with a protocol.
 */
function namesInCode(files: string[]): string[] {
  const source = files.map((f) => readFileSync(join(here, f), 'utf8')).join('\n');
  const found = new Set<string>();
  for (const row of radar.rows) {
    for (const word of [row.name, row.slug]) {
      const escaped = word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      if (new RegExp(`(?<![A-Za-z0-9-])${escaped}(?![A-Za-z0-9-])`).test(source)) found.add(word);
    }
  }
  return [...found].sort();
}
const scanned = ['main.ts', 'lib/snapshot.ts', 'lib/fit.ts', 'lib/odds.ts', 'lib/radar.ts', ...readdirSync(join(here, 'dashboard')).sort().map((f) => `dashboard/${f}`)];
radar.code_check = { files: scanned, names: radar.rows.length, found: namesInCode(scanned) };
const issue = boardIssue(board, snapshot) ?? accountingIssue(radar);
if (issue !== null) fail(`the model wrote a board the gate would refuse: ${issue}`);

mkdirSync(out, { recursive: true });
writeFileSync(join(out, 'board.json'), `${JSON.stringify({ model: radar.version, as_of: radar.as_of, rows: board })}\n`);
writeFileSync(join(out, 'data.js'), dataScript(radar));

/** Copy a directory's regular files, in name order, skipping dot files. */
function copyFiles(from: string, to: string): string[] {
  if (!existsSync(from)) return [];
  mkdirSync(to, { recursive: true });
  const copied: string[] = [];
  for (const name of readdirSync(from).sort()) {
    const path = join(from, name);
    if (name.startsWith('.') || !statSync(path).isFile()) continue;
    copyFileSync(path, join(to, name));
    copied.push(name);
  }
  return copied;
}

/**
 * The gate's dashboard rules, checked here first: plain file names, an index.html with a .css and a .js,
 * no http(s) address anywhere in the source, and all of it small enough for the judge to read whole.
 */
function dashboardIssue(dir: string, textCap: number): string | null {
  const names = existsSync(dir) ? readdirSync(dir).sort() : [];
  if (!names.includes('index.html') || !names.some((n) => n.endsWith('.css')) || !names.some((n) => n.endsWith('.js'))) return 'dashboard/ needs index.html, a .css and a .js file';
  let bytes = 0;
  for (const name of names) {
    if (!/^[A-Za-z0-9_][A-Za-z0-9._-]{0,127}$/.test(name)) return `dashboard/${name}: a name is letters, digits and . _ -`;
    const text = readFileSync(join(dir, name), 'utf8');
    bytes += Buffer.byteLength(text);
    if (/https?:\/\//.test(text)) return `dashboard/${name} names a network address`;
  }
  return bytes > textCap - 1536 ?`dashboard source is ${bytes} bytes: the judge would read it cut` : null;
}

const pageIssue = dashboardIssue(join(here, 'dashboard'), 65536);
if (pageIssue !== null) fail(pageIssue);
const pages = copyFiles(join(here, 'dashboard'), join(out, 'dashboard'));
const shots = copyFiles(join(here, 'screenshots'), join(out, 'screenshots'));

const m = radar.model;
const factor = (logMiss: number): string => `x${Math.exp(logMiss).toFixed(2)}`;
const lines = [
  `${radar.protocols} protocols: ${radar.accounting.map((g) => `${g.n} ${g.label}`).join(', ')}`,
  `multiple fitted on ${m.comparables} priced comparables; kept terms: base${m.terms.map((t) => ` + ${t}`).join('')}${m.terms.includes('category') ? ` (ridge ${m.lambda})` : ''}`,
  ...m.trials.map((t) => `  ${t.kept ? 'kept    ' : 'not kept'} ${t.label}: leave-one-out ${t.loo_before} -> ${t.loo_after}, walk-forward ${t.wf_before} -> ${t.wf_after}`),
  `held-out typical miss (mean abs log): leave-one-out ${m.loo_miss} (${factor(m.loo_miss)}), walk-forward ${m.wf_miss} (${factor(m.wf_miss)}) on ${m.wf_tested}; base-only ${m.loo_base} / ${m.wf_base}`,
  `ranges: P25-P75 held ${(m.coverage.inner * 100).toFixed(0)}%, P10-P90 held ${(m.coverage.outer * 100).toFixed(0)}% of ${m.coverage.n} comparables on the half they were not built from`,
  `bootstrap, ${m.bootstrap.refits} seeded refits: base ${m.base} +- ${m.bootstrap.base_se}, size slope ${m.size_slope} +- ${m.bootstrap.size_se}; a row's rank moves ${(radar.rows.reduce((s, r) => s + r.rank_hi - r.rank_lo, 0) / radar.rows.length).toFixed(1)} places on average between its 5th and 95th percentile`,
  `launch odds (${radar.odds.kept_labels.join(' + ')}): held-out Brier ${radar.odds.loo} leave-one-out and ${radar.odds.fold} by folds, against ${radar.odds.base_loo} and ${radar.odds.base_fold} for the base rate ${radar.odds.base_rate}`,
  ...radar.odds.trials.map((t) => `  ${t.kept ? 'kept    ' : 'not kept'} odds peers by ${t.label}: leave-one-out ${t.loo_before} -> ${t.loo_after}, folds ${t.fold_before} -> ${t.fold_after}`),
  `board: ${board.length} rows, total implied value $${radar.total_implied_usd.toLocaleString('en-US')}`,
  `named figures in every fit, ridge ${m.named_lambda}: 7-day growth ${m.growth_weight} +- ${m.bootstrap.growth_se} per 10 points, years with no token ${m.age_weight} +- ${m.bootstrap.age_se} per year; held-out miss with them ${m.named_trial.loo_after} / ${m.named_trial.wf_after}, without ${m.named_trial.loo_before} / ${m.named_trial.wf_before}`,
  `protocol names in the value model's code: ${radar.code_check.found.length} of ${radar.code_check.names} (${radar.code_check.files.join(', ')})${radar.code_check.found.length ? `: ${radar.code_check.found.join(', ')}` : ''}`,
  `farm verdicts at a pool-sized deposit ($${radar.farm.deposit_base_usd} x sqrt(TVL / $${radar.farm.deposit_base_tvl / 1e6}M), at most $${radar.farm.deposit_max_usd}), a${radar.farm.drop_share * 100}% drop share and ${radar.farm.hold_weeks} weeks:${['FARM', 'MARGINAL', 'SKIP'].map((v) => `${board.filter((r) => r.verdict === v).length} ${v}`).join(', ')}`,
];
process.stdout.write(`token radar: ${lines.join('\ntoken radar: ')}\n`);

if (shots.length < 3) fail(`screenshots/ holds ${shots.length} image(s): the dossier needs 3, so board.json and data.js are written and dossier.json is not`);
// The dossier goes last: the scorer rebuilds it from this directory and compares bytes.
writeFileSync(join(out, 'dossier.json'), buildDossier(out, { text_max_bytes: 65536 }));
process.stdout.write(`token radar: wrote board.json, data.js, dashboard/ (${pages.length} files), screenshots/ (${shots.length}) and dossier.json to ${out}\n`);
