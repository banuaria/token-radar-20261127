// Token Launch Radar: the page. It reads window.RADAR, written by main.ts beside dashboard/ from the
// sealed DefiLlama snapshot in the run that wrote board.json. Views: #board (ranked, sortable,
// filterable, each row opens), #p/<slug> (one protocol), #priced (tests, and tokens that already trade).
//
// THE VALUE MODEL, recomputed here for every row from three snapshot figures:
//   impliedValue = TVL x base x sizeFactor(TVL) x categoryFactor x growthFactor(7-day change)
//                      x ageFactor(years with no token) x peer odds
//   The weights are one ridge regression of ln(market cap / TVL) on the priced comparables (lib/fit.ts).
//   Size and category passed two held-out tests; growth and years are in every fit by design, shrunk
//   by a penalty picked on held-out data. launchOdds() is the share of peers that record a token
//   (lib/odds.ts): peers of the same category and size give the peer odds, and weighting them by years
//   listed gives the lift that is most of the age factor. The peers' record, not a forecast.
// No protocol name appears in the model: main.ts searches the code for all of them.
(function () {
  'use strict';
  var R = window.RADAR;
  function $(id) { return document.getElementById(id); }
  var main = $('main'), band = $('band');
  if (!R) return;
  var M = R.model, O = R.odds, F = R.farm;
  var TIER = { watchlist: 'Watchlist', off_list: 'Off-list', below_floor: 'Below floor' };
  var DEFAULTS = { q: '', cat: '', chain: '', tier: '', v: '', sort: 'rank', dir: 'asc', d: 'pool', s: String(F.drop_share * 100), w: String(F.hold_weeks), open: '' };
  var state = {}, route = { view: 'board', slug: '' }, shown = [];

  // ---------- formatting ----------
  function esc(s) { return String(s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
  function usd(n) {
    var a = Math.abs(n), sign = n < 0 ? '-' : '';
    if (a >= 1e9) return sign + '$' + (a / 1e9).toFixed(2) + 'B';
    if (a >= 1e6) return sign + '$' + (a / 1e6).toFixed(a >= 1e8 ? 0 : 1) + 'M';
    if (a >= 1e5) return sign + '$' + Math.round(a / 1e3) + 'K';
    return sign + '$' + (a >= 100 ? Math.round(a).toLocaleString('en-US') : a.toFixed(2));
  }
  function times(m) { return '×' + (m >= 10 ? m.toFixed(1) : m.toFixed(2)); }
  function pct(f, places) { return (f * 100).toFixed(places || 0) + '%'; }
  function change(g) { return g === null ? '<span class="dim">n/a</span>' : '<span class="' + (g < 0 ? 'neg' : 'pos') + '">' + (g > 0 ? '+' : '') + g.toFixed(1) + '%</span>'; }
  function signedUsd(n) { return '<span class="' + (n < 0 ? 'neg' : 'pos') + '">' + (n > 0 ? '+' : '') + usd(n) + '</span>'; }
  function pill(v) { return '<span class="pill ' + v + '">' + v + '</span>'; }
  function td(html, cls) { return '<td class="n ' + (cls || '') + '">' + html + '</td>'; }
  function years(r) { return r.years_listed.toFixed(1) + (r.dated ? '' : '+'); }
  function clamp(v, lo, hi) { return Math.max(lo, Math.min(hi, v)); }
  function round(n, k) { return Math.round(n * k) / k; }

  // ---------- the value model: the same lines as lib/radar.ts, on the same rounded weights ----------
  function lnSize(tvl) { return round(M.size_slope * Math.log(tvl / M.reference_tvl_usd), 1e6); }
  function lnGrowth(change7d) { return round(M.growth_weight * clamp((change7d === null ? 0 : change7d) / 100, -M.growth_clamp, M.growth_clamp) * 10, 1e6); }
  function lnYears(yrs) { return round(M.age_weight * (Math.min(M.years_cap, yrs) - M.years_ref), 1e6); }
  function lnCategory(cat) {
    var hit = M.category_effects.filter(function (c) { return c.category === cat; })[0];
    return hit ? hit.effect : 0;
  }
  /** Size factor from TVL: a larger pool is priced at a lower cap/TVL. 1 at $100M of TVL. */
  function sizeFactor(tvl) { return Math.exp(lnSize(tvl)); }
  /** Growth factor from the 7-day TVL change, clamped to ±50%. 1 at no change. */
  function growthFactor(change7d) { return Math.exp(lnGrowth(change7d)); }
  /** Category factor: the ridge-shrunk effect of the protocol's category. 1 when no peer of it is priced. */
  function categoryFactor(cat) { return Math.exp(lnCategory(cat)); }
  /**
   * Launch odds: the weighted share of the snapshot's other protocols that record a token, pulled toward
   * the base rate by a few prior peers. Peers weigh more in the same category, at a similar TVL and,
   * when withAge is set, after a similar number of years listed. `self` is never counted.
   */
  function launchOdds(cat, tvl, yrs, self, withAge) {
    var S = O.settings, c = O.categories.indexOf(cat), lt = round(Math.log(tvl), 1e6), weight = 0, hits = 0;
    for (var i = 0; i < O.peer_token.length; i++) {
      if (i === self) continue;
      var w = 1;
      if (O.peer_category[i] !== c) w *= S.other_category_weight;
      w *= Math.exp(-0.5 * Math.pow((O.peer_ln_tvl[i] - lt) / S.size_width, 2));
      if (withAge) w *= Math.exp(-0.5 * Math.pow((O.peer_years[i] - yrs) / S.age_width, 2));
      weight += w;
      if (O.peer_token[i]) hits += w;
    }
    return round(clamp((hits + S.prior_peers * O.prior_rate) / (weight + S.prior_peers), S.floor, S.ceiling), 1e4);
  }
  /** Every factor of one protocol and the value they multiply to, from TVL, the 7-day change and the years. */
  function factorsOf(tvl, change7d, yrs, cat, self) {
    var peer = launchOdds(cat, tvl, yrs, self, false), odds = launchOdds(cat, tvl, yrs, self, true);
    var ls = lnSize(tvl), lc = lnCategory(cat), lg = lnGrowth(change7d);
    var la = round(lnYears(yrs) + round(Math.log(odds / peer), 1e6), 1e6);
    return { size: Math.exp(ls), category: Math.exp(lc), growth: Math.exp(lg), age: Math.exp(la), ageFit: Math.exp(lnYears(yrs)), peer: peer, odds: odds,
      value: Math.max(1, Math.round(tvl * Math.exp(M.base + ls + lc + lg + la) * peer)) };
  }
  /** Age factor from the years with no token: the fitted years weight times (odds with age / odds without). */
  function ageFactor(yrs, tvl, cat, self) { return factorsOf(tvl, null, yrs, cat, self).age; }
  /** implied value = TVL x base x sizeFactor x categoryFactor x growthFactor x ageFactor x peer odds. */
  function impliedValue(tvl, change7d, yrs, cat, self) { return factorsOf(tvl, change7d, yrs, cat, self).value; }
  R.rows.forEach(function (r) { r.f = factorsOf(r.tvl_usd, r.change_7d, r.years_listed, r.category, r.peer); });

  // ---------- farm economics: the same lines as lib/farm.ts ----------
  /** FARM when the edge over a T-bill pays the hourly bar, MARGINAL when merely positive, else SKIP. */
  function verdictOf(edge, hours) { return edge >= F.hourly_bar_usd * hours ? 'FARM' : edge > 0 ? 'MARGINAL' : 'SKIP'; }
  /** Fees of a row's plan: one-off fees, routine visits, and the part that scales with deposit and weeks. */
  function planFees(r, deposit, weeks) { return r.once_usd + Math.floor(weeks / r.every_weeks) * r.visit_usd + ((r.bps_once + r.bps_week * weeks) / 1e4) * deposit; }
  /** Hands-on minutes: the one-off steps, a weekly check, and the routine visits. */
  function planMinutes(r, weeks) { return r.once_min + weeks * F.watch_min + Math.floor(weeks / r.every_weeks) * r.visit_min; }
  /** The farm at a deposit, a drop share (fraction of the implied cap) and a horizon in weeks. */
  function farmEconomics(r, deposit, dropShare, weeks) {
    var drift = clamp((r.change_7d === null ? 0 : r.change_7d) / 100, -F.dilution_clamp, F.dilution_clamp);
    var share = deposit / (r.tvl_usd * (1 + drift) + deposit);
    var credit = Math.min(1, weeks / F.full_credit_weeks);
    var perShare = r.implied_value_usd * share * credit;
    var drop = perShare * dropShare, fees = planFees(r, deposit, weeks), tbill = (deposit * F.tbill_rate * weeks) / 52;
    var net = drop - fees, edge = net - tbill, hours = planMinutes(r, weeks) / 60;
    return { deposit: deposit, drift: drift, share: share, credit: credit, drop: drop, fees: fees, net: net, tbill: tbill, edge: edge, hours: hours, perHour: net / hours,
      breakEven: (fees + tbill) / perShare, farmFrom: (fees + tbill + F.hourly_bar_usd * hours) / perShare, verdict: verdictOf(edge, hours) };
  }
  /** The deposit in force for a row: sized to its pool (base x sqrt(TVL / base TVL)) or the flat size chosen. */
  function depositFor(r) { return state.d === 'pool' ? r.deposit_usd : Math.max(1, Number(state.d) || r.deposit_usd); }
  function dropShare() { return clamp(Number(state.s) || 0, 0, 100) / 100; }
  function weeks() { return clamp(Math.round(Number(state.w) || F.hold_weeks), 1, 156); }
  function economicsNow(r) { return farmEconomics(r, depositFor(r), dropShare(), weeks()); }
  /** When it pays: the first week of holding at which the edge over the T-bill turns positive, and the break-even drop share. */
  function whenItPays(r, e) {
    for (var w = 1, first = 0; w <= 104 && !first; w++) if (farmEconomics(r, e.deposit, dropShare(), w).edge > 0) first = w;
    return (first ? 'Pays from week ' + first + ' of holding, if a token is recorded and ' + pct(dropShare()) + ' of its cap goes to farmers.' : 'Does not beat the T-bill at a ' + pct(dropShare()) + ' drop share, at any horizon.') +
      ' Break-even drop share at ' + weeks() + ' weeks: ' + pct(e.breakEven, 1) + '; FARM from ' + pct(e.farmFrom, 1) + '.';
  }

  /** Checks the page runs on the data it was given; each one is a count, never a constant. */
  function selfChecks() {
    var rows = R.rows, n = rows.length, seen = {}, order = true, sameValue = 0, sameFarm = 0, total = 0;
    var byRank = rows.slice().sort(function (a, b) { return a.rank - b.rank; });
    byRank.forEach(function (r, i) {
      if (r.rank !== i + 1 || (i > 0 && r.implied_value_usd > byRank[i - 1].implied_value_usd)) order = false;
      if (impliedValue(r.tvl_usd, r.change_7d, r.years_listed, r.category, r.peer) === r.implied_value_usd) sameValue++;
      var e = farmEconomics(r, r.deposit_usd, F.drop_share, F.hold_weeks);
      if (e.verdict === r.econ.verdict && Math.abs(e.edge - r.econ.edge_usd) < 0.01) sameFarm++;
      seen[r.slug] = 1;
      total += r.implied_value_usd;
    });
    var watched = R.watchlist.filter(function (s) { return seen[s]; }).length;
    var groups = R.accounting.reduce(function (sum, g) { return sum + g.n; }, 0);
    return [
      ['Rows = board.json rows', n === R.board_rows, n + '/' + R.board_rows],
      ['Ranks 1..N, value never rises', order, '1..' + n],
      ['Watchlist ranked', watched === R.watchlist.length, watched + '/' + R.watchlist.length],
      ['All protocols in one group each', groups === R.protocols, groups + '/' + R.protocols],
      ['Values re-derived from TVL, 7d, years', sameValue === n, sameValue + '/' + n],
      ['Verdicts re-derived', sameFarm === n, sameFarm + '/' + n],
      ['Protocol names in the model code', R.code_check.found.length === 0, R.code_check.found.length + '/' + R.code_check.names]
    ];
  }

  // ---------- summary: the formula, the fitted weights, the accounting, the checks ----------
  function chip(name, from, effect) { return '<span class="chip"><b>' + name + '</b>' + from + ' <em>' + effect + '</em></span>'; }
  /** The smallest and largest age factor on the board, computed from the rows. */
  function ageSpan() {
    var a = R.rows.map(function (r) { return r.f.age; });
    return times(Math.min.apply(null, a)) + ' to ' + times(Math.max.apply(null, a));
  }
  function drawBand() {
    var seg = '', legend = '';
    R.accounting.forEach(function (g) {
      seg += '<i class="g-' + g.key + '" style="flex:' + g.n + '" title="' + esc(g.reason) + '"></i>';
      legend += '<li title="' + esc(g.label + '. ' + g.reason) + '"><i class="g-' + g.key + '"></i>' + esc(g.short) + '<b>' + g.n + '</b></li>';
    });
    band.innerHTML = '<div><h2>Implied value of a token not yet recorded</h2><p class="formula">TVL × base × <u>size</u> × category × <u>growth</u> × <u>age</u> × peer odds</p><div class="chips">' +
      chip('Size', 'from TVL', times(sizeFactor(2 * M.reference_tvl_usd)) + ' per doubling') + chip('Growth', 'from the 7-day change', times(growthFactor(10)) + ' per +10 points') +
      chip('Age', 'from years with no token', ageSpan()) + '<span class="chip">Base <em>' + times(M.base_multiple) + ' cap/TVL</em></span></div>' +
      '<p class="fine">Fitted on ' + M.comparables + ' protocols whose token already trades, tested out of sample: typical miss ' + times(Math.exp(M.loo_miss)) + ', so every row carries a range. Odds are the peers’ record (Brier ' + O.loo.toFixed(3) + ' against ' + O.base_loo.toFixed(3) + '), not a forecast. Weights and tests: second tab.</p></div>' +
      '<div><h2>' + R.protocols + ' protocols, one group each</h2><p class="big">' + usd(R.total_implied_usd) + ' <small>over ' + R.rows.length + ' pre-token rows</small></p><div class="seg">' + seg + '</div><ul class="legend">' + legend + '</ul></div>' +
      '<div><h2>Self-checks, run by this page</h2><ul class="checks">' +
      selfChecks().map(function (c) { return '<li><span class="' + (c[1] ? 'ok' : 'bad') + '">' + (c[1] ? '✓' : '✗') + '</span>' + c[0] + '<b>' + c[2] + '</b></li>'; }).join('') + '</ul></div>';
  }
  /** A log-log scatter. pts: [x, y, colour, title]; ticks: values labelled on both axes by fmt. */
  function scatter(pts, W, H, xr, yr, xt, yt, fmt, xl, yl, diagonal) {
    function x(v) { return 44 + ((Math.log(v) - Math.log(xr[0])) / Math.log(xr[1] / xr[0])) * (W - 52); }
    function y(v) { return H - 18 - ((Math.log(v) - Math.log(yr[0])) / Math.log(yr[1] / yr[0])) * (H - 26); }
    var s = '<svg viewBox="0 0 ' + W + ' ' + H + '" width="' + W + '" height="' + H + '" role="img" aria-label="' + yl + ' against ' + xl + ', log scales">';
    xt.forEach(function (t) { s += '<text x="' + x(t) + '" y="' + (H - 5) + '" text-anchor="middle">' + fmt(t) + '</text><line y1="8" y2="' + (H - 18) + '" x1="' + x(t) + '" x2="' + x(t) + '"/>'; });
    yt.forEach(function (t) { s += '<text x="40" y="' + (y(t) + 3) + '" text-anchor="end">' + fmt(t) + '</text><line x1="44" x2="' + (W - 8) + '" y1="' + y(t) + '" y2="' + y(t) + '"/>'; });
    if (diagonal) s += '<line class="dg" x1="' + x(xr[0]) + '" y1="' + y(yr[0]) + '" x2="' + x(xr[1]) + '" y2="' + y(yr[1]) + '"/>';
    pts.forEach(function (p) { s += '<circle cx="' + x(clamp(p[0], xr[0], xr[1])).toFixed(1) + '" cy="' + y(clamp(p[1], yr[0], yr[1])).toFixed(1) + '" r="3" fill="' + p[2] + '"><title>' + esc(p[3]) + '</title></circle>'; });
    return s + '<text x="' + (W - 8) + '" y="' + (H - 22) + '" text-anchor="end">' + xl + ' →</text><text x="48" y="14">↑ ' + yl + '</text></svg>';
  }

  // ---------- board ----------
  var FACTORS = [['size', 'Size', 'sizeFactor(TVL)'], ['category', 'Cat', 'categoryFactor'], ['growth', 'Growth', 'growthFactor(7-day change)'], ['age', 'Age', 'ageFactor(years with no token)']];
  var COLUMNS = [
    ['rank', '# · range', 'Rank by implied value and its 5th to 95th percentile over the refits', function (x) { return x.r.rank; }],
    ['name', 'Protocol', 'Name, tier, category and first chain', function (x) { return x.r.name.toLowerCase(); }],
    ['tvl', 'TVL', 'Total value locked on the snapshot day', function (x) { return x.r.tvl_usd; }],
    ['g7', '7-day', 'TVL change over 7 days', function (x) { return x.r.change_7d === null ? -1e9 : x.r.change_7d; }],
    ['yrs', 'Yrs no token','Years listed with no token recorded', function (x) { return x.r.years_listed; }],
    ['fs', '', 'Each factor against ×1: green raises the value, red lowers it', null],
    ['odds', 'Peer odds', 'Share of peers of its category and size that record a token', function (x) { return x.r.f.peer; }],
    ['implied', 'Implied value · P25–P75', 'The product of the factors, with its held-out range (log scale)', function (x) { return x.r.implied_value_usd; }],
    ['hr', 'Net / hour', 'Drop minus fees, per hands-on hour', function (x) { return x.e.perHour; }],
    ['verdict', 'Verdict', 'FARM, MARGINAL or SKIP', function (x) { return x.e.edge / x.e.hours; }],
    ['plan', '', 'Open the row: factors, farm arithmetic and the dated plan', null]
  ];
  FACTORS.forEach(function (k) { COLUMNS.push([k[0], k[1], k[2], function (x) { return x.r.f[k[0]]; }, 1]); });
  var TEXT_COLUMNS = { name: 1, fs: 1, plan: 1 };
  var LOG_LO = Math.log(Math.min.apply(null, R.rows.map(function (r) { return r.range.p10; })));
  var LOG_HI = Math.log(Math.max.apply(null, R.rows.map(function (r) { return r.range.p90; })));
  function logPos(v) { return (100 * (Math.log(v) - LOG_LO)) / (LOG_HI - LOG_LO); }
  /** One factor as a bar against ×1 on a log scale: green to the right raises the value, red to the left lowers it. */
  function factorBar(v, name) {
    var k = clamp(Math.log(v) / Math.log(4), -1, 1) * 50;
    return '<i title="' + name + ' ' + times(v) + '"><b class="' + (k < 0 ? 'lo' : '') + '" style="' + (k < 0 ? 'right' : 'left') + ':50%;width:' + Math.abs(k).toFixed(0) + '%"></b></i>';
  }
  function factorLine(f) { return 'size ' + times(f.size) + ' × category ' + times(f.category) + ' × growth ' + times(f.growth) + ' × age ' + times(f.age) + ' × peer odds ' + pct(f.peer); }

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
      return !state.v || x.e.verdict === state.v;
    });
  }
  function sortRows(list, columns, key, dir) {
    var col = columns.filter(function (c) { return c[0] === key && c[3]; })[0] || columns[0];
    var sign = dir === 'desc' ? -1 : 1;
    return list.sort(function (a, b) {
      var x = col[3](a), y = col[3](b);
      return (x < y ? -1 : x > y ? 1 : 0) * sign || (a.r ? a.r.rank - b.r.rank : 0);
    });
  }
  function sortButton(c) {
    var on = state.sort === c[0];
    return '<button type="button" data-sort="' + c[0] + '" title="' + esc(c[2]) + '" aria-pressed="' + on + '">' + c[1] + (on ? (state.dir === 'desc' ? ' ▾' : ' ▴') : '') + '</button>';
  }
  function headRow(columns) {
    return '<tr>' + columns.filter(function (c) { return !c[4]; }).map(function (c) {
      if (c[0] === 'fs') return '<th scope="col" class="fs" title="' + c[2] + '">' + columns.filter(function (k) { return k[4]; }).map(sortButton).join('') + '</th>';
      if (!c[3]) return '<th></th>';
      return '<th scope="col" class="' + (TEXT_COLUMNS[c[0]] ? '' : 'n') + '"' + (state.sort === c[0] ? ' aria-sort="' + (state.dir === 'desc' ? 'descending' : 'ascending') + '"' : '') + '>' + sortButton(c) + '</th>';
    }).join('') + '</tr>';
  }
  /** The opened row: the value factor by factor, the farm's arithmetic, when it pays, and the dated plan. */
  function openRow(x) {
    var r = x.r, e = x.e, g = r.range, half = Math.ceil(r.steps.length / 2);
    return '<tr class="pl"><td colspan="11"><p><b>Value</b>TVL ' + usd(r.tvl_usd) + ' × base ' + times(M.base_multiple) + ' × ' + factorLine(r.f) + ' = <b>' + usd(r.implied_value_usd) + '</b> · P25–P75 ' + usd(g.p25) + ' to ' + usd(g.p75) + ' · rank ' + r.rank_lo + '–' + r.rank_hi + ' over the bootstrap refits</p>' +
      '<p><b>Farm</b>' + esc(r.play) + ' on ' + esc(r.chains[0] || 'its chain') + ': ' + usd(e.deposit) + ' in for ' + weeks() + ' weeks · drop ' + usd(e.drop) + ' − fees ' + usd(e.fees) + ' − T-bill ' + usd(e.tbill) + ' = edge ' + signedUsd(e.edge) + ' · ' + e.hours.toFixed(1) + ' h hands-on · main risk: ' + esc(r.risk) + '</p>' +
      '<p><b>When it pays</b>' + whenItPays(r, e) + ' <a href="#p/' + esc(r.slug) + hashTail() + '">Full detail →</a></p>' +
      '<div class="steps">' + stepRows(r.steps.slice(0, half), 1) + stepRows(r.steps.slice(half), half + 1) + '</div></td></tr>';
  }
  function boardRow(x) {
    var r = x.r, e = x.e, g = r.range, f = r.f, open = state.open === r.slug;
    var lo = logPos(g.p10), hi = logPos(g.p90), a = logPos(g.p25), b = logPos(g.p75);
    return '<tr><td class="n rk"><b>' + r.rank + '</b><small>' + r.rank_lo + '–' + r.rank_hi + '</small></td>' +
      '<td class="name"><a href="#p/' + esc(r.slug) + hashTail() + '">' + esc(r.name) + '</a><span class="pill t-' + r.tier + '">' + TIER[r.tier] + '</span><small>' + esc(r.category) + ' · ' + esc(r.chains[0] || '') + (r.chains.length > 1 ? ' +' + (r.chains.length - 1) : '') + '</small></td>' +
      td(usd(r.tvl_usd)) + td(change(r.change_7d)) + td(years(r)) +
      '<td title="' + factorLine(f) + '"><span class="fb">' + FACTORS.map(function (k) { return factorBar(f[k[0]], k[1]); }).join('') + '</span></td>' + td(pct(f.peer)) +
      '<td class="n" title="P10 ' + usd(g.p10) + ', P25 ' + usd(g.p25) + ', P75 ' + usd(g.p75) + ', P90 ' + usd(g.p90) + '"><span class="val">' + usd(r.implied_value_usd) + '</span><span class="rng"><i style="left:' + lo.toFixed(1) + '%;width:' + (hi - lo).toFixed(1) + '%"></i><b style="left:' + a.toFixed(1) + '%;width:' + (b - a).toFixed(1) + '%"></b><u style="left:' + logPos(r.implied_value_usd).toFixed(1) + '%"></u></span></td>' +
      td(usd(e.perHour)) + '<td>' + pill(e.verdict) + '</td><td><button type="button" data-open="' + esc(r.slug) + '" aria-expanded="' + open + '">' + (open ? 'Close ▴' : 'Plan ▾') + '</button></td></tr>' + (open ? openRow(x) : '');
  }
  /** The few farms with the largest edge over the T-bill among the rows now shown, each a link to its detail view. */
  function bestFarms(list) {
    var top = list.filter(function (x) { return x.e.edge > 0; }).sort(function (a, b) { return b.e.edge - a.e.edge; }).slice(0, 4);
    return '<b>Best farms now</b>' + (top.map(function (x) {
      return '<a class="' + (x.e.verdict === 'FARM' ? '' : 'm') + '" href="#p/' + esc(x.r.slug) + hashTail() + '">' + pill(x.e.verdict) + '<strong>' + esc(x.r.name) + '</strong><span class="gain">+' + usd(x.e.edge) + ' edge<small>' + usd(x.e.deposit) + ' in · $' + Math.round(x.e.perHour) + '/h · rank ' + x.r.rank + '</small></span></a>';
    }).join('') || '<span class="dim">No row shown beats the T-bill at these settings: raise the drop share.</span>') +
      '<span class="exp"><button type="button" data-export="csv">CSV</button><button type="button" data-export="json">JSON</button></span>';
  }
  function drawBoardTable() {
    var list = filterRows(), counts = { FARM: 0, MARGINAL: 0, SKIP: 0 };
    list.forEach(function (x) { counts[x.e.verdict]++; });
    $('best').innerHTML = bestFarms(list.slice());
    shown = sortRows(list, COLUMNS, state.sort, state.dir);
    $('thead').innerHTML = headRow(COLUMNS);
    $('tbody').innerHTML = list.map(boardRow).join('') || '<tr><td colspan="11" class="empty">No protocol matches these filters. Clear one, or press Reset.</td></tr>';
    $('vf').innerHTML = [['', 'All ' + list.length], ['FARM', '▲ FARM ' + counts.FARM], ['MARGINAL', '◆ MARGINAL ' + counts.MARGINAL], ['SKIP', '✕ SKIP ' + counts.SKIP]].map(function (v) {
      return '<button type="button" data-v="' + v[0] + '" aria-pressed="' + (state.v === v[0]) + '">' + v[1] + '</button>';
    }).join('');
  }
  /** Download the rows now shown, in the order shown, as CSV or JSON. */
  function exportRows(kind) {
    var rows = shown.map(function (x) {
      var r = x.r, f = r.f;
      return { rank: r.rank, slug: r.slug, name: r.name, tier: r.tier, category: r.category, tvl_usd: r.tvl_usd, change_7d: r.change_7d, years_listed: r.years_listed, size_factor: round(f.size, 1e4), category_factor: round(f.category, 1e4),
        growth_factor: round(f.growth, 1e4), age_factor: round(f.age, 1e4), peer_odds: f.peer, implied_value_usd: r.implied_value_usd, deposit_usd: x.e.deposit, edge_usd: round(x.e.edge, 100), net_per_hour_usd: round(x.e.perHour, 100), verdict: x.e.verdict };
    });
    var keys = Object.keys(rows[0] || {});
    var text = kind === 'json' ? JSON.stringify(rows, null, 1) : [keys.join(',')].concat(rows.map(function (o) { return keys.map(function (k) { return /[",\n]/.test(String(o[k])) ? '"' + String(o[k]).replace(/"/g, '""') + '"' : o[k] === null ? '' : o[k]; }).join(','); })).join('\n');
    var a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([text], { type: kind === 'csv' ? 'text/csv' : 'application/json' }));
    a.download = 'token-radar-' + R.as_of + '.' + kind;
    a.click();
  }
  function priceControls() {
    var sizes = [['pool', 'Sized to the pool: ' + usd(F.deposit_base_usd) + ' × √(TVL/' + usd(F.deposit_base_tvl) + ')']].concat(F.deposit_options.map(function (d) { return [d, usd(d) + ' flat']; }));
    return '<div class="price"><label>Deposit<select id="f-d">' + options(sizes, state.d) + '</select></label>' +
      '<label>Drop, % of cap<input id="f-s" type="number" min="0" max="100" step="1" value="' + esc(state.s) + '"></label>' +
      '<label>Weeks held<input id="f-w" type="number" min="4" max="156" step="1" value="' + esc(state.w) + '"></label></div>';
  }
  /** The defaults a verdict rests on, stated where the verdicts are read. */
  function defaultsLine() {
    return '<p class="defaults"><b>Verdict defaults:</b> deposit sized to the pool · drop of ' + pct(F.drop_share) + ' of the implied cap (' + pct(F.drop_of_supply) + ' of supply at a ' + pct(F.float_share) + ' float) · ' + F.hold_weeks + ' weeks · against a ' + pct(F.tbill_rate) + ' T-bill · <b>FARM</b>: edge pays $' + F.hourly_bar_usd + ' a hands-on hour · <b>MARGINAL</b>: only beats the T-bill · <b>SKIP</b>: does not.</p>';
  }
  function renderBoard() {
    main.innerHTML = '<div class="best" id="best"></div><form class="bar" id="filters" onsubmit="return false">' +
      '<label>Search<input id="f-q" type="search" placeholder="name, category, chain" value="' + esc(state.q) + '"></label>' +
      '<label>Category<select id="f-cat">' + options(tally(function (r) { return [r.category]; }), state.cat, 'All categories') + '</select></label>' +
      '<label>Chain<select id="f-chain">' + options(tally(function (r) { return r.chains; }), state.chain, 'All chains') + '</select></label>' +
      '<label>Tier<select id="f-tier">' + options(Object.keys(TIER).map(function (k) { return [k, TIER[k]]; }), state.tier, 'All tiers') + '</select></label>' +
      '<label>Verdict<span class="vf" id="vf"></span></label>' + priceControls() +
      '<button type="button" id="reset">Reset</button></form>' + defaultsLine() +
      '<div class="board"><table><thead id="thead"></thead><tbody id="tbody"></tbody></table></div>';
    drawBoardTable();
  }

  // ---------- detail ----------
  function flowRow(label, how, f, running, top, cls) {
    return '<tr class="' + (cls || '') + '"><td><b>' + label + '</b></td><td class="w dim">' + how + '</td>' + td(f === null ? '' : times(f)) + td(usd(running)) + '<td><span class="track"><i style="width:' + clamp((100 * running) / top, 1, 100).toFixed(1) + '%"></i></span></td></tr>';
  }
  function rangeBar(r) {
    var g = r.range, lo = Math.log(g.p10) - 0.3, hi = Math.log(g.p90) + 0.3;
    function at(v) { return ((100 * (Math.log(v) - lo)) / (hi - lo)).toFixed(1); }
    function tick(v, name, up) { return '<span class="' + (up ? 'up' : '') + '" style="left:' + at(v) + '%">' + name + ' ' + usd(v) + '</span>'; }
    return '<div class="range"><div class="ax"></div><div class="o" style="left:' + at(g.p10) + '%;width:' + (at(g.p90) - at(g.p10)) + '%"></div><div class="in" style="left:' + at(g.p25) + '%;width:' + (at(g.p75) - at(g.p25)) + '%"></div><div class="m" style="left:' + at(r.implied_value_usd) + '%"></div>' +
      tick(g.p10, 'P10', 1) + tick(g.p25, 'P25') + tick(g.p75, 'P75') + tick(g.p90, 'P90', 1) + '</div>';
  }
  /** Re-run impliedValue() with one snapshot figure changed at a time: which of the three moves this value, and how far. */
  function whatMoves(r) {
    var g = r.change_7d === null ? 0 : r.change_7d;
    return [['TVL doubles', r.tvl_usd * 2, g, r.years_listed], ['TVL halves', r.tvl_usd / 2, g, r.years_listed], ['7-day change 10 points higher', r.tvl_usd, g + 10, r.years_listed],
      ['7-day change 10 points lower', r.tvl_usd, g - 10, r.years_listed], ['One more year with no token', r.tvl_usd, g, r.years_listed + 1]].map(function (c) {
      var f = factorsOf(c[1], c[2], c[3], r.category, r.peer), move = f.value / r.implied_value_usd - 1;
      return '<tr><td>' + c[0] + '</td>' + td(times(f.size)) + td(times(f.growth)) + td(times(f.age)) + td(pct(f.peer)) + td('<b>' + usd(f.value) + '</b>') + td('<span class="' + (move < 0 ? 'neg' : 'pos') + '">' + (move > 0 ? '+' : '') + pct(move) + '</span>') + '</tr>';
    }).join('');
  }
  /** Edge over the T-bill for four deposits by four drop shares, coloured by verdict. */
  function depositGrid(r) {
    var shares = [10, 20, 30, 50], d0 = depositFor(r);
    return '<table class="grid"><thead><tr><th>Deposit ╲ drop, % of cap</th>' + shares.map(function (s) { return '<th>' + s + '%</th>'; }).join('') + '</tr></thead><tbody>' + [0.5, 1, 2, 4].map(function (k) {
      var d = Math.round((d0 * k) / 100) * 100;
      return '<tr><th>' + usd(d) + (k === 1 ? ' · plan' : '') + '</th>' + shares.map(function (s) { var e = farmEconomics(r, d, s / 100, weeks()); return td((e.edge > 0 ? '+' : '') + usd(e.edge), 'c-' + e.verdict); }).join('') + '</tr>';
    }).join('') + '</tbody></table>';
  }
  /** The same farm held for five horizons. */
  function weeksGrid(r) {
    return '<table class="grid"><thead><tr><th>Weeks held</th><th>Drop</th><th>Fees</th><th>T-bill</th><th>Edge</th><th>Net/h</th><th></th></tr></thead><tbody>' + [8, 13, 26, 39, 52].map(function (w) {
      var e = farmEconomics(r, depositFor(r), dropShare(), w);
      return '<tr><th>' + w + '</th>' + td(usd(e.drop)) + td(usd(e.fees)) + td(usd(e.tbill)) + td((e.edge > 0 ? '+' : '') + usd(e.edge), 'c-' + e.verdict) + td(usd(e.perHour)) + '<td>' + pill(e.verdict) + '</td></tr>';
    }).join('') + '</tbody></table>';
  }
  function farmCard(r) {
    var e = economicsNow(r), w = weeks(), visits = Math.floor(w / r.every_weeks);
    function line(k, v, cls) { return '<dt class="' + (cls || '') + '">' + k + '</dt><dd class="' + (cls || '') + '">' + v + '</dd>'; }
    return '<div class="two"><div><div class="verdict">' + pill(e.verdict) + '<span>' + (e.verdict === 'FARM' ? 'The edge pays $' + F.hourly_bar_usd + ' a hands-on hour or more.' : e.verdict === 'MARGINAL' ? 'Beats the T-bill, under $' + F.hourly_bar_usd + ' an hour.' : 'The drop does not cover fees plus a T-bill.') + '</span></div>' +
      priceControls() + '<dl class="kv">' +
      line('Deposit, ' + (state.d === 'pool' ? 'sized to the pool' : 'flat'), usd(e.deposit)) +
      line('Share of TVL (TVL moved ' + (e.drift < 0 ? '−' : '+') + pct(Math.abs(e.drift), 1) + ' this week)', (e.share * 100).toPrecision(3) + '%') +
      line('Drop = ' + usd(r.implied_value_usd) + ' × ' + pct(dropShare()) + ' × share × ' + pct(e.credit) + ' time credit', usd(e.drop)) +
      line('Fees = $' + r.once_usd.toFixed(2) + ' once + ' + visits + ' × $' + r.visit_usd.toFixed(2) + ' + ' + Math.round(r.bps_once + r.bps_week * w) + ' bps', '−' + usd(e.fees)) +
      line('T-bill instead: ' + pct(F.tbill_rate) + ' × ' + w + '/52 weeks', '−' + usd(e.tbill)) +
      line('Edge over the T-bill', signedUsd(e.edge), 'sum') +
      line('Hands-on: ' + r.once_min + ' min once + ' + w + ' × ' + F.watch_min + ' + ' + visits + ' × ' + r.visit_min + ' min', e.hours.toFixed(1) + ' h') +
      line('Net per hour (FARM needs edge ≥ ' + usd(F.hourly_bar_usd * e.hours) + ')', usd(e.perHour) + '/h') + '</dl>' +
      '<p class="pays"><b>When it pays.</b> ' + whenItPays(r, e) + '</p>' +
      '<p class="note">Mine, not the snapshot’s: deposit size, drop share, pro-rata split, time credit, T-bill rate, fees and minutes. Yield inside the protocol counts as zero.</p></div>' +
      '<div>' + depositGrid(r) + weeksGrid(r) + '</div></div>';
  }
  /** Plan steps as rows: number, the day or week it falls on, what to do, its cost and its time. */
  function stepRows(steps, from) {
    return '<table class="mini"><tbody>' + steps.map(function (s, i) {
      var text = s.text.slice(s.when.length + 3).replace(/ Cost: about \$[\d.]+\. Time: [^.]+\.$/, ''), cut = text.indexOf(': ');
      return '<tr><td class="n dim">' + (from + i) + '</td><td class="wh">' + esc(s.when) + '</td><td class="w"><b>' + esc(text.slice(0, cut)) + '.</b> ' + esc(text.slice(cut + 2)) + '</td><td class="n"><b>$' + s.cost_usd.toFixed(2) + '</b><br><span class="dim">' + esc(s.time.replace(/ over .*/, '')) + '</span></td></tr>';
    }).join('') + '</tbody></table>';
  }
  function renderDetail(slug) {
    var r = R.rows.filter(function (x) { return x.slug === slug; })[0];
    if (!r) { main.innerHTML = '<p class="empty">No ranked protocol has the slug “' + esc(slug) + '”. <a href="#board">Back to the board</a></p>'; return; }
    var prev = R.rows[r.rank - 2], next = R.rows[r.rank], f = r.f, v = r.tvl_usd, top, half = Math.ceil(r.steps.length / 2);
    var steps = [['TVL', 'in the snapshot', null], ['× base multiple', 'cap/TVL of a priced peer at ' + usd(M.reference_tvl_usd), Math.exp(M.base)],
      ['× size factor', 'exp(' + M.size_slope.toFixed(3) + ' × ln(TVL / ' + usd(M.reference_tvl_usd) + '))', f.size], ['× category factor', esc(r.category) + ', ridge-shrunk', f.category],
      ['× growth factor', 'exp(' + M.growth_weight.toFixed(3) + ' × 7-day change / 10 points), change ' + (r.change_7d === null ? 'not reported' : r.change_7d.toFixed(1) + '%'), f.growth],
      ['× age factor', years(r) + ' years with no token: fitted ' + times(f.ageFit) + ' × odds lift ' + pct(f.odds) + ' / ' + pct(f.peer), f.age],
      ['× peer odds', 'peers of its category and size that record a token', f.peer]];
    top = Math.max(v, v * Math.exp(M.base) * f.size * f.category * f.growth * f.age);
    main.innerHTML = '<div class="crumb"><a href="#board' + hashTail() + '">← Board</a><h2>' + esc(r.name) + '</h2><span class="pill t-' + r.tier + '">' + TIER[r.tier] + '</span><span class="dim">' + esc(r.category) + ' · ' + esc(r.chains.slice(0, 4).join(', ')) + (r.chains.length > 4 ? ' +' + (r.chains.length - 4) : '') + '</span>' +
      '<div class="facts"><div><span>Rank</span><b>#' + r.rank + ' of ' + R.rows.length + '</b></div><div><span>Rank range</span><b>' + r.rank_lo + '–' + r.rank_hi + '</b></div><div><span>Implied value</span><b>' + usd(r.implied_value_usd) + '</b></div><div><span>TVL</span><b>' + usd(r.tvl_usd) + '</b></div><div><span>7-day TVL</span><b>' + change(r.change_7d) + '</b></div><div><span>No token for</span><b>' + years(r) + ' yrs</b></div></div>' +
      '<span class="nav">' + (prev ? '<a title="' + esc(prev.name) + '" href="#p/' + esc(prev.slug) + hashTail() + '">← #' + prev.rank + '</a>' : '') + (next ? '<a title="' + esc(next.name) + '" href="#p/' + esc(next.slug) + hashTail() + '">#' + next.rank + ' →</a>' : '') + '</span></div>' +
      '<div class="detail"><div class="card"><h2>The value, factor by factor</h2><table class="mini flow"><thead><tr><th>Factor</th><th>From</th><th class="n">×</th><th class="n">Running</th><th></th></tr></thead><tbody>' +
      steps.map(function (s) { if (s[2] !== null) v *= s[2]; return flowRow(s[0], s[1], s[2], v, top); }).join('') +
      flowRow('= Implied value', 'the page’s impliedValue() gives ' + usd(impliedValue(r.tvl_usd, r.change_7d, r.years_listed, r.category, r.peer)), null, r.implied_value_usd, top, 'tot') + '</tbody></table>' +
      '<h2 class="gap">Range from held-out errors (log scale) · rank ' + r.rank_lo + '–' + r.rank_hi + ' over ' + M.bootstrap.refits + ' bootstrap refits</h2>' + rangeBar(r) + '</div>' +
      '<div class="card"><h2>What moves the value: impliedValue() re-run with one figure changed</h2><table class="mini"><thead><tr><th>If</th><th class="n">Size</th><th class="n">Growth</th><th class="n">Age</th><th class="n">Odds</th><th class="n">Value</th><th class="n">Move</th></tr></thead><tbody>' +
      '<tr class="tot"><td>As in the snapshot</td>' + td(times(f.size)) + td(times(f.growth)) + td(times(f.age)) + td(pct(f.peer)) + td(usd(r.implied_value_usd)) + td('') + '</tr>' + whatMoves(r) + '</tbody></table>' +
      '<p class="note">Launch odds with age: ' + pct(f.odds, 1) + ' (' + r.odds_peers_with_token + ' of ' + r.odds_peers + ' weighted peers record a token), against ' + pct(f.peer, 1) + ' before age. The peers’ record on the snapshot day, not a forecast.</p>' +
      '<p class="note"><b>Nearest priced peers, real cap/TVL:</b> ' + r.peers.slice(0, 4).map(function (i) { var p = R.priced[i]; return esc(p.name) + ' (' + usd(p.tvl_usd) + ' TVL) ' + times(p.real_multiple); }).join(' · ') + '.</p></div></div>' +
      '<div class="card farm"><h2>Farm verdict, its arithmetic, and how it changes with deposit, drop share and weeks held</h2><div id="farm">' + farmCard(r) + '</div></div>' +
      '<div class="card"><h2>Dated farm plan: ' + esc(r.play) + ' · ' + r.steps.length + ' steps, each with its day, cost and time · main risk: ' + esc(r.risk) + ' · typical fee on ' + esc(r.chains[0] || 'its chain') + ' $' + r.tx_usd.toFixed(2) + ' a transaction · written for ' + usd(r.deposit_usd) + ' over ' + F.hold_weeks + ' weeks</h2>' +
      '<div class="steps">' + stepRows(r.steps.slice(0, half), 1) + stepRows(r.steps.slice(half), half + 1) + '</div></div>';
  }

  // ---------- second tab: the model's tests, and the protocols whose token already trades ----------
  function testRow(label, a0, a1, b0, b1, word, places) {
    return '<tr><td>' + esc(label) + '</td>' + td(a0.toFixed(places) + ' → ' + a1.toFixed(places)) + td(b0.toFixed(places) + ' → ' + b1.toFixed(places)) + '<td class="' + (word === 'not kept' ? 'not' : 'kept') + '">' + word + '</td></tr>';
  }
  /** Held-out miss of the multiple, term by term: leave-one-out and walk-forward by listing date. */
  function multipleTests() {
    var t = M.named_trial;
    return '<tr><th>Multiple: term in ln(cap/TVL)</th><th class="n">Leave-one-out miss</th><th class="n">Walk-forward miss</th><th></th></tr>' +
      '<tr><td>Base multiple only</td>' + td(M.loo_base.toFixed(3)) + td(M.wf_base.toFixed(3)) + '<td class="not">start</td></tr>' +
      M.trials.map(function (x) { return testRow(x.label + (x.lambda ? ' λ=' + x.lambda : ''), x.loo_before, x.loo_after, x.wf_before, x.wf_after, x.kept ? 'kept' : 'not kept', 3); }).join('') +
      testRow('7-day growth + years with no token, ridge λ=' + M.named_lambda, t.loo_before, t.loo_after, t.wf_before, t.wf_after, 'in, shrunk', 3);
  }
  /** Held-out Brier score of the odds, peer weight by peer weight: leave-one-out and five folds. */
  function oddsTests() {
    return '<tr><th>Odds: peers weighted by</th><th class="n">Leave-one-out Brier</th><th class="n">5-fold Brier</th><th></th></tr>' +
      '<tr><td>Base rate ' + pct(O.base_rate, 1) + ' only</td>' + td(O.base_loo.toFixed(4)) + td(O.base_fold.toFixed(4)) + '<td class="not">start</td></tr>' +
      O.trials.map(function (x) { return testRow(x.label, x.loo_before, x.loo_after, x.fold_before, x.fold_after, x.kept ? 'kept' : 'not kept', 4); }).join('');
  }
  function weightRow(label, effect, weight, se) { return '<tr><td>' + label + '</td><td>' + effect + '</td>' + td(weight.toFixed(3) + ' ± ' + se.toFixed(3)) + '</tr>'; }
  var PRICED_COLUMNS = [
    ['name', 'Protocol', 'Name', function (p) { return p.name.toLowerCase(); }],
    ['pcat', 'Category', 'Category', function (p) { return p.category; }],
    ['tvl', 'TVL', 'TVL', function (p) { return p.tvl_usd; }],
    ['cap', 'Real market cap', 'Market cap in the snapshot', function (p) { return p.mcap_usd; }],
    ['real', 'Real cap/TVL', 'What the market pays', function (p) { return p.real_multiple; }],
    ['est', 'Held-out estimate', 'Fitted without this protocol', function (p) { return p.held_out_multiple; }],
    ['miss', 'Real / estimate', 'Above 1: the market pays more than the model said', function (p) { return p.miss; }],
    ['in', 'Inside range', 'Whether the real cap sits in the stated range', function (p) { return (p.in_p25_p75 ? 2 : 0) + (p.in_p10_p90 ? 1 : 0); }]
  ];
  TEXT_COLUMNS.pcat = 1;
  function renderPriced() {
    if (!PRICED_COLUMNS.some(function (c) { return c[0] === state.sort; })) { state.sort = 'cap'; state.dir = 'desc'; }
    var list = sortRows(R.priced.slice(), PRICED_COLUMNS, state.sort, state.dir), B = M.bootstrap;
    var effects = M.category_effects.slice().sort(function (a, b) { return b.effect - a.effect; });
    main.innerHTML = '<div class="two"><div class="card"><h2>Fitted weights, with bootstrap standard errors (' + B.refits + ' seeded refits)</h2><table class="mini"><tr><th>Factor ← snapshot figure</th><th>Effect</th><th class="n">Weight ± s.e.</th></tr>' +
      weightRow('<b>Size</b> ← TVL', times(sizeFactor(2 * M.reference_tvl_usd)) + ' per doubling', M.size_slope, B.size_se) +
      weightRow('<b>Growth</b> ← 7-day change', times(growthFactor(10)) + ' per +10 points', M.growth_weight, B.growth_se) +
      weightRow('<b>Age</b> ← years with no token', times(Math.exp(M.age_weight)) + ' a year, ' + ageSpan() + ' with the odds lift', M.age_weight, B.age_se) +
      weightRow('Base at ' + usd(M.reference_tvl_usd) + ' TVL', times(M.base_multiple) + ' cap/TVL', M.base, B.base_se) + '</table>' +
      '<h2 class="gap">Held-out tests</h2><table class="mini">' + multipleTests() + oddsTests() + '</table>' +
      '<p class="note">Size and category are kept on held-out evidence. Growth and years are in every fit by design, shrunk by a ridge penalty picked on held-out data: they cost ' + (M.named_trial.loo_after - M.named_trial.loo_before).toFixed(3) + ' of miss. Fresh TVL is not yet in a cap, so growth lowers the multiple.</p></div>' +
      '<div class="card"><h2>The model against reality: ' + R.priced.length + ' protocols whose token already trades</h2><div class="exp">' +
      scatter(R.priced.map(function (p) { return [p.held_out_multiple, p.real_multiple, p.in_p25_p75 ? '#2152cc' : p.in_p10_p90 ? '#7f9df0' : '#b93221', p.name + ': real ' + times(p.real_multiple) + ', estimate ' + times(p.held_out_multiple)]; }),
        300, 200, [0.002, 60], [0.002, 60], [0.01, 0.1, 1, 10], [0.01, 0.1, 1, 10], function (t) { return t + '×'; }, 'held-out estimate', 'real cap/TVL', 1) +
      '</div><p class="note">Each priced protocol against a model fitted without it; red is outside P10–P90. Typical miss ' + times(Math.exp(M.loo_miss)) + ' leave-one-out, ' + times(Math.exp(M.wf_miss)) + ' walk-forward on ' + M.wf_tested + ' newer listings. Real caps inside P25–P75: ' + pct(M.coverage.inner) + ', P10–P90: ' + pct(M.coverage.outer) + '.</p>' +
      '<p class="note">Category factors after ridge shrinkage (λ=' + M.lambda + ') run from ' + effects.slice(-1).concat(effects[0]).map(function (c) { return esc(c.category) + ' ' + times(Math.exp(c.effect)) + ' ± ' + c.se.toFixed(2) + ' ln'; }).join(' to ') + '.</p></div></div>' +
      '<div class="board"><table><thead>' + headRow(PRICED_COLUMNS) + '</thead><tbody>' + list.map(function (p) {
        return '<tr><td class="name"><b>' + esc(p.name) + '</b></td><td>' + esc(p.category) + '</td>' + td(usd(p.tvl_usd)) + td(usd(p.mcap_usd)) + td('<b>' + times(p.real_multiple) + '</b>') + td(times(p.held_out_multiple)) + td(times(p.miss), p.in_p10_p90 ? '' : 'neg') + td(p.in_p25_p75 ? 'P25–P75' : p.in_p10_p90 ? 'P10–P90' : '<span class="neg">outside</span>') + '</tr>';
      }).join('') + '</tbody></table></div>';
  }

  // ---------- routing: the URL hash holds the view and every control ----------
  function hashTail() {
    var parts = Object.keys(DEFAULTS).filter(function (k) { return state[k] !== DEFAULTS[k] && k !== 'open'; }).map(function (k) { return k + '=' + encodeURIComponent(state[k]); });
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
    history.replaceState(null, '', '#' + (route.view === 'detail' ? 'p/' + route.slug : route.view) + hashTail() + (state.open ? (hashTail() ? '&' : '?') + 'open=' + state.open : ''));
  }
  function render() {
    readHash();
    $('tabs').innerHTML = [['board', 'Pre-token board', R.rows.length], ['priced', 'Model tests · token already trades', R.priced.length]].map(function (t) {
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
    $('farm').innerHTML = farmCard(R.rows.filter(function (x) { return x.slug === route.slug; })[0]);
    $(id).focus();
  });
  main.addEventListener('click', function (ev) {
    var button = ev.target.closest('button'), key;
    if (!button) return;
    if (button.id === 'reset') { location.hash = '#board'; return; }
    if (button.hasAttribute('data-export')) { exportRows(button.getAttribute('data-export')); return; }
    if (button.hasAttribute('data-open')) { key = button.getAttribute('data-open'); state.open = state.open === key ? '' : key; }
    else if (button.hasAttribute('data-v')) {
      state.v = button.getAttribute('data-v');
      if (state.v === 'FARM' && state.sort === 'rank') { state.sort = 'hr'; state.dir = 'desc'; }
    } else if ((key = button.getAttribute('data-sort'))) {
      state.dir = state.sort === key ? (state.dir === 'asc' ? 'desc' : 'asc') : (TEXT_COLUMNS[key] || key === 'rank' ? 'asc' : 'desc');
      state.sort = key;
    } else return;
    writeHash();
    if (route.view === 'board') drawBoardTable(); else renderPriced();
  });
  window.addEventListener('hashchange', render);

  $('asof').textContent = 'DefiLlama snapshot ' + R.as_of + ' · ' + R.protocols + ' protocols · model ' + R.version;
  $('foot').textContent = 'Implied values are this model’s own claim from one frozen snapshot, not advice. A protocol here “records no token” in DefiLlama’s data; it may still have one. Source: ' + R.source + '.';
  render();
})();
