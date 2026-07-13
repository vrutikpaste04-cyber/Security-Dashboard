/* =====================================================
   GLOBALS
   ===================================================== */
let logs       = [];
let active     = {};
let history    = [];
let allHistory = [];

let currentDetailsData = [];
let loadLimit          = 200;

let currentPage = 1;
let rowsPerPage = 100;

let chart;
let chartRefreshInterval = null;

// Filtered history used by the History page
let filteredHistory = [];

/* =====================================================
   USER-CONFIGURABLE THRESHOLDS  (can be changed via Settings)
   ===================================================== */
let THRESH_LOW       = 30;   // minutes – LOW → MEDIUM
let THRESH_HIGH      = 180;  // minutes – MEDIUM → HIGH
let THRESH_HOME_HOUR = 18;   // hour of day – "after office hours"
let THRESH_SHIFT_END = 240;  // minutes – shift-end alert

/* =====================================================
   TIME FORMAT
   ===================================================== */
function formatDuration(mins) {
    let h = Math.floor(mins / 60);
    let m = Math.floor(mins % 60);
    return h > 0 ? `${h}h ${m}m` : `${m}m`;
}

/* =====================================================
   RISK CLASSIFICATION
   ===================================================== */
function risk(m) {
    if (m < THRESH_LOW)  return "LOW";
    if (m <= THRESH_HIGH) return "MEDIUM";
    return "HIGH";
}

function getStatus(exit, duration) {
    let hour = exit.getHours();
    if (hour >= THRESH_HOME_HOUR && duration < 120) return "HOME";
    if (duration > THRESH_HIGH)  return "SHIFT_END";
    if (duration > THRESH_LOW)   return "MEDIUM";
    return "LOW";
}

function isAfterOfficeHours(date) {
    return date.getHours() >= THRESH_HOME_HOUR;
}

/* =====================================================
   LOAD CSV
   ===================================================== */
window.onload = () => {
    // Restore saved theme preference
    const savedTheme = localStorage.getItem("secDashTheme") || "dark";
    document.documentElement.setAttribute("data-theme", savedTheme);
    updateThemeBtn(savedTheme);

    fetch("logFile.csv")
        .then(r => r.text())
        .then(csv => {
            Papa.parse(csv, {
                header: true,
                skipEmptyLines: true,
                complete: (res) => {
                    logs = res.data.map(row => {
                        let dir = "";
                        if (row.Direction) {
                            let d = row.Direction.toUpperCase();
                            if (d.includes("OUT")) dir = "OUT";
                            else if (d.includes("IN")) dir = "IN";
                        }
                        return {
                            name: row.ObjectName1,
                            id: Number(row.EmployeeID) || Number(row.CardNumber),
                            time: new Date(row.LocaleMessageTime),
                            direction: dir,
                            door: row.Door
                        };
                    }).filter(x => x.id && !isNaN(x.time));

                    process();
                    initChat();
                }
            });
        })
        .catch(() => {
            document.getElementById("alertBox").innerText =
                "⚠️ Could not load logFile.csv. Please make sure the file exists.";
        });
};

/* =====================================================
   PROCESS DATA
   ===================================================== */
function process() {
    active     = {};
    allHistory = [];

    logs.sort((a, b) => a.time - b.time);

    logs.forEach(r => {
        if (r.direction === "OUT") {
            active[r.id] = {
                name: r.name,
                id: r.id,
                exit: r.time,
                outDoor: r.door,
                homeExit: isAfterOfficeHours(r.time)
            };
        }

        if (r.direction === "IN" && active[r.id]) {
            let mins = (r.time - active[r.id].exit) / 60000;
            allHistory.push({
                name:    r.name,
                id:      r.id,
                outDoor: active[r.id].outDoor,
                inDoor:  r.door,
                entry:   r.time,
                exit:    active[r.id].exit,
                duration: mins,
                status:  risk(mins)
            });
            delete active[r.id];
        }
    });

    history         = [...allHistory];
    filteredHistory = [...allHistory];
    update();
}

/* =====================================================
   DASHBOARD UPDATE
   ===================================================== */
