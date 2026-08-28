const app = document.querySelector('#app');
const playerKey = 'opsarena-player-id';
const state = { view: 'landing', simulation: null, tab: 'overview', evaluations: [], messages: [], logQuery: '', busy: false };

const escapeHtml = (value) => String(value ?? '').replace(/[&<>'"]/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', "'": '&#039;', '"': '&quot;' })[char]);
const playerId = () => { let value = localStorage.getItem(playerKey); if (!value) { value = `responder_${crypto.randomUUID().slice(0, 8)}`; localStorage.setItem(playerKey, value); } return value; };
const api = async (path, options = {}) => {
  const response = await fetch(path, { headers: { 'content-type': 'application/json', ...(options.headers || {}) }, ...options });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || `Request failed (${response.status})`);
  return data;
};
const formatTime = (value) => value ? new Date(value).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : '--:--';
const formatDuration = (start, end = new Date()) => { const seconds = Math.max(0, Math.floor((new Date(end) - new Date(start)) / 1000)); return `${String(Math.floor(seconds / 60)).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')}`; };
const metricTone = (key, value) => {
  if (key === 'errorRate' || key === 'latency' || key === 'dbConnections' || key === 'cpu' || key === 'lambdaConcurrency') {
    if ((key === 'errorRate' && value > 15) || (key === 'latency' && value > 3000) || (key === 'dbConnections' && value > 85) || (key === 'cpu' && value > 85) || (key === 'lambdaConcurrency' && value > 400)) return 'danger';
    if ((key === 'errorRate' && value > 5) || (key === 'latency' && value > 1200) || (key === 'dbConnections' && value > 70) || (key === 'cpu' && value > 70) || (key === 'lambdaConcurrency' && value > 300)) return 'warning';
  }
  return '';
};
const metricCards = (metrics) => [
  ['errorRate', 'API error rate', `${metrics.errorRate.toFixed(1)}%`, '5xx responses', '%'],
  ['latency', 'P95 latency', `${(metrics.latency / 1000).toFixed(1)}s`, 'tail latency', ''],
  ['dbConnections', 'DB connections', `${Math.round(metrics.dbConnections)}`, 'of 100 max', ''],
  ['cpu', 'CPU utilization', `${Math.round(metrics.cpu)}%`, 'fleet average', '%'],
  ['memory', 'Memory utilization', `${Math.round(metrics.memory)}%`, 'fleet average', '%'],
  ['lambdaConcurrency', 'Concurrency', `${Math.round(metrics.lambdaConcurrency)}`, 'active executions', ''],
  ['requestRate', 'Request rate', `${Math.round(metrics.requestRate).toLocaleString()}`, 'requests / min', ''],
].map(([key, label, value, delta, unit]) => `<div class="metric"><div class="metric-label">${label}</div><div class="metric-value ${metricTone(key, metrics[key])}">${value}<span class="metric-unit"> ${unit}</span></div><div class="metric-delta">${delta}</div></div>`).join('');

function header(active = '') {
  return `<header class="site-header"><a class="brand" href="#" data-new="true"><span class="brand-mark"><span>+</span></span><span>OpsArena <small>INCIDENT SIMULATION</small></span></a><div class="header-right"><a class="header-link" href="?view=daily" data-view="daily">Daily challenge</a><a class="header-link" href="?view=dashboard" data-view="dashboard">Dashboard</a><a class="header-link" href="#how-it-works">How it works</a><span><i class="status-dot"></i>systems nominal</span></div></header>`;
}

