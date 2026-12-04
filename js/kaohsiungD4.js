/* ============================================
   ClearPoll — 2026 Kaohsiung District 4 (Zuoying/Nanzih) Village Analytics
   ============================================ */

(function () {
  'use strict';

  const fmtInt = (n) => Number(n || 0).toLocaleString('zh-TW');
  const fmtPct = (n) => `${Number(n || 0).toFixed(2)}%`;
  const fmtDelta = (n) => `${n > 0 ? '+' : ''}${Number(n || 0).toFixed(2)}%`;

  const PARTY_COLOR = {
    KMT: '#2563EB',
    DPP: '#10B981',
    IND: '#6B7280',
  };

  let state = {
    data: null,
    geo: null,
    selectedDistrict: '左營區',
    selectedVillage: '高鐵里',
    mapMode: 'winner', // 'winner' | 'turnout' | 'cand:<ballotNo>' | 'delta:<ballotNo>'
    highlightSplits: true,
    tableFilter: 'all',
    searchQuery: '',
    focusBallotNo: 3, // default focus candidate (e.g. #3 白喬茵 or user-selectable)
    detailSort: 'ballotNo', // 'ballotNo' | 'votes' | 'delta'
  };

  async function loadJSON(path) {
    const res = await fetch(path);
    if (!res.ok) throw new Error(`HTTP ${res.status} loading ${path}`);
    return res.json();
  }

  function findVillage(district, village) {
    return state.data.villages.find(v => v.district === district && v.village === village) || state.data.villages[0];
  }

  function getVillageColor(v) {
    if (!v) return '#E2E8F0';
    if (state.mapMode === 'winner') {
      let bestIdx = 0;
      for (let i = 1; i < v.votes.length; i++) {
        if (v.votes[i] > v.votes[bestIdx]) bestIdx = i;
      }
      const pCode = state.data.candidates[bestIdx]?.partyCode || 'IND';
      const base = PARTY_COLOR[pCode] || '#6B7280';
      return base;
    }
    if (state.mapMode === 'turnout') {
      // Scale 50%..75% -> light blue to deep indigo
      const t = Math.max(0, Math.min(1, (v.turnout - 50) / 22));
      const r = Math.round(219 - t * 189);
      const g = Math.round(234 - t * 176);
      const b = Math.round(254 - t * 116);
      return `rgb(${r},${g},${b})`;
    }
    if (state.mapMode.startsWith('cand:')) {
      const no = parseInt(state.mapMode.split(':')[1], 10);
      const idx = state.data.candidates.findIndex(c => c.ballotNo === no);
      if (idx < 0) return '#CBD5E1';
      const share = v.shares[idx] || 0;
      const avg = state.data.candidates[idx].voteShare || 10;
      const t = Math.max(0.12, Math.min(1, share / (avg * 1.8)));
      const pCode = state.data.candidates[idx].partyCode;
      if (pCode === 'KMT') return `rgba(37, 99, 235, ${t.toFixed(2)})`;
      if (pCode === 'DPP') return `rgba(16, 185, 129, ${t.toFixed(2)})`;
      return `rgba(100, 116, 139, ${t.toFixed(2)})`;
    }
    if (state.mapMode.startsWith('delta:')) {
      const no = parseInt(state.mapMode.split(':')[1], 10);
      const idx = state.data.candidates.findIndex(c => c.ballotNo === no);
      if (idx < 0) return '#CBD5E1';
      const d = v.deltas[idx] || 0;
      const t = Math.min(1, Math.abs(d) / 8);
      if (d >= 0) return `rgba(16, 185, 129, ${(0.18 + t * 0.78).toFixed(2)})`;
      return `rgba(239, 68, 68, ${(0.18 + t * 0.78).toFixed(2)})`;
    }
    return '#CBD5E1';
  }

  function renderKPIs() {
    const el = document.getElementById('d4KpiGrid');
    if (!el) return;
    const d = state.data.district;
    const gt = findVillage('左營區', '高鐵里');
    const elected = state.data.candidates.filter(c => c.elected);
    const kmtCnt = elected.filter(c => c.partyCode === 'KMT').length;
    const dppCnt = elected.filter(c => c.partyCode === 'DPP').length;

    el.innerHTML = `
      <div class="results-kpi-card">
        <div class="results-kpi-label">第 4 選區（左營＋楠梓）總覽</div>
        <div class="results-kpi-value">應選 ${d.seats} 席（藍 ${kmtCnt}・綠 ${dppCnt}）</div>
        <div class="results-kpi-sub">
          ${d.villageCount} 里・${d.stationCount} 投開票所<br>
          有效票 ${fmtInt(d.validVotes)} / 投票率 <strong>${fmtPct(d.turnout)}</strong>
        </div>
      </div>
      <div class="results-kpi-card" style="border-color:#F59E0B;">
        <div class="results-kpi-label">📍 左營區 高鐵里（2026 新拆里）</div>
        <div class="results-kpi-value">${fmtInt(gt.valid)} 有效票</div>
        <div class="results-kpi-sub">
          投開票所 ${gt.stations.join('、')}（${gt.stations.length} 所）<br>
          選舉人 ${fmtInt(gt.eligible)}・投票率 <strong>${fmtPct(gt.turnout)}</strong>
        </div>
      </div>
      <div class="results-kpi-card">
        <div class="results-kpi-label">左楠區最高票當選人</div>
        <div class="results-kpi-value">張以理 ${fmtInt(state.data.candidates[7].votes)}</div>
        <div class="results-kpi-sub">
          民進黨 14.52%｜次高 白喬茵（藍）14.48%｜尹立（綠）13.47%
        </div>
      </div>
      <div class="results-kpi-card">
        <div class="results-kpi-label">2026-07-01 左營拆里清冊</div>
        <div class="results-kpi-value">3 舊里拆為 9 新里</div>
        <div class="results-kpi-sub">
          菜公→菜公/菜福/<strong>高鐵</strong>・福山→福山/福榮/福檳/福華・新上→新上/新超
        </div>
      </div>
    `;
  }

  function renderMap() {
    const svg = document.getElementById('d4MapSvg');
    const tooltip = document.getElementById('d4MapTooltip');
    const legendEl = document.getElementById('d4MapLegend');
    if (!svg || !state.geo) return;

    // Compute bounds
    let minLon = Infinity, maxLon = -Infinity, minLat = Infinity, maxLat = -Infinity;
    const visitCoords = (coords) => {
      if (typeof coords[0] === 'number') {
        if (coords[0] < minLon) minLon = coords[0];
        if (coords[0] > maxLon) maxLon = coords[0];
        if (coords[1] < minLat) minLat = coords[1];
        if (coords[1] > maxLat) maxLat = coords[1];
      } else {
        for (const c of coords) visitCoords(c);
      }
    };
    for (const ft of state.geo.features) visitCoords(ft.geometry.coordinates);

    const midLatRad = ((minLat + maxLat) / 2) * Math.PI / 180;
    const cosLat = Math.cos(midLatRad);
    const W = 700, H = 560, PAD = 18;
    const spanX = (maxLon - minLon) * cosLat;
    const spanY = maxLat - minLat;
    const scale = Math.min((W - PAD * 2) / spanX, (H - PAD * 2) / spanY);
    const offsetX = (W - spanX * scale) / 2;
    const offsetY = (H - spanY * scale) / 2;

    const proj = (lon, lat) => [
      +(offsetX + (lon - minLon) * cosLat * scale).toFixed(1),
      +(H - (offsetY + (lat - minLat) * scale)).toFixed(1)
    ];

    const ringToD = (ring) => ring.map((pt, i) => {
      const [x, y] = proj(pt[0], pt[1]);
      return `${i === 0 ? 'M' : 'L'}${x},${y}`;
    }).join('') + 'Z';

    const villageLookup = new Map();
    for (const v of state.data.villages) {
      villageLookup.set(`${v.district}|${v.village}`, v);
    }

    svg.innerHTML = state.geo.features.map(ft => {
      const { district, village } = ft.properties;
      const v = villageLookup.get(`${district}|${village}`);
      const fill = getVillageColor(v);
      const isSelected = district === state.selectedDistrict && village === state.selectedVillage;
      const isSplit = Boolean(v && v.splitGroup);
      const cls = ['d4-vil-path', isSplit && state.highlightSplits ? 'is-split' : '', isSelected ? 'is-selected' : ''].filter(Boolean).join(' ');

      let d = '';
      if (ft.geometry.type === 'Polygon') {
        d = ft.geometry.coordinates.map(ringToD).join(' ');
      } else {
        d = ft.geometry.coordinates.map(poly => poly.map(ringToD).join(' ')).join(' ');
      }
      return `<path class="${cls}" d="${d}" fill="${fill}" data-dist="${district}" data-vil="${village}"></path>`;
    }).join('');

    // Wire hover & click
    svg.querySelectorAll('.d4-vil-path').forEach(pathEl => {
      pathEl.addEventListener('click', () => {
        selectVillage(pathEl.dataset.dist, pathEl.dataset.vil);
      });
      pathEl.addEventListener('mousemove', (evt) => {
        if (!tooltip) return;
        const dist = pathEl.dataset.dist;
        const vil = pathEl.dataset.vil;
        const v = villageLookup.get(`${dist}|${vil}`);
        if (!v) return;
        let topIdx = 0;
        for (let i = 1; i < v.votes.length; i++) if (v.votes[i] > v.votes[topIdx]) topIdx = i;
        const topC = state.data.candidates[topIdx];

        let extra = `本里最高：${topC.name} ${v.votes[topIdx]} 票 (${v.shares[topIdx].toFixed(2)}%)`;
        if (state.mapMode.startsWith('cand:') || state.mapMode.startsWith('delta:')) {
          const no = parseInt(state.mapMode.split(':')[1], 10);
          const idx = state.data.candidates.findIndex(c => c.ballotNo === no);
          if (idx >= 0) {
            const c = state.data.candidates[idx];
            extra = `${c.name}：${fmtInt(v.votes[idx])} 票 (${v.shares[idx].toFixed(2)}%，${fmtDelta(v.deltas[idx])})`;
          }
        }
        tooltip.innerHTML = `<strong>${dist} ${vil}</strong>${v.splitGroup ? ' <span style="color:#FBBF24;">★2026新拆里</span>' : ''}<br>投票率 ${v.turnout.toFixed(2)}%｜有效票 ${fmtInt(v.valid)}<br>${extra}`;
        const boxRect = svg.parentElement.getBoundingClientRect();
        tooltip.style.left = `${Math.min(boxRect.width - 230, Math.max(8, evt.clientX - boxRect.left + 12))}px`;
        tooltip.style.top = `${Math.max(8, evt.clientY - boxRect.top - 10)}px`;
        tooltip.classList.remove('hidden');
      });
      pathEl.addEventListener('mouseleave', () => {
        if (tooltip) tooltip.classList.add('hidden');
      });
    });

    if (legendEl) {
      if (state.mapMode === 'winner') {
        legendEl.innerHTML = `<span>圖例：<b style="color:#2563EB;">■ 國民黨最高</b>　<b style="color:#10B981;">■ 民進黨最高</b>　<b style="color:#D97706;">┄ 2026 新拆里</b></span><span>點擊地圖任一里檢視詳細得票</span>`;
      } else if (state.mapMode === 'turnout') {
        legendEl.innerHTML = `<span>圖例：淺藍（低投票率 ~50%）→ 深藍（高投票率 ~72%）</span><span>橘色虛線：2026 新拆里</span>`;
      } else if (state.mapMode.startsWith('delta:')) {
        legendEl.innerHTML = `<span>圖例：<b style="color:#047857;">■ 高於全區平均 (Δ&gt;0)</b>　<b style="color:#B91C1C;">■ 低於全區平均 (Δ&lt;0)</b></span><span>深淺代表差距幅度</span>`;
      } else {
        legendEl.innerHTML = `<span>圖例：顏色越深代表該候選人在該里得票率越高</span><span>點擊任一里查看明細</span>`;
      }
    }
  }

  function renderSelectedVillageDetail() {
    const v = findVillage(state.selectedDistrict, state.selectedVillage);
    const headerEl = document.getElementById('d4SelectedVillageHeader');
    const tbody = document.getElementById('d4VillageDetailBody');
    const splitBox = document.getElementById('d4SplitCompareBox');
    const stationBox = document.getElementById('d4StationBreakdownBox');
    const selEl = document.getElementById('d4VillageSelect');
    if (selEl) selEl.value = `${v.district}|${v.village}`;

    if (headerEl) {
      headerEl.innerHTML = `
        <span><strong>${v.district} ${v.village}</strong>${v.splitGroup ? ` <span class="race-tag recount">★ 2026 新拆里</span>` : ''}</span>
        <span>選舉人：<strong>${fmtInt(v.eligible)}</strong></span>
        <span>投票率：<strong>${fmtPct(v.turnout)}</strong></span>
        <span>有效票：<strong>${fmtInt(v.valid)}</strong></span>
        <span>所屬投開票所：<strong>${v.stations.join('、')}</strong>（${v.stations.length} 所）</span>
      `;
    }

    if (tbody) {
      const items = state.data.candidates.map((c, i) => ({
        c,
        votes: v.votes[i],
        share: v.shares[i],
        delta: v.deltas[i],
      })).sort((a, b) => b.votes - a.votes);

      tbody.innerHTML = items.map(({ c, votes, share, delta }) => `
        <tr class="${c.elected ? 'is-elected' : ''}">
          <td><span class="ballot-badge">${c.ballotNo}</span></td>
          <th scope="row">${c.name}${c.elected ? ' <span class="elected-mark">當選</span>' : ''}</th>
          <td><span class="party-badge ${c.partyCode}">${c.party}</span></td>
          <td class="num"><strong>${fmtInt(votes)}</strong></td>
          <td class="num"><strong>${fmtPct(share)}</strong></td>
          <td class="num" style="color:var(--color-text-secondary);">${fmtPct(c.voteShare)}</td>
          <td class="num ${delta >= 0 ? 'd4-delta-pos' : 'd4-delta-neg'}">${fmtDelta(delta)}</td>
        </tr>
      `).join('');
    }

    if (splitBox) {
      if (v.splitGroup) {
        const siblings = state.data.villages.filter(x => x.splitGroup === v.splitGroup);
        const sumValid = siblings.reduce((s, x) => s + x.valid, 0);
        const sumElig = siblings.reduce((s, x) => s + x.eligible, 0);
        const sumTotal = siblings.reduce((s, x) => s + x.total, 0);
        const sibLinks = siblings.map(x => `<button type="button" class="results-filter-btn" data-jump-dist="${x.district}" data-jump-vil="${x.village}" aria-pressed="${x.village === v.village ? 'true' : 'false'}" style="padding:3px 9px; font-size:0.75rem;">${x.village} (${fmtInt(x.valid)}票)</button>`).join(' ');
        splitBox.innerHTML = `
          <div class="race-note" style="border-left: 3px solid #D97706;">
            <strong>🧩 拆里生活圈對照 — ${v.splitGroup}</strong><br>
            <span>合併生活圈合計：選舉人 ${fmtInt(sumElig)}｜有效票 ${fmtInt(sumValid)}｜投票率 ${(sumTotal / sumElig * 100).toFixed(2)}%</span>
            <div style="display:flex; flex-wrap:wrap; gap:6px; margin-top:6px;">${sibLinks}</div>
          </div>
        `;
        splitBox.querySelectorAll('button[data-jump-vil]').forEach(btn => {
          btn.addEventListener('click', () => selectVillage(btn.dataset.jumpDist, btn.dataset.jumpVil));
        });
      } else {
        splitBox.innerHTML = '';
      }
    }

    if (stationBox) {
      const stList = state.data.stations.filter(s => s.district === v.district && s.village === v.village);
      const top3 = [...state.data.candidates]
        .map((c, i) => ({ c, i, v: v.votes[i] }))
        .sort((a, b) => b.v - a.v)
        .slice(0, 4);
      const stRows = stList.map(s => `
        <tr>
          <th scope="row">第 ${s.stationId} 所</th>
          <td class="num">${fmtInt(s.eligible)}</td>
          <td class="num">${(s.total / s.eligible * 100).toFixed(2)}%</td>
          <td class="num">${fmtInt(s.valid)}</td>
          ${top3.map(t => `<td class="num">${fmtInt(s.votes[t.i])}</td>`).join('')}
        </tr>
      `).join('');
      stationBox.innerHTML = `
        <details>
          <summary style="cursor:pointer; font-size:0.82rem; font-weight:700; color:#1E3A8A;">
            🏫 展開「${v.village}」各投開票所原始開票明細（共 ${stList.length} 所，含本里前 4 高票候選人）
          </summary>
          <div class="cec-table-wrapper" style="margin-top:8px;">
            <table class="cec-table">
              <thead>
                <tr>
                  <th>投開票所</th>
                  <th class="num">選舉人</th>
                  <th class="num">投票率</th>
                  <th class="num">有效票</th>
                  ${top3.map(t => `<th class="num">${t.c.name}</th>`).join('')}
                </tr>
              </thead>
              <tbody>${stRows}</tbody>
            </table>
          </div>
        </details>
      `;
    }
  }

  function renderAllVillagesTable() {
    const tbody = document.getElementById('d4AllVillagesBody');
    if (!tbody) return;
    const focusIdx = state.data.candidates.findIndex(c => c.ballotNo === state.focusBallotNo);
    const fc = state.data.candidates[focusIdx] || state.data.candidates[0];
    const fIdx = focusIdx >= 0 ? focusIdx : 0;

    const vTh = document.getElementById('d4FocusVotesTh');
    const sTh = document.getElementById('d4FocusShareTh');
    const dTh = document.getElementById('d4FocusDeltaTh');
    if (vTh) vTh.textContent = `${fc.name} 得票`;
    if (sTh) sTh.textContent = `${fc.name} 率`;
    if (dTh) dTh.textContent = `全區落差(Δ)`;

    const q = state.searchQuery.trim().toLowerCase();
    const rows = state.data.villages.filter(v => {
      if (state.tableFilter === 'split' && !v.splitGroup) return false;
      if ((state.tableFilter === '左營區' || state.tableFilter === '楠梓區') && v.district !== state.tableFilter) return false;
      if (q && !v.village.toLowerCase().includes(q) && !v.district.toLowerCase().includes(q)) return false;
      return true;
    }).sort((a, b) => b.shares[fIdx] - a.shares[fIdx]);

    tbody.innerHTML = rows.map(v => {
      let topIdx = 0;
      for (let i = 1; i < v.votes.length; i++) if (v.votes[i] > v.votes[topIdx]) topIdx = i;
      const topC = state.data.candidates[topIdx];
      const dVal = v.deltas[fIdx];
      const isSel = v.district === state.selectedDistrict && v.village === state.selectedVillage;
      return `
        <tr data-dist="${v.district}" data-vil="${v.village}" style="cursor:pointer;${isSel ? 'background:rgba(37,99,235,0.08);' : ''}">
          <td>${v.district}</td>
          <th scope="row">${v.village}${v.splitGroup ? ' <span class="race-tag recount" style="font-size:0.65rem;">新拆</span>' : ''}</th>
          <td class="num">${v.stations.length}</td>
          <td class="num">${fmtInt(v.eligible)}</td>
          <td class="num">${fmtPct(v.turnout)}</td>
          <td class="num">${fmtInt(v.valid)}</td>
          <td><span class="party-badge ${topC.partyCode}">${topC.name}</span> ${v.shares[topIdx].toFixed(1)}%</td>
          <td class="num"><strong>${fmtInt(v.votes[fIdx])}</strong></td>
          <td class="num"><strong>${fmtPct(v.shares[fIdx])}</strong></td>
          <td class="num ${dVal >= 0 ? 'd4-delta-pos' : 'd4-delta-neg'}">${fmtDelta(dVal)}</td>
        </tr>
      `;
    }).join('');

    tbody.querySelectorAll('tr[data-vil]').forEach(tr => {
      tr.addEventListener('click', () => {
        selectVillage(tr.dataset.dist, tr.dataset.vil);
      });
    });
  }

  function selectVillage(district, village) {
    state.selectedDistrict = district;
    state.selectedVillage = village;
    renderMap();
    renderSelectedVillageDetail();
    renderAllVillagesTable();
  }

  function exportCsv() {
    const cands = state.data.candidates;
    const headers = [
      '行政區', '村里別', '2026新拆里群組', '投開票所數', '投開票所編號', '選舉人數', '投票數', '有效票數', '無效票數', '投票率(%)',
      ...cands.flatMap(c => [`${c.ballotNo}_${c.name}(${c.party})_得票數`, `${c.ballotNo}_${c.name}_得票率(%)`])
    ];
    const rows = state.data.villages.map(v => [
      v.district,
      v.village,
      v.splitGroup || '',
      v.stations.length,
      v.stations.join('/'),
      v.eligible,
      v.total,
      v.valid,
      v.invalid,
      v.turnout.toFixed(2),
      ...cands.flatMap((_, i) => [v.votes[i], v.shares[i].toFixed(2)])
    ]);
    const csvText = '\uFEFF' + [headers, ...rows].map(r => r.map(cell => `"${String(cell).replace(/"/g, '""')}"`).join(',')).join('\r\n');
    const blob = new Blob([csvText], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = '2026_高雄第4選區左楠_78里議員開票明細.csv';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  }

  async function boot() {
    const [data, geo] = await Promise.all([
      loadJSON('data/kaohsiung-d4-2026.json'),
      loadJSON('data/kaohsiung-d4-villages-2026.geojson'),
    ]);
    state.data = data;
    state.geo = geo;

    // Populate dropdowns
    const mapModeSel = document.getElementById('d4MapModeSelect');
    const focusSel = document.getElementById('d4FocusCandSelect');
    const vilSel = document.getElementById('d4VillageSelect');

    if (mapModeSel) {
      for (const c of data.candidates) {
        mapModeSel.insertAdjacentHTML('beforeend', `<option value="cand:${c.ballotNo}">${c.ballotNo}號 ${c.name} 得票率</option>`);
      }
      for (const c of data.candidates) {
        mapModeSel.insertAdjacentHTML('beforeend', `<option value="delta:${c.ballotNo}">${c.ballotNo}號 ${c.name} 相對全區落差(Δ)</option>`);
      }
      mapModeSel.addEventListener('change', () => {
        state.mapMode = mapModeSel.value;
        if (state.mapMode.startsWith('cand:') || state.mapMode.startsWith('delta:')) {
          state.focusBallotNo = parseInt(state.mapMode.split(':')[1], 10);
          if (focusSel) focusSel.value = String(state.focusBallotNo);
          renderAllVillagesTable();
        }
        renderMap();
      });
    }

    if (focusSel) {
      focusSel.innerHTML = data.candidates.map(c =>
        `<option value="${c.ballotNo}">${c.ballotNo}號 ${c.name} (${c.party === '中國國民黨' ? '藍' : c.party === '民主進步黨' ? '綠' : '無'}${c.elected ? '・當選' : ''})</option>`
      ).join('');
      focusSel.value = String(state.focusBallotNo);
      focusSel.addEventListener('change', () => {
        state.focusBallotNo = parseInt(focusSel.value, 10);
        renderAllVillagesTable();
      });
    }

    if (vilSel) {
      const sortedVils = [...data.villages].sort((a, b) => (a.district + a.village).localeCompare(b.district + b.village, 'zh-TW'));
      vilSel.innerHTML = sortedVils.map(v =>
        `<option value="${v.district}|${v.village}">${v.district} ${v.village}${v.splitGroup ? ' ★新拆' : ''}</option>`
      ).join('');
      vilSel.addEventListener('change', () => {
        const [d, v] = vilSel.value.split('|');
        selectVillage(d, v);
      });
    }

    const splitToggle = document.getElementById('d4HighlightSplits');
    if (splitToggle) {
      splitToggle.addEventListener('change', () => {
        state.highlightSplits = splitToggle.checked;
        renderMap();
      });
    }

    const filterGrp = document.getElementById('d4TableFilterGroup');
    if (filterGrp) {
      filterGrp.querySelectorAll('.results-filter-btn').forEach(btn => {
        btn.addEventListener('click', () => {
          state.tableFilter = btn.dataset.filter || 'all';
          filterGrp.querySelectorAll('.results-filter-btn').forEach(b => b.setAttribute('aria-pressed', b === btn ? 'true' : 'false'));
          renderAllVillagesTable();
        });
      });
    }

    const searchEl = document.getElementById('d4VillageSearch');
    if (searchEl) {
      searchEl.addEventListener('input', () => {
        state.searchQuery = searchEl.value;
        renderAllVillagesTable();
      });
    }

    const exportBtn = document.getElementById('d4ExportCsvBtn');
    if (exportBtn) exportBtn.addEventListener('click', exportCsv);

    renderKPIs();
    renderMap();
    renderSelectedVillageDetail();
    renderAllVillagesTable();
  }

  document.addEventListener('DOMContentLoaded', () => {
    boot().catch(err => {
      console.error('[ClearPoll D4]', err);
      const el = document.getElementById('d4AllVillagesBody');
      if (el) el.innerHTML = `<tr><td colspan="10" style="color:#B91C1C;">載入失敗：${err.message}</td></tr>`;
    });
  });
})();