function update() {
    document.getElementById("total").innerText =
        new Set(logs.map(x => x.id)).size;

    document.getElementById("outside").innerText =
        Object.keys(active).length;

    let highRiskHistoryCount = history.filter(x => x.status === "HIGH").length;
    document.getElementById("high").innerText = highRiskHistoryCount;

    // Count unique employee IDs (matches detail page deduplication)
    let activeHomeIds = new Set(Object.values(active).filter(x => x.homeExit).map(x => x.id));
    let historyHomeIds = new Set(history.filter(h => new Date(h.exit).getHours() >= THRESH_HOME_HOUR).map(h => h.id));
    let allHomeIds = new Set([...activeHomeIds, ...historyHomeIds]);
    document.getElementById("homeCount").innerText = allHomeIds.size;

    document.getElementById("shiftEndCount").innerText =
        Object.values(active).filter(x => {
            let mins = (new Date() - x.exit) / 60000;
            return mins > THRESH_SHIFT_END;
        }).length;

    // High-risk sidebar badge
    let activeHigh = Object.values(active).filter(x => {
        let mins = (new Date() - x.exit) / 60000;
        return getStatus(x.exit, mins) === "HIGH" || risk(mins) === "HIGH";
    }).length;
    let badge = document.getElementById("highRiskBadge");
    let countEl = document.getElementById("highRiskCount");
    if (activeHigh > 0) {
        badge.classList.remove("hidden");
        countEl.innerText = activeHigh;
    } else {
        badge.classList.add("hidden");
    }

    renderLive();
}

/* =====================================================
   LIVE TABLE
   ===================================================== */
function renderLive() {
    let body = document.querySelector("#liveTable tbody");
    body.innerHTML = "";

    let sorted = Object.values(active)
        .map(e => ({ ...e, mins: (new Date() - e.exit) / 60000 }))
        .sort((a, b) => b.mins - a.mins);

    if (sorted.length === 0) {
        body.innerHTML = `<tr><td colspan="6" style="text-align:center;color:var(--text-muted);padding:24px;">No employees currently outside.</td></tr>`;
        return;
    }

    sorted.slice(0, 100).forEach(e => {
        let st = getStatus(e.exit, e.mins);
        body.innerHTML += `
        <tr class="${st.toLowerCase()}"
            onclick="openProfile('${e.name}', '${e.id}', ${e.mins})">
            <td>${e.name}</td>
            <td>${e.id}</td>
            <td>${e.outDoor || "—"}</td>
            <td>${e.exit.toLocaleString()}</td>
            <td>${formatDuration(e.mins)}</td>
            <td><span class="badge badge-${st.toLowerCase().replace('_', '-')}">${st}</span></td>
        </tr>`;
    });
}

/* =====================================================
   HISTORY PAGE
   ===================================================== */
function showHistory() {
    setActiveNav("navHistory");
    document.getElementById("dashboard").classList.add("hidden");
    document.getElementById("history").classList.remove("hidden");
    document.getElementById("violators").classList.add("hidden");
    document.getElementById("detailsPage").classList.add("hidden");

    filteredHistory = [...history];
    currentPage = 1;
    updateHistoryStats(filteredHistory);
    renderHistory();
}

function renderHistory() {
    let body = document.querySelector("#historyTable tbody");
    body.innerHTML = "";

    let start = (currentPage - 1) * rowsPerPage;
    let end   = start + rowsPerPage;

    if (filteredHistory.length === 0) {
        body.innerHTML = `<tr><td colspan="8" style="text-align:center;color:var(--text-muted);padding:24px;">No records match your filter.</td></tr>`;
        document.getElementById("pageInfo").innerText = "Page 0 / 0";
        return;
    }

    filteredHistory.slice(start, end).forEach(h => {
        body.innerHTML += `
        <tr class="${h.status.toLowerCase()}">
            <td>${h.name}</td>
            <td>${h.id}</td>
            <td>${h.outDoor || "—"}</td>
            <td>${h.inDoor  || "—"}</td>
            <td>${new Date(h.exit).toLocaleString()}</td>
            <td>${new Date(h.entry).toLocaleString()}</td>
            <td>${formatDuration(h.duration)}</td>
            <td><span class="badge badge-${h.status.toLowerCase().replace('_', '-')}">${h.status}</span></td>
        </tr>`;
    });

    document.getElementById("pageInfo").innerText =
        `Page ${currentPage} / ${Math.ceil(filteredHistory.length / rowsPerPage)}`;
}

function updateHistoryStats(data) {
    let total = data.length;
    let high  = data.filter(h => h.status === "HIGH").length;
    let avgDur = total > 0 ? data.reduce((s, h) => s + h.duration, 0) / total : 0;
    let maxDur = total > 0 ? Math.max(...data.map(h => h.duration)) : 0;

    document.getElementById("hStatTotal").innerText = total.toLocaleString();
    document.getElementById("hStatAvg").innerText   = total > 0 ? formatDuration(avgDur) : "—";
    document.getElementById("hStatMax").innerText   = total > 0 ? formatDuration(maxDur) : "—";
    document.getElementById("hStatHigh").innerText  = high;
}

