
// Supabase provides shared database storage across devices. Until credentials
// are configured, the app continues to use browser localStorage.

const STATE_KEY = "main";
const SUPABASE_CONFIG = window.SUPABASE_CONFIG || {};

let queues = { men: [], women: [] };
let onDuty = [];
let history = [];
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
            expires_at: result.expires_at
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


document.querySelectorAll(".app-navigation a").forEach(link => {
    link.addEventListener("click", () => {
        const navigation = document.getElementById("appNavigation");
        const overlay = document.getElementById("navigationOverlay");
        const toggle = document.querySelector(".menu-toggle");

        navigation.classList.remove("open");
        overlay.classList.remove("open");
        toggle.setAttribute("aria-expanded", "false");
        toggle.setAttribute("aria-label", "Open navigation");
    });
});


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
        expires_at: result.expires_at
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
                    data: { queues, onDuty, history }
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

    if (SUPABASE_CONFIG.url && SUPABASE_CONFIG.anonKey && adminSession) {
        try {
            const sharedState = await readSharedState();

            if (sharedState) {
                queues = sharedState.queues || { men: [], women: [] };
                onDuty = sharedState.onDuty || [];
                history = sharedState.history || [];
                saveDataToLocalStorage();
            } else {
                await supabaseRequest("app_state?on_conflict=key", {
                    method: "POST",
                    headers: {
                        Prefer: "resolution=merge-duplicates"
                    },
                    body: JSON.stringify([{
                        key: STATE_KEY,
                        data: { queues, onDuty, history }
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
                saveDataToLocalStorage();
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


// Register employee

function addEmployee() {

    const name = document.getElementById("employeeName").value.trim();
    const gender = document.getElementById("employeeGender").value;

    if (name === "") {
        alert("Please enter the employee name.");
        return;
    }

    queues[gender].push({
        id: createId(),
        name: name,
        gender: gender
    });

    document.getElementById("employeeName").value = "";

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
    const hours = Number(document.getElementById("dutyHours").value);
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

    if (!Number.isFinite(hours) || hours < 0) {
        alert("Enter valid duty hours.");
        return;
    }

    if (customStartValue &&
        (!Number.isFinite(customStartTime) ||
         customStartTime > Date.now())) {
        alert("Enter a valid duty start time that is not in the future.");
        return;
    }

    const selectedEmployees = queues[gender].splice(0, count);
    const startTime = customStartTime || Date.now();

    selectedEmployees.forEach(employee => {

        onDuty.push({
            ...employee,
            truck: truck || "Unassigned",
            timeIn: startTime,
            expectedEnd: hours > 0
                ? startTime + hours * 3600000
                : null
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

    history.unshift({
        ...employee,
        timeOut: timeOut,
        duration: timeOut - employee.timeIn
    });

    // Return employee to the bottom of the queue

    queues[employee.gender].push({
        id: employee.id,
        name: employee.name,
        gender: employee.gender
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


// Format date and time

function formatTime(timestamp) {

    if (!timestamp) return "Not specified";

    return new Date(timestamp).toLocaleString("en-PH");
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
            <tr class="${index === 0 ? "next-worker" : ""}">

                <td>${index + 1}</td>

                <td>${escapeHTML(employee.name)}</td>

                <td>
                    <span class="badge ${index === 0 ? "next" : "available"}">
                        ${index === 0 ? "NEXT" : "WAITING"}
                    </span>
                </td>

                <td>
                    <button class="danger"
                        onclick="removeEmployee('${gender}', '${employee.id}')">
                        Remove
                    </button>
                </td>

            </tr>
        `;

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

        const elapsed = Date.now() - employee.timeIn;

        table.innerHTML += `
            <tr>

                <td>${escapeHTML(employee.name)}</td>

                <td>${employee.gender === "men" ? "Male" : "Female"}</td>

                <td>${escapeHTML(employee.truck)}</td>

                <td>${formatTime(employee.timeIn)}</td>

                <td>${formatTime(employee.expectedEnd)}</td>

                <td>
                    <span class="badge working">
                        ${formatDuration(elapsed)}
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
                <td colspan="5" class="empty">
                    No deployment records
                </td>
            </tr>
        `;

        return;
    }

    history.forEach(employee => {

        table.innerHTML += `
            <tr>

                <td>${escapeHTML(employee.name)}</td>

                <td>${escapeHTML(employee.truck)}</td>

                <td>${formatTime(employee.timeIn)}</td>

                <td>${formatTime(employee.timeOut)}</td>

                <td>${formatDuration(employee.duration)}</td>

            </tr>
        `;

    });

}


// Update dashboard statistics

function updateDashboard() {

    document.getElementById("totalEmployees").textContent =
        queues.men.length +
        queues.women.length +
        onDuty.length;

    document.getElementById("availableMen").textContent =
        queues.men.length;

    document.getElementById("availableWomen").textContent =
        queues.women.length;

    document.getElementById("onDutyCount").textContent =
        onDuty.length;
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
}


// Update elapsed duty time every second

setInterval(renderOnDuty, 1000);


// Initialize the system

unlockApplication();