function renderLanding() {
  app.innerHTML = `${header()}<main class="landing"><section class="hero"><div><div class="eyebrow">AI-powered cloud incident simulation</div><h1>Production is down.<br /><em>What do you do next?</em></h1><p class="hero-copy">Practice diagnosing realistic AWS failures under pressure. Inspect the signals, choose your move, and watch a live simulation engine react to every decision.</p><div class="hero-actions"><a class="button" href="?quick=start" data-quick-start="true">Start an incident <span>↗</span></a><a class="button secondary" href="?view=daily" data-view="daily">Today's challenge</a></div></div><form class="launch-card" id="launch-form"><div class="card-topline"><span>New simulation</span><span class="live">● ready</span></div><h2>Take the pager.</h2><p>Choose your operating environment. The incident engine will give you a scenario, symptoms, logs, and four possible moves.</p><label class="field-label">Difficulty</label><div class="choice-grid" data-choice-group="difficulty"><button type="button" class="choice selected" data-choice="beginner"><strong>Beginner</strong><span>clear signals</span></button><button type="button" class="choice" data-choice="intermediate"><strong>Intermediate</strong><span>less obvious</span></button><button type="button" class="choice" data-choice="expert"><strong>Expert</strong><span>cascading failure</span></button></div><label class="field-label">Environment</label><div class="choice-grid" data-choice-group="environment"><button type="button" class="choice selected" data-choice="serverless"><strong>Serverless</strong><span>Lambda + data</span></button><button type="button" class="choice" data-choice="compute"><strong>Compute</strong><span>ALB + fleet</span></button><button type="button" class="choice" data-choice="data"><strong>Data systems</strong><span>partition pressure</span></button></div><button class="button launch-submit" type="submit">Initialize simulation <span>→</span></button></form></section><section class="feature-row" id="how-it-works"><div class="feature"><span class="feature-num">01 / INVESTIGATE</span><h3>Read the signals</h3><p>Metrics, logs, timelines, and architecture expose a failure one clue at a time.</p></div><div class="feature"><span class="feature-num">02 / RESPOND</span><h3>Make the call</h3><p>Choose a remediation or write your own action in plain language.</p></div><div class="feature"><span class="feature-num">03 / RECOVER</span><h3>Watch it react</h3><p>Health, latency, connections, and error rates change with every move.</p></div><div class="feature"><span class="feature-num">04 / LEARN</span><h3>Review the why</h3><p>Get an AI incident commander and an engineering-style postmortem.</p></div></section><section class="section-kicker"><div><div class="eyebrow">Inside the arena</div><h2>Signals over storytelling.</h2></div><p>OpsArena uses Amazon Bedrock for contextual guidance, fresh scenario briefs, and review while the deterministic engine keeps the simulated infrastructure consistent.</p></section><section class="signal-panel"><div class="signal-copy"><div class="eyebrow">LIVE SIMULATION // DB-047</div><h3>The system tells you what hurts.<br />You find out why.</h3><p>Every incident is a constrained decision space: a finite connection pool, a failing health check, a hot partition, a release that changed the blast radius. Learn to separate signal from noise.</p></div><div class="signal-metrics"><div class="metric"><div class="metric-label">HTTP 5XX</div><div class="metric-value danger">28%</div><div class="metric-delta">↑ 27.2% in 6 min</div></div><div class="metric"><div class="metric-label">P95 LATENCY</div><div class="metric-value danger">6.4s</div><div class="metric-delta">↑ 5.9s baseline</div></div><div class="metric"><div class="metric-label">DB CONNECTIONS</div><div class="metric-value warning">97 / 100</div><div class="metric-delta">near hard limit</div></div><div class="metric"><div class="metric-label">HEALTHY EC2</div><div class="metric-value warning">2 / 4</div><div class="metric-delta">target group</div></div></div></section></main>`;
  document.querySelectorAll('[data-choice-group] .choice').forEach((button) => button.addEventListener('click', () => { button.parentElement.querySelectorAll('.choice').forEach((item) => item.classList.remove('selected')); button.classList.add('selected'); }));
  document.querySelector('#launch-form').addEventListener('submit', startSimulation);
}

function metricBar(label, values, alert = false) {
  return `<div class="chart"><h3>${label}</h3><div class="bar-chart">${values.map((value) => `<div class="bar ${alert && value > 70 ? 'alert' : ''}" style="height:${Math.max(7, value)}%"></div>`).join('')}</div><div class="bar-labels"><span>t−30m</span><span>t−15m</span><span>now</span></div></div>`;
}