/* =====================================================
   HISTORY SEARCH + DATE RANGE FILTER
   ===================================================== */
function applyHistoryFilter() {
    let search   = (document.getElementById("historySearch").value || "").toLowerCase().trim();
    let status   = document.getElementById("historyStatus").value;
    let dateFrom = document.getElementById("historyDateFrom").value;
    let dateTo   = document.getElementById("historyDateTo").value;

    filteredHistory = allHistory.filter(h => {
        // Text search
        let nameMatch = (h.name || "").toLowerCase().includes(search);
        let idMatch   = String(h.id || "").includes(search);
        if (search && !nameMatch && !idMatch) return false;

        // Status filter
        if (status !== "ALL" && h.status !== status) return false;

        // Date range
        let exitDate = new Date(h.exit);
        let yyyy = exitDate.getFullYear();
        let mm   = String(exitDate.getMonth() + 1).padStart(2, "0");
        let dd   = String(exitDate.getDate()).padStart(2, "0");
        let dateStr = `${yyyy}-${mm}-${dd}`;

        if (dateFrom && dateStr < dateFrom) return false;
        if (dateTo   && dateStr > dateTo)   return false;

        return true;
    });

    currentPage = 1;
    updateHistoryStats(filteredHistory);
    renderHistory();
}

function clearHistoryFilter() {
    document.getElementById("historySearch").value  = "";
    document.getElementById("historyStatus").value  = "ALL";
    document.getElementById("historyDateFrom").value = "";
    document.getElementById("historyDateTo").value   = "";
    filteredHistory = [...history];
    currentPage = 1;
    updateHistoryStats(filteredHistory);
    renderHistory();
}

/* =====================================================
   PAGINATION
   ===================================================== */
function nextPage() {
    if (currentPage * rowsPerPage < filteredHistory.length) {
        currentPage++;
        renderHistory();
    }
}

function prevPage() {
    if (currentPage > 1) {
        currentPage--;
        renderHistory();
    }
}

/* =====================================================
   TOP VIOLATORS (chart)
   ===================================================== */
function showViolators() {
    setActiveNav("navViolators");
    document.getElementById("dashboard").classList.add("hidden");
    document.getElementById("history").classList.add("hidden");
    document.getElementById("violators").classList.remove("hidden");
    document.getElementById("detailsPage").classList.add("hidden");

    drawChart();

    // Auto-refresh chart every 30 s
    if (chartRefreshInterval) clearInterval(chartRefreshInterval);
    chartRefreshInterval = setInterval(drawChart, 30000);
}

function drawChart() {
    let data = {};
    allHistory.forEach(h => {
        data[h.name] = (data[h.name] || 0) + h.duration;
    });

    let top = Object.entries(data)
        .sort((a, b) => b[1] - a[1])
        .slice(0, 10);

    if (chart) chart.destroy();

    let isDark = document.documentElement.getAttribute("data-theme") !== "light";
    let gridColor   = isDark ? "rgba(255,255,255,0.06)" : "rgba(0,0,0,0.06)";
    let labelColor  = isDark ? "#9ca3af" : "#64748b";

    chart = new Chart(document.getElementById("chart"), {
        type: "bar",
        data: {
            labels: top.map(x => x[0]),
            datasets: [{
                label: "Total Time Outside (hrs)",
                data: top.map(x => parseFloat((x[1] / 60).toFixed(2))),
                backgroundColor: top.map((_, i) =>
                    `hsla(${40 - i * 3}, 90%, 55%, 0.8)`),
                borderRadius: 6,
                borderSkipped: false
            }]
        },
        options: {
            responsive: true,
            plugins: {
                legend: { display: false },
                tooltip: {
                    callbacks: {
                        label: ctx => ` ${ctx.parsed.y} hrs (${formatDuration(ctx.parsed.y * 60)})`
                    }
                }
            },
            scales: {
                x: {
                    ticks: { color: labelColor, font: { size: 11 } },
                    grid:  { color: gridColor }
                },
                y: {
                    ticks: { color: labelColor },
                    grid:  { color: gridColor },
                    title: { display: true, text: "Hours Outside", color: labelColor }
                }
            },
            animation: { duration: 600, easing: "easeOutQuart" }
        }
    });
}

