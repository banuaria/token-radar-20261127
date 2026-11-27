// Token Launch Radar: the page. It reads window.RADAR, which main.ts wrote beside dashboard/ from the
// sealed DefiLlama snapshot in the same run that wrote board.json, and draws three views:
//   #board          every pre-token protocol ranked by implied value, sortable and filterable
//   #p/<slug>       one protocol: the figure term by term, its range, priced peers, farm arithmetic, plan
//   #priced         protocols whose token already trades: real cap/TVL beside the held-out estimate
// How main.ts made the numbers (lib/fit.ts, lib/odds.ts, lib/farm.ts):
//   multiple  ridge regression of ln(market cap / TVL) on the priced comparables. A candidate term is kept
//             only if it lowers the held-out miss in BOTH leave-one-out and walk-forward by listing date.
//   odds      the share of a protocol's peers (same category, similar TVL and years listed) that record
//             a token, scored by a held-out Brier score. The peers' record, not a forecast.
//   implied value = TVL x multiple x odds. No protocol name appears anywhere in the model.
// The page repeats the arithmetic (impliedFromTerms, farmEconomics) and checks it against the data.
(function () {
  'use strict';
  var R = window.RADAR;
  var main = document.getElementById('main');
  if (!R) return;
  var M = R.model, F = R.farm;
  var TIER = { watchlist: 'Watchlist', off_list: 'Off-list', below_floor: 'Below floor' };
  var DEFAULTS = { q: '', cat: '', chain: '', tier: '', v: '', sort: 'rank', dir: 'asc', d: String(F.deposit_usd), s: String(F.drop_share * 100) };
  var state = {};
  var route = { view: 'board', slug: '' };

  // ---------- formatting ----------
  function esc(s) { return String(s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
  function usd(n) {
    var a = Math.abs(n), sign = n < 0 ? '-' : '';
    if (a >= 1e9) return sign + '$' + (a / 1e9).toFixed(2) + 'B';
    if (a >= 1e6) return sign + '$' + (a / 1e6).toFixed(a >= 1e8 ? 0 : 1) + 'M';
    if (a >= 1e4) return sign + '$' + Math.round(a / 1e3) + 'K';
    return sign + '$' + (a >= 100 ? Math.round(a).toLocaleString('en-US') : a.toFixed(2));
  }
  function times(m) { return '×' + (m >= 10 ? m.toFixed(1) : m >= 1 ? m.toFixed(2) : m.toFixed(3)); }
  function pct(f, places) { return (f * 100).toFixed(places === undefined ? 0 : places) + '%'; }
  function change(g) { return g === null ? '<span class="dim">n/a</span>' : '<span class="' + (g < 0 ? 'neg' : 'pos') + '">' + (g > 0 ? '+' : '') + g.toFixed(1) + '%</span>'; }
  function signedUsd(n) { return '<span class="' + (n < 0 ? 'neg' : 'pos') + '">' + (n > 0 ? '+' : '') + usd(n) + '</span>'; }
  function pill(v) { return '<span class="pill ' + v + '">' + v + '</span>'; }

  // ---------- the model's arithmetic, repeated from main.ts ----------
  /** implied value = TVL x exp(base + size + category) x launch odds: the line lib/radar.ts uses. */
  function impliedFromTerms(r) {
    return Math.max(1, Math.round(r.tvl_usd * Math.exp(r.ln_base + r.ln_size + r.ln_category) * r.odds));
  }
  /** FARM when the edge over a T-bill pays the hourly bar, MARGINAL when merely positive, else SKIP. */
  function verdictOf(edge, hours) {
    return edge >= F.hourly_bar_usd * hours ? 'FARM' : edge > 0 ? 'MARGINAL' : 'SKIP';
  }
  /** The farm at a deposit and a drop share (a fraction). Same lines as lib/farm.ts farmEconomics. */
  function farmEconomics(r, deposit, dropShare) {
    var drift = Math.max(-F.dilution_clamp, Math.min(F.dilution_clamp, (r.change_7d === null ? 0 : r.change_7d) / 100));
    var share = deposit / (r.tvl_usd * (1 + drift) + deposit);
    var drop = r.implied_value_usd * dropShare * share;
    var fees = r.fixed_usd + (r.bps / 1e4) * deposit;
    var net = drop - fees;
    var tbill = (deposit * F.tbill_rate * F.hold_weeks) / 52;
    var hours = r.minutes / 60;
    return { drift: drift, share: share, drop: drop, fees: fees, net: net, tbill: tbill, edge: net - tbill, hours: hours, perHour: net / hours, verdict: verdictOf(net - tbill, hours) };
  }
  function deposit() { return Math.max(1, Number(state.d) || F.deposit_usd); }
  function dropShare() { return Math.max(0, Math.min(100, Number(state.s) || 0)) / 100; }

  /** Checks the page runs on the data it was given; each one is a count, never a constant. */
  function selfChecks() {
    var rows = R.rows, n = rows.length, seen = {}, ranksOk = true, fallsOk = true, sameMath = 0, sameFarm = 0, total = 0;
    var byRank = rows.slice().sort(function (a, b) { return a.rank - b.rank; });
    byRank.forEach(function (r, i) {
      if (r.rank !== i + 1) ranksOk = false;
      if (i > 0 && r.implied_value_usd > byRank[i - 1].implied_value_usd) fallsOk = false;
      if (impliedFromTerms(r) === r.implied_value_usd) sameMath++;
      if (farmEconomics(r, F.deposit_usd, F.drop_share).verdict === r.econ.verdict) sameFarm++;
      seen[r.slug] = 1;
      total += r.implied_value_usd;
    });
    var watched = R.watchlist.filter(function (s) { return seen[s]; }).length;
    var groups = R.accounting.reduce(function (sum, g) { return sum + g.n; }, 0);
    return [
      ['Rows here = rows in board.json', n === R.board_rows, n + ' / ' + R.board_rows],
      ['Ranks are 1..N, once each', ranksOk, '1..' + n],
      ['Values never rise by rank', fallsOk, usd(byRank[0].implied_value_usd) + ' → ' + usd(byRank[n - 1].implied_value_usd)],
      ['Watchlist ranked', watched === R.watchlist.length, watched + ' of ' + R.watchlist.length],
      ['Groups add up to the snapshot', groups === R.protocols, groups + ' / ' + R.protocols],
      ['Page re-derives each value', sameMath === n, sameMath + ' / ' + n],
      ['Page re-derives each verdict', sameFarm === n, sameFarm + ' / ' + n],
      ['Total implied value', total === R.total_implied_usd, usd(total)]
    ];
  }

  // ---------- summary strip ----------
  function trialRows() {
    var out = '<tr><td>Base multiple only</td><td class="n">' + M.loo_base.toFixed(3) + '</td><td class="n">' + M.wf_base.toFixed(3) + '</td><td class="dim">start</td></tr>';
    M.trials.forEach(function (t) {
      out += '<tr><td>' + esc(t.label) + (t.lambda ? ' λ=' + t.lambda : '') + '</td><td class="n">' + t.loo_before.toFixed(3) + ' → ' + t.loo_after.toFixed(3) + '</td><td class="n">' + t.wf_before.toFixed(3) + ' → ' + t.wf_after.toFixed(3) + '</td><td>' +
        (t.kept ? '<b class="pos">kept</b>' : '<span class="dim">tested, not kept</span>') + '</td></tr>';
    });
    return out;
  }
  function summaryStrip() {
    var seg = '', legend = '';
    R.accounting.forEach(function (g) {
      seg += '<i class="g-' + g.key + '" style="flex:' + g.n + '" title="' + esc(g.label + ': ' + g.n) + '"></i>';
      legend += '<li title="' + esc(g.reason) + '"><i class="g-' + g.key + '"></i>' + esc(g.label) + '<b>' + g.n + '</b></li>';
    });
    var checks = selfChecks().map(function (c) {
      return '<li><span class="' + (c[1] ? 'ok' : 'bad') + '">' + (c[1] ? '✓' : '✗') + '</span><span>' + c[0] + '</span><span>' + c[2] + '</span></li>';
    }).join('');
    var tiers = Object.keys(TIER).map(function (k) {
      var rows = R.rows.filter(function (r) { return r.tier === k; });
      return '<dt>' + TIER[k] + ', ' + rows.length + ' rows</dt><dd>' + usd(rows.reduce(function (sum, r) { return sum + r.implied_value_usd; }, 0)) + '</dd>';
    }).join('');
    return '<section class="strip" aria-label="Summary">' +
      '<div class="card"><h2>The figure</h2><p class="formula">implied value = TVL <b>×</b> fitted multiple <b>×</b> launch odds</p>' +
      '<p class="big">' + usd(R.total_implied_usd) + ' <small class="dim">over ' + R.rows.length + ' pre-token rows</small></p><dl class="kv">' + tiers + '</dl><p class="note">Multiple: median cap/TVL of priced peers of that size and category. Odds: the peers’ record of having a token, not a forecast of a launch.</p></div>' +
      '<div class="card"><h2>Model, tested out of sample on ' + M.comparables + ' priced comparables</h2><table class="mini"><thead><tr><th>Term in ln(cap / TVL)</th><th class="n">Leave-one-out miss</th><th class="n">Walk-forward miss</th><th>Result</th></tr></thead><tbody>' + trialRows() + '</tbody></table>' +
      '<p class="note">Miss = mean absolute log error, held out. Final model: <b>' + times(Math.exp(M.loo_miss)).slice(1) + '×</b> off either way leave-one-out, <b>' + times(Math.exp(M.wf_miss)).slice(1) + '×</b> when ' + M.wf_tested + ' newer listings are priced only by older ones. Ranges held ' + pct(M.coverage.inner) + ' (P25–P75) and ' + pct(M.coverage.outer) + ' (P10–P90). Launch odds: Brier ' + R.odds.brier.toFixed(3) + ' against ' + R.odds.base_brier.toFixed(3) + ' for the base rate.</p></div>' +
      '<div class="card"><h2>All ' + R.protocols + ' protocols, one group each</h2><div class="seg">' + seg + '</div><ul class="legend">' + legend + '</ul></div>' +
      '<div class="card"><h2>Self-checks, computed by this page</h2><ul class="checks">' + checks + '</ul></div></section>';
  }

  // ---------- board ----------
  var COLUMNS = [
    ['rank', '#', 'Rank by implied value', function (x) { return x.r.rank; }],
    ['name', 'Protocol', 'Name, category and first chain', function (x) { return x.r.name.toLowerCase(); }],
    ['tier', 'Tier', 'Watchlist, off-list or below the $50M floor', function (x) { return x.r.tier; }],
    ['tvl', 'TVL', 'Total value locked on the snapshot day', function (x) { return x.r.tvl_usd; }],
    ['g7', '7d', 'TVL change over 7 days', function (x) { return x.r.change_7d === null ? -1e9 : x.r.change_7d; }],
    ['yrs', 'Yrs', 'Years listed with no token recorded', function (x) { return x.r.years_listed; }],
    ['mult', 'Multiple', 'Fitted cap/TVL from priced peers', function (x) { return x.r.multiple; }],
    ['odds', 'Odds', 'Share of peers that record a token', function (x) { return x.r.odds; }],
    ['implied', 'Implied value', 'TVL x multiple x odds', function (x) { return x.r.implied_value_usd; }],
    ['range', 'P10–P90 range', 'Held-out range, log scale; dark band P25–P75', function (x) { return x.r.range.p90 / x.r.range.p10; }],
    ['drop', 'Drop', 'Modelled drop for your deposit', function (x) { return x.e.drop; }],
    ['fees', 'Fees', 'Plan fees at your deposit', function (x) { return x.e.fees; }],
    ['edge', 'vs T-bill', 'Net of fees minus the T-bill interest', function (x) { return x.e.edge; }],
    ['hr', 'Net / hr', 'Net per hands-on hour', function (x) { return x.e.perHour; }],
    ['verdict', 'Verdict', 'FARM, MARGINAL or SKIP', function (x) { return x.e.edge / x.e.hours; }]
  ];
  var TEXT_COLUMNS = { name: 1, tier: 1 };
  var LOG_LO = Math.log(Math.min.apply(null, R.rows.map(function (r) { return r.range.p10; })));
  var LOG_HI = Math.log(Math.max.apply(null, R.rows.map(function (r) { return r.range.p90; })));
  function logPos(v) { return (100 * (Math.log(v) - LOG_LO)) / (LOG_HI - LOG_LO); }

  function options(values, chosen, all) {
    return '<option value="">' + all + '</option>' + values.map(function (v) {
      return '<option value="' + esc(v[0]) + '"' + (v[0] === chosen ? ' selected' : '') + '>' + esc(v[1]) + '</option>';
    }).join('');
  }
  function tally(pick) {
    var counts = {};
    R.rows.forEach(function (r) { pick(r).forEach(function (k) { counts[k] = (counts[k] || 0) + 1; }); });
    return Object.keys(counts).sort(function (a, b) { return counts[b] - counts[a] || (a < b ? -1 : 1); }).map(function (k) { return [k, k + ' (' + counts[k] + ')']; });
  }
  function filterRows() {
    var q = state.q.trim().toLowerCase(), d = deposit(), s = dropShare();
    return R.rows.map(function (r) { return { r: r, e: farmEconomics(r, d, s) }; }).filter(function (x) {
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
    return '<tr><td class="n rk">' + r.rank + '</td>' +
      '<td class="name"><a href="#p/' + esc(r.slug) + hashTail() + '">' + esc(r.name) + '</a><small>' + esc(r.category) + ' · ' + esc(r.chains[0] || '') + (r.chains.length > 1 ? ' +' + (r.chains.length - 1) : '') + '</small></td>' +
      '<td><span class="pill t-' + r.tier + '">' + TIER[r.tier] + '</span></td>' +
      '<td class="n">' + usd(r.tvl_usd) + '</td><td class="n">' + change(r.change_7d) + '</td><td class="n">' + r.years_listed.toFixed(1) + (r.dated ? '' : '+') + '</td>' +
      '<td class="n">' + times(r.multiple) + '</td><td class="n">' + pct(r.odds) + '</td><td class="n val">' + usd(r.implied_value_usd) + '</td>' +
      '<td class="n" title="P10 ' + usd(g.p10) + ', P25 ' + usd(g.p25) + ', P75 ' + usd(g.p75) + ', P90 ' + usd(g.p90) + '"><span class="rng"><i style="left:' + lo.toFixed(1) + '%;width:' + (hi - lo).toFixed(1) + '%"></i><b style="left:' + a.toFixed(1) + '%;width:' + (b - a).toFixed(1) + '%"></b><u style="left:' + logPos(r.implied_value_usd).toFixed(1) + '%"></u></span></td>' +
      '<td class="n">' + usd(e.drop) + '</td><td class="n">' + usd(e.fees) + '</td><td class="n">' + signedUsd(e.edge) + '</td><td class="n">' + usd(e.perHour) + '</td><td>' + pill(e.verdict) + '</td></tr>';
  }
  function drawBoardTable() {
    var list = sortRows(filterRows(), COLUMNS, state.sort, state.dir);
    var counts = { FARM: 0, MARGINAL: 0, SKIP: 0 };
    list.forEach(function (x) { counts[x.e.verdict]++; });
    document.getElementById('thead').innerHTML = headRow(COLUMNS);
    document.getElementById('tbody').innerHTML = list.map(boardRow).join('') || '<tr><td colspan="15" class="empty">No protocol matches these filters. Clear one, or press Reset.</td></tr>';
    document.getElementById('count').innerHTML = '<b>' + list.length + '</b> of ' + R.rows.length + ' rows · ' + pill('FARM') + ' ' + counts.FARM + ' ' + pill('MARGINAL') + ' ' + counts.MARGINAL + ' ' + pill('SKIP') + ' ' + counts.SKIP;
  }
  function priceControls() {
    return '<div class="price"><label>Deposit, $<input id="f-d" type="number" min="100" step="100" value="' + esc(state.d) + '"></label>' +
      '<label>Drop share to farmers, %<input id="f-s" type="number" min="0" max="100" step="1" value="' + esc(state.s) + '"></label></div>';
  }
  function renderBoard() {
    main.innerHTML = summaryStrip() +
      '<form class="bar" id="filters" onsubmit="return false">' +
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
    var g = r.range, lo = Math.log(g.p10) - 0.35, hi = Math.log(g.p90) + 0.35;
    function at(v) { return ((100 * (Math.log(v) - lo)) / (hi - lo)).toFixed(1); }
    function tick(v, name) { return '<span style="left:' + at(v) + '%">' + name + ' ' + usd(v) + '</span>'; }
    return '<div class="range"><div class="ax"></div><div class="o" style="left:' + at(g.p10) + '%;width:' + (at(g.p90) - at(g.p10)) + '%"></div><div class="in" style="left:' + at(g.p25) + '%;width:' + (at(g.p75) - at(g.p25)) + '%"></div><div class="m" style="left:' + at(r.implied_value_usd) + '%"></div>' +
      tick(g.p10, 'P10') + tick(g.p25, 'P25') + tick(g.p75, 'P75') + tick(g.p90, 'P90') + '</div>';
  }
  function peerRows(r) {
    return r.peers.map(function (i) {
      var p = R.priced[i];
      return '<tr><td>' + esc(p.name) + '</td><td>' + esc(p.category) + '</td><td class="n">' + usd(p.tvl_usd) + '</td><td class="n">' + usd(p.mcap_usd) + '</td><td class="n"><b>' + times(p.real_multiple) + '</b></td><td class="n">' + times(p.held_out_multiple) + '</td><td class="n">' + times(p.miss) + '</td></tr>';
    }).join('');
  }
  /** Each way of choosing peers, with its held-out Brier score: lower is better, and a recipe must beat the last kept. */
  function oddsTable() {
    return '<table class="mini"><thead><tr><th>Peers weighted by</th><th class="n">Held-out Brier</th><th>Result</th></tr></thead><tbody><tr><td>Nobody: the base rate, ' + pct(R.odds.base_rate, 1) + ' of protocols record a token</td><td class="n">' + R.odds.base_brier.toFixed(4) + '</td><td class="dim">start</td></tr>' +
      R.odds.trials.map(function (t) { return '<tr><td>' + esc(t.label) + '</td><td class="n">' + t.brier.toFixed(4) + '</td><td>' + (t.kept ? '<b class="pos">kept</b>' : '<span class="dim">tested, not kept</span>') + '</td></tr>'; }).join('') + '</tbody></table>';
  }
  function farmCard(r) {
    var d = deposit(), s = dropShare(), e = farmEconomics(r, d, s);
    function line(k, v) { return '<dt>' + k + '</dt><dd>' + v + '</dd>'; }
    return '<div class="verdict">' + pill(e.verdict) + '<span>' + (e.verdict === 'FARM' ? 'The edge over a T-bill pays at least $' + F.hourly_bar_usd + ' per hands-on hour.' : e.verdict === 'MARGINAL' ? 'Beats the T-bill, but pays under $' + F.hourly_bar_usd + ' per hands-on hour.' : 'The modelled drop does not beat fees plus a T-bill.') + '</span></div>' +
      priceControls() + '<dl class="kv" style="margin-top:8px">' +
      line('Share of TVL = deposit / (TVL × (1 ' + (e.drift < 0 ? '− ' : '+ ') + pct(Math.abs(e.drift), 1) + ' this week) + deposit)', (e.share * 100).toPrecision(3) + '%') +
      line('Modelled drop = ' + usd(r.implied_value_usd) + ' × ' + pct(s) + ' to farmers × share', usd(e.drop)) +
      line('Fees = $' + r.fixed_usd.toFixed(2) + ' fixed + ' + r.bps + ' bps of ' + usd(d), '−' + usd(e.fees)) +
      line('Net of fees', signedUsd(e.net)) +
      line('T-bill instead = ' + usd(d) + ' × ' + pct(F.tbill_rate) + ' × ' + F.hold_weeks + '/52 weeks', '−' + usd(e.tbill)) +
      line('<b>Edge over the T-bill</b>', '<b>' + signedUsd(e.edge) + '</b>') +
      line('Hands-on time over ' + F.hold_weeks + ' weeks', r.minutes + ' min = ' + e.hours.toFixed(1) + ' h') +
      line('Net per hands-on hour (bar for FARM: edge ≥ $' + F.hourly_bar_usd + '/h = ' + usd(F.hourly_bar_usd * e.hours) + ')', usd(e.perHour) + ' / h') + '</dl>' +
      '<p class="note">Mine, not the snapshot’s: the drop share, pro-rata split by deposit, ' + F.hold_weeks + '-week hold, ' + pct(F.tbill_rate) + ' T-bill, the fee table and minutes. Yield earned inside the protocol is not in the snapshot and is counted as zero.</p>';
  }
  function renderDetail(slug) {
    var r = R.rows.filter(function (x) { return x.slug === slug; })[0];
    if (!r) { main.innerHTML = '<p class="empty">No ranked protocol has the slug “' + esc(slug) + '”. <a href="#board">Back to the board</a></p>'; return; }
    var prev = R.rows[r.rank - 2], next = R.rows[r.rank];
    var base = r.tvl_usd * Math.exp(r.ln_base), sized = base * Math.exp(r.ln_size), launched = sized * Math.exp(r.ln_category);
    var top = Math.max(r.tvl_usd, launched);
    var cat = M.category_effects.filter(function (c) { return c.category === r.category; })[0];
    var steps = r.steps.map(function (s, i) {
      return '<tr><td class="n dim">' + (i + 1) + '</td><td class="w">' + esc(s.text.replace(/ Cost: about \$[\d.]+\. Time: [^.]+\.$/, '')) + '</td><td class="n"><b>$' + s.cost_usd.toFixed(2) + '</b></td><td class="n">' + esc(s.time.replace(' over ', '<br>over ')).replace('&lt;br&gt;', '<br>') + '</td></tr>';
    }).join('');
    main.innerHTML = '<div class="crumb"><a href="#board' + hashTail() + '">← Board</a><h2>' + esc(r.name) + '</h2><span class="pill t-' + r.tier + '">' + TIER[r.tier] + '</span><span class="dim">' + esc(r.category) + ' · ' + esc(r.chains.slice(0, 6).join(', ')) + (r.chains.length > 6 ? ' +' + (r.chains.length - 6) : '') + '</span>' +
      '<span class="nav">' + (prev ? '<a href="#p/' + esc(prev.slug) + hashTail() + '">← #' + prev.rank + ' ' + esc(prev.name) + '</a>' : '') + (next ? '<a href="#p/' + esc(next.slug) + hashTail() + '">#' + next.rank + ' ' + esc(next.name) + ' →</a>' : '') + '</span></div>' +
      '<div class="detail"><div class="col"><div class="card"><div class="facts"><div><span>Rank</span><b>#' + r.rank + ' of ' + R.rows.length + '</b></div><div><span>Implied value</span><b>' + usd(r.implied_value_usd) + '</b></div><div><span>TVL</span><b>' + usd(r.tvl_usd) + '</b></div><div><span>7-day TVL</span><b>' + change(r.change_7d) + '</b></div><div><span>No token for</span><b>' + r.years_listed.toFixed(1) + (r.dated ? '' : '+') + ' yrs</b></div></div>' +
      '<h2>How the figure is made, term by term</h2><table class="mini flow wrap"><thead><tr><th>Step</th><th class="n">ln</th><th class="n">Factor</th><th class="n">Running value</th><th></th></tr></thead><tbody>' +
      flowRow('TVL in the snapshot', null, r.tvl_usd, top) +
      flowRow('Base multiple: median cap/TVL of a priced peer at ' + usd(M.reference_tvl_usd) + ' TVL', r.ln_base, base, top) +
      flowRow('Size: slope ' + M.size_slope.toFixed(3) + ' × ln(TVL / ' + usd(M.reference_tvl_usd) + ')', r.ln_size, sized, top) +
      flowRow('Category: ' + esc(r.category) + (cat ? ', ' + cat.n + ' priced, shrunk by ridge λ=' + M.lambda : ', none priced, so no effect'), r.ln_category, launched, top) +
      flowRow('= Fitted multiple ' + times(r.multiple) + ': value if it records a token', null, launched, top, 'tot') +
      flowRow('Launch odds: ' + r.odds_peers_with_token + ' of ' + r.odds_peers + ' weighted peers record a token', Math.log(r.odds), r.implied_value_usd, top) +
      flowRow('= Implied value (page re-derives ' + usd(impliedFromTerms(r)) + ')', null, r.implied_value_usd, top, 'tot') + '</tbody></table>' +
      '<p class="note">Peers for the odds are weighted by same category, similar TVL and similar years listed, then pulled toward the ' + pct(R.odds.base_rate, 1) + ' base rate. It is their record on the snapshot day, not a forecast. Tested and not kept in the multiple: ' + M.trials.filter(function (t) { return !t.kept; }).map(function (t) { return esc(t.label); }).join('; ') + '. The 7-day change still drives the dilution and exit rule of the farm.</p></div>' +
      '<div class="card"><h2>Range from held-out errors (log scale)</h2>' + rangeBar(r) + '<p class="note">Priced comparables landed this far from their own held-out estimate. On comparables the bands were not built from, P25–P75 held ' + pct(M.coverage.inner) + ' and P10–P90 held ' + pct(M.coverage.outer) + '.</p></div>' +
      '<div class="card"><h2>Launch odds ' + pct(r.odds, 1) + ': which peers count, tested on all ' + R.odds.universe + ' protocols</h2>' + oddsTable() + '</div>' +
      '<div class="card"><h2>Nearest priced peers: what the market really pays</h2><table class="mini"><thead><tr><th>Protocol</th><th>Category</th><th class="n">TVL</th><th class="n">Real cap</th><th class="n">Real cap/TVL</th><th class="n">Held-out est.</th><th class="n">Real / est.</th></tr></thead><tbody>' + peerRows(r) + '</tbody></table></div></div>' +
      '<div class="col"><div class="card"><h2>Farm verdict and its arithmetic</h2><div id="farm">' + farmCard(r) + '</div></div>' +
      '<div class="card"><h2>Farm plan: ' + esc(r.play) + ' · ' + r.steps.length + ' steps · typical fee on ' + esc(r.chains[0] || 'its chain') + ' $' + r.tx_usd.toFixed(2) + ' per transaction</h2><table class="mini steps wrap"><thead><tr><th class="n">#</th><th>What to do</th><th class="n">Cost</th><th class="n">Time</th></tr></thead><tbody>' + steps + '</tbody></table><p class="note">Costs in the plan are at the default ' + usd(F.deposit_usd) + ' deposit; the arithmetic above re-prices at yours.</p></div></div></div>';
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
    var W = 330, H = 236, lo = -6.5, hi = 4.5, dots = '';
    function x(v) { return 34 + ((Math.log(v) - lo) / (hi - lo)) * (W - 44); }
    function y(v) { return H - 24 - ((Math.log(v) - lo) / (hi - lo)) * (H - 34); }
    function clampV(v) { return Math.max(Math.exp(lo), Math.min(Math.exp(hi), v)); }
    R.priced.forEach(function (p) {
      dots += '<circle cx="' + x(clampV(p.held_out_multiple)).toFixed(1) + '" cy="' + y(clampV(p.real_multiple)).toFixed(1) + '" r="3" fill="' + (p.in_p25_p75 ? '#1d4ed8' : p.in_p10_p90 ? '#7c9cf0' : '#b42318') + '" fill-opacity=".75"><title>' + esc(p.name) + ': real ' + times(p.real_multiple) + ', estimate ' + times(p.held_out_multiple) + '</title></circle>';
    });
    var ticks = [0.01, 0.1, 1, 10].map(function (t) {
      return '<text x="' + x(t) + '" y="' + (H - 8) + '" text-anchor="middle">' + t + '×</text><text x="28" y="' + (y(t) + 3) + '" text-anchor="end">' + t + '×</text><line x1="34" x2="' + (W - 10) + '" y1="' + y(t) + '" y2="' + y(t) + '" stroke="#edf0f4"/>';
    }).join('');
    return '<svg viewBox="0 0 ' + W + ' ' + H + '" width="' + W + '" height="' + H + '" role="img" aria-label="Real cap/TVL against the held-out estimate, log scales">' + ticks +
      '<line x1="' + x(Math.exp(lo)) + '" y1="' + y(Math.exp(lo)) + '" x2="' + x(Math.exp(hi)) + '" y2="' + y(Math.exp(hi)) + '" stroke="#0f1b2d" stroke-dasharray="4 3"/>' + dots +
      '<text x="' + (W - 10) + '" y="' + (H - 28) + '" text-anchor="end">held-out estimate →</text><text x="38" y="12">↑ real cap/TVL</text></svg>';
  }
  function renderPriced() {
    if (!PRICED_COLUMNS.some(function (c) { return c[0] === state.sort; })) { state.sort = 'cap'; state.dir = 'desc'; }
    var list = sortRows(R.priced.slice(), PRICED_COLUMNS, state.sort, state.dir);
    var effects = M.category_effects.slice().sort(function (a, b) { return b.effect - a.effect; });
    var shown = effects.slice(0, 5).concat(effects.slice(-5));
    main.innerHTML = summaryStrip() + '<div class="two" style="margin-bottom:12px"><div class="card" style="display:flex;gap:16px"><div>' + scatter() + '</div><div><h2>The model checked against reality</h2>' +
      '<p>These ' + R.priced.length + ' protocols record a token with a market cap of ' + usd(M.usable_cap_usd) + ' or more, so they are not on the board. Each was priced by a model fitted <b>without it</b>; the dot is where the market really is. Dashed line: a perfect estimate.</p>' +
      '<dl class="kv"><dt>Typical miss, leave-one-out</dt><dd>' + times(Math.exp(M.loo_miss)) + ' (median ' + times(Math.exp(M.loo_median)) + ')</dd><dt>Typical miss, walk-forward (' + M.wf_tested + ' tested)</dt><dd>' + times(Math.exp(M.wf_miss)) + ' (median ' + times(Math.exp(M.wf_median)) + ')</dd>' +
      '<dt>Real cap inside P25–P75 (dark blue)</dt><dd>' + pct(M.coverage.inner) + ' out of sample</dd><dt>Inside P10–P90 (light blue); red is outside</dt><dd>' + pct(M.coverage.outer) + ' out of sample</dd><dt>Base multiple at ' + usd(M.reference_tvl_usd) + ' TVL</dt><dd>' + times(M.base_multiple) + '</dd><dt>Size slope per ln(TVL)</dt><dd>' + M.size_slope.toFixed(3) + '</dd></dl>' +
      '<p class="note">A miss of ' + times(Math.exp(M.loo_miss)) + ' is wide, and the page says so: TVL explains only part of a market cap. That is why every row carries a range.</p></div></div>' +
      '<div class="card"><h2>Category effects after ridge shrinkage (λ=' + M.lambda + '): five highest, five lowest</h2><table class="mini"><thead><tr><th>Category</th><th class="n">Priced</th><th class="n">ln effect</th><th class="n">Factor</th></tr></thead><tbody>' +
      shown.map(function (c) { return '<tr><td>' + esc(c.category) + '</td><td class="n">' + c.n + '</td><td class="n">' + (c.effect >= 0 ? '+' : '') + c.effect.toFixed(3) + '</td><td class="n">' + times(Math.exp(c.effect)) + '</td></tr>'; }).join('') + '</tbody></table>' +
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
    var path = route.view === 'detail' ? 'p/' + route.slug : route.view;
    history.replaceState(null, '', '#' + path + hashTail());
  }
  function render() {
    readHash();
    document.getElementById('tabs').innerHTML = [['board', 'Pre-token board', R.rows.length], ['priced', 'Token already trades', R.priced.length]].map(function (t) {
      return '<a href="#' + t[0] + '"' + ((route.view === t[0] || (route.view === 'detail' && t[0] === 'board')) ? ' aria-current="page"' : '') + '>' + t[1] + '<small>' + t[2] + '</small></a>';
    }).join('');
    if (route.view === 'detail') renderDetail(route.slug);
    else if (route.view === 'priced') renderPriced();
    else renderBoard();
  }

  main.addEventListener('input', function (ev) {
    var id = ev.target.id || '';
    if (id.indexOf('f-') !== 0) return;
    state[id.slice(2)] = ev.target.value;
    writeHash();
    if (route.view === 'board') drawBoardTable();
    else if (route.view === 'detail' && ev.target.type !== 'number') return;
    else {
      var r = R.rows.filter(function (x) { return x.slug === route.slug; })[0];
      var at = ev.target.id;
      document.getElementById('farm').innerHTML = farmCard(r);
      document.getElementById(at).focus();
    }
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