function renderOverview(sim) {
  const scenario = sim.scenario;
  return `<div class="dashboard-grid"><div><section class="panel"><div class="panel-head"><h2>What we know</h2><small>initial symptoms</small></div><div class="panel-body"><div class="symptom-list">${scenario.symptoms.map((symptom) => `<div class="symptom"><span class="symptom-mark">×</span><span>${escapeHtml(symptom)}</span></div>`).join('')}</div></div></section><section class="panel action-panel"><div class="panel-head"><h2>Decision queue</h2><small>choose your next move</small></div><div class="panel-body">${renderActionChoices(sim)}<form class="custom-form" id="custom-action-form"><label for="custom-action">Or write your remediation</label><div class="custom-form-row"><textarea id="custom-action" name="customAction" placeholder="e.g. I would cap Lambda concurrency and inspect connection pooling..."></textarea><button class="button small" type="submit">Execute →</button></div></form><div class="hint-row"><span>${sim.hintsUsed} / 3 hints used · −25 points each</span><button class="text-button" data-hint="true">Request a hint ↗</button></div></div></section></div><section class="panel"><div class="panel-head"><h2>Incident timeline</h2><small>${sim.timeline.length} events</small></div><div class="panel-body"><div class="timeline">${sim.timeline.slice().reverse().map((item) => `<div class="timeline-item"><span class="timeline-dot ${item.tone}"></span><div class="timeline-message">${escapeHtml(item.message)}<span class="timeline-time">${formatTime(item.at)}</span></div></div>`).join('')}</div></div></section></div>`;
}

function renderActionChoices(sim) {
  if (sim.status === 'RESOLVED') return `<div class="empty">Incident stabilized. Generate the post-incident review when you are ready.</div>`;
  return `<div class="action-grid">${sim.scenario.actions.map((action) => `<button class="action-card ${action.kind}" data-action-id="${escapeHtml(action.id)}"><span class="action-icon">${action.icon}</span><span class="action-title">${escapeHtml(action.title)}</span><span class="action-desc">${escapeHtml(action.description)}</span></button>`).join('')}</div>`;
}

function renderMetrics(sim) {
  const m = sim.metrics;
  return `<section class="chart-grid">${metricBar('API error rate', [8, 11, 12, 18, Math.min(98, m.errorRate * 2.2)], true)}${metricBar('P95 latency', [12, 17, 24, 43, Math.min(98, m.latency / 80)], true)}${metricBar('Resource pressure', [35, 42, Math.min(98, m.cpu), Math.min(98, m.memory), Math.max(m.cpu, m.memory)], true)}${metricBar('Request rate', [35, 43, 51, 66, Math.min(98, m.requestRate / 40)])}</section><section class="panel full-panel"><div class="panel-head"><h2>Metric glossary</h2><small>simulated CloudWatch signals</small></div><div class="panel-body"><div class="metrics-grid">${metricCards(m)}</div></div></section>`;
}

function renderLogs(sim) {
  const query = state.logQuery.toLowerCase();
  const logs = sim.scenario.logs.filter((log) => !query || log.join(' ').toLowerCase().includes(query));
  return `<section class="panel"><div class="panel-head"><h2>Logs explorer</h2><small>application / live tail</small></div><div class="log-toolbar"><input class="log-search" id="log-search" value="${escapeHtml(state.logQuery)}" placeholder="Search logs: error, timeout, database..." /><button class="button small" data-log-search="true">Filter</button></div><div class="logs">${logs.length ? logs.map(([level, message], index) => `<div class="log-line"><span class="log-level ${level}">${level}</span><span class="log-time">${formatTime(new Date(Date.now() - (logs.length - index) * 42000))}</span><span class="log-message">${escapeHtml(message)}</span></div>`).join('') : '<div class="empty">No log lines match this filter.</div>'}</div></section>`;
}