/* Export chart as PNG */
function exportChart() {
    if (!chart) return;
    let link = document.createElement("a");
    link.href = chart.toBase64Image();
    link.download = `top_violators_${new Date().toISOString().split("T")[0]}.png`;
    link.click();
}

/* =====================================================
   OPEN DETAILS PAGE
   ===================================================== */
function openPage(type) {
    setActiveNav(null);
    document.getElementById("dashboard").classList.add("hidden");
    document.getElementById("detailsPage").classList.remove("hidden");

    let titles = {
        total:   "All Employees",
        outside: "Currently Outside",
        high:    "High Risk",
        home:    "Home Exits",
        shift:   "Shift End Alerts"
    };
    document.getElementById("pageTitle").innerText = titles[type] || "";

    let data = [];
    if (type === "total")   data = history;
    if (type === "outside") data = Object.values(active);
    if (type === "high")    data = history.filter(x => x.duration > THRESH_HIGH);
    if (type === "home") {
        // Employees still outside who exited after office hours
        let activeHome = Object.values(active).filter(x => x.homeExit);
        // Employees who already returned but exited after office hours
        let historyHome = history.filter(h => new Date(h.exit).getHours() >= THRESH_HOME_HOUR);
        data = [...activeHome, ...historyHome];
    }
    if (type === "shift") {
        data = Object.values(active).filter(x => {
            let mins = (new Date() - x.exit) / 60000;
            return getStatus(x.exit, mins) === "SHIFT_END";
        });
    }

    let map = {};
    data.forEach(emp => {
        let mins = emp.duration
            ? emp.duration
            : emp.exit ? (new Date() - emp.exit) / 60000 : 0;

        if (!map[emp.id]) {
            map[emp.id] = { name: emp.name || "—", id: emp.id, duration: 0, outDoor: emp.outDoor || "—" };
        } else {
            map[emp.id].outDoor = emp.outDoor || map[emp.id].outDoor;
        }
        map[emp.id].duration += mins;
    });

    currentDetailsData = Object.values(map);
    loadLimit = 200;
    renderDetails(currentDetailsData);
}

/* =====================================================
   DETAILS TABLE
   ===================================================== */
function renderDetails(data) {
    let body = document.querySelector("#detailsTable tbody");
    body.innerHTML = "";

    let totalDur = 0;
    let maxDur   = 0;
    let count    = data.length;

    data.slice(0, loadLimit).forEach(emp => {
        let st = getStatus(new Date(), emp.duration);
        body.innerHTML += `
        <tr class="${st.toLowerCase()}"
            onclick="openProfile('${emp.name}', '${emp.id}', ${emp.duration})">
            <td>${emp.name}</td>
            <td>${emp.id}</td>
            <td>${emp.outDoor || "—"}</td>
            <td>${formatDuration(emp.duration)}</td>
            <td><span class="badge badge-${st.toLowerCase().replace('_', '-')}">${st}</span></td>
        </tr>`;
    });

    data.forEach(emp => {
        totalDur += emp.duration;
        if (emp.duration > maxDur) maxDur = emp.duration;
    });

    let avgDur = count > 0 ? totalDur / count : 0;
    document.getElementById("summaryTotal").innerText = count;
    document.getElementById("summaryAvg").innerText   = formatDuration(avgDur);
    document.getElementById("summaryMax").innerText   = formatDuration(maxDur);
}

/* =====================================================
   SEARCH & SORT (details page)
   ===================================================== */
function applySearchFilter() {
    let search = document.getElementById("searchInput").value.toLowerCase().trim();
    let status = document.getElementById("statusFilter").value;

    let filtered = currentDetailsData.filter(emp => {
        let name = (emp.name || "").toLowerCase();
        let id   = String(emp.id || "");
        let st   = risk(emp.duration);
        return (name.includes(search) || id.includes(search)) &&
               (status === "ALL" || st === status);
    });

    renderDetails(filtered);
}

function sortByDuration() {
    currentDetailsData.sort((a, b) => b.duration - a.duration);
    renderDetails(currentDetailsData);
}

/* =====================================================
   NAVIGATION HELPERS
   ===================================================== */
function setActiveNav(id) {
    ["navDashboard", "navHistory", "navViolators"].forEach(n => {
        document.getElementById(n).classList.remove("active-nav");
    });
    if (id) document.getElementById(id).classList.add("active-nav");
}

