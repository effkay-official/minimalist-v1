'use strict';

const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { logs, groupSettings, warnings, runtimeSettings, saveRuntimeSettings } = require('./src/store');

function safeEqual(left, right) {
  const a = Buffer.from(left);
  const b = Buffer.from(right);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

function authorized(req) {
  const user = process.env.DASHBOARD_USER || '';
  const password = process.env.DASHBOARD_PASSWORD || '';
  if (!user || !password) return false;
  const header = req.headers.authorization || '';
  if (!header.startsWith('Basic ')) return false;
  let decoded;
  try {
    decoded = Buffer.from(header.slice(6), 'base64').toString('utf8');
  } catch {
    return false;
  }
  const separator = decoded.indexOf(':');
  if (separator < 0) return false;
  return safeEqual(decoded.slice(0, separator), user) && safeEqual(decoded.slice(separator + 1), password);
}

function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, (character) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;'
  })[character]);
}

function html(status) {
  const recentLogs = logs().slice(-30).reverse();
  const settings = groupSettings();
  const warningCount = Object.values(warnings()).reduce((total, groups) =>
    total + Object.values(groups || {}).reduce((sum, count) => sum + Number(count || 0), 0), 0);
  const runtime = runtimeSettings();
  return `<!doctype html>
<html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Minimalist Dashboard</title>
<style>body{font-family:system-ui;background:#111827;color:#f9fafb;margin:0;padding:24px}main{max-width:900px;margin:auto}.grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(180px,1fr));gap:12px}.card{background:#1f2937;border:1px solid #374151;border-radius:12px;padding:16px}.ok{color:#86efac}.bad{color:#fca5a5}table{width:100%;border-collapse:collapse}td,th{text-align:left;padding:8px;border-bottom:1px solid #374151}button{background:#f59e0b;border:0;border-radius:8px;padding:8px 12px;color:#111827;font-weight:700}pre{white-space:pre-wrap}</style></head>
<body><main><h1>Minimalist Dashboard</h1><div id="live-state" style="color:#9ca3af;font-size:12px;margin-bottom:12px">Connecting live updates...</div><div class="grid">
<div class="card"><b>Connection</b><p class="${status.connected ? 'ok' : 'bad'}">${status.connected ? 'Connected' : 'Disconnected'}</p></div>
<div class="card"><b>Mode</b><p>${escapeHtml(status.mode)}</p></div>
<div class="card"><b>Maintenance</b><p>${status.maintenance ? 'On' : 'Off'}</p></div>
<div class="card"><b>Uptime</b><p>${status.uptime}</p></div>
<div class="card"><b>Warnings</b><p>${warningCount}</p></div>
<div class="card"><b>Configured groups</b><p>${Object.keys(settings).length}</p></div>
</div>
<h2>Controls</h2><div class="card"><button id="maintenance">${status.maintenance ? 'Disable maintenance' : 'Enable maintenance'}</button> <button id="refresh">Refresh</button></div>
<h2>Personalization</h2><div class="card">
<label>Bot name<br><input id="botName" value="${escapeHtml(runtime.botName || '')}"></label><br><br>
<label>Owner name<br><input id="ownerName" value="${escapeHtml(runtime.ownerName || '')}"></label><br><br>
<label>Greeting<br><input id="greeting" value="${escapeHtml(runtime.greeting || '')}" style="width:min(650px,90%)"></label><br><br>
<label>Timezone<br><input id="timezone" value="${escapeHtml(runtime.timezone || 'UTC')}"></label><br><br>
<button id="saveSettings">Save settings</button>
</div>
<h2>Recent logs</h2><div class="card"><table><thead><tr><th>Time</th><th>Type</th></tr></thead><tbody id="logs">${recentLogs.map((entry) => `<tr><td>${escapeHtml(entry.at || '')}</td><td>${escapeHtml(entry.type || 'event')}</td></tr>`).join('') || '<tr><td colspan="2">No logs</td></tr>'}</tbody></table></div>
</main><script>
const liveState=document.getElementById('live-state');
async function refreshLive(){
 try{
  const [statusResponse, logsResponse]=await Promise.all([fetch('/api/status'),fetch('/api/logs')]);
  if(!statusResponse.ok||!logsResponse.ok) throw new Error('Dashboard request failed');
  const status=await statusResponse.json();
  const data=await logsResponse.json();
  document.querySelectorAll('.card p')[0].textContent=status.connected?'Connected':'Disconnected';
  document.querySelectorAll('.card p')[0].className=status.connected?'ok':'bad';
  document.querySelectorAll('.card p')[1].textContent=status.mode;
  document.querySelectorAll('.card p')[2].textContent=status.maintenance?'On':'Off';
  document.querySelectorAll('.card p')[3].textContent=status.uptime;
  document.getElementById('logs').innerHTML=data.logs.length?data.logs.map(e=>'<tr><td>'+String(e.at||'').replace(/[<>]/g,'')+'</td><td>'+String(e.type||'event').replace(/[<>]/g,'')+'</td></tr>').join(''):'<tr><td colspan="2">No logs</td></tr>';
  liveState.textContent='Live • updated '+new Date().toLocaleTimeString();
 }catch(error){liveState.textContent='Live updates unavailable';}
}
refresh.onclick=refreshLive;
maintenance.onclick=async()=>{await fetch('/api/maintenance',{method:'POST'});refreshLive()};
saveSettings.onclick=async()=>{
 const body={botName:botName.value,ownerName:ownerName.value,greeting:greeting.value,timezone:timezone.value};
 const response=await fetch('/api/settings',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body)});
 liveState.textContent=response.ok?'Settings saved':'Settings save failed';
 refreshLive();
};
refreshLive();
setInterval(refreshLive,5000);
</script></body></html>`;
}