function renderArchitecture(sim) {
  return `<section class="panel"><div class="panel-head"><h2>Service topology</h2><small>problem surface highlighted</small></div><div class="architecture">${sim.scenario.architecture.map((node, index) => `<div class="arch-node">${escapeHtml(node)}</div>${index < sim.scenario.architecture.length - 1 ? '<div class="arch-arrow">→</div>' : ''}`).join('')}</div><div class="panel-body"><div class="symptom"><span class="symptom-mark">●</span><span>Degraded resource is highlighted in red based on the active incident signal. This is a simulation of the service path, not a live AWS account topology.</span></div></div></section>`;
}

function renderHistory(sim) {
  return `<section class="panel"><div class="panel-head"><h2>Action history</h2><small>${sim.actions.length} changes executed</small></div><div class="panel-body">${sim.actions.length ? `<table class="history-table"><thead><tr><th>Action</th><th>Verdict</th><th>Points</th><th>Time</th></tr></thead><tbody>${sim.actions.slice().reverse().map((action) => `<tr><td>${escapeHtml(action.title)}${action.custom ? ' <span class="mono">/ custom</span>' : ''}</td><td><span class="verdict ${action.verdict}">${action.verdict}</span></td><td>${action.points > 0 ? '+' : ''}${action.points}</td><td class="mono">${formatTime(action.at)}</td></tr>`).join('')}</tbody></table>` : '<div class="empty">No actions yet. The incident is waiting for your first call.</div>'}</div></section><section class="panel action-panel"><div class="panel-head"><h2>Available actions</h2><small>remediation playbook</small></div><div class="panel-body">${renderActionChoices(sim)}</div></section>`;
}

function renderDashboard() {
  const profile = state.dashboard || { completed: 0, resolved: 0, averageScore: 0, bestScore: 0, successRate: 0, achievements: [], recent: [] };
  const leaderboard = state.leaderboard || [];
  return app.innerHTML = `${header()}<main class="dashboard-shell"><section class="dashboard-heading"><div><div class="eyebrow">Responder profile // ${escapeHtml(profile.playerId || playerId())}</div><h1>Your operations record.</h1><p>Every decision becomes a better incident response habit. Progress is anonymous on this device.</p></div><button class="button" data-new="true">Run an incident ↗</button></section><section class="profile-stats"><div class="profile-stat"><span>Simulations completed</span><strong>${profile.completed}</strong></div><div class="profile-stat"><span>Average score</span><strong>${profile.averageScore || '—'}</strong></div><div class="profile-stat"><span>Best score</span><strong>${profile.bestScore || '—'}</strong></div><div class="profile-stat"><span>Success rate</span><strong>${profile.successRate}%</strong></div></section><div class="dashboard-columns"><section class="panel"><div class="panel-head"><h2>Achievements</h2><small>${profile.achievements.filter((item) => item.unlocked).length} / ${profile.achievements.length} unlocked</small></div><div class="achievement-grid">${profile.achievements.map((item) => `<div class="achievement ${item.unlocked ? 'unlocked' : ''}"><span class="achievement-icon">${item.icon}</span><div><strong>${escapeHtml(item.title)}</strong><p>${escapeHtml(item.description)}</p></div><span class="achievement-state">${item.unlocked ? 'UNLOCKED' : 'LOCKED'}</span></div>`).join('')}</div></section><section class="panel"><div class="panel-head"><h2>Top responders</h2><small>global scores</small></div><div class="leaderboard">${leaderboard.length ? leaderboard.map((item) => `<div class="leaderboard-row"><strong>#${item.rank}</strong><span>${escapeHtml(item.scenario)}<small>${escapeHtml(item.player)} · ${escapeHtml(item.difficulty)}</small></span><b>${item.score}</b></div>`).join('') : '<div class="empty">No scores yet. Resolve the first incident to claim the board.</div>'}</div></section></div><section class="panel full-panel"><div class="panel-head"><h2>Recent incidents</h2><small>your last runs</small></div><div class="recent-runs">${profile.recent.length ? profile.recent.map((item) => `<div class="recent-run"><span class="recent-status ${item.status === 'RESOLVED' ? 'success' : ''}">●</span><span>${escapeHtml(item.scenario)}<small>${escapeHtml(item.difficulty)} · ${formatTime(item.at)}</small></span><strong>${item.score}</strong></div>`).join('') : '<div class="empty">Your incident history will appear here.</div>'}</div></section></main>`;
}

