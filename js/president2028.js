(() => {
  'use strict';

  const PARTY_COLORS = {
    KMT: '#2563eb',
    DPP: '#16a34a',
    TPP: '#0891b2',
    IND: '#64748b',
  };

  let pageData = null;
  let partyFilter = 'ALL';
  let sortState = { key: 'rank', dir: 'asc' };

  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  }[c]));

  function renderBannerAndKpis() {
    const { meta, partyTracking } = pageData;
    document.getElementById('grade-label').textContent = meta.gradeLabel;
    document.getElementById('grade-desc').textContent = meta.gradeDesc;
    document.getElementById('kpi-sources').textContent = `${meta.sources.length} 份`;
    document.getElementById('kpi-sources-sub').textContent = `${meta.sources
      .map((s) => `${s.pollster.split('（')[0]}（${s.publishDate.slice(5)}）`)
      .join('・')}｜更新 ${meta.dataAsOf}`;

    const topParty = [...partyTracking].sort((a, b) => b.tvbsSat - a.tvbsSat)[0];
    document.getElementById('kpi-party').textContent = `${topParty.party.replace('民主進步黨', '民進黨').replace('中國國民黨', '國民黨').replace('台灣民眾黨', '民眾黨')} ${topParty.tvbsSat}%`;
    document.getElementById('kpi-party-sub').textContent = `TVBS 滿意度 ${topParty.tvbsSat}%｜美麗島喜好度 ${topParty.myFormosaFav}%`;
  }

  function renderTierGroups() {
    const container = document.getElementById('tier-groups-container');
    const groups = [
      {
        id: 'tier1_incumbent',
        title: 'Tier 1｜現任連任領跑核心（結構優勢基準線）',
        sub: '綠營唯一確定提名人選，具現任連任歷史優勢、2026 選後政黨基本盤領先與在野尚未整合之結構紅利（仍屬 C 級早期觀察期，待 2027 對比民調後量化勝率）',
      },
      {
        id: 'tier2_challengers',
        title: 'Tier 2｜在野核心潛在主帥（藍營主要挑戰者）',
        sub: '具備全國知名度或大都會執政實績，但仍須跨越 2027 藍營提名機制、任期正當性或選後聲望修復與藍白整合門檻',
      },
      {
        id: 'tier3_variables',
        title: 'Tier 3｜關鍵變數與整合槓桿（白營核心／藍營備案）',
        sub: '左右 2028 藍白合作規則、副手／比民調談判籌碼或藍營低反感穩健備案之關鍵人選',
      },
      {
        id: 'non_contender_bench',
        title: '非總統主帥・政壇指標與關鍵輔選角色（不列入總統參選 Tier）',
        sub: '含無參選資格前總統、執政團隊／綠營中生代指標及主導黨內提名機制的黨務核心，仍完整收錄於下方 13 人聲望總表',
      },
    ];

    container.innerHTML = groups.map((g) => {
      const members = pageData.politicians.filter((p) => p.tierGroup === g.id);
      const cards = members.map((p) => {
        const pColor = PARTY_COLORS[p.partyCode] || PARTY_COLORS.IND;
        const netSign = p.netSat >= 0 ? '+' : '';
        let mfLine = '';
        if (p.myFormosa) {
          const parts = [];
          if (p.myFormosa.fav !== undefined) parts.push(`好感 ${p.myFormosa.fav}%${p.myFormosa.unfav !== undefined ? ` / 反感 ${p.myFormosa.unfav}%` : ''}`);
          if (p.myFormosa.trust !== undefined) parts.push(`信任 ${p.myFormosa.trust}%`);
          if (p.myFormosa.sat !== undefined) parts.push(`滿意 ${p.myFormosa.sat}%`);
          mfLine = `<div style="font-size:0.76rem;color:#0f766e;background:#f0fdfa;padding:5px 8px;border-radius:6px;">美麗島 12/04：${parts.join('｜')}</div>`;
        }
        return `
          <article class="p28-person-card">
            <div class="p28-person-top">
              <div>
                <div style="font-size:1.02rem;font-weight:800;color:#0f172a;">#${p.rank} ${esc(p.name)}</div>
                <div style="font-size:0.78rem;color:#64748b;margin-top:2px;">${esc(p.role)}</div>
              </div>
              <span class="kh-ed-badge" style="background:${pColor}18;color:${pColor};">${esc(p.party)}</span>
            </div>

            <div>
              <div style="display:flex;justify-content:space-between;font-size:0.78rem;margin-bottom:4px;">
                <span>TVBS 滿意 <strong>${p.tvbsSat}%</strong>・不滿意 ${p.tvbsDissat}%</span>
                <span style="font-weight:700;color:${p.netSat >= 0 ? '#047857' : '#b91c1c'};">淨 ${netSign}${p.netSat}%</span>
              </div>
              <div class="p28-stat-bar" aria-hidden="true">
                <div class="p28-stat-sat" style="width:${p.tvbsSat}%;"></div>
                <div class="p28-stat-dissat" style="width:${p.tvbsDissat}%;"></div>
              </div>
            </div>

            ${mfLine}
            <p style="font-size:0.78rem;color:#475569;line-height:1.5;margin:0;">${esc(p.note)}</p>
          </article>
        `;
      }).join('');

      return `
        <div class="p28-tier-group">
          <div class="p28-tier-header">
            <h3 class="p28-tier-title">${esc(g.title)}</h3>
            <span class="p28-tier-sub">${esc(g.sub)}</span>
          </div>
          <div class="p28-card-grid">${cards}</div>
        </div>
      `;
    }).join('');
  }

  function sortTh(label, key, alignRight = true) {
    const isActive = sortState.key === key;
    const icon = isActive ? (sortState.dir === 'desc' ? '▼' : '▲') : '⇅';
    return `<th class="kh-sort-th kh-nowrap" data-sort-key="${esc(key)}"><button type="button" class="kh-sort-btn ${alignRight ? '' : 'is-left'} ${isActive ? 'is-active' : ''}" data-sort-key="${esc(key)}"><span>${label}</span><span class="kh-sort-icon" aria-hidden="true">${icon}</span></button></th>`;
  }

  function renderTable() {
    const thead = document.getElementById('politicians-thead');
    const tbody = document.getElementById('politicians-tbody');

    thead.innerHTML = `
      <tr>
        ${sortTh('TVBS 排名', 'rank', false)}
        <th>姓名</th>
        <th>現／曾任職務</th>
        <th>政黨</th>
        ${sortTh('TVBS 滿意度', 'tvbsSat')}
        ${sortTh('TVBS 不滿意度', 'tvbsDissat')}
        ${sortTh('淨滿意度', 'netSat')}
        ${sortTh('美麗島好感度', 'mfFav')}
        <th>美麗島 12/04 完整數據</th>
      </tr>
    `;

    let rows = pageData.politicians.filter((p) => partyFilter === 'ALL' || p.partyCode === partyFilter);
    const factor = sortState.dir === 'desc' ? -1 : 1;
    rows = [...rows].sort((a, b) => {
      if (sortState.key === 'mfFav') {
        const av = a.myFormosa && a.myFormosa.fav !== undefined ? a.myFormosa.fav : -1;
        const bv = b.myFormosa && b.myFormosa.fav !== undefined ? b.myFormosa.fav : -1;
        return (av - bv) * factor;
      }
      return (a[sortState.key] - b[sortState.key]) * factor;
    });

    tbody.innerHTML = rows.map((p) => {
      const pColor = PARTY_COLORS[p.partyCode] || PARTY_COLORS.IND;
      const netSign = p.netSat >= 0 ? '+' : '';
      const mfFavCell = p.myFormosa && p.myFormosa.fav !== undefined ? `<strong>${p.myFormosa.fav}%</strong>` : '—';
      let mfText = '—';
      if (p.myFormosa) {
        const parts = [];
        if (p.myFormosa.fav !== undefined) parts.push(`好感 ${p.myFormosa.fav}%${p.myFormosa.unfav !== undefined ? ` / 反感 ${p.myFormosa.unfav}%` : ''}`);
        if (p.myFormosa.trust !== undefined) parts.push(`信任 ${p.myFormosa.trust}%`);
        if (p.myFormosa.sat !== undefined) parts.push(`滿意 ${p.myFormosa.sat}%`);
        mfText = parts.join('・');
      }
      return `
        <tr>
          <td class="kh-nowrap"><strong>#${p.rank}</strong></td>
          <td class="kh-nowrap"><strong>${esc(p.name)}</strong></td>
          <td class="kh-nowrap" style="color:#475569;">${esc(p.role)}</td>
          <td class="kh-nowrap"><span class="kh-ed-badge" style="background:${pColor}18;color:${pColor};">${esc(p.party)}</span></td>
          <td class="kh-nowrap" style="text-align:right;font-weight:700;">${p.tvbsSat}%</td>
          <td class="kh-nowrap" style="text-align:right;">${p.tvbsDissat}%</td>
          <td class="kh-nowrap" style="text-align:right;font-weight:700;color:${p.netSat >= 0 ? '#047857' : '#b91c1c'};">${netSign}${p.netSat}%</td>
          <td class="kh-nowrap" style="text-align:right;color:#0f766e;">${mfFavCell}</td>
          <td class="kh-nowrap" style="font-size:0.78rem;color:#0f766e;">${mfText}</td>
        </tr>
      `;
    }).join('');
  }

  function renderPartyCompare() {
    const container = document.getElementById('party-compare-container');
    container.innerHTML = pageData.partyTracking.map((pt) => {
      const pColor = PARTY_COLORS[pt.partyCode] || PARTY_COLORS.IND;
      return `
        <article class="p28-person-card">
          <div class="p28-person-top">
            <strong style="font-size:1rem;color:${pColor};">${esc(pt.party)}</strong>
            <span class="kh-ed-badge" style="background:${pColor}18;color:${pColor};">${esc(pt.partyCode)}</span>
          </div>
          <div style="font-size:0.84rem;">
            <div style="display:flex;justify-content:space-between;margin-bottom:4px;">
              <span>TVBS 12/16 政黨滿意度</span>
              <strong>${pt.tvbsSat}%</strong>
            </div>
            <div class="kh-bar-track"><div class="kh-bar-fill" style="width:${pt.tvbsSat}%;background:${pColor};"></div></div>
          </div>
          <div style="font-size:0.82rem;color:#334155;display:flex;justify-content:space-between;padding-top:6px;border-top:1px solid #f1f5f9;">
            <span>美麗島 12/04 喜好度：<strong>${pt.myFormosaFav}%</strong></span>
            <span style="color:#b91c1c;">反感：<strong>${pt.myFormosaUnfav}%</strong></span>
          </div>
        </article>
      `;
    }).join('');
  }

  async function init() {
    const res = await fetch('data/president-2028.json?v=20261221a');
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    pageData = await res.json();

    renderBannerAndKpis();
    renderTierGroups();
    renderTable();
    renderPartyCompare();

    document.getElementById('politicians-thead').addEventListener('click', (e) => {
      const target = e.target.closest('[data-sort-key]');
      if (!target) return;
      const key = target.dataset.sortKey;
      if (sortState.key !== key) {
        sortState.key = key;
        sortState.dir = key === 'rank' ? 'asc' : 'desc';
      } else {
        sortState.dir = sortState.dir === 'desc' ? 'asc' : 'desc';
      }
      renderTable();
    });

    document.getElementById('party-filter-group').addEventListener('click', (e) => {
      const btn = e.target.closest('[data-party]');
      if (!btn) return;
      partyFilter = btn.dataset.party;
      document.querySelectorAll('#party-filter-group .kh-mode-btn').forEach((b) => {
        b.classList.toggle('is-active', b === btn);
      });
      renderTable();
    });
  }

  init().catch((err) => {
    console.error(err);
    document.getElementById('tier-groups-container').innerHTML = `<p style="color:#b91c1c;">載入失敗：${esc(err.message)}</p>`;
  });
})();
