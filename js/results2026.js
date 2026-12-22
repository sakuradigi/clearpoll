/* ============================================
   ClearPoll — 2026 Official CEC Results & Post-Mortem Renderer
   ============================================ */

(function () {
  'use strict';

  const fmtInt = (n) => Number(n || 0).toLocaleString('zh-TW');
  const fmtPct = (n) => `${Number(n || 0).toFixed(2)}%`;
  const fmtSigned = (n, digits = 2) => {
    const val = Number(n || 0);
    return `${val > 0 ? '+' : ''}${val.toFixed(digits)}%`;
  };

  const METHOD_LABELS = {
    'phone': '純市話',
    'phone+cell': '市話＋手機',
    'mixed': '市話＋網路混合',
    'online': '網路問卷',
    'ivr': 'AI 語音電訪',
    'face-to-face': '面訪',
  };

  const SIX_METRO_REVIEWS = {
    taipei: {
      badge: '標準失準 / 回溯命中',
      summary: '實際開票蔣萬安 53.72% 勝沈伯洋 45.69%（藍贏 +8.03%），投票率高達 72.14%。標準模型預估沈 50.5% vs 蔣 49.5% 誤判方向（誤差 -4.22%）；開啟 2022 回溯加權則預估蔣 50.6% vs 沈 49.4% 成功命中當選人，但仍低估蔣萬安 3.12%。',
      cause: '核心落差來自「電話民調表態不對稱（Shy Blue / 拒訪偏態）」：10/20 後幾乎所有市話與雙底冊民調（信民 -26%、韜略 -27.6%、TIA -13.6%、聯合/國策 -12.6%、鋒燦 -10%、TVBS -5.8%）皆系統性偏綠，僅中時艾普羅（+0.6%）與 ETtoday 網路封關（-1.2%）最貼近開票。',
      fix: '調整建議：在臺北市這類高政黨黏著度都會區，預設導入 35%–40% 的 2022/2024 歷史政黨結構回溯校正（取代現行 0% 預設），並對樣本民進黨認同比例顯著偏離基準的雙底冊民調提高 Raking 收斂權重，同時取消對北臺灣網路 Panel 過度折減。'
    },
    newtaipei: {
      badge: '標準失準 / 回溯精準命中',
      summary: '實際開票李四川 51.21% 勝蘇巧慧 48.25%（藍贏 +2.96%），投票率 64.31%。標準模型預估蘇 50.9% vs 李 49.1% 略微偏綠誤判（誤差 -2.11%）；開啟 2022 回溯加權則預估李 52.4% vs 蘇 47.6% 精準命中且誤差僅 +1.19%！',
      cause: '新北市呈現與臺北相似的電話偏綠結構（鏡新聞 -21.6%、鋒燦 -13.6%、聯合報 -6.8%、TVBS -3.8%），雖有中時艾普羅（+2.2%）與台灣研究學會（+2.8%）平衡，但標準模型未啟用歷史得票結構錨定，導致 1.8% 的反向偏移。',
      fix: '調整建議：新北中立選民交叉數據（TVBS 李 38.5% vs 蘇 27.8%、鋒燦李 24.4% vs 蘇 21.7%）其實早已預告李四川領先！應將「中立選民優勢」在未表態分配中的權重與 30% 溫和回溯結構結合，即可將標準預測收斂至李 51% 左右。'
    },
    taoyuan: {
      badge: '雙模型穩健命中',
      summary: '實際開票張善政 55.68% 勝黃世杰 44.32%（藍贏 +11.36%），投票率 60.43% 為六都最低。標準模型預估 57.3%（誤差 +1.62%）、2022 回溯預估 56.9%（誤差 +1.22%），兩套模型皆高度準確。',
      cause: '桃園封關前年代（-0.2%）與 ETtoday（+2.2%）均極為精準，信民協會（-5.6%）雖略偏綠，但整體藍綠機構分布均衡且結構穩定，未出現單邊失真。',
      fix: '調整建議：現行桃園模型參數表現優異，僅需在投票率預期偏低（如現任者大幅領先之冷選戰）時，微幅調降挑戰者高表態動員係數 1% 即可進一步貼近現實。'
    },
    taichung: {
      badge: '六都唯一雙模型失準',
      summary: '實際開票何欣純 50.68% 勝江啟臣 48.39%（綠贏 +2.29%），完成六都唯一政黨輪替！標準模型預估江 53.2%（誤差 -3.88%）、2022 回溯預估江 54.4%（誤差 -5.08%），兩套模型均誤判。',
      cause: '典型「政黨委託民調壟斷後期樣本」失真：臺中市 11 月僅 3 份公開民調，其中 2 份皆由國民黨台中市議會黨團委託（佛光大學偏藍 +17.7%、世新大學偏藍 +15.5%），唯一非政黨委託的信民協會（-12.7%）已測出何欣純領先，卻因 2 比 1 數量劣勢與黨團委託折減不足而被稀釋。',
      fix: '調整建議：對所有具政黨黨團／候選人競辦委託背景之民調（`commissioner` 含黨團／競總／黨部），強制施加額外權重折減（×0.45）並設定「同一陣營委託民調合計權重上限 ≤ 25%」，避免單邊陣營在封關前靠連續發包民調綁架加權均值。'
    },
    tainan: {
      badge: '勝者命中 / 誤差最大 (+10.81%)',
      summary: '實際開票陳亭妃 52.49% 勝謝龍介 44.70%（綠贏 +7.79%），謝龍介得票率逼近四成五。標準模型雖命中陳亭妃當選，但預估高達 63.3%（誤差 +10.81%，2022 回溯亦達 +8.41%），為六都誤差最大區。',
      cause: '雙重偏差疊加：(1) 10/21 後整整一個月「零公開民調斷層」，模型無法捕捉選前最後一個月謝龍介陸戰追近與藍白合效應；(2) 最後一筆 10/21 新台灣國策智庫呈現嚴重偏綠（原始 59.4:22.6，藍綠差誤差高達 -37.0%），且缺乏後期他家民調對沖。',
      fix: '調整建議：導入「民調斷層時效衰減保護（Staleness Guard）」：當最新民調距投票日超過 25 天且近期筆數 < 3 時，自動將 2022 歷史基本盤先驗權重拉高至 45%–50%，並對具明顯政黨智庫色彩之單筆偏態民調啟動雙倍 House Effect 校正。'
    },
    kaohsiung: {
      badge: '六都最精準命中 (+1.50%)',
      summary: '實際開票賴瑞隆 52.90% 勝柯志恩 45.79%（綠贏 +7.11%）。標準模型預估賴 54.4% vs 柯 45.6%（誤差僅 +1.50%）、2022 回溯預估賴 54.8%（誤差 +1.90%），完美命中！',
      cause: '高雄是「方法論多元對沖」的最佳實證：封關兩日年代市話嚴重偏綠（-20.9%）、鋒燦混合亦偏綠（-20.1%），而 ETtoday 網路封關則偏藍（+8.7%，做出柯微贏），但透過 ClearPoll 方法論權重與聯合報（-2.5%）共同中和後，最終落點與實際僅差 1.5%。',
      fix: '調整建議：保留高雄多元機構平衡架構，但針對 ETtoday 在南臺灣（高雄 +8.7%）與北臺灣（臺北 -1.2%、桃園 +2.2%）的「區域方向差異」，建立分區 House Effect 矩陣，而非全國共用同一組網路折減值。'
    }
  };

  const SYSTEMIC_CALIBRATIONS = [
    {
      title: '1. 同源委託聚類衰減與上限鎖定（修補臺中／新竹縣漏洞）',
      desc: '現行 repeatDecay 只看「執行機構 ID」，導致臺中（國民黨團找佛光＋世新連發 3 份佔 61.7%）與新竹縣（李承志事務所找關鍵＋精確連發 3 份佔 62.5%）成功繞過衰減。未來應同時依「委託方／出資者（commissioner）」套用重複衰減，並鎖定同陣營或同委託方合計權重上限 ≤ 25%（切忌針對單一縣市事後硬調權重）。'
    },
    {
      title: '2. 分區自適應歷史結構回溯（Adaptive Recall）',
      desc: '2026 實證顯示 2022 回溯加權在六都命中率高達 5/6（MAE 3.49% 優於標準 4.02%），但在花蓮／新竹市等三腳督縣市卻過度拉回。應改為「兩黨對決高黏著都會區預設啟用 30%–40% 溫和回溯；三腳督／分裂選區自動降至 0%–10%」。'
    },
    {
      title: '3. 建立「分區×方法論」動態 House Effect 矩陣',
      desc: '2026 出現強烈「北臺灣電話偏綠（Shy Blue）」與「南臺灣網路偏藍」分化：雙北幾乎所有電話機構偏綠 -4% 至 -26%，而 ETtoday 在臺北誤差僅 -1.2%、在高雄卻偏藍 +8.7%。未來應依北／中／南分區校準各機構系統偏誤。'
    },
    {
      title: '4. 民調真空期防呆（Staleness Decay Guard）',
      desc: '臺南（10/21 後斷層）、雲林（9/08 後斷層）、嘉義縣（9/06 後斷層）因最後一個月無民調，單筆舊民調主導預測造成 7%–11% 誤差。若最新民調距投票日 > 25 天，應自動漸進提高歷史基準先驗權重至 45%–50%。'
    },
    {
      title: '5. 三腳督選前棄保壓縮模組（Strategic Voting）',
      desc: '新竹市何志勇由民調 14% 棄保至 2.86%（選票灌入高虹安至 57.44%）、花蓮張峻獲綠營動員衝至 37.45%。當三腳督第三名民調 < 15% 或屬同陣營分流時，應加入非線性棄保移轉模擬而非線性分配。'
    }
  ];

  const COUNTY_CALIBRATION_ROWS = [
    {
      area: '臺北市、新北市（北臺灣藍綠對決）',
      error: '標準模型低估藍營 2.1%–4.2%；2022 回溯命中雙北',
      cause: '都會區電話／雙底冊出現顯著「隱性藍／拒訪偏態」（多家電話民調偏綠 6%–26%）',
      fix: '預設導入 35% 溫和歷史結構回溯，並提高中立選民交叉指標與網路 Panel 在雙北的平衡權重'
    },
    {
      area: '臺中市（六都唯一翻盤失準）',
      error: '標準與回溯皆高估江啟臣 3.9%–5.1%',
      cause: '11 月 3 筆民調中有 2 筆為國民黨團委託（偏藍 +15% 以上），稀釋唯一獨立民調信民協會',
      fix: '政黨黨團委託民調額外 ×0.45 折減且同陣營合計上限 ≤ 25%'
    },
    {
      area: '臺南市、嘉義縣、雲林縣（封關斷層區）',
      error: '臺南高估陳 +10.8%、嘉義縣高估蔡 +11.6%、雲林失準 -2.7%',
      cause: '選前 1–2.5 個月缺乏公開民調，過期或偏態單一機構（如臺南 10/21 國策 -37%）殘留權重過高',
      fix: '啟動 Staleness Guard：超過 25 天無新民調時，自動拉高歷史結構先驗至 45%–50% 並警示不確定性'
    },
    {
      area: '新竹縣（同源委託洗分＋傳統深藍大翻盤）',
      error: '標準低估鄭朝方 -7.95%、回溯低估 -11.05%（實際鄭 57.35% 勝徐 40.38%）',
      cause: '與臺中市同源症頭！李承志律師事務所／台灣公共政策學會透過關鍵市話與精確網路連發 3 份偏藍民調（佔權重 62.5%），完全壓過年代（鄭贏 8.3%）與皮爾森（鄭贏 15.4%）訊號，疊加藍營派系鬆動',
      fix: '套用「委託方聚類衰減（合計上限 ≤ 25%）」＋偵測派系分裂標記時將歷史先驗減半（≤ 15%）'
    },
    {
      area: '新竹市、花蓮縣、彰化縣（三腳督棄保區）',
      error: '新竹市低估高虹安 -8.9%、花蓮回溯高估游 +17.8%',
      cause: '選前最後 10 天出現強烈戰術棄保（竹市棄何保高、花蓮綠營集中張峻），且回溯加權不適用多黨分裂局',
      fix: '三腳督選區自動停用 2022 兩黨回溯加權，改啟用「第三勢力棄保移轉」非線性修正模型'
    },
    {
      area: '桃園、高雄、基隆、南投、澎湖、金門',
      error: '標準模型誤差均在 0.14%–1.62% 內（極高準度）',
      cause: '多元機構平衡完整或單一結構穩定（澎湖 42.1% vs 42.24% 僅差 0.14%！）',
      fix: '維持現行雙支柱加權架構，作為未來跨年度校準的基準控制組（Control Group）'
    }
  ];

  async function loadJSON(path) {
    const res = await fetch(path);
    if (!res.ok) throw new Error(`HTTP ${res.status} loading ${path}`);
    return res.json();
  }

  function renderKPIs(data2026, evalRows) {
    const container = document.getElementById('kpiSummaryGrid');
    if (!container) return;

    const totalElig = data2026.races.reduce((s, r) => s + r.eligibleVoters, 0);
    const totalVot = data2026.races.reduce((s, r) => s + r.totalVotes, 0);
    const overallTurnout = (totalVot / totalElig * 100).toFixed(2);

    const stdHits = evalRows.filter(x => x.stdHit).length;
    const recHits = evalRows.filter(x => x.recHit).length;
    const stdMae = (evalRows.reduce((s, x) => s + Math.abs(x.stdErr), 0) / evalRows.length).toFixed(2);
    const recMae = (evalRows.reduce((s, x) => s + Math.abs(x.recErr), 0) / evalRows.length).toFixed(2);

    const metroRows = evalRows.filter(x => x.race.metro);
    const stdMetroHits = metroRows.filter(x => x.stdHit).length;
    const recMetroHits = metroRows.filter(x => x.recHit).length;
    const stdMetroMae = (metroRows.reduce((s, x) => s + Math.abs(x.stdErr), 0) / metroRows.length).toFixed(2);
    const recMetroMae = (metroRows.reduce((s, x) => s + Math.abs(x.recErr), 0) / metroRows.length).toFixed(2);

    const seats = data2026.summary.seats;

    container.innerHTML = `
      <div class="results-kpi-card">
        <div class="results-kpi-label">全臺 22 縣市席次版圖</div>
        <div class="results-kpi-value">藍 11・綠 10・無 1</div>
        <div class="seat-pills">
          <span class="seat-pill kmt">國民黨 ${seats.KMT} 席</span>
          <span class="seat-pill dpp">民進黨 ${seats.DPP} 席</span>
          <span class="seat-pill ind">無黨籍 ${seats.IND} 席</span>
          <span class="seat-pill tpp">民眾黨 ${seats.TPP} 席</span>
        </div>
      </div>
      <div class="results-kpi-card">
        <div class="results-kpi-label">全臺平均投票率</div>
        <div class="results-kpi-value">${overallTurnout}%</div>
        <div class="results-kpi-sub">
          直轄市 <strong>${data2026.summary.metroTurnout.toFixed(2)}%</strong>｜縣市 <strong>${data2026.summary.countyTurnout.toFixed(2)}%</strong><br>
          總投票數 ${fmtInt(totalVot)} / 選舉人數 ${fmtInt(totalElig)}
        </div>
      </div>
      <div class="results-kpi-card">
        <div class="results-kpi-label">ClearPoll 標準模型（CDPSM）</div>
        <div class="results-kpi-value">${stdHits} / 22 命中（${(stdHits / 22 * 100).toFixed(1)}%）</div>
        <div class="results-kpi-sub">
          22 縣市勝者平均誤差 MAE：<strong>${stdMae}%</strong><br>
          六都：${stdMetroHits}/6 命中（MAE ${stdMetroMae}%）
        </div>
      </div>
      <div class="results-kpi-card">
        <div class="results-kpi-label">開啟 2022 回溯加權模型</div>
        <div class="results-kpi-value">${recHits} / 22 命中（${(recHits / 22 * 100).toFixed(1)}%）</div>
        <div class="results-kpi-sub">
          六都：<strong>${recMetroHits}/6 命中（MAE ${recMetroMae}%）</strong><br>
          22 縣市總 MAE：${recMae}%（三腳督偏高拉升）
        </div>
      </div>
    `;
  }

  function renderRacesGrid(evalRows, filter = 'all', query = '') {
    const grid = document.getElementById('racesGrid');
    if (!grid) return;

    const q = (query || '').trim().toLowerCase();
    const filtered = evalRows.filter(({ race }) => {
      if (filter === 'metro' && !race.metro) return false;
      if (filter === 'recount' && !race.recount) return false;
      if (['north', 'central', 'south', 'east', 'islands'].includes(filter) && race.region !== filter) return false;
      if (q) {
        const hitCity = race.cityName.toLowerCase().includes(q) || race.city.toLowerCase().includes(q);
        const hitCand = race.candidates.some(c => c.name.toLowerCase().includes(q) || c.party.toLowerCase().includes(q));
        if (!hitCity && !hitCand) return false;
      }
      return true;
    });

    if (filtered.length === 0) {
      grid.innerHTML = `<div class="postmortem-card" style="grid-column: 1 / -1; text-align: center;">查無符合條件的縣市或候選人，請調整篩選條件。</div>`;
      return;
    }

    grid.innerHTML = filtered.map(({ race, std, rec }) => {
      const sortedByBallot = [...race.candidates].sort((a, b) => a.ballotNo - b.ballotNo);
      const capId = `cap-${race.city}`;
      const rowsHtml = sortedByBallot.map(c => {
        const stdVal = c.id && std.predictedVoteShares[c.id] !== undefined ? `${std.predictedVoteShares[c.id].toFixed(1)}%` : '—';
        const recVal = c.id && rec.predictedVoteShares[c.id] !== undefined ? `${rec.predictedVoteShares[c.id].toFixed(1)}%` : '—';
        const predCell = c.id ? `標準 ${stdVal} / 回溯 ${recVal}` : '未列入民調追蹤';
        const barWidth = Math.min(100, Math.max(2, c.voteShare));
        return `
          <tr class="${c.elected ? 'is-elected' : ''}">
            <td data-col="1"><span class="ballot-badge">${c.ballotNo}</span></td>
            <th scope="row">
              ${c.name}
              ${c.elected ? `<span class="elected-mark">${race.recount ? '暫定當選' : '當選'}</span>` : ''}
            </th>
            <td data-col="3"><span class="party-badge ${c.partyCode}">${c.party}</span></td>
            <td data-col="4" class="num">${fmtInt(c.votes)}</td>
            <td data-col="5" class="num">
              <div class="share-bar-wrap">
                <div class="share-bar-track" aria-hidden="true"><div class="share-bar-fill ${c.partyCode}" style="width:${barWidth}%"></div></div>
                <strong>${fmtPct(c.voteShare)}</strong>
              </div>
            </td>
            <td data-col="6" style="font-size:0.76rem; color: var(--color-text-secondary); white-space: nowrap;">${predCell}</td>
          </tr>
        `;
      }).join('');

      return `
        <article class="race-card${race.recount ? ' is-recount' : ''}" id="race-card-${race.city}">
          <div class="race-card-header">
            <div class="race-title-group">
              <h3 class="race-city-name">${race.cityName}</h3>
              <span class="race-tag ${race.metro ? 'metro' : 'county'}">${race.metro ? '直轄市' : '縣市'}</span>
              ${race.recount ? '<span class="race-tag recount">⚖️ 聲請驗票中</span>' : ''}
            </div>
            <span class="race-turnout-badge">投票率 ${fmtPct(race.turnout)}</span>
          </div>
          <div class="race-meta-row">
            <span>選舉人數：<strong>${fmtInt(race.eligibleVoters)}</strong></span>
            <span>投票數：<strong>${fmtInt(race.totalVotes)}</strong></span>
            <span>有效票：<strong>${fmtInt(race.validVotes)}</strong></span>
            <span>無效票：<strong>${fmtInt(race.invalidVotes)}</strong></span>
          </div>
          <div class="cec-table-wrapper" tabindex="0" role="region" aria-labelledby="${capId}">
            <table class="cec-table is-stackable" style="--label-1:'號次';--label-3:'政黨';--label-4:'得票數';--label-5:'得票率';--label-6:'封關預估';">
              <caption id="${capId}">${race.cityName} 2026 縣市長開票結果明細（依號次排序）</caption>
              <thead>
                <tr>
                  <th>號次</th>
                  <th>姓名</th>
                  <th>推薦政黨</th>
                  <th class="num">得票數</th>
                  <th class="num">得票率</th>
                  <th>封關預估對照</th>
                </tr>
              </thead>
              <tbody>${rowsHtml}</tbody>
            </table>
          </div>
          ${race.note ? `<div class="race-note">📌 ${race.note}</div>` : ''}
        </article>
      `;
    }).join('');
  }

  function renderSixMetroPostmortem(evalRows) {
    const metroRows = evalRows.filter(x => x.race.metro);
    const tbody = document.getElementById('sixMetroCompareBody');
    if (tbody) {
      tbody.innerHTML = metroRows.map(({ race, winner, runner, std, rec, stdHit, recHit, stdErr, recErr }) => {
        const stdLeader = Object.entries(std.predictedVoteShares).sort((a, b) => b[1] - a[1])[0];
        const recLeader = Object.entries(rec.predictedVoteShares).sort((a, b) => b[1] - a[1])[0];
        const findName = (cid) => (race.candidates.find(c => c.id === cid) || {}).name || cid;
        return `
          <tr>
            <th scope="row">${race.cityName}</th>
            <td><strong>${winner.name}</strong> <span class="party-badge ${winner.partyCode}">${winner.partyCode}</span> ${fmtPct(winner.voteShare)}</td>
            <td>${runner.name} ${fmtPct(runner.voteShare)}</td>
            <td class="num">${fmtPct(race.turnout)}</td>
            <td>${findName(stdLeader[0])} ${stdLeader[1].toFixed(1)}% <span class="${stdHit ? 'status-hit' : 'status-miss'}">${stdHit ? '命中' : '失準'}</span></td>
            <td class="num ${Math.abs(stdErr) >= 5 ? 'err-high' : ''}">${fmtSigned(stdErr)}</td>
            <td>${findName(recLeader[0])} ${recLeader[1].toFixed(1)}% <span class="${recHit ? 'status-hit' : 'status-miss'}">${recHit ? '命中' : '失準'}</span></td>
            <td class="num ${Math.abs(recErr) >= 5 ? 'err-high' : ''}">${fmtSigned(recErr)}</td>
          </tr>
        `;
      }).join('');
    }

    // Grouped bar chart comparing Actual Winner Share vs Standard vs Recall22
    const canvas = document.getElementById('sixMetroErrorChart');
    if (canvas && typeof Chart !== 'undefined') {
      new Chart(canvas, {
        type: 'bar',
        data: {
          labels: metroRows.map(x => `${x.race.cityName}\n(${x.winner.name})`),
          datasets: [
            {
              label: '中選會實際當選人得票率 (%)',
              data: metroRows.map(x => x.winner.voteShare),
              backgroundColor: 'rgba(15, 23, 42, 0.85)',
              borderRadius: 6,
            },
            {
              label: 'ClearPoll 標準模型預估 (%)',
              data: metroRows.map(x => x.std.predictedVoteShares[x.winner.id]),
              backgroundColor: 'rgba(37, 99, 235, 0.72)',
              borderRadius: 6,
            },
            {
              label: 'ClearPoll 2022 回溯加權預估 (%)',
              data: metroRows.map(x => x.rec.predictedVoteShares[x.winner.id]),
              backgroundColor: 'rgba(16, 185, 129, 0.72)',
              borderRadius: 6,
            }
          ]
        },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          plugins: {
            legend: { position: 'top' },
            tooltip: {
              callbacks: {
                label: (ctx) => `${ctx.dataset.label}: ${Number(ctx.parsed.y).toFixed(2)}%`
              }
            }
          },
          scales: {
            y: {
              min: 35,
              max: 70,
              ticks: { callback: (v) => `${v}%` },
              title: { display: true, text: '實際當選人得票率 (%)' }
            }
          }
        }
      });
    }

    // Review cards
    const cardsEl = document.getElementById('sixMetroReviewCards');
    if (cardsEl) {
      cardsEl.innerHTML = metroRows.map(({ race }) => {
        const rev = SIX_METRO_REVIEWS[race.city];
        if (!rev) return '';
        return `
          <div class="metro-review-item">
            <h3>
              <span>${race.cityName}</span>
              <span class="race-tag metro">${rev.badge}</span>
            </h3>
            <p><strong>結果對照：</strong>${rev.summary}</p>
            <p><strong>誤差成因：</strong>${rev.cause}</p>
            <div class="fix-box">⚙️ ${rev.fix}</div>
          </div>
        `;
      }).join('');
    }

    // Non-metro missed counties review cards
    const missedEl = document.getElementById('missedCountiesReviewCards');
    if (missedEl) {
      const missedItems = [
        {
          cityName: '新竹縣',
          badge: '雙模型失準 / 同源委託洗分（同臺中症頭）',
          summary: '實際開票鄭朝方 57.35% 大勝徐欣瑩 40.38%（綠贏 +16.97%），為非六都最大翻盤。標準模型預估徐 50.6%（誤差 -7.95%）、2022 回溯預估徐 53.7%（誤差 -11.05%），兩套模型皆誤判。',
          cause: '與臺中市如出一轍的「委託聚類繞過重複衰減」漏洞：11/12 年代民調（鄭 36.9% vs 徐 28.6%）與 10/27 皮爾森（鄭 50.3% vs 徐 34.87%）早已測出鄭朝方領先；但李承志律師事務所／台灣公共政策學會分別透過「關鍵調查市話」與「精確調查網路」在 17 天內連發 3 份偏藍調查，合計吸走全縣高達 62.5% 權重，強行逆轉模型方向，加上藍營地方派系鬆動未被舊版歷史結構反映。',
          fix: '通用解方：將 repeatDecay 從「僅檢查執行機構」升級為「同步檢查委託方（commissioner）聚類並鎖定單一委託方合計上限 ≤ 25%」，即可在不針對新竹縣特調的情況下自動把 62.5% 降回合理水準。'
        },
        {
          cityName: '雲林縣',
          badge: '雙模型失準 / 81 天民調真空＋173 票驗票區',
          summary: '實際開票劉建國 49.21%（178,357 票）僅領先張嘉郡 49.16%（178,184 票）173 票，張嘉郡已聲請重新計票。標準模型預估張 53.5%（誤差 -2.71%）、2022 回溯預估張 54.0%（誤差 -3.21%）。',
          cause: '「選前 81 天民調斷層」：雲林全區僅 3 筆公開民調，最新一筆停留在 9/08（鏡新聞張 45.2% vs 劉 39.8%），選前最後兩個半月的基層組織動員、農漁會派系消長與大環境擺盪完全未進入模型；且最終實開票差僅 0.05%，屬典型超緊繃五五波。',
          fix: '通用解方：導入「民調斷層時效保護（Staleness Guard）」——當最新調查距投票日超過 60 天且總筆數 ≤ 3 時，大幅降低舊民調信心並將選區自動標記為「資料過期高不確定性（Toss-up）」。'
        }
      ];
      missedEl.innerHTML = missedItems.map(item => `
        <div class="metro-review-item">
          <h3>
            <span>${item.cityName}</span>
            <span class="race-tag recount">${item.badge}</span>
          </h3>
          <p><strong>結果對照：</strong>${item.summary}</p>
          <p><strong>誤差成因：</strong>${item.cause}</p>
          <div class="fix-box">⚙️ ${item.fix}</div>
        </div>
      `).join('');
    }
  }

  function renderPollsterAudit(evalRows) {
    const tbody = document.getElementById('pollsterAuditBody');
    if (!tbody) return;
    const metroRows = evalRows.filter(x => x.race.metro);
    const rows = [];

    for (const { race, polls } of metroRows) {
      const kmt = race.candidates.find(c => c.partyCode === 'KMT');
      const dpp = race.candidates.find(c => c.partyCode === 'DPP');
      if (!kmt || !dpp) continue;
      const actualMargin = kmt.voteShare - dpp.voteShare;
      const latePolls = (polls || []).filter(p => p.date >= '2026-10-20').sort((a, b) => a.date.localeCompare(b.date));
      for (const p of latePolls) {
        const k = p.results?.[kmt.id];
        const d = p.results?.[dpp.id];
        if (typeof k !== 'number' || typeof d !== 'number' || (k + d) === 0) continue;
        const normMargin = (k / (k + d) * 100) - (d / (k + d) * 100);
        const err = normMargin - actualMargin;
        const errClass = Math.abs(err) >= 12 ? 'err-high' : err >= 0 ? 'err-pos' : 'err-neg';
        rows.push(`
          <tr>
            <th scope="row">${race.cityName}</th>
            <td style="white-space:nowrap;">${p.date}</td>
            <td>${p.pollsterName}</td>
            <td style="white-space:nowrap;">${METHOD_LABELS[p.method] || p.method}</td>
            <td class="num">${k.toFixed(1)} : ${d.toFixed(1)}</td>
            <td class="num">${fmtSigned(normMargin, 1)}</td>
            <td class="num">${fmtSigned(actualMargin, 2)}</td>
            <td class="num ${errClass}">${fmtSigned(err, 1)} ${err > 0.5 ? '(偏藍)' : err < -0.5 ? '(偏綠)' : '(極準)'}</td>
          </tr>
        `);
      }
    }
    tbody.innerHTML = rows.join('');
  }

  function renderCalibrationSection() {
    const sysGrid = document.getElementById('systemicCalibrationGrid');
    if (sysGrid) {
      sysGrid.innerHTML = SYSTEMIC_CALIBRATIONS.map(item => `
        <div class="calibration-box">
          <h4>${item.title}</h4>
          <p>${item.desc}</p>
        </div>
      `).join('');
    }
    const countyBody = document.getElementById('countyCalibrationBody');
    if (countyBody) {
      countyBody.innerHTML = COUNTY_CALIBRATION_ROWS.map(row => `
        <tr>
          <th scope="row">${row.area}</th>
          <td>${row.error}</td>
          <td>${row.cause}</td>
          <td><strong>${row.fix}</strong></td>
        </tr>
      `).join('');
    }
  }

  const MAP_PARTY_COLORS = {
    KMT: '#2563EB',
    DPP: '#10B981',
    TPP: '#06B6D4',
    IND: '#8B5CF6',
    OTHER: '#64748B',
  };

  async function renderOfficialMap(data2026, evalRows) {
    const mapContainer = document.getElementById('officialTaiwanMapContainer');
    const sidePanel = document.getElementById('officialMapSidePanel');
    const legendEl = document.getElementById('officialMapLegend');
    const toggleGroup = document.getElementById('officialMapModeToggle');
    if (!mapContainer || !sidePanel || !legendEl) return;

    let svgText = '';
    try {
      const resp = await fetch('data/taiwan_counties.svg?v=20261022');
      if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
      svgText = await resp.text();
    } catch (err) {
      mapContainer.innerHTML = `<div style="padding:32px;color:#b91c1c;">地圖載入失敗：${err.message}</div>`;
      return;
    }

    mapContainer.innerHTML = svgText;

    let tooltip = document.getElementById('clearPollMapTooltip');
    if (!tooltip) {
      tooltip = document.createElement('div');
      tooltip.id = 'clearPollMapTooltip';
      tooltip.className = 'taiwan-map-tooltip';
      document.body.appendChild(tooltip);
    }

    const rowByCity = new Map(evalRows.map((x) => [x.race.city, x]));
    let mapMode = 'party';
    let selectedCity = null;

    const updateLegend = () => {
      if (mapMode === 'party') {
        const seats = data2026.summary.seats;
        legendEl.innerHTML = `
          <span class="official-legend-item"><span class="official-legend-swatch" style="background:#2563EB;"></span>國民黨（${seats.KMT} 席）</span>
          <span class="official-legend-item"><span class="official-legend-swatch" style="background:#10B981;"></span>民進黨（${seats.DPP} 席）</span>
          <span class="official-legend-item"><span class="official-legend-swatch" style="background:#8B5CF6;"></span>無黨籍（${seats.IND} 席）</span>
          <span class="official-legend-item" style="color:#64748b;">點擊縣市檢視明細</span>
        `;
      } else {
        const hits = evalRows.filter((x) => x.stdHit).length;
        const misses = evalRows.length - hits;
        legendEl.innerHTML = `
          <span class="official-legend-item"><span class="official-legend-swatch" style="background:#059669;"></span>標準模型命中當選人（${hits} 縣市）</span>
          <span class="official-legend-item"><span class="official-legend-swatch" style="background:#DC2626;"></span>標準模型誤判（${misses} 縣市）</span>
        `;
      }
    };

    const renderSidePanel = (cityKey) => {
      const quickCities = ['taipei', 'newtaipei', 'taoyuan', 'taichung', 'tainan', 'kaohsiung', 'hsinchucounty', 'yunlin', 'hualien'];
      const quickButtons = quickCities.map((c) => {
        const r = rowByCity.get(c);
        if (!r) return '';
        return `<button type="button" class="official-side-chip${cityKey === c ? ' is-active' : ''}" data-select-city="${c}">${r.race.cityName}</button>`;
      }).join('');

      if (!cityKey || !rowByCity.has(cityKey)) {
        const seats = data2026.summary.seats;
        const stdHits = evalRows.filter((x) => x.stdHit).length;
        const recMetroHits = evalRows.filter((x) => x.race.metro && x.recHit).length;
        sidePanel.innerHTML = `
          <div style="font-size:0.78rem;font-weight:700;color:#0f766e;margin-bottom:4px;">全臺 22 縣市正式版圖總覽</div>
          <h3 style="margin:0 0 8px;font-size:1.15rem;font-weight:800;">藍 ${seats.KMT} 席・綠 ${seats.DPP} 席・無黨籍 ${seats.IND} 席</h3>
          <p style="font-size:0.86rem;color:#475569;line-height:1.65;margin:0 0 12px;">
            2026 九合一縣市長開票已全部完成。ClearPoll 標準模型命中 <strong>${stdHits}/22</strong> 席；開啟 2022 回溯加權於六都命中 <strong>${recMetroHits}/6</strong> 席（唯一失準為臺中市）。
          </p>
          <div style="background:#f8fafc;border:1px solid #e2e8f0;border-radius:10px;padding:12px;font-size:0.83rem;color:#334155;line-height:1.6;">
            <strong>重點縣市翻盤與激戰：</strong><br>
            • <strong>臺中市</strong>：何欣純 50.68% 勝 江啟臣 48.39%（綠營翻盤）<br>
            • <strong>新竹縣</strong>：鄭朝方 57.35% 勝 徐欣瑩 40.38%（綠營翻盤）<br>
            • <strong>臺北市</strong>：蔣萬安 53.72% 勝 沈伯洋 45.69%<br>
            • <strong>高雄市</strong>：賴瑞隆 52.90% 勝 柯志恩 45.79%
          </div>
          <div style="margin-top:12px;font-size:0.78rem;font-weight:700;color:#64748b;">快速點選重點縣市檢視：</div>
          <div class="official-side-quick-list">${quickButtons}</div>
        `;
      } else {
        const item = rowByCity.get(cityKey);
        const { race, winner, runner, std, rec, stdHit, recHit, stdErr } = item;
        const margin = winner.voteShare - (runner ? runner.voteShare : 0);
        const stdPred = std.predictedVoteShares[winner.id];
        const recPred = rec.predictedVoteShares[winner.id];
        const villageBtn = race.metro
          ? `<a class="results-filter-btn" style="text-decoration:none;display:inline-flex;align-items:center;" href="villages-2026.html?city=${race.city}">📍 查看 ${race.cityName} 村里得票地圖</a>`
          : '';
        sidePanel.innerHTML = `
          <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:6px;">
            <span class="race-tag ${race.metro ? 'metro' : 'county'}">${race.metro ? '直轄市' : '縣市'}</span>
            <button type="button" class="official-side-chip" data-select-city="">返回全國摘要</button>
          </div>
          <h3 style="margin:0 0 8px;font-size:1.25rem;font-weight:800;">${race.cityName}</h3>
          <div style="background:#f8fafc;border:1px solid #e2e8f0;border-radius:10px;padding:12px;margin-bottom:12px;">
            <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;">
              <div>
                <div style="font-size:0.76rem;color:#64748b;">正式當選人</div>
                <div style="font-size:1.08rem;font-weight:800;color:#0f172a;">${winner.name} <span class="party-badge ${winner.partyCode}">${winner.party}</span></div>
              </div>
              <div style="text-align:right;">
                <div style="font-size:1.18rem;font-weight:800;color:#0f172a;">${fmtPct(winner.voteShare)}</div>
                <div style="font-size:0.76rem;color:#64748b;">${fmtInt(winner.votes)} 票</div>
              </div>
            </div>
            ${runner ? `<div style="margin-top:8px;padding-top:8px;border-top:1px solid #e2e8f0;font-size:0.82rem;color:#475569;display:flex;justify-content:space-between;"><span>主要對手：${runner.name}（${runner.party}）</span><span>${fmtPct(runner.voteShare)}（勝差 +${margin.toFixed(2)}%）</span></div>` : ''}
          </div>
          <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-bottom:12px;font-size:0.82rem;">
            <div style="padding:8px 10px;border-radius:8px;background:${stdHit ? '#ecfdf5' : '#fef2f2'};border:1px solid ${stdHit ? '#a7f3d0' : '#fecaca'};">
              <div style="color:#475569;font-size:0.75rem;">標準模型（CDPSM）</div>
              <div style="font-weight:800;color:${stdHit ? '#047857' : '#b91c1c'};">${stdHit ? '✓ 命中' : '✗ 誤判'}｜${stdPred !== undefined ? stdPred.toFixed(1) + '%' : '—'}（${fmtSigned(stdErr)}）</div>
            </div>
            <div style="padding:8px 10px;border-radius:8px;background:${recHit ? '#ecfdf5' : '#fef2f2'};border:1px solid ${recHit ? '#a7f3d0' : '#fecaca'};">
              <div style="color:#475569;font-size:0.75rem;">2022 回溯加權</div>
              <div style="font-weight:800;color:${recHit ? '#047857' : '#b91c1c'};">${recHit ? '✓ 命中' : '✗ 誤判'}｜${recPred !== undefined ? recPred.toFixed(1) + '%' : '—'}</div>
            </div>
          </div>
          <div style="font-size:0.8rem;color:#64748b;margin-bottom:10px;">投票率：<strong>${fmtPct(race.turnout)}</strong>｜有效票：${fmtInt(race.validVotes)} 票</div>
          <div style="display:flex;flex-wrap:wrap;gap:8px;">
            <button type="button" class="results-filter-btn" id="jumpToRaceCardBtn" data-city="${race.city}">📋 跳至完整候選人得票表</button>
            ${villageBtn}
          </div>
          <div class="official-side-quick-list">${quickButtons}</div>
        `;

        const jumpBtn = document.getElementById('jumpToRaceCardBtn');
        if (jumpBtn) {
          jumpBtn.addEventListener('click', () => {
            const allBtn = document.querySelector('#regionFilterGroup [data-filter="all"]');
            if (allBtn && allBtn.getAttribute('aria-pressed') !== 'true') allBtn.click();
            const card = document.getElementById(`race-card-${race.city}`);
            if (card) card.scrollIntoView({ behavior: 'smooth', block: 'center' });
          });
        }
      }

      sidePanel.querySelectorAll('[data-select-city]').forEach((btn) => {
        btn.addEventListener('click', () => {
          selectCity(btn.dataset.selectCity || null);
        });
      });
    };

    const colorPaths = () => {
      mapContainer.querySelectorAll('.taiwan-county-path').forEach((path) => {
        const cityKey = path.dataset.city;
        const item = rowByCity.get(cityKey);
        if (!item) {
          path.style.fill = '#e2e8f0';
          return;
        }
        if (mapMode === 'party') {
          path.style.fill = MAP_PARTY_COLORS[item.winner.partyCode] || MAP_PARTY_COLORS.OTHER;
        } else {
          path.style.fill = item.stdHit ? '#059669' : '#DC2626';
        }
        path.classList.toggle('is-selected', selectedCity === cityKey);
      });
      updateLegend();
    };

    const selectCity = (cityKey) => {
      selectedCity = cityKey && rowByCity.has(cityKey) ? cityKey : null;
      colorPaths();
      renderSidePanel(selectedCity);
    };

    mapContainer.querySelectorAll('.taiwan-county-path').forEach((path) => {
      const cityKey = path.dataset.city;
      const item = rowByCity.get(cityKey);
      const nativeTitle = path.querySelector('title');
      if (nativeTitle) {
        path.setAttribute('aria-label', nativeTitle.textContent);
        nativeTitle.remove();
      }
      if (!item) return;

      path.style.cursor = 'pointer';
      path.addEventListener('mouseenter', (e) => {
        const { race, winner, runner, stdHit } = item;
        const margin = winner.voteShare - (runner ? runner.voteShare : 0);
        tooltip.innerHTML = `
          <div style="font-weight:800;margin-bottom:3px;">${race.cityName}</div>
          <div>當選：<strong>${winner.name}</strong>（${winner.party}）${fmtPct(winner.voteShare)}</div>
          ${runner ? `<div style="font-size:0.78rem;opacity:0.9;">次高：${runner.name} ${fmtPct(runner.voteShare)}（+${margin.toFixed(2)}%）</div>` : ''}
          <div style="font-size:0.76rem;margin-top:3px;color:${stdHit ? '#6ee7b7' : '#fca5a5'};">標準模型：${stdHit ? '命中' : '誤判'}</div>
        `;
        tooltip.style.display = 'block';
        tooltip.style.left = `${e.clientX + 14}px`;
        tooltip.style.top = `${e.clientY - 12}px`;
      });
      path.addEventListener('mousemove', (e) => {
        tooltip.style.left = `${e.clientX + 14}px`;
        tooltip.style.top = `${e.clientY - 12}px`;
      });
      path.addEventListener('mouseleave', () => {
        tooltip.style.display = 'none';
      });
      path.addEventListener('click', () => {
        selectCity(cityKey);
      });
    });

    if (toggleGroup) {
      toggleGroup.querySelectorAll('[data-map-mode]').forEach((btn) => {
        btn.addEventListener('click', () => {
          mapMode = btn.dataset.mapMode || 'party';
          toggleGroup.querySelectorAll('[data-map-mode]').forEach((b) => {
            b.classList.toggle('is-active', b === btn);
          });
          colorPaths();
        });
      });
    }

    colorPaths();
    renderSidePanel(null);
  }

  async function boot() {
    try {
      const [data2026, electionsMeta, pollsters, histDemo, pastAll] = await Promise.all([
        loadJSON('data/history/2026-results.json'),
        loadJSON('data/meta/elections.json'),
        loadJSON('data/meta/pollsters.json'),
        loadJSON('data/history/historical-demographics.json'),
        loadJSON('data/history/past-results.json'),
      ]);

      const noteEl = document.getElementById('announcementNote');
      if (noteEl) {
        noteEl.textContent = `📢 ${data2026.announcementNote}`;
      }

      const elections2026 = electionsMeta.elections.filter(e => e.id && e.id.startsWith('2026-'));
      const pollFiles = await Promise.all(
        data2026.races.map(r => {
          const e = elections2026.find(x => x.id === r.electionId);
          return e ? loadJSON(e.pollsFile) : Promise.resolve({ polls: [] });
        })
      );

      const evalRows = data2026.races.map((race, idx) => {
        const e = elections2026.find(x => x.id === race.electionId);
        const polls = pollFiles[idx]?.polls || [];
        const payload = {
          electionId: e.id,
          electionDate: e.date,
          city: e.city,
          candidates: e.candidates,
          polls,
        };
        const std = ClearPollModel.analyze(payload, pollsters, { historicalDemographics: histDemo, pastResults: pastAll });
        const rec = ClearPollModel.analyze(payload, pollsters, { historicalDemographics: histDemo, pastResults: pastAll, applyRecallRaking: true });

        const winner = race.candidates.find(c => c.elected);
        const runner = race.candidates.filter(c => c.id && c.id !== winner.id).sort((a, b) => b.votes - a.votes)[0] || race.candidates.find(c => !c.elected);
        const stdLeaderId = Object.entries(std.predictedVoteShares).sort((a, b) => b[1] - a[1])[0][0];
        const recLeaderId = Object.entries(rec.predictedVoteShares).sort((a, b) => b[1] - a[1])[0][0];

        return {
          race,
          polls,
          winner,
          runner,
          std,
          rec,
          stdHit: stdLeaderId === winner.id,
          recHit: recLeaderId === winner.id,
          stdErr: (std.predictedVoteShares[winner.id] || 0) - winner.voteShare,
          recErr: (rec.predictedVoteShares[winner.id] || 0) - winner.voteShare,
        };
      });

      renderKPIs(data2026, evalRows);
      renderOfficialMap(data2026, evalRows);
      renderRacesGrid(evalRows, 'all', '');
      renderSixMetroPostmortem(evalRows);
      renderPollsterAudit(evalRows);
      renderCalibrationSection();

      // Wire filters & search
      let currentFilter = 'all';
      let currentQuery = '';
      const filterGroup = document.getElementById('regionFilterGroup');
      if (filterGroup) {
        filterGroup.querySelectorAll('.results-filter-btn').forEach(btn => {
          btn.addEventListener('click', () => {
            currentFilter = btn.dataset.filter || 'all';
            filterGroup.querySelectorAll('.results-filter-btn').forEach(b => {
              b.setAttribute('aria-pressed', b === btn ? 'true' : 'false');
            });
            renderRacesGrid(evalRows, currentFilter, currentQuery);
          });
        });
      }
      const searchInput = document.getElementById('raceSearchInput');
      if (searchInput) {
        searchInput.addEventListener('input', () => {
          currentQuery = searchInput.value;
          renderRacesGrid(evalRows, currentFilter, currentQuery);
        });
      }
    } catch (err) {
      console.error('[ClearPoll 2026 Results]', err);
      const grid = document.getElementById('racesGrid');
      if (grid) {
        grid.innerHTML = `<div class="postmortem-card" style="grid-column:1/-1;color:#B91C1C;">載入 2026 開票結果失敗：${err.message}</div>`;
      }
    }
  }

  document.addEventListener('DOMContentLoaded', boot);
})();
