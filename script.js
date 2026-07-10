// ✅ GLOBALS
let logs = [];
let active = {};
let history = [];
let allHistory = [];

let currentDetailsData = [];
let loadLimit = 200;

let currentPage = 1;
let rowsPerPage = 100;

let chart;


/* ✅ TIME FORMAT */
function formatDuration(mins){
    let h = Math.floor(mins / 60);
    let m = Math.floor(mins % 60);
    return h > 0 ? `${h}h ${m}m` : `${m}m`;
}

/* ✅ RISK */
function risk(m){
    if(m < 30) return "LOW";
    if(m <= 180) return "MEDIUM";
    return "HIGH";
}
function getStatus(exit, duration){

    let hour = exit.getHours();

    // ✅ HOME EXIT (after office hours + short duration)
    if(hour >= 18 && duration < 120){
        return "HOME";
    }

    // 🔴 SHIFT END (long absence)
    if(duration > 180){
        return "SHIFT_END";
    }

    // ⚠️ MEDIUM
    if(duration > 30){
        return "MEDIUM";
    }

    // ✅ NORMAL
    return "LOW";
}

/* ✅ HOME EXIT */
function isAfterOfficeHours(date){
    return date.getHours() >= 18;
}


/* ✅ LOAD CSV */
window.onload = () => {

    fetch("logFile.csv")
    .then(r => r.text())
    .then(csv => {

        Papa.parse(csv,{
            header:true,
            skipEmptyLines:true,

            complete:(res)=>{

                logs = res.data.map(row=>{

                    let dir = "";
                    if(row.Direction){
                        let d = row.Direction.toUpperCase();
                        if(d.includes("OUT")) dir="OUT";
                        else if(d.includes("IN")) dir="IN";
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

    });
};


/* ✅ PROCESS DATA */
function process(){

    active = {};
    allHistory = [];

    logs.sort((a,b)=>a.time - b.time);

    logs.forEach(r => {

        if(r.direction==="OUT"){
            active[r.id] = {
                name:r.name,
                id:r.id,
                exit:r.time,
                outDoor:r.door,
                homeExit:isAfterOfficeHours(r.time)
            };
        }

        if(r.direction==="IN" && active[r.id]){

            let mins = (r.time - active[r.id].exit)/60000;

          allHistory.push({
    name:r.name,
    id:r.id,
    outDoor:active[r.id].outDoor,
    inDoor:r.door,
    entry:r.time,
    exit:active[r.id].exit,
    duration:mins,
    status:risk(mins)   // ✅ FIXED
});
            delete active[r.id];
        }
    });

    history = [...allHistory];
    update();
}


/* ✅ DASHBOARD */
function update(){

    document.getElementById("total").innerText =
        new Set(logs.map(x=>x.id)).size;

    document.getElementById("outside").innerText =
        Object.keys(active).length;

    document.getElementById("high").innerText =
        history.filter(x=>x.status==="HIGH").length;

    document.getElementById("homeCount").innerText =
        Object.values(active).filter(x=>x.homeExit).length;

    document.getElementById("shiftEndCount").innerText =
        Object.values(active).filter(x=>{
            let mins=(new Date()-x.exit)/60000;
            return mins > 240;
        }).length;

    renderLive();
}


/* ✅ LIVE TABLE */
function renderLive(){

    let body = document.querySelector("#liveTable tbody");
    body.innerHTML = "";

    Object.values(active).slice(0,100).forEach(e=>{

        let mins = (new Date()-e.exit)/60000;
 
        let st = getStatus(e.exit, mins);

        body.innerHTML += `
        <tr class="${st.toLowerCase()}"
            onclick="openProfile('${e.name}', '${e.id}', ${mins})">

            <td>${e.name}</td>
            <td>${e.id}</td>
            <td>${e.outDoor}</td>
            <td>${e.exit.toLocaleString()}</td>
            <td>${formatDuration(mins)}</td>
            <td><span class="badge badge-${st.toLowerCase().replace('_', '-')}">${st}</span></td>

        </tr>`;
    });
}


/* ✅ HISTORY PAGE */
function showHistory(){

    document.getElementById("dashboard").classList.add("hidden");
    document.getElementById("history").classList.remove("hidden");
    document.getElementById("violators").classList.add("hidden");
    document.getElementById("detailsPage").classList.add("hidden");

    currentPage = 1;
    renderHistory();
}

function renderHistory(){

    let body = document.querySelector("#historyTable tbody");
    body.innerHTML = "";

    let start = (currentPage-1)*rowsPerPage;
    let end = start + rowsPerPage;

    history.slice(start,end).forEach(h=>{
        body.innerHTML += `
        <tr class="${h.status.toLowerCase()}">
            <td>${h.name}</td>
            <td>${h.id}</td>
            <td>${h.outDoor}</td>
            <td>${h.inDoor || "-"}</td>
            <td>${new Date(h.exit).toLocaleString()}</td>
            <td>${new Date(h.entry).toLocaleString()}</td>
            <td>${formatDuration(h.duration)}</td>
            <td><span class="badge badge-${h.status.toLowerCase().replace('_', '-')}">${h.status}</span></td>
        </tr>`;
    });

    document.getElementById("pageInfo").innerText =
        `Page ${currentPage} / ${Math.ceil(history.length / rowsPerPage)}`;
}


/* ✅ PAGINATION */
function nextPage(){
    if(currentPage * rowsPerPage < history.length){
        currentPage++;
        renderHistory();
    }
}
function prevPage(){
    if(currentPage > 1){
        currentPage--;
        renderHistory();
    }
}


/* ✅ TOP VIOLATORS */
function showViolators(){

    document.getElementById("dashboard").classList.add("hidden");
    document.getElementById("history").classList.add("hidden");
    document.getElementById("violators").classList.remove("hidden");
    document.getElementById("detailsPage").classList.add("hidden");

    drawChart();
}

function drawChart(){

    let data = {};

    allHistory.forEach(h=>{
        data[h.name] = (data[h.name] || 0) + h.duration;
    });

    let top = Object.entries(data)
        .sort((a,b)=>b[1]-a[1])
        .slice(0,10);

    if(chart) chart.destroy();

    chart = new Chart(document.getElementById("chart"),{
        type:"bar",
        data:{
            labels: top.map(x=>x[0]),
            datasets:[{data:top.map(x=>x[1]/60),backgroundColor:"#ffcc00"}]
        },
        options:{plugins:{legend:{display:false}}}
    });
}


/* ✅ OPEN DETAILS (FINAL FIX) */
function openPage(type){

    document.getElementById("dashboard").classList.add("hidden");
    document.getElementById("detailsPage").classList.remove("hidden");

    let data = [];

    if(type==="total") data = history;

    if(type==="outside") data = Object.values(active);

    if(type==="high"){
    data = history.filter(x=>x.duration > 180);
}

if(type==="home"){
    data = Object.values(active).filter(x=>{

        let mins = (new Date() - x.exit)/60000;

        let st = getStatus(x.exit, mins);

        return st === "HOME";   // ✅ only HOME data
    });

}
if(type==="shift"){
    data = Object.values(active).filter(x=>{

        let mins = (new Date() - x.exit)/60000;

        let st = getStatus(x.exit, mins);

        return st === "SHIFT_END";   // ✅ only SHIFT_END
    });
}


    // ✅ FIX: correct aggregation
    let map = {};

    data.forEach(emp=>{

        let mins = emp.duration
            ? emp.duration
            : emp.exit
                ? (new Date()-emp.exit)/60000
                : 0;

              if(!map[emp.id]){
    map[emp.id] = {
        name: emp.name || "-",
        id: emp.id,
        duration: 0,
        outDoor: emp.outDoor || "-"   // ✅ ADD THIS
    };
} else {
    // ✅ IMPORTANT: update door every time (latest door)
    map[emp.id].outDoor = emp.outDoor || map[emp.id].outDoor;
}


             map[emp.id].duration += mins;
    });

    currentDetailsData = Object.values(map);
    loadLimit = 200;

    renderDetails(currentDetailsData);
}


/* ✅ DETAILS TABLE */
function renderDetails(data){

    let body = document.querySelector("#detailsTable tbody");
    body.innerHTML = "";

    let totalDur = 0;
    let maxDur = 0;
    let count = data.length;

    data.slice(0, loadLimit).forEach(emp => {

        let st = getStatus(new Date(), emp.duration);

        body.innerHTML += `
        <tr class="${st.toLowerCase()}" 
            onclick="openProfile('${emp.name}', '${emp.id}', ${emp.duration})">

            <td>${emp.name}</td>
            <td>${emp.id}</td>

            <!-- ✅ FIXED: Door column -->
            <td>${emp.outDoor || "-"}</td>

            <!-- ✅ FIXED: Duration -->
            <td>${formatDuration(emp.duration)}</td>

            <!-- ✅ FIXED: Status -->
            <td><span class="badge badge-${st.toLowerCase().replace('_', '-')}">${st}</span></td>

        </tr>`;
    });

    data.forEach(emp => {
        totalDur += emp.duration;
        if (emp.duration > maxDur) {
            maxDur = emp.duration;
        }
    });
    let avgDur = count > 0 ? (totalDur / count) : 0;

    document.getElementById("summaryTotal").innerText = count;
    document.getElementById("summaryAvg").innerText = formatDuration(avgDur);
    document.getElementById("summaryMax").innerText = formatDuration(maxDur);
}


/* ✅ SEARCH (FINAL FIX) */
function applySearchFilter(){

    let search = document.getElementById("searchInput").value.toLowerCase().trim();
    let status = document.getElementById("statusFilter").value;

    let filtered = currentDetailsData.filter(emp => {

        let name = emp.name ? emp.name.toLowerCase() : "";
        let id = emp.id ? emp.id.toString() : "";

        let st = risk(emp.duration);

        return (
            name.includes(search) ||
            id.includes(search)
        ) &&
        (status === "ALL" || st === status);
    });

    renderDetails(filtered);
}


/* ✅ SORT */
function sortByDuration(){
    currentDetailsData.sort((a,b)=>b.duration-a.duration);
    renderDetails(currentDetailsData);
}


/* ✅ BACK */
function showDashboard(){

    document.getElementById("dashboard").classList.remove("hidden");

    document.getElementById("history").classList.add("hidden");
    document.getElementById("violators").classList.add("hidden");
    document.getElementById("detailsPage").classList.add("hidden");
}
function goBack(){

    document.getElementById("detailsPage").classList.add("hidden");

    document.getElementById("dashboard").classList.remove("hidden");

    document.getElementById("history").classList.add("hidden");
    document.getElementById("violators").classList.add("hidden");
}
/* ✅ OPEN PROFILE */
function openProfile(name,id,duration){

    document.getElementById("profileModal").classList.remove("hidden");

    document.getElementById("pName").innerText = name;
    document.getElementById("pId").innerText = id;
    document.getElementById("pDuration").innerText = formatDuration(duration);
    document.getElementById("pStatus").innerText = risk(duration);
}

/* ✅ CLOSE PROFILE */
function closeProfile(){
    document.getElementById("profileModal").classList.add("hidden");
}
function getBotResponse(msg) {
    // Help commands
    if (msg.includes("help") || msg.includes("command") || msg.includes("menu") || msg.includes("what can you do")) {
        return `
            <strong>I can help you monitor security:</strong>
            <ul class="chat-list">
                <li><strong>Stats:</strong> Try <span class="chat-highlight">"how many outside"</span> or <span class="chat-highlight">"total employees"</span>.</li>
                <li><strong>List:</strong> Try <span class="chat-highlight">"who is outside"</span> or <span class="chat-highlight">"who is high risk"</span>.</li>
                <li><strong>Doors:</strong> Try <span class="chat-highlight">"most active door"</span>.</li>
                <li><strong>Violator:</strong> Try <span class="chat-highlight">"top violator"</span>.</li>
                <li><strong>Search:</strong> Try <span class="chat-highlight">"where is [Name]"</span> or <span class="chat-highlight">"status Mandar"</span>.</li>
                <li><strong>Summary:</strong> Try <span class="chat-highlight">"summary"</span> for a full stats overview.</li>
                <li><strong>Navigate:</strong> Try <span class="chat-highlight">"history"</span>, <span class="chat-highlight">"dashboard"</span>, or <span class="chat-highlight">"chart"</span>.</li>
                <li><strong>Actions:</strong> Try <span class="chat-highlight">"download report"</span> or <span class="chat-highlight">"clear"</span>.</li>
            </ul>
        `;
    }

    // Clear chat
    if (msg === "clear") {
        return "CLEAR_CHAT";
    }

    // Download report
    if (msg.includes("download") || msg.includes("export") || msg.includes("report")) {
        setTimeout(() => download(), 500); // trigger after small delay
        return "📥 Generating and downloading the security analytics report...";
    }

    // Most active door
    if (msg.includes("door") || msg.includes("busy") || msg.includes("most active")) {
        let doors = {};
        logs.forEach(l => {
            if (l.door) {
                doors[l.door] = (doors[l.door] || 0) + 1;
            }
        });
        let doorEntries = Object.entries(doors);
        if (doorEntries.length === 0) {
            return "🚪 No door activity found in logs.";
        }
        doorEntries.sort((a, b) => b[1] - a[1]);
        let topDoor = doorEntries[0];
        let tableRows = doorEntries.slice(0, 3).map(([name, count]) => 
            `<tr><td>${name}</td><td><span class="chat-highlight">${count}</span> passes</td></tr>`
        ).join("");
        return `
            🚪 The most active door is <span class="chat-highlight">${topDoor[0]}</span> with <strong>${topDoor[1]}</strong> events.<br>
            <table class="chat-table">
                <thead>
                    <tr><th>Door</th><th>Events</th></tr>
                </thead>
                <tbody>
                    ${tableRows}
                </tbody>
            </table>
        `;
    }

    // Top / Worst Violator
    if (msg.includes("worst") || msg.includes("longest") || msg.includes("top violator")) {
        let maxActive = null;
        let maxActiveMins = 0;
        Object.values(active).forEach(e => {
            let mins = (new Date() - e.exit) / 60000;
            if (mins > maxActiveMins) {
                maxActiveMins = mins;
                maxActive = e;
            }
        });

        let maxHist = null;
        let maxHistMins = 0;
        allHistory.forEach(h => {
            if (h.duration > maxHistMins) {
                maxHistMins = h.duration;
                maxHist = h;
            }
        });

        if (!maxActive && !maxHist) {
            return "❌ No violator data found.";
        }

        let isCurrent = false;
        let violator = null;
        let mins = 0;
        if (maxActiveMins > maxHistMins) {
            violator = maxActive;
            mins = maxActiveMins;
            isCurrent = true;
        } else {
            violator = maxHist;
            mins = maxHistMins;
        }

        if (isCurrent) {
            openProfile(violator.name, violator.id, mins);
            return `👑 <span class="chat-highlight">${violator.name}</span> (ID: ${violator.id}) is the top violator. They are <strong>currently outside</strong> for <strong>${formatDuration(mins)}</strong> (since ${violator.exit.toLocaleTimeString()}).`;
        } else {
            openProfile(violator.name, violator.id, mins);
            return `👑 <span class="chat-highlight">${violator.name}</span> (ID: ${violator.id}) has the worst violation record with a completed stay outside of <strong>${formatDuration(mins)}</strong>.`;
        }
    }

    // Employee search / status
    if (msg.includes("where") || msg.includes("status") || msg.includes("find") || msg.includes("show") || msg.includes("profile")) {
        let searchName = msg
            .replace("where is", "")
            .replace("status of", "")
            .replace("status", "")
            .replace("find", "")
            .replace("show", "")
            .replace("profile of", "")
            .replace("profile", "")
            .replace("is", "")
            .trim();

        if (!searchName) {
            return "❓ Please specify the employee name. Example: <em>'where is Mandar'</em>";
        }

        // 1. Search in active
        let empActive = Object.values(active).find(e => e.name && e.name.toLowerCase().includes(searchName));
        if (empActive) {
            let mins = (new Date() - empActive.exit) / 60000;
            let st = getStatus(empActive.exit, mins);
            openProfile(empActive.name, empActive.id, mins);
            return `👤 <span class="chat-highlight">${empActive.name}</span> (ID: ${empActive.id}) is <strong>Currently OUT</strong>.<br>
                    🚪 Exit Door: ${empActive.outDoor || "-"}<br>
                    ⏱ Duration: ${formatDuration(mins)}<br>
                    🚨 Risk: <span class="badge badge-${st.toLowerCase().replace('_', '-')}">${st}</span>`;
        }

        // 2. Search in history (find latest record)
        let empHistory = allHistory
            .filter(h => h.name && h.name.toLowerCase().includes(searchName))
            .sort((a, b) => b.entry - a.entry)[0];

        if (empHistory) {
            openProfile(empHistory.name, empHistory.id, empHistory.duration);
            return `👤 <span class="chat-highlight">${empHistory.name}</span> (ID: ${empHistory.id}) is <strong>Currently INSIDE</strong>.<br>
                    🚪 Last Exit Door: ${empHistory.outDoor || "-"}<br>
                    🚪 Entry Door: ${empHistory.inDoor || "-"}<br>
                    ⏱ Last Out Duration: ${formatDuration(empHistory.duration)}<br>
                    🚨 Last Risk: <span class="badge badge-${empHistory.status.toLowerCase().replace('_', '-')}">${empHistory.status}</span>`;
        }

        // 3. Search general logs
        let empLog = logs.find(l => l.name && l.name.toLowerCase().includes(searchName));
        if (empLog) {
            return `👤 <span class="chat-highlight">${empLog.name}</span> (ID: ${empLog.id}) is in the system, but has no active exit record. They are likely inside.`;
        }

        return `❌ Employee matching "${searchName}" was not found.`;
    }

    // Outside count/list
    if (msg.includes("outside") || msg.includes("currently out")) {
        let count = Object.keys(active).length;
        if (msg.includes("who") || msg.includes("list") || msg.includes("show")) {
            openPage("outside");
            if (count === 0) return "👥 No employees are currently outside.";
            let list = Object.values(active).slice(0, 5).map(e => {
                let mins = (new Date() - e.exit) / 60000;
                return `<li><span class="chat-highlight">${e.name}</span> (${formatDuration(mins)})</li>`;
            }).join("");
            if (count > 5) {
                list += `<li>...and ${count - 5} more</li>`;
            }
            return `
                👥 There are <strong>${count}</strong> employees currently outside:<br>
                <ul class="chat-list">${list}</ul>
                <small>Opening details page...</small>
            `;
        }
        openPage("outside");
        return `👥 There are <strong>${count}</strong> employees currently outside. Opening details page...`;
    }

    // High risk count/list
    if (msg.includes("high") || msg.includes("risk") || msg.includes("violator")) {
        let highRiskArr = allHistory.filter(x => x.status === "HIGH");
        let activeHighCount = Object.values(active).filter(x => {
            let mins = (new Date() - x.exit) / 60000;
            return getStatus(x.exit, mins) === "HIGH";
        }).length;
        
        let count = highRiskArr.length;
        
        if (msg.includes("who") || msg.includes("list") || msg.includes("show")) {
            openPage("high");
            if (count === 0 && activeHighCount === 0) return "🚨 No high risk violations recorded.";
            
            let list = "";
            let added = 0;
            
            Object.values(active).forEach(e => {
                let mins = (new Date() - e.exit) / 60000;
                if (getStatus(e.exit, mins) === "HIGH" && added < 5) {
                    list += `<li>🔴 <span class="chat-highlight">${e.name}</span> (Active: ${formatDuration(mins)})</li>`;
                    added++;
                }
            });
            
            highRiskArr.slice(0, 5 - added).forEach(h => {
                if (added < 5) {
                    list += `<li><span class="chat-highlight">${h.name}</span> (${formatDuration(h.duration)})</li>`;
                    added++;
                }
            });
            
            return `
                🚨 We have <strong>${activeHighCount}</strong> active high risk exits and <strong>${count}</strong> completed high risk records:<br>
                <ul class="chat-list">${list}</ul>
                <small>Opening High Risk page...</small>
            `;
        }
        openPage("high");
        return `🚨 There are <strong>${count}</strong> completed high risk records and <strong>${activeHighCount}</strong> active. Opening details page...`;
    }

    // Home exits
    if (msg.includes("home")) {
        let count = Object.values(active).filter(x => x.homeExit).length;
        if (msg.includes("who") || msg.includes("list") || msg.includes("show")) {
            openPage("home");
            if (count === 0) return "🏠 No employees are in Home Exit status.";
            let list = Object.values(active).filter(x => x.homeExit).slice(0, 5).map(e => 
                `<li><span class="chat-highlight">${e.name}</span></li>`
            ).join("");
            return `
                🏠 There are <strong>${count}</strong> employees with Home Exits:<br>
                <ul class="chat-list">${list}</ul>
                <small>Opening Home Exits page...</small>
            `;
        }
        openPage("home");
        return `🏠 There are <strong>${count}</strong> home exits. Opening details page...`;
    }

    // Shift ends
    if (msg.includes("shift")) {
        let count = Object.values(active).filter(x => {
            let mins = (new Date() - x.exit) / 60000;
            return mins > 240;
        }).length;
        if (msg.includes("who") || msg.includes("list") || msg.includes("show")) {
            openPage("shift");
            if (count === 0) return "⚠ No shift end alerts active.";
            let list = Object.values(active).filter(x => {
                let mins = (new Date() - x.exit) / 60000;
                return mins > 240;
            }).slice(0, 5).map(e => {
                let mins = (new Date() - e.exit) / 60000;
                return `<li><span class="chat-highlight">${e.name}</span> (${formatDuration(mins)})</li>`;
            }).join("");
            return `
                ⚠ There are <strong>${count}</strong> shift end alert cases:<br>
                <ul class="chat-list">${list}</ul>
                <small>Opening Shift End page...</small>
            `;
        }
        openPage("shift");
        return `⚠ There are <strong>${count}</strong> shift end alerts. Opening details page...`;
    }

    // Total employees count
    if (msg.includes("total") || msg.includes("how many employee")) {
        let total = new Set(logs.map(x => x.id)).size;
        return `👥 The total number of unique registered employees is <strong>${total}</strong>.`;
    }

    // Navigate to History page
    if (msg.includes("history") || msg.includes("log") || msg.includes("records")) {
        showHistory();
        return "📜 Opening <strong>History</strong> page with all badge records...";
    }

    // Navigate to Dashboard
    if (msg.includes("dashboard") || msg.includes("main") || msg.includes("overview")) {
        showDashboard();
        return "📊 Switching to the <strong>Dashboard</strong> view...";
    }

    // Navigate to Top Violators / Chart
    if (msg.includes("chart") || msg.includes("graph") || msg.includes("top 10")) {
        showViolators();
        return "📊 Opening <strong>Top Violators</strong> chart...";
    }

    // Quick summary / stats
    if (msg.includes("summary") || msg.includes("stat") || msg.includes("brief")) {
        let totalEmp = new Set(logs.map(x => x.id)).size;
        let outsideCount = Object.keys(active).length;
        let highCount = allHistory.filter(x => x.status === "HIGH").length;
        let homeCount = Object.values(active).filter(x => x.homeExit).length;
        let shiftCount = Object.values(active).filter(x => {
            let mins = (new Date() - x.exit) / 60000;
            return mins > 240;
        }).length;

        return `
            📋 <strong>Quick Security Summary</strong>
            <table class="chat-table">
                <tbody>
                    <tr><td>👥 Total Employees</td><td><span class="chat-highlight">${totalEmp}</span></td></tr>
                    <tr><td>🚶 Currently Outside</td><td><span class="chat-highlight">${outsideCount}</span></td></tr>
                    <tr><td>🚨 High Risk Records</td><td><span class="chat-highlight">${highCount}</span></td></tr>
                    <tr><td>🏠 Home Exits</td><td><span class="chat-highlight">${homeCount}</span></td></tr>
                    <tr><td>⚠ Shift End Alerts</td><td><span class="chat-highlight">${shiftCount}</span></td></tr>
                </tbody>
            </table>
        `;
    }

    // Default response (with list of options)
    return `
        🤖 Sorry, I didn't quite get that.<br>
        <strong>Try asking:</strong>
        <ul class="chat-list">
            <li><em>"Who is outside?"</em></li>
            <li><em>"Where is Mandar?"</em></li>
            <li><em>"Which door is most active?"</em></li>
            <li><em>"Who is the top violator?"</em></li>
            <li><em>"Show me a summary"</em></li>
            <li><em>"Open history"</em></li>
            <li><em>"Download report"</em></li>
        </ul>
    `;
}

function toggleChat() {
    let chat = document.getElementById("chatbot");
    chat.classList.toggle("hidden");
}

function sendMessage() {
    let input = document.getElementById("chatInput");
    let msg = input.value.trim();
    if (!msg) return;

    appendChatMessage("user", msg);
    input.value = "";

    showTypingIndicator();

    setTimeout(() => {
        removeTypingIndicator();
        let reply = getBotResponse(msg.toLowerCase());

        if (reply === "CLEAR_CHAT") {
            initChat();
        } else {
            appendChatMessage("bot", reply);
        }
    }, 500);
}

// ✅ CHAT HELPER METHODS
function initChat() {
    let chatBox = document.getElementById("chatBox");
    chatBox.innerHTML = "";
    
    appendChatMessage("bot", `👋 Hello! I am your <strong>Security Assistant</strong>.<br>I monitor badge exits and security metrics in real-time. Ask me something or click below!`);
    renderChips();
}

function renderChips() {
    let chipsBox = document.getElementById("chatChips");
    let chips = [
        { label: "👥 Who is outside?", query: "who is outside" },
        { label: "🚨 High Risk", query: "who is high risk" },
        { label: "🚪 Active Door", query: "most active door" },
        { label: "📋 Summary", query: "summary" },
        { label: "📜 History", query: "history" },
        { label: "📥 Report", query: "download report" },
        { label: "❓ Help", query: "help" }
    ];
    
    chipsBox.innerHTML = chips.map(c => 
        `<span class="chat-chip" onclick="onChipClick('${c.query}')">${c.label}</span>`
    ).join("");
}

function onChipClick(query) {
    let input = document.getElementById("chatInput");
    input.value = query;
    sendMessage();
}

function appendChatMessage(sender, text) {
    let chatBox = document.getElementById("chatBox");
    let timeStr = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    let msgClass = sender === "user" ? "user" : "bot";
    
    chatBox.innerHTML += `
        <div class="chat-msg ${msgClass}">
            <div class="chat-bubble">
                ${text}
            </div>
            <div class="chat-meta">${timeStr}</div>
        </div>
    `;
    chatBox.scrollTop = chatBox.scrollHeight;
}

function showTypingIndicator() {
    let chatBox = document.getElementById("chatBox");
    let indicator = document.createElement("div");
    indicator.id = "chatTyping";
    indicator.className = "chat-msg bot";
    indicator.innerHTML = `
        <div class="typing-indicator">
            <span></span>
            <span></span>
            <span></span>
        </div>
    `;
    chatBox.appendChild(indicator);
    chatBox.scrollTop = chatBox.scrollHeight;
}

function removeTypingIndicator() {
    let indicator = document.getElementById("chatTyping");
    if (indicator) {
        indicator.remove();
    }
}

/* ✅ DATE FILTER */
function applyFilter(){
    let dateVal = document.getElementById("dateFilter").value;
    if(!dateVal){
        history = [...allHistory];
    } else {
        history = allHistory.filter(h => {
            let d = new Date(h.exit);
            let yyyy = d.getFullYear();
            let mm = String(d.getMonth() + 1).padStart(2, '0');
            let dd = String(d.getDate()).padStart(2, '0');
            return `${yyyy}-${mm}-${dd}` === dateVal;
        });
    }
    currentPage = 1;
    update();
}

/* ✅ CSV DOWNLOAD */
function download(){
    if (history.length === 0) {
        alert("No records to export.");
        return;
    }
    let csv = "Name,Employee ID,Exit Door,Entry Door,Exit Time,Entry Time,Duration (Mins),Status\r\n";
    history.forEach(h => {
        csv += `"${h.name}","${h.id}","${h.outDoor || "-"}","${h.inDoor || "-"}","${new Date(h.exit).toLocaleString()}","${new Date(h.entry).toLocaleString()}",${h.duration.toFixed(1)},"${h.status}"\r\n`;
    });

    let blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    let link = document.createElement("a");
    let url = URL.createObjectURL(blob);
    link.setAttribute("href", url);
    link.setAttribute("download", `security_analytics_report_${new Date().toISOString().split("T")[0]}.csv`);
    link.style.visibility = "hidden";
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
}
