
// Supabase provides shared database storage across devices. Until credentials
// are configured, the app continues to use browser localStorage.

const STATE_KEY = "main";
const SUPABASE_CONFIG = window.SUPABASE_CONFIG || {};

let queues = { men: [], women: [] };
let onDuty = [];
let history = [];
let suspended = [];
let adminPhotos = {};
const AUTH_SESSION_KEY = "rgs-admin-session";
let adminSession = JSON.parse(
    localStorage.getItem(AUTH_SESSION_KEY) || "null"
);


async function loginAdmin() {
    const email = document.getElementById("authEmail").value.trim();
    const password = document.getElementById("authPassword").value;
    const message = document.getElementById("authMessage");

    message.textContent = "";

    if (!email || !password) {
        message.textContent = "Enter your email and password.";
        return;
    }

    try {
        const response = await fetch(
            `${SUPABASE_CONFIG.url}/auth/v1/token?grant_type=password`,
            {
                method: "POST",
                headers: {
                    apikey: SUPABASE_CONFIG.anonKey,
                    "Content-Type": "application/json"
                },
                body: JSON.stringify({ email, password })
            }
        );

        const result = await response.json();

        if (!response.ok) {
            throw new Error(result.msg || result.error_description || "Login failed.");
        }

        adminSession = {
            access_token: result.access_token,
            refresh_token: result.refresh_token,
            expires_at: result.expires_at,
            email: email
        };
        localStorage.setItem(AUTH_SESSION_KEY, JSON.stringify(adminSession));
        document.getElementById("authPassword").value = "";
        await unlockApplication();
    } catch (error) {
        message.textContent = error.message;
    }
}


async function logoutAdmin() {
    localStorage.removeItem(AUTH_SESSION_KEY);
    adminSession = null;
    location.reload();
}


function toggleNavigation() {
    const navigation = document.getElementById("appNavigation");
    const overlay = document.getElementById("navigationOverlay");
    const toggle = document.querySelector(".menu-toggle");
    const isOpen = navigation.classList.toggle("open");

    overlay.classList.toggle("open", isOpen);
    toggle.setAttribute("aria-expanded", String(isOpen));
    toggle.setAttribute(
        "aria-label",
        isOpen ? "Close navigation" : "Open navigation"
    );
}


function openTab(tabName) {
    const pages = document.querySelectorAll("[data-tab-page]");
    const tabs = document.querySelectorAll(".nav-tab");

    pages.forEach(page => {
        page.classList.toggle("active-tab", page.id === tabName);
    });

    tabs.forEach(tab => {
        tab.classList.toggle("active", tab.dataset.tab === tabName);
    });

    localStorage.setItem("rgs-active-tab", tabName);

    const navigation = document.getElementById("appNavigation");
    const overlay = document.getElementById("navigationOverlay");
    const toggle = document.querySelector(".menu-toggle");

    navigation.classList.remove("open");
    overlay.classList.remove("open");
    toggle.setAttribute("aria-expanded", "false");
    toggle.setAttribute("aria-label", "Open navigation");

    window.scrollTo({ top: 0, behavior: "smooth" });
}




async function refreshAdminSession() {
    if (!adminSession?.refresh_token) {
        throw new Error("No refresh session available.");
    }

    const response = await fetch(
        `${SUPABASE_CONFIG.url}/auth/v1/token?grant_type=refresh_token`,
        {
            method: "POST",
            headers: {
                apikey: SUPABASE_CONFIG.anonKey,
                "Content-Type": "application/json"
            },
            body: JSON.stringify({
                refresh_token: adminSession.refresh_token
            })
        }
    );

    const result = await response.json();

    if (!response.ok) {
        throw new Error(result.msg || result.error_description || "Session refresh failed.");
    }

    adminSession = {
        access_token: result.access_token,
        refresh_token: result.refresh_token,
        expires_at: result.expires_at,
        email: adminSession.email || null
    };
    localStorage.setItem(AUTH_SESSION_KEY, JSON.stringify(adminSession));
}


