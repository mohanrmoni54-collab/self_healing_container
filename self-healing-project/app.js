const http = require('http');
const fs   = require('fs');

// ─── File paths (mounted PVC) ───────────────────────────────────────────────
const requestFile = '/data/state.txt';
const healthFile  = '/data/health.txt';
const podsFile    = '/data/pods.json';    // { podName: lastStartTimestamp }
const eventsFile  = '/data/events.json';  // [{ time, pod }, ...]

// ─── Pod identity ───────────────────────────────────────────────────────────
const podName   = process.env.HOSTNAME || 'unknown';
const startedAt = Date.now();

// ─── Self-healing counter ────────────────────────────────────────────────────
let podRegistry = {};
if (fs.existsSync(podsFile)) {
    try { podRegistry = JSON.parse(fs.readFileSync(podsFile, 'utf8')); }
    catch { podRegistry = {}; }
}

let healthCount = 0;
if (fs.existsSync(healthFile)) {
    healthCount = parseInt(fs.readFileSync(healthFile, 'utf8')) || 0;
}

let events = [];
if (fs.existsSync(eventsFile)) {
    try { events = JSON.parse(fs.readFileSync(eventsFile, 'utf8')); }
    catch { events = []; }
}

const lastStart = podRegistry[podName] || 0;
if (Math.abs(startedAt - lastStart) > 5000) {
    podRegistry[podName] = startedAt;
    healthCount++;

    events.unshift({ time: new Date().toISOString(), pod: podName });
    if (events.length > 10) events = events.slice(0, 10);

    fs.writeFileSync(podsFile,   JSON.stringify(podRegistry));
    fs.writeFileSync(healthFile, healthCount.toString());
    fs.writeFileSync(eventsFile, JSON.stringify(events));

    console.log(`[${podName}] Started/restarted → healthCount = ${healthCount}`);
}