function showDashboard() {
    setActiveNav("navDashboard");
    if (chartRefreshInterval) { clearInterval(chartRefreshInterval); chartRefreshInterval = null; }
    document.getElementById("dashboard").classList.remove("hidden");
    document.getElementById("history").classList.add("hidden");
    document.getElementById("violators").classList.add("hidden");
    document.getElementById("detailsPage").classList.add("hidden");
}

function goBack() {
    setActiveNav("navDashboard");
    if (chartRefreshInterval) { clearInterval(chartRefreshInterval); chartRefreshInterval = null; }
    document.getElementById("detailsPage").classList.add("hidden");
    document.getElementById("dashboard").classList.remove("hidden");
    document.getElementById("history").classList.add("hidden");
    document.getElementById("violators").classList.add("hidden");
}

/* =====================================================
   PROFILE MODAL
   ===================================================== */
function openProfile(name, id, duration) {
    document.getElementById("profileModal").classList.remove("hidden");
    document.getElementById("pName").innerText     = name;
    document.getElementById("pId").innerText       = id;
    document.getElementById("pDuration").innerText = formatDuration(duration);
    document.getElementById("pStatus").innerText   = risk(duration);
}

function closeProfile() {
    document.getElementById("profileModal").classList.add("hidden");
}

/* =====================================================
   SETTINGS MODAL
   ===================================================== */
function openSettings() {
    document.getElementById("thresholdLow").value      = THRESH_LOW;
    document.getElementById("thresholdHigh").value     = THRESH_HIGH;
    document.getElementById("thresholdHomeHour").value = THRESH_HOME_HOUR;
    document.getElementById("thresholdShiftEnd").value = THRESH_SHIFT_END;
    document.getElementById("settingsModal").classList.remove("hidden");
}

function closeSettings() {
    document.getElementById("settingsModal").classList.add("hidden");
}

function applySettings() {
    let low  = parseInt(document.getElementById("thresholdLow").value, 10);
    let high = parseInt(document.getElementById("thresholdHigh").value, 10);
    let hour = parseInt(document.getElementById("thresholdHomeHour").value, 10);
    let shift = parseInt(document.getElementById("thresholdShiftEnd").value, 10);

    if (isNaN(low) || isNaN(high) || isNaN(hour) || isNaN(shift)) {
        alert("Please enter valid numeric values."); return;
    }
    if (low >= high) {
        alert("LOW threshold must be less than HIGH threshold."); return;
    }

    THRESH_LOW       = low;
    THRESH_HIGH      = high;
    THRESH_HOME_HOUR = hour;
    THRESH_SHIFT_END = shift;

    // Re-classify history with new thresholds
    allHistory.forEach(h => { h.status = risk(h.duration); });
    history         = [...allHistory];
    filteredHistory = [...allHistory];

    closeSettings();
    update();
}

/* =====================================================
   DARK / LIGHT MODE TOGGLE
   ===================================================== */
function toggleTheme() {
    let html  = document.documentElement;
    let theme = html.getAttribute("data-theme") === "dark" ? "light" : "dark";
    html.setAttribute("data-theme", theme);
    localStorage.setItem("secDashTheme", theme);
    updateThemeBtn(theme);
    // Redraw chart to match theme
    if (chart) drawChart();
}

function updateThemeBtn(theme) {
    let btn  = document.getElementById("themeToggle");
    let icon = document.getElementById("themeIcon");
    if (!btn) return;
    if (theme === "dark") {
        icon.textContent = "🌙";
        btn.title = "Switch to Light Mode";
        btn.childNodes[1].textContent = " Dark Mode";
    } else {
        icon.textContent = "☀️";
        btn.title = "Switch to Dark Mode";
        btn.childNodes[1].textContent = " Light Mode";
    }
}

/* =====================================================
   DATE FILTER (dashboard)
   ===================================================== */
function applyFilter() {
    let dateVal = document.getElementById("dateFilter").value;
    if (!dateVal) {
        history = [...allHistory];
    } else {
        history = allHistory.filter(h => {
            let d    = new Date(h.exit);
            let yyyy = d.getFullYear();
            let mm   = String(d.getMonth() + 1).padStart(2, "0");
            let dd   = String(d.getDate()).padStart(2, "0");
            return `${yyyy}-${mm}-${dd}` === dateVal;
        });
    }
    filteredHistory = [...history];
    currentPage = 1;
    update();
}

function resetFilter() {
    document.getElementById("dateFilter").value = "";
    history         = [...allHistory];
    filteredHistory = [...allHistory];
    currentPage = 1;
    update();
}