async function unlockApplication() {
    if (!adminSession?.access_token) return;

    if (
        adminSession.expires_at &&
        Date.now() >= adminSession.expires_at * 1000
    ) {
        try {
            await refreshAdminSession();
        } catch (error) {
            localStorage.removeItem(AUTH_SESSION_KEY);
            adminSession = null;
            document.getElementById("authMessage").textContent =
                "Your session expired. Sign in again.";
            return;
        }
    }

    const currentUser = document.getElementById("currentUser");
    if (currentUser) {
        currentUser.textContent = adminSession.email || "Signed in";
    }

    document.getElementById("authGate").classList.add("hidden");
    await initializeDatabase();
}


async function supabaseRequest(path, options = {}) {
    const accessToken = adminSession?.access_token;

    const response = await fetch(
        `${SUPABASE_CONFIG.url}/rest/v1/${path}`,
        {
            ...options,
            headers: {
                apikey: SUPABASE_CONFIG.anonKey,
                Authorization: `Bearer ${accessToken || SUPABASE_CONFIG.anonKey}`,
                "Content-Type": "application/json",
                ...(options.headers || {})
            }
        }
    );

    if (!response.ok) {
        const message = await response.text();
        throw new Error(`Supabase ${response.status}: ${message}`);
    }

    const text = await response.text();
    return text ? JSON.parse(text) : null;
}


function saveDataToLocalStorage() {
    localStorage.setItem("queues", JSON.stringify(queues));
    localStorage.setItem("onDuty", JSON.stringify(onDuty));
    localStorage.setItem("history", JSON.stringify(history));
    localStorage.setItem("suspended", JSON.stringify(suspended));
    localStorage.setItem("adminPhotos", JSON.stringify(adminPhotos));
}


async function saveData() {
    saveDataToLocalStorage();

    if (SUPABASE_CONFIG.url && SUPABASE_CONFIG.anonKey) {
        try {
            await supabaseRequest("app_state?on_conflict=key", {
                method: "POST",
                headers: {
                    Prefer: "resolution=merge-duplicates"
                },
                body: JSON.stringify([{
                    key: STATE_KEY,
                    data: { queues, onDuty, history, suspended, adminPhotos }
                }])
            });
        } catch (error) {
            console.error("Could not save shared database state:", error);
            alert("The shared database could not save this change.");
        }
    }
}


async function readSharedState() {
    if (!SUPABASE_CONFIG.url || !SUPABASE_CONFIG.anonKey) return null;

    const rows = await supabaseRequest(
        `app_state?select=data&key=eq.${encodeURIComponent(STATE_KEY)}`
    );

    return rows && rows.length > 0 ? rows[0].data : null;
}


async function initializeDatabase() {
    queues = JSON.parse(localStorage.getItem("queues")) || {
        men: [],
        women: []
    };
    onDuty = JSON.parse(localStorage.getItem("onDuty")) || [];
    history = JSON.parse(localStorage.getItem("history")) || [];
    suspended = JSON.parse(localStorage.getItem("suspended")) || [];
    adminPhotos = JSON.parse(localStorage.getItem("adminPhotos")) || {};

    if (SUPABASE_CONFIG.url && SUPABASE_CONFIG.anonKey && adminSession) {
        try {
            const sharedState = await readSharedState();

            if (sharedState) {
                queues = sharedState.queues || { men: [], women: [] };
                onDuty = sharedState.onDuty || [];
                history = sharedState.history || [];
                suspended = sharedState.suspended || [];
                adminPhotos = sharedState.adminPhotos || {};
                saveDataToLocalStorage();
                renderAdminAvatar();
            } else {
                await supabaseRequest("app_state?on_conflict=key", {
                    method: "POST",
                    headers: {
                        Prefer: "resolution=merge-duplicates"
                    },
                    body: JSON.stringify([{
                        key: STATE_KEY,
                        data: { queues, onDuty, history, suspended, adminPhotos }
                    }])
                });
            }
        } catch (error) {
            console.error("Could not connect to Supabase:", error);
            alert("Could not connect to the shared database. Using browser storage.");
        }

        setInterval(async () => {
            try {
                const sharedState = await readSharedState();

                if (!sharedState) return;

                queues = sharedState.queues || { men: [], women: [] };
                onDuty = sharedState.onDuty || [];
                history = sharedState.history || [];
                suspended = sharedState.suspended || [];
                adminPhotos = sharedState.adminPhotos || {};
                saveDataToLocalStorage();
                renderAdminAvatar();
                updateSystem();
            } catch (error) {
                console.error("Could not refresh shared database state:", error);
            }
        }, 15000);
    }

    updateSystem();
}


