(() => {
  'use strict';

  const CATEGORY_META = {
    local_gvm: { label: '遠見雜誌（高雄）', color: '#059669' },
    local_tvbs: { label: 'TVBS 民調（高雄）', color: '#2563eb' },
    local_other: { label: '其他在地民調（美麗島／聯合／匯流／菱／鏡／ET／智庫／震／年代／山水）', color: '#0891b2' },
    national: { label: '全國政治人物聲望／好感度', color: '#d97706' },
  };

  let pageData = null;
  let activeFilter = 'ALL';
  let sortState = { key: 'date', dir: 'desc' };
  let trendChartInstance = null;
  let annualChartInstance = null;

  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  }[c]));

  function getFilteredPolls() {
    if (activeFilter === 'ALL') return pageData.polls;
    if (activeFilter === 'LOCAL') return pageData.polls.filter((p) => p.category !== 'national');
    return pageData.polls.filter((p) => p.category === activeFilter);
  }

  function renderTrendChart() {
    const ctx = document.getElementById('ccmTrendChart').getContext('2d');
    if (trendChartInstance) trendChartInstance.destroy();

    const filtered = getFilteredPolls();
    const categories = activeFilter === 'ALL'
      ? ['local_gvm', 'local_tvbs', 'local_other', 'national']
      : activeFilter === 'LOCAL'
        ? ['local_gvm', 'local_tvbs', 'local_other']
        : [activeFilter];

    const datasets = categories.map((cat) => {
      const meta = CATEGORY_META[cat];
      const pts = filtered
        .filter((p) => p.category === cat)
        .map((p) => ({ x: p.date, y: p.sat, raw: p }));
      return {
        label: meta.label,
        data: pts,
        borderColor: meta.color,
        backgroundColor: meta.color,
        borderWidth: 2.5,
        pointRadius: 5,
        pointHoverRadius: 7,
        tension: 0.22,
        spanGaps: true,
      };
    });

    trendChartInstance = new Chart(ctx, {
      type: 'line',
      data: { datasets },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        interaction: { mode: 'nearest', intersect: true },
        scales: {
          x: {
            type: 'time',
            time: { unit: 'quarter', displayFormats: { quarter: 'yyyy-MM' } },
            title: { display: true, text: '調查時間（2020-12 ～ 2026-12）' },
          },
          y: {
            min: 45,
            max: 90,
            ticks: { callback: (v) => `${v}%` },
            title: { display: true, text: '滿意度／好感度（%）' },
          },
        },
        plugins: {
          legend: { position: 'top' },
          tooltip: {
            callbacks: {
              title: (items) => {
                const raw = items[0]?.raw?.raw;
                return raw ? `${raw.date}｜${raw.pollster}` : '';
              },
              label: (item) => {
                const raw = item.raw?.raw;
                if (!raw) return '';
                const dissatStr = raw.dissat !== null ? `（不滿意／反感 ${raw.dissat}%）` : '';
                return `${raw.metricType}：${raw.sat}%${dissatStr}`;
              },
              afterLabel: (item) => {
                const raw = item.raw?.raw;
                return raw?.note ? `備註：${raw.note}` : '';
              },
            },
          },
        },
      },
    });
  }

  function renderAnnualChart() {
    const ctx = document.getElementById('ccmAnnualChart').getContext('2d');
    if (annualChartInstance) annualChartInstance.destroy();

    const labels = pageData.annualRatings.map((r) => `${r.year} 年`);
    annualChartInstance = new Chart(ctx, {
      type: 'bar',
      data: {
        labels,
        datasets: [
          {
            label: '遠見雜誌滿意度（%）',
            data: pageData.annualRatings.map((r) => r.gvmSat),
            backgroundColor: '#059669cc',
            borderColor: '#059669',
            borderWidth: 1,
          },
          {
            label: '遠見雜誌施政分數（分）',
            data: pageData.annualRatings.map((r) => r.gvmScore),
            backgroundColor: '#0ea5e9cc',
            borderColor: '#0ea5e9',
            borderWidth: 1,
          },
          {
            label: '天下雜誌施政分數（分）',
            data: pageData.annualRatings.map((r) => r.cwScore),
            backgroundColor: '#6366f1cc',
            borderColor: '#6366f1',
            borderWidth: 1,
          },
        ],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        scales: {
          y: { min: 55, max: 85, title: { display: true, text: '百分比（%）／分數（分）' } },
        },
        plugins: {
          legend: { position: 'top' },
          tooltip: {
            callbacks: {
              afterBody: (items) => {
                const idx = items[0]?.dataIndex;
                const row = pageData.annualRatings[idx];
                if (!row) return [];
                return [`遠見：${row.gvmNote}`, `天下：${row.cwNote}`];
              },
            },
          },
        },
      },
    });
  }

  function renderMilestones() {
    const container = document.getElementById('milestones-grid');
    container.innerHTML = pageData.milestones.map((m) => `
      <article class="p28-person-card">
        <div style="font-size:0.78rem;font-weight:700;color:#0f766e;">${esc(m.date)}</div>
        <div style="font-size:1rem;font-weight:800;color:#0f172a;">${esc(m.title)}</div>
        <p style="font-size:0.8rem;color:#475569;line-height:1.5;margin:0;">${esc(m.desc)}</p>
      </article>
    `).join('');
  }

  function sortTh(label, key, alignRight = true) {
    const isActive = sortState.key === key;
    const icon = isActive ? (sortState.dir === 'desc' ? '▼' : '▲') : '⇅';
    return `<th class="kh-sort-th kh-nowrap" data-sort-key="${esc(key)}"><button type="button" class="kh-sort-btn ${alignRight ? '' : 'is-left'} ${isActive ? 'is-active' : ''}" data-sort-key="${esc(key)}"><span>${label}</span><span class="kh-sort-icon" aria-hidden="true">${icon}</span></button></th>`;
  }

  function renderTable() {
    const thead = document.getElementById('ccm-polls-thead');
    const tbody = document.getElementById('ccm-polls-tbody');

    thead.innerHTML = `
      <tr>
        ${sortTh('日期', 'date', false)}
        <th>民調機構</th>
        <th>調查範圍</th>
        <th>指標類型</th>
        ${sortTh('滿意／好感度', 'sat')}
        ${sortTh('不滿意／反感', 'dissat')}
        <th>備註摘要</th>
      </tr>
    `;

    const factor = sortState.dir === 'desc' ? -1 : 1;
    const rows = [...getFilteredPolls()].sort((a, b) => {
      if (sortState.key === 'date') return a.date.localeCompare(b.date) * factor;
      const av = a[sortState.key] ?? -1;
      const bv = b[sortState.key] ?? -1;
      return (av - bv) * factor;
    });

    tbody.innerHTML = rows.map((p) => {
      const catColor = CATEGORY_META[p.category]?.color || '#475569';
      return `
        <tr>
          <td class="kh-nowrap"><strong>${esc(p.date)}</strong></td>
          <td class="kh-nowrap">${esc(p.pollster)}</td>
          <td class="kh-nowrap"><span class="kh-ed-badge" style="background:${catColor}18;color:${catColor};">${esc(p.scope)}</span></td>
          <td class="kh-nowrap" style="color:#475569;">${esc(p.metricType)}</td>
          <td class="kh-nowrap" style="text-align:right;font-weight:700;color:#047857;">${p.sat.toFixed(1)}%</td>
          <td class="kh-nowrap" style="text-align:right;color:${p.dissat !== null ? '#b91c1c' : '#94a3b8'};">${p.dissat !== null ? `${p.dissat.toFixed(1)}%` : '—'}</td>
          <td style="font-size:0.8rem;color:#475569;min-width:240px;">${esc(p.note)}</td>
        </tr>
      `;
    }).join('');
  }

  async function init() {
    const res = await fetch('data/chen-chimai-polls.json?v=20261221b');
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    pageData = await res.json();

    const totalCount = pageData.polls.length;
    const localCount = pageData.polls.filter((p) => p.category !== 'national').length;
    const nationalCount = pageData.polls.filter((p) => p.category === 'national').length;
    document.getElementById('kpi-count').textContent = `${totalCount} 筆`;
    const btnAll = document.querySelector('#chart-filter-group [data-filter="ALL"]');
    const btnLocal = document.querySelector('#chart-filter-group [data-filter="LOCAL"]');
    const btnNat = document.querySelector('#chart-filter-group [data-filter="national"]');
    if (btnAll) btnAll.textContent = `全部機構（${totalCount}）`;
    if (btnLocal) btnLocal.textContent = `僅高雄在地（${localCount}）`;
    if (btnNat) btnNat.textContent = `全國聲望（${nationalCount}）`;
    renderTrendChart();
    renderAnnualChart();
    renderMilestones();
    renderTable();

    document.getElementById('chart-filter-group').addEventListener('click', (e) => {
      const btn = e.target.closest('[data-filter]');
      if (!btn) return;
      activeFilter = btn.dataset.filter;
      document.querySelectorAll('#chart-filter-group .kh-mode-btn').forEach((b) => {
        b.classList.toggle('is-active', b === btn);
      });
      renderTrendChart();
      renderTable();
    });

    document.getElementById('ccm-polls-thead').addEventListener('click', (e) => {
      const target = e.target.closest('[data-sort-key]');
      if (!target) return;
      const key = target.dataset.sortKey;
      if (sortState.key !== key) {
        sortState.key = key;
        sortState.dir = 'desc';
      } else {
        sortState.dir = sortState.dir === 'desc' ? 'asc' : 'desc';
      }
      renderTable();
    });
  }

  init().catch((err) => {
    console.error(err);
    document.getElementById('ccm-polls-tbody').innerHTML = `<tr><td colspan="7" style="color:#b91c1c;">載入失敗：${esc(err.message)}</td></tr>`;
  });
})();
