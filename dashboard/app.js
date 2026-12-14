(function () {
  'use strict';
  const data = window.RADAR;
  if (!data || !Array.isArray(data.rows)) {
    document.getElementById('rows').innerHTML = '<tr><td colspan="8">Radar data is unavailable.</td></tr>';
    return;
  }

  const byId = (id) => document.getElementById(id);
  const elements = {
    search: byId('search'),
    category: byId('category'),
    chain: byId('chain'),
    risk: byId('risk'),
    watch: byId('watch-only'),
    sort: byId('sort'),
    rows: byId('rows'),
    empty: byId('empty-state'),
    modal: byId('modal-backdrop'),
    detail: byId('detail-content'),
  };
  const caveat = 'DefiLlama records no token; this is not proof no token exists.';
  const money = (value) => {
    if (value >= 1e9) return '$' + (value / 1e9).toFixed(value >= 10e9 ? 1 : 2) + 'B';
    if (value >= 1e6) return '$' + (value / 1e6).toFixed(value >= 100e6 ? 0 : 1) + 'M';
    return '$' + Math.round(value).toLocaleString('en-US');
  };
  const number = (value) => Math.round(value).toLocaleString('en-US');
  const pct = (value) => value === null ? '—' : (value > 0 ? '+' : '') + value.toFixed(1) + '%';
  const escapeHtml = (value) => String(value ?? '').replace(/[&<>"']/g, (char) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  })[char]);
  const isWatchRisk = (row) => row.risk_flags.some((flag) => flag !== caveat);
  const normalizedCategory = (row) => row.category || 'Uncategorized';
  const categories = [...new Set(data.rows.map(normalizedCategory))].sort((a, b) => a.localeCompare(b));
  const chains = [...new Set(data.rows.flatMap((row) => row.chains))].sort((a, b) => a.localeCompare(b));

  byId('snapshot-date').textContent = data.as_of;
  byId('snapshot-date-foot').textContent = data.as_of;
  byId('footer-date').textContent = data.as_of;
  byId('count-scanned').textContent = number(data.protocols_scanned);
  byId('count-watch').textContent = number(data.watchlist_size);
  byId('count-board').textContent = number(data.board_size);
  byId('count-live').textContent = number(data.live_size);
  categories.forEach((category) => elements.category.add(new Option(category, category)));
  chains.forEach((chain) => elements.chain.add(new Option(chain, chain)));

  function renderLive() {
    byId('live-rows').innerHTML = data.live.map((row) => {
      const ratio = row.tvl_usd > 0 ? (row.mcap_usd / row.tvl_usd).toFixed(2) + '×' : '—';
      return `<tr><td>${escapeHtml(row.name)}</td><td>${escapeHtml(row.category || 'Uncategorized')}</td><td>${money(row.tvl_usd)}</td><td>${money(row.mcap_usd)}</td><td>${ratio}</td></tr>`;
    }).join('');
  }

  function filteredRows() {
    const query = elements.search.value.trim().toLocaleLowerCase();
    const category = elements.category.value;
    const chain = elements.chain.value;
    const risk = elements.risk.value;
    const filtered = data.rows.filter((row) => {
      if (query && ![row.name, row.slug, normalizedCategory(row), ...row.chains].join(' ').toLocaleLowerCase().includes(query)) return false;
      if (category && normalizedCategory(row) !== category) return false;
      if (chain && !row.chains.includes(chain)) return false;
      if (risk === 'watch' && !isWatchRisk(row)) return false;
      if (risk === 'lower' && isWatchRisk(row)) return false;
      if (elements.watch.checked && !row.watchlist) return false;
      return true;
    });
    const sorters = {
      rank: (a, b) => a.rank - b.rank,
      value: (a, b) => b.implied_value_usd - a.implied_value_usd || a.rank - b.rank,
      tvl: (a, b) => b.tvl_usd - a.tvl_usd || a.rank - b.rank,
      growth: (a, b) => (b.change_7d ?? -Infinity) - (a.change_7d ?? -Infinity) || a.rank - b.rank,
      confidence: (a, b) => b.confidence - a.confidence || a.rank - b.rank,
    };
    return filtered.sort(sorters[elements.sort.value] || sorters.rank);
  }

  function renderRows() {
    const rows = filteredRows();
    byId('visible-count').textContent = `${rows.length} of ${data.board_size}`;
    elements.empty.hidden = rows.length > 0;
    elements.rows.innerHTML = rows.map((row) => {
      const changeClass = row.change_7d === null ? 'neutral' : row.change_7d < 0 ? 'negative' : 'positive';
      const nonCaveatRisks = row.risk_flags.filter((flag) => flag !== caveat).length;
      const chainText = row.chains.length ? row.chains.join(', ') : 'Not specified';
      return `<tr tabindex="0" role="button" data-slug="${escapeHtml(row.slug)}" aria-label="Open ${escapeHtml(row.name)} detail">
        <td class="rank-cell"><span class="rank-num">#${row.rank}</span></td>
        <td class="protocol-cell"><span class="protocol-name">${escapeHtml(row.name)}${row.watchlist ? '<span class="watch-badge">WATCHLIST</span>' : ''}</span><span class="protocol-meta">${escapeHtml(normalizedCategory(row))} <span class="chain-cell">· ${escapeHtml(chainText)}</span></span></td>
        <td>${money(row.tvl_usd)}</td><td class="${changeClass}">${pct(row.change_7d)}</td>
        <td class="value-cell">${money(row.implied_value_usd)}</td><td class="ratio-cell">${row.implied_to_tvl.toFixed(2)}×</td>
        <td class="confidence-cell"><span class="confidence-top"><span>${row.confidence}</span><small>/ 100</small></span><span class="confidence-track"><span class="confidence-fill" style="width:${row.confidence}%"></span></span></td>
        <td class="risk-count">${nonCaveatRisks} ${nonCaveatRisks === 1 ? 'flag' : 'flags'}</td>
      </tr>`;
    }).join('');
  }

  function factor(label, value, max, display) {
    const width = Math.max(2, Math.min(100, value / max * 100));
    return `<div class="factor"><span>${label}</span><span class="factor-track"><span style="width:${width}%"></span></span><span class="factor-value">${display}</span></div>`;
  }

  function openDetail(slug, updateUrl) {
    const row = data.rows.find((item) => item.slug === slug);
    if (!row) return;
    const flags = row.risk_flags.map((flag) => `<li class="${flag === caveat ? 'caveat' : ''}">${escapeHtml(flag)}</li>`).join('');
    const components = Object.entries(row.confidence_components).map(([key, score]) =>
      `<span class="component"><span>${escapeHtml(key.replaceAll('_', ' '))}</span><b>${score}</b></span>`).join('');
    const multipliers = row.multipliers;
    const steps = row.farm_steps.map((step) => `<li>${escapeHtml(step)}</li>`).join('');
    elements.detail.innerHTML = `
      <span class="detail-rank">RANK ${String(row.rank).padStart(3, '0')} / ${data.board_size}</span>
      <div class="detail-title-row"><h2 id="detail-title">${escapeHtml(row.name)}</h2>${row.watchlist ? '<span class="watch-badge">WATCHLIST</span>' : ''}</div>
      <p class="detail-category">${escapeHtml(normalizedCategory(row))} · ${escapeHtml(row.chains.join(', ') || 'Chains not recorded')}</p>
      <div class="detail-headline">
        <div class="detail-number"><span>IMPLIED VALUE</span><strong>${money(row.implied_value_usd)}</strong></div>
        <div class="detail-number secondary"><span>TVL · ${pct(row.change_7d)} 7D</span><strong>${money(row.tvl_usd)}</strong></div>
      </div>
      <section class="detail-section"><h3>Value breakdown</h3>
        <div class="evidence-line"><span>Comparable multiple <b>${row.comparable_multiple.toFixed(3)}×</b></span><span>Sample size <b>n = ${row.comparable_sample_size}</b></span><span>Implied / TVL <b>${row.implied_to_tvl.toFixed(3)}×</b></span></div>
        ${factor('Category comparable', row.comparable_multiple, 1.25, row.comparable_multiple.toFixed(3) + '×')}
        ${factor('Category haircut', multipliers.category_haircut, 1, multipliers.category_haircut.toFixed(2) + '×')}
        ${factor('7-day growth', multipliers.growth, 1.35, multipliers.growth.toFixed(2) + '×')}
        ${factor('Protocol age', multipliers.age, 1.1, multipliers.age.toFixed(2) + '×')}
        ${factor('Chain breadth', multipliers.breadth, 1.12, multipliers.breadth.toFixed(2) + '×')}
        ${factor('Risk adjustment', multipliers.risk, 1, multipliers.risk.toFixed(2) + '×')}
        <p class="formula-note">Rounded TVL × comparable × haircut × growth × age × breadth × risk. Age is measured to ${data.as_of}; missing growth and age use the stated model defaults.</p>
      </section>
      <section class="detail-section"><h3>Confidence · ${row.confidence}/100</h3><div class="confidence-detail"><div class="confidence-detail-top"><span>Evidence strength, not token certainty</span><strong>${row.confidence}</strong></div><div class="confidence-components">${components}</div></div></section>
      <section class="detail-section"><h3>Risk notes</h3><ul class="risk-list">${flags}</ul></section>
      <section class="detail-section"><h3>Activity plan <span class="detail-category">· costs and cadence are estimates</span></h3><ol class="farm-list">${steps}</ol>
        <div class="detail-safety">No step implies a token, points, or profit. Confirm all actions independently; onchain activity can lose funds.</div>
      </section>`;
    elements.modal.hidden = false;
    document.body.classList.add('modal-open');
    byId('close-detail').focus();
    if (updateUrl) {
      const params = new URLSearchParams(location.search);
      params.set('detail', slug);
      history.replaceState(null, '', `${location.pathname}?${params.toString()}${location.hash}`);
    }
  }

  function closeDetail(updateUrl) {
    elements.modal.hidden = true;
    document.body.classList.remove('modal-open');
    if (updateUrl) {
      const params = new URLSearchParams(location.search);
      params.delete('detail');
      const query = params.toString();
      history.replaceState(null, '', `${location.pathname}${query ? '?' + query : ''}${location.hash}`);
    }
  }

  [elements.search, elements.category, elements.chain, elements.risk, elements.watch, elements.sort]
    .forEach((control) => control.addEventListener(control === elements.search ? 'input' : 'change', renderRows));
  elements.rows.addEventListener('click', (event) => {
    const row = event.target.closest('tr[data-slug]');
    if (row) openDetail(row.dataset.slug, true);
  });
  elements.rows.addEventListener('keydown', (event) => {
    if (event.key === 'Enter' || event.key === ' ') {
      const row = event.target.closest('tr[data-slug]');
      if (row) { event.preventDefault(); openDetail(row.dataset.slug, true); }
    }
  });
  byId('close-detail').addEventListener('click', () => closeDetail(true));
  elements.modal.addEventListener('click', (event) => {
    if (event.target === elements.modal) closeDetail(true);
  });
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && !elements.modal.hidden) closeDetail(true);
  });
  renderLive();

  const params = new URLSearchParams(location.search);
  const requestedCategory = params.get('category');
  if (requestedCategory && categories.includes(requestedCategory)) elements.category.value = requestedCategory;
  if (params.get('risk') === 'watch') elements.risk.value = 'watch';
  renderRows();
  if (params.has('detail')) openDetail(params.get('detail'), false);
}());