// Generate unique employee ID

function createId() {
    return Date.now().toString(36) +
        Math.random().toString(36).slice(2);
}


// Safely display text inside tables

function escapeHTML(value) {
    return String(value).replace(/[&<>"']/g, character => ({
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;",
        "'": "&#39;"
    })[character]);
}


function readImageFile(file) {
    return new Promise((resolve, reject) => {
        if (!file) {
            resolve("");
            return;
        }

        if (!file.type.startsWith("image/")) {
            reject(new Error("Please select an image file."));
            return;
        }

        if (file.size > 1024 * 1024) {
            reject(new Error("Photo must be 1 MB or smaller."));
            return;
        }

        const reader = new FileReader();
        reader.onload = () => resolve(reader.result);
        reader.onerror = () => reject(new Error("Could not read the photo."));
        reader.readAsDataURL(file);
    });
}


function renderAdminAvatar() {
    const avatar = document.getElementById("adminAvatar");
    if (!avatar) return;

    const email = adminSession?.email;
    avatar.src = (email && adminPhotos[email]) ||
        "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='48' height='48'%3E%3Crect width='48' height='48' rx='24' fill='%23e5e7eb'/%3E%3Ccircle cx='24' cy='19' r='8' fill='%2364748b'/%3E%3Cpath d='M10 44c2-9 8-13 14-13s12 4 14 13' fill='%2364748b'/%3E%3C/svg%3E";
}


async function uploadAdminPhoto(event) {
    try {
        const photo = await readImageFile(event.target.files[0]);
        if (!photo || !adminSession?.email) return;

        adminPhotos[adminSession.email] = photo;
        renderAdminAvatar();
        await saveData();
    } catch (error) {
        alert(error.message);
        event.target.value = "";
    }
}


// Register employee

async function addEmployee() {

    const name = document.getElementById("employeeName").value.trim();
    const gender = document.getElementById("employeeGender").value;

    if (name === "") {
        alert("Please enter the employee name.");
        return;
    }

    try {
        const photo = await readImageFile(
            document.getElementById("employeePhoto").files[0]
        );

        queues[gender].push({
            id: createId(),
            name: name,
            gender: gender,
            photo: photo
        });
    } catch (error) {
        alert(error.message);
        return;
    }

    document.getElementById("employeeName").value = "";
    document.getElementById("employeePhoto").value = "";

    updateSystem();
}


// Register multiple employees

function bulkAdd() {

    const names = document.getElementById("bulkNames").value;
    const gender = document.getElementById("bulkGender").value;

    names.split("\n").forEach(name => {

        name = name.trim();

        if (name !== "") {
            queues[gender].push({
                id: createId(),
                name: name,
                gender: gender
            });
        }

    });

    document.getElementById("bulkNames").value = "";

    updateSystem();
}


// Deploy employees based on queue position

