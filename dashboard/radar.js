// Token Launch Radar: the page. It reads window.RADAR, which main.ts wrote beside dashboard/ from the
// sealed DefiLlama snapshot in the same run that wrote board.json, and draws three views:
//   #board      every pre-token protocol ranked by implied value: sortable, searchable, filterable
//   #p/<slug>   one protocol: the figure term by term, where TVL, 7-day growth and years with no token
//               enter, its range and rank range, priced peers, the farm arithmetic and a ten-step plan
//   #priced     protocols whose token already trades: real cap/TVL beside the held-out estimate
// How main.ts made the numbers (lib/fit.ts, lib/odds.ts, lib/farm.ts):
//   multiple  ridge regression of ln(market cap / TVL) on the priced comparables. A term is kept only if
//             it lowers the held-out miss in BOTH leave-one-out and walk-forward by listing date.
//   odds      the share of a protocol's peers (weighted by category, TVL and years listed) that record
//             a token. A weight is kept only if it lowers the Brier score leave-one-out AND by folds.
//             It is the peers' record, not a forecast.
//   growth    7-day growth is tested three ways in each of the two; the tables show every result.
//   ranks     400 seeded bootstrap refits give each coefficient a standard error and each row a rank range.
//   implied value = TVL x multiple x odds. No protocol name appears anywhere in the model.
// The page repeats the arithmetic (impliedFromTerms, farmEconomics) and checks it against the data.
(function () {
  'use strict';
  var R = window.RADAR;
  var main = document.getElementById('main'), band = document.getElementById('band');
  if (!R) return;
  var M = R.model, O = R.odds, F = R.farm;
  var TIER = { watchlist: 'Watchlist', off_list: 'Off-list', below_floor: 'Below floor' };
  var DEFAULTS = { q: '', cat: '', chain: '', tier: '', v: '', sort: 'rank', dir: 'asc', d: 'tvl', s: String(F.drop_share * 100), w: String(F.hold_weeks) };
  var state = {};
  var route = { view: 'board', slug: '' };

  // ---------- formatting ----------
  function esc(s) { return String(s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
  function usd(n) {
    var a = Math.abs(n), sign = n < 0 ? '-' : '';
    if (a >= 1e9) return sign + '$' + (a / 1e9).toFixed(2) + 'B';
    if (a >= 1e6) return sign + '$' + (a / 1e6).toFixed(a >= 1e8 ? 0 : 1) + 'M';
    if (a >= 1e5) return sign + '$' + Math.round(a / 1e3) + 'K';
    return sign + '$' + (a >= 100 ? Math.round(a).toLocaleString('en-US') : a.toFixed(2));
  }
  function times(m) { return '×' + (m >= 10 ? m.toFixed(1) : m >= 1 ? m.toFixed(2) : m.toFixed(3)); }
  function pct(f, places) { return (f * 100).toFixed(places || 0) + '%'; }
  function change(g) { return g === null ? '<span class="dim">n/a</span>' : '<span class="' + (g < 0 ? 'neg' : 'pos') + '">' + (g > 0 ? '+' : '') + g.toFixed(1) + '%</span>'; }
  function signedUsd(n) { return '<span class="' + (n < 0 ? 'neg' : 'pos') + '">' + (n > 0 ? '+' : '') + usd(n) + '</span>'; }
  function pill(v) { return '<span class="pill ' + v + '">' + v + '</span>'; }
  function result(kept) { return kept ? '<span class="kept">kept</span>' : '<span class="not">not kept</span>'; }
  function years(r) { return r.years_listed.toFixed(1) + (r.dated ? '' : '+'); }

  // ---------- the model's arithmetic, repeated from main.ts ----------
  /** implied value = TVL x exp(base + size + category + growth) x launch odds: the line lib/radar.ts uses. */
  function impliedFromTerms(r) {
    return Math.max(1, Math.round(r.tvl_usd * Math.exp(r.ln_base + r.ln_size + r.ln_category + r.ln_growth) * r.odds));
  }
  /** FARM when the edge over a T-bill pays the hourly bar, MARGINAL when merely positive, else SKIP. */
  function verdictOf(edge, hours) {
    return edge >= F.hourly_bar_usd * hours ? 'FARM' : edge > 0 ? 'MARGINAL' : 'SKIP';
  }
  /** Fees of a row's plan at a deposit and a horizon: one-off, routine visits, and the part that scales. */
  function planFees(r, deposit, weeks) {
    return r.once_usd + Math.floor(weeks / r.every_weeks) * r.visit_usd + ((r.bps_once + r.bps_week * weeks) / 1e4) * deposit;
  }
  /** Hands-on minutes: the one-off steps, a weekly check, and the routine visits. */
  function planMinutes(r, weeks) {
    return r.once_min + weeks * F.watch_min + Math.floor(weeks / r.every_weeks) * r.visit_min;
  }
  /** The farm at a deposit, a drop share (fraction) and a horizon in weeks. Same lines as lib/farm.ts. */
  function farmEconomics(r, deposit, dropShare, weeks) {
    var drift = Math.max(-F.dilution_clamp, Math.min(F.dilution_clamp, (r.change_7d === null ? 0 : r.change_7d) / 100));
    var share = deposit / (r.tvl_usd * (1 + drift) + deposit);
    var credit = Math.min(1, weeks / F.full_credit_weeks);
    var drop = r.implied_value_usd * dropShare * share * credit;
    var fees = planFees(r, deposit, weeks);
    var net = drop - fees;
    var tbill = (deposit * F.tbill_rate * weeks) / 52;
    var edge = net - tbill;
    var hours = planMinutes(r, weeks) / 60;
    return { deposit: deposit, drift: drift, share: share, credit: credit, drop: drop, fees: fees, net: net, tbill: tbill, edge: edge, hours: hours, perHour: net / hours,
      needsApy: edge >= 0 ? 0 : (-edge / deposit) * (52 / weeks), verdict: verdictOf(edge, hours) };
  }
  /** The deposit in force for a row: its own default (a share of its TVL, clamped) or the fixed size chosen. */
  function depositFor(r) { return state.d === 'tvl' ? r.deposit_usd : Math.max(1, Number(state.d) || r.deposit_usd); }
  function dropShare() { return Math.max(0, Math.min(100, Number(state.s) || 0)) / 100; }
  function weeks() { return Math.max(1, Math.min(156, Math.round(Number(state.w) || F.hold_weeks))); }
  function economicsNow(r) { return farmEconomics(r, depositFor(r), dropShare(), weeks()); }

  /** Checks the page runs on the data it was given; each one is a count, never a constant. */
  function selfChecks() {
    var rows = R.rows, n = rows.length, seen = {}, ranksOk = true, fallsOk = true, sameMath = 0, sameFarm = 0, total = 0;
    var byRank = rows.slice().sort(function (a, b) { return a.rank - b.rank; });
    byRank.forEach(function (r, i) {
      if (r.rank !== i + 1) ranksOk = false;
      if (i > 0 && r.implied_value_usd > byRank[i - 1].implied_value_usd) fallsOk = false;
      if (impliedFromTerms(r) === r.implied_value_usd) sameMath++;
      var e = farmEconomics(r, r.deposit_usd, F.drop_share, F.hold_weeks);
      if (e.verdict === r.econ.verdict && Math.abs(e.edge - r.econ.edge_usd) < 0.01) sameFarm++;
      seen[r.slug] = 1;
      total += r.implied_value_usd;
    });
    var watched = R.watchlist.filter(function (s) { return seen[s]; }).length;
    var groups = R.accounting.reduce(function (sum, g) { return sum + g.n; }, 0);
    return [
      ['Rows = board.json rows', n === R.board_rows, n + '/' + R.board_rows],
      ['Ranks 1..N, value never rises', ranksOk && fallsOk, '1..' + n],
      ['Watchlist ranked', watched === R.watchlist.length, watched + '/' + R.watchlist.length],
      ['Groups = snapshot', groups === R.protocols, groups + '/' + R.protocols],
      ['Values re-derived here', sameMath === n, sameMath + '/' + n],
      ['Verdicts re-derived here', sameFarm === n, sameFarm + '/' + n],
      ['Total implied value', total === R.total_implied_usd, usd(total)]
    ];
  }

  // ---------- summary band: the figure, both test tables, the accounting, the checks ----------
  function testRow(label, a0, a1, b0, b1, kept, places) {
    return '<tr><td>' + esc(label) + '</td><td class="n">' + a0.toFixed(places) + ' → ' + a1.toFixed(places) + '</td><td class="n">' + b0.toFixed(places) + ' → ' + b1.toFixed(places) + '</td><td>' + result(kept) + '</td></tr>';
  }
  function multipleTests() {
    return '<table><thead><tr><th>Term in ln(cap/TVL)</th><th class="n">Leave-one-out</th><th class="n">Walk-forward</th><th>Result</th></tr></thead><tbody>' +
      '<tr><td>Base multiple only</td><td class="n">' + M.loo_base.toFixed(3) + '</td><td class="n">' + M.wf_base.toFixed(3) + '</td><td class="not">start</td></tr>' +
      M.trials.map(function (t) { return testRow(t.label + (t.lambda ? ' λ=' + t.lambda : ''), t.loo_before, t.loo_after, t.wf_before, t.wf_after, t.kept, 3); }).join('') + '</tbody></table>';
  }
  function oddsTests() {
    return '<table><thead><tr><th>Peers weighted by</th><th class="n">Leave-one-out</th><th class="n">5 folds</th><th>Result</th></tr></thead><tbody>' +
      '<tr><td>Base rate ' + pct(O.base_rate, 1) + ' only</td><td class="n">' + O.base_loo.toFixed(4) + '</td><td class="n">' + O.base_fold.toFixed(4) + '</td><td class="not">start</td></tr>' +
      O.trials.map(function (t) { return testRow(t.label, t.loo_before, t.loo_after, t.fold_before, t.fold_after, t.kept, 4); }).join('') + '</tbody></table>';
  }
  /** How many growth forms were tested and kept, read from the trial lists (never typed in). */
  function growthTally(trials) {
    var g = trials.filter(function (t) { return /growth/.test(t.term || t.key); });
    return { n: g.length, kept: g.filter(function (t) { return t.kept; }).length };
  }
  function keptIn(list, key) { return list.indexOf(key) >= 0 ? 'kept' : 'tested, not kept'; }
  function drawBand() {
    var seg = '', legend = '', gm = growthTally(M.trials), go = growthTally(O.trials), age = O.trials.filter(function (t) { return t.key === 'age'; })[0];
    R.accounting.forEach(function (g) {
      seg += '<i class="g-' + g.key + '" style="flex:' + g.n + '" title="' + esc(g.reason) + '"></i>';
      legend += '<li title="' + esc(g.label + '. ' + g.reason) + '"><i class="g-' + g.key + '"></i>' + esc(g.short) + '<b>' + g.n + '</b></li>';
    });
    band.innerHTML = '<div><h2>Implied value</h2><p class="formula">TVL × fitted multiple × launch odds</p><p class="big">' + usd(R.total_implied_usd) + ' <small>over ' + R.rows.length + ' pre-token rows</small></p>' +
      '<p><b>TVL</b> enters the multiple’s size term (' + keptIn(M.terms, 'size') + ') and the odds as a peer weight (' + keptIn(O.factors, 'size') + ').</p>' +
      '<p><b>Years with no token</b> enter the odds (' + keptIn(O.factors, 'age') + ': Brier ' + age.loo_before.toFixed(3) + ' → ' + age.loo_after.toFixed(3) + '); in the multiple: ' + keptIn(M.terms, 'years') + '.</p>' +
      '<p><b>7-day growth</b> was tested in ' + gm.n + ' forms in the multiple and ' + go.n + ' in the odds: ' + (gm.kept + go.kept) + ' kept. It is used where it is certain: the farm’s share dilution and exit rule.</p></div>' +
      '<div><h2>Multiple: held-out miss on ' + M.comparables + ' priced comparables</h2>' + multipleTests() +
      '<p style="margin-top:5px">Final model misses by <b>' + times(Math.exp(M.loo_miss)) + '</b> leave-one-out and <b>' + times(Math.exp(M.wf_miss)) + '</b> walk-forward. Real caps inside P25–P75: <b>' + pct(M.coverage.inner) + '</b>, P10–P90: <b>' + pct(M.coverage.outer) + '</b>.</p></div>' +
      '<div><h2>Launch odds: held-out Brier on all ' + O.universe + ' protocols</h2>' + oddsTests() +
      '<dl class="kv" style="margin-top:6px"><dt>Base at ' + usd(M.reference_tvl_usd) + ' TVL, ln ± s.e.</dt><dd>' + times(M.base_multiple) + ' · ' + M.base.toFixed(3) + ' ± ' + M.bootstrap.base_se.toFixed(3) + '</dd>' +
      '<dt>Size slope ± s.e., ' + M.bootstrap.refits + ' bootstrap refits</dt><dd>' + M.size_slope.toFixed(3) + ' ± ' + M.bootstrap.size_se.toFixed(3) + '</dd>' +
      '</dl></div>' +
      '<div><h2>' + R.protocols + ' protocols, one group each</h2><div class="seg">' + seg + '</div><ul class="legend">' + legend + '</ul><h2>Self-checks, run by this page</h2><ul class="checks">' +
      selfChecks().map(function (c) { return '<li><span class="' + (c[1] ? 'ok' : 'bad') + '">' + (c[1] ? '✓' : '✗') + '</span>' + c[0] + '<b>' + c[2] + '</b></li>'; }).join('') + '</ul></div>';
  }

  // ---------- board ----------
  var COLUMNS = [
    ['rank', '# · range', 'Rank by implied value, and its 5th to 95th percentile rank across the bootstrap refits', function (x) { return x.r.rank; }],
    ['name', 'Protocol', 'Name, category and first chain', function (x) { return x.r.name.toLowerCase(); }],
    ['tier', 'Tier', 'Watchlist, off-list or below the $50M floor', function (x) { return x.r.tier; }],
    ['tvl', 'TVL', 'Total value locked on the snapshot day', function (x) { return x.r.tvl_usd; }],
    ['g7', '7d', 'TVL change over 7 days', function (x) { return x.r.change_7d === null ? -1e9 : x.r.change_7d; }],
    ['yrs', 'Yrs', 'Years listed with no token recorded', function (x) { return x.r.years_listed; }],
    ['mult', 'Multiple', 'Fitted cap/TVL from priced peers', function (x) { return x.r.multiple; }],
    ['odds', 'Odds', 'Share of peers that record a token', function (x) { return x.r.odds; }],
    ['implied', 'Implied value', 'TVL x multiple x odds', function (x) { return x.r.implied_value_usd; }],
    ['range', 'P10–P90', 'Held-out range, log scale; dark band P25–P75', function (x) { return x.r.range.p90; }],
    ['dep', 'Deposit', 'Plan size in force', function (x) { return x.e.deposit; }],
    ['drop', 'Drop', 'Modelled drop for that deposit', function (x) { return x.e.drop; }],
    ['edge', 'vs T-bill', 'Drop minus fees minus the T-bill interest', function (x) { return x.e.edge; }],
    ['hr', 'Net/h', 'Net per hands-on hour', function (x) { return x.e.perHour; }],
    ['apy', 'Needs APY', 'Yield the deposit must earn inside the protocol to match the T-bill; a dash when the drop alone does', function (x) { return x.e.needsApy; }],
    ['verdict', 'Verdict', 'FARM, MARGINAL or SKIP', function (x) { return x.e.edge / x.e.hours; }]
  ];
  var TEXT_COLUMNS = { name: 1, tier: 1 };
  var LOG_LO = Math.log(Math.min.apply(null, R.rows.map(function (r) { return r.range.p10; })));
  var LOG_HI = Math.log(Math.max.apply(null, R.rows.map(function (r) { return r.range.p90; })));
  function logPos(v) { return (100 * (Math.log(v) - LOG_LO)) / (LOG_HI - LOG_LO); }

  function options(values, chosen, all) {
    return (all ? '<option value="">' + all + '</option>' : '') + values.map(function (v) {
      return '<option value="' + esc(v[0]) + '"' + (String(v[0]) === chosen ? ' selected' : '') + '>' + esc(v[1]) + '</option>';
    }).join('');
  }
  function tally(pick) {
    var counts = {};
    R.rows.forEach(function (r) { pick(r).forEach(function (k) { counts[k] = (counts[k] || 0) + 1; }); });
    return Object.keys(counts).sort(function (a, b) { return counts[b] - counts[a] || (a < b ? -1 : 1); }).map(function (k) { return [k, k + ' (' + counts[k] + ')']; });
  }
  function filterRows() {
    var q = state.q.trim().toLowerCase();
    return R.rows.map(function (r) { return { r: r, e: economicsNow(r) }; }).filter(function (x) {
      var r = x.r;
      if (q && (r.name + ' ' + r.slug + ' ' + r.category + ' ' + r.chains.join(' ')).toLowerCase().indexOf(q) < 0) return false;
      if (state.cat && r.category !== state.cat) return false;
      if (state.chain && r.chains.indexOf(state.chain) < 0) return false;
      if (state.tier && r.tier !== state.tier) return false;
      if (state.v === 'worth') return x.e.verdict !== 'SKIP';
      return !state.v || x.e.verdict === state.v;
    });
  }
  function sortRows(list, columns, key, dir) {
    var col = columns.filter(function (c) { return c[0] === key; })[0] || columns[0];
    var sign = dir === 'desc' ? -1 : 1;
    return list.sort(function (a, b) {
      var x = col[3](a), y = col[3](b);
      return (x < y ? -1 : x > y ? 1 : 0) * sign || (a.r ? a.r.rank - b.r.rank : 0);
    });
  }
  function headRow(columns) {
    return '<tr>' + columns.map(function (c) {
      var on = state.sort === c[0];
      return '<th scope="col" class="' + (TEXT_COLUMNS[c[0]] ? '' : 'n') + '"' + (on ? ' aria-sort="' + (state.dir === 'desc' ? 'descending' : 'ascending') + '"' : '') + ' title="' + esc(c[2]) + '"><button type="button" data-sort="' + c[0] + '">' + c[1] + (on ? (state.dir === 'desc' ? ' ▾' : ' ▴') : '') + '</button></th>';
    }).join('') + '</tr>';
  }
  function boardRow(x) {
    var r = x.r, e = x.e, g = r.range;
    var lo = logPos(g.p10), hi = logPos(g.p90), a = logPos(g.p25), b = logPos(g.p75);
    return '<tr><td class="n rk"><b>' + r.rank + '</b><small>' + r.rank_lo + '–' + r.rank_hi + '</small></td>' +
      '<td class="name"><a href="#p/' + esc(r.slug) + hashTail() + '">' + esc(r.name) + '</a><small>' + esc(r.category) + ' · ' + esc(r.chains[0] || '') + (r.chains.length > 1 ? ' +' + (r.chains.length - 1) : '') + '</small></td>' +
      '<td><span class="pill t-' + r.tier + '">' + TIER[r.tier] + '</span></td>' +
      '<td class="n">' + usd(r.tvl_usd) + '</td><td class="n">' + change(r.change_7d) + '</td><td class="n">' + years(r) + '</td>' +
      '<td class="n">' + times(r.multiple) + '</td><td class="n">' + pct(r.odds) + '</td><td class="n val">' + usd(r.implied_value_usd) + '</td>' +
      '<td class="n" title="P10 ' + usd(g.p10) + ', P25 ' + usd(g.p25) + ', P75 ' + usd(g.p75) + ', P90 ' + usd(g.p90) + '"><span class="rng"><i style="left:' + lo.toFixed(1) + '%;width:' + (hi - lo).toFixed(1) + '%"></i><b style="left:' + a.toFixed(1) + '%;width:' + (b - a).toFixed(1) + '%"></b><u style="left:' + logPos(r.implied_value_usd).toFixed(1) + '%"></u></span></td>' +
      '<td class="n">' + usd(e.deposit) + '</td><td class="n">' + usd(e.drop) + '</td><td class="n">' + signedUsd(e.edge) + '</td><td class="n">' + usd(e.perHour) + '</td>' +
      '<td class="n">' + (e.needsApy ? pct(e.needsApy, 1) : '<span class="dim">—</span>') + '</td><td>' + pill(e.verdict) + '</td></tr>';
  }
  /** The few farms with the largest edge over the T-bill among the rows now shown, each a link to its detail view. */
  function bestFarms(list) {
    var top = list.filter(function (x) { return x.e.edge > 0; }).sort(function (a, b) { return b.e.edge - a.e.edge; }).slice(0, 4);
    return '<b>Best farms now</b>' + (top.map(function (x) {
      return '<a class="' + (x.e.verdict === 'FARM' ? '' : 'm') + '" href="#p/' + esc(x.r.slug) + hashTail() + '">' + pill(x.e.verdict) + '<strong>' + esc(x.r.name) + '</strong><span class="gain">+' + usd(x.e.edge) + ' over T-bill<small>' + usd(x.e.deposit) + ' in · $' + Math.round(x.e.perHour) + '/h · rank ' + x.r.rank + '</small></span></a>';
    }).join('') || '<span class="dim">No row shown beats the T-bill at these settings: raise the drop share, or read “Needs APY”.</span>');
  }
  function drawBoardTable() {
    var list = filterRows();
    var counts = { FARM: 0, MARGINAL: 0, SKIP: 0 };
    list.forEach(function (x) { counts[x.e.verdict]++; });
    document.getElementById('best').innerHTML = bestFarms(list.slice());
    sortRows(list, COLUMNS, state.sort, state.dir);
    document.getElementById('thead').innerHTML = headRow(COLUMNS);
    document.getElementById('tbody').innerHTML = list.map(boardRow).join('') || '<tr><td colspan="16" class="empty">No protocol matches these filters. Clear one, or press Reset.</td></tr>';
    document.getElementById('count').innerHTML = '<b>' + list.length + '</b> of ' + R.rows.length + ' rows ' + ['FARM', 'MARGINAL', 'SKIP'].map(function (v) { return '<span class="pill ' + v + '" title="' + v + '">' + counts[v] + '</span>'; }).join(' ');
  }
  function priceControls() {
    var sizes = [['tvl', pct(F.deposit_share, 2) + ' of TVL, $' + F.deposit_min_usd / 1e3 + 'K–$' + F.deposit_max_usd / 1e3 + 'K']].concat(F.deposit_options.map(function (d) { return [d, usd(d) + ' flat']; }));
    return '<div class="price"><label>Plan size<select id="f-d">' + options(sizes, state.d) + '</select></label>' +
      '<label>Drop share %<input id="f-s" type="number" min="0" max="100" step="1" value="' + esc(state.s) + '"></label>' +
      '<label>Horizon, wk<input id="f-w" type="number" min="4" max="156" step="1" value="' + esc(state.w) + '"></label></div>';
  }
  function renderBoard() {
    main.innerHTML = '<div class="best" id="best"></div><form class="bar" id="filters" onsubmit="return false">' +
      '<label>Search<input id="f-q" type="search" placeholder="name, category or chain" value="' + esc(state.q) + '"></label>' +
      '<label>Category<select id="f-cat">' + options(tally(function (r) { return [r.category]; }), state.cat, 'All categories') + '</select></label>' +
      '<label>Chain<select id="f-chain">' + options(tally(function (r) { return r.chains; }), state.chain, 'All chains') + '</select></label>' +
      '<label>Tier<select id="f-tier">' + options(Object.keys(TIER).map(function (k) { return [k, TIER[k]]; }), state.tier, 'All tiers') + '</select></label>' +
      '<label>Verdict<select id="f-v">' + options([['FARM', 'FARM'], ['MARGINAL', 'MARGINAL'], ['SKIP', 'SKIP'], ['worth', 'FARM or MARGINAL']], state.v, 'All verdicts') + '</select></label>' +
      priceControls() + '<button type="button" id="reset">Reset</button><span class="count" id="count" aria-live="polite"></span></form>' +
      '<div class="board"><table><thead id="thead"></thead><tbody id="tbody"></tbody></table></div>';
    drawBoardTable();
  }

  // ---------- detail ----------
  function flowRow(label, ln, running, top, cls) {
    return '<tr class="' + (cls || '') + '"><td class="w">' + label + '</td><td class="n">' + (ln === null ? '' : (ln >= 0 ? '+' : '') + ln.toFixed(3)) + '</td><td class="n">' + (ln === null ? '' : times(Math.exp(ln))) + '</td><td class="n">' + usd(running) + '</td><td><span class="track"><i style="width:' + Math.max(1, Math.min(100, (100 * running) / top)).toFixed(1) + '%"></i></span></td></tr>';
  }
  function rangeBar(r) {
    var g = r.range, lo = Math.log(g.p10) - 0.3, hi = Math.log(g.p90) + 0.3;
    function at(v) { return ((100 * (Math.log(v) - lo)) / (hi - lo)).toFixed(1); }
    function tick(v, name, up) { return '<span class="' + (up ? 'up' : '') + '" style="left:' + at(v) + '%">' + name + ' ' + usd(v) + '</span>'; }
    return '<div class="range"><div class="ax"></div><div class="o" style="left:' + at(g.p10) + '%;width:' + (at(g.p90) - at(g.p10)) + '%"></div><div class="in" style="left:' + at(g.p25) + '%;width:' + (at(g.p75) - at(g.p25)) + '%"></div><div class="m" style="left:' + at(r.implied_value_usd) + '%"></div>' +
      tick(g.p10, 'P10', 1) + tick(g.p25, 'P25') + tick(g.p75, 'P75') + tick(g.p90, 'P90', 1) + '</div>';
  }
  function peerRows(r) {
    return r.peers.map(function (i) {
      var p = R.priced[i];
      return '<tr><td>' + esc(p.name) + '</td><td>' + esc(p.category) + '</td><td class="n">' + usd(p.tvl_usd) + '</td><td class="n">' + usd(p.mcap_usd) + '</td><td class="n"><b>' + times(p.real_multiple) + '</b></td><td class="n">' + times(p.held_out_multiple) + '</td></tr>';
    }).join('');
  }
  /** Where this protocol's three snapshot figures enter its number, with the verdict of each test. */
  function inputsTable(r, e) {
    function best(trials, a, b) {
      var g = trials.filter(function (t) { return /growth/.test(t.term || t.key); }).sort(function (x, y) { return x[b] - y[b]; })[0];
      return g[a].toFixed(4) + ' → ' + g[b].toFixed(4);
    }
    var gm = growthTally(M.trials), go = growthTally(O.trials);
    return '<table class="mini"><thead><tr><th>Snapshot figure</th><th class="n">Here</th><th>Where it enters</th></tr></thead><tbody>' +
      '<tr><td><b>TVL</b></td><td class="n">' + usd(r.tvl_usd) + '</td><td class="w">Size term of the multiple: slope ' + M.size_slope.toFixed(3) + ' × ln(TVL/' + usd(M.reference_tvl_usd) + ') = ' + times(Math.exp(r.ln_size)) + ' <span class="kept">' + keptIn(M.terms, 'size') + '</span>. Peer weight in the odds <span class="kept">' + keptIn(O.factors, 'size') + '</span>.</td></tr>' +
      '<tr><td><b>Years with no token</b></td><td class="n">' + years(r) + '</td><td class="w">Odds: of peers listed about as long, in its category and size, ' + r.odds_peers_with_token + ' of ' + r.odds_peers + ' (weighted) record a token <span class="kept">' + keptIn(O.factors, 'age') + '</span>. In the multiple: <span class="not">' + keptIn(M.terms, 'years') + '</span>.</td></tr>' +
      '<tr><td><b>7-day growth</b></td><td class="n">' + change(r.change_7d) + '</td><td class="w">Multiple: ' + gm.n + ' forms tested, ' + gm.kept + ' kept (best leave-one-out miss ' + best(M.trials, 'loo_before', 'loo_after') + '). Odds: ' + go.n + ' forms, ' + go.kept + ' kept (best Brier ' + best(O.trials, 'loo_before', 'loo_after') + '). Used in the farm: TVL share × 1/(1 ' + (e.drift < 0 ? '− ' : '+ ') + pct(Math.abs(e.drift), 1) + '), and the weekly exit rule.</td></tr></tbody></table>';
  }
  function farmCard(r) {
    var e = economicsNow(r), w = weeks(), visits = Math.floor(w / r.every_weeks);
    function line(k, v, cls) { return '<dt class="' + (cls || '') + '">' + k + '</dt><dd class="' + (cls || '') + '">' + v + '</dd>'; }
    return '<div class="verdict">' + pill(e.verdict) + '<span>' + (e.verdict === 'FARM' ? 'The edge over a T-bill pays at least $' + F.hourly_bar_usd + ' per hands-on hour.' : e.verdict === 'MARGINAL' ? 'Beats the T-bill, but pays under $' + F.hourly_bar_usd + ' per hands-on hour.' : 'The modelled drop does not cover fees plus a T-bill.') + '</span></div>' +
      priceControls() + '<dl class="kv" style="margin-top:6px">' +
      line('Deposit' + (state.d === 'tvl' ? ' = ' + pct(F.deposit_share, 2) + ' of TVL, kept within ' + usd(F.deposit_min_usd) + '–' + usd(F.deposit_max_usd) : ', flat'), usd(e.deposit)) +
      line('Share = deposit / (TVL × (1 ' + (e.drift < 0 ? '− ' : '+ ') + pct(Math.abs(e.drift), 1) + ' this week) + deposit)', (e.share * 100).toPrecision(3) + '%') +
      line('Drop = ' + usd(r.implied_value_usd) + ' × ' + pct(dropShare()) + ' to farmers × share × ' + pct(e.credit) + ' time credit', usd(e.drop)) +
      line('Fees = $' + r.once_usd.toFixed(2) + ' once + ' + visits + ' visits × $' + r.visit_usd.toFixed(2) + ' + ' + Math.round(r.bps_once + r.bps_week * w) + ' bps of deposit', '−' + usd(e.fees)) +
      line('T-bill instead = deposit × ' + pct(F.tbill_rate) + ' × ' + w + '/52 weeks', '−' + usd(e.tbill)) +
      line('Edge over the T-bill', signedUsd(e.edge), 'sum') +
      line('Hands-on = ' + r.once_min + ' min once + ' + w + ' × ' + F.watch_min + ' min watch + ' + visits + ' × ' + r.visit_min + ' min', e.hours.toFixed(1) + ' h') +
      line('Net per hour (FARM needs edge ≥ $' + F.hourly_bar_usd + '/h = ' + usd(F.hourly_bar_usd * e.hours) + ')', usd(e.perHour) + '/h') +
      line('Yield needed inside the protocol to match the T-bill', e.needsApy ? pct(e.needsApy, 2) + ' a year' : 'none: the drop clears it') + '</dl>' +
      '<p class="note">Mine, not the snapshot’s: plan size, drop share, pro-rata split, time credit (full at ' + F.full_credit_weeks + ' weeks), ' + pct(F.tbill_rate) + ' T-bill, fee table and minutes. In-protocol yield is not in the snapshot: the verdict counts it as zero and the last line says what it would have to be.</p>';
  }
  function stepRows(steps, from) {
    return '<table class="mini"><tbody>' + steps.map(function (s, i) {
      var text = s.text.replace(/ Cost: about \$[\d.]+\. Time: [^.]+\.$/, ''), cut = text.indexOf(': ');
      return '<tr><td class="n dim">' + (from + i) + '</td><td class="w"><b>' + esc(text.slice(0, cut)) + '.</b> ' + esc(text.slice(cut + 2)) + '</td><td class="n"><b>$' + s.cost_usd.toFixed(2) + '</b><br><span class="dim">' + esc(s.time.replace(/ over .*/, '')) + '</span></td></tr>';
    }).join('') + '</tbody></table>';
  }
  function renderDetail(slug) {
    var r = R.rows.filter(function (x) { return x.slug === slug; })[0];
    if (!r) { main.innerHTML = '<p class="empty">No ranked protocol has the slug “' + esc(slug) + '”. <a href="#board">Back to the board</a></p>'; return; }
    var prev = R.rows[r.rank - 2], next = R.rows[r.rank], e = economicsNow(r);
    var base = r.tvl_usd * Math.exp(r.ln_base), sized = base * Math.exp(r.ln_size), launched = sized * Math.exp(r.ln_category + r.ln_growth);
    var top = Math.max(r.tvl_usd, launched), half = Math.ceil(r.steps.length / 2);
    var cat = M.category_effects.filter(function (c) { return c.category === r.category; })[0];
    main.innerHTML = '<div class="crumb"><a href="#board' + hashTail() + '">← Board</a><h2>' + esc(r.name) + '</h2><span class="pill t-' + r.tier + '">' + TIER[r.tier] + '</span><span class="dim">' + esc(r.category) + ' · ' + esc(r.chains.slice(0, 5).join(', ')) + (r.chains.length > 5 ? ' +' + (r.chains.length - 5) : '') + '</span>' +
      '<div class="facts"><div><span>Rank</span><b>#' + r.rank + ' of ' + R.rows.length + '</b></div><div><span>Rank range</span><b>' + r.rank_lo + '–' + r.rank_hi + '</b></div><div><span>Implied value</span><b>' + usd(r.implied_value_usd) + '</b></div><div><span>TVL</span><b>' + usd(r.tvl_usd) + '</b></div><div><span>7-day TVL</span><b>' + change(r.change_7d) + '</b></div><div><span>No token for</span><b>' + years(r) + ' yrs</b></div></div>' +
      '<span class="nav">' + (prev ? '<a title="' + esc(prev.name) + '" href="#p/' + esc(prev.slug) + hashTail() + '">← #' + prev.rank + '</a>' : '') + (next ? '<a title="' + esc(next.name) + '" href="#p/' + esc(next.slug) + hashTail() + '">#' + next.rank + ' →</a>' : '') + '</span></div>' +
      '<div class="detail"><div class="card">' +
      '<h2>How the figure is made, term by term</h2><table class="mini flow"><thead><tr><th>Step</th><th class="n">ln</th><th class="n">Factor</th><th class="n">Running</th><th></th></tr></thead><tbody>' +
      flowRow('TVL in the snapshot', null, r.tvl_usd, top) +
      flowRow('Base multiple: priced peer at ' + usd(M.reference_tvl_usd) + ' TVL', r.ln_base, base, top) +
      flowRow('Size: ' + M.size_slope.toFixed(3) + ' × ln(TVL/' + usd(M.reference_tvl_usd) + ')', r.ln_size, sized, top) +
      flowRow('Category ' + esc(r.category) + (cat ? ' (' + cat.n + ' priced, ridge λ=' + M.lambda + ')' : ': none priced, no effect'), r.ln_category, launched, top) +
      flowRow('= Multiple ' + times(r.multiple) + ': value if a token is recorded', null, launched, top, 'tot') +
      flowRow('Launch odds: ' + r.odds_peers_with_token + ' of ' + r.odds_peers + ' weighted peers', Math.log(r.odds), r.implied_value_usd, top) +
      flowRow('= Implied value (page re-derives ' + usd(impliedFromTerms(r)) + ')', null, r.implied_value_usd, top, 'tot') + '</tbody></table>' +
      '<p class="note">The odds are the peers’ record on the snapshot day, pulled toward the ' + pct(O.base_rate, 1) + ' base rate; they are not a forecast. Rank range: the 5th to 95th percentile of this row’s rank over ' + M.bootstrap.refits + ' seeded bootstrap refits of the multiple, odds held fixed.</p>' +
      '<h2 style="margin-top:10px">Range from held-out errors (log scale)</h2>' + rangeBar(r) + '</div>' +
      '<div class="col"><div class="card"><h2>Where the snapshot’s three figures enter</h2>' + inputsTable(r, e) + '</div>' +
      '<div class="card"><h2>Nearest priced peers: what the market really pays</h2><table class="mini"><thead><tr><th>Protocol</th><th>Category</th><th class="n">TVL</th><th class="n">Real cap</th><th class="n">Cap/TVL</th><th class="n">Held-out est.</th></tr></thead><tbody>' + peerRows(r) + '</tbody></table>' +
      '<p class="note">On comparables the bands were not built from, P25–P75 held ' + pct(M.coverage.inner) + ' and P10–P90 held ' + pct(M.coverage.outer) + ' of real caps.</p></div></div>' +
      '<div class="card"><h2>Farm verdict and its arithmetic</h2><div id="farm">' + farmCard(r) + '</div></div></div>' +
      '<div class="card"><h2>Farm plan: ' + esc(r.play) + ' · ' + r.steps.length + ' steps, each with its cost and time · main risk: ' + esc(r.risk) + ' · typical fee on ' + esc(r.chains[0] || 'its chain') + ' $' + r.tx_usd.toFixed(2) + ' a transaction · written for ' + usd(r.deposit_usd) + ' over ' + F.hold_weeks + ' weeks</h2>' +
      '<div class="steps">' + stepRows(r.steps.slice(0, half), 1) + stepRows(r.steps.slice(half), half + 1) + '</div></div>';
  }

  // ---------- priced: the model against reality ----------
  var PRICED_COLUMNS = [
    ['name', 'Protocol', 'Name', function (p) { return p.name.toLowerCase(); }],
    ['pcat', 'Category', 'Category', function (p) { return p.category; }],
    ['tvl', 'TVL', 'TVL', function (p) { return p.tvl_usd; }],
    ['cap', 'Real market cap', 'Market cap in the snapshot', function (p) { return p.mcap_usd; }],
    ['real', 'Real cap/TVL', 'What the market pays', function (p) { return p.real_multiple; }],
    ['est', 'Held-out estimate', 'Fitted without this protocol', function (p) { return p.held_out_multiple; }],
    ['miss', 'Real / estimate', 'Above 1: the market pays more than the model said', function (p) { return p.miss; }],
    ['wf', 'Walk-forward est.', 'Priced only by older listings', function (p) { return p.walk_forward_multiple === null ? -1 : p.walk_forward_multiple; }],
    ['in', 'Inside range', 'Whether the real cap sits in the stated range', function (p) { return (p.in_p25_p75 ? 2 : 0) + (p.in_p10_p90 ? 1 : 0); }]
  ];
  TEXT_COLUMNS.pcat = 1;
  function scatter() {
    var W = 320, H = 226, lo = -6.5, hi = 4.5, dots = '';
    function x(v) { return 34 + ((Math.log(v) - lo) / (hi - lo)) * (W - 44); }
    function y(v) { return H - 24 - ((Math.log(v) - lo) / (hi - lo)) * (H - 34); }
    function clampV(v) { return Math.max(Math.exp(lo), Math.min(Math.exp(hi), v)); }
    R.priced.forEach(function (p) {
      dots += '<circle cx="' + x(clampV(p.held_out_multiple)).toFixed(1) + '" cy="' + y(clampV(p.real_multiple)).toFixed(1) + '" r="3" fill="' + (p.in_p25_p75 ? '#2152cc' : p.in_p10_p90 ? '#7f9df0' : '#bd3320') + '" fill-opacity=".75"><title>' + esc(p.name) + ': real ' + times(p.real_multiple) + ', estimate ' + times(p.held_out_multiple) + '</title></circle>';
    });
    var ticks = [0.01, 0.1, 1, 10].map(function (t) {
      return '<text x="' + x(t) + '" y="' + (H - 8) + '" text-anchor="middle">' + t + '×</text><text x="28" y="' + (y(t) + 3) + '" text-anchor="end">' + t + '×</text><line x1="34" x2="' + (W - 10) + '" y1="' + y(t) + '" y2="' + y(t) + '" stroke="#eceae2"/>';
    }).join('');
    return '<svg viewBox="0 0 ' + W + ' ' + H + '" width="' + W + '" height="' + H + '" role="img" aria-label="Real cap/TVL against the held-out estimate, log scales">' + ticks +
      '<line x1="' + x(Math.exp(lo)) + '" y1="' + y(Math.exp(lo)) + '" x2="' + x(Math.exp(hi)) + '" y2="' + y(Math.exp(hi)) + '" stroke="#0d1526" stroke-dasharray="4 3"/>' + dots +
      '<text x="' + (W - 10) + '" y="' + (H - 28) + '" text-anchor="end">held-out estimate →</text><text x="38" y="12">↑ real cap/TVL</text></svg>';
  }
  function renderPriced() {
    if (!PRICED_COLUMNS.some(function (c) { return c[0] === state.sort; })) { state.sort = 'cap'; state.dir = 'desc'; }
    var list = sortRows(R.priced.slice(), PRICED_COLUMNS, state.sort, state.dir);
    var effects = M.category_effects.slice().sort(function (a, b) { return b.effect - a.effect; });
    var shown = effects.slice(0, 5).concat(effects.slice(-5));
    main.innerHTML = '<div class="two"><div class="card" style="display:flex;gap:16px"><div>' + scatter() + '</div><div><h2>The model checked against reality</h2>' +
      '<p style="margin:0 0 8px">These ' + R.priced.length + ' protocols record a token with a market cap of ' + usd(M.usable_cap_usd) + ' or more, so they are not on the board. Each was priced by a model fitted <b>without it</b>; the dot is where the market really is. Dashed line: a perfect estimate.</p>' +
      '<dl class="kv"><dt>Typical miss, leave-one-out</dt><dd>' + times(Math.exp(M.loo_miss)) + ' (median ' + times(Math.exp(M.loo_median)) + ')</dd><dt>Typical miss, walk-forward (' + M.wf_tested + ' tested)</dt><dd>' + times(Math.exp(M.wf_miss)) + ' (median ' + times(Math.exp(M.wf_median)) + ')</dd>' +
      '<dt>Real cap inside P25–P75 (dark blue)</dt><dd>' + pct(M.coverage.inner) + ' out of sample</dd><dt>Inside P10–P90 (light blue); red is outside</dt><dd>' + pct(M.coverage.outer) + ' out of sample</dd></dl>' +
      '<p class="note">A miss of ' + times(Math.exp(M.loo_miss)) + ' is wide, and the page says so: TVL explains only part of a market cap. That is why every row carries a range and a rank range.</p></div></div>' +
      '<div class="card"><h2>Category effects after ridge shrinkage (λ=' + M.lambda + '), with bootstrap standard errors: five highest, five lowest</h2><table class="mini"><thead><tr><th>Category</th><th class="n">Priced</th><th class="n">ln effect ± s.e.</th><th class="n">Factor</th></tr></thead><tbody>' +
      shown.map(function (c) { return '<tr><td>' + esc(c.category) + '</td><td class="n">' + c.n + '</td><td class="n">' + (c.effect >= 0 ? '+' : '') + c.effect.toFixed(3) + ' ± ' + c.se.toFixed(3) + '</td><td class="n">' + times(Math.exp(c.effect)) + '</td></tr>'; }).join('') + '</tbody></table>' +
      '<p class="note">Not ranked, and why: ' + R.accounting.filter(function (g) { return !g.ranked; }).map(function (g) { return g.n + ' ' + esc(g.label.toLowerCase()); }).join(', ') + ' (' + R.set_aside_reasons.map(function (a) { return a.n + ' ' + esc(a.reason); }).join(', ') + ').</p></div></div>' +
      '<div class="board"><table><thead>' + headRow(PRICED_COLUMNS) + '</thead><tbody>' + list.map(function (p) {
        return '<tr><td class="name"><b>' + esc(p.name) + '</b></td><td>' + esc(p.category) + '</td><td class="n">' + usd(p.tvl_usd) + '</td><td class="n">' + usd(p.mcap_usd) + '</td><td class="n val">' + times(p.real_multiple) + '</td><td class="n">' + times(p.held_out_multiple) + '</td><td class="n ' + (p.in_p10_p90 ? '' : 'neg') + '">' + times(p.miss) + '</td><td class="n">' + (p.walk_forward_multiple === null ? '<span class="dim">in the seed</span>' : times(p.walk_forward_multiple)) + '</td><td class="n">' + (p.in_p25_p75 ? 'P25–P75' : p.in_p10_p90 ? 'P10–P90' : '<span class="neg">outside</span>') + '</td></tr>';
      }).join('') + '</tbody></table></div>';
  }

  // ---------- routing: the URL hash holds the view and every control ----------
  function hashTail() {
    var parts = Object.keys(DEFAULTS).filter(function (k) { return state[k] !== DEFAULTS[k]; }).map(function (k) { return k + '=' + encodeURIComponent(state[k]); });
    return parts.length ? '?' + parts.join('&') : '';
  }
  function readHash() {
    var raw = location.hash.replace(/^#/, ''), cut = raw.indexOf('?');
    var path = cut < 0 ? raw : raw.slice(0, cut);
    state = {};
    Object.keys(DEFAULTS).forEach(function (k) { state[k] = DEFAULTS[k]; });
    (cut < 0 ? '' : raw.slice(cut + 1)).split('&').forEach(function (pair) {
      var eq = pair.indexOf('='), k = pair.slice(0, eq);
      if (eq > 0 && k in DEFAULTS) state[k] = decodeURIComponent(pair.slice(eq + 1).replace(/\+/g, ' '));
    });
    route = path.indexOf('p/') === 0 ? { view: 'detail', slug: decodeURIComponent(path.slice(2)) } : { view: path === 'priced' ? 'priced' : 'board', slug: '' };
  }
  function writeHash() {
    history.replaceState(null, '', '#' + (route.view === 'detail' ? 'p/' + route.slug : route.view) + hashTail());
  }
  function render() {
    readHash();
    document.getElementById('tabs').innerHTML = [['board', 'Pre-token board', R.rows.length], ['priced', 'Token already trades', R.priced.length]].map(function (t) {
      return '<a href="#' + t[0] + '"' + ((route.view === t[0] || (route.view === 'detail' && t[0] === 'board')) ? ' aria-current="page"' : '') + '>' + t[1] + '<small>' + t[2] + '</small></a>';
    }).join('');
    if (route.view === 'detail') { band.innerHTML = ''; renderDetail(route.slug); return; }
    drawBand();
    if (route.view === 'priced') renderPriced(); else renderBoard();
  }

  main.addEventListener('input', function (ev) {
    var id = ev.target.id || '';
    if (id.indexOf('f-') !== 0) return;
    state[id.slice(2)] = ev.target.value;
    writeHash();
    if (route.view === 'board') { drawBoardTable(); return; }
    document.getElementById('farm').innerHTML = farmCard(R.rows.filter(function (x) { return x.slug === route.slug; })[0]);
    document.getElementById(id).focus();
  });
  main.addEventListener('click', function (ev) {
    var button = ev.target.closest('button');
    if (!button) return;
    if (button.id === 'reset') { location.hash = '#board'; return; }
    var key = button.getAttribute('data-sort');
    if (!key) return;
    state.dir = state.sort === key ? (state.dir === 'asc' ? 'desc' : 'asc') : (TEXT_COLUMNS[key] || key === 'rank' ? 'asc' : 'desc');
    state.sort = key;
    writeHash();
    if (route.view === 'board') drawBoardTable(); else renderPriced();
  });
  window.addEventListener('hashchange', render);

  document.getElementById('asof').textContent = 'DefiLlama snapshot ' + R.as_of + ' · ' + R.protocols + ' protocols · model ' + R.version;
  document.getElementById('foot').textContent = 'Implied values are this model’s own claim from one frozen snapshot, not advice. A protocol here “records no token” in DefiLlama’s data; it may still have one. Source: ' + R.source + '.';
  render();
})();