function updateEnvSetting(name, value) {
  const envPath = path.join(__dirname, '.env');
  if (!fs.existsSync(envPath)) return;
  const existing = fs.readFileSync(envPath, 'utf8');
  const pattern = new RegExp(`^${name}=.*$`, 'm');
  fs.writeFileSync(envPath, pattern.test(existing)
    ? existing.replace(pattern, `${name}=${value}`)
    : `${existing}${existing && !existing.endsWith('\\n') ? '\\n' : ''}${name}=${value}\\n`);
  process.env[name] = value;
}

function statusPayload(startedAt) {
  const seconds = Math.max(0, Math.floor((Date.now() - startedAt) / 1000));
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  const remaining = seconds % 60;
  const runtime = runtimeSettings();
  return {
    connected: global.__minimalistConnection === 'open',
    mode: process.env.MODE || runtime.mode || 'public',
    maintenance: process.env.MAINTENANCE === 'true' || runtime.maintenance === true,
    uptime: `${hours}h ${minutes}m ${remaining}s`
  };
}

function startDashboard({ startedAt = Date.now(), port = Number(process.env.DASHBOARD_PORT || 3000) } = {}) {
  const enabled = (process.env.DASHBOARD_ENABLED || '').toLowerCase() === 'true';
  const onFly = Boolean(process.env.FLY_APP_NAME);
  if (!enabled && !onFly) return null;

  const credentialsConfigured = Boolean(process.env.DASHBOARD_USER && process.env.DASHBOARD_PASSWORD);
  if (enabled && !credentialsConfigured) {
    console.error('Dashboard enabled without DASHBOARD_USER/DASHBOARD_PASSWORD; only health endpoint is available.');
  }

  const server = http.createServer(async (req, res) => {
    if (req.url === '/health') {
      res.writeHead(200, { 'content-type': 'text/plain' });
      res.end('ok');
      return;
    }
    if (!enabled || !credentialsConfigured) {
      res.writeHead(503, { 'content-type': 'text/plain' });
      res.end('Dashboard not configured');
      return;
    }
    if (!authorized(req)) {
      res.writeHead(401, { 'content-type': 'text/plain', 'WWW-Authenticate': 'Basic realm="Minimalist"' });
      res.end('Unauthorized');
      return;
    }
    if (req.url === '/api/status') {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify(statusPayload(startedAt)));
      return;
    }
    if (req.url === '/api/settings' && req.method === 'GET') {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify(runtimeSettings()));
      return;
    }
    if (req.url === '/api/settings' && req.method === 'POST') {
      let body = '';
      req.on('data', (chunk) => {
        body += chunk;
        if (body.length > 8192) req.destroy();
      });
      req.on('end', () => {
        try {
          const input = JSON.parse(body);
          const current = runtimeSettings();
          const next = {
            ...current,
            botName: String(input.botName || current.botName).slice(0, 60),
            ownerName: String(input.ownerName || '').slice(0, 60),
            greeting: String(input.greeting || current.greeting).slice(0, 500),
            timezone: String(input.timezone || current.timezone || 'UTC').slice(0, 60)
          };
          saveRuntimeSettings(next);
          process.env.BOT_NAME = next.botName;
          res.writeHead(200, { 'content-type': 'application/json' });
          res.end(JSON.stringify(next));
        } catch {
          res.writeHead(400, { 'content-type': 'application/json' });
          res.end(JSON.stringify({ error: 'Invalid settings payload' }));
        }
      });
      return;
    }
    if (req.url === '/api/logs') {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ logs: logs().slice(-30).reverse() }));
      return;
    }
    if (req.url === '/api/maintenance' && req.method === 'POST') {
      const enabled = process.env.MAINTENANCE !== 'true';
      process.env.MAINTENANCE = enabled ? 'true' : 'false';
      updateEnvSetting('MAINTENANCE', process.env.MAINTENANCE);
      const runtime = runtimeSettings();
      runtime.maintenance = enabled;
      saveRuntimeSettings(runtime);
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ maintenance: enabled }));
      return;
    }
    if (req.url === '/' && req.method === 'GET') {
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
      res.end(html(statusPayload(startedAt)));
      return;
    }
    res.writeHead(404, { 'content-type': 'text/plain' });
    res.end('Not found');
  });
  server.listen(port, '0.0.0.0', () => console.log(`Minimalist dashboard listening on port ${port}.`));
  return server;
}

module.exports = { startDashboard };