function deployEmployees() {

    const gender = document.getElementById("deployGender").value;
    const count = Number(document.getElementById("deployCount").value);
    const truck = document.getElementById("truckNumber").value.trim();
    const customStartValue =
        document.getElementById("customStartTime").value;
    const customStartTime = customStartValue
        ? new Date(customStartValue).getTime()
        : null;

    if (!Number.isInteger(count) || count < 1) {
        alert("Enter a valid number of employees.");
        return;
    }

    if (count > queues[gender].length) {
        alert("Not enough available employees.");
        return;
    }

    if (customStartValue &&
        !Number.isFinite(customStartTime)) {
        alert("Enter a valid duty start time.");
        return;
    }

    const selectedEmployees = queues[gender].splice(0, count);
    const startTime = customStartTime || Date.now();

    selectedEmployees.forEach(employee => {

        onDuty.push({
            ...employee,
            truck: truck || "Unassigned",
            timeIn: startTime,
            expectedEnd: startTime + 9 * 3600000
        });

    });

    updateSystem();
}


// Complete employee duty

function completeDuty(id) {

    const index = onDuty.findIndex(employee => employee.id === id);

    if (index === -1) return;

    const employee = onDuty.splice(index, 1)[0];

    const timeOut = Date.now();
    const dutyDuration = timeOut - employee.timeIn;
    const standardDuration = 9 * 3600000;
    let undertimeReason = "";

    if (dutyDuration < standardDuration) {
        undertimeReason = prompt(
            `This duty is ${formatDuration(standardDuration - dutyDuration)} under 9 hours. Enter the reason for going home early:`
        );

        if (!undertimeReason || !undertimeReason.trim()) {
            onDuty.splice(index, 0, employee);
            alert("An undertime reason is required.");
            updateSystem();
            return;
        }

        undertimeReason = undertimeReason.trim();
    }

    history.unshift({
        ...employee,
        timeOut: timeOut,
        duration: dutyDuration,
        undertime:
            dutyDuration < standardDuration,
        undertimeReason: undertimeReason,
        undertimeBy:
            dutyDuration < standardDuration
                ? standardDuration - dutyDuration
                : 0
    });

    // Return employee to the bottom of the queue

    queues[employee.gender].push({
        id: employee.id,
        name: employee.name,
        gender: employee.gender,
        photo: employee.photo || ""
    });

    updateSystem();
}


// Remove available employee

function removeEmployee(gender, id) {

    if (!confirm("Remove this employee from the system?")) {
        return;
    }

    queues[gender] = queues[gender].filter(
        employee => employee.id !== id
    );

    updateSystem();
}


function fileIR(gender, id) {
    const employee = queues[gender].find(item => item.id === id);
    if (!employee) return;

    const reason = prompt(
        `Enter the IR violation for ${employee.name}:`
    );

    if (!reason || !reason.trim()) return;

    employee.irs = employee.irs || [];
    employee.irs.unshift({
        reason: reason.trim(),
        createdAt: Date.now()
    });

    updateSystem();
}


function suspendEmployee(gender, id) {
    const index = queues[gender].findIndex(employee => employee.id === id);
    if (index === -1) return;

    const employee = queues[gender].splice(index, 1)[0];
    const reason = prompt(
        `Enter the suspension reason for ${employee.name}:`
    );

    if (!reason || !reason.trim()) {
        queues[gender].splice(index, 0, employee);
        return;
    }

    employee.suspendedReason = reason.trim();
    employee.suspendedAt = Date.now();
    suspended.unshift(employee);
    updateSystem();
}


function reinstateEmployee(id) {
    const index = suspended.findIndex(employee => employee.id === id);
    if (index === -1) return;

    const employee = suspended.splice(index, 1)[0];
    employee.suspendedReason = "";
    employee.suspendedAt = null;
    queues[employee.gender].push(employee);
    updateSystem();
}