// ─── HTTP Server ─────────────────────────────────────────────────────────────
const server = http.createServer((req, res) => {

    // ── JSON status API (polled by browser every 2 s) ─────────────────────────
    if (req.url === '/api/status') {
        let reqCount = 0;
        if (fs.existsSync(requestFile)) {
            reqCount = parseInt(fs.readFileSync(requestFile, 'utf8')) || 0;
        }

        let hc = 0;
        if (fs.existsSync(healthFile)) {
            hc = parseInt(fs.readFileSync(healthFile, 'utf8')) || 0;
        }

        let evts = [];
        if (fs.existsSync(eventsFile)) {
            try { evts = JSON.parse(fs.readFileSync(eventsFile, 'utf8')); }
            catch { evts = []; }
        }

        res.writeHead(200, {
            'Content-Type':  'application/json',
            'Cache-Control': 'no-store'
        });
        res.end(JSON.stringify({
            healthCount: hc,
            requestCount: reqCount,
            podName,
            events: evts
            // ✅ No server time sent — browser uses its own clock
        }));
        return;
    }

    // ── Main dashboard ────────────────────────────────────────────────────────
    if (req.url === '/') {
        let requestCount = 0;
        if (fs.existsSync(requestFile)) {
            requestCount = parseInt(fs.readFileSync(requestFile, 'utf8')) || 0;
        }
        requestCount++;
        fs.writeFileSync(requestFile, requestCount.toString());

        const eventRows = events.length === 0
            ? '<div class="empty">No restart events recorded yet.</div>'
            : events.map(e => `
                <div class="event-row">
                  <span class="event-time">${new Date(e.time).toLocaleString()}</span>
                  <span class="event-pod">${e.pod}</span>
                  <span class="event-badge">RESTARTED</span>
                </div>`).join('');

        res.writeHead(200, { 'Content-Type': 'text/html' });
        res.end(`<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8"/>
<meta name="viewport" content="width=device-width,initial-scale=1"/>
<title>Self-Healing Dashboard</title>
<link href="https://fonts.googleapis.com/css2?family=JetBrains+Mono:wght@400;700&family=Syne:wght@700;800&display=swap" rel="stylesheet"/>
<style>
*,*::before,*::after{box-sizing:border-box;margin:0;padding:0}

:root{
  --bg:#060d1a;
  --surface:#0d1f35;
  --border:#1a3050;
  --text:#c8ddf0;
  --muted:#4a6a88;
  --green:#00e87a;
  --yellow:#ffd94a;
  --blue:#3eb8ff;
  --red:#ff4d4d;
  --cyan:#00e5ff;
}

body{
  background:var(--bg);
  color:var(--text);
  font-family:'JetBrains Mono',monospace;
  min-height:100vh;
  display:flex;
  flex-direction:column;
  align-items:center;
  padding:36px 24px 60px;
  background-image:
    linear-gradient(rgba(62,184,255,.04) 1px,transparent 1px),
    linear-gradient(90deg,rgba(62,184,255,.04) 1px,transparent 1px);
  background-size:40px 40px;
}

/* ── Alert banner ── */
#alert-banner{
  display:none;
  position:fixed;
  top:0;left:0;right:0;
  background:linear-gradient(90deg,#8b0000,#ff2020,#8b0000);
  background-size:300% 100%;
  animation:bannerIn .4s ease,shimmer 1.6s linear infinite;
  color:#fff;
  text-align:center;
  padding:14px 20px;
  font-family:'Syne',sans-serif;
  font-size:1.1rem;
  font-weight:800;
  letter-spacing:.07em;
  z-index:9999;
  border-bottom:2px solid rgba(255,100,100,.5);
}
@keyframes bannerIn{from{transform:translateY(-100%);opacity:0}to{transform:translateY(0);opacity:1}}
@keyframes shimmer{0%{background-position:300% 0}100%{background-position:-300% 0}}

/* ── Header ── */
header{text-align:center;margin-bottom:40px}
header h1{
  font-family:'Syne',sans-serif;
  font-size:2rem;font-weight:800;
  color:var(--blue);letter-spacing:.04em;
  text-shadow:0 0 40px rgba(62,184,255,.4);
}
header p{font-size:.7rem;color:var(--muted);margin-top:8px;letter-spacing:.05em}

/* ── Cards ── */
.grid{
  display:grid;
  grid-template-columns:repeat(auto-fit,minmax(168px,1fr));
  gap:18px;width:100%;max-width:900px;
  margin-bottom:28px;
}
.card{
  background:var(--surface);
  border:1px solid var(--border);
  border-radius:14px;
  padding:22px 18px;
  position:relative;overflow:hidden;
  transition:border-color .25s,transform .25s;
}
.card:hover{border-color:var(--accent,var(--blue));transform:translateY(-3px)}
.card::before{
  content:'';position:absolute;
  top:0;left:0;width:3px;height:100%;
  background:var(--accent,var(--blue));
  border-radius:14px 0 0 14px;
}
.card-label{
  font-size:.63rem;text-transform:uppercase;
  letter-spacing:.12em;color:var(--muted);margin-bottom:12px;
}
.card-value{
  font-size:2rem;font-weight:700;line-height:1;
  color:var(--accent,var(--blue));
}
.card-value.bump{animation:bump .45s ease}
@keyframes bump{0%{transform:scale(1)}45%{transform:scale(1.22)}100%{transform:scale(1)}}

.card-requests{--accent:var(--blue)}
.card-status  {--accent:var(--green)}
.card-time    {--accent:var(--cyan)}
.card-pods    {--accent:var(--text)}
.card-healing {--accent:var(--yellow)}

.dot{
  display:inline-block;width:10px;height:10px;
  border-radius:50%;background:var(--green);
  margin-right:6px;vertical-align:middle;
  animation:pulse 2s ease-in-out infinite;
}
@keyframes pulse{
  0%,100%{box-shadow:0 0 0 0 rgba(0,232,122,.55)}
  50%    {box-shadow:0 0 0 7px rgba(0,232,122,0)}
}

/* ── Events panel ── */
.events-panel{
  width:100%;max-width:900px;
  background:var(--surface);
  border:1px solid var(--border);
  border-radius:14px;
  padding:20px 24px;
}
.events-panel h2{
  font-family:'Syne',sans-serif;font-size:.8rem;
  color:var(--muted);text-transform:uppercase;
  letter-spacing:.12em;margin-bottom:16px;
}
.event-row{
  display:flex;justify-content:space-between;align-items:center;
  padding:8px 0;border-bottom:1px solid rgba(255,255,255,.04);
  font-size:.7rem;
}
.event-row:last-child{border-bottom:none}
.event-time{color:var(--muted)}
.event-pod{color:var(--yellow)}
.event-badge{
  background:rgba(255,77,77,.15);color:var(--red);
  border-radius:4px;padding:2px 8px;
  font-size:.62rem;letter-spacing:.07em;
}
.empty{color:var(--muted);font-size:.73rem;text-align:center;padding:14px 0}

footer{
  margin-top:28px;font-size:.63rem;
  color:var(--muted);text-align:center;
  letter-spacing:.05em;line-height:2;
}
</style>
</head>
<body>

<div id="alert-banner">⚠️ &nbsp;POD RESTARTED — SELF-HEALING TRIGGERED</div>

<header>
  <h1>⬡ Self-Healing Dashboard</h1>
  <p>Kubernetes &nbsp;·&nbsp; 3 replicas &nbsp;·&nbsp;
     Served by <span style="color:var(--yellow)">${podName}</span>
     &nbsp;·&nbsp; auto-refresh every 3 s</p>
</header>

<div class="grid">

  <div class="card card-requests">
    <div class="card-label">Total Requests</div>
    <div class="card-value" id="req-val">${requestCount}</div>
  </div>

  <div class="card card-status">
    <div class="card-label">Cluster Status</div>
    <div class="card-value" style="font-size:.95rem;display:flex;align-items:center">
      <span class="dot"></span>Healthy
    </div>
  </div>

  <div class="card card-time">
    <div class="card-label">Last Updated</div>
    <!-- ✅ id="time-val" is updated by browser clock — always stable -->
    <div class="card-value" id="time-val" style="font-size:1rem">--:--:--</div>
  </div>

  <div class="card card-pods">
    <div class="card-label">Pods Running</div>
    <div class="card-value">3</div>
  </div>

  <div class="card card-healing">
    <div class="card-label">Self-Healing Count</div>
    <div class="card-value" id="health-val">${healthCount}</div>
  </div>

</div>

<div class="events-panel">
  <h2>🔁 Restart Events Log</h2>
  <div id="events-list">${eventRows}</div>
</div>

<footer>
  Pod: <span style="color:var(--yellow)">${podName}</span>
  &nbsp;·&nbsp; Started: ${new Date(startedAt).toLocaleTimeString()}
  &nbsp;·&nbsp; Data persisted via PVC
</footer>

<script>
  const banner   = document.getElementById('alert-banner');
  const healthEl = document.getElementById('health-val');
  const reqEl    = document.getElementById('req-val');
  const timeEl   = document.getElementById('time-val');
  const evList   = document.getElementById('events-list');

  // ✅ FIX: Last Updated uses BROWSER clock — completely stable, no server flicker
  function tickClock() {
    timeEl.textContent = new Date().toLocaleTimeString();
  }
  tickClock();                        // set immediately on load
  setInterval(tickClock, 1000);       // tick every second — smooth & stable

  // Seed health count from server-rendered value
  let knownHealth = parseInt(localStorage.getItem('shc') || '${healthCount}');
  if (knownHealth < ${healthCount}) {
    knownHealth = ${healthCount};
    localStorage.setItem('shc', knownHealth);
  }

  let alertTimer = null;
  function showAlert() {
    banner.style.display = 'block';
    clearTimeout(alertTimer);
    alertTimer = setTimeout(() => { banner.style.display = 'none'; }, 4000);
  }

  function bump(el) {
    el.classList.remove('bump');
    void el.offsetWidth;
    el.classList.add('bump');
  }

  function renderEvents(evts) {
    if (!evts || evts.length === 0) {
      evList.innerHTML = '<div class="empty">No restart events recorded yet.</div>';
      return;
    }
    evList.innerHTML = evts.map(e =>
      '<div class="event-row">' +
        '<span class="event-time">' + new Date(e.time).toLocaleString() + '</span>' +
        '<span class="event-pod">'  + e.pod  + '</span>' +
        '<span class="event-badge">RESTARTED</span>' +
      '</div>'
    ).join('');
  }

  // ✅ Poll /api/status every 2 s for health count + request count + events
  async function poll() {
    try {
      const r = await fetch('/api/status');
      const d = await r.json();

      // Update request count
      reqEl.textContent = d.requestCount;

      // Update events log
      renderEvents(d.events);

      // Self-healing count + alert
      if (d.healthCount > knownHealth) {
        bump(healthEl);
        healthEl.textContent = d.healthCount;
        showAlert();
        knownHealth = d.healthCount;
        localStorage.setItem('shc', knownHealth);
      }

    } catch (_) { /* pod restarting — ignore blip */ }
  }

  setInterval(poll, 2000);
  setTimeout(() => location.reload(), 3000);
</script>
</body>
</html>`);
    }
});

server.listen(3000, () => console.log(`[${podName}] Server running on :3000`));