/* =====================================================
   CSV DOWNLOAD (dashboard / history)
   ===================================================== */
function download() {
    downloadData(history, "security_analytics_report");
}

function downloadHistory() {
    downloadData(filteredHistory, "history_records");
}

function downloadData(data, filename) {
    if (!data || data.length === 0) {
        alert("No records to export."); return;
    }
    let csv = "Name,Employee ID,Exit Door,Entry Door,Exit Time,Entry Time,Duration (Mins),Status\r\n";
    data.forEach(h => {
        csv += `"${h.name}","${h.id}","${h.outDoor || "—"}","${h.inDoor || "—"}","${new Date(h.exit).toLocaleString()}","${new Date(h.entry).toLocaleString()}",${h.duration.toFixed(1)},"${h.status}"\r\n`;
    });
    triggerDownload(csv, `${filename}_${new Date().toISOString().split("T")[0]}.csv`, "text/csv;charset=utf-8;");
}

function triggerDownload(content, filename, type) {
    let blob = new Blob([content], { type });
    let url  = URL.createObjectURL(blob);
    let link = document.createElement("a");
    link.href = url;
    link.setAttribute("download", filename);
    link.style.display = "none";
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
}

/* =====================================================
   CHATBOT – RESPONSE ENGINE
   ===================================================== */