function renderDaily() {
  const daily = state.daily;
  const scenario = daily.scenario;
  return app.innerHTML = `${header()}<main class="daily-shell"><section class="daily-hero"><div><div class="eyebrow">Daily incident // ${escapeHtml(daily.date)}</div><h1>${escapeHtml(scenario.name)}</h1><p>${escapeHtml(scenario.summary)}</p><div class="incident-meta"><span class="tag critical">${escapeHtml(scenario.severity)}</span><span class="tag">${escapeHtml(daily.difficulty)}</span><span class="tag">${escapeHtml(daily.environment)}</span></div><button class="button" data-start-daily="true">Take today's incident ↗</button></div><div class="daily-stamp"><span>PARTICIPANTS</span><strong>${daily.participants || 0}</strong><small>best score ${daily.bestScore || '—'}</small></div></section><section class="panel daily-evidence"><div class="panel-head"><h2>Evidence preview</h2><small>same incident for every responder</small></div><div class="panel-body"><div class="symptom-list">${scenario.symptoms.map((symptom) => `<div class="symptom"><span class="symptom-mark">×</span><span>${escapeHtml(symptom)}</span></div>`).join('')}</div></div></section><section class="feature-row"><div class="feature"><span class="feature-num">01 / FAIR</span><h3>Same starting state</h3><p>Everyone sees the same symptoms and competes on reasoning, not luck.</p></div><div class="feature"><span class="feature-num">02 / FRESH</span><h3>New every day</h3><p>The scheduler refreshes the daily brief once per UTC day.</p></div><div class="feature"><span class="feature-num">03 / PUBLIC</span><h3>Global leaderboard</h3><p>Resolve the challenge, then compare your score with other responders.</p></div><div class="feature"><span class="feature-num">04 / AI REVIEW</span><h3>Learn from the call</h3><p>Bedrock explains the tradeoffs after you commit to a remediation.</p></div></section></main>`;
}

function renderAssistant() {
  const messages = state.messages.length ? state.messages : [{ role: 'assistant', text: 'I can help you correlate signals without giving away the root cause. Ask what to investigate, what is risky, or how to validate a hypothesis.' }];
  return `<aside class="assistant-panel"><div class="assistant-head"><h2>Incident Commander</h2><small>BEDROCK READY</small></div><div class="assistant-intro">Guidance is contextual to this incident. You still own the call.</div><div class="chat-stream">${messages.map((message) => `<div class="chat-message ${message.role === 'user' ? 'user' : ''}"><div class="chat-message-label">${message.role === 'user' ? 'you' : 'commander'}</div>${escapeHtml(message.text)}</div>`).join('')}</div><form class="ask-form" id="ask-form"><textarea name="question" placeholder="What should I investigate first?"></textarea><div class="ask-submit"><span>AI guidance · no spoilers</span><button class="button small" type="submit">Ask ↗</button></div></form></aside>`;
}

