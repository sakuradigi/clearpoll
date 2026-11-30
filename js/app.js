/* ============================================
   ClearPoll 透析民調 — Main Application
   ============================================ */

(function () {
  'use strict';

  // ==== Google Sheets Integration Config ====
  // To sync with Google Sheets (方案 A), replace this with your public Spreadsheet ID:
  // (Format: '1aBcDeFgHiJkLmNoPqRsTuVwXyZ')
  const GOOGLE_SPREADSHEET_ID = '';

  // ---- State ----
  let selectedCity = 'taipei';
  let selectedYear = '2026';
  let currentElectionId = '2026-taipei-mayor';
  let activeTab = 'dashboard'; // 'dashboard' | 'detail' | 'methodology'
  let historicalRangeMode = 'all'; // 'all' (2016-2024) | 'recent' (2+2+2: 2020-2024)
  let historicalViewLayout = 'grid'; // 'grid' (2+2+2) | 'table' (full-width stacked tables)
  let chartRangeState = { preset: 'all', start: null, end: null }; // 'all' | '90d' | '60d' | '30d' | '14d' | 'custom'
  const DEFAULT_SCENARIO_OPTIONS = {
    undecidedLean: 0,
    applyBiasCorrection: true,
    usePriorUndecided: true,
    applyRecallRaking: false,
  };
  let scenarioOverridesByElection = {};
  try {
    const savedScenarios = localStorage.getItem('clearPollScenarioByElection');
    if (savedScenarios) {
      const parsed = JSON.parse(savedScenarios);
      if (parsed && typeof parsed === 'object') scenarioOverridesByElection = parsed;
    }
  } catch (e) {
    console.warn('[ClearPoll] Failed to load saved per-city scenarios:', e);
  }
  
  let electionsMetadata = null;
  let analysisResult = null;
  let pollData = null;
  let pollsterData = null;
  let pastResultsData = null;
  
  let tableSortColumn = 'date';
  let tableSortAsc = false;
  let currentFontScale = 1.0;
  try {
    currentFontScale = parseFloat(localStorage.getItem('clearPollFontScale')) || 1.0;
  } catch (e) {
    console.warn('[ClearPoll] localStorage is blocked or not available:', e);
  }

  // ---- DOM References ----
  const $ = (id) => document.getElementById(id);

  const DOM = {
    loadingState: $('loadingState'),
    appContent: $('appContent'),
    constructionState: $('constructionState'),
    heroElectionName: $('heroElectionName'),
    heroUpdateTime: $('heroUpdateTime'),
    heroSummaryText: $('heroSummaryText'),
    predictionTableContainer: $('predictionTableContainer'),
    pollDataBody: $('pollDataBody'),
    pollCountLabel: $('pollCountLabel'),
    predictionLogBody: $('predictionLogBody'),
    citySelector: $('citySelector'),
    otherCitiesSelect: $('otherCitiesSelect'),
    yearSelector: $('yearSelector'),
    dashboardSection: $('dashboardSection'),
    dashboardGrid: $('dashboardGrid'),
    nationalOverviewSection: $('nationalOverviewSection'),
    taiwanMapContainer: $('taiwanMapContainer'),
    partyStatsContainer: $('partyStatsContainer'),
    historicalTableContainer: $('historicalTableContainer'),
    sixMetrosSection: $('sixMetrosSection'),
    sixMetrosGrid: $('sixMetrosGrid'),
    otherCountiesSection: $('otherCountiesSection'),
    otherCountiesGrid: $('otherCountiesGrid'),
    regionFilterBar: $('regionFilterBar'),
    methodologyViewSection: $('methodologyViewSection'),
    historicalGrid: $('historicalGrid'),
  };

  // ---- Data Loading ----

  /**
   * Load JSON from data/ directory with automatic cache-busting.
   */
  async function loadJSON(path) {
    try {
      const sep = path.includes('?') ? '&' : '?';
      const cacheBustPath = `${path}${sep}_t=${Date.now()}`;
      const resp = await fetch(cacheBustPath, { cache: 'no-store' });
      if (!resp.ok) throw new Error(`HTTP ${resp.status}: ${path}`);
      return await resp.json();
    } catch (err) {
      console.error(`[ClearPoll] Failed to load ${path}:`, err);
      return null;
    }
  }

  /**
   * Fetch CSV content from a public Google Sheet.
   */
  async function fetchCSVFromGoogleSheets(spreadsheetId, sheetName) {
    try {
      const url = `https://docs.google.com/spreadsheets/d/${spreadsheetId}/gviz/tq?tqx=out:csv&sheet=${sheetName}`;
      const resp = await fetch(url);
      if (!resp.ok) throw new Error(`HTTP ${resp.status} on sheet: ${sheetName}`);
      return await resp.text();
    } catch (err) {
      console.warn(`[ClearPoll] Failed to fetch Google Sheet CSV for ${sheetName}:`, err);
      return null;
    }
  }

  /**
   * Standard RFC 4180 compliant CSV Parser.
   */
  function parseCSV(text) {
    const lines = [];
    let row = [""];
    let insideQuote = false;
    for (let i = 0; i < text.length; i++) {
      const char = text[i];
      const next = text[i + 1];
      if (char === '"') {
        if (insideQuote && next === '"') {
          row[row.length - 1] += '"';
          i++;
        } else {
          insideQuote = !insideQuote;
        }
      } else if (char === ',' && !insideQuote) {
        row.push('');
      } else if ((char === '\n' || char === '\r') && !insideQuote) {
        if (char === '\r' && next === '\n') i++;
        lines.push(row);
        row = [''];
      } else {
        row[row.length - 1] += char;
      }
    }
    if (row.length > 1 || row[0] !== '') {
      lines.push(row);
    }
    return lines;
  }

  /**
   * Map parsed CSV rows to poll data objects.
   */
  function mapCSVToPolls(csvRows) {
    if (csvRows.length < 2) return [];
    const headers = csvRows[0].map(h => h.trim().toLowerCase());
    
    const parseResultPairs = (str) => {
      if (!str) return null;
      const res = {};
      str.split(',').forEach(pair => {
        const parts = pair.split(':');
        if (parts.length === 2) {
          res[parts[0].trim()] = parseFloat(parts[1].trim());
        }
      });
      return Object.keys(res).length > 0 ? res : null;
    };

    const polls = [];
    for (let i = 1; i < csvRows.length; i++) {
      const row = csvRows[i];
      if (row.length < headers.length) continue;
      
      const poll = {};
      headers.forEach((header, idx) => {
        const val = row[idx]?.trim();
        if (!val) return;

        if (header === 'id') poll.id = val;
        else if (header === 'date') poll.date = val;
        else if (header === 'pollster') poll.pollster = val;
        else if (header === 'pollstername') poll.pollsterName = val;
        else if (header === 'samplesize') poll.sampleSize = parseInt(val, 10) || 0;
        else if (header === 'method') poll.method = val;
        else if (header === 'marginoferror') poll.marginOfError = parseFloat(val) || 0;
        else if (header === 'results') poll.results = parseResultPairs(val);
        else if (header === 'neutralresults') poll.neutralResults = parseResultPairs(val);
        else if (header === 'undecided') poll.undecided = parseFloat(val) || 0;
        else if (header === 'source') poll.source = val;
      });

      if (poll.id && poll.date && poll.results) {
        polls.push(poll);
      }
    }
    return polls;
  }

  /**
   * Load all data for the current election.
   */
  async function loadElectionData(electionId) {
    // Lazy load metadata and pollsters if not loaded
    if (!electionsMetadata || !pollsterData || !pastResultsData) {
      const [electionsData, pollsterD, pastResults] = await Promise.all([
        loadJSON('data/meta/elections.json'),
        loadJSON('data/meta/pollsters.json'),
        loadJSON('data/history/past-results.json')
      ]);

      if (!electionsData || !pollsterD) return null;
      
      electionsMetadata = electionsData.elections;
      pollsterData = pollsterD;
      pastResultsData = pastResults;
    }

    const election = electionsMetadata.find(e => e.id === electionId);
    if (!election) {
      console.error(`[ClearPoll] Election not found in metadata: ${electionId}`);
      return null;
    }

    if (election.status === 'construction' || !election.pollsFile) {
      return { election, polls: null, pollsters: pollsterData, pastResults: pastResultsData };
    }

    // Try fetching from Google Sheet first if enabled
    let polls = null;
    if (GOOGLE_SPREADSHEET_ID) {
      console.log(`[ClearPoll] Attempting Google Sheets fetch for ${electionId}`);
      const csvText = await fetchCSVFromGoogleSheets(GOOGLE_SPREADSHEET_ID, electionId);
      if (csvText) {
        const csvRows = parseCSV(csvText);
        polls = mapCSVToPolls(csvRows);
        console.log(`[ClearPoll] Google Sheets fetch success! Parsed ${polls.length} polls.`);
      }
    }

    // Fallback to local JSON
    if (!polls || polls.length === 0) {
      const pollsData = await loadJSON(election.pollsFile);
      if (pollsData) {
        polls = pollsData.polls || [];
      }
    }

    if (!polls) return null;

    const pollDataMerged = {
      electionId: election.id,
      electionName: election.name,
      electionDate: election.date,
      candidates: election.candidates,
      polls: polls
    };

    return { election, polls: pollDataMerged, pollsters: pollsterData, pastResults: pastResultsData };
  }

  // ---- Rendering ----

  /**
   * Show/hide loading state and handle construction pages.
   */
  function setViewState(state) {
    // state: 'loading' | 'construction' | 'content'
    DOM.loadingState.classList.toggle('hidden', state !== 'loading');
    DOM.constructionState.classList.toggle('hidden', state !== 'construction');
    DOM.appContent.classList.toggle('hidden', state !== 'content');
  }

  /**
   * Calculate weighted neutral support for a candidate.
   */
  function calcWeightedNeutralSupport(weightedPolls, candidateId) {
    let weightedSum = 0;
    let totalWeight = 0;

    for (const poll of weightedPolls) {
      if (poll.neutralResults && poll.neutralResults[candidateId] != null) {
        const support = poll.neutralResults[candidateId];
        const weight = poll.weights.combined;
        weightedSum += support * weight;
        totalWeight += weight;
      }
    }

    if (totalWeight > 0) {
      return Math.round((weightedSum / totalWeight) * 10) / 10;
    }
    return null; // N/A
  }

  /**
   * Render the prediction summary table.
   */
  function renderPredictionSummaryTable(result, pastResults) {
    const { candidates, predictedVoteShares, winProbabilities, weightedPolls } = result;

    // Find actual results if completed
    const actualResult = pastResults?.results?.find(r => r.electionId === result.electionId);

    // Build headers
    let candidateHeaders = candidates.map(c => 
      `<th class="candidate-header-cell" style="background-color: ${c.color};">${c.name} (${c.party})</th>`
    ).join('');

    // Row: 中間選民支持度
    let neutralSupportRow = candidates.map(c => {
      const val = calcWeightedNeutralSupport(weightedPolls, c.id);
      return `<td>${val != null ? val.toFixed(1) + '%' : 'N/A'}</td>`;
    }).join('');

    // Calculate margin between top 2 candidates
    const sortedShares = [...candidates]
      .map(c => ({ id: c.id, share: predictedVoteShares[c.id] || 0 }))
      .sort((a, b) => b.share - a.share);
    const topMargin = sortedShares.length >= 2 ? Math.abs(sortedShares[0].share - sortedShares[1].share) : 99;
    const topCandidateId = sortedShares[0]?.id;

    // Row: 勝選機會
    let winOpportunityRow = candidates.map(c => {
      const prob = winProbabilities[c.id] || 0;
      let rating;
      if (c.id === topCandidateId) {
        rating = ClearPollModel.getOpportunityRating(topMargin, prob);
      } else {
        if (topMargin <= 3.5 || prob >= 0.35) {
          rating = { text: '五五波', level: 'medium' };
        } else if (prob > 0.05) {
          rating = { text: '機會低', level: 'low' };
        } else {
          rating = { text: '機會渺茫', level: 'none' };
        }
      }
      return `<td><span class="win-opportunity-badge ${rating.level}">${rating.text}</span></td>`;
    }).join('');

    // Row: 勝率
    let winProbabilityRow = candidates.map(c => {
      const prob = winProbabilities[c.id] || 0;
      return `<td style="font-weight: 700;">${(prob * 100).toFixed(1)}%</td>`;
    }).join('');

    // Row: 得票率預測
    let voteShareProjectionRow = candidates.map(c => {
      const share = predictedVoteShares[c.id] || 0;
      const ci = result.ci95 ? result.ci95[c.id] : null;
      const ciHtml = ci
        ? `<div class="ci-bounds-text" style="font-size:0.75rem; color: var(--color-text-secondary); font-weight: 500; margin-top: 3px;">
             95% CI: ${ci.lower}% ~ ${ci.upper}%
           </div>`
        : '';
      return `<td class="val-large" style="color: ${c.color}; font-weight: 800;">
        ${share.toFixed(1)}%
        ${ciHtml}
      </td>`;
    }).join('');

    // Row: 實際選舉結果
    let actualResultsRow = '';
    let predictionGapRow = '';

    if (actualResult) {
      actualResultsRow = `
        <tr>
          <td class="row-label">選舉結果 (實際得票率)</td>
          ${candidates.map(c => {
            const candResult = actualResult.candidates.find(ac => ac.id === c.id);
            return `<td style="font-weight: 600;">${candResult ? candResult.voteShare.toFixed(1) + '%' : '-'}</td>`;
          }).join('')}
        </tr>
      `;

      predictionGapRow = `
        <tr>
          <td class="row-label">預測誤差</td>
          ${candidates.map(c => {
            const candResult = actualResult.candidates.find(ac => ac.id === c.id);
            if (!candResult) return '<td>-</td>';
            const proj = predictedVoteShares[c.id] || 0;
            const act = candResult.voteShare;
            const diff = proj - act;
            const colorClass = diff >= 0 ? 'text-dpp' : 'text-danger';
            const sign = diff >= 0 ? '+' : '';
            return `<td class="${colorClass}" style="font-weight: 600;">${sign}${diff.toFixed(1)}%</td>`;
          }).join('')}
        </tr>
      `;
    }

    const tableHtml = `
      <table class="prediction-summary-table">
        <thead>
          <tr>
            <th style="width: 220px; text-align: left; background-color: var(--color-bg-secondary);">預測項目</th>
            ${candidateHeaders}
          </tr>
        </thead>
        <tbody>
          <tr>
            <td class="row-label">中間選民平均支持度</td>
            ${neutralSupportRow}
          </tr>
          <tr>
            <td class="row-label">勝選機會</td>
            ${winOpportunityRow}
          </tr>
          <tr>
            <td class="row-label">勝率預測</td>
            ${winProbabilityRow}
          </tr>
          <tr>
            <td class="row-label" style="border-bottom: 2px solid var(--color-border);">得票率加權預測</td>
            ${voteShareProjectionRow}
          </tr>
          ${actualResultsRow}
          ${predictionGapRow}
        </tbody>
      </table>
    `;

    // AI Model Detailed Election Assessment
    const aiAssessment = result.aiAssessment || ClearPollModel.getAIElectionAssessment(result.electionId, result.city, result);
    const aiCardHtml = aiAssessment ? `
      <div class="ai-detail-assessment-card">
        <div class="ai-detail-header">
          <div class="ai-detail-badge">
            <span>🤖 ClearPoll AI MODEL 選情深入評估</span>
            <span class="ai-confidence-pill" style="font-size:0.7rem; font-weight:700; padding:2px 8px; border-radius:12px; background:rgba(99,102,241,0.12); color:#4338CA;">
              ${aiAssessment.confidence || '動態加權監測'}
            </span>
          </div>
          <span class="ai-detail-time">資料分析基準：${new Date().toISOString().split('T')[0]}</span>
        </div>
        <p class="ai-detail-text">${aiAssessment.detailedBrief}</p>
        <div class="ai-detail-factors">
          ${(aiAssessment.factors || []).map(f => `<span class="ai-factor-pill">📌 ${f}</span>`).join('')}
        </div>
      </div>
    ` : '';

    DOM.predictionTableContainer.innerHTML = aiCardHtml + tableHtml;
  }

  /**
   * Render the poll data table.
   */
  function renderPollTable(result) {
    const { candidates, weightedPolls } = result;

    const thead = $('pollDataTable').querySelector('thead');
    if (!thead) return;

    // Build candidate headers dynamically
    let candidateHeaders = candidates.map(c => {
      const key = `candidate_${c.id}`;
      const isSorted = tableSortColumn === key;
      const icon = isSorted ? (tableSortAsc ? ' ▲' : ' ▼') : '';
      const sortedClass = isSorted ? 'class="sorted"' : '';
      return `<th data-sort="${key}" ${sortedClass} class="text-right">${c.name} (${c.party})${icon}</th>`;
    }).join('');

    const otherHeaders = [
      { key: 'date', label: '日期' },
      { key: 'pollster', label: '民調機構' },
      { key: 'method', label: '方法' },
      { key: 'sampleSize', label: '樣本數', align: 'text-right' },
    ];

    let startHeaders = otherHeaders.map(h => {
      const isSorted = tableSortColumn === h.key;
      const icon = isSorted ? (tableSortAsc ? ' ▲' : ' ▼') : '';
      const classes = [h.align, isSorted ? 'sorted' : ''].filter(Boolean).join(' ');
      const classAttr = classes ? `class="${classes}"` : '';
      return `<th data-sort="${h.key}" ${classAttr}>${h.label}${icon}</th>`;
    }).join('');

    const endHeaders = [
      { key: 'undecided', label: '未決定', align: 'text-right' },
      { key: 'weight', label: '權重', align: 'text-right' }
    ].map(h => {
      const isSorted = tableSortColumn === h.key;
      const icon = isSorted ? (tableSortAsc ? ' ▲' : ' ▼') : '';
      const classes = [h.align, isSorted ? 'sorted' : ''].filter(Boolean).join(' ');
      const classAttr = classes ? `class="${classes}"` : '';
      return `<th data-sort="${h.key}" ${classAttr}>${h.label}${icon}</th>`;
    }).join('');

    thead.innerHTML = `
      <tr>
        ${startHeaders}
        ${candidateHeaders}
        ${endHeaders}
        <th>來源</th>
      </tr>
    `;

    // Sort polls
    const sorted = sortPolls(weightedPolls, tableSortColumn, tableSortAsc, candidates);

    DOM.pollCountLabel.textContent = `共 ${sorted.length} 筆民調`;

    const methodLabels = {
      'phone+cell': '市話+手機',
      'phone': '電訪',
      'online': '網路',
      'face-to-face': '面訪',
      'ivr': '語音',
    };

    let html = '';
    for (const poll of sorted) {
      const w = poll.weights?.combined ?? 0;
      const weightBar = `<div class="vote-bar-track" style="width:60px;height:4px;display:inline-block;vertical-align:middle;margin-left:4px;">
        <div class="vote-bar-fill" style="width:${(w * 100).toFixed(0)}%;background:var(--gradient-accent);height:100%;border-radius:9999px;"></div>
      </div>`;

      // Candidate support cells
      let candidateCells = candidates.map(c => {
        const val = poll.results[c.id];
        const displayVal = typeof val === 'number' ? val.toFixed(1) + '%' : '-';
        
        let neutralHtml = '';
        if (poll.neutralResults && poll.neutralResults[c.id] != null) {
          const nVal = poll.neutralResults[c.id];
          neutralHtml = `<div class="neutral-sub">中立: ${nVal.toFixed(1)}%</div>`;
        }
        
        return `<td class="number-cell text-right" data-label="${c.name} (${c.party})" style="color: ${c.color}; font-weight: 500; vertical-align: middle;">
          <div class="cell-val"><div>${displayVal}</div>${neutralHtml}</div>
        </td>`;
      }).join('');

      html += `
        <tr data-poll-id="${poll.id}" style="cursor: pointer;" title="點擊檢視民調交叉分析與校正細項">
          <td data-label="日期" class="poll-date-cell">${poll.date}</td>
          <td data-label="民調機構" class="pollster-cell">${poll.pollsterName || poll.pollster}</td>
          <td data-label="方法"><span class="method-badge">${methodLabels[poll.method] || poll.method}</span></td>
          <td data-label="樣本數" class="number-cell text-right">${poll.sampleSize.toLocaleString()}</td>
          ${candidateCells}
          <td data-label="未決定" class="number-cell text-right">${poll.undecided != null ? poll.undecided.toFixed(1) + '%' : '-'}</td>
          <td data-label="權重" class="weight-cell text-right" style="vertical-align: middle; line-height: 1.3;">
            <div class="cell-val">
              <div style="font-weight: 700;">${(w * 100).toFixed(1)}% ${weightBar}</div>
              <div style="font-size: 0.72rem; color: var(--color-text-tertiary); margin-top: 2px;">
                時效:${Math.round((poll.weights?.recency || 0) * 100)}% | 
                樣本:${Math.round((poll.weights?.sample || 0) * 100)}% | 
                信譽:${Math.round((poll.weights?.credibility || 0) * 100)}%
              </div>
            </div>
          </td>
          <td data-label="來源">${poll.source ? `<a href="${poll.source}" class="source-link" target="_blank" rel="noopener">🔗 來源</a>` : '-'}</td>
        </tr>
      `;
    }

    DOM.pollDataBody.innerHTML = html;

    // Sync mobile sort controls (select + direction button)
    const sortSelect = $('pollSortSelect');
    const sortDirBtn = $('pollSortDirBtn');
    if (sortSelect) {
      const sortOptions = [
        { key: 'date', label: '日期' },
        { key: 'pollster', label: '民調機構' },
        { key: 'sampleSize', label: '樣本數' },
        ...candidates.map(c => ({ key: `candidate_${c.id}`, label: `${c.name} 支持度` })),
        { key: 'undecided', label: '未決定' },
        { key: 'weight', label: '權重' },
      ];
      sortSelect.innerHTML = sortOptions
        .map(o => `<option value="${o.key}"${o.key === tableSortColumn ? ' selected' : ''}>${o.label}</option>`)
        .join('');
    }
    if (sortDirBtn) {
      sortDirBtn.textContent = tableSortAsc ? '▲ 由小到大' : '▼ 由大到小';
    }
  }

  /**
   * Sort polls by column.
   */
  function sortPolls(polls, column, ascending, candidates) {
    const sorted = [...polls];
    sorted.sort((a, b) => {
      let va, vb;
      if (column.startsWith('candidate_')) {
        const cid = column.replace('candidate_', '');
        va = a.results[cid] || 0;
        vb = b.results[cid] || 0;
      } else {
        switch (column) {
          case 'date': va = a.date; vb = b.date; break;
          case 'pollster': va = a.pollsterName || a.pollster; vb = b.pollsterName || b.pollster; break;
          case 'method': va = a.method; vb = b.method; break;
          case 'sampleSize': va = a.sampleSize; vb = b.sampleSize; break;
          case 'undecided': va = a.undecided || 0; vb = b.undecided || 0; break;
          case 'weight': va = a.weights?.combined || 0; vb = b.weights?.combined || 0; break;
          default: va = a.date; vb = b.date;
        }
      }
      if (typeof va === 'string') {
        return ascending ? va.localeCompare(vb) : vb.localeCompare(va);
      }
      return ascending ? va - vb : vb - va;
    });
    return sorted;
  }

  /**
   * Render prediction log table.
   */
  function renderPredictionLog(result) {
    const { predictionLog, candidates } = result;

    const thead = $('predictionLogTable').querySelector('thead');
    if (!thead) return;

    let shareHeaders = candidates.map(c => `<th class="text-center">${c.name} 得票率</th>`).join('');
    let probHeaders = candidates.map(c => `<th class="text-center">${c.name} 勝率</th>`).join('');

    thead.innerHTML = `
      <tr>
        <th class="text-center">日期</th>
        <th class="text-center">累計民調數</th>
        ${shareHeaders}
        ${probHeaders}
      </tr>
    `;

    let html = '';
    for (const entry of predictionLog) {
      let shareCells = candidates.map(c => {
        const val = entry.voteShares[c.id];
        return `<td class="number-cell text-center" style="color: ${c.color}; font-weight: 600;">${val != null ? val.toFixed(1) + '%' : '-'}</td>`;
      }).join('');

      let probCells = candidates.map(c => {
        const val = entry.winProbabilities[c.id];
        return `<td class="number-cell text-center" style="font-weight: 600;">${val != null ? (val * 100).toFixed(1) + '%' : '-'}</td>`;
      }).join('');

      html += `
        <tr>
          <td class="text-center">${entry.date}</td>
          <td class="number-cell text-center" style="font-weight: 600;">${entry.pollCount}</td>
          ${shareCells}
          ${probCells}
        </tr>
      `;
    }

    DOM.predictionLogBody.innerHTML = html;
  }

  /**
   * Render all charts.
   */
  function shiftIsoDate(dateStr, deltaDays) {
    if (!dateStr) return null;
    const [y, m, d] = dateStr.split('-').map(Number);
    if (!y || !m || !d) return dateStr;
    const dt = new Date(y, m - 1, d + deltaDays);
    return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`;
  }

  function getRaceDateBounds(result) {
    const dates = [
      ...(result?.weightedPolls || []).map(p => p.date),
      ...(result?.predictionLog || []).map(p => p.date),
      ...(result?.events || []).map(ev => ev.date),
    ].filter(Boolean).sort();
    return {
      min: dates[0] || '',
      max: dates[dates.length - 1] || '',
    };
  }

  function resolveChartRange(bounds) {
    const { min, max } = bounds;
    if (!min || !max || chartRangeState.preset === 'all') {
      return { preset: 'all', start: null, end: null, displayStart: min, displayEnd: max };
    }
    const dayPresets = { '90d': 90, '60d': 60, '30d': 30, '14d': 14 };
    if (dayPresets[chartRangeState.preset]) {
      const shifted = shiftIsoDate(max, -dayPresets[chartRangeState.preset]);
      const start = shifted && shifted > min ? shifted : min;
      return { preset: chartRangeState.preset, start, end: max, displayStart: start, displayEnd: max };
    }
    let start = chartRangeState.start || min;
    let end = chartRangeState.end || max;
    if (start > end) [start, end] = [end, start];
    // Reset if custom window doesn't overlap current race dates
    if (end < min || start > max) {
      chartRangeState = { preset: 'all', start: null, end: null };
      return { preset: 'all', start: null, end: null, displayStart: min, displayEnd: max };
    }
    start = start < min ? min : start;
    end = end > max ? max : end;
    return { preset: 'custom', start, end, displayStart: start, displayEnd: end };
  }

  function syncChartRangeToolbarUI(bounds, resolved, result) {
    const toolbar = $('chartRangeToolbar');
    if (toolbar) {
      toolbar.querySelectorAll('.range-btn').forEach(btn => {
        const active = btn.dataset.range === resolved.preset;
        btn.setAttribute('aria-pressed', active ? 'true' : 'false');
      });
    }
    const startInput = $('chartRangeStart');
    const endInput = $('chartRangeEnd');
    if (startInput && endInput) {
      startInput.min = bounds.min;
      startInput.max = bounds.max;
      endInput.min = bounds.min;
      endInput.max = bounds.max;
      startInput.value = resolved.displayStart || '';
      endInput.value = resolved.displayEnd || '';
    }
    const resetBtn = $('chartRangeResetBtn');
    if (resetBtn) {
      resetBtn.setAttribute('aria-disabled', resolved.preset === 'all' ? 'true' : 'false');
    }
    const statusEl = $('chartRangeStatus');
    if (statusEl) {
      const polls = result?.weightedPolls || [];
      if (resolved.preset === 'all' || !resolved.start || !resolved.end) {
        statusEl.textContent = bounds.min && bounds.max
          ? `顯示全部區間：${bounds.min} ～ ${bounds.max}（共 ${polls.length} 筆民調）`
          : `顯示全部時間區間（共 ${polls.length} 筆民調）`;
      } else {
        const visibleCount = polls.filter(p => p.date >= resolved.start && p.date <= resolved.end).length;
        statusEl.textContent = `放大區間：${resolved.start} ～ ${resolved.end}（${visibleCount} / ${polls.length} 筆民調）`;
      }
    }
  }

  function applyChartRange(nextState) {
    chartRangeState = nextState;
    if (analysisResult) {
      renderCharts(analysisResult);
    }
  }

  function initChartRangeControls() {
    const toolbar = $('chartRangeToolbar');
    if (!toolbar) return;

    toolbar.querySelectorAll('.range-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        const preset = btn.dataset.range || 'all';
        applyChartRange({ preset, start: null, end: null });
      });
    });

    const startInput = $('chartRangeStart');
    const endInput = $('chartRangeEnd');
    const onDateInputChange = () => {
      if (!startInput || !endInput || !startInput.value || !endInput.value) return;
      let start = startInput.value;
      let end = endInput.value;
      if (start > end) {
        [start, end] = [end, start];
        startInput.value = start;
        endInput.value = end;
      }
      applyChartRange({ preset: 'custom', start, end });
    };
    if (startInput) startInput.addEventListener('change', onDateInputChange);
    if (endInput) endInput.addEventListener('change', onDateInputChange);

    const resetBtn = $('chartRangeResetBtn');
    if (resetBtn) {
      resetBtn.addEventListener('click', () => {
        if (resetBtn.getAttribute('aria-disabled') === 'true') return;
        applyChartRange({ preset: 'all', start: null, end: null });
      });
    }

    // Progressive enhancement fallback where native focusgroup is unsupported
    if (!('focusGroup' in HTMLElement.prototype)) {
      const items = Array.from(toolbar.querySelectorAll('button, input'));
      items.forEach((el, idx) => { el.tabIndex = idx === 0 ? 0 : -1; });
      toolbar.addEventListener('focusin', ({ target }) => {
        if (items.includes(target)) {
          items.forEach(el => { el.tabIndex = el === target ? 0 : -1; });
        }
      });
      toolbar.addEventListener('keydown', (e) => {
        const active = document.activeElement;
        if (!items.includes(active)) return;
        // Preserve native Left/Right segment stepping inside date inputs
        if (active.tagName === 'INPUT' && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) return;
        const rtl = getComputedStyle(toolbar).direction === 'rtl';
        const step = e.key === 'ArrowRight' ? (rtl ? -1 : 1)
          : e.key === 'ArrowLeft' ? (rtl ? 1 : -1)
          : e.key === 'Home' ? -items.length
          : e.key === 'End' ? items.length
          : 0;
        if (!step) return;
        e.preventDefault();
        const cur = items.indexOf(active);
        const nextIdx = e.key === 'Home' ? 0
          : e.key === 'End' ? items.length - 1
          : (cur + step + items.length) % items.length;
        items[nextIdx].focus();
      });
    }
  }

  function renderCharts(result) {
    const { candidates, weightedPolls, predictionLog, predictedVoteShares, events = [] } = result;
    const bounds = getRaceDateBounds(result);
    const rangeInfo = resolveChartRange(bounds);
    syncChartRangeToolbarUI(bounds, rangeInfo, result);

    // Render Event Timeline Bar above pollTrendChart
    const eventBar = $('chartEventTimelineBar');
    if (eventBar) {
      if (events && events.length > 0) {
        const typeColorMap = {
          debate: { bg: 'rgba(239, 68, 68, 0.12)', border: 'rgba(239, 68, 68, 0.45)', text: '#dc2626', icon: '🎙️' },
          crossover: { bg: 'rgba(139, 92, 246, 0.14)', border: 'rgba(139, 92, 246, 0.45)', text: '#7c3aed', icon: '⚡' },
          poll_shift: { bg: 'rgba(245, 158, 11, 0.14)', border: 'rgba(245, 158, 11, 0.45)', text: '#d97706', icon: '📊' },
          campaign: { bg: 'rgba(16, 185, 129, 0.14)', border: 'rgba(16, 185, 129, 0.45)', text: '#059669', icon: '🚩' },
          nomination: { bg: 'rgba(59, 130, 246, 0.12)', border: 'rgba(59, 130, 246, 0.4)', text: '#2563eb', icon: '📌' },
        };
        eventBar.innerHTML = `<span style="font-size: 0.78rem; font-weight: 700; color: var(--color-text-secondary); margin-right: 4px; white-space: nowrap;">📅 選戰關鍵節點與辯論標記：</span>` +
          events.map((ev, evIdx) => {
            const st = typeColorMap[ev.category || ev.type] || typeColorMap.nomination;
            const outOfRange = Boolean(rangeInfo.start && rangeInfo.end && (ev.date < rangeInfo.start || ev.date > rangeInfo.end));
            return `<button type="button" class="chart-event-pill is-clickable${outOfRange ? ' is-out-of-range' : ''}" data-ev-date="${ev.date}" title="${ev.description || ev.label} (${ev.date})｜點擊聚焦前後 15 天" style="background: ${st.bg}; border: 1px solid ${st.border}; color: ${st.text};">
              <span class="chart-event-no" style="background: ${ev.color || st.text};">${evIdx + 1}</span>
              <span>${st.icon}</span>
              <span>${ev.date.slice(5)} ${ev.label}</span>
            </button>`;
          }).join('');
        eventBar.querySelectorAll('.chart-event-pill[data-ev-date]').forEach(pill => {
          pill.addEventListener('click', () => {
            const evDate = pill.dataset.evDate;
            if (!evDate) return;
            const s = shiftIsoDate(evDate, -15);
            const e = shiftIsoDate(evDate, 15);
            const clampedStart = bounds.min && s < bounds.min ? bounds.min : s;
            const clampedEnd = bounds.max && e > bounds.max ? bounds.max : e;
            applyChartRange({ preset: 'custom', start: clampedStart, end: clampedEnd });
          });
        });
        eventBar.classList.remove('hidden');
        eventBar.style.display = 'flex';
      } else {
        eventBar.classList.add('hidden');
        eventBar.style.display = 'none';
      }
    }

    const rangeOptions = {
      start: rangeInfo.start,
      end: rangeInfo.end,
      onRangeSelect: ({ start, end }) => applyChartRange({ preset: 'custom', start, end }),
      onRangeReset: () => applyChartRange({ preset: 'all', start: null, end: null }),
    };

    try {
      // Poll trend scatter chart with event annotations & range zoom
      ClearPollCharts.renderPollTrendChart('pollTrendChart', weightedPolls, candidates, events, rangeOptions);
    } catch (e) {
      console.error('[ClearPoll] Failed to render pollTrendChart (possibly missing date adapter):', e);
    }

    try {
      // Win probability trend chart with event annotations & range zoom
      ClearPollCharts.renderWinProbChart('winProbChart', predictionLog, candidates, events, rangeOptions);
    } catch (e) {
      console.error('[ClearPoll] Failed to render winProbChart:', e);
    }

    try {
      // Vote share pie/donut chart
      ClearPollCharts.renderVoteShareBar('voteShareChart', predictedVoteShares, candidates);
    } catch (e) {
      console.error('[ClearPoll] Failed to render voteShareChart:', e);
    }
  }

  // ---- Dashboard Render ----

  function updateCitySelectorUI(city) {
    let matched = false;
    document.querySelectorAll('#citySelector .city-btn').forEach(btn => {
      const isMatch = btn.dataset.city === city;
      btn.classList.toggle('active', isMatch);
      if (isMatch) matched = true;
    });

    if (DOM.otherCitiesSelect) {
      if (!matched) {
        DOM.otherCitiesSelect.value = city;
        DOM.otherCitiesSelect.classList.add('active');
      } else {
        DOM.otherCitiesSelect.value = '';
        DOM.otherCitiesSelect.classList.remove('active');
      }
    }
  }

  async function renderDashboard() {
    // Immediately render base SVG map outline so users never see a blank or stuck card
    if (window.ClearPollMap) {
      ClearPollMap.renderPlaceholderMap('taiwanMapContainer');
    }

    if (DOM.sixMetrosGrid) {
      DOM.sixMetrosGrid.innerHTML = `
        <div style="grid-column: 1 / -1; text-align: center; padding: 40px 0;">
          <div class="loading-shimmer" style="width: 180px; height: 24px; margin: 0 auto;"></div>
          <p class="mt-md" style="color: var(--color-text-secondary);">正在彙整與加權計算直轄市選情大盤...</p>
        </div>
      `;
    }
    if (DOM.otherCountiesGrid) {
      DOM.otherCountiesGrid.innerHTML = `
        <div style="grid-column: 1 / -1; text-align: center; padding: 40px 0;">
          <div class="loading-shimmer" style="width: 180px; height: 24px; margin: 0 auto;"></div>
          <p class="mt-md" style="color: var(--color-text-secondary);">正在彙整與加權計算臺灣省及離島選情大盤...</p>
        </div>
      `;
    }

    if (!electionsMetadata || !pollsterData || !pastResultsData || !historicalDemographicsData) {
      const [electionsData, pollsterD, pastResults, histDemo] = await Promise.all([
        electionsMetadata ? Promise.resolve({ elections: electionsMetadata }) : loadJSON('data/meta/elections.json'),
        pollsterData ? Promise.resolve(pollsterData) : loadJSON('data/meta/pollsters.json'),
        pastResultsData ? Promise.resolve(pastResultsData) : loadJSON('data/history/past-results.json'),
        historicalDemographicsData ? Promise.resolve(historicalDemographicsData) : loadJSON('data/history/historical-demographics.json')
      ]);
      if (!electionsData || !pollsterD) {
        if (DOM.sixMetrosGrid) DOM.sixMetrosGrid.innerHTML = `<div class="card text-center" style="grid-column:1/-1;">資料載入失敗</div>`;
        return;
      }
      electionsMetadata = electionsData.elections;
      pollsterData = pollsterD;
      pastResultsData = pastResults;
      historicalDemographicsData = histDemo;
    }

    const metroCityOrder = ['taipei', 'newtaipei', 'taoyuan', 'taichung', 'tainan', 'kaohsiung'];
    const otherCityOrder = [
      'keelung', 'hsinchucity', 'hsinchucounty',
      'miaoli', 'changhua', 'nantou', 'yunlin',
      'chiayicity', 'chiayicounty', 'pingtung',
      'yilan', 'hualien', 'taitung', 'penghu', 'kinmen', 'lienchiang'
    ];

    if (selectedYear === '2022' || selectedYear === '2018' || selectedYear === '2014') {
      if (DOM.nationalOverviewSection) DOM.nationalOverviewSection.style.display = 'none';
      if (DOM.sixMetrosSection) DOM.sixMetrosSection.style.display = 'none';
      if (DOM.otherCountiesSection) DOM.otherCountiesSection.style.display = 'none';
      if (DOM.historicalTableContainer) {
        DOM.historicalTableContainer.style.display = 'block';

        const buildHistoryRows = (cityList) => cityList.map(city => {
          const electionId = `${selectedYear}-${city}-mayor`;
          const electionMeta = electionsMetadata.find(e => e.id === electionId || (e.city === city && e.year === selectedYear));
          const cityName = electionMeta ? electionMeta.cityName : city;
          const result = pastResultsData ? pastResultsData.results.find(r => r.electionId === electionId) : null;
          const titleLabel = cityName.endsWith('市') ? `${cityName}長` : `${cityName}長`;

          if (!result) {
            return `
              <tr data-city="${city}" data-election-id="${electionId}" style="cursor: pointer;">
                <td style="padding: var(--space-sm) var(--space-md); font-weight: 600;">${cityName}</td>
                <td colspan="7" class="text-center" style="color: var(--color-text-tertiary);">暫無此選區的歷史得票統計數據</td>
              </tr>
            `;
          }

          const sortedCandidates = [...result.candidates].sort((a, b) => b.votes - a.votes);
          const winner = sortedCandidates[0];
          const runnerUp = sortedCandidates[1] || { name: '-', party: '-', voteShare: 0 };
          const lead = winner.voteShare - runnerUp.voteShare;

          const partyColors = { 'DPP': '#1B9431', 'KMT': '#000095', 'TPP': '#28C8C8', 'IND': '#888888', 'OTHER': '#666666' };
          const winnerColor = partyColors[winner.party] || 'var(--color-text-primary)';
          const runnerColor = partyColors[runnerUp.party] || 'var(--color-text-secondary)';

          return `
            <tr data-city="${city}" data-election-id="${electionId}" style="cursor: pointer;" class="hover-row">
              <td class="hist-sum-name" style="padding: var(--space-md) var(--space-md); font-weight: 700; color: var(--color-accent-blue); vertical-align: middle;">
                ${titleLabel}
              </td>
              <td data-label="當選人" style="padding: var(--space-md) var(--space-md); vertical-align: middle;">
                <div class="cell-val">
                  <span style="font-weight: 700; color: ${winnerColor};">${winner.name}</span>
                  <span class="label" style="font-size: 0.72rem; margin-left: 4px; background: var(--color-bg-tertiary);">${winner.party}</span>
                </div>
              </td>
              <td data-label="當選得票數" style="text-align: right; padding: var(--space-md) var(--space-md); font-weight: 600; vertical-align: middle;">
                ${winner.votes.toLocaleString()} 票
              </td>
              <td data-label="當選得票率" style="text-align: right; padding: var(--space-md) var(--space-md); font-weight: 800; color: ${winnerColor}; vertical-align: middle;">
                ${winner.voteShare.toFixed(2)}%
              </td>
              <td data-label="次高票對手" style="padding: var(--space-md) var(--space-md); vertical-align: middle;">
                <div class="cell-val">
                  <span style="font-weight: 600; color: ${runnerColor};">${runnerUp.name}</span>
                  <span class="label" style="font-size: 0.72rem; margin-left: 4px; background: var(--color-bg-tertiary);">${runnerUp.party}</span>
                </div>
              </td>
              <td data-label="次高票得票率" style="text-align: right; padding: var(--space-md) var(--space-md); font-weight: 600; vertical-align: middle;">
                ${runnerUp.voteShare.toFixed(2)}%
              </td>
              <td data-label="領先幅度" style="text-align: right; padding: var(--space-md) var(--space-md); font-weight: 700; color: var(--color-danger); vertical-align: middle;">
                +${lead.toFixed(2)}%
              </td>
              <td data-label="投票率" style="text-align: right; padding: var(--space-md) var(--space-md); color: var(--color-text-secondary); vertical-align: middle;">
                ${result.turnoutRate.toFixed(2)}%
              </td>
            </tr>
          `;
        }).join('');

        const metroRowsHtml = buildHistoryRows(metroCityOrder);
        const otherRowsHtml = buildHistoryRows(otherCityOrder);

        DOM.historicalTableContainer.innerHTML = `
          <div class="card hist-summary-card" style="margin-top: var(--space-md);">
            <h2 style="font-size: 1.4rem; margin-bottom: var(--space-md); font-weight: 800; text-align: center;" class="text-gradient">
              ${selectedYear} 年全國 22 縣市長選舉實際開票統計總表
            </h2>
            <p style="text-align: center; color: var(--color-text-secondary); font-size: 0.9rem; margin-bottom: var(--space-lg);">
              以下為中選會公布之法定實際開票結果（含六都與 16 縣市）。點擊任何縣市行可切換至該選區的深度分析與詳細對照表。
            </p>
            <h3 style="font-size: 1.05rem; font-weight: 700; margin: var(--space-md) 0 var(--space-sm) 0; color: var(--color-text-primary);">🏙️ 直轄市（六都）</h3>
            <div class="table-container" style="margin-bottom: var(--space-xl);">
              <table class="data-table stack-table hist-summary-table">
                <thead>
                  <tr>
                    <th style="text-align: left; padding: var(--space-sm) var(--space-md);">直轄市</th>
                    <th style="text-align: left; padding: var(--space-sm) var(--space-md);">當選人 (政黨)</th>
                    <th style="text-align: right; padding: var(--space-sm) var(--space-md);">當選得票數</th>
                    <th style="text-align: right; padding: var(--space-sm) var(--space-md);">當選得票率</th>
                    <th style="text-align: left; padding: var(--space-sm) var(--space-md);">次高票對手 (政黨)</th>
                    <th style="text-align: right; padding: var(--space-sm) var(--space-md);">次高票得票率</th>
                    <th style="text-align: right; padding: var(--space-sm) var(--space-md);">領先幅度</th>
                    <th style="text-align: right; padding: var(--space-sm) var(--space-md);">投票率</th>
                  </tr>
                </thead>
                <tbody>
                  ${metroRowsHtml}
                </tbody>
              </table>
            </div>
            <h3 style="font-size: 1.05rem; font-weight: 700; margin: var(--space-md) 0 var(--space-sm) 0; color: var(--color-text-primary);">🗺️ 臺灣省及離島（16 縣市）</h3>
            <div class="table-container">
              <table class="data-table stack-table hist-summary-table">
                <thead>
                  <tr>
                    <th style="text-align: left; padding: var(--space-sm) var(--space-md);">縣市</th>
                    <th style="text-align: left; padding: var(--space-sm) var(--space-md);">當選人 (政黨)</th>
                    <th style="text-align: right; padding: var(--space-sm) var(--space-md);">當選得票數</th>
                    <th style="text-align: right; padding: var(--space-sm) var(--space-md);">當選得票率</th>
                    <th style="text-align: left; padding: var(--space-sm) var(--space-md);">次高票對手 (政黨)</th>
                    <th style="text-align: right; padding: var(--space-sm) var(--space-md);">次高票得票率</th>
                    <th style="text-align: right; padding: var(--space-sm) var(--space-md);">領先幅度</th>
                    <th style="text-align: right; padding: var(--space-sm) var(--space-md);">投票率</th>
                  </tr>
                </thead>
                <tbody>
                  ${otherRowsHtml}
                </tbody>
              </table>
            </div>
          </div>
        `;

        DOM.historicalTableContainer.querySelectorAll('tr[data-election-id]').forEach(row => {
          row.addEventListener('click', () => {
            const eid = row.dataset.electionId;
            const city = row.dataset.city;
            selectedCity = city;
            currentElectionId = eid;
            updateCitySelectorUI(city);
            switchTab('detail');
          });
        });
      }
      initScrollAnimations();
      return;
    }

    // 2026 Prediction View
    if (DOM.nationalOverviewSection) DOM.nationalOverviewSection.style.display = 'block';
    if (DOM.sixMetrosSection) DOM.sixMetrosSection.style.display = 'block';
    if (DOM.otherCountiesSection) DOM.otherCountiesSection.style.display = 'block';
    if (DOM.historicalTableContainer) DOM.historicalTableContainer.style.display = 'none';

    const year2026Elections = electionsMetadata.filter(e => e.year === '2026');
    const countyResults = {};

    const buildCardHtml = async (election) => {
      try {
        const data = await loadElectionData(election.id);
        if (!data || !data.polls || data.polls.polls.length === 0) {
          throw new Error(`No polls for ${election.id}`);
        }

        if (!historicalDemographicsData) {
          historicalDemographicsData = await loadJSON('data/history/historical-demographics.json');
        }
        const cityScenario = getScenarioOptionsForElection(election.id);
        const cityCustomized = isScenarioCustomized(cityScenario);
        const result = ClearPollModel.analyze(data.polls, data.pollsters, {
          ...cityScenario,
          historicalDemographics: historicalDemographicsData,
          pastResults: data.pastResults
        });

        const sortedCands = [...election.candidates]
          .map(c => ({
            ...c,
            share: result.predictedVoteShares[c.id] || 0,
            prob: result.winProbabilities ? (result.winProbabilities[c.id] || 0) : 0
          }))
          .sort((a, b) => b.share - a.share);

        const leader = sortedCands[0] || election.candidates[0];
        const runner = sortedCands[1] || null;
        const margin = runner ? Math.abs(leader.share - runner.share) : 99;
        const rating = ClearPollModel.getOpportunityRating(margin, leader.prob);

        countyResults[election.city] = {
          election,
          result,
          leader,
          runner,
          margin,
          rating
        };

        const barsHtml = election.candidates.map(c => {
          const share = result.predictedVoteShares[c.id] || 0;
          const ci = result.ci95 ? result.ci95[c.id] : null;
          const ciTag = ci ? `<span class="ci-badge" style="font-size:0.7rem; font-weight:400; padding:1px 5px;">CI: ${ci.lower}%~${ci.upper}%</span>` : '';
          return `
            <div class="dash-cand-row">
              <div class="dash-cand-info">
                <span style="color: ${c.color}; font-weight: 700;">${c.name} (${c.party}) ${ciTag}</span>
                <span style="color: ${c.color}; font-weight: 800;">${share.toFixed(1)}%</span>
              </div>
              <div class="dash-progress-track">
                <div class="dash-progress-fill" style="width: ${share.toFixed(1)}%; background-color: ${c.color};"></div>
              </div>
            </div>
          `;
        }).join('');

        const oppText = rating.text;
        const badgeClass = rating.level;
        const statusClass = election.status === 'completed' ? 'completed' : 'upcoming';
        const statusText = election.status === 'completed' ? '已落幕' : '預測中';

        const aiAssessment = result.aiAssessment || ClearPollModel.getAIElectionAssessment(election.id, election.city, result);
        const aiBriefHtml = aiAssessment ? `
          <div class="dash-ai-assessment">
            <span class="dash-ai-tag">🤖 AI MODEL 評估簡評</span>
            <p class="dash-ai-text">${aiAssessment.shortBrief}</p>
          </div>
        ` : '';

        return `
          <div class="dashboard-card" data-election-id="${election.id}" data-city="${election.city}" data-region="${election.region || 'north'}">
            <div>
              <div class="dash-card-header">
                <span class="dash-city-name">${election.cityName}</span>
                <div style="display: inline-flex; align-items: center; gap: 6px;">
                  ${cityCustomized ? '<span class="dash-status-label" style="background: rgba(245, 158, 11, 0.16); color: #B45309; border: 1px solid rgba(245, 158, 11, 0.45);" title="此縣市已套用您於深度分析頁調整的獨立模擬參數">🔬 已自訂模擬</span>' : ''}
                  <span class="dash-status-label ${statusClass}">${statusText}</span>
                </div>
              </div>
              <div class="dash-card-body">
                ${barsHtml}
                ${aiBriefHtml}
              </div>
            </div>
            <div class="dash-card-footer">
              <div>
                <span class="dash-win-badge" style="color: ${leader.color};">${leader.name}</span>
                <span class="win-opportunity-badge ${badgeClass}" style="margin-left: 6px; padding: 2px 8px; font-size: 0.72rem;">${oppText}</span>
              </div>
              <span class="dash-detail-link">深度分析 →</span>
            </div>
          </div>
        `;
      } catch (err) {
        console.error(`Failed to render card for ${election.id}:`, err);
        return `
          <div class="dashboard-card" style="opacity: 0.85; cursor: default;" data-city="${election.city}" data-region="${election.region || 'north'}">
            <div class="dash-card-header">
              <span class="dash-city-name">${election.cityName}</span>
              <span class="dash-status-label construction">資料收集中</span>
            </div>
            <div class="dash-construction-body">
              <div style="font-size: 2rem; margin-bottom: var(--space-xs);">🚧</div>
              <div style="font-weight: 600;">即將收錄</div>
              <div style="font-size: 0.72rem; color: var(--color-text-tertiary);">敬請期待最新民調</div>
            </div>
          </div>
        `;
      }
    };

    const metroElections = metroCityOrder
      .map(city => year2026Elections.find(e => e.city === city))
      .filter(Boolean);

    const otherElections = otherCityOrder
      .map(city => year2026Elections.find(e => e.city === city))
      .filter(Boolean);

    const [metroCards, otherCards] = await Promise.all([
      Promise.all(metroElections.map(buildCardHtml)),
      Promise.all(otherElections.map(buildCardHtml))
    ]);

    if (DOM.sixMetrosGrid) DOM.sixMetrosGrid.innerHTML = metroCards.join('');
    if (DOM.otherCountiesGrid) DOM.otherCountiesGrid.innerHTML = otherCards.join('');

    const handleCountyFocus = (cityKey, electionId) => {
      const targetCard = document.querySelector(`.dashboard-card[data-city="${cityKey}"]`);
      if (!targetCard) return;

      if (targetCard.closest('#otherCountiesGrid')) {
        const region = targetCard.dataset.region;
        const activeFilterBtn = document.querySelector('#regionFilterBar .region-btn.active');
        if (activeFilterBtn && activeFilterBtn.dataset.region !== 'all' && activeFilterBtn.dataset.region !== region) {
          document.querySelectorAll('#regionFilterBar .region-btn').forEach(b => b.classList.toggle('active', b.dataset.region === 'all'));
          document.querySelectorAll('#otherCountiesGrid .dashboard-card').forEach(c => c.style.display = '');
        }
      }

      targetCard.scrollIntoView({ behavior: 'smooth', block: 'center' });
      targetCard.classList.add('map-highlight-pulse');
      setTimeout(() => targetCard.classList.remove('map-highlight-pulse'), 1800);
    };

    if (window.ClearPollMap) {
      await ClearPollMap.renderMap('taiwanMapContainer', electionsMetadata, countyResults, handleCountyFocus);
      ClearPollMap.renderPartyStatistics('partyStatsContainer', countyResults);
    }

    document.querySelectorAll('.county-chip').forEach(chip => {
      chip.addEventListener('click', (e) => {
        e.stopPropagation();
        const name = chip.textContent.split('(')[0].trim();
        const match = Object.values(countyResults).find(cr => cr.election.cityName.includes(name));
        if (match) {
          handleCountyFocus(match.election.city, match.election.id);
        }
      });
    });

    if (DOM.regionFilterBar) {
      DOM.regionFilterBar.querySelectorAll('.region-btn').forEach(btn => {
        btn.addEventListener('click', () => {
          DOM.regionFilterBar.querySelectorAll('.region-btn').forEach(b => b.classList.remove('active'));
          btn.classList.add('active');
          const reg = btn.dataset.region;
          document.querySelectorAll('#otherCountiesGrid .dashboard-card').forEach(card => {
            if (reg === 'all' || card.dataset.region === reg) {
              card.style.display = '';
            } else {
              card.style.display = 'none';
            }
          });
        });
      });
    }

    document.querySelectorAll('.dashboard-card[data-election-id]').forEach(card => {
      card.addEventListener('click', () => {
        const eid = card.dataset.electionId;
        const city = card.dataset.city;
        selectedCity = city;
        currentElectionId = eid;
        updateCitySelectorUI(city);
        switchTab('detail');
      });
    });

    initScrollAnimations();
  }
  // ---- Scroll Animations ----

  function initScrollAnimations() {
    // Immediately mark visible any elements already within or near the viewport
    document.querySelectorAll('.fade-in, .slide-up').forEach((el) => {
      const rect = el.getBoundingClientRect();
      if (rect.top < window.innerHeight + 100) {
        el.classList.add('visible');
      }
    });

    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) {
            entry.target.classList.add('visible');
            observer.unobserve(entry.target);
          }
        }
      },
      {
        rootMargin: '100px 0px 100px 0px',
        threshold: 0,
      }
    );

    document.querySelectorAll('.fade-in:not(.visible), .slide-up:not(.visible)').forEach((el) => {
      observer.observe(el);
    });
  }

  // ---- Header Scroll Effect ----

  function initHeaderScroll() {
    const header = $('siteHeader');
    window.addEventListener('scroll', () => {
      header.classList.toggle('scrolled', window.scrollY > 10);
    }, { passive: true });
  }

  // ---- Table Sorting ----

  function initTableSorting() {
    const sortSelect = $('pollSortSelect');
    const sortDirBtn = $('pollSortDirBtn');
    if (sortSelect) {
      sortSelect.addEventListener('change', () => {
        tableSortColumn = sortSelect.value;
        tableSortAsc = tableSortColumn === 'pollster';
        if (analysisResult) renderPollTable(analysisResult);
      });
    }
    if (sortDirBtn) {
      sortDirBtn.addEventListener('click', () => {
        tableSortAsc = !tableSortAsc;
        if (analysisResult) renderPollTable(analysisResult);
      });
    }

    const table = $('pollDataTable');
    if (!table) return;

    table.addEventListener('click', (e) => {
      const th = e.target.closest('thead th[data-sort]');
      if (!th) return;

      const col = th.dataset.sort;

      // Toggle direction
      if (tableSortColumn === col) {
        tableSortAsc = !tableSortAsc;
      } else {
        tableSortColumn = col;
        tableSortAsc = false;
      }

      // Re-render
      if (analysisResult) {
        renderPollTable(analysisResult);
      }
    });
  }

  // ---- 2D Switcher Navigation ----

  function init2DNavigation() {
    // City buttons
    DOM.citySelector.addEventListener('click', async (e) => {
      const btn = e.target.closest('.city-btn');
      if (!btn) return;

      document.querySelectorAll('#citySelector .city-btn').forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      if (DOM.otherCitiesSelect) {
        DOM.otherCitiesSelect.value = '';
        DOM.otherCitiesSelect.classList.remove('active');
      }
      selectedCity = btn.dataset.city;

      updateElectionId();
      syncUrlHash();
      await loadAndRender(currentElectionId);
    });

    // Other 16 cities dropdown
    if (DOM.otherCitiesSelect) {
      DOM.otherCitiesSelect.addEventListener('change', async (e) => {
        const city = e.target.value;
        if (!city) return;
        document.querySelectorAll('#citySelector .city-btn').forEach(b => b.classList.remove('active'));
        DOM.otherCitiesSelect.classList.add('active');
        selectedCity = city;

        updateElectionId();
        syncUrlHash();
        await loadAndRender(currentElectionId);
      });
    }

    // Year buttons
    DOM.yearSelector.addEventListener('click', async (e) => {
      const btn = e.target.closest('.year-btn');
      if (!btn) return;

      document.querySelectorAll('#yearSelector .year-btn').forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      selectedYear = btn.dataset.year;

      updateElectionId();
      syncUrlHash();

      if (activeTab === 'dashboard') {
        renderDashboard();
      } else {
        await loadAndRender(currentElectionId);
      }
    });

    // Handle "Under Construction" demo links
    document.addEventListener('click', async (e) => {
      const btn = e.target.closest('.btn-demo-link');
      if (!btn) return;

      const targetCity = btn.dataset.targetCity;
      const targetYear = btn.dataset.targetYear;

      // Set active city button
      document.querySelectorAll('#citySelector .city-btn').forEach(b => {
        b.classList.toggle('active', b.dataset.city === targetCity);
      });
      // Set active year button
      document.querySelectorAll('#yearSelector .year-btn').forEach(b => {
        b.classList.toggle('active', b.dataset.year === targetYear);
      });

      selectedCity = targetCity;
      selectedYear = targetYear;
      
      updateElectionId();
      syncUrlHash();
      await loadAndRender(currentElectionId);
    });
  }

  function updateElectionId() {
    currentElectionId = `${selectedYear}-${selectedCity}-mayor`;
  }

  // ---- SPA Navigation ----

  async function renderMethodology() {
    const tbody = document.getElementById('pollsterWeightsTableBody');
    if (!tbody) return;

    tbody.innerHTML = `
      <tr>
        <td colspan="4" class="text-center" style="padding: var(--space-md); color: var(--color-text-secondary);">
          載入民調機構信譽評分中...
        </td>
      </tr>
    `;

    // Ensure metadata is loaded
    if (!pollsterData) {
      const pollsterD = await loadJSON('data/meta/pollsters.json');
      if (!pollsterD) {
        tbody.innerHTML = `
          <tr>
            <td colspan="4" class="text-center" style="padding: var(--space-md); color: var(--color-danger);">
              資料載入失敗
            </td>
          </tr>
        `;
        return;
      }
      pollsterData = pollsterD;
    }

    const pollsters = pollsterData.pollsters || [];
    
    // Sort pollsters by credibilityScore descending
    const sortedPollsters = [...pollsters].sort((a, b) => b.credibilityScore - a.credibilityScore);

    tbody.innerHTML = sortedPollsters.map(p => {
      let leanText = '中立';
      let leanStyle = 'color: var(--color-text-secondary);';
      if (p.leanDirection === 'blue') {
        leanText = '偏藍';
        leanStyle = 'color: #3b82f6; font-weight: 600;';
      } else if (p.leanDirection === 'slightly-blue') {
        leanText = '略藍';
        leanStyle = 'color: #60a5fa; font-weight: 500;';
      } else if (p.leanDirection === 'green') {
        leanText = '偏綠';
        leanStyle = 'color: #10b981; font-weight: 600;';
      } else if (p.leanDirection === 'slightly-green') {
        leanText = '略綠';
        leanStyle = 'color: #34d399; font-weight: 500;';
      }

      const scorePercent = (p.credibilityScore * 100).toFixed(0) + '%';
      
      return `
        <tr>
          <td class="pollster-name-cell" style="padding: var(--space-sm) var(--space-md); vertical-align: middle;">
            <div style="font-weight: 700;">${p.name}</div>
            <div style="font-size: 0.75rem; color: var(--color-text-tertiary);">${p.fullName}</div>
          </td>
          <td data-label="信譽得分" style="text-align: center; padding: var(--space-sm) var(--space-md); vertical-align: middle;">
            <div class="cell-val">
              <div style="font-weight: 800; font-size: 1.1rem; color: var(--color-accent-blue);">${p.credibilityScore.toFixed(2)}</div>
              <div class="vote-bar-track" style="width: 80px; height: 6px; margin: 4px auto 0 auto; border-radius: 3px;">
                <div class="vote-bar-fill" style="width: ${p.credibilityScore * 100}%; height: 100%; background: var(--color-accent-blue); border-radius: 3px;"></div>
              </div>
            </div>
          </td>
          <td data-label="調查方法" style="padding: var(--space-sm) var(--space-md); font-size: 0.85rem; color: var(--color-text-secondary); vertical-align: middle;">
            ${p.methodology || '電話調查'}
          </td>
          <td data-label="信譽與加權說明" style="padding: var(--space-sm) var(--space-md); font-size: 0.85rem; color: var(--color-text-secondary); line-height: 1.5; vertical-align: middle;">
            <div>${p.notes || ''}</div>
            <div style="font-size: 0.72rem; margin-top: 4px; ${leanStyle}">傾向偏向：${leanText} (偏差值: ${p.leanMagnitude || 0.0})</div>
          </td>
        </tr>
      `;
    }).join('');

    // Trigger MathJax re-render for formulas in methodology tab if available
    if (window.MathJax && typeof window.MathJax.typesetPromise === 'function') {
      window.MathJax.typesetPromise([DOM.methodologyViewSection]).catch(() => {});
    }

    initScrollAnimations();
  }

  function updateDocumentTitle() {
    if (activeTab === 'dashboard') {
      document.title = selectedYear === '2026'
        ? 'ClearPoll 透析民調 — 2026 全台選戰版圖總覽'
        : `ClearPoll 透析民調 — ${selectedYear} 全國市長實際開票統計`;
    } else if (activeTab === 'methodology') {
      document.title = 'ClearPoll 透析民調 — 預測模型方法說明';
    } else if (activeTab === 'detail') {
      const meta = electionsMetadata ? electionsMetadata.find(e => e.id === currentElectionId) : null;
      const titleName = meta ? meta.name : `${selectedCity}選情預測`;
      document.title = `${titleName} — ClearPoll 透析民調`;
    }
  }

  function syncUrlHash(replace = false) {
    let hash = '';
    if (activeTab === 'dashboard') {
      hash = selectedYear !== '2026' ? `#dashboard/${selectedYear}` : '#dashboard';
    } else if (activeTab === 'methodology') {
      hash = '#methodology';
    } else if (activeTab === 'detail') {
      hash = `#detail/${selectedYear}/${selectedCity}`;
    }
    if (window.location.hash !== hash) {
      if (replace) {
        history.replaceState(null, '', hash);
      } else {
        history.pushState(null, '', hash);
      }
    }
    updateDocumentTitle();
  }

  function handleHashRoute() {
    const rawHash = (window.location.hash || '').replace(/^#/, '').trim();
    if (!rawHash || rawHash === 'dashboard' || rawHash.startsWith('dashboard/')) {
      const parts = rawHash.split('/');
      if (parts[1]) {
        selectedYear = parts[1];
        document.querySelectorAll('#yearSelector .year-btn').forEach(b => {
          b.classList.toggle('active', b.dataset.year === selectedYear);
        });
      }
      switchTab('dashboard', false);
    } else if (rawHash === 'methodology') {
      switchTab('methodology', false);
    } else if (rawHash.startsWith('detail')) {
      const parts = rawHash.split('/');
      if (parts.length >= 3) {
        selectedYear = parts[1];
        selectedCity = parts[2];
      } else if (parts.length === 2) {
        selectedCity = parts[1];
      }
      updateElectionId();
      updateCitySelectorUI(selectedCity);
      document.querySelectorAll('#yearSelector .year-btn').forEach(b => {
        b.classList.toggle('active', b.dataset.year === selectedYear);
      });
      switchTab('detail', false);
    }
    updateDocumentTitle();
  }

  function switchTab(tab, updateHash = true) {
    activeTab = tab;
    
    // Update header nav active styles
    $('navLinkDashboard').classList.toggle('active', tab === 'dashboard');
    $('navLinkDetail').classList.toggle('active', tab === 'detail');
    $('navLinkMethodology').classList.toggle('active', tab === 'methodology');

    // Update section visibility
    DOM.dashboardSection.classList.toggle('hidden', tab !== 'dashboard');
    DOM.methodologyViewSection.classList.toggle('hidden', tab !== 'methodology');

    // Ensure all elements in the shown section are marked visible immediately (never stay opacity: 0)
    const activeSection = tab === 'dashboard' ? DOM.dashboardSection
                        : tab === 'methodology' ? DOM.methodologyViewSection
                        : DOM.appContent;
    if (activeSection) {
      activeSection.classList.add('visible');
      activeSection.querySelectorAll('.fade-in, .slide-up').forEach(el => el.classList.add('visible'));
    }

    if (updateHash) {
      syncUrlHash();
    } else {
      updateDocumentTitle();
    }

    if (tab === 'detail') {
      document.querySelector('.nav-switcher-container').classList.remove('hidden');
      DOM.citySelector.classList.remove('hidden');
      loadAndRender(currentElectionId);
    } else if (tab === 'dashboard') {
      document.querySelector('.nav-switcher-container').classList.remove('hidden');
      DOM.citySelector.classList.add('hidden');
      
      DOM.loadingState.classList.add('hidden');
      DOM.constructionState.classList.add('hidden');
      DOM.appContent.classList.add('hidden');

      renderDashboard();
    } else if (tab === 'methodology') {
      document.querySelector('.nav-switcher-container').classList.add('hidden');
      
      DOM.loadingState.classList.add('hidden');
      DOM.constructionState.classList.add('hidden');
      DOM.appContent.classList.add('hidden');

      renderMethodology();
    }
  }

  function initSPANavigation() {
    $('navLinkDashboard').addEventListener('click', () => switchTab('dashboard'));
    $('navLinkDetail').addEventListener('click', () => switchTab('detail'));
    $('navLinkMethodology').addEventListener('click', () => switchTab('methodology'));
    window.addEventListener('popstate', handleHashRoute);
  }

  // ---- Font Size Adjuster ----

  function initFontAdjuster() {
    const setFontScale = (scale) => {
      currentFontScale = scale;
      try {
        localStorage.setItem('clearPollFontScale', scale);
      } catch (e) {
        console.warn('[ClearPoll] localStorage set failed:', e);
      }
      document.documentElement.style.setProperty('--font-scale', scale);

      document.querySelectorAll('#fontAdjuster .font-btn').forEach(btn => btn.classList.remove('active'));
      if (scale < 1.0) {
        $('fontSizeDown').classList.add('active');
      } else if (scale > 1.0) {
        $('fontSizeUp').classList.add('active');
      } else {
        $('fontSizeReset').classList.add('active');
      }
    };

    // Set initial scale
    setFontScale(currentFontScale);

    $('fontSizeDown').addEventListener('click', () => {
      if (currentFontScale > 0.85) setFontScale(parseFloat((currentFontScale - 0.15).toFixed(2)));
    });
    $('fontSizeReset').addEventListener('click', () => {
      setFontScale(1.0);
    });
    $('fontSizeUp').addEventListener('click', () => {
      if (currentFontScale < 1.30) setFontScale(parseFloat((currentFontScale + 0.15).toFixed(2)));
    });
  }

  function renderHistoricalComparison(city, pastResults) {
    const container = DOM.historicalGrid;
    if (!container || !pastResults || !pastResults.results) return;

    // Filter past results for this city
    const cityResults = pastResults.results.filter(r => {
      const parts = r.electionId.split('-');
      return parts[1] === city;
    });

    if (cityResults.length === 0) {
      container.innerHTML = `<div class="card text-center" style="padding:40px;">暫無此選區的歷史得票統計數據</div>`;
      return;
    }

    const cityMeta = electionsMetadata?.find(e => e.city === city);
    const cityName = cityMeta ? cityMeta.cityName : city;

    function getPartyVisual(c, electionType) {
      let color = '#666666';
      let className = 'other';
      let partyLabel = c.party;

      if (c.party === 'DPP') {
        color = '#1B9431';
        className = 'dpp';
        partyLabel = '民進黨';
      } else if (c.party === 'KMT') {
        color = '#000095';
        className = 'kmt';
        partyLabel = '國民黨';
      } else if (c.party === 'TPP') {
        color = '#28C8C8';
        className = 'tpp';
        partyLabel = '民眾黨';
      } else if (c.id === 'pfp' || (c.name && c.name.includes('親民')) || (c.name && c.name.includes('宋楚瑜'))) {
        color = '#ea580c';
        className = 'pfp';
        partyLabel = '親民黨';
      } else if (c.id === 'npp' || (c.name && c.name.includes('時代力量'))) {
        color = '#f59e0b';
        className = 'npp';
        partyLabel = '時代力量';
      } else if (c.party === 'IND') {
        color = '#64748b';
        className = 'ind';
        partyLabel = '無黨籍';
      }

      return { color, className, partyLabel };
    }

    function renderCard(r, cardTitle, electionType) {
      const rowsHtml = r.candidates.map(c => {
        const visual = getPartyVisual(c, electionType);
        const color = visual.color;
        const colorClass = visual.className;

        let candidateTitle = c.name;
        if (electionType === 'mayor') {
          const pLabel = visual.partyLabel || (c.party === 'IND' ? '無黨籍' : c.party);
          candidateTitle = c.id === 'others' || c.name === '其他候選人' ? c.name : `${c.name} (${pLabel})`;
        } else if (electionType === 'president') {
          const pLabel = (c.party === 'OTHER' && c.name.includes('宋楚瑜')) ? '親民黨' : (visual.partyLabel || c.party);
          candidateTitle = `${c.name} (${pLabel})`;
        } else {
          // partylist: c.name is already the full party name (e.g. 民主進步黨, 中國國民黨)
          candidateTitle = c.name;
        }

        let badgeHtml = '';
        if (c.elected) {
          if (electionType === 'partylist') {
            badgeHtml = '<span class="label" style="font-size:0.72rem; margin-left:6px; background:#dcfce7; color:#15803d; border:1px solid #bbf7d0; padding:1px 5px; border-radius:4px; font-weight:600; white-space:nowrap; vertical-align:middle;" title="跨過5%門檻分配席次">🏆 獲分配席次</span>';
          } else {
            badgeHtml = '<span style="font-size:0.85rem; margin-left:4px; white-space:nowrap; vertical-align:middle;" title="當選">🏆</span>';
          }
        }

        return `
          <tr>
            <td class="candidate-col" style="color:${color};">
              <div style="display:inline-flex; align-items:center; white-space:nowrap; gap:2px;">
                <span>${candidateTitle}</span>${badgeHtml}
              </div>
            </td>
            <td class="bar-col">
              <div style="height:8px; background:var(--color-bg-secondary); border-radius:4px; overflow:hidden; width:100%; min-width:60px;">
                <div class="vote-bar-fill ${colorClass} animate-bar" style="width:${c.voteShare}%; background-color:${color}; height:100%; border-radius:4px;"></div>
              </div>
            </td>
            <td class="stat-col">
              <span style="color:${color}; font-weight:700; font-size:0.92rem;">${c.voteShare.toFixed(1)}%</span>
              <span style="font-size:0.75rem; color:var(--color-text-tertiary); margin-left:4px;">(${c.votes.toLocaleString()} 票)</span>
            </td>
          </tr>
        `;
      }).join('');

      return `
        <div class="card historical-card" style="display:flex; flex-direction:column; justify-content:space-between; margin-bottom:0;">
          <div>
            <div class="card-header" style="display:flex; justify-content:space-between; align-items:center; border-bottom:1px solid var(--color-border); padding-bottom:var(--space-xs); margin-bottom:var(--space-sm); gap:8px;">
              <h3 class="historical-card-title" title="${cardTitle}">${cardTitle}</h3>
              <span class="historical-card-date">${r.date}</span>
            </div>
            <div class="card-body" style="padding:0; overflow-x:auto;">
              <table class="historical-table">
                <tbody>
                  ${rowsHtml}
                </tbody>
              </table>
            </div>
          </div>
          <div style="border-top:1px dashed var(--color-border); margin-top:var(--space-md); padding-top:var(--space-xs); display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:6px;">
            <span style="font-size:0.78rem; color:var(--color-text-tertiary); white-space:nowrap;">
              投票率：<strong style="color:var(--color-text-secondary);">${r.turnoutRate ? r.turnoutRate.toFixed(2) + '%' : 'N/A'}</strong>
            </span>
            <span style="font-size:0.78rem; color:var(--color-text-tertiary); white-space:nowrap;">
              有效票：<strong style="color:var(--color-text-secondary);">${r.totalVotes ? r.totalVotes.toLocaleString() + ' 票' : 'N/A'}</strong>
            </span>
          </div>
        </div>
      `;
    }

    let shiftCardHtml = '';
    if (analysisResult && analysisResult.partisanShift && analysisResult.partisanShift.past2022) {
      const ps = analysisResult.partisanShift;
      const shift = ps.shift;
      const past = ps.past2022;
      const pred = ps.predicted2026;

      const swingBadgeColor = shift.direction === 'blue' ? '#3b82f6' : (shift.direction === 'green' ? '#10b981' : '#6b7280');
      const swingBadgeText = shift.direction === 'blue'
        ? `泛藍位移 +${shift.netBlueSwing}%`
        : (shift.direction === 'green' ? `泛綠位移 +${Math.abs(shift.netBlueSwing)}%` : '板塊穩定五五波');

      shiftCardHtml = `
        <div class="card" style="border-top: 4px solid ${swingBadgeColor}; margin-bottom: var(--space-md); box-shadow: var(--shadow-md);">
          <div class="card-header" style="display:flex; justify-content:space-between; align-items:center; border-bottom: 1px solid var(--color-border); padding-bottom: var(--space-xs); margin-bottom: var(--space-sm);">
            <div style="display:flex; align-items:center; gap:8px;">
              <span style="font-size:1.3rem;">📊</span>
              <div>
                <h3 style="font-weight:800; font-size:1.15rem; margin:0;">民意板塊位移指數 (Partisan Shift Index)</h3>
                <span style="font-size:0.75rem; color: var(--color-text-tertiary);">對照中選會 2022 實際開票 vs 2026 ClearPoll 最新預測</span>
              </div>
            </div>
            <span class="label" style="font-size:0.8rem; font-weight:700; background: ${swingBadgeColor}15; color: ${swingBadgeColor}; border: 1px solid ${swingBadgeColor}40; padding:4px 10px; border-radius:6px; white-space:nowrap; flex-shrink:0;">
              ${swingBadgeText}
            </span>
          </div>
          <div class="card-body" style="padding:0;">
            <p style="font-size: 0.9rem; line-height: 1.6; color: var(--color-text-secondary); margin-bottom: var(--space-md);">
              ${shift.summary}
            </p>
            <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 140px), 1fr)); gap: 12px;">
              <div style="background: var(--color-bg-secondary); padding: 12px; border-radius: 8px; border: 1px solid var(--color-border);">
                <div style="font-size: 0.75rem; color: var(--color-text-tertiary); font-weight:600;">泛藍板塊消長</div>
                <div style="font-size: 1.3rem; font-weight: 800; color: #3b82f6; margin: 4px 0;">
                  ${shift.blueDelta >= 0 ? '+' : ''}${shift.blueDelta}%
                </div>
                <div style="font-size: 0.75rem; color: var(--color-text-secondary);">2022: ${past.blueShare}% → 2026: ${pred.blueShare}%</div>
              </div>
              <div style="background: var(--color-bg-secondary); padding: 12px; border-radius: 8px; border: 1px solid var(--color-border);">
                <div style="font-size: 0.75rem; color: var(--color-text-tertiary); font-weight:600;">泛綠板塊消長</div>
                <div style="font-size: 1.3rem; font-weight: 800; color: #10b981; margin: 4px 0;">
                  ${shift.greenDelta >= 0 ? '+' : ''}${shift.greenDelta}%
                </div>
                <div style="font-size: 0.75rem; color: var(--color-text-secondary);">2022: ${past.greenShare}% → 2026: ${pred.greenShare}%</div>
              </div>
              <div style="background: var(--color-bg-secondary); padding: 12px; border-radius: 8px; border: 1px solid var(--color-border);">
                <div style="font-size: 0.75rem; color: var(--color-text-tertiary); font-weight:600;">第三勢力／其他</div>
                <div style="font-size: 1.3rem; font-weight: 800; color: #f59e0b; margin: 4px 0;">
                  ${shift.otherDelta >= 0 ? '+' : ''}${shift.otherDelta}%
                </div>
                <div style="font-size: 0.75rem; color: var(--color-text-secondary);">2022: ${past.otherShare}% → 2026: ${pred.otherShare}%</div>
              </div>
              <div style="background: var(--color-bg-secondary); padding: 12px; border-radius: 8px; border: 1px solid var(--color-border);">
                <div style="font-size: 0.75rem; color: var(--color-text-tertiary); font-weight:600;">藍綠淨位移 (Net Swing)</div>
                <div style="font-size: 1.3rem; font-weight: 800; color: ${swingBadgeColor}; margin: 4px 0;">
                  ${shift.netBlueSwing >= 0 ? `藍 +${shift.netBlueSwing}%` : `綠 +${Math.abs(shift.netBlueSwing)}%`}
                </div>
                <div style="font-size: 0.75rem; color: var(--color-text-secondary);">2022勝者：${past.winner}</div>
              </div>
            </div>
          </div>
        </div>
      `;
    }

    // Dual Switcher Bar: Layout mode (2+2+2 grid vs full-width table) & Range mode (all vs recent)
    const filterBarHtml = `
      <div class="historical-filter-bar" style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:12px; margin-bottom:var(--space-md); background:var(--color-bg-secondary); padding:10px 16px; border-radius:12px; border:1px solid var(--color-border);">
        <div style="font-size:0.85rem; color:var(--color-text-secondary); font-weight:600; display:flex; align-items:center; gap:6px;">
          <span>🗳️ 歷屆中選會選舉真實得票紀錄</span>
          <span style="font-size:0.75rem; color:var(--color-text-tertiary); font-weight:normal;">（依年份週期排列・已收錄 2014~2024 縣市長、總統及政黨票選舉）</span>
        </div>
        <div style="display:flex; align-items:center; gap:10px; flex-wrap:wrap;">
          <!-- Layout Switcher -->
          <div class="hist-toggle-group">
            <button type="button" class="hist-btn hist-layout-btn ${historicalViewLayout === 'grid' ? 'active' : ''}" data-layout="grid">
              ⊞ 雙欄並排模式
            </button>
            <button type="button" class="hist-btn hist-layout-btn ${historicalViewLayout === 'table' ? 'active' : ''}" data-layout="table">
              ☰ 滿版表格模式
            </button>
          </div>

          <!-- Range Switcher -->
          <div class="hist-toggle-group">
            <button type="button" class="hist-btn hist-range-btn ${historicalRangeMode === 'all' ? 'active' : ''}" data-range="all">
              📜 完整歷屆 (2014~2024)
            </button>
            <button type="button" class="hist-btn hist-range-btn ${historicalRangeMode === 'recent' ? 'active' : ''}" data-range="recent">
              🔥 精選核心週期
            </button>
          </div>
        </div>
      </div>
    `;

    function findElection(year, type) {
      return cityResults.find(r => {
        const parts = r.electionId.split('-');
        const y = parts[0];
        const t = r.type || (parts.length > 2 ? parts[2] : 'mayor');
        return y === year && (t === type || r.electionId.includes(`-${type}`));
      });
    }

    const mayorLabel = cityName.endsWith('市') ? `${cityName}長` : `${cityName}長`;

    const allCycles = [
      {
        id: '2024',
        title: '🗳️ 2024 年中華民國大選',
        desc: `中央大選 ${cityName} 得票對照（2024-01-13 同日投票・藍綠白最新三腳督盤勢）`,
        isRecent: true,
        items: [
          { r: findElection('2024', 'president'), title: `2024 總統大選 (${cityName})`, type: 'president' },
          { r: findElection('2024', 'partylist'), title: `2024 立委不分區政黨票 (${cityName})`, type: 'partylist' }
        ].filter(x => x.r)
      },
      {
        id: 'mayor-cycle',
        title: '🏛️ 歷屆縣市長地方選舉 (2022・2018・2014)',
        desc: `地方首長選舉真實開票（2022、2018、2014 三屆地方執政版圖與首長選情結構對照）`,
        isRecent: true,
        items: [
          { r: findElection('2022', 'mayor'), title: `2022 ${mayorLabel}選舉`, type: 'mayor' },
          { r: findElection('2018', 'mayor'), title: `2018 ${mayorLabel}選舉`, type: 'mayor' },
          { r: findElection('2014', 'mayor'), title: `2014 ${mayorLabel}選舉`, type: 'mayor' }
        ].filter(x => x.r)
      },
      {
        id: '2020',
        title: '🗳️ 2020 年中華民國大選',
        desc: `中央大選 ${cityName} 得票對照（2020-01-11 同日投票・藍綠對決抗中保台結構）`,
        isRecent: true,
        items: [
          { r: findElection('2020', 'president'), title: `2020 總統大選 (${cityName})`, type: 'president' },
          { r: findElection('2020', 'partylist'), title: `2020 立委不分區政黨票 (${cityName})`, type: 'partylist' }
        ].filter(x => x.r)
      },
      {
        id: '2016',
        title: '🗳️ 2016 年中華民國大選',
        desc: `中央大選 ${cityName} 得票對照（2016-01-16 同日投票・首度政黨輪替結構）`,
        isRecent: false,
        items: [
          { r: findElection('2016', 'president'), title: `2016 總統大選 (${cityName})`, type: 'president' },
          { r: findElection('2016', 'partylist'), title: `2016 立委不分區政黨票 (${cityName})`, type: 'partylist' }
        ].filter(x => x.r)
      }
    ];

    const visibleCycles = historicalRangeMode === 'recent'
      ? allCycles.filter(c => c.isRecent && c.items.length > 0)
      : allCycles.filter(c => c.items.length > 0);

    let groupsHtml = `
      <div class="historical-groups-container" style="display:flex; flex-direction:column; gap:var(--space-xl);">
        ${visibleCycles.map(cycle => {
          const cardsHtml = cycle.items.map(item => renderCard(item.r, item.title, item.type)).join('');
          const gridClass = historicalViewLayout === 'table' ? 'historical-table-stack' : 'historical-pair-grid';
          return `
            <div class="historical-group">
              <div class="historical-group-header">
                <h4 class="historical-group-title">${cycle.title}</h4>
                <span class="historical-group-desc">${cycle.desc}</span>
              </div>
              <div class="${gridClass}">
                ${cardsHtml}
              </div>
            </div>
          `;
        }).join('')}
      </div>
    `;

    container.innerHTML = filterBarHtml + shiftCardHtml + groupsHtml;

    // Attach range button click listeners
    container.querySelectorAll('.hist-range-btn').forEach(btn => {
      btn.addEventListener('click', (e) => {
        const mode = e.currentTarget.dataset.range;
        if (mode && mode !== historicalRangeMode) {
          historicalRangeMode = mode;
          renderHistoricalComparison(city, pastResults);
        }
      });
    });

    // Attach layout button click listeners
    container.querySelectorAll('.hist-layout-btn').forEach(btn => {
      btn.addEventListener('click', (e) => {
        const layout = e.currentTarget.dataset.layout;
        if (layout && layout !== historicalViewLayout) {
          historicalViewLayout = layout;
          renderHistoricalComparison(city, pastResults);
        }
      });
    });
  }

  // ---- Main Loader & Renderer ----

  function renderHistoricalOnlyResults(election, pastResults) {
    const actual = pastResults?.results?.find(r => r.electionId === election.id);
    
    DOM.heroSummaryText.textContent = `本選區為已落幕之歷史選舉（實際投票率 ${actual ? actual.turnoutRate + '%' : 'N/A'}）。本站在此選舉期間尚未啟動，故無歷史民調預測，以下為最終實際選舉開票結果對照：`;
    
    if (!actual) {
      DOM.predictionTableContainer.innerHTML = `<div class="card text-center" style="padding:40px;">暫無此選區的歷史得票統計數據</div>`;
      return;
    }

    // Build headers
    let candidateHeaders = actual.candidates.map(c => {
      const colors = { 'DPP': '#1B9431', 'KMT': '#000095', 'TPP': '#28C8C8', 'IND': '#888888', 'OTHER': '#666666' };
      const color = colors[c.party] || '#555555';
      return `<th class="candidate-header-cell text-center" style="background-color: ${color}; color: #ffffff; font-weight: 700; padding: var(--space-sm);">${c.name} (${c.party})</th>`;
    }).join('');

    // Row: 實際得票數
    let votesRow = actual.candidates.map(c => {
      return `<td class="text-center val-medium" style="font-weight: 600; padding: var(--space-md);">${c.votes.toLocaleString()} 票</td>`;
    }).join('');

    // Row: 實際得票率
    let shareRow = actual.candidates.map(c => {
      const colors = { 'DPP': '#1B9431', 'KMT': '#000095', 'TPP': '#28C8C8', 'IND': '#888888', 'OTHER': '#666666' };
      const color = colors[c.party] || '#555555';
      return `<td class="text-center val-large" style="color: ${color}; font-weight: 800; padding: var(--space-md);">${c.voteShare.toFixed(2)}%</td>`;
    }).join('');

    // Row: 是否當選
    let electedRow = actual.candidates.map(c => {
      return `<td class="text-center" style="padding: var(--space-md);">${c.elected ? '<span class="win-opportunity-badge high" style="background-color: #D1FAE5; color: #065F46; font-weight: 700; padding: 4px 12px; border-radius: var(--radius-full);">🏆 當選</span>' : '<span style="color: var(--color-text-tertiary);">未當選</span>'}</td>`;
    }).join('');

    const tableHtml = `
      <table class="prediction-summary-table" style="width: 100%; border-collapse: collapse; margin-top: var(--space-md);">
        <thead>
          <tr>
            <th style="width: 220px; text-align: left; background-color: var(--color-bg-secondary); padding: var(--space-sm);">項目</th>
            ${candidateHeaders}
          </tr>
        </thead>
        <tbody>
          <tr>
            <td class="row-label" style="padding: var(--space-md); font-weight: 600; background-color: var(--color-bg-secondary-light);">實際得票數</td>
            ${votesRow}
          </tr>
          <tr>
            <td class="row-label" style="padding: var(--space-md); font-weight: 600; border-bottom: 2px solid var(--color-border); background-color: var(--color-bg-secondary-light);">實際得票率</td>
            ${shareRow}
          </tr>
          <tr>
            <td class="row-label" style="padding: var(--space-md); font-weight: 600; background-color: var(--color-bg-secondary-light);">選舉當選狀態</td>
            ${electedRow}
          </tr>
        </tbody>
      </table>
    `;

    DOM.predictionTableContainer.innerHTML = tableHtml;
  }

  async function loadAndRender(electionId) {
    setViewState('loading');

    const data = await loadElectionData(electionId);
    
    if (!data) {
      console.warn('[ClearPoll] No data loaded, using fallbacks.');
      setViewState('construction');
      return;
    }

    const { election, polls, pollsters, pastResults } = data;

    // Check if it's a completed election with no polls data (Pure Historical Results page)
    const isHistoricalOnly = election.status === 'completed' && (!polls || polls.polls.length === 0);

    $('pollTrendSection').classList.toggle('hidden', isHistoricalOnly);
    $('winProbSection').classList.toggle('hidden', isHistoricalOnly);
    $('voteShareSection').classList.toggle('hidden', isHistoricalOnly);
    $('pollTableSection').classList.toggle('hidden', isHistoricalOnly);
    $('predictionLogSection').classList.toggle('hidden', isHistoricalOnly);
    $('historicalSection').classList.toggle('hidden', isHistoricalOnly);

    if (isHistoricalOnly) {
      const actual = pastResults?.results?.find(r => r.electionId === election.id);
      DOM.heroElectionName.textContent = election.name;
      DOM.heroUpdateTime.textContent = `開票日期：${actual ? actual.date : election.date}`;
      renderHistoricalOnlyResults(election, pastResults);
      setViewState('content');
      updateDocumentTitle();
      return;
    }

    // Check if it's marked as construction
    if (election.status === 'construction' || !polls || polls.polls.length === 0) {
      DOM.heroElectionName.textContent = election.name;
      setViewState('construction');
      return;
    }

    pollData = polls;
    pollsterData = pollsters;

    if (!historicalDemographicsData) {
      historicalDemographicsData = await loadJSON('data/history/historical-demographics.json');
    }

    // Sync simulator controls to this election's own saved scenario before analyzing
    syncSimulatorControlsToElection(election.id);

    // Run analysis with this election's independent scenario options, fundamentals, and historical past results
    const scenarioOpts = {
      ...getScenarioOptionsForElection(election.id),
      historicalDemographics: historicalDemographicsData,
      pastResults: pastResults
    };
    analysisResult = ClearPollModel.analyze(pollData, pollsterData, scenarioOpts);
    console.log('[ClearPoll] Analysis complete:', analysisResult);

    // Render everything
    DOM.heroElectionName.textContent = analysisResult.electionName;
    DOM.heroUpdateTime.textContent = `最後更新：${new Date(analysisResult.analysisTimestamp).toLocaleString('zh-TW')}`;
    const fundText = analysisResult.fundamentalsWeight > 0
      ? `【雙支柱模型】因民調樣本精簡（${analysisResult.pollCount} 筆），已導入中選會歷屆選舉基本盤加權錨定 ${(analysisResult.fundamentalsWeight * 100).toFixed(0)}%，防範單一機構偏誤。`
      : '';
    DOM.heroSummaryText.textContent =
      `根據 ${analysisResult.pollCount} 筆民調加權分析，標準誤差 ±${analysisResult.standardError}%。${fundText}`;

    renderPredictionSummaryTable(analysisResult, pastResults);
    renderScenarioComparisonBanner(analysisResult);
    renderPollTable(analysisResult);
    renderPredictionLog(analysisResult);
    renderHistoricalComparison(selectedCity, pastResults);
    renderDemographics(selectedCity);

    setViewState('content');
    updateDocumentTitle();

    // Wait a tick for DOM to settle, then render charts
    requestAnimationFrame(() => {
      renderCharts(analysisResult);
      initScrollAnimations();
    });
  }

  function renderScenarioComparisonBanner(result) {
    const banner = $('simComparisonBanner');
    if (!banner) return;

    if (!result || !result.scenarioActive || !result.baselineComparison) {
      banner.classList.add('hidden');
      banner.style.display = 'none';
      banner.innerHTML = '';
      return;
    }

    const { defaultShares, deltas } = result.baselineComparison;
    const opts = getScenarioOptions();
    const activeFlags = [];
    if (opts.applyRecallRaking) activeFlags.push('🗳️ 2022 實際得票回溯加權 (Recall-Vote Raking)');
    if (!opts.usePriorUndecided) activeFlags.push('📐 傳統 100% 等比分配未表態 (關閉先驗錨定)');
    if (!opts.applyBiasCorrection) activeFlags.push('🚫 關閉機構效應校正');
    if (opts.undecidedLean !== 0) activeFlags.push(`⚖️ 未表態游離頃向位移 (${opts.undecidedLean > 0 ? '+' : ''}${(opts.undecidedLean * 6).toFixed(1)}%)`);

    const itemsHtml = (result.candidates || []).map(c => {
      const base = defaultShares[c.id] || 0;
      const curr = result.predictedVoteShares[c.id] || 0;
      const d = deltas[c.id] || 0;
      const sign = d > 0 ? '+' : '';
      const deltaColor = d > 0.05 ? '#10b981' : (d < -0.05 ? '#ef4444' : 'var(--color-text-secondary)');
      return `<span style="display: inline-flex; align-items: center; gap: 6px; margin-right: 16px;">
        <b style="color: ${c.color};">${c.name}</b>
        <span>基準 ${base.toFixed(1)}% ➔ <b>${curr.toFixed(1)}%</b></span>
        <span style="font-weight: 700; color: ${deltaColor};">(${sign}${d.toFixed(1)}%)</span>
      </span>`;
    }).join('');

    banner.innerHTML = `
      <div style="margin-bottom: 4px; font-weight: 700; color: var(--color-text-primary);">
        🔬 沙盒模擬啟用中：${activeFlags.join(' ＋ ')}
      </div>
      <div style="display: flex; flex-wrap: wrap; gap: 6px; align-items: center;">
        ${itemsHtml}
      </div>
    `;
    banner.classList.remove('hidden');
    banner.style.display = 'block';
  }

  function isScenarioCustomized(opts) {
    if (!opts) return false;
    return Number(opts.undecidedLean || 0) !== DEFAULT_SCENARIO_OPTIONS.undecidedLean ||
      Boolean(opts.applyBiasCorrection) !== DEFAULT_SCENARIO_OPTIONS.applyBiasCorrection ||
      Boolean(opts.usePriorUndecided) !== DEFAULT_SCENARIO_OPTIONS.usePriorUndecided ||
      Boolean(opts.applyRecallRaking) !== DEFAULT_SCENARIO_OPTIONS.applyRecallRaking;
  }

  function getScenarioOptionsForElection(electionId) {
    const saved = electionId ? scenarioOverridesByElection[electionId] : null;
    return {
      ...DEFAULT_SCENARIO_OPTIONS,
      ...(saved || {}),
    };
  }

  function saveScenarioForElection(electionId, opts) {
    if (!electionId) return;
    if (isScenarioCustomized(opts)) {
      scenarioOverridesByElection[electionId] = {
        undecidedLean: Number(opts.undecidedLean || 0),
        applyBiasCorrection: Boolean(opts.applyBiasCorrection),
        usePriorUndecided: Boolean(opts.usePriorUndecided),
        applyRecallRaking: Boolean(opts.applyRecallRaking),
      };
    } else {
      delete scenarioOverridesByElection[electionId];
    }
    try {
      localStorage.setItem('clearPollScenarioByElection', JSON.stringify(scenarioOverridesByElection));
    } catch (e) {
      console.warn('[ClearPoll] Failed to persist per-city scenarios:', e);
    }
  }

  function getScenarioOptions() {
    if (currentElectionId) {
      return getScenarioOptionsForElection(currentElectionId);
    }
    return readSimulatorDOMOptions();
  }

  function readSimulatorDOMOptions() {
    const undecidedLeanEl = $('simUndecidedLean');
    const applyBiasEl = $('simApplyBias');
    const priorUndecidedEl = $('simPriorUndecided');
    const recallRakingEl = $('simRecallRaking');
    return {
      undecidedLean: undecidedLeanEl ? parseFloat(undecidedLeanEl.value) : 0,
      applyBiasCorrection: applyBiasEl ? applyBiasEl.checked : true,
      usePriorUndecided: priorUndecidedEl ? priorUndecidedEl.checked : true,
      applyRecallRaking: recallRakingEl ? recallRakingEl.checked : false,
    };
  }

  function updateSimulatorBadges() {
    const slider = $('simUndecidedLean');
    const valBadge = $('simUndecidedLeanVal');
    const biasCheck = $('simApplyBias');
    const biasBadge = $('simBiasVal');
    const priorCheck = $('simPriorUndecided');
    const priorBadge = $('simPriorVal');
    const recallCheck = $('simRecallRaking');
    const recallBadge = $('simRecallVal');
    if (!slider || !biasCheck) return;

    const val = parseFloat(slider.value);
    if (valBadge) {
      if (val === 0) {
        valBadge.textContent = '50/50 中立等比';
        valBadge.style.background = 'var(--color-accent-blue)';
      } else if (val < 0) {
        valBadge.textContent = `偏藍/野 (${(val * -6).toFixed(1)}%)`;
        valBadge.style.background = '#3b82f6';
      } else {
        valBadge.textContent = `偏綠/執 (${(val * 6).toFixed(1)}%)`;
        valBadge.style.background = '#10b981';
      }
    }
    if (biasBadge) {
      biasBadge.textContent = biasCheck.checked ? '已啟動' : '未啟動';
      biasBadge.style.background = biasCheck.checked ? 'var(--color-accent-green)' : 'var(--color-text-tertiary)';
    }
    if (priorCheck && priorBadge) {
      priorBadge.textContent = priorCheck.checked ? '70/30 先驗錨定' : '100% 傳統等比';
      priorBadge.style.background = priorCheck.checked ? 'var(--color-accent-green)' : 'var(--color-text-tertiary)';
    }
    if (recallCheck && recallBadge) {
      recallBadge.textContent = recallCheck.checked ? '已套用 2022 結構' : '標準模式';
      recallBadge.style.background = recallCheck.checked ? '#f59e0b' : 'var(--color-text-tertiary)';
    }
  }

  function syncSimulatorControlsToElection(electionId) {
    const opts = getScenarioOptionsForElection(electionId);
    const slider = $('simUndecidedLean');
    const biasCheck = $('simApplyBias');
    const priorCheck = $('simPriorUndecided');
    const recallCheck = $('simRecallRaking');
    if (slider) slider.value = String(opts.undecidedLean);
    if (biasCheck) biasCheck.checked = opts.applyBiasCorrection;
    if (priorCheck) priorCheck.checked = opts.usePriorUndecided;
    if (recallCheck) recallCheck.checked = opts.applyRecallRaking;
    updateSimulatorBadges();
  }

  function openPollDetailModal(poll, result) {
    const modal = $('pollDetailModal');
    const modalBody = $('modalPollBody');
    const modalTitle = $('modalPollsterTitle');
    if (!modal || !modalBody) return;

    const pollsterObj = pollsterData?.pollsters?.find(p => p.id === poll.pollster);
    const candidates = result?.candidates || [];

    modalTitle.textContent = `${poll.pollsterName || poll.pollster} (${poll.date})`;

    let candidateRows = candidates.map(c => {
      const raw = poll.results[c.id] != null ? poll.results[c.id].toFixed(1) + '%' : '-';
      const neutral = poll.neutralResults && poll.neutralResults[c.id] != null ? poll.neutralResults[c.id].toFixed(1) + '%' : raw;
      const adjusted = poll.adjustedResults && poll.adjustedResults[c.id] != null ? poll.adjustedResults[c.id].toFixed(1) + '%' : raw;
      const proj = poll.projectedVoteShare && poll.projectedVoteShare[c.id] != null ? poll.projectedVoteShare[c.id].toFixed(1) + '%' : '-';

      return `
        <tr>
          <td style="font-weight: 700; color: ${c.color};">${c.name} (${c.party})</td>
          <td class="text-right">${raw}</td>
          <td class="text-right">${neutral}</td>
          <td class="text-right">${adjusted}</td>
          <td class="text-right" style="font-weight: 800; color: ${c.color};">${proj}</td>
        </tr>
      `;
    }).join('');

    let leanText = '中立';
    if (pollsterObj) {
      if (pollsterObj.leanDirection?.includes('blue')) leanText = '偏藍 (機構效應校正中)';
      else if (pollsterObj.leanDirection?.includes('green')) leanText = '偏綠 (機構效應校正中)';
    }

    const rakedNotice = poll.recallRaked
      ? `<div style="margin-top: 6px; color: #f59e0b; font-weight: 600;">🗳️ 已套用 2022 實際得票回溯加權 (Recall-Vote Raking)</div>`
      : '';

    modalBody.innerHTML = `
      <div style="margin-bottom: var(--space-md); font-size: 0.88rem; color: var(--color-text-secondary); line-height: 1.7; background: var(--color-bg-secondary); padding: 12px; border-radius: var(--radius-md);">
        <div><b>調查日期：</b> ${poll.date}</div>
        <div><b>樣本規模：</b> ${poll.sampleSize.toLocaleString()} 份 (${poll.method === 'phone' ? '電話CATI' : '網路調查'})</div>
        <div><b>抽樣誤差：</b> ±${poll.marginOfError}%</div>
        <div><b>機構信譽得分：</b> ${pollsterObj ? pollsterObj.credibilityScore : 0.75} (${leanText})</div>
        ${poll.commissioner ? `<div><b>委託單位：</b> ${poll.commissioner}</div>` : ''}
        ${rakedNotice}
      </div>

      <h4 style="font-weight: 700; margin-bottom: var(--space-xs); font-size: 0.95rem;">📊 交叉分析與偏差校正比對表</h4>
      <div style="overflow-x: auto; margin-bottom: var(--space-md);">
        <table class="data-table" style="width: 100%;">
          <thead>
            <tr>
              <th style="text-align: left;">候選人</th>
              <th class="text-right">原始民調支持度</th>
              <th class="text-right">中立選民支持度</th>
              <th class="text-right">偏差校正後支持度</th>
              <th class="text-right">推估得票率</th>
            </tr>
          </thead>
          <tbody>
            ${candidateRows}
          </tbody>
        </table>
      </div>

      <div style="background: var(--color-bg-tertiary); padding: 10px 14px; border-radius: var(--radius-md); font-size: 0.8rem; color: var(--color-text-secondary);">
        <b>加權拆解：</b> 時效 ${Math.round((poll.weights?.recency || 0)*100)}% | 樣本 ${Math.round((poll.weights?.sample || 0)*100)}% | 信譽 ${Math.round((poll.weights?.credibility || 0)*100)}% | <b>綜合權重：${((poll.weights?.combined || 0)*100).toFixed(1)}%</b>
      </div>
    `;

    modal.classList.remove('hidden');
  }

  function initPollModal() {
    const modal = $('pollDetailModal');
    const closeBtn = $('closeModalBtn');

    if (closeBtn && modal) {
      closeBtn.addEventListener('click', () => {
        modal.classList.add('hidden');
      });

      modal.addEventListener('click', (e) => {
        if (e.target === modal) {
          modal.classList.add('hidden');
        }
      });

      document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape' && !modal.classList.contains('hidden')) {
          modal.classList.add('hidden');
        }
      });
    }

    if (DOM.pollDataBody) {
      DOM.pollDataBody.addEventListener('click', (e) => {
        const tr = e.target.closest('tr[data-poll-id]');
        if (!tr || e.target.closest('a.source-link')) return;

        const pid = tr.dataset.pollId;
        if (analysisResult && analysisResult.weightedPolls) {
          const poll = analysisResult.weightedPolls.find(p => p.id === pid);
          if (poll) {
            openPollDetailModal(poll, analysisResult);
          }
        }
      });
    }
  }

  function initScenarioSimulator() {
    const slider = $('simUndecidedLean');
    const biasCheck = $('simApplyBias');
    const priorCheck = $('simPriorUndecided');
    const recallCheck = $('simRecallRaking');
    const resetBtn = $('resetSimBtn');

    if (!slider || !biasCheck) return;

    async function handleSimulatorChange() {
      updateSimulatorBadges();
      if (currentElectionId) {
        saveScenarioForElection(currentElectionId, readSimulatorDOMOptions());
        await loadAndRender(currentElectionId);
      }
    }

    slider.addEventListener('input', handleSimulatorChange);
    biasCheck.addEventListener('change', handleSimulatorChange);
    if (priorCheck) priorCheck.addEventListener('change', handleSimulatorChange);
    if (recallCheck) recallCheck.addEventListener('change', handleSimulatorChange);

    if (resetBtn) {
      resetBtn.addEventListener('click', async () => {
        if (currentElectionId) {
          saveScenarioForElection(currentElectionId, DEFAULT_SCENARIO_OPTIONS);
          syncSimulatorControlsToElection(currentElectionId);
          await loadAndRender(currentElectionId);
        }
      });
    }

    syncSimulatorControlsToElection(currentElectionId);
  }

  let historicalDemographicsData = null;

  async function renderDemographics(cityId) {
    const container = $('demographicsCardContainer');
    if (!container) return;

    if (!historicalDemographicsData) {
      historicalDemographicsData = await loadJSON('data/history/historical-demographics.json');
    }

    if (!historicalDemographicsData) {
      container.innerHTML = '<p class="text-secondary">選民結構資料載入中...</p>';
      return;
    }

    const demoResult = ClearPollModel.calculateDemographics(historicalDemographicsData);
    if (!demoResult) return;

    const cityData = demoResult.cities.find(c => c.id === cityId) || demoResult.cities[0];
    const cityNames = {
      taipei: '台北市',
      newtaipei: '新北市',
      taoyuan: '桃園市',
      taichung: '台中市',
      tainan: '台南市',
      kaohsiung: '高雄市',
      keelung: '基隆市',
      hsinchucity: '新竹市',
      hsinchucounty: '新竹縣',
      miaoli: '苗栗縣',
      changhua: '彰化縣',
      nantou: '南投縣',
      yunlin: '雲林縣',
      chiayicity: '嘉義市',
      chiayicounty: '嘉義縣',
      pingtung: '屏東縣',
      yilan: '宜蘭縣',
      hualien: '花蓮縣',
      taitung: '台東縣',
      penghu: '澎湖縣',
      kinmen: '金門縣',
      lienchiang: '連江縣'
    };

    const cName = cityNames[cityId] || (electionsMetadata?.find(e => e.city === cityId)?.cityName) || '該選區';

    const fmtSign = (val) => val > 0 ? `+${val}` : `${val}`;
    const greenIdxText = `綠 ${fmtSign(cityData.index.green)}`;
    const blueIdxText = `藍 ${fmtSign(cityData.index.blue)}`;
    const whiteIdxText = `游離/其他 ${fmtSign(cityData.index.white)}`;

    const gPct = cityData.structure.green.toFixed(1);
    const bPct = cityData.structure.blue.toFixed(1);
    const wPct = cityData.structure.white.toFixed(1);
    const tppCorePct = (cityData.structure.tppCore ?? (cityData.structure.white * 0.5)).toFixed(1);
    const swingPct = (cityData.structure.swingIndependent ?? (cityData.structure.white * 0.5)).toFixed(1);

    const h2hGPct = cityData.headToHead.green.toFixed(1);
    const h2hBPct = cityData.headToHead.blue.toFixed(1);

    const gNum = parseFloat(gPct);
    const bNum = parseFloat(bPct);
    const wNum = parseFloat(wPct);

    const greenBarLabel = gNum >= 12.0 ? `泛綠 ${gPct}%` : (gNum >= 5.5 ? `${gPct}%` : '');
    const blueBarLabel = bNum >= 12.0 ? `泛藍 ${bPct}%` : (bNum >= 5.5 ? `${bPct}%` : '');
    let thirdPartyBarLabel = '';
    if (wNum >= 16.0) {
      thirdPartyBarLabel = `中間/第三勢力 ${wPct}%`;
    } else if (wNum >= 11.5) {
      thirdPartyBarLabel = `游離 ${wPct}%`;
    } else if (wNum >= 5.5) {
      thirdPartyBarLabel = `${wPct}%`;
    }

    container.innerHTML = `
      <div class="demo-header-bar">
        <div class="demo-title">【${cName}】當前選民結構與政治基本盤推估 (CDPSM 模型)</div>
        <div class="demo-index-tags">
          <span class="demo-tag green">2026板塊指數：${greenIdxText}</span>
          <span class="demo-tag blue">${blueIdxText}</span>
          <span class="demo-tag white">${whiteIdxText}</span>
        </div>
      </div>

      <div style="display: flex; justify-content: space-between; align-items: baseline; flex-wrap: wrap; gap: 6px; margin-bottom: 8px;">
        <div style="font-size: 0.85rem; color: var(--color-text-secondary); font-weight: 600;">
          選民基本盤結構推估 (泛綠基本盤 ${gPct}% ｜ 泛藍基本盤 ${bPct}% ｜ 中間與第三勢力 ${wPct}%)
        </div>
        <div style="font-size: 0.76rem; color: var(--color-text-tertiary); font-weight: 500;">
          💡 中間與第三勢力拆解：白營核心約 <b>${tppCorePct}%</b> ＋ 游離/無黨選民約 <b>${swingPct}%</b>
        </div>
      </div>

      <div class="demo-stack-bar">
        <div class="demo-stack-seg" style="width: ${gPct}%; background-color: #10b981;" title="泛綠基本盤 ${gPct}%">
          ${greenBarLabel}
        </div>
        <div class="demo-stack-seg" style="width: ${bPct}%; background-color: #3b82f6;" title="泛藍基本盤 ${bPct}%">
          ${blueBarLabel}
        </div>
        <div class="demo-stack-seg" style="width: ${wPct}%; background-color: #f59e0b;" title="中間與第三勢力 ${wPct}%（含白營核心約 ${tppCorePct}% + 游離/無黨約 ${swingPct}%）">
          ${thirdPartyBarLabel}
        </div>
      </div>

      <div style="margin-top: var(--space-lg);">
        <h4 style="font-size: 0.95rem; font-weight: 700; margin-bottom: 8px;">⚔️ 藍綠對決（一對一）極限盤勢推估</h4>
        <div style="overflow-x: auto;">
          <table class="demo-table">
            <thead>
              <tr>
                <th>地區別</th>
                <th>2026 藍綠投票指數</th>
                <th>泛綠支持率估算</th>
                <th>藍綠對決極限</th>
                <th>泛藍支持率估算</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td style="font-weight: 700;">${cName}</td>
                <td style="font-weight: 700; color: ${cityData.index.green >= 0 ? '#10b981' : '#3b82f6'};">
                  ${cityData.index.green >= 0 ? `綠 +${cityData.index.green}` : `藍 +${Math.abs(cityData.index.green)}`}
                </td>
                <td style="font-weight: 800; color: #10b981;">${h2hGPct}%</td>
                <td style="font-weight: 600; color: var(--color-text-secondary);">${cName}</td>
                <td style="font-weight: 800; color: #3b82f6;">${h2hBPct}%</td>
              </tr>
              <tr style="background: var(--color-bg-secondary-light);">
                <td>全國基準</td>
                <td>基準 0</td>
                <td style="font-weight: 700;">${demoResult.national.headToHead.green}%</td>
                <td>全國</td>
                <td style="font-weight: 700;">${demoResult.national.headToHead.blue}%</td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>
    `;
  }

  // ---- Boot ----

  document.addEventListener('DOMContentLoaded', () => {
    initHeaderScroll();
    initTableSorting();
    init2DNavigation();
    initFontAdjuster();
    initSPANavigation();
    initPollModal();
    initScenarioSimulator();
    initChartRangeControls();

    // Re-render charts when crossing the phone breakpoint (rotation / resize)
    let lastCompact = window.innerWidth < 640;
    let resizeTimer = null;
    window.addEventListener('resize', () => {
      clearTimeout(resizeTimer);
      resizeTimer = setTimeout(() => {
        const compact = window.innerWidth < 640;
        if (compact !== lastCompact) {
          lastCompact = compact;
          if (analysisResult && activeTab === 'detail') renderCharts(analysisResult);
        }
      }, 250);
    });

    // Set initial tab state from URL hash or default to dashboard
    if (window.location.hash) {
      handleHashRoute();
    } else {
      switchTab('dashboard', false);
    }
  });

})();