function getBotResponse(msg) {
    // Help
    if (msg.includes("help") || msg.includes("command") || msg.includes("what can you do")) {
        return `
            <strong>I can help you monitor security:</strong>
            <ul class="chat-list">
                <li><strong>Stats:</strong> Try <span class="chat-highlight">"how many outside"</span> or <span class="chat-highlight">"total employees"</span>.</li>
                <li><strong>List:</strong> Try <span class="chat-highlight">"who is outside"</span> or <span class="chat-highlight">"who is high risk"</span>.</li>
                <li><strong>Doors:</strong> Try <span class="chat-highlight">"most active door"</span>.</li>
                <li><strong>Violator:</strong> Try <span class="chat-highlight">"top violator"</span>.</li>
                <li><strong>Search:</strong> Try <span class="chat-highlight">"where is [Name]"</span>.</li>
                <li><strong>Summary:</strong> Try <span class="chat-highlight">"summary"</span>.</li>
                <li><strong>Navigate:</strong> Try <span class="chat-highlight">"history"</span>, <span class="chat-highlight">"dashboard"</span>, or <span class="chat-highlight">"chart"</span>.</li>
                <li><strong>Actions:</strong> Try <span class="chat-highlight">"download report"</span> or <span class="chat-highlight">"clear"</span>.</li>
            </ul>
        `;
    }

    if (msg === "clear") return "CLEAR_CHAT";

    if (msg.includes("download") || msg.includes("export") || msg.includes("report")) {
        setTimeout(() => download(), 500);
        return "📥 Generating and downloading the security analytics report...";
    }

    if (msg.includes("door") || msg.includes("busy") || msg.includes("most active")) {
        let doors = {};
        logs.forEach(l => { if (l.door) doors[l.door] = (doors[l.door] || 0) + 1; });
        let entries = Object.entries(doors);
        if (!entries.length) return "🚪 No door activity found.";
        entries.sort((a, b) => b[1] - a[1]);
        let rows = entries.slice(0, 3).map(([n, c]) =>
            `<tr><td>${n}</td><td><span class="chat-highlight">${c}</span> passes</td></tr>`
        ).join("");
        return `🚪 Most active: <span class="chat-highlight">${entries[0][0]}</span> (${entries[0][1]} events).<br>
            <table class="chat-table"><thead><tr><th>Door</th><th>Events</th></tr></thead><tbody>${rows}</tbody></table>`;
    }

    if (msg.includes("worst") || msg.includes("longest") || msg.includes("top violator")) {
        let maxH = allHistory.reduce((best, h) => h.duration > (best?.duration || 0) ? h : best, null);
        let maxA = null, maxAMins = 0;
        Object.values(active).forEach(e => {
            let m = (new Date() - e.exit) / 60000;
            if (m > maxAMins) { maxAMins = m; maxA = e; }
        });
        if (!maxH && !maxA) return "❌ No violator data found.";
        if (maxAMins > (maxH?.duration || 0)) {
            openProfile(maxA.name, maxA.id, maxAMins);
            return `👑 <span class="chat-highlight">${maxA.name}</span> is the top violator — currently outside for <strong>${formatDuration(maxAMins)}</strong>.`;
        }
        openProfile(maxH.name, maxH.id, maxH.duration);
        return `👑 <span class="chat-highlight">${maxH.name}</span> has the worst record: <strong>${formatDuration(maxH.duration)}</strong>.`;
    }

    if (msg.includes("where") || msg.includes("status") || msg.includes("find") || msg.includes("show") || msg.includes("profile")) {
        let sn = msg.replace(/where is|status of|status|find|show|profile of|profile|is/g, "").trim();
        if (!sn) return "❓ Please specify an employee name.";

        let ea = Object.values(active).find(e => e.name && e.name.toLowerCase().includes(sn));
        if (ea) {
            let m = (new Date() - ea.exit) / 60000;
            let st = getStatus(ea.exit, m);
            openProfile(ea.name, ea.id, m);
            return `👤 <span class="chat-highlight">${ea.name}</span> is <strong>currently OUT</strong>.<br>
                🚪 Exit Door: ${ea.outDoor || "—"}<br>
                ⏱ Duration: ${formatDuration(m)}<br>
                🚨 Risk: <span class="badge badge-${st.toLowerCase().replace('_','-')}">${st}</span>`;
        }

        let eh = allHistory.filter(h => h.name && h.name.toLowerCase().includes(sn))
            .sort((a, b) => b.entry - a.entry)[0];
        if (eh) {
            openProfile(eh.name, eh.id, eh.duration);
            return `👤 <span class="chat-highlight">${eh.name}</span> is <strong>currently INSIDE</strong>.<br>
                🚪 Last Exit: ${eh.outDoor || "—"} | Entry: ${eh.inDoor || "—"}<br>
                ⏱ Last Out: ${formatDuration(eh.duration)}<br>
                🚨 Risk: <span class="badge badge-${eh.status.toLowerCase().replace('_','-')}">${eh.status}</span>`;
        }

        let el = logs.find(l => l.name && l.name.toLowerCase().includes(sn));
        if (el) return `👤 <span class="chat-highlight">${el.name}</span> is in the system but has no active exit.`;
        return `❌ Employee matching "<em>${sn}</em>" not found.`;
    }

    if (msg.includes("outside") || msg.includes("currently out")) {
        let count = Object.keys(active).length;
        if (msg.includes("who") || msg.includes("list")) {
            openPage("outside");
            if (!count) return "👥 No employees are currently outside.";
            let list = Object.values(active).slice(0, 5).map(e => {
                let m = (new Date() - e.exit) / 60000;
                return `<li><span class="chat-highlight">${e.name}</span> (${formatDuration(m)})</li>`;
            }).join("");
            if (count > 5) list += `<li>...and ${count - 5} more</li>`;
            return `👥 <strong>${count}</strong> employees outside:<ul class="chat-list">${list}</ul>`;
        }
        openPage("outside");
        return `👥 <strong>${count}</strong> employees currently outside.`;
    }

    if (msg.includes("high") || msg.includes("risk") || msg.includes("violator")) {
        let highArr = allHistory.filter(x => x.status === "HIGH");
        let ahCount = Object.values(active).filter(x => {
            let m = (new Date() - x.exit) / 60000;
            return risk(m) === "HIGH";
        }).length;
        if (msg.includes("who") || msg.includes("list")) {
            openPage("high");
            return `🚨 <strong>${ahCount}</strong> active HIGH risk + <strong>${highArr.length}</strong> completed.`;
        }
        openPage("high");
        return `🚨 HIGH risk: <strong>${highArr.length}</strong> completed, <strong>${ahCount}</strong> active.`;
    }

    if (msg.includes("home")) {
        let count = Object.values(active).filter(x => x.homeExit).length;
        openPage("home");
        return `🏠 <strong>${count}</strong> home exits.`;
    }

    if (msg.includes("shift")) {
        let count = Object.values(active).filter(x => (new Date() - x.exit) / 60000 > THRESH_SHIFT_END).length;
        openPage("shift");
        return `⚠️ <strong>${count}</strong> shift-end alerts.`;
    }

    if (msg.includes("total") || msg.includes("how many employee")) {
        let total = new Set(logs.map(x => x.id)).size;
        return `👥 Total unique employees: <strong>${total}</strong>.`;
    }

    if (msg.includes("history") || msg.includes("log") || msg.includes("records")) {
        showHistory();
        return "📜 Opening <strong>History</strong> page...";
    }

    if (msg.includes("dashboard") || msg.includes("main") || msg.includes("overview")) {
        showDashboard();
        return "📊 Switching to <strong>Dashboard</strong>...";
    }

    if (msg.includes("chart") || msg.includes("graph") || msg.includes("top 10")) {
        showViolators();
        return "📊 Opening <strong>Top Violators</strong> chart...";
    }

    if (msg.includes("summary") || msg.includes("stat") || msg.includes("brief")) {
        let totalEmp  = new Set(logs.map(x => x.id)).size;
        let outside   = Object.keys(active).length;
        let highCount = allHistory.filter(x => x.status === "HIGH").length;
        let homeCount = Object.values(active).filter(x => x.homeExit).length;
        let shiftCount = Object.values(active).filter(x => (new Date() - x.exit) / 60000 > THRESH_SHIFT_END).length;
        return `
            📋 <strong>Quick Security Summary</strong>
            <table class="chat-table"><tbody>
                <tr><td>👥 Total Employees</td><td><span class="chat-highlight">${totalEmp}</span></td></tr>
                <tr><td>🚶 Currently Outside</td><td><span class="chat-highlight">${outside}</span></td></tr>
                <tr><td>🚨 High Risk Records</td><td><span class="chat-highlight">${highCount}</span></td></tr>
                <tr><td>🏠 Home Exits</td><td><span class="chat-highlight">${homeCount}</span></td></tr>
                <tr><td>⚠️ Shift End Alerts</td><td><span class="chat-highlight">${shiftCount}</span></td></tr>
            </tbody></table>
        `;
    }

    return `
        🤖 I didn't quite get that.<br>
        <strong>Try asking:</strong>
        <ul class="chat-list">
            <li><em>"Who is outside?"</em></li>
            <li><em>"Where is [Name]?"</em></li>
            <li><em>"Which door is most active?"</em></li>
            <li><em>"Top violator"</em></li>
            <li><em>"Show me a summary"</em></li>
            <li><em>"Open history"</em></li>
            <li><em>"Download report"</em></li>
        </ul>
    `;
}