function renderConsole() {
  const sim = state.simulation;
  const scenario = sim.scenario;
  const healthTone = sim.health < 35 ? 'critical' : sim.health < 70 ? 'warning' : '';
  let tabContent = state.tab === 'overview' ? renderOverview(sim) : state.tab === 'metrics' ? renderMetrics(sim) : state.tab === 'logs' ? renderLogs(sim) : state.tab === 'architecture' ? renderArchitecture(sim) : renderHistory(sim);
  app.innerHTML = `${header()}<main class="console-shell"><div class="console-top"><div><div class="incident-meta"><span class="tag critical">${scenario.severity}</span><span class="tag">${scenario.code}</span><span class="tag ai">AI ENGINE ONLINE</span></div><h1>${escapeHtml(scenario.name)}</h1><div class="mono" style="color:var(--muted);font-size:10px;margin-top:8px">${escapeHtml(scenario.service)} · ${escapeHtml(sim.environment)} · started ${formatTime(sim.startedAt)}</div></div><div class="incident-meta"><span class="tag ${sim.status === 'RESOLVED' ? 'success' : 'critical'}">● ${sim.status === 'RESOLVED' ? 'resolved' : 'active incident'}</span><button class="button secondary small" data-finish="true">${sim.status === 'RESOLVED' ? 'Generate review' : 'End & review'}</button></div></div><div class="console-grid"><nav class="side-nav"><div class="nav-label">Command center</div>${[['overview','⌂','Overview'],['metrics','⌁','Metrics'],['logs','>_','Logs'],['architecture','◇','Architecture'],['actions','↗','Actions']].map(([id, icon, label]) => `<button class="tab-button ${state.tab === id ? 'active' : ''}" data-tab="${id}"><span class="tab-icon">${icon}</span>${label}</button>`).join('')}</nav><section class="main-panel"><div class="health-row"><div class="health-box"><div class="health-label"><span>System health</span><span class="health-value">${Math.round(sim.health)}%</span></div><div class="health-track"><div class="health-fill ${healthTone}" style="width:${sim.health}%"></div></div></div><div class="score-box"><div><span>Responder score</span><strong>${sim.score}</strong><small> / 1000</small></div><span>⟡</span></div></div><div class="metrics-grid">${metricCards(sim.metrics)}</div><div class="tab-view">${tabContent}</div></section>${renderAssistant()}</div></main>${state.toast ? `<div class="toast">${escapeHtml(state.toast)}</div>` : ''}`;
  bindConsoleEvents();
}

function renderResult() {
  const sim = state.simulation;
  const postmortem = sim.postmortem || {};
  const good = sim.actions.filter((action) => action.verdict === 'correct');
  const learn = sim.actions.filter((action) => action.verdict !== 'correct');
  app.innerHTML = `${header()}<main class="result-shell"><section class="result-hero"><div class="eyebrow">Incident review // ${escapeHtml(sim.scenario.code)}</div><h1>${sim.status === 'RESOLVED' ? 'Incident resolved.' : 'Review complete.'}</h1><p>${escapeHtml(sim.scenario.name)} · ${formatDuration(sim.startedAt, sim.finishedAt || sim.updatedAt)} response window · ${sim.status === 'RESOLVED' ? 'service recovered inside the simulation' : 'the simulation was ended before full recovery'}</p></section><div class="result-stats"><div class="result-stat"><span>Final score</span><strong>${sim.score}</strong></div><div class="result-stat"><span>Health recovered</span><strong>${Math.round(sim.health)}%</strong></div><div class="result-stat"><span>Correct calls</span><strong>${good.length}</strong></div><div class="result-stat"><span>Hints used</span><strong>${sim.hintsUsed}</strong></div></div><section class="postmortem"><div class="review-block"><h3>Incident summary</h3><p>${escapeHtml(postmortem.summary || 'The incident review is ready.')}</p></div><div class="review-block"><h3>Impact</h3><p>${escapeHtml(postmortem.impact || 'Impact data was captured by the simulation engine.')}</p></div><div class="review-block"><h3>Root cause</h3><p>${escapeHtml(postmortem.rootCause || 'Review the evidence trail above to identify the failure mode.')}</p></div><div class="review-block"><h3>Resolution</h3><p>${escapeHtml(postmortem.resolution || 'No final remediation was recorded.')}</p></div><div class="review-block" style="grid-column:1/-1"><h3>Prevention</h3><p>${escapeHtml(postmortem.prevention || 'Add a prevention item based on the leading signal.')}</p></div></section><section class="panel full-panel"><div class="panel-head"><h2>Responder feedback</h2><small>learn from the call</small></div><div class="panel-body"><div class="feedback-list">${good.length ? good.map((action) => `<div class="feedback-item good">✓ ${escapeHtml(action.title)} — a strong source-level move.</div>`).join('') : '<div class="feedback-item learn">No correct remediation was recorded before review.</div>'}${learn.map((action) => `<div class="feedback-item learn">△ ${escapeHtml(action.title)} — ${action.verdict === 'risky' ? 'this added operational risk.' : 'this did not address the leading signal.'}</div>`).join('')}</div></div></section><div class="result-actions"><button class="button" data-new="true">Run another incident ↗</button><button class="button secondary" data-copy="true">Copy result link</button></div></main>`;
  document.querySelector('[data-copy]')?.addEventListener('click', async () => { await navigator.clipboard?.writeText(location.href); showToast('Result link copied.'); });
}