function renderSuspended() {
    const table = document.getElementById("suspendedTable");
    table.innerHTML = "";

    if (suspended.length === 0) {
        table.innerHTML = `
            <tr>
                <td colspan="5" class="empty">
                    No suspended employees
                </td>
            </tr>
        `;
        return;
    }

    suspended.forEach(employee => {
        table.innerHTML += `
            <tr>
                <td>
                    <div class="employee-cell">
                        ${employee.photo
                            ? `<img class="employee-avatar" src="${employee.photo}" alt="">`
                            : ""}
                        <span>
                            ${escapeHTML(employee.name)}
                            <button class="profile-button"
                                type="button"
                                onclick="openEmployeeProfile('${employee.id}')">
                                View History
                            </button>
                        </span>
                    </div>
                </td>
                <td>${employee.gender === "men" ? "Male" : "Female"}</td>
                <td>${escapeHTML(employee.suspendedReason)}</td>
                <td>${formatTime(employee.suspendedAt)}</td>
                <td>
                    <button class="success"
                        onclick="reinstateEmployee('${employee.id}')">
                        Reinstate
                    </button>
                </td>
            </tr>
        `;
    });
}


// Format date and time

function formatTime(timestamp) {

    if (!timestamp) return "Not specified";

    return new Date(timestamp).toLocaleString("en-PH");
}


let currentProfileId = null;


function findEmployeeById(id) {
    const sources = [
        ...queues.men,
        ...queues.women,
        ...onDuty,
        ...history,
        ...suspended
    ];

    return sources.find(employee => employee.id === id) || null;
}


function openEmployeeProfile(id, period = "all") {
    const employee = findEmployeeById(id);
    if (!employee) return;

    currentProfileId = id;
    const now = Date.now();
    const periodMs = {
        today: 24 * 3600000,
        week: 7 * 24 * 3600000,
        month: 30 * 24 * 3600000
    };

    const records = history.filter(record =>
        record.id === id &&
        (
            period === "all" ||
            record.timeOut &&
            record.timeOut >= now - periodMs[period]
        )
    );

    const totalDuration = records.reduce(
        (total, record) => total + (record.duration || 0),
        0
    );
    const undertimeCount = records.filter(record => record.undertime).length;
    const irCount = employee.irs ? employee.irs.length : 0;
    const suspendedRecord = suspended.find(record => record.id === id);

    const recordsMarkup = records.length
        ? records.map(record => `
            <div class="profile-record">
                <div>
                    <strong>${escapeHTML(record.truck || "Unassigned")}</strong>
                    <br><small>${formatTime(record.timeIn)}</small>
                </div>
                <div>
                    <strong>${formatDuration(record.duration || 0)}</strong>
                    <br><small>Duty duration</small>
                </div>
                <div>
                    ${record.undertime
                        ? `<strong class="danger-text">Undertime ${formatDuration(record.undertimeBy || 0)}</strong>
                           <br><small>${escapeHTML(record.undertimeReason || "")}</small>`
                        : `<strong>Completed 9h</strong>`}
                </div>
            </div>
        `).join("")
        : `<p class="empty">No deployment records for this period.</p>`;

    document.getElementById("profileContent").innerHTML = `
        <div class="profile-header">
            ${employee.photo
                ? `<img class="profile-avatar" src="${employee.photo}" alt="">`
                : `<div class="profile-avatar"></div>`}
            <div>
                <h2 id="profileName">${escapeHTML(employee.name)}</h2>
                <p>${employee.gender === "men" ? "Male" : "Female"}
                    ${suspendedRecord ? " - Suspended" : " - Active"}
                </p>
            </div>
        </div>

        <div class="profile-controls">
            <label for="profilePeriod">History period</label>
            <select id="profilePeriod"
                onchange="openEmployeeProfile('${id}', this.value)">
                <option value="all" ${period === "all" ? "selected" : ""}>All time</option>
                <option value="month" ${period === "month" ? "selected" : ""}>Last 30 days</option>
                <option value="week" ${period === "week" ? "selected" : ""}>Last 7 days</option>
                <option value="today" ${period === "today" ? "selected" : ""}>Today</option>
            </select>
        </div>

        <div class="profile-summary">
            <div class="profile-stat">
                <strong>${records.length}</strong>
                <span>Deployments</span>
            </div>
            <div class="profile-stat">
                <strong>${formatDuration(totalDuration)}</strong>
                <span>Total duty time</span>
            </div>
            <div class="profile-stat">
                <strong>${undertimeCount}</strong>
                <span>Undertime records</span>
            </div>
            <div class="profile-stat">
                <strong>${irCount}</strong>
                <span>IR violations</span>
            </div>
        </div>

        <h3>Deployment Details</h3>
        <div class="profile-records">${recordsMarkup}</div>
    `;

    const modal = document.getElementById("employeeProfileModal");
    modal.classList.add("open");
    modal.setAttribute("aria-hidden", "false");
}


