(() => {
  'use strict';

  const SVG_W = 800;
  const SVG_H = 720;
  const PARTY_COLORS = {
    KMT: '#2563eb',
    DPP: '#16a34a',
    TPP: '#0891b2',
    NPP: '#eab308',
    TSP: '#b45309',
    IND: '#64748b',
  };

  let indexData = null;
  let geoData = null;
  let mayorData = null;
  const districtCache = new Map();

  let currentRace = 'mayor'; // 'mayor' | 'council'
  let currentEd = 0; // 0 = city-wide (council), 1..15 = specific electoral district (council)
  let selectedVillageKey = null; // "行政區|村里"
  let currentColorMode = 'party'; // 'party' | 'turnout' | 'kmt' | 'dpp' | 'cand:<idx>'

  // Map projection & pan/zoom state
  let fullCityVB = { x: 0, y: 0, w: SVG_W, h: SVG_H };
  let metroCoreVB = { x: 0, y: 0, w: SVG_W, h: SVG_H };
  const edBBoxes = {}; // edNo -> { x, y, w, h }
  let baseVB = { x: 0, y: 0, w: SVG_W, h: SVG_H };
  let viewBox = { x: 0, y: 0, w: SVG_W, h: SVG_H };
  const pathEls = new Map(); // "dist|vil" -> SVGPathElement

  // DOM refs
  const svgEl = document.getElementById('kh-map-svg');
  const tooltipEl = document.getElementById('map-tooltip');
  const btnRaceMayor = document.getElementById('btn-race-mayor');
  const btnRaceCouncil = document.getElementById('btn-race-council');
  const councilViewToggle = document.getElementById('council-view-toggle');
  const edSelectWrap = document.getElementById('ed-select-wrap');
  const edSelectEl = document.getElementById('ed-select');
  const colorSelectEl = document.getElementById('map-color-select');
  const searchInputEl = document.getElementById('village-search');
  const searchResultsEl = document.getElementById('village-search-results');
  const btnModeCity = document.getElementById('btn-mode-city');
  const btnModeDistrict = document.getElementById('btn-mode-district');
  const filterAdminEl = document.getElementById('filter-admin');
  const sortSelectEl = document.getElementById('sort-select');

  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  }[c]));

  const fmtNum = (n) => Number(n || 0).toLocaleString('zh-TW');

  function lerpColor(hexA, hexB, t) {
    const clamped = Math.max(0, Math.min(1, t));
    const a = parseInt(hexA.slice(1), 16);
    const b = parseInt(hexB.slice(1), 16);
    const ar = (a >> 16) & 255, ag = (a >> 8) & 255, ab = a & 255;
    const br = (b >> 16) & 255, bg = (b >> 8) & 255, bb = b & 255;
    const r = Math.round(ar + (br - ar) * clamped);
    const g = Math.round(ag + (bg - ag) * clamped);
    const bl = Math.round(ab + (bb - ab) * clamped);
    return `rgb(${r},${g},${bl})`;
  }

  function colorForParty(code) {
    return PARTY_COLORS[code] || PARTY_COLORS.IND;
  }

  function applyViewBox() {
    svgEl.setAttribute('viewBox', `${viewBox.x.toFixed(2)} ${viewBox.y.toFixed(2)} ${viewBox.w.toFixed(2)} ${viewBox.h.toFixed(2)}`);
  }

  function setTargetViewBox(vb) {
    baseVB = { ...vb };
    viewBox = { ...vb };
    applyViewBox();
  }

  function zoomAround(cxRatio, cyRatio, factor) {
    const newW = Math.max(24, Math.min(SVG_W * 1.15, viewBox.w * factor));
    const newH = newW * (SVG_H / SVG_W);
    const anchorX = viewBox.x + viewBox.w * cxRatio;
    const anchorY = viewBox.y + viewBox.h * cyRatio;
    viewBox = {
      x: anchorX - newW * cxRatio,
      y: anchorY - newH * cyRatio,
      w: newW,
      h: newH,
    };
    applyViewBox();
  }

  function initProjectionAndMap() {
    let minLon = Infinity, maxLon = -Infinity, minLat = Infinity, maxLat = -Infinity;
    for (const feat of geoData.features) {
      const rings = feat.geometry.type === 'Polygon'
        ? feat.geometry.coordinates
        : feat.geometry.coordinates.flat();
      for (const ring of rings) {
        for (const [lon, lat] of ring) {
          if (lon < minLon) minLon = lon;
          if (lon > maxLon) maxLon = lon;
          if (lat < minLat) minLat = lat;
          if (lat > maxLat) maxLat = lat;
        }
      }
    }

    const midLat = (minLat + maxLat) / 2;
    const cosLat = Math.cos((midLat * Math.PI) / 180);
    const spanX = (maxLon - minLon) * cosLat;
    const spanY = maxLat - minLat;
    const pad = 20;
    const scale = Math.min((SVG_W - pad * 2) / spanX, (SVG_H - pad * 2) / spanY);
    const offX = (SVG_W - spanX * scale) / 2;
    const offY = (SVG_H - spanY * scale) / 2;

    const project = ([lon, lat]) => [
      offX + (lon - minLon) * cosLat * scale,
      offY + (maxLat - lat) * scale,
    ];

    const edRawBoxes = {};
    const metroBox = { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity };
    const metroEds = new Set([4, 6, 7, 8, 9, 10]);

    const frag = document.createDocumentFragment();
    for (const feat of geoData.features) {
      const { district, village, ed, split } = feat.properties;
      const key = `${district}|${village}`;
      const rings = feat.geometry.type === 'Polygon'
        ? feat.geometry.coordinates
        : feat.geometry.coordinates.flat();

      let fMinX = Infinity, fMinY = Infinity, fMaxX = -Infinity, fMaxY = -Infinity;
      const dParts = [];
      for (const ring of rings) {
        const pts = ring.map(project);
        for (const [px, py] of pts) {
          if (px < fMinX) fMinX = px;
          if (px > fMaxX) fMaxX = px;
          if (py < fMinY) fMinY = py;
          if (py > fMaxY) fMaxY = py;
        }
        dParts.push('M' + pts.map(([x, y]) => `${x.toFixed(2)},${y.toFixed(2)}`).join('L') + 'Z');
      }

      if (ed > 0) {
        if (!edRawBoxes[ed]) {
          edRawBoxes[ed] = { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity };
        }
        const b = edRawBoxes[ed];
        b.minX = Math.min(b.minX, fMinX);
        b.minY = Math.min(b.minY, fMinY);
        b.maxX = Math.max(b.maxX, fMaxX);
        b.maxY = Math.max(b.maxY, fMaxY);
      }

      if (metroEds.has(ed)) {
        metroBox.minX = Math.min(metroBox.minX, fMinX);
        metroBox.minY = Math.min(metroBox.minY, fMinY);
        metroBox.maxX = Math.max(metroBox.maxX, fMaxX);
        metroBox.maxY = Math.max(metroBox.maxY, fMaxY);
      }

      const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
      path.setAttribute('d', dParts.join(' '));
      path.setAttribute('class', 'd4-vil-path' + (split ? ' is-split' : ''));
      path.dataset.key = key;
      path.dataset.ed = String(ed);
      frag.appendChild(path);
      pathEls.set(key, path);
    }
    svgEl.appendChild(frag);

    const boxToVB = (b, padRatio = 0.08) => {
      const bw = Math.max(10, b.maxX - b.minX);
      const bh = Math.max(10, b.maxY - b.minY);
      const px = bw * padRatio;
      const py = bh * padRatio;
      let w = bw + px * 2;
      let h = bh + py * 2;
      const targetAspect = SVG_W / SVG_H;
      if (w / h > targetAspect) {
        h = w / targetAspect;
      } else {
        w = h * targetAspect;
      }
      const cx = (b.minX + b.maxX) / 2;
      const cy = (b.minY + b.maxY) / 2;
      return { x: cx - w / 2, y: cy - h / 2, w, h };
    };

    for (const [edStr, b] of Object.entries(edRawBoxes)) {
      edBBoxes[Number(edStr)] = boxToVB(b, 0.08);
    }
    metroCoreVB = boxToVB(metroBox, 0.06);
    fullCityVB = { x: 0, y: 0, w: SVG_W, h: SVG_H };
    setTargetViewBox(fullCityVB);
  }

  function setupPanZoom() {
    let isPanning = false;
    let startClientX = 0;
    let startClientY = 0;
    let startVB = null;
    let movedDist = 0;

    svgEl.addEventListener('wheel', (e) => {
      e.preventDefault();
      const rect = svgEl.getBoundingClientRect();
      const cx = (e.clientX - rect.left) / rect.width;
      const cy = (e.clientY - rect.top) / rect.height;
      zoomAround(cx, cy, e.deltaY < 0 ? 0.82 : 1.22);
    }, { passive: false });

    svgEl.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      isPanning = true;
      movedDist = 0;
      startClientX = e.clientX;
      startClientY = e.clientY;
      startVB = { ...viewBox };
      svgEl.classList.add('is-panning');
      svgEl.setPointerCapture(e.pointerId);
    });

    svgEl.addEventListener('pointermove', (e) => {
      if (isPanning) {
        const dx = e.clientX - startClientX;
        const dy = e.clientY - startClientY;
        movedDist = Math.hypot(dx, dy);
        const rect = svgEl.getBoundingClientRect();
        viewBox = {
          ...startVB,
          x: startVB.x - (dx / rect.width) * startVB.w,
          y: startVB.y - (dy / rect.height) * startVB.h,
        };
        applyViewBox();
        tooltipEl.hidden = true;
        return;
      }

      const target = e.target.closest('.d4-vil-path');
      if (!target) {
        tooltipEl.hidden = true;
        return;
      }
      showTooltip(target.dataset.key, e);
    });

    svgEl.addEventListener('pointerup', (e) => {
      if (!isPanning) return;
      isPanning = false;
      svgEl.classList.remove('is-panning');
      if (movedDist < 5) {
        const target = document.elementFromPoint(e.clientX, e.clientY)?.closest('.d4-vil-path');
        if (target) {
          handleMapVillageClick(target.dataset.key);
        }
      }
    });

    svgEl.addEventListener('pointerleave', () => {
      tooltipEl.hidden = true;
    });

    document.getElementById('btn-zoom-in').addEventListener('click', () => zoomAround(0.5, 0.5, 0.72));
    document.getElementById('btn-zoom-out').addEventListener('click', () => zoomAround(0.5, 0.5, 1.38));
    document.getElementById('btn-zoom-reset').addEventListener('click', () => setTargetViewBox(baseVB));
    document.getElementById('btn-focus-metro').addEventListener('click', () => {
      if (currentRace === 'council' && currentEd !== 0) {
        switchCouncilEd(0);
      }
      setTargetViewBox(metroCoreVB);
    });
  }

  function getActiveSingleRaceData() {
    if (currentRace === 'mayor') return mayorData;
    if (currentEd > 0 && districtCache.has(currentEd)) return districtCache.get(currentEd);
    return null;
  }

  function showTooltip(key, e) {
    const vIdx = indexData.villages[key];
    if (!vIdx) {
      tooltipEl.hidden = true;
      return;
    }
    const stageRect = svgEl.parentElement.getBoundingClientRect();
    const activeData = getActiveSingleRaceData();
    let html = `<strong>${esc(vIdx.district)} ${esc(vIdx.village)}</strong>${currentRace === 'council' ? `（第 ${vIdx.ed} 選區）` : ''}<br>`;

    if (activeData) {
      const dv = activeData.villages.find((x) => `${x.district}|${x.village}` === key);
      if (dv) {
        const valid = dv.valid || 1;
        if (currentColorMode.startsWith('cand:')) {
          const ci = Number(currentColorMode.split(':')[1]);
          const cand = activeData.candidates[ci];
          const pct = (dv.votes[ci] / valid * 100).toFixed(2);
          html += `${esc(cand.name)}：<strong>${fmtNum(dv.votes[ci])} 票（${pct}%）</strong><br>`;
        } else if (currentRace === 'mayor') {
          const c3 = activeData.candidates[2]; // 柯志恩
          const c5 = activeData.candidates[4]; // 賴瑞隆
          html += `${esc(c5.name)} ${(dv.votes[4] / valid * 100).toFixed(1)}%・${esc(c3.name)} ${(dv.votes[2] / valid * 100).toFixed(1)}%<br>`;
        }
        html += `有效票 ${fmtNum(dv.valid)}｜投票率 ${dv.turnout.toFixed(2)}%`;
      } else {
        html += `投票率 ${vIdx.turnout.toFixed(2)}%｜非本選區範圍`;
      }
    } else {
      html += `最高票：${esc(vIdx.topCand)}（${vIdx.topCandShare}%）<br>`;
      html += `藍 ${vIdx.kmtShare}%・綠 ${vIdx.dppShare}%｜投票率 ${vIdx.turnout.toFixed(2)}%`;
    }

    tooltipEl.innerHTML = html;
    tooltipEl.hidden = false;
    const left = Math.min(stageRect.width - 230, Math.max(8, e.clientX - stageRect.left + 12));
    const top = Math.min(stageRect.height - 90, Math.max(8, e.clientY - stageRect.top + 12));
    tooltipEl.style.left = `${left}px`;
    tooltipEl.style.top = `${top}px`;
  }

  function updateMapColors() {
    const activeData = getActiveSingleRaceData();
    const dVillageMap = new Map();
    let candIdx = -1;
    let candMin = 0, candMax = 40;

    if (activeData) {
      for (const v of activeData.villages) {
        dVillageMap.set(`${v.district}|${v.village}`, v);
      }
      if (currentColorMode.startsWith('cand:')) {
        candIdx = Number(currentColorMode.split(':')[1]);
        const pcts = activeData.villages.map((v) => (v.valid > 0 ? v.votes[candIdx] / v.valid * 100 : 0));
        candMin = Math.min(...pcts);
        candMax = Math.max(...pcts, candMin + 1);
      }
    }

    for (const [key, path] of pathEls.entries()) {
      const vIdx = indexData.villages[key];
      const edNo = Number(path.dataset.ed);
      const isSelected = key === selectedVillageKey;
      path.classList.toggle('is-selected', isSelected);

      let inScope = true;
      if (currentRace === 'council') {
        if (currentEd > 0 && currentEd <= 11) {
          inScope = edNo === currentEd;
        } else if (currentEd >= 12 && activeData) {
          inScope = dVillageMap.has(key);
        }
      }
      path.classList.toggle('is-dimmed', !inScope);

      let fill = '#cbd5e1';
      if (currentRace === 'council' && currentEd === 0) {
        if (vIdx) {
          if (currentColorMode === 'party') {
            fill = lerpColor('#ffffff', colorForParty(vIdx.topPartyCode), 0.72);
          } else if (currentColorMode === 'turnout') {
            fill = lerpColor('#fef3c7', '#0f766e', (vIdx.turnout - 48) / 26);
          } else if (currentColorMode === 'kmt') {
            fill = lerpColor('#eff6ff', '#1d4ed8', vIdx.kmtShare / 65);
          } else if (currentColorMode === 'dpp') {
            fill = lerpColor('#f0fdf4', '#15803d', vIdx.dppShare / 65);
          }
        }
      } else if (activeData && inScope) {
        const dv = dVillageMap.get(key);
        if (dv) {
          if (candIdx >= 0) {
            const pct = dv.valid > 0 ? (dv.votes[candIdx] / dv.valid * 100) : 0;
            const partyHex = colorForParty(activeData.candidates[candIdx].partyCode);
            fill = lerpColor('#f1f5f9', partyHex, (pct - candMin) / (candMax - candMin));
          } else if (currentColorMode === 'turnout') {
            fill = lerpColor('#fef3c7', '#0f766e', (dv.turnout - 48) / 26);
          } else {
            let topI = 0;
            for (let i = 1; i < dv.votes.length; i++) {
              if (dv.votes[i] > dv.votes[topI]) topI = i;
            }
            fill = lerpColor('#ffffff', colorForParty(activeData.candidates[topI].partyCode), 0.76);
          }
        }
      }
      path.style.fill = fill;
    }

    updateLegend(activeData, candIdx, candMin, candMax);
  }

  function updateLegend(activeData, candIdx, candMin, candMax) {
    const el = document.getElementById('legend-text');
    if (currentRace === 'council' && currentEd === 0) {
      if (currentColorMode === 'party') {
        el.innerHTML = '著色：里內議員政黨總得票最高者（<span style="color:#2563eb;font-weight:700;">■ 藍</span> / <span style="color:#16a34a;font-weight:700;">■ 綠</span> / <span style="color:#64748b;font-weight:700;">■ 無黨及其他</span>）';
      } else if (currentColorMode === 'turnout') {
        el.textContent = '著色：各里投票率（淺黃 48% → 深青 74%+）';
      } else if (currentColorMode === 'kmt') {
        el.textContent = '著色：國民黨議員合計得票率（淺藍 → 深藍 65%+）';
      } else {
        el.textContent = '著色：民進黨議員合計得票率（淺綠 → 深綠 65%+）';
      }
    } else if (activeData) {
      if (candIdx >= 0) {
        const c = activeData.candidates[candIdx];
        el.textContent = `著色：${c.ballotNo}號 ${c.name}（${candMin.toFixed(1)}% → ${candMax.toFixed(1)}%）`;
      } else if (currentColorMode === 'turnout') {
        el.textContent = '著色：各里投票率';
      } else {
        el.textContent = currentRace === 'mayor'
          ? '著色：各里市長最高票候選人所屬政黨（藍 柯志恩 / 綠 賴瑞隆）'
          : '著色：各里議員最高票候選人所屬政黨';
      }
    }
  }

  function populateColorSelect(activeData) {
    colorSelectEl.innerHTML = '';
    if (currentRace === 'council' && currentEd === 0) {
      const opts = [
        ['party', '里內最大政黨（藍／綠／無）'],
        ['turnout', '投票率（%）'],
        ['kmt', '國民黨合計得票率（%）'],
        ['dpp', '民進黨合計得票率（%）'],
      ];
      for (const [val, label] of opts) {
        const o = document.createElement('option');
        o.value = val;
        o.textContent = label;
        colorSelectEl.appendChild(o);
      }
      if (!['party', 'turnout', 'kmt', 'dpp'].includes(currentColorMode)) {
        currentColorMode = 'party';
      }
      colorSelectEl.value = currentColorMode;
    } else if (activeData) {
      const baseOpts = [
        ['party', currentRace === 'mayor' ? '該里市長勝出政黨' : '該里議員最高票政黨'],
        ['turnout', '投票率（%）'],
      ];
      for (const [val, label] of baseOpts) {
        const o = document.createElement('option');
        o.value = val;
        o.textContent = label;
        colorSelectEl.appendChild(o);
      }
      activeData.candidates.forEach((c, idx) => {
        const o = document.createElement('option');
        o.value = `cand:${idx}`;
        o.textContent = `${c.ballotNo}號 ${c.name}（${c.partyCode}）${c.elected ? ' ★當選' : ''}`;
        colorSelectEl.appendChild(o);
      });
      if (!colorSelectEl.querySelector(`option[value="${currentColorMode}"]`)) {
        currentColorMode = 'party';
      }
      colorSelectEl.value = currentColorMode;
    }
  }

  function updateKPIs(activeData) {
    if (currentRace === 'mayor' && mayorData) {
      const d = mayorData.district;
      const sorted = [...mayorData.candidates].sort((a, b) => b.votes - a.votes);
      const top1 = sorted[0];
      const top2 = sorted[1];
      document.getElementById('kpi-1-label').textContent = '2026 高雄市長選舉';
      document.getElementById('kpi-1-value').textContent = `應選 1 席（5 搶 1）`;
      document.getElementById('kpi-1-sub').textContent = `${top1.name}（${top1.partyCode}）當選・勝差 ${fmtNum(top1.votes - top2.votes)} 票`;

      document.getElementById('kpi-2-label').textContent = '全市選舉人與投票率';
      document.getElementById('kpi-2-value').textContent = `${d.turnout.toFixed(2)}%`;
      document.getElementById('kpi-2-sub').textContent = `選舉人 ${fmtNum(d.eligible)}｜有效票 ${fmtNum(d.validVotes)}`;

      document.getElementById('kpi-3-label').textContent = '前兩名得票對比';
      document.getElementById('kpi-3-value').textContent = `${top1.name} ${top1.voteShare}%`;
      document.getElementById('kpi-3-sub').textContent = `${fmtNum(top1.votes)} 票 vs ${top2.name} ${fmtNum(top2.votes)} 票（${top2.voteShare}%）`;

      document.getElementById('kpi-4-label').textContent = '村里與投開票所覆蓋';
      document.getElementById('kpi-4-value').textContent = `${d.villageCount} 里 / ${fmtNum(d.stationCount)} 所`;
      document.getElementById('kpi-4-sub').textContent = `全高雄市 38 行政區（115/11/26 最新圖資）`;
      return;
    }

    if (currentRace === 'council' && currentEd === 0) {
      const cs = indexData.citySummary;
      const ps = cs.partySeats;
      document.getElementById('kpi-1-label').textContent = '全高雄市議員總席次';
      document.getElementById('kpi-1-value').textContent = `應選 ${cs.totalSeats} 席`;
      document.getElementById('kpi-1-sub').textContent = `國民黨 ${ps.KMT || 0}・民進黨 ${ps.DPP || 0}・其他 ${(ps.IND || 0) + (ps.TPP || 0)}｜共 15 選區`;

      document.getElementById('kpi-2-label').textContent = '區域選區選舉人與投票率';
      document.getElementById('kpi-2-value').textContent = `${cs.turnout.toFixed(2)}%`;
      document.getElementById('kpi-2-sub').textContent = `選舉人 ${fmtNum(cs.eligible)}｜有效票 ${fmtNum(cs.validVotes)}`;

      const topCity = [...indexData.districts].sort((a, b) => b.topCandidate.votes - a.topCandidate.votes)[0];
      document.getElementById('kpi-3-label').textContent = '全市最高票當選人';
      document.getElementById('kpi-3-value').textContent = `${topCity.topCandidate.name} ${fmtNum(topCity.topCandidate.votes)}`;
      document.getElementById('kpi-3-sub').textContent = `第 ${topCity.edNo} 選區・${topCity.topCandidate.party}（${topCity.topCandidate.voteShare}%）`;

      document.getElementById('kpi-4-label').textContent = '村里與圖資覆蓋範圍';
      document.getElementById('kpi-4-value').textContent = `${fmtNum(cs.villageCount)} 里`;
      document.getElementById('kpi-4-sub').textContent = `38 行政區・11 區域選區＋4 原住民選區（115/11/26 圖資）`;
    } else if (activeData) {
      const d = activeData.district;
      const pSeats = {};
      activeData.candidates.filter((c) => c.elected).forEach((c) => {
        pSeats[c.partyCode] = (pSeats[c.partyCode] || 0) + 1;
      });
      const seatSummary = Object.entries(pSeats).map(([k, v]) => `${k === 'KMT' ? '藍' : k === 'DPP' ? '綠' : '無'} ${v}`).join('・');
      document.getElementById('kpi-1-label').textContent = `${d.name}`;
      document.getElementById('kpi-1-value').textContent = `應選 ${d.seats} 席`;
      document.getElementById('kpi-1-sub').textContent = `${seatSummary}｜候選人 ${activeData.candidates.length} 位`;

      document.getElementById('kpi-2-label').textContent = '本選區選舉人與投票率';
      document.getElementById('kpi-2-value').textContent = `${d.turnout.toFixed(2)}%`;
      document.getElementById('kpi-2-sub').textContent = `選舉人 ${fmtNum(d.eligible)}｜有效票 ${fmtNum(d.validVotes)}`;

      const sortedCands = [...activeData.candidates].sort((a, b) => b.votes - a.votes);
      const topC = sortedCands[0];
      const lastElected = [...activeData.candidates].filter((c) => c.elected).sort((a, b) => a.votes - b.votes)[0];
      document.getElementById('kpi-3-label').textContent = '選區最高票／當選門檻';
      document.getElementById('kpi-3-value').textContent = `${topC.name} ${fmtNum(topC.votes)}`;
      document.getElementById('kpi-3-sub').textContent = `得票率 ${topC.voteShare}%｜最低當選 ${lastElected ? `${lastElected.name} ${fmtNum(lastElected.votes)}` : '—'}`;

      document.getElementById('kpi-4-label').textContent = '行政區與投開票所聚合';
      document.getElementById('kpi-4-value').textContent = `${d.villageCount} 里 / ${d.stationCount} 所`;
      document.getElementById('kpi-4-sub').textContent = `涵蓋：${d.adminDistricts.slice(0, 4).join('、')}${d.adminDistricts.length > 4 ? ' 等區' : ''}`;
    }
  }

  function renderDetailPanel() {
    const titleEl = document.getElementById('detail-title');
    const subEl = document.getElementById('detail-sub');
    const actionWrap = document.getElementById('detail-action-wrap');
    const bodyEl = document.getElementById('detail-body');
    actionWrap.innerHTML = '';

    if (currentRace === 'council' && currentEd === 0) {
      if (selectedVillageKey && indexData.villages[selectedVillageKey]) {
        const v = indexData.villages[selectedVillageKey];
        titleEl.textContent = `${v.district} ${v.village}（議員）`;
        subEl.textContent = `屬於第 ${v.ed} 選舉區｜選舉人 ${fmtNum(v.eligible)}・投票率 ${v.turnout.toFixed(2)}%`;
        actionWrap.innerHTML = `<button type="button" id="btn-drill-ed" style="padding:6px 10px;border-radius:6px;border:none;background:#1d4ed8;color:#fff;font-size:0.78rem;font-weight:700;cursor:pointer;">進入第 ${v.ed} 選區明細 →</button>`;
        document.getElementById('btn-drill-ed').addEventListener('click', () => switchCouncilEd(v.ed, selectedVillageKey));

        bodyEl.innerHTML = `
          <div style="display:grid;grid-template-columns:repeat(3,1fr);gap:8px;margin-bottom:14px;">
            <div style="padding:10px;background:#eff6ff;border-radius:6px;">
              <div style="font-size:0.72rem;color:#1e40af;">國民黨合計</div>
              <strong style="font-size:1.05rem;color:#1d4ed8;">${v.kmtShare}%</strong>
            </div>
            <div style="padding:10px;background:#f0fdf4;border-radius:6px;">
              <div style="font-size:0.72rem;color:#166534;">民進黨合計</div>
              <strong style="font-size:1.05rem;color:#15803d;">${v.dppShare}%</strong>
            </div>
            <div style="padding:10px;background:#f8fafc;border-radius:6px;border:1px solid #e2e8f0;">
              <div style="font-size:0.72rem;color:#475569;">無黨及其他</div>
              <strong style="font-size:1.05rem;color:#334155;">${v.indShare}%</strong>
            </div>
          </div>
          <p style="font-size:0.86rem;margin:0 0 10px;">
            該里最高票議員候選人：<strong>${esc(v.topCand)}</strong>（${fmtNum(v.topCandVotes)} 票，${v.topCandShare}%）
          </p>
          <button type="button" id="btn-cross-mayor" style="padding:6px 10px;border-radius:6px;border:1px solid #cbd5e1;background:#fff;font-size:0.78rem;font-weight:600;cursor:pointer;">🔄 對照看該里「市長」得票 →</button>
        `;
        document.getElementById('btn-cross-mayor').addEventListener('click', () => switchRace('mayor', selectedVillageKey));
      } else {
        titleEl.textContent = '全高雄市議員選區概況';
        subEl.textContent = '點選左側地圖任意村里查看摘要，或選擇下方任一選區深入分析。';
        const rows = indexData.districts.slice(0, 11).map((d) => `
          <tr>
            <td><button type="button" class="kh-ed-link" data-ed="${d.edNo}" style="border:none;background:none;color:#1d4ed8;font-weight:700;cursor:pointer;padding:0;">第 ${d.edNo} 區</button></td>
            <td style="font-size:0.78rem;">${esc(d.adminDistricts.join('、'))}</td>
            <td style="text-align:right;">${d.seats}</td>
            <td style="text-align:right;">${d.turnout.toFixed(1)}%</td>
          </tr>
        `).join('');
        bodyEl.innerHTML = `
          <table class="data-table" style="font-size:0.82rem;">
            <thead><tr><th>選區</th><th>涵蓋行政區</th><th style="text-align:right;">席次</th><th style="text-align:right;">投票率</th></tr></thead>
            <tbody>${rows}</tbody>
          </table>
        `;
        bodyEl.querySelectorAll('.kh-ed-link').forEach((btn) => {
          btn.addEventListener('click', () => switchCouncilEd(Number(btn.dataset.ed)));
        });
      }
      return;
    }

    const activeData = getActiveSingleRaceData();
    if (!activeData) return;

    const dv = selectedVillageKey ? activeData.villages.find((x) => `${x.district}|${x.village}` === selectedVillageKey) : null;
    if (dv) {
      const raceLabel = currentRace === 'mayor' ? '市長' : '議員';
      const vIdx = indexData.villages[selectedVillageKey];
      titleEl.textContent = `${dv.district} ${dv.village}（${raceLabel}）`;
      subEl.textContent = `投開票所 ${dv.stations.length} 所（${dv.stations.join('、')}）｜選舉人 ${fmtNum(dv.eligible)}｜投票率 ${dv.turnout.toFixed(2)}%`;

      actionWrap.innerHTML = `<button type="button" id="btn-clear-vil" style="padding:5px 9px;border-radius:6px;border:1px solid #cbd5e1;background:#fff;font-size:0.76rem;cursor:pointer;">返回總表</button>`;
      document.getElementById('btn-clear-vil').addEventListener('click', () => {
        selectedVillageKey = null;
        updateMapColors();
        renderDetailPanel();
      });

      const valid = dv.valid || 1;
      const ranked = activeData.candidates.map((c, idx) => {
        const votes = dv.votes[idx];
        const pct = votes / valid * 100;
        const delta = pct - c.voteShare;
        return { c, votes, pct, delta };
      }).sort((a, b) => b.votes - a.votes);

      const candRows = ranked.map(({ c, votes, pct, delta }) => `
        <tr>
          <td>${c.ballotNo}</td>
          <td><strong>${esc(c.name)}</strong>${c.elected ? ' <span title="當選">★</span>' : ''}</td>
          <td><span class="kh-ed-badge" style="background:${colorForParty(c.partyCode)}18;color:${colorForParty(c.partyCode)};">${esc(c.partyCode)}</span></td>
          <td style="text-align:right;font-weight:700;">${fmtNum(votes)}</td>
          <td style="text-align:right;">${pct.toFixed(2)}%</td>
          <td style="text-align:right;" class="${delta >= 0 ? 'd4-delta-pos' : 'd4-delta-neg'}">${delta >= 0 ? '+' : ''}${delta.toFixed(2)}%</td>
        </tr>
      `).join('');

      const stRows = activeData.stations
        .filter((s) => `${s.district}|${s.village}` === selectedVillageKey)
        .map((s) => `
          <tr>
            <td>${esc(s.station)}</td>
            <td style="text-align:right;">${fmtNum(s.eligible)}</td>
            <td style="text-align:right;">${fmtNum(s.valid)}</td>
            <td style="text-align:right;">${s.eligible > 0 ? (s.total / s.eligible * 100).toFixed(1) : '0.0'}%</td>
          </tr>
        `).join('');

      const crossBtn = currentRace === 'mayor' && vIdx
        ? `<button type="button" id="btn-cross-race" style="margin-top:10px;padding:6px 10px;border-radius:6px;border:1px solid #cbd5e1;background:#fff;font-size:0.78rem;font-weight:600;cursor:pointer;">🔄 對照看該里「第 ${vIdx.ed} 選區議員」得票 →</button>`
        : `<button type="button" id="btn-cross-race" style="margin-top:10px;padding:6px 10px;border-radius:6px;border:1px solid #cbd5e1;background:#fff;font-size:0.78rem;font-weight:600;cursor:pointer;">🔄 對照看該里「市長」得票 →</button>`;

      bodyEl.innerHTML = `
        ${dv.splitGroup ? `<div style="padding:8px 10px;background:#fefce8;border:1px solid #fde047;border-radius:6px;font-size:0.78rem;margin-bottom:10px;">📌 ${esc(dv.splitGroup)}</div>` : ''}
        <table class="data-table" style="font-size:0.8rem;">
          <thead>
            <tr><th>號</th><th>候選人</th><th>政黨</th><th style="text-align:right;">得票</th><th style="text-align:right;">得票率</th><th style="text-align:right;">均值差</th></tr>
          </thead>
          <tbody>${candRows}</tbody>
        </table>
        ${crossBtn}
        <details style="margin-top:12px;">
          <summary style="cursor:pointer;font-size:0.82rem;font-weight:600;color:#0f766e;">展開所屬投開票所明細（${dv.stations.length} 所）</summary>
          <table class="data-table" style="font-size:0.78rem;margin-top:8px;">
            <thead><tr><th>票所</th><th style="text-align:right;">選舉人</th><th style="text-align:right;">有效票</th><th style="text-align:right;">投票率</th></tr></thead>
            <tbody>${stRows}</tbody>
          </table>
        </details>
      `;

      document.getElementById('btn-cross-race').addEventListener('click', () => {
        if (currentRace === 'mayor' && vIdx) {
          switchRace('council', selectedVillageKey, vIdx.ed);
        } else {
          switchRace('mayor', selectedVillageKey);
        }
      });
    } else {
      titleEl.textContent = currentRace === 'mayor' ? '2026 高雄市長選舉總表' : `${activeData.district.name} 候選人總表`;
      subEl.textContent = `應選 ${activeData.district.seats} 席｜點選左側地圖任意村里可檢視該里細部得票`;
      const ranked = [...activeData.candidates].sort((a, b) => b.votes - a.votes);
      const rows = ranked.map((c) => `
        <tr>
          <td>${c.ballotNo}</td>
          <td><strong>${esc(c.name)}</strong>${c.elected ? ' ★' : ''}</td>
          <td><span class="kh-ed-badge" style="background:${colorForParty(c.partyCode)}18;color:${colorForParty(c.partyCode)};">${esc(c.partyCode)}</span></td>
          <td style="text-align:right;font-weight:700;">${fmtNum(c.votes)}</td>
          <td style="text-align:right;">${c.voteShare.toFixed(2)}%</td>
        </tr>
      `).join('');
      bodyEl.innerHTML = `
        <table class="data-table" style="font-size:0.82rem;">
          <thead><tr><th>號</th><th>候選人（★當選）</th><th>政黨</th><th style="text-align:right;">總得票</th><th style="text-align:right;">得票率</th></tr></thead>
          <tbody>${rows}</tbody>
        </table>
      `;
    }
  }

  function renderMainTable() {
    const thead = document.getElementById('main-thead');
    const tbody = document.getElementById('main-tbody');

    if (currentRace === 'council' && currentEd === 0) {
      filterAdminEl.hidden = true;
      sortSelectEl.hidden = true;
      thead.innerHTML = `
        <tr>
          <th>選區</th>
          <th>類型</th>
          <th>涵蓋行政區</th>
          <th style="text-align:right;">應選</th>
          <th style="text-align:right;">選舉人數</th>
          <th style="text-align:right;">有效票</th>
          <th style="text-align:right;">投票率</th>
          <th>最高票當選人</th>
        </tr>
      `;
      tbody.innerHTML = indexData.districts.map((d) => `
        <tr style="cursor:pointer;" data-ed="${d.edNo}">
          <td><strong>第 ${d.edNo} 選舉區</strong></td>
          <td>${esc(d.type)}</td>
          <td style="font-size:0.8rem;">${esc(d.adminDistricts.join('、'))}</td>
          <td style="text-align:right;">${d.seats}</td>
          <td style="text-align:right;">${fmtNum(d.eligible)}</td>
          <td style="text-align:right;">${fmtNum(d.validVotes)}</td>
          <td style="text-align:right;">${d.turnout.toFixed(2)}%</td>
          <td>${esc(d.topCandidate.name)}（${fmtNum(d.topCandidate.votes)} / ${d.topCandidate.voteShare}%）</td>
        </tr>
      `).join('');
      tbody.querySelectorAll('tr').forEach((tr) => {
        tr.addEventListener('click', () => switchCouncilEd(Number(tr.dataset.ed)));
      });
      return;
    }

    const activeData = getActiveSingleRaceData();
    if (!activeData) return;

    filterAdminEl.hidden = false;
    sortSelectEl.hidden = false;

    const adminFilter = filterAdminEl.value;
    let rows = activeData.villages.filter((v) => adminFilter === 'all' || v.district === adminFilter);
    const sortMode = sortSelectEl.value;
    if (sortMode === 'turnout_desc') {
      rows = [...rows].sort((a, b) => b.turnout - a.turnout);
    } else if (sortMode === 'valid_desc') {
      rows = [...rows].sort((a, b) => b.valid - a.valid);
    }

    thead.innerHTML = `
      <tr>
        <th>行政區</th>
        <th>村里</th>
        <th style="text-align:right;">選舉人</th>
        <th style="text-align:right;">有效票</th>
        <th style="text-align:right;">投票率</th>
        ${activeData.candidates.map((c) => `<th style="text-align:right;white-space:nowrap;">${c.ballotNo}.${esc(c.name)}</th>`).join('')}
      </tr>
    `;

    tbody.innerHTML = rows.slice(0, 300).map((v) => {
      const key = `${v.district}|${v.village}`;
      const valid = v.valid || 1;
      return `
        <tr data-key="${esc(key)}" style="cursor:pointer;${key === selectedVillageKey ? 'background:#fefce8;' : ''}">
          <td>${esc(v.district)}</td>
          <td><strong>${esc(v.village)}</strong></td>
          <td style="text-align:right;">${fmtNum(v.eligible)}</td>
          <td style="text-align:right;">${fmtNum(v.valid)}</td>
          <td style="text-align:right;">${v.turnout.toFixed(2)}%</td>
          ${v.votes.map((n) => `<td style="text-align:right;font-size:0.78rem;">${fmtNum(n)}<br><span style="color:#64748b;">${(n / valid * 100).toFixed(1)}%</span></td>`).join('')}
        </tr>
      `;
    }).join('');

    tbody.querySelectorAll('tr').forEach((tr) => {
      tr.addEventListener('click', () => {
        selectedVillageKey = tr.dataset.key;
        updateMapColors();
        renderDetailPanel();
        renderMainTable();
      });
    });
  }

  function handleMapVillageClick(key) {
    const vIdx = indexData.villages[key];
    if (!vIdx) return;
    if (currentRace === 'council' && currentEd >= 1 && currentEd <= 11 && vIdx.ed !== currentEd) {
      switchCouncilEd(vIdx.ed, key);
    } else {
      selectedVillageKey = key;
      updateMapColors();
      renderDetailPanel();
      renderMainTable();
    }
  }

  async function ensureDistrictLoaded(edNo) {
    if (districtCache.has(edNo)) return districtCache.get(edNo);
    const res = await fetch(`data/kaohsiung-d${String(edNo).padStart(2, '0')}-2026.json`);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    districtCache.set(edNo, data);
    return data;
  }

  function populateAdminFilter(adminList) {
    filterAdminEl.innerHTML = '<option value="all">全部行政區</option>';
    for (const ad of adminList) {
      const o = document.createElement('option');
      o.value = ad;
      o.textContent = ad;
      filterAdminEl.appendChild(o);
    }
  }

  async function switchRace(race, villageKey = null, edOverride = null) {
    currentRace = race;
    selectedVillageKey = villageKey;
    btnRaceMayor.classList.toggle('is-active', race === 'mayor');
    btnRaceCouncil.classList.toggle('is-active', race === 'council');

    councilViewToggle.hidden = race !== 'council';
    edSelectWrap.style.display = race === 'council' ? 'inline-flex' : 'none';

    if (race === 'mayor') {
      document.getElementById('map-panel-title').textContent = '2026 高雄市長選舉・全 893 里得票地圖';
      populateAdminFilter(mayorData.district.adminDistricts);
      populateColorSelect(mayorData);
      updateKPIs(mayorData);
      if (!villageKey) {
        setTargetViewBox(fullCityVB);
      }
      updateMapColors();
      renderDetailPanel();
      renderMainTable();
      return;
    }

    const targetEd = edOverride !== null ? edOverride : currentEd;
    await switchCouncilEd(targetEd, villageKey);
  }

  async function switchCouncilEd(edNo, villageKeyToSelect = null) {
    currentEd = edNo;
    selectedVillageKey = villageKeyToSelect;
    edSelectEl.value = String(edNo);

    btnModeCity.classList.toggle('is-active', edNo === 0);
    btnModeDistrict.classList.toggle('is-active', edNo > 0);

    if (edNo === 0) {
      document.getElementById('map-panel-title').textContent = '全高雄市 893 里議員得票互動地圖';
      populateColorSelect(null);
      updateKPIs(null);
      setTargetViewBox(fullCityVB);
      updateMapColors();
      renderDetailPanel();
      renderMainTable();
      return;
    }

    const dData = await ensureDistrictLoaded(edNo);
    document.getElementById('map-panel-title').textContent = `${dData.district.name} 互動地圖`;
    populateAdminFilter(dData.district.adminDistricts);
    populateColorSelect(dData);
    updateKPIs(dData);
    setTargetViewBox(edBBoxes[edNo] || fullCityVB);
    updateMapColors();
    renderDetailPanel();
    renderMainTable();
  }

  function setupSearch() {
    const allVillages = Object.values(indexData.villages);
    searchInputEl.addEventListener('input', () => {
      const q = searchInputEl.value.trim().replace(/\s+/g, '');
      if (!q) {
        searchResultsEl.hidden = true;
        return;
      }
      const matches = allVillages.filter((v) => `${v.district}${v.village}`.includes(q)).slice(0, 15);
      if (!matches.length) {
        searchResultsEl.innerHTML = '<div style="padding:10px 12px;font-size:0.82rem;color:#64748b;">查無符合村里</div>';
        searchResultsEl.hidden = false;
        return;
      }
      searchResultsEl.innerHTML = matches.map((v) => `
        <button type="button" class="kh-search-item" data-ed="${v.ed}" data-key="${esc(v.district + '|' + v.village)}">
          <span><strong>${esc(v.district)} ${esc(v.village)}</strong></span>
          <span class="kh-ed-badge">第 ${v.ed} 選區</span>
        </button>
      `).join('');
      searchResultsEl.hidden = false;
      searchResultsEl.querySelectorAll('.kh-search-item').forEach((btn) => {
        btn.addEventListener('click', () => {
          searchResultsEl.hidden = true;
          searchInputEl.value = '';
          const key = btn.dataset.key;
          const ed = Number(btn.dataset.ed);
          if (currentRace === 'mayor') {
            selectedVillageKey = key;
            setTargetViewBox(edBBoxes[ed] || fullCityVB);
            updateMapColors();
            renderDetailPanel();
            renderMainTable();
          } else {
            switchCouncilEd(ed, key);
          }
        });
      });
    });

    document.addEventListener('click', (e) => {
      if (!e.target.closest('.kh-search-wrap')) {
        searchResultsEl.hidden = true;
      }
    });
  }

  function exportCSV() {
    let lines = [];
    let filename = 'kaohsiung-2026.csv';
    if (currentRace === 'council' && currentEd === 0) {
      filename = 'kaohsiung-council-districts-2026.csv';
      lines.push(['選區', '類型', '涵蓋行政區', '應選席次', '選舉人數', '有效票', '投票率(%)', '最高票當選人', '最高票數'].join(','));
      for (const d of indexData.districts) {
        lines.push([
          `第${d.edNo}選舉區`, d.type, `"${d.adminDistricts.join('、')}"`,
          d.seats, d.eligible, d.validVotes, d.turnout, d.topCandidate.name, d.topCandidate.votes,
        ].join(','));
      }
    } else {
      const activeData = getActiveSingleRaceData();
      if (!activeData) return;
      filename = currentRace === 'mayor'
        ? 'kaohsiung-mayor-villages-2026.csv'
        : `kaohsiung-council-d${String(currentEd).padStart(2, '0')}-2026.csv`;
      lines.push(['行政區', '村里', '選舉人數', '投票數', '有效票', '投票率(%)', ...activeData.candidates.map((c) => `${c.ballotNo}.${c.name}`)].join(','));
      for (const v of activeData.villages) {
        lines.push([v.district, v.village, v.eligible, v.total, v.valid, v.turnout, ...v.votes].join(','));
      }
    }
    const blob = new Blob(['\uFEFF' + lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = filename;
    a.click();
  }

  async function init() {
    const [idxRes, geoRes, mayorRes] = await Promise.all([
      fetch('data/kaohsiung-2026-index.json'),
      fetch('data/kaohsiung-villages-2026.geojson'),
      fetch('data/kaohsiung-mayor-2026.json'),
    ]);
    indexData = await idxRes.json();
    geoData = await geoRes.json();
    mayorData = await mayorRes.json();

    const regGroup = document.getElementById('ed-opt-regional');
    const indGroup = document.getElementById('ed-opt-indigenous');
    for (const d of indexData.districts) {
      const o = document.createElement('option');
      o.value = String(d.edNo);
      o.textContent = `${d.name}（${d.seats}席）`;
      (d.edNo <= 11 ? regGroup : indGroup).appendChild(o);
    }

    initProjectionAndMap();
    setupPanZoom();
    setupSearch();

    btnRaceMayor.addEventListener('click', () => switchRace('mayor', selectedVillageKey));
    btnRaceCouncil.addEventListener('click', () => switchRace('council', selectedVillageKey));
    btnModeCity.addEventListener('click', () => switchCouncilEd(0));
    btnModeDistrict.addEventListener('click', () => switchCouncilEd(currentEd > 0 ? currentEd : 4));
    edSelectEl.addEventListener('change', () => switchCouncilEd(Number(edSelectEl.value)));
    colorSelectEl.addEventListener('change', () => {
      currentColorMode = colorSelectEl.value;
      updateMapColors();
    });
    filterAdminEl.addEventListener('change', renderMainTable);
    sortSelectEl.addEventListener('change', renderMainTable);
    document.getElementById('btn-export-csv').addEventListener('click', exportCSV);

    const params = new URLSearchParams(window.location.search);
    const paramRace = params.get('race');
    const paramEd = Number(params.get('ed') || 0);
    const paramV = params.get('v') || null;
    if (paramRace === 'council' || paramEd > 0) {
      await switchRace('council', paramV, paramEd >= 1 && paramEd <= 15 ? paramEd : 0);
    } else {
      await switchRace('mayor', paramV);
    }
  }

  init().catch((err) => {
    console.error(err);
    document.getElementById('detail-body').innerHTML = `<p style="color:#b91c1c;">載入失敗：${esc(err.message)}</p>`;
  });
})();