function render() { if (state.view === 'landing') renderLanding(); else if (state.view === 'dashboard') renderDashboard(); else if (state.view === 'daily') renderDaily(); else if (state.view === 'result') renderResult(); else renderConsole(); }
function showToast(message) { state.toast = message; render(); setTimeout(() => { state.toast = ''; render(); }, 2800); }
function setBusy(value) { state.busy = value; document.body.classList.toggle('loading', value); }

async function startSimulation(event) {
  event.preventDefault();
  const difficulty = document.querySelector('[data-choice-group="difficulty"] .selected')?.dataset.choice || 'beginner';
  const environment = document.querySelector('[data-choice-group="environment"] .selected')?.dataset.choice || 'serverless';
  setBusy(true);
  try { const data = await api('/api/simulations', { method: 'POST', body: JSON.stringify({ difficulty, environment, playerId: playerId() }) }); state.simulation = data; state.view = 'console'; state.tab = 'overview'; state.messages = []; history.replaceState({}, '', `?simulation=${encodeURIComponent(data.simulationId)}`); render(); } catch (error) { showToast(error.message); } finally { setBusy(false); }
}

async function startQuickIncident() {
  setBusy(true);
  try { const data = await api('/api/simulations', { method: 'POST', body: JSON.stringify({ difficulty: 'beginner', environment: 'serverless', playerId: playerId() }) }); state.simulation = data; state.view = 'console'; state.tab = 'overview'; state.messages = []; history.replaceState({}, '', `?simulation=${encodeURIComponent(data.simulationId)}`); render(); } catch (error) { showToast(error.message); } finally { setBusy(false); }
}

async function startDaily() {
  setBusy(true);
  try { const data = await api('/api/simulations', { method: 'POST', body: JSON.stringify({ dailyDate: state.daily.date, difficulty: state.daily.difficulty, environment: state.daily.environment, playerId: playerId() }) }); state.simulation = data; state.view = 'console'; state.tab = 'overview'; state.messages = []; history.replaceState({}, '', `?simulation=${encodeURIComponent(data.simulationId)}`); render(); } catch (error) { showToast(error.message); } finally { setBusy(false); }
}

async function loadDashboard() {
  setBusy(true);
  try { const [dashboard, scores] = await Promise.all([api(`/api/profile/${encodeURIComponent(playerId())}`), api('/api/leaderboard')]); state.dashboard = dashboard; state.leaderboard = scores.leaderboard || []; state.view = 'dashboard'; history.replaceState({}, '', '?view=dashboard'); render(); } catch (error) { showToast(error.message); } finally { setBusy(false); }
}

async function loadDaily() {
  setBusy(true);
  try { state.daily = await api('/api/daily'); state.view = 'daily'; history.replaceState({}, '', '?view=daily'); render(); } catch (error) { showToast(error.message); } finally { setBusy(false); }
}

async function inspectSection(section) {
  if (!state.simulation || state.simulation.inspected?.includes(section)) return;
  try { const data = await api(`/api/simulations/${state.simulation.simulationId}/inspect`, { method: 'POST', body: JSON.stringify({ section }) }); state.simulation = data.simulation; if (data.points) showToast(`Investigation logged: +${data.points} points`); } catch { /* inspection scoring should never interrupt the incident */ }
}