function closeEmployeeProfile() {
    const modal = document.getElementById("employeeProfileModal");
    modal.classList.remove("open");
    modal.setAttribute("aria-hidden", "true");
    currentProfileId = null;
}


// Calculate duty duration

function formatDuration(milliseconds) {

    const totalMinutes = Math.max(
        0, Math.floor(milliseconds / 60000)
    );

    const hours = Math.floor(totalMinutes / 60);
    const minutes = totalMinutes % 60;

    return `${hours}h ${minutes}m`;
}


let draggedQueueIndex = null;
let draggedQueueGender = null;


function dragQueueStart(event) {
    const row = event.currentTarget;
    draggedQueueIndex = Number(row.dataset.index);
    draggedQueueGender = row.dataset.gender;
    row.classList.add("dragging");

    if (event.dataTransfer) {
        event.dataTransfer.effectAllowed = "move";
    }
}


function dragQueueOver(event) {
    event.preventDefault();

    if (event.dataTransfer) {
        event.dataTransfer.dropEffect = "move";
    }
}


function dropQueueRow(event) {
    event.preventDefault();

    const targetRow = event.currentTarget;
    const targetIndex = Number(targetRow.dataset.index);
    const targetGender = targetRow.dataset.gender;

    if (
        draggedQueueIndex === null ||
        draggedQueueGender !== targetGender ||
        draggedQueueIndex === targetIndex
    ) {
        return;
    }

    const [employee] =
        queues[targetGender].splice(draggedQueueIndex, 1);
    queues[targetGender].splice(targetIndex, 0, employee);

    draggedQueueIndex = null;
    draggedQueueGender = null;
    updateSystem();
}


function dragQueueEnd(event) {
    event.currentTarget.classList.remove("dragging");
    draggedQueueIndex = null;
    draggedQueueGender = null;
}


function startTouchQueue(event) {
    const row = event.currentTarget;
    draggedQueueIndex = Number(row.dataset.index);
    draggedQueueGender = row.dataset.gender;
    row.classList.add("dragging");
}


function moveTouchQueue(event) {
    if (draggedQueueIndex === null) return;

    const touch = event.touches[0];
    if (!touch) return;

    const target = document.elementFromPoint(touch.clientX, touch.clientY);
    const row = target?.closest(".draggable-row");

    document.querySelectorAll(".drag-over")
        .forEach(item => item.classList.remove("drag-over"));

    if (row && row.dataset.gender === draggedQueueGender) {
        row.classList.add("drag-over");
    }

    event.preventDefault();
}


function endTouchQueue(event) {
    if (draggedQueueIndex === null) return;

    const touch = event.changedTouches[0];
    if (!touch) {
        draggedQueueIndex = null;
        draggedQueueGender = null;
        return;
    }

    const target = document.elementFromPoint(touch.clientX, touch.clientY);
    const row = target?.closest(".draggable-row");

    if (row && row.dataset.gender === draggedQueueGender) {
        const targetIndex = Number(row.dataset.index);

        if (targetIndex !== draggedQueueIndex) {
            const [employee] =
                queues[draggedQueueGender].splice(draggedQueueIndex, 1);
            queues[draggedQueueGender].splice(targetIndex, 0, employee);
            updateSystem();
        }
    }

    document.querySelectorAll(".dragging, .drag-over")
        .forEach(item => item.classList.remove("dragging", "drag-over"));
    draggedQueueIndex = null;
    draggedQueueGender = null;
}


// Display waiting queue

