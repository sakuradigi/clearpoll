(() => {
  'use strict';

  const SVG_W = 1200;
  const SVG_H = 620;
  const PARTY_COLORS = {
    KMT: '#2563eb',
    DPP: '#16a34a',
    TPP: '#0891b2',
    NPP: '#eab308',
    TSP: '#b45309',
    SDP: '#be185d',
    NP: '#ca8a04',
    NPSU: '#6366f1',
    IND: '#64748b',
  };

  const CITIES = {
    taipei: {
      name: '臺北市',
      prefix: 'taipei',
      regionalEds: 6,
      totalEds: 8,
      metroEds: new Set([3, 4, 5, 6]),
      placeholder: '🔍 搜尋臺北市行政區或里名（例如：大安 新龍、萬華 糖廍…）',
    },
    newtaipei: {
      name: '新北市',
      prefix: 'newtaipei',
      regionalEds: 11,
      totalEds: 13,
      metroEds: new Set([3, 4, 5, 6, 7]),
      placeholder: '🔍 搜尋新北市行政區或里名（例如：板橋 新埔、新莊 中原…）',
    },
    taoyuan: {
      name: '桃園市',
      prefix: 'taoyuan',
      regionalEds: 12,
      totalEds: 14,
      metroEds: new Set([1, 2, 3, 7, 8]),
      placeholder: '🔍 搜尋桃園市行政區或里名（例如：桃園 藝文、中壢 青埔…）',
    },
    taichung: {
      name: '臺中市',
      prefix: 'taichung',
      regionalEds: 14,
      totalEds: 17,
      metroEds: new Set([6, 7, 8, 9, 10, 11]),
      placeholder: '🔍 搜尋臺中市行政區或里名（例如：西屯 惠來、北屯 廍子…）',
    },
    tainan: {
      name: '臺南市',
      prefix: 'tainan',
      regionalEds: 11,
      totalEds: 13,
      metroEds: new Set([6, 7, 8, 9, 10]),
      placeholder: '🔍 搜尋臺南市行政區或里名（例如：永康 東橋、東區 崇學…）',
    },
    kaohsiung: {
      name: '高雄市',
      prefix: 'kaohsiung',
      regionalEds: 11,
      totalEds: 15,
      metroEds: new Set([4, 6, 7, 8, 9, 10]),
      placeholder: '🔍 搜尋高雄市行政區或里名（例如：左營 高鐵、鳳山 文山…）',
    },
  };

  const cityCache = new Map(); // cityKey -> { indexData, geoData, mayorData, districtCache: Map }

  let currentCity = 'kaohsiung';
  let currentRace = 'mayor'; // 'mayor' | 'council'
  let currentEd = 0; // 0 = city-wide (council), 1..totalEds = specific district
  let selectedVillageKey = null; // "行政區|村里"
  let selectedDistrictName = null; // "行政區"
  let mapLevel = 'village'; // 'district' | 'village'
  let currentColorMode = 'party';
  const expandedDistricts = new Set();
  let summarySort = { key: null, dir: 'desc' };
  let accordionSort = { key: null, dir: 'desc' };
  let subtableSort = { key: null, dir: 'desc' };
  let candSortMetric = 'votes'; // 'votes' | 'pct'

  // Map state
  let fullCityVB = { x: 0, y: 0, w: SVG_W, h: SVG_H };
  let metroCoreVB = { x: 0, y: 0, w: SVG_W, h: SVG_H };
  let edBBoxes = {};
  let adminBBoxes = {};
  let baseVB = { x: 0, y: 0, w: SVG_W, h: SVG_H };
  let viewBox = { x: 0, y: 0, w: SVG_W, h: SVG_H };
  const pathEls = new Map();
  const distPathEls = new Map();

  // DOM refs
  const svgEl = document.getElementById('kh-map-svg');
  const tooltipEl = document.getElementById('map-tooltip');
  const btnCityTaipei = document.getElementById('btn-city-taipei');
  const btnCityNewTaipei = document.getElementById('btn-city-newtaipei');
  const btnCityTaoyuan = document.getElementById('btn-city-taoyuan');
  const btnCityTaichung = document.getElementById('btn-city-taichung');
  const btnCityTainan = document.getElementById('btn-city-tainan');
  const btnCityKaohsiung = document.getElementById('btn-city-kaohsiung');
  const btnRaceMayor = document.getElementById('btn-race-mayor');
  const btnRaceCouncil = document.getElementById('btn-race-council');
  const edSelectWrap = document.getElementById('ed-select-wrap');
  const edSelectEl = document.getElementById('ed-select');
  const colorSelectEl = document.getElementById('map-color-select');
  const searchInputEl = document.getElementById('village-search');
  const searchResultsEl = document.getElementById('village-search-results');
  const selectedDrawerEl = document.getElementById('selected-village-card');
  const sortSelectEl = document.getElementById('sort-select');
  const btnMetricVotes = document.getElementById('btn-metric-votes');
  const btnMetricPct = document.getElementById('btn-metric-pct');
  const btnLevelDistrict = document.getElementById('btn-level-district');
  const btnLevelVillage = document.getElementById('btn-level-village');

  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  }[c]));

  const fmtNum = (n) => Number(n || 0).toLocaleString('zh-TW');

  function colorForParty(code) {
    return PARTY_COLORS[code] || PARTY_COLORS.IND;
  }

  function getTieredPartyColor(topPartyCode, topSharePct, marginPct) {
    if (marginPct < 2) {
      return '#e5e7eb'; // 幾近平手（差距 < 2%）：灰白色
    }
    const tiers = {
      KMT: ['#bfdbfe', '#60a5fa', '#2563eb', '#1e3a8a'],
      DPP: ['#bbf7d0', '#4ade80', '#16a34a', '#14532d'],
      TPP: ['#cffafe', '#22d3ee', '#0891b2', '#164e63'],
      OTHER: ['#cbd5e1', '#94a3b8', '#475569', '#1e293b'],
    };
    const pal = tiers[topPartyCode] || tiers.OTHER;
    if (topSharePct >= 65) return pal[3];
    if (topSharePct >= 58) return pal[2];
    if (topSharePct >= 52) return pal[1];
    return pal[0];
  }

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

  function syncUrl() {
    const u = new URL(window.location.href);
    u.searchParams.set('city', currentCity);
    u.searchParams.set('race', currentRace);
    if (currentRace === 'council' && currentEd > 0) {
      u.searchParams.set('ed', String(currentEd));
    } else {
      u.searchParams.delete('ed');
    }
    if (selectedVillageKey) {
      u.searchParams.set('v', selectedVillageKey);
    } else {
      u.searchParams.delete('v');
    }
    if (mapLevel === 'district') {
      u.searchParams.set('level', 'district');
    } else {
      u.searchParams.delete('level');
    }
    window.history.replaceState({}, '', u.toString());
  }

  function applyViewBox() {
    svgEl.setAttribute('viewBox', `${viewBox.x.toFixed(2)} ${viewBox.y.toFixed(2)} ${viewBox.w.toFixed(2)} ${viewBox.h.toFixed(2)}`);
    const zoomRatio = viewBox.w / SVG_W;
    svgEl.style.setProperty('--kh-label-size', `${(14.5 * zoomRatio).toFixed(2)}px`);
    svgEl.style.setProperty('--kh-label-stroke', `${(3.2 * zoomRatio).toFixed(2)}px`);
  }

  function setTargetViewBox(vb) {
    baseVB = { ...vb };
    viewBox = { ...vb };
    applyViewBox();
  }

  function zoomAround(cxRatio, cyRatio, factor) {
    const newW = Math.max(36, Math.min(SVG_W * 1.15, viewBox.w * factor));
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

  async function loadCityBundle(cityKey) {
    if (cityCache.has(cityKey)) return cityCache.get(cityKey);
    const cfg = CITIES[cityKey];
    const [idxRes, geoRes, distGeoRes, mayorRes] = await Promise.all([
      fetch(`data/${cfg.prefix}-2026-index.json`),
      fetch(`data/${cfg.prefix}-villages-2026.geojson`),
      fetch(`data/${cfg.prefix}-districts-2026.geojson`),
      fetch(`data/${cfg.prefix}-mayor-2026.json`),
    ]);
    if (!idxRes.ok || !geoRes.ok || !distGeoRes.ok || !mayorRes.ok) {
      throw new Error(`無法載入 ${cfg.name} 資料`);
    }
    const bundle = {
      indexData: await idxRes.json(),
      geoData: await geoRes.json(),
      districtGeoData: await distGeoRes.json(),
      mayorData: await mayorRes.json(),
      districtCache: new Map(),
    };
    cityCache.set(cityKey, bundle);
    return bundle;
  }

  async function ensureCouncilDistrictLoaded(cityKey, edNo) {
    const bundle = await loadCityBundle(cityKey);
    if (bundle.districtCache.has(edNo)) return bundle.districtCache.get(edNo);
    const cfg = CITIES[cityKey];
    const res = await fetch(`data/${cfg.prefix}-d${String(edNo).padStart(2, '0')}-2026.json`);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    bundle.districtCache.set(edNo, data);
    return data;
  }

  function renderCityMapGeometry() {
    const bundle = cityCache.get(currentCity);
    const cfg = CITIES[currentCity];
    const geoData = bundle.geoData;

    svgEl.innerHTML = '';
    pathEls.clear();
    distPathEls.clear();
    edBBoxes = {};
    adminBBoxes = {};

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
    const pad = 24;
    const scale = Math.min((SVG_W - pad * 2) / spanX, (SVG_H - pad * 2) / spanY);
    const offX = (SVG_W - spanX * scale) / 2;
    const offY = (SVG_H - spanY * scale) / 2;

    const project = ([lon, lat]) => [
      offX + (lon - minLon) * cosLat * scale,
      offY + (maxLat - lat) * scale,
    ];

    const vilLayer = document.createElementNS('http://www.w3.org/2000/svg', 'g');
    vilLayer.id = 'layer-villages';
    const distLayer = document.createElementNS('http://www.w3.org/2000/svg', 'g');
    distLayer.id = 'layer-districts';

    const edRawBoxes = {};
    const adminRawBoxes = {};
    const metroBox = { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity };

    const frag = document.createDocumentFragment();
    for (const feat of geoData.features) {
      const { district, village, ed } = feat.properties;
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

      if (!adminRawBoxes[district]) {
        adminRawBoxes[district] = { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity };
      }
      const ab = adminRawBoxes[district];
      ab.minX = Math.min(ab.minX, fMinX);
      ab.minY = Math.min(ab.minY, fMinY);
      ab.maxX = Math.max(ab.maxX, fMaxX);
      ab.maxY = Math.max(ab.maxY, fMaxY);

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

      if (cfg.metroEds.has(ed)) {
        metroBox.minX = Math.min(metroBox.minX, fMinX);
        metroBox.minY = Math.min(metroBox.minY, fMinY);
        metroBox.maxX = Math.max(metroBox.maxX, fMaxX);
        metroBox.maxY = Math.max(metroBox.maxY, fMaxY);
      }

      const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
      path.setAttribute('d', dParts.join(' '));
      path.setAttribute('class', 'd4-vil-path');
      path.dataset.key = key;
      path.dataset.ed = String(ed);
      frag.appendChild(path);
      pathEls.set(key, path);
    }
    vilLayer.appendChild(frag);

    const distFrag = document.createDocumentFragment();
    const labelFrag = document.createDocumentFragment();
    for (const feat of bundle.districtGeoData.features) {
      const { district, ed, labelPt } = feat.properties;
      const rings = feat.geometry.type === 'Polygon'
        ? feat.geometry.coordinates
        : feat.geometry.coordinates.flat();
      const dParts = [];
      for (const ring of rings) {
        const pts = ring.map(project);
        dParts.push('M' + pts.map(([x, y]) => `${x.toFixed(2)},${y.toFixed(2)}`).join('L') + 'Z');
      }
      const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
      path.setAttribute('d', dParts.join(' '));
      path.setAttribute('class', 'kh-dist-path');
      path.dataset.district = district;
      path.dataset.ed = String(ed);
      distFrag.appendChild(path);
      distPathEls.set(district, path);

      if (labelPt) {
        const [lx, ly] = project(labelPt);
        const txt = document.createElementNS('http://www.w3.org/2000/svg', 'text');
        txt.setAttribute('x', lx.toFixed(1));
        txt.setAttribute('y', ly.toFixed(1));
        txt.setAttribute('class', 'kh-dist-label');
        txt.textContent = district.replace('區', '');
        labelFrag.appendChild(txt);
      }
    }
    distLayer.appendChild(distFrag);
    distLayer.appendChild(labelFrag);
    svgEl.appendChild(vilLayer);
    svgEl.appendChild(distLayer);
    applyMapLevelVisibility();

    const boxToVB = (b, padRatio = 0.08) => {
      const bw = Math.max(12, b.maxX - b.minX);
      const bh = Math.max(12, b.maxY - b.minY);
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
    for (const [dName, b] of Object.entries(adminRawBoxes)) {
      adminBBoxes[dName] = boxToVB(b, 0.1);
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
      if (mapLevel === 'district') {
        const dTarget = e.target.closest('.kh-dist-path');
        if (!dTarget) {
          tooltipEl.hidden = true;
          return;
        }
        showDistrictTooltip(dTarget.dataset.district, e);
      } else {
        const target = e.target.closest('.d4-vil-path');
        if (!target) {
          tooltipEl.hidden = true;
          return;
        }
        showTooltip(target.dataset.key, e);
      }
    });

    svgEl.addEventListener('pointerup', (e) => {
      if (!isPanning) return;
      isPanning = false;
      svgEl.classList.remove('is-panning');
      if (movedDist < 5) {
        if (mapLevel === 'district') {
          const dTarget = document.elementFromPoint(e.clientX, e.clientY)?.closest('.kh-dist-path');
          if (dTarget) {
            handleMapDistrictClick(dTarget.dataset.district);
          }
        } else {
          const target = document.elementFromPoint(e.clientX, e.clientY)?.closest('.d4-vil-path');
          if (target) {
            handleMapVillageClick(target.dataset.key);
          }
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
    const bundle = cityCache.get(currentCity);
    if (!bundle) return null;
    if (currentRace === 'mayor') return bundle.mayorData;
    if (currentEd > 0 && bundle.districtCache.has(currentEd)) {
      return bundle.districtCache.get(currentEd);
    }
    return null;
  }

  function applyMapLevelVisibility() {
    const vilLayer = document.getElementById('layer-villages');
    const distLayer = document.getElementById('layer-districts');
    if (vilLayer) vilLayer.style.display = mapLevel === 'village' ? '' : 'none';
    if (distLayer) distLayer.style.display = mapLevel === 'district' ? '' : 'none';
    btnLevelDistrict.classList.toggle('is-active', mapLevel === 'district');
    btnLevelVillage.classList.toggle('is-active', mapLevel === 'village');
  }

  function showDistrictTooltip(distName, e) {
    const groups = buildDistrictAggregates();
    const g = groups.find((x) => x.district === distName);
    const bundle = cityCache.get(currentCity);
    const feat = bundle?.districtGeoData?.features.find((f) => f.properties.district === distName);
    if (!g && !feat) {
      tooltipEl.hidden = true;
      return;
    }
    const stageRect = svgEl.parentElement.getBoundingClientRect();
    const edNo = feat?.properties?.ed || 0;
    let html = `<strong>${esc(distName)}</strong>（${g ? g.villages.length : feat.properties.villageCount} 里${edNo ? `・第 ${edNo} 選區` : ''}）<br>`;
    const activeData = getActiveSingleRaceData();

    if (!g) {
      html += '非本選區範圍';
    } else if (currentRace === 'council' && currentEd === 0) {
      html += `藍 ${g.kmtShare.toFixed(1)}%・綠 ${g.dppShare.toFixed(1)}%<br>`;
      html += `有效票 ${fmtNum(g.valid)}｜投票率 ${g.turnout.toFixed(2)}%`;
    } else if (activeData) {
      const valid = g.valid || 1;
      if (currentColorMode.startsWith('cand:')) {
        const ci = Number(currentColorMode.split(':')[1]);
        const cand = activeData.candidates[ci];
        html += `${esc(cand.name)}：<strong>${fmtNum(g.votes[ci])} 票（${(g.votes[ci] / valid * 100).toFixed(2)}%）</strong><br>`;
      } else {
        const top2 = activeData.candidates
          .map((c, i) => ({ name: c.name, pct: g.votes[i] / valid * 100 }))
          .sort((a, b) => b.pct - a.pct)
          .slice(0, 2);
        html += `${esc(top2[0].name)} ${top2[0].pct.toFixed(1)}%・${esc(top2[1].name)} ${top2[1].pct.toFixed(1)}%<br>`;
      }
      html += `有效票 ${fmtNum(g.valid)}｜投票率 ${g.turnout.toFixed(2)}%`;
    }
    tooltipEl.innerHTML = html;
    tooltipEl.hidden = false;
    const left = Math.min(stageRect.width - 240, Math.max(8, e.clientX - stageRect.left + 12));
    const top = Math.min(stageRect.height - 90, Math.max(8, e.clientY - stageRect.top + 12));
    tooltipEl.style.left = `${left}px`;
    tooltipEl.style.top = `${top}px`;
  }

  function showTooltip(key, e) {
    const bundle = cityCache.get(currentCity);
    const vIdx = bundle?.indexData.villages[key];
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
          const ranked = activeData.candidates
            .map((c, i) => ({ name: c.name, pct: (dv.votes[i] / valid * 100) }))
            .sort((a, b) => b.pct - a.pct)
            .slice(0, 2);
          html += `${esc(ranked[0].name)} ${ranked[0].pct.toFixed(1)}%・${esc(ranked[1].name)} ${ranked[1].pct.toFixed(1)}%<br>`;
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
    const left = Math.min(stageRect.width - 240, Math.max(8, e.clientX - stageRect.left + 12));
    const top = Math.min(stageRect.height - 90, Math.max(8, e.clientY - stageRect.top + 12));
    tooltipEl.style.left = `${left}px`;
    tooltipEl.style.top = `${top}px`;
  }

  function updateMapColors() {
    const bundle = cityCache.get(currentCity);
    const cfg = CITIES[currentCity];
    const indexData = bundle.indexData;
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
        if (mapLevel === 'district') {
          const groups = buildDistrictAggregates();
          const pcts = groups.map((g) => (g.valid > 0 ? g.votes[candIdx] / g.valid * 100 : 0));
          candMin = pcts.length ? Math.min(...pcts) : 0;
          candMax = pcts.length ? Math.max(...pcts, candMin + 1) : 40;
        } else {
          const pcts = activeData.villages.map((v) => (v.valid > 0 ? v.votes[candIdx] / v.valid * 100 : 0));
          candMin = Math.min(...pcts);
          candMax = Math.max(...pcts, candMin + 1);
        }
      }
    }

    if (mapLevel === 'district') {
      const groups = buildDistrictAggregates();
      const groupMap = new Map(groups.map((g) => [g.district, g]));
      for (const [dName, path] of distPathEls.entries()) {
        const g = groupMap.get(dName);
        path.classList.toggle('is-selected', dName === selectedDistrictName);
        const inScope = Boolean(g);
        path.classList.toggle('is-dimmed', !inScope);

        let fill = '#cbd5e1';
        if (inScope) {
          if (currentRace === 'council' && currentEd === 0) {
            const indShare = Math.max(0, 100 - g.kmtShare - g.dppShare);
            if (currentColorMode === 'party_tier') {
              const shares = [
                ['KMT', g.kmtShare],
                ['DPP', g.dppShare],
                ['IND', indShare],
              ].sort((a, b) => b[1] - a[1]);
              const margin = Math.max(0, shares[0][1] - shares[1][1]);
              fill = getTieredPartyColor(shares[0][0], shares[0][1], margin);
            } else if (currentColorMode === 'turnout') {
              fill = lerpColor('#fef3c7', '#0f766e', (g.turnout - 48) / 28);
            } else if (currentColorMode === 'kmt') {
              fill = lerpColor('#eff6ff', '#1d4ed8', g.kmtShare / 65);
            } else if (currentColorMode === 'dpp') {
              fill = lerpColor('#f0fdf4', '#15803d', g.dppShare / 65);
            } else {
              const topCode = g.kmtShare >= g.dppShare && g.kmtShare >= indShare
                ? 'KMT' : (g.dppShare >= indShare ? 'DPP' : 'IND');
              fill = lerpColor('#ffffff', colorForParty(topCode), 0.72);
            }
          } else if (activeData) {
            const valid = g.valid || 1;
            if (candIdx >= 0) {
              const pct = g.votes[candIdx] / valid * 100;
              const partyHex = colorForParty(activeData.candidates[candIdx].partyCode);
              fill = lerpColor('#f1f5f9', partyHex, (pct - candMin) / (candMax - candMin));
            } else if (currentColorMode === 'turnout') {
              fill = lerpColor('#fef3c7', '#0f766e', (g.turnout - 48) / 28);
            } else if (currentColorMode === 'party_tier') {
              if (currentRace === 'mayor') {
                const ranked = g.votes
                  .map((n, i) => ({ code: activeData.candidates[i].partyCode, pct: n / valid * 100 }))
                  .sort((a, b) => b.pct - a.pct);
                const margin = ranked.length > 1 ? Math.max(0, ranked[0].pct - ranked[1].pct) : ranked[0].pct;
                fill = getTieredPartyColor(ranked[0].code, ranked[0].pct, margin);
              } else {
                const pSum = {};
                g.votes.forEach((n, i) => {
                  const pc = activeData.candidates[i].partyCode;
                  pSum[pc] = (pSum[pc] || 0) + n / valid * 100;
                });
                const ranked = Object.entries(pSum).sort((a, b) => b[1] - a[1]);
                const margin = ranked.length > 1 ? Math.max(0, ranked[0][1] - ranked[1][1]) : ranked[0][1];
                fill = getTieredPartyColor(ranked[0][0], ranked[0][1], margin);
              }
            } else {
              let topI = 0;
              for (let i = 1; i < g.votes.length; i++) {
                if (g.votes[i] > g.votes[topI]) topI = i;
              }
              fill = lerpColor('#ffffff', colorForParty(activeData.candidates[topI].partyCode), 0.76);
            }
          }
        }
        path.style.fill = fill;
      }
      updateLegend(activeData, candIdx, candMin, candMax);
      return;
    }

    for (const [key, path] of pathEls.entries()) {
      const vIdx = indexData.villages[key];
      const edNo = Number(path.dataset.ed);
      path.classList.toggle('is-selected', key === selectedVillageKey);

      let inScope = true;
      if (currentRace === 'council') {
        if (currentEd > 0 && currentEd <= cfg.regionalEds) {
          inScope = edNo === currentEd;
        } else if (currentEd > cfg.regionalEds && activeData) {
          inScope = dVillageMap.has(key);
        }
      }
      path.classList.toggle('is-dimmed', !inScope);

      let fill = '#cbd5e1';
      if (currentRace === 'council' && currentEd === 0) {
        if (vIdx) {
          if (currentColorMode === 'party_tier') {
            const shares = [
              ['KMT', vIdx.kmtShare],
              ['DPP', vIdx.dppShare],
              ['IND', vIdx.indShare],
            ].sort((a, b) => b[1] - a[1]);
            const margin = Math.max(0, shares[0][1] - shares[1][1]);
            fill = getTieredPartyColor(shares[0][0], shares[0][1], margin);
          } else if (currentColorMode === 'party') {
            fill = lerpColor('#ffffff', colorForParty(vIdx.topPartyCode), 0.72);
          } else if (currentColorMode === 'turnout') {
            fill = lerpColor('#fef3c7', '#0f766e', (vIdx.turnout - 48) / 28);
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
            fill = lerpColor('#fef3c7', '#0f766e', (dv.turnout - 48) / 28);
          } else if (currentColorMode === 'party_tier') {
            const valid = dv.valid || 1;
            if (currentRace === 'mayor') {
              const ranked = dv.votes
                .map((n, i) => ({ code: activeData.candidates[i].partyCode, pct: n / valid * 100 }))
                .sort((a, b) => b.pct - a.pct);
              const margin = ranked.length > 1 ? Math.max(0, ranked[0].pct - ranked[1].pct) : ranked[0].pct;
              fill = getTieredPartyColor(ranked[0].code, ranked[0].pct, margin);
            } else {
              const pSum = {};
              dv.votes.forEach((n, i) => {
                const pc = activeData.candidates[i].partyCode;
                pSum[pc] = (pSum[pc] || 0) + n / valid * 100;
              });
              const ranked = Object.entries(pSum).sort((a, b) => b[1] - a[1]);
              const margin = ranked.length > 1 ? Math.max(0, ranked[0][1] - ranked[1][1]) : ranked[0][1];
              fill = getTieredPartyColor(ranked[0][0], ranked[0][1], margin);
            }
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
    const tierRampHtml = `
      <span class="kh-legend-ramp">
        <span>著色：藍綠得票率層級（</span>
        <span class="kh-legend-swatches" aria-hidden="true">
          <span style="background:#1e3a8a;" title="藍 ≥65%"></span>
          <span style="background:#2563eb;" title="藍 58-65%"></span>
          <span style="background:#60a5fa;" title="藍 52-58%"></span>
          <span style="background:#bfdbfe;" title="藍 <52%"></span>
          <span style="background:#e5e7eb;" title="平手 <2%差"></span>
          <span style="background:#bbf7d0;" title="綠 <52%"></span>
          <span style="background:#4ade80;" title="綠 52-58%"></span>
          <span style="background:#16a34a;" title="綠 58-65%"></span>
          <span style="background:#14532d;" title="綠 ≥65%"></span>
        </span>
        <span>深藍 ≥65%｜淺藍｜平手灰白(&lt;2%差)｜淺綠｜深綠 ≥65%）</span>
      </span>`;

    if (currentRace === 'council' && currentEd === 0) {
      if (currentColorMode === 'party_tier') {
        el.innerHTML = tierRampHtml;
      } else if (currentColorMode === 'party') {
        el.innerHTML = '著色：里內議員政黨總得票最高者（<span style="color:#2563eb;font-weight:700;">■ 藍</span> / <span style="color:#16a34a;font-weight:700;">■ 綠</span> / <span style="color:#64748b;font-weight:700;">■ 無黨及其他</span>）';
      } else if (currentColorMode === 'turnout') {
        el.textContent = '著色：各里投票率（淺黃 48% → 深青 76%+）';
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
      } else if (currentColorMode === 'party_tier') {
        el.innerHTML = tierRampHtml;
      } else {
        el.textContent = currentRace === 'mayor'
          ? '著色：各里市長最高票候選人所屬政黨（藍／綠／其他）'
          : '著色：各里議員最高票候選人所屬政黨';
      }
    }
  }

  function populateColorSelect(activeData) {
    colorSelectEl.innerHTML = '';
    if (currentRace === 'council' && currentEd === 0) {
      const opts = [
        ['party', '里內最大政黨（藍／綠／無）'],
        ['party_tier', '藍綠得票率層級（分級深淺・平手灰白）'],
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
      if (!['party', 'party_tier', 'turnout', 'kmt', 'dpp'].includes(currentColorMode)) {
        currentColorMode = 'party';
      }
      colorSelectEl.value = currentColorMode;
    } else if (activeData) {
      const baseOpts = [
        ['party', currentRace === 'mayor' ? '該里市長勝出政黨' : '該里議員最高票政黨'],
        ['party_tier', '藍綠得票率層級（分級深淺・平手灰白）'],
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
    const bundle = cityCache.get(currentCity);
    const cfg = CITIES[currentCity];
    const indexData = bundle.indexData;
    const mayorData = bundle.mayorData;

    if (currentRace === 'mayor') {
      const d = mayorData.district;
      const sorted = [...mayorData.candidates].sort((a, b) => b.votes - a.votes);
      const top1 = sorted[0];
      const top2 = sorted[1];
      document.getElementById('kpi-1-label').textContent = `2026 ${cfg.name}長選舉`;
      document.getElementById('kpi-1-value').textContent = `應選 1 席（${mayorData.candidates.length} 搶 1）`;
      document.getElementById('kpi-1-sub').textContent = `${top1.name}（${top1.partyCode}）當選・勝差 ${fmtNum(top1.votes - top2.votes)} 票`;

      document.getElementById('kpi-2-label').textContent = '全市選舉人與投票率';
      document.getElementById('kpi-2-value').textContent = `${d.turnout.toFixed(2)}%`;
      document.getElementById('kpi-2-sub').textContent = `選舉人 ${fmtNum(d.eligible)}｜有效票 ${fmtNum(d.validVotes)}`;

      document.getElementById('kpi-3-label').textContent = '前兩名得票對比';
      document.getElementById('kpi-3-value').textContent = `${top1.name} ${top1.voteShare}%`;
      document.getElementById('kpi-3-sub').textContent = `${fmtNum(top1.votes)} 票 vs ${top2.name} ${fmtNum(top2.votes)} 票（${top2.voteShare}%）`;

      document.getElementById('kpi-4-label').textContent = '行政區與村里覆蓋';
      document.getElementById('kpi-4-value').textContent = `${d.adminDistricts.length} 區 / ${d.villageCount} 里`;
      document.getElementById('kpi-4-sub').textContent = `聚合投開票所 ${fmtNum(d.stationCount)} 所（115/11/26 圖資）`;
      return;
    }

    if (currentEd === 0) {
      const cs = indexData.citySummary;
      const ps = cs.partySeats;
      const otherSeats = cs.totalSeats - (ps.KMT || 0) - (ps.DPP || 0);
      document.getElementById('kpi-1-label').textContent = `全${cfg.name}議員總席次`;
      document.getElementById('kpi-1-value').textContent = `應選 ${cs.totalSeats} 席`;
      document.getElementById('kpi-1-sub').textContent = `國民黨 ${ps.KMT || 0}・民進黨 ${ps.DPP || 0}・其他 ${otherSeats}｜共 ${cfg.totalEds} 選區`;

      document.getElementById('kpi-2-label').textContent = '區域選區選舉人與投票率';
      document.getElementById('kpi-2-value').textContent = `${cs.turnout.toFixed(2)}%`;
      document.getElementById('kpi-2-sub').textContent = `選舉人 ${fmtNum(cs.eligible)}｜有效票 ${fmtNum(cs.validVotes)}`;

      const topCity = [...indexData.districts].sort((a, b) => b.topCandidate.votes - a.topCandidate.votes)[0];
      document.getElementById('kpi-3-label').textContent = '全市最高票當選人';
      document.getElementById('kpi-3-value').textContent = `${topCity.topCandidate.name} ${fmtNum(topCity.topCandidate.votes)}`;
      document.getElementById('kpi-3-sub').textContent = `第 ${topCity.edNo} 選區・${topCity.topCandidate.party}（${topCity.topCandidate.voteShare}%）`;

      document.getElementById('kpi-4-label').textContent = '村里與選區結構';
      document.getElementById('kpi-4-value').textContent = `${fmtNum(cs.villageCount)} 里`;
      document.getElementById('kpi-4-sub').textContent = `${cs.regionalDistricts} 區域選區＋${cs.indigenousDistricts} 原住民選區（115/11/26 圖資）`;
    } else if (activeData) {
      const d = activeData.district;
      const pSeats = {};
      activeData.candidates.filter((c) => c.elected).forEach((c) => {
        pSeats[c.partyCode] = (pSeats[c.partyCode] || 0) + 1;
      });
      const seatSummary = Object.entries(pSeats).map(([k, v]) => `${k} ${v}`).join('・');
      document.getElementById('kpi-1-label').textContent = `${cfg.name} ${d.name}`;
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

  function renderSelectedDistrictDrawer() {
    if (!selectedDistrictName) {
      selectedDrawerEl.hidden = true;
      selectedDrawerEl.innerHTML = '';
      return;
    }
    const groups = buildDistrictAggregates();
    const g = groups.find((x) => x.district === selectedDistrictName);
    if (!g) {
      selectedDrawerEl.hidden = true;
      selectedDrawerEl.innerHTML = '';
      return;
    }
    const bundle = cityCache.get(currentCity);
    const feat = bundle?.districtGeoData?.features.find((f) => f.properties.district === selectedDistrictName);
    const edNo = feat?.properties?.ed || 0;
    const activeData = getActiveSingleRaceData();

    if (currentRace === 'council' && currentEd === 0) {
      const indShare = Math.max(0, 100 - g.kmtShare - g.dppShare);
      selectedDrawerEl.hidden = false;
      selectedDrawerEl.innerHTML = `
        <div class="kh-selected-drawer-header">
          <div>
            <strong style="font-size:1.05rem;">📍 ${esc(g.district)}（${g.villages.length} 里${edNo ? `・第 ${edNo} 選區` : ''}議員彙總）</strong>
            <div style="font-size:0.8rem;color:#475569;margin-top:3px;">選舉人 ${fmtNum(g.eligible)}・有效票 ${fmtNum(g.valid)}・投票率 ${g.turnout.toFixed(2)}%</div>
          </div>
          <div style="display:flex;gap:8px;flex-wrap:wrap;">
            ${edNo ? `<button type="button" id="btn-dist-drill" class="kh-btn-primary">進入第 ${edNo} 選區看候選人 →</button>` : ''}
            <button type="button" id="btn-dist-zoom-vils" class="kh-btn-secondary">🔍 切換看此區各里地圖</button>
            <button type="button" id="btn-dist-expand" class="kh-btn-secondary">📋 在下方展開此區村里</button>
            <button type="button" id="btn-dist-mayor" class="kh-btn-secondary">🔄 對照此區市長得票</button>
            <button type="button" id="btn-dist-close" class="kh-btn-secondary">✕ 關閉</button>
          </div>
        </div>
        <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(160px,1fr));gap:10px;">
          <div style="padding:10px;background:#eff6ff;border-radius:6px;">
            <div style="font-size:0.74rem;color:#1e40af;">國民黨議員合計</div>
            <strong style="font-size:1.05rem;color:#1d4ed8;">${g.kmtShare.toFixed(1)}%</strong>
          </div>
          <div style="padding:10px;background:#f0fdf4;border-radius:6px;">
            <div style="font-size:0.74rem;color:#166534;">民進黨議員合計</div>
            <strong style="font-size:1.05rem;color:#15803d;">${g.dppShare.toFixed(1)}%</strong>
          </div>
          <div style="padding:10px;background:#fff;border:1px solid #e2e8f0;border-radius:6px;">
            <div style="font-size:0.74rem;color:#475569;">無黨及其他合計</div>
            <strong style="font-size:1.05rem;color:#334155;">${indShare.toFixed(1)}%</strong>
          </div>
        </div>
      `;
      if (edNo) {
        document.getElementById('btn-dist-drill').addEventListener('click', () => switchCouncilEd(edNo, null));
      }
      document.getElementById('btn-dist-zoom-vils').addEventListener('click', () => {
        switchMapLevel('village');
        if (adminBBoxes[g.district]) setTargetViewBox(adminBBoxes[g.district]);
      });
      document.getElementById('btn-dist-expand').addEventListener('click', () => {
        expandedDistricts.add(g.district);
        renderAccordionTable();
        const row = document.querySelector(`tr.kh-dist-row[data-dist="${CSS.escape(g.district)}"]`);
        if (row) row.scrollIntoView({ behavior: 'smooth', block: 'center' });
      });
      document.getElementById('btn-dist-mayor').addEventListener('click', () => switchRace('mayor', null));
      document.getElementById('btn-dist-close').addEventListener('click', () => {
        selectedDistrictName = null;
        updateMapColors();
        renderSelectedDistrictDrawer();
      });
      return;
    }

    if (!activeData) return;
    const valid = g.valid || 1;
    const ranked = activeData.candidates.map((c, idx) => {
      const votes = g.votes[idx];
      const pct = votes / valid * 100;
      const delta = pct - c.voteShare;
      return { c, votes, pct, delta };
    }).sort((a, b) => b.votes - a.votes);

    const candRows = ranked.map(({ c, votes, pct, delta }) => `
      <tr>
        <td>${c.ballotNo}</td>
        <td><strong>${esc(c.name)}</strong>${c.elected ? ' ★' : ''}</td>
        <td><span class="kh-ed-badge" style="background:${colorForParty(c.partyCode)}18;color:${colorForParty(c.partyCode)};">${esc(c.partyCode)}</span></td>
        <td style="text-align:right;font-weight:700;">${fmtNum(votes)}</td>
        <td style="text-align:right;">${pct.toFixed(2)}%</td>
        <td style="text-align:right;" class="${delta >= 0 ? 'd4-delta-pos' : 'd4-delta-neg'}">${delta >= 0 ? '+' : ''}${delta.toFixed(2)}%</td>
      </tr>
    `).join('');

    const raceLabel = currentRace === 'mayor' ? '市長選舉' : '議員選舉';
    const crossLabel = currentRace === 'mayor' && edNo
      ? `🔄 對照此區「第 ${edNo} 選區議員」`
      : '🔄 對照此區「市長選舉」';

    selectedDrawerEl.hidden = false;
    selectedDrawerEl.innerHTML = `
      <div class="kh-selected-drawer-header">
        <div>
          <strong style="font-size:1.05rem;">📍 ${esc(g.district)}（${g.villages.length} 里・${raceLabel}全區彙總）</strong>
          <div style="font-size:0.8rem;color:#475569;margin-top:3px;">選舉人 ${fmtNum(g.eligible)}・有效票 ${fmtNum(g.valid)}・投票率 ${g.turnout.toFixed(2)}%</div>
        </div>
        <div style="display:flex;gap:8px;flex-wrap:wrap;">
          <button type="button" id="btn-dist-zoom-vils" class="kh-btn-primary">🔍 切換看此區各里地圖</button>
          <button type="button" id="btn-dist-expand" class="kh-btn-secondary">📋 在下方展開此區村里</button>
          <button type="button" id="btn-dist-cross" class="kh-btn-secondary">${crossLabel}</button>
          <button type="button" id="btn-dist-close" class="kh-btn-secondary">✕ 關閉</button>
        </div>
      </div>
      <div style="overflow-x:auto;">
        <table class="data-table kh-cand-table" style="font-size:0.82rem;background:#fff;">
          <thead>
            <tr><th>號</th><th>候選人</th><th>政黨</th><th style="text-align:right;">得票數</th><th style="text-align:right;">得票率</th><th style="text-align:right;">較總均值差</th></tr>
          </thead>
          <tbody>${candRows}</tbody>
        </table>
      </div>
    `;

    document.getElementById('btn-dist-zoom-vils').addEventListener('click', () => {
      switchMapLevel('village');
      if (adminBBoxes[g.district]) setTargetViewBox(adminBBoxes[g.district]);
    });
    document.getElementById('btn-dist-expand').addEventListener('click', () => {
      expandedDistricts.add(g.district);
      renderAccordionTable();
      const row = document.querySelector(`tr.kh-dist-row[data-dist="${CSS.escape(g.district)}"]`);
      if (row) row.scrollIntoView({ behavior: 'smooth', block: 'center' });
    });
    document.getElementById('btn-dist-cross').addEventListener('click', () => {
      if (currentRace === 'mayor' && edNo) {
        switchRace('council', null, edNo);
      } else {
        switchRace('mayor', null);
      }
    });
    document.getElementById('btn-dist-close').addEventListener('click', () => {
      selectedDistrictName = null;
      updateMapColors();
      renderSelectedDistrictDrawer();
    });
  }

  function renderSelectedVillageDrawer() {
    if (mapLevel === 'district') {
      renderSelectedDistrictDrawer();
      return;
    }
    if (!selectedVillageKey) {
      selectedDrawerEl.hidden = true;
      selectedDrawerEl.innerHTML = '';
      return;
    }

    const bundle = cityCache.get(currentCity);
    const vIdx = bundle.indexData.villages[selectedVillageKey];
    const activeData = getActiveSingleRaceData();

    if (currentRace === 'council' && currentEd === 0 && vIdx) {
      selectedDrawerEl.hidden = false;
      selectedDrawerEl.innerHTML = `
        <div class="kh-selected-drawer-header">
          <div>
            <strong style="font-size:1.02rem;">📍 ${esc(vIdx.district)} ${esc(vIdx.village)}（第 ${vIdx.ed} 選區議員概況）</strong>
            <div style="font-size:0.8rem;color:#475569;margin-top:3px;">選舉人 ${fmtNum(vIdx.eligible)}・有效票 ${fmtNum(vIdx.valid)}・投票率 ${vIdx.turnout.toFixed(2)}%</div>
          </div>
          <div style="display:flex;gap:8px;flex-wrap:wrap;">
            <button type="button" id="btn-drawer-drill" class="kh-btn-primary">進入第 ${vIdx.ed} 選區看全體候選人 →</button>
            <button type="button" id="btn-drawer-mayor" class="kh-btn-secondary">🔄 對照該里市長得票</button>
            <button type="button" id="btn-drawer-close" class="kh-btn-secondary">✕ 關閉</button>
          </div>
        </div>
        <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(160px,1fr));gap:10px;">
          <div style="padding:10px;background:#eff6ff;border-radius:6px;">
            <div style="font-size:0.74rem;color:#1e40af;">國民黨議員合計</div>
            <strong style="font-size:1.05rem;color:#1d4ed8;">${vIdx.kmtShare}%</strong>
          </div>
          <div style="padding:10px;background:#f0fdf4;border-radius:6px;">
            <div style="font-size:0.74rem;color:#166534;">民進黨議員合計</div>
            <strong style="font-size:1.05rem;color:#15803d;">${vIdx.dppShare}%</strong>
          </div>
          <div style="padding:10px;background:#fff;border:1px solid #e2e8f0;border-radius:6px;">
            <div style="font-size:0.74rem;color:#475569;">該里最高票候選人</div>
            <strong style="font-size:0.95rem;color:#0f172a;">${esc(vIdx.topCand)}（${vIdx.topCandShare}%）</strong>
          </div>
        </div>
      `;
      document.getElementById('btn-drawer-drill').addEventListener('click', () => switchCouncilEd(vIdx.ed, selectedVillageKey));
      document.getElementById('btn-drawer-mayor').addEventListener('click', () => switchRace('mayor', selectedVillageKey));
      document.getElementById('btn-drawer-close').addEventListener('click', () => {
        selectedVillageKey = null;
        updateMapColors();
        renderSelectedVillageDrawer();
      });
      return;
    }

    const dv = activeData?.villages.find((x) => `${x.district}|${x.village}` === selectedVillageKey);
    if (!dv) {
      selectedDrawerEl.hidden = true;
      return;
    }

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
        <td><strong>${esc(c.name)}</strong>${c.elected ? ' ★' : ''}</td>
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

    const raceLabel = currentRace === 'mayor' ? '市長選舉' : '議員選舉';
    const crossLabel = currentRace === 'mayor' && vIdx
      ? `🔄 對照該里「第 ${vIdx.ed} 選區議員」`
      : '🔄 對照該里「市長選舉」';

    selectedDrawerEl.hidden = false;
    selectedDrawerEl.innerHTML = `
      <div class="kh-selected-drawer-header">
        <div>
          <strong style="font-size:1.05rem;">📍 ${esc(dv.district)} ${esc(dv.village)}（${raceLabel}）</strong>
          <div style="font-size:0.8rem;color:#475569;margin-top:3px;">
            投開票所 ${dv.stations.length} 所（${dv.stations.join('、')}）｜選舉人 ${fmtNum(dv.eligible)}・有效票 ${fmtNum(dv.valid)}・投票率 ${dv.turnout.toFixed(2)}%
          </div>
        </div>
        <div style="display:flex;gap:8px;flex-wrap:wrap;">
          <button type="button" id="btn-drawer-cross" class="kh-btn-secondary">${crossLabel}</button>
          <button type="button" id="btn-drawer-locate" class="kh-btn-secondary">📋 在下方行政區表格定位</button>
          <button type="button" id="btn-drawer-close" class="kh-btn-secondary">✕ 關閉</button>
        </div>
      </div>
      ${dv.splitGroup ? `<div style="padding:8px 10px;background:#fefce8;border:1px solid #fde047;border-radius:6px;font-size:0.78rem;margin-bottom:10px;">📌 ${esc(dv.splitGroup)}</div>` : ''}
      <div style="overflow-x:auto;">
        <table class="data-table kh-cand-table" style="font-size:0.82rem;background:#fff;">
          <thead>
            <tr><th>號</th><th>候選人</th><th>政黨</th><th style="text-align:right;">得票數</th><th style="text-align:right;">得票率</th><th style="text-align:right;">較總均值差</th></tr>
          </thead>
          <tbody>${candRows}</tbody>
        </table>
      </div>
      <details style="margin-top:10px;">
        <summary style="cursor:pointer;font-size:0.82rem;font-weight:600;color:#0f766e;">展開所屬投開票所明細（${dv.stations.length} 所）</summary>
        <table class="data-table kh-cand-table" style="font-size:0.8rem;margin-top:8px;background:#fff;">
          <thead><tr><th>票所編號</th><th style="text-align:right;">選舉人</th><th style="text-align:right;">有效票</th><th style="text-align:right;">投票率</th></tr></thead>
          <tbody>${stRows}</tbody>
        </table>
      </details>
    `;

    document.getElementById('btn-drawer-cross').addEventListener('click', () => {
      if (currentRace === 'mayor' && vIdx) {
        switchRace('council', selectedVillageKey, vIdx.ed);
      } else {
        switchRace('mayor', selectedVillageKey);
      }
    });
    document.getElementById('btn-drawer-locate').addEventListener('click', () => {
      expandedDistricts.add(dv.district);
      renderAccordionTable();
      const targetRow = document.querySelector(`tr[data-vkey="${CSS.escape(selectedVillageKey)}"]`);
      if (targetRow) {
        targetRow.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }
    });
    document.getElementById('btn-drawer-close').addEventListener('click', () => {
      selectedVillageKey = null;
      updateMapColors();
      renderSelectedVillageDrawer();
    });
  }

  function sortTh(label, sortKey, currentSort, alignRight = true, extraStyle = '') {
    const isActive = currentSort.key === sortKey;
    const icon = isActive ? (currentSort.dir === 'desc' ? '▼' : '▲') : '⇅';
    return `<th class="kh-sort-th kh-nowrap" data-sort-key="${esc(sortKey)}" style="${extraStyle}"><button type="button" class="kh-sort-btn ${alignRight ? '' : 'is-left'} ${isActive ? 'is-active' : ''}" data-sort-key="${esc(sortKey)}"><span>${label}</span><span class="kh-sort-icon" aria-hidden="true">${icon}</span></button></th>`;
  }

  function cycleSort(sortObj, key) {
    if (sortObj.key !== key) {
      sortObj.key = key;
      sortObj.dir = 'desc';
    } else {
      sortObj.dir = sortObj.dir === 'desc' ? 'asc' : 'desc';
    }
  }

  function sortItems(items, sortObj, getter) {
    if (!sortObj.key) return items;
    const factor = sortObj.dir === 'desc' ? -1 : 1;
    return [...items].sort((a, b) => (getter(a, sortObj.key) - getter(b, sortObj.key)) * factor);
  }

  function renderSummaryTable() {
    const bundle = cityCache.get(currentCity);
    const cfg = CITIES[currentCity];
    const titleEl = document.getElementById('summary-title');
    const descEl = document.getElementById('summary-desc');
    const thead = document.getElementById('summary-thead');
    const tbody = document.getElementById('summary-tbody');

    if (currentRace === 'council' && currentEd === 0) {
      titleEl.textContent = `2026 ${cfg.name}議員各選區總覽表（共 ${cfg.totalEds} 選區）`;
      descEl.textContent = '點擊任一選區列可切入該選區之候選人總得票與行政區村里明細；點擊欄位標題箭頭可依數字排序。';
      thead.innerHTML = `
        <tr>
          ${sortTh('選區', 'edNo', summarySort, false)}
          <th>類型</th>
          <th>涵蓋行政區</th>
          ${sortTh('應選', 'seats', summarySort)}
          ${sortTh('選舉人數', 'eligible', summarySort)}
          ${sortTh('有效票', 'validVotes', summarySort)}
          ${sortTh('投票率', 'turnout', summarySort)}
          <th>最高票當選人</th>
        </tr>
      `;
      const sortedDists = sortItems(bundle.indexData.districts, summarySort, (d, k) => d[k] ?? 0);
      tbody.innerHTML = sortedDists.map((d) => `
        <tr style="cursor:pointer;" data-ed="${d.edNo}">
          <td class="kh-nowrap"><strong>第 ${d.edNo} 選舉區</strong></td>
          <td class="kh-nowrap">${esc(d.type)}</td>
          <td style="font-size:0.8rem;">${esc(d.adminDistricts.join('、'))}</td>
          <td class="kh-nowrap" style="text-align:right;">${d.seats}</td>
          <td class="kh-nowrap" style="text-align:right;">${fmtNum(d.eligible)}</td>
          <td class="kh-nowrap" style="text-align:right;">${fmtNum(d.validVotes)}</td>
          <td class="kh-nowrap" style="text-align:right;">${d.turnout.toFixed(2)}%</td>
          <td class="kh-nowrap">${esc(d.topCandidate.name)}（${fmtNum(d.topCandidate.votes)} / ${d.topCandidate.voteShare}%）</td>
        </tr>
      `).join('');
      tbody.querySelectorAll('tr').forEach((tr) => {
        tr.addEventListener('click', () => switchCouncilEd(Number(tr.dataset.ed)));
      });
      return;
    }

    const activeData = getActiveSingleRaceData();
    if (!activeData) return;

    titleEl.textContent = currentRace === 'mayor'
      ? `2026 ${cfg.name}長選舉・候選人總得票表`
      : `2026 ${cfg.name} ${activeData.district.name}・候選人總得票表`;
    descEl.textContent = `有效票共 ${fmtNum(activeData.district.validVotes)} 票・投票率 ${activeData.district.turnout.toFixed(2)}%（點擊欄位箭頭可切換排序）`;

    const baseRanked = [...activeData.candidates].sort((a, b) => b.votes - a.votes);
    const maxVotes = baseRanked[0]?.votes || 1;
    const ranked = sortItems(baseRanked, summarySort, (c, k) => c[k] ?? 0);

    thead.innerHTML = `
      <tr>
        ${sortTh('號次', 'ballotNo', summarySort, false, 'width:76px;')}
        <th>候選人（★當選）</th>
        <th>政黨</th>
        ${sortTh('總得票數', 'votes', summarySort)}
        ${sortTh('得票率', 'voteShare', summarySort)}
        <th style="min-width:140px;">得票佔比</th>
      </tr>
    `;
    tbody.innerHTML = ranked.map((c) => {
      const pColor = colorForParty(c.partyCode);
      const barPct = (c.votes / maxVotes * 100).toFixed(1);
      return `
        <tr style="${c.elected ? 'background:#f8fafc;' : ''}">
          <td>${c.ballotNo}</td>
          <td><strong>${esc(c.name)}</strong>${c.elected ? ' <span style="color:#d97706;" title="當選">★</span>' : ''}</td>
          <td><span class="kh-ed-badge" style="background:${pColor}18;color:${pColor};">${esc(c.party)}</span></td>
          <td style="text-align:right;font-weight:700;">${fmtNum(c.votes)}</td>
          <td style="text-align:right;font-weight:600;">${c.voteShare.toFixed(2)}%</td>
          <td>
            <div class="kh-bar-track">
              <div class="kh-bar-fill" style="width:${barPct}%;background:${pColor};"></div>
            </div>
          </td>
        </tr>
      `;
    }).join('');
  }

  function buildDistrictAggregates() {
    const bundle = cityCache.get(currentCity);
    if (currentRace === 'council' && currentEd === 0) {
      // Aggregate all 893 / 456 villages from indexData by administrative district
      const map = new Map();
      for (const v of Object.values(bundle.indexData.villages)) {
        if (!map.has(v.district)) {
          map.set(v.district, {
            district: v.district,
            villages: [],
            eligible: 0,
            total: 0,
            valid: 0,
            kmtWeighted: 0,
            dppWeighted: 0,
          });
        }
        const g = map.get(v.district);
        g.villages.push(v);
        g.eligible += v.eligible;
        g.total += v.total;
        g.valid += v.valid;
        g.kmtWeighted += (v.kmtShare / 100) * v.valid;
        g.dppWeighted += (v.dppShare / 100) * v.valid;
      }
      return Array.from(map.values()).map((g) => ({
        ...g,
        turnout: g.eligible > 0 ? (g.total / g.eligible * 100) : 0,
        kmtShare: g.valid > 0 ? (g.kmtWeighted / g.valid * 100) : 0,
        dppShare: g.valid > 0 ? (g.dppWeighted / g.valid * 100) : 0,
      }));
    }

    const activeData = getActiveSingleRaceData();
    if (!activeData) return [];
    const candCount = activeData.candidates.length;
    const map = new Map();
    for (const v of activeData.villages) {
      if (!map.has(v.district)) {
        map.set(v.district, {
          district: v.district,
          villages: [],
          eligible: 0,
          total: 0,
          valid: 0,
          votes: new Array(candCount).fill(0),
        });
      }
      const g = map.get(v.district);
      g.villages.push(v);
      g.eligible += v.eligible;
      g.total += v.total;
      g.valid += v.valid;
      v.votes.forEach((n, i) => { g.votes[i] += n; });
    }
    return Array.from(map.values()).map((g) => ({
      ...g,
      turnout: g.eligible > 0 ? (g.total / g.eligible * 100) : 0,
    }));
  }

  function getAccordionSortVal(g, key) {
    if (key === 'villagesCount') return g.villages.length;
    if (key.startsWith('cand:')) {
      const ci = Number(key.split(':')[1]);
      const votes = g.votes ? (g.votes[ci] || 0) : 0;
      if (candSortMetric === 'pct') {
        return g.valid > 0 ? (votes / g.valid * 100) : 0;
      }
      return votes;
    }
    return g[key] ?? 0;
  }

  function getSubtableSortVal(v, key) {
    if (key.startsWith('cand:')) {
      const ci = Number(key.split(':')[1]);
      const votes = v.votes ? (v.votes[ci] || 0) : 0;
      if (candSortMetric === 'pct') {
        return v.valid > 0 ? (votes / v.valid * 100) : 0;
      }
      return votes;
    }
    return v[key] ?? 0;
  }

  function renderAccordionTable() {
    const thead = document.getElementById('accordion-thead');
    const tbody = document.getElementById('accordion-tbody');
    const activeData = getActiveSingleRaceData();

    let groups = buildDistrictAggregates();
    const sortMode = sortSelectEl.value;
    if (!accordionSort.key) {
      if (sortMode === 'turnout_desc') {
        groups = [...groups].sort((a, b) => b.turnout - a.turnout);
      } else if (sortMode === 'valid_desc') {
        groups = [...groups].sort((a, b) => b.valid - a.valid);
      }
    } else {
      groups = sortItems(groups, accordionSort, getAccordionSortVal);
    }

    const isCouncilCityWide = currentRace === 'council' && currentEd === 0;
    const topCands = activeData
      ? [...activeData.candidates].map((c, idx) => ({ ...c, idx })).sort((a, b) => b.votes - a.votes).slice(0, 6)
      : [];

    if (isCouncilCityWide) {
      thead.innerHTML = `
        <tr>
          <th style="width:120px;">村里明細</th>
          <th>行政區</th>
          ${sortTh('里數', 'villagesCount', accordionSort)}
          ${sortTh('選舉人', 'eligible', accordionSort)}
          ${sortTh('有效票', 'valid', accordionSort)}
          ${sortTh('投票率', 'turnout', accordionSort)}
          ${sortTh('國民黨合計', 'kmtShare', accordionSort)}
          ${sortTh('民進黨合計', 'dppShare', accordionSort)}
        </tr>
      `;
    } else {
      thead.innerHTML = `
        <tr>
          <th style="width:120px;">村里明細</th>
          <th>行政區</th>
          ${sortTh('里數', 'villagesCount', accordionSort)}
          ${sortTh('選舉人', 'eligible', accordionSort)}
          ${sortTh('有效票', 'valid', accordionSort)}
          ${sortTh('投票率', 'turnout', accordionSort)}
          ${topCands.map((c) => sortTh(`${c.ballotNo}.${esc(c.name)}${candSortMetric === 'pct' ? '(%)' : ''}`, `cand:${c.idx}`, accordionSort)).join('')}
        </tr>
      `;
    }

    const colSpan = isCouncilCityWide ? 8 : (6 + topCands.length);
    const htmlParts = [];

    for (const g of groups) {
      const isOpen = expandedDistricts.has(g.district);
      const valid = g.valid || 1;
      htmlParts.push(`
        <tr class="kh-dist-row" data-dist="${esc(g.district)}">
          <td class="kh-nowrap">
            <button type="button" class="kh-dist-toggle ${isOpen ? 'is-open' : ''}">
              ${isOpen ? '▼ 收合' : `▶ 展開 ${g.villages.length} 里`}
            </button>
          </td>
          <td class="kh-nowrap"><strong>${esc(g.district)}</strong></td>
          <td class="kh-nowrap" style="text-align:right;">${g.villages.length}</td>
          <td class="kh-nowrap" style="text-align:right;">${fmtNum(g.eligible)}</td>
          <td class="kh-nowrap" style="text-align:right;">${fmtNum(g.valid)}</td>
          <td class="kh-nowrap" style="text-align:right;">${g.turnout.toFixed(2)}%</td>
          ${isCouncilCityWide
            ? `<td class="kh-nowrap" style="text-align:right;color:#1d4ed8;font-weight:600;">${g.kmtShare.toFixed(1)}%</td>
               <td class="kh-nowrap" style="text-align:right;color:#15803d;font-weight:600;">${g.dppShare.toFixed(1)}%</td>`
            : topCands.map((c) => {
                const n = g.votes[c.idx];
                const pct = (n / valid * 100).toFixed(1);
                return candSortMetric === 'pct'
                  ? `<td class="kh-nowrap" style="text-align:right;font-size:0.79rem;"><strong>${pct}%</strong> <span style="color:#64748b;">(${fmtNum(n)})</span></td>`
                  : `<td class="kh-nowrap" style="text-align:right;font-size:0.79rem;">${fmtNum(n)} <span style="color:#64748b;">(${pct}%)</span></td>`;
              }).join('')}
        </tr>
      `);

      if (isOpen) {
        const sortedVils = sortItems(g.villages, subtableSort, getSubtableSortVal);
        const subRows = sortedVils.map((v) => {
          const vkey = `${v.district}|${v.village}`;
          const vv = v.valid || 1;
          const isSel = vkey === selectedVillageKey;
          if (isCouncilCityWide) {
            return `
              <tr data-vkey="${esc(vkey)}" style="cursor:pointer;${isSel ? 'background:#fefce8;' : ''}">
                <td class="kh-nowrap"><strong>${esc(v.village)}</strong></td>
                <td class="kh-nowrap" style="text-align:right;">第 ${v.ed} 區</td>
                <td class="kh-nowrap" style="text-align:right;">${fmtNum(v.eligible)}</td>
                <td class="kh-nowrap" style="text-align:right;">${fmtNum(v.valid)}</td>
                <td class="kh-nowrap" style="text-align:right;">${v.turnout.toFixed(2)}%</td>
                <td class="kh-nowrap" style="text-align:right;color:#1d4ed8;">${v.kmtShare}%</td>
                <td class="kh-nowrap" style="text-align:right;color:#15803d;">${v.dppShare}%</td>
                <td class="kh-nowrap">${esc(v.topCand)}（${v.topCandShare}%）</td>
              </tr>
            `;
          }
          return `
            <tr data-vkey="${esc(vkey)}" style="cursor:pointer;${isSel ? 'background:#fefce8;' : ''}">
              <td class="kh-nowrap"><strong>${esc(v.village)}</strong></td>
              <td class="kh-nowrap" style="text-align:right;">${fmtNum(v.eligible)}</td>
              <td class="kh-nowrap" style="text-align:right;">${fmtNum(v.valid)}</td>
              <td class="kh-nowrap" style="text-align:right;">${v.turnout.toFixed(2)}%</td>
              ${topCands.map((c) => {
                const n = v.votes[c.idx];
                const pct = (n / vv * 100).toFixed(1);
                return candSortMetric === 'pct'
                  ? `<td class="kh-nowrap" style="text-align:right;"><strong>${pct}%</strong> <span style="color:#64748b;">(${fmtNum(n)})</span></td>`
                  : `<td class="kh-nowrap" style="text-align:right;">${fmtNum(n)} <span style="color:#64748b;">(${pct}%)</span></td>`;
              }).join('')}
            </tr>
          `;
        }).join('');

        const subHead = isCouncilCityWide
          ? `<tr><th>村里</th>${sortTh('選區', 'ed', subtableSort)}${sortTh('選舉人', 'eligible', subtableSort)}${sortTh('有效票', 'valid', subtableSort)}${sortTh('投票率', 'turnout', subtableSort)}${sortTh('藍合計', 'kmtShare', subtableSort)}${sortTh('綠合計', 'dppShare', subtableSort)}<th>最高票</th></tr>`
          : `<tr><th>村里</th>${sortTh('選舉人', 'eligible', subtableSort)}${sortTh('有效票', 'valid', subtableSort)}${sortTh('投票率', 'turnout', subtableSort)}${topCands.map((c) => sortTh(`${c.ballotNo}.${esc(c.name)}${candSortMetric === 'pct' ? '(%)' : ''}`, `cand:${c.idx}`, subtableSort)).join('')}</tr>`;

        htmlParts.push(`
          <tr class="kh-subtable-row">
            <td colspan="${colSpan}">
              <div class="kh-subtable-wrap">
                <table class="data-table kh-cand-table kh-sub-table" style="font-size:0.8rem;background:#fff;">
                  <thead>${subHead}</thead>
                  <tbody>${subRows}</tbody>
                </table>
              </div>
            </td>
          </tr>
        `);
      }
    }

    tbody.innerHTML = htmlParts.join('');

    tbody.querySelectorAll('.kh-dist-row').forEach((tr) => {
      tr.addEventListener('click', () => {
        const d = tr.dataset.dist;
        if (expandedDistricts.has(d)) {
          expandedDistricts.delete(d);
        } else {
          expandedDistricts.add(d);
        }
        renderAccordionTable();
      });
    });

    tbody.querySelectorAll('tr[data-vkey]').forEach((tr) => {
      tr.addEventListener('click', (e) => {
        e.stopPropagation();
        const key = tr.dataset.vkey;
        handleMapVillageClick(key);
        selectedDrawerEl.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      });
    });
  }

  function switchMapLevel(level) {
    mapLevel = level === 'district' ? 'district' : 'village';
    applyMapLevelVisibility();
    syncUrl();
    updateMapColors();
    renderSelectedVillageDrawer();
  }

  function handleMapDistrictClick(distName) {
    const bundle = cityCache.get(currentCity);
    const cfg = CITIES[currentCity];
    const feat = bundle?.districtGeoData?.features.find((f) => f.properties.district === distName);
    const edNo = feat?.properties?.ed || 0;
    const groups = buildDistrictAggregates();
    const inScope = groups.some((g) => g.district === distName);

    if (currentRace === 'council' && currentEd >= 1 && currentEd <= cfg.regionalEds && !inScope && edNo > 0) {
      selectedDistrictName = distName;
      switchCouncilEd(edNo, null);
      return;
    }
    selectedDistrictName = distName;
    syncUrl();
    updateMapColors();
    renderSelectedDistrictDrawer();
  }

  function handleMapVillageClick(key) {
    const bundle = cityCache.get(currentCity);
    const cfg = CITIES[currentCity];
    const vIdx = bundle.indexData.villages[key];
    if (!vIdx) return;

    if (currentRace === 'council' && currentEd >= 1 && currentEd <= cfg.regionalEds && vIdx.ed !== currentEd) {
      switchCouncilEd(vIdx.ed, key);
      return;
    }
    selectedVillageKey = key;
    syncUrl();
    updateMapColors();
    renderSelectedVillageDrawer();
  }

  function populateDistrictSelect() {
    const bundle = cityCache.get(currentCity);
    const cfg = CITIES[currentCity];
    const regGroup = document.getElementById('ed-opt-regional');
    const indGroup = document.getElementById('ed-opt-indigenous');
    regGroup.innerHTML = '';
    indGroup.innerHTML = '';

    for (const d of bundle.indexData.districts) {
      const o = document.createElement('option');
      o.value = String(d.edNo);
      o.textContent = `${d.name}（${d.seats}席）`;
      (d.edNo <= cfg.regionalEds ? regGroup : indGroup).appendChild(o);
    }
  }

  async function switchCity(cityKey, race = 'mayor', edOverride = 0, villageKey = null) {
    currentCity = CITIES[cityKey] ? cityKey : 'kaohsiung';
    const cfg = CITIES[currentCity];
    btnCityTaipei.classList.toggle('is-active', currentCity === 'taipei');
    btnCityNewTaipei.classList.toggle('is-active', currentCity === 'newtaipei');
    btnCityTaoyuan.classList.toggle('is-active', currentCity === 'taoyuan');
    btnCityTaichung.classList.toggle('is-active', currentCity === 'taichung');
    btnCityTainan.classList.toggle('is-active', currentCity === 'tainan');
    btnCityKaohsiung.classList.toggle('is-active', currentCity === 'kaohsiung');
    searchInputEl.placeholder = cfg.placeholder;

    expandedDistricts.clear();
    summarySort = { key: null, dir: 'desc' };
    accordionSort = { key: null, dir: 'desc' };
    subtableSort = { key: null, dir: 'desc' };
    await loadCityBundle(currentCity);
    populateDistrictSelect();
    renderCityMapGeometry();

    document.getElementById('hero-title').textContent = `2026 ${cfg.name}長與議員選舉：村里得票與地圖分析`;
    await switchRace(race, villageKey, edOverride);
  }

  async function switchRace(race, villageKey = null, edOverride = null) {
    currentRace = race === 'council' ? 'council' : 'mayor';
    selectedVillageKey = villageKey;
    summarySort = { key: null, dir: 'desc' };
    accordionSort = { key: null, dir: 'desc' };
    subtableSort = { key: null, dir: 'desc' };
    btnRaceMayor.classList.toggle('is-active', currentRace === 'mayor');
    btnRaceCouncil.classList.toggle('is-active', currentRace === 'council');

    edSelectWrap.style.display = currentRace === 'council' ? 'inline-flex' : 'none';
    const cfg = CITIES[currentCity];
    const bundle = cityCache.get(currentCity);

    if (currentRace === 'mayor') {
      document.getElementById('map-panel-title').textContent = `2026 ${cfg.name}長選舉・全 ${bundle.mayorData.district.villageCount} 里得票地圖`;
      populateColorSelect(bundle.mayorData);
      updateKPIs(bundle.mayorData);
      if (!villageKey) {
        setTargetViewBox(fullCityVB);
      }
      updateMapColors();
      renderSelectedVillageDrawer();
      renderSummaryTable();
      renderAccordionTable();
      syncUrl();
      return;
    }

    const targetEd = edOverride !== null ? edOverride : currentEd;
    await switchCouncilEd(targetEd, villageKey);
  }

  async function switchCouncilEd(edNo, villageKeyToSelect = null) {
    const cfg = CITIES[currentCity];
    currentEd = edNo >= 0 && edNo <= cfg.totalEds ? edNo : 0;
    selectedVillageKey = villageKeyToSelect;
    edSelectEl.value = String(currentEd);

    if (currentEd === 0) {
      const bundle = cityCache.get(currentCity);
      document.getElementById('map-panel-title').textContent = `2026 ${cfg.name}議員選舉・全 ${bundle.indexData.citySummary.villageCount} 里總覽地圖`;
      populateColorSelect(null);
      updateKPIs(null);
      setTargetViewBox(fullCityVB);
      updateMapColors();
      renderSelectedVillageDrawer();
      renderSummaryTable();
      renderAccordionTable();
      syncUrl();
      return;
    }

    const dData = await ensureCouncilDistrictLoaded(currentCity, currentEd);
    document.getElementById('map-panel-title').textContent = `${cfg.name} ${dData.district.name} 互動地圖`;
    populateColorSelect(dData);
    updateKPIs(dData);
    setTargetViewBox(edBBoxes[currentEd] || fullCityVB);
    updateMapColors();
    renderSelectedVillageDrawer();
    renderSummaryTable();
    renderAccordionTable();
    syncUrl();
  }

  function setupSearch() {
    searchInputEl.addEventListener('input', () => {
      const bundle = cityCache.get(currentCity);
      if (!bundle) return;
      const q = searchInputEl.value.trim().replace(/\s+/g, '');
      if (!q) {
        searchResultsEl.hidden = true;
        return;
      }
      const allVillages = Object.values(bundle.indexData.villages);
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
            renderSelectedVillageDrawer();
            syncUrl();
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

  function downloadCSV(filename, lines) {
    const blob = new Blob(['\uFEFF' + lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = filename;
    a.click();
  }

  function exportDistrictCSV() {
    const cfg = CITIES[currentCity];
    const groups = buildDistrictAggregates();
    const activeData = getActiveSingleRaceData();
    const prefix = `${cfg.prefix}-${currentRace === 'mayor' ? 'mayor' : `council-d${currentEd}`}`;

    if (currentRace === 'council' && currentEd === 0) {
      const lines = [['行政區', '里數', '選舉人數', '有效票', '投票率(%)', '國民黨合計(%)', '民進黨合計(%)'].join(',')];
      for (const g of groups) {
        lines.push([g.district, g.villages.length, g.eligible, g.valid, g.turnout.toFixed(2), g.kmtShare.toFixed(2), g.dppShare.toFixed(2)].join(','));
      }
      downloadCSV(`${prefix}-districts-2026.csv`, lines);
      return;
    }
    if (!activeData) return;
    const lines = [['行政區', '里數', '選舉人數', '有效票', '投票率(%)', ...activeData.candidates.map((c) => `${c.ballotNo}.${c.name}`)].join(',')];
    for (const g of groups) {
      lines.push([g.district, g.villages.length, g.eligible, g.valid, g.turnout.toFixed(2), ...g.votes].join(','));
    }
    downloadCSV(`${prefix}-districts-2026.csv`, lines);
  }

  function exportAllVillagesCSV() {
    const bundle = cityCache.get(currentCity);
    const cfg = CITIES[currentCity];
    if (currentRace === 'council' && currentEd === 0) {
      const lines = [['行政區', '村里', '選區', '選舉人數', '有效票', '投票率(%)', '藍合計(%)', '綠合計(%)', '最高票候選人', '最高票率(%)'].join(',')];
      for (const v of Object.values(bundle.indexData.villages)) {
        lines.push([v.district, v.village, `第${v.ed}區`, v.eligible, v.valid, v.turnout, v.kmtShare, v.dppShare, v.topCand, v.topCandShare].join(','));
      }
      downloadCSV(`${cfg.prefix}-council-all-villages-2026.csv`, lines);
      return;
    }
    const activeData = getActiveSingleRaceData();
    if (!activeData) return;
    const lines = [['行政區', '村里', '選舉人數', '投票數', '有效票', '投票率(%)', ...activeData.candidates.map((c) => `${c.ballotNo}.${c.name}`)].join(',')];
    for (const v of activeData.villages) {
      lines.push([v.district, v.village, v.eligible, v.total, v.valid, v.turnout, ...v.votes].join(','));
    }
    downloadCSV(`${cfg.prefix}-${currentRace === 'mayor' ? 'mayor' : `council-d${currentEd}`}-villages-2026.csv`, lines);
  }

  async function init() {
    setupPanZoom();
    setupSearch();

    btnCityTaipei.addEventListener('click', () => switchCity('taipei', currentRace, 0, null));
    btnCityNewTaipei.addEventListener('click', () => switchCity('newtaipei', currentRace, 0, null));
    btnCityTaoyuan.addEventListener('click', () => switchCity('taoyuan', currentRace, 0, null));
    btnCityTaichung.addEventListener('click', () => switchCity('taichung', currentRace, 0, null));
    btnCityTainan.addEventListener('click', () => switchCity('tainan', currentRace, 0, null));
    btnCityKaohsiung.addEventListener('click', () => switchCity('kaohsiung', currentRace, 0, null));
    btnRaceMayor.addEventListener('click', () => switchRace('mayor', selectedVillageKey));
    btnRaceCouncil.addEventListener('click', () => switchRace('council', selectedVillageKey, 0));
    edSelectEl.addEventListener('change', () => switchCouncilEd(Number(edSelectEl.value)));
    colorSelectEl.addEventListener('change', () => {
      currentColorMode = colorSelectEl.value;
      updateMapColors();
    });
    sortSelectEl.addEventListener('change', () => {
      accordionSort = { key: null, dir: 'desc' };
      renderAccordionTable();
    });

    document.getElementById('summary-thead').addEventListener('click', (e) => {
      const target = e.target.closest('[data-sort-key]');
      if (!target) return;
      cycleSort(summarySort, target.dataset.sortKey);
      renderSummaryTable();
    });

    document.getElementById('accordion-thead').addEventListener('click', (e) => {
      const target = e.target.closest('[data-sort-key]');
      if (!target) return;
      cycleSort(accordionSort, target.dataset.sortKey);
      if (accordionSort.key === 'turnout' && accordionSort.dir === 'desc') {
        sortSelectEl.value = 'turnout_desc';
      } else if (accordionSort.key === 'valid' && accordionSort.dir === 'desc') {
        sortSelectEl.value = 'valid_desc';
      } else {
        sortSelectEl.value = 'custom';
      }
      renderAccordionTable();
    });

    document.getElementById('accordion-tbody').addEventListener('click', (e) => {
      const subTarget = e.target.closest('.kh-sub-table thead [data-sort-key]');
      if (!subTarget) return;
      e.stopPropagation();
      cycleSort(subtableSort, subTarget.dataset.sortKey);
      renderAccordionTable();
    });
    btnMetricVotes.addEventListener('click', () => {
      candSortMetric = 'votes';
      btnMetricVotes.classList.add('is-active');
      btnMetricPct.classList.remove('is-active');
      renderAccordionTable();
    });
    btnMetricPct.addEventListener('click', () => {
      candSortMetric = 'pct';
      btnMetricPct.classList.add('is-active');
      btnMetricVotes.classList.remove('is-active');
      renderAccordionTable();
    });
    btnLevelDistrict.addEventListener('click', () => switchMapLevel('district'));
    btnLevelVillage.addEventListener('click', () => switchMapLevel('village'));
    document.getElementById('btn-export-district-csv').addEventListener('click', exportDistrictCSV);
    document.getElementById('btn-export-village-csv').addEventListener('click', exportAllVillagesCSV);

    const params = new URLSearchParams(window.location.search);
    const reqCity = params.get('city');
    const paramCity = CITIES[reqCity] ? reqCity : 'kaohsiung';
    const paramEd = Number(params.get('ed') || 0);
    const paramRace = (params.get('race') === 'council' || paramEd > 0) ? 'council' : 'mayor';
    const paramV = params.get('v') || null;
    if (params.get('level') === 'district') {
      mapLevel = 'district';
    }
    await switchCity(paramCity, paramRace, paramEd, paramV);
  }

  init().catch((err) => {
    console.error(err);
    document.getElementById('summary-tbody').innerHTML = `<tr><td colspan="6" style="color:#b91c1c;">載入失敗：${esc(err.message)}</td></tr>`;
  });
})();