async function executeAction(actionId, customAction = '') {
  setBusy(true);
  try { const data = await api(`/api/simulations/${state.simulation.simulationId}/action`, { method: 'POST', body: JSON.stringify(actionId ? { actionId } : { customAction }) }); state.simulation = data.simulation; state.evaluations.unshift(data.evaluation); state.toast = `${data.evaluation.headline}: ${data.evaluation.explanation}`; if (state.simulation.status === 'RESOLVED') state.toast += ' Generate your post-incident review when ready.'; render(); setTimeout(() => { state.toast = ''; render(); }, 5500); } catch (error) { showToast(error.message); } finally { setBusy(false); }
}

async function askCommander(event) {
  event.preventDefault(); const form = event.currentTarget; const input = form.elements.question; const question = input.value.trim(); if (!question) return; state.messages.push({ role: 'user', text: question }); input.value = ''; render(); setBusy(true);
  try { const data = await api(`/api/simulations/${state.simulation.simulationId}/ask`, { method: 'POST', body: JSON.stringify({ question }) }); state.messages.push({ role: 'assistant', text: data.answer }); render(); } catch (error) { state.messages.push({ role: 'assistant', text: error.message }); render(); } finally { setBusy(false); }
}

async function requestHint() {
  setBusy(true); try { const data = await api(`/api/simulations/${state.simulation.simulationId}/hint`, { method: 'POST', body: '{}' }); state.simulation = data.simulation || state.simulation; state.toast = `HINT ${data.hintsUsed}: ${data.hint}`; render(); setTimeout(() => { state.toast = ''; render(); }, 5000); } catch (error) { showToast(error.message); } finally { setBusy(false); }
}

async function finishSimulation() {
  setBusy(true); try { const data = await api(`/api/simulations/${state.simulation.simulationId}/finish`, { method: 'POST', body: '{}' }); state.simulation = data.simulation; state.view = 'result'; history.replaceState({}, '', `?simulation=${encodeURIComponent(state.simulation.simulationId)}`); render(); } catch (error) { showToast(error.message); } finally { setBusy(false); }
}

function bindConsoleEvents() {
  document.querySelectorAll('[data-tab]').forEach((button) => button.addEventListener('click', () => { state.tab = button.dataset.tab; render(); inspectSection(state.tab); }));
  document.querySelectorAll('[data-action-id]').forEach((button) => button.addEventListener('click', () => executeAction(button.dataset.actionId)));
  document.querySelector('[data-hint]')?.addEventListener('click', requestHint);
  document.querySelector('[data-finish]')?.addEventListener('click', finishSimulation);
  document.querySelector('#custom-action-form')?.addEventListener('submit', (event) => { event.preventDefault(); const value = event.currentTarget.elements.customAction.value.trim(); if (value) executeAction('', value); });
  document.querySelector('#ask-form')?.addEventListener('submit', askCommander);
  document.querySelector('[data-log-search]')?.addEventListener('click', () => { state.logQuery = document.querySelector('#log-search').value; render(); });
}

document.addEventListener('click', (event) => {
  if (event.target.closest('[data-new]')) { event.preventDefault(); state.view = 'landing'; state.simulation = null; state.toast = ''; history.replaceState({}, '', location.pathname); render(); }
  if (event.target.closest('[data-view="dashboard"]')) { event.preventDefault(); loadDashboard(); }
  if (event.target.closest('[data-view="daily"]')) { event.preventDefault(); loadDaily(); }
  if (event.target.closest('[data-start-daily]')) { event.preventDefault(); startDaily(); }
  if (event.target.closest('[data-quick-start]')) { event.preventDefault(); startQuickIncident(); }
  if (event.target.closest('[data-focus-launch]')) { setTimeout(() => document.querySelector('#launch-form')?.scrollIntoView({ behavior: 'smooth', block: 'center' }), 0); }
});

async function init() {
  const params = new URLSearchParams(location.search);
  const simulationId = params.get('simulation');
  if (simulationId) {
    try { const data = await api(`/api/simulations/${encodeURIComponent(simulationId)}`); state.simulation = data; state.view = data.postmortem ? 'result' : 'console'; render(); return; } catch { /* stale links return to the landing page */ }
  }
  if (params.get('view') === 'dashboard') return loadDashboard();
  if (params.get('view') === 'daily') return loadDaily();
  render();
}

init();