function renderQueue(gender, tableId) {

    const table = document.getElementById(tableId);

    table.innerHTML = "";

    if (queues[gender].length === 0) {

        table.innerHTML = `
            <tr>
                <td colspan="4" class="empty">
                    No available employees
                </td>
            </tr>
        `;

        return;
    }

    queues[gender].forEach((employee, index) => {

        table.innerHTML += `
            <tr class="${index === 0 ? "next-worker" : ""} draggable-row"
                draggable="true"
                data-gender="${gender}"
                data-index="${index}"
                ondragstart="dragQueueStart(event)"
                ondragover="dragQueueOver(event)"
                ondrop="dropQueueRow(event)"
                ondragend="dragQueueEnd(event)">

                <td>${index + 1}</td>

                <td>
                    <div class="employee-cell">
                        ${employee.photo
                            ? `<img class="employee-avatar" src="${employee.photo}" alt="">`
                            : ""}
                        <span>
                            ${escapeHTML(employee.name)}
                            <button class="profile-button"
                                type="button"
                                onclick="openEmployeeProfile('${employee.id}')">
                                View History
                            </button>
                        </span>
                    </div>
                </td>

                <td>
                    <span class="badge ${index === 0 ? "next" : "available"}">
                        ${index === 0 ? "NEXT" : "WAITING"}
                    </span>
                    ${employee.irs && employee.irs.length
                        ? `<span class="badge ir-badge">${employee.irs.length} IR</span>`
                        : ""}
                </td>

                <td>
                    <button class="secondary"
                        onclick="fileIR('${gender}', '${employee.id}')">
                        File IR
                    </button>
                    <button class="danger"
                        onclick="suspendEmployee('${gender}', '${employee.id}')">
                        Suspend
                    </button>
                    <button class="danger"
                        onclick="removeEmployee('${gender}', '${employee.id}')">
                        Remove
                    </button>
                </td>

            </tr>
        `;

    });

    table.querySelectorAll(".draggable-row").forEach(row => {
        row.addEventListener("touchstart", startTouchQueue, { passive: true });
        row.addEventListener("touchmove", moveTouchQueue, { passive: false });
        row.addEventListener("touchend", endTouchQueue);
    });

}


// Display employees currently on duty

function renderOnDuty() {

    const table = document.getElementById("onDutyTable");

    table.innerHTML = "";

    if (onDuty.length === 0) {

        table.innerHTML = `
            <tr>
                <td colspan="7" class="empty">
                    No employees currently on duty
                </td>
            </tr>
        `;

        return;
    }

    onDuty.forEach(employee => {

        const scheduled = employee.timeIn > Date.now();
        const elapsed = scheduled
            ? 0
            : Date.now() - employee.timeIn;

        table.innerHTML += `
            <tr>

                <td>
                    <div class="employee-cell">
                        ${employee.photo
                            ? `<img class="employee-avatar" src="${employee.photo}" alt="">`
                            : ""}
                        <span>
                            ${escapeHTML(employee.name)}
                            <button class="profile-button"
                                type="button"
                                onclick="openEmployeeProfile('${employee.id}')">
                                View History
                            </button>
                        </span>
                    </div>
                </td>

                <td>${employee.gender === "men" ? "Male" : "Female"}</td>

                <td>${escapeHTML(employee.truck)}</td>

                <td>${formatTime(employee.timeIn)}</td>

                <td>${formatTime(employee.expectedEnd)}</td>

                <td>
                    <span class="badge working">
                        ${scheduled
                            ? `Scheduled in ${formatDuration(employee.timeIn - Date.now())}`
                            : formatDuration(elapsed)}
                    </span>
                </td>

                <td>
                    <button class="success"
                        onclick="completeDuty('${employee.id}')">
                        Complete Duty
                    </button>
                </td>

            </tr>
        `;

    });

}


// Display deployment history