/* =====================================================
   CHAT HELPERS
   ===================================================== */
function toggleChat() {
    document.getElementById("chatbot").classList.toggle("hidden");
}

function sendMessage() {
    let input = document.getElementById("chatInput");
    let msg   = input.value.trim();
    if (!msg) return;
    appendChatMessage("user", msg);
    input.value = "";
    showTypingIndicator();
    setTimeout(() => {
        removeTypingIndicator();
        let reply = getBotResponse(msg.toLowerCase());
        if (reply === "CLEAR_CHAT") initChat();
        else appendChatMessage("bot", reply);
    }, 500);
}

function initChat() {
    document.getElementById("chatBox").innerHTML = "";
    appendChatMessage("bot",
        `👋 Hello! I'm your <strong>Security Assistant</strong>.<br>I monitor badge exits and security metrics in real-time. Ask me something or click a chip below!`);
    renderChips();
}

function renderChips() {
    let chipsBox = document.getElementById("chatChips");
    let chips = [
        { label: "👥 Who is outside?", query: "who is outside" },
        { label: "🚨 High Risk",        query: "who is high risk" },
        { label: "🚪 Active Door",      query: "most active door" },
        { label: "📋 Summary",          query: "summary" },
        { label: "📜 History",          query: "history" },
        { label: "📥 Report",           query: "download report" },
        { label: "❓ Help",             query: "help" }
    ];
    chipsBox.innerHTML = chips.map(c =>
        `<span class="chat-chip" onclick="onChipClick('${c.query}')">${c.label}</span>`
    ).join("");
}

function onChipClick(query) {
    document.getElementById("chatInput").value = query;
    sendMessage();
}

function appendChatMessage(sender, text) {
    let chatBox = document.getElementById("chatBox");
    let time    = new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
    chatBox.innerHTML += `
        <div class="chat-msg ${sender}">
            <div class="chat-bubble">${text}</div>
            <div class="chat-meta">${time}</div>
        </div>`;
    chatBox.scrollTop = chatBox.scrollHeight;
}

function showTypingIndicator() {
    let chatBox = document.getElementById("chatBox");
    let el = document.createElement("div");
    el.id = "chatTyping";
    el.className = "chat-msg bot";
    el.innerHTML = `<div class="typing-indicator"><span></span><span></span><span></span></div>`;
    chatBox.appendChild(el);
    chatBox.scrollTop = chatBox.scrollHeight;
}

function removeTypingIndicator() {
    let el = document.getElementById("chatTyping");
    if (el) el.remove();
}