function renderHistory() {

    const table = document.getElementById("historyTable");

    table.innerHTML = "";

    if (history.length === 0) {

        table.innerHTML = `
            <tr>
                <td colspan="6" class="empty">
                    No deployment records
                </td>
            </tr>
        `;

        return;
    }

    history.forEach(employee => {

        table.innerHTML += `
            <tr>

                <td>
                    <div class="employee-cell">
                        ${employee.photo
                            ? `<img class="employee-avatar" src="${employee.photo}" alt="">`
                            : ""}
                        <span>
                            ${escapeHTML(employee.name)}
                            <button class="profile-button"
                                type="button"
                                onclick="openEmployeeProfile('${employee.id}')">
                                View History
                            </button>
                        </span>
                    </div>
                </td>

                <td>${escapeHTML(employee.truck)}</td>

                <td>${formatTime(employee.timeIn)}</td>

                <td>${formatTime(employee.timeOut)}</td>

                <td>${formatDuration(employee.duration)}</td>

                <td>
                    ${employee.undertime
                        ? `<span class="badge undertime">Undertime ${formatDuration(employee.undertimeBy)}</span>
                           <div class="undertime-reason">${escapeHTML(employee.undertimeReason)}</div>`
                        : `<span class="badge complete">Completed 9h</span>`}
                </td>

            </tr>
        `;

    });

}


// Update dashboard statistics

function updateDashboard() {

    document.getElementById("totalEmployees").textContent =
        queues.men.length +
        queues.women.length +
        onDuty.length +
        suspended.length;

    document.getElementById("availableMen").textContent =
        queues.men.length;

    document.getElementById("availableWomen").textContent =
        queues.women.length;

    document.getElementById("onDutyCount").textContent =
        onDuty.length;

    renderDashboardNames(
        "availableMenNames",
        queues.men
    );

    renderDashboardNames(
        "availableWomenNames",
        queues.women
    );

    renderDashboardNames(
        "onDutyNames",
        onDuty,
        true
    );
}


function renderDashboardNames(containerId, employees, showAssignment = false) {
    const container = document.getElementById(containerId);
    if (!container) return;

    if (!employees.length) {
        container.innerHTML =
            `<span class="dashboard-empty">No employees</span>`;
        return;
    }

    container.innerHTML = employees.map(employee => `
        <div class="dashboard-name">
            <span>
                ${escapeHTML(employee.name)}
                ${showAssignment
                    ? `<small> — ${escapeHTML(employee.truck || "Unassigned")}</small>`
                    : ""}
            </span>
            <button type="button"
                onclick="openEmployeeProfile('${employee.id}')">
                View
            </button>
        </div>
    `).join("");
}


// Export deployment history

function exportHistory() {

    function csvCell(value) {
        let text = String(value);

        if (/^[\s]*[=+\-@]/.test(text)) {
            text = "'" + text;
        }

        return '"' + text.replace(/"/g, '""') + '"';
    }

    const rows = [
        ["Employee", "Gender", "Assignment", "Time In",
         "Time Out", "Duration"]
    ];

    history.forEach(employee => {

        rows.push([
            employee.name,
            employee.gender === "men" ? "Male" : "Female",
            employee.truck,
            formatTime(employee.timeIn),
            formatTime(employee.timeOut),
            formatDuration(employee.duration)
        ]);

    });

    const csv = rows.map(
        row => row.map(csvCell).join(",")
    ).join("\r\n");

    const file = new Blob(
        ["\uFEFF", csv],
        { type: "text/csv;charset=utf-8;" }
    );

    const url = URL.createObjectURL(file);
    const link = document.createElement("a");

    link.href = url;
    link.download = "deployment-history.csv";

    document.body.appendChild(link);
    link.click();
    link.remove();

    setTimeout(() => URL.revokeObjectURL(url), 1000);
}


// Refresh the entire system

function updateSystem() {

    saveData();

    updateDashboard();

    renderQueue("men", "menQueue");

    renderQueue("women", "womenQueue");

    renderOnDuty();

    renderHistory();

    renderSuspended();
}


// Update elapsed duty time every second

setInterval(renderOnDuty, 1000);


// Initialize the system

openTab(localStorage.getItem("rgs-active-tab") || "dashboard");
unlockApplication();
