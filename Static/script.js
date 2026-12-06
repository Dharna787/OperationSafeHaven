
const $ = id => document.getElementById(id);

let dashboardData = {};

async function api(url, options = {}) {
    const response = await fetch(url, {
        headers: { 'Content-Type': 'application/json' },
        ...options
    });

    const result = await response.json();

    if (!response.ok) {
        throw new Error(result.message || 'Request failed');
    }

    return result;
}

function showMessage(id, message, error = false) {
    const element = $(id);
    element.textContent = message;
    element.className = error ? 'message error' : 'message success';
}

function makeTable(id, records, columns, actions = false) {
    const container = $(id);

    if (!records.length) {
        container.innerHTML = '<p class="muted">No records found.</p>';
        return;
    }

    const table = document.createElement('table');
    const head = document.createElement('tr');

    columns.forEach(column => {
        const th = document.createElement('th');
        th.textContent = column.label;
        head.appendChild(th);
    });

    if (actions) {
        const th = document.createElement('th');
        th.textContent = 'ACTIONS';
        head.appendChild(th);
    }

    table.appendChild(head);

    records.forEach(record => {
        const row = document.createElement('tr');

        columns.forEach(column => {
            const td = document.createElement('td');
            td.textContent = record[column.key] ?? '';
            row.appendChild(td);
        });

        if (actions) {
            const td = document.createElement('td');
            actions(record, td);
            row.appendChild(td);
        }

        table.appendChild(row);
    });

    container.replaceChildren(table);
}

function addButton(parent, label, className, callback) {
    const button = document.createElement('button');
    button.textContent = label;
    button.className = className;
    button.addEventListener('click', callback);
    parent.appendChild(button);
}

async function loadDashboard() {
    try {
        dashboardData = await api('/api/dashboard');

        const d = dashboardData;

        $('resident-count').textContent = d.residents.length;
        $('room-count').textContent =
            d.rooms.filter(r => r.availability === 'Available').length;
        $('staff-count').textContent = d.staff.length;
        $('incident-count').textContent = d.incidents.length;

        makeTable('residents-list', d.residents, [
            {key:'resident_id',label:'ID'},
            {key:'name',label:'NAME'},
            {key:'age',label:'AGE'},
            {key:'gender',label:'GENDER'},
            {key:'status',label:'STATUS'}
        ], (r, td) => {
            addButton(td, 'EDIT', 'edit-btn', () => editResident(r));
            addButton(td, 'DELETE', 'delete-btn', () => deleteResident(r.resident_id));
        });

        makeTable('rooms-list', d.rooms, [
            {key:'room_number',label:'ROOM'},
            {key:'room_type',label:'TYPE'},
            {key:'capacity',label:'CAPACITY'},
            {key:'availability',label:'AVAILABILITY'}
        ]);

        makeTable('assignments-list', d.assignments, [
            {key:'assignment_id',label:'ID'},
            {key:'name',label:'RESIDENT'},
            {key:'room_number',label:'ROOM'},
            {key:'assigned_date',label:'DATE'}
        ]);

        makeTable('staff-list', d.staff, [
            {key:'staff_id',label:'ID'},
            {key:'name',label:'NAME'},
            {key:'department',label:'DEPARTMENT'},
            {key:'designation',label:'DESIGNATION'},
            {key:'contact',label:'CONTACT'}
        ], (r, td) => {
            addButton(td, 'DELETE', 'delete-btn', () => deleteStaff(r.staff_id));
        });

        makeTable('inventory-list', d.inventory, [
            {key:'resource_name',label:'RESOURCE'},
            {key:'category',label:'CATEGORY'},
            {key:'quantity',label:'QUANTITY'},
            {key:'unit',label:'UNIT'},
            {key:'last_updated',label:'LAST UPDATED'}
        ]);

        makeTable('medical-list', d.medical, [
            {key:'name',label:'RESIDENT'},
            {key:'diagnosis',label:'DIAGNOSIS'},
            {key:'treatment',label:'TREATMENT'},
            {key:'record_date',label:'DATE'}
        ]);

        makeTable('incidents-list', d.incidents, [
            {key:'incident_id',label:'ID'},
            {key:'incident_type',label:'TYPE'},
            {key:'description',label:'DESCRIPTION'},
            {key:'incident_date',label:'DATE'},
            {key:'status',label:'STATUS'}
        ], (r, td) => {
            addButton(td, 'RESOLVE', 'edit-btn', () => updateIncident(r.incident_id));
        });

        makeTable('schedules-list', d.schedules, [
            {key:'name',label:'STAFF MEMBER'},
            {key:'duty_date',label:'DATE'},
            {key:'shift',label:'SHIFT'}
        ]);

        $('dashboard-inventory').innerHTML = '';
        d.inventory.forEach(item => {
            const card = document.createElement('div');
            card.className = 'mini-card';
            card.textContent =
                `${item.resource_name}: ${item.quantity} ${item.unit}`;
            $('dashboard-inventory').appendChild(card);
        });

        fillSelect('assignment-resident', d.residents,
            'resident_id', 'name');
        fillSelect('medical-resident', d.residents,
            'resident_id', 'name');
        fillSelect('schedule-staff', d.staff,
            'staff_id', 'name');
        fillSelect('consume-resource', d.inventory,
            'resource_id', 'resource_name');

        fillSelect('assignment-room',
            d.rooms.filter(r => {
                const used = d.assignments.filter(a => a.room_id === r.room_id).length;
                return used < r.capacity;
            }),
            'room_id', 'room_number');

    } catch (error) {
        console.error(error);
        alert('Could not load dashboard: ' + error.message);
    }
}

function fillSelect(id, records, valueKey, labelKey) {
    const select = $(id);
    const first = select.options[0].outerHTML;
    select.innerHTML = first;

    records.forEach(record => {
        const option = document.createElement('option');
        option.value = record[valueKey];
        option.textContent = record[labelKey];
        select.appendChild(option);
    });
}


async function submitForm(formId, url, messageId) {
    try {
        const form = $(formId);

        const fieldNames = {
            'name': 'name',
            'age': 'age',
            'gender': 'gender',
            'staff-name': 'name',
            'staff-department': 'department',
            'staff-designation': 'designation',
            'staff-contact': 'contact',
            'resource-name': 'resource_name',
            'resource-category': 'category',
            'resource-unit': 'unit',
            'resource-quantity': 'quantity',
            'medical-resident': 'resident_id',
            'diagnosis': 'diagnosis',
            'treatment': 'treatment',
            'incident-type': 'incident_type',
            'incident-description': 'description',
            'incident-status': 'status',
            'schedule-staff': 'staff_id',
            'duty-date': 'duty_date',
            'duty-shift': 'shift'
        };

        const data = {};

        form.querySelectorAll('input, select').forEach(field => {
            data[fieldNames[field.id]] = field.value;
        });

        const result = await api(url, {
            method: 'POST',
            body: JSON.stringify(data)
        });

        showMessage(messageId, result.message || 'Saved successfully!');
        form.reset();
        await loadDashboard();

    } catch (error) {
        showMessage(messageId, error.message, true);
    }
}


        showMessage(messageId, 'Saved successfully!');
        form.reset();
        await loadDashboard();
        if (after) after();
    } catch (error) {
        showMessage(messageId, error.message, true);
    }
}

$('resident-form').addEventListener('submit', async e => {
    e.preventDefault();
    await submitForm('resident-form', '/api/residents',
        'resident-message');
});

async function editResident(resident) {
    const name = prompt('Resident name:', resident.name);
    if (name === null) return;
    const age = prompt('Age:', resident.age);
    if (age === null) return;
    const gender = prompt('Gender:', resident.gender);
    if (gender === null) return;

    try {
        await api(`/api/residents/${resident.resident_id}`, {
            method:'PUT',
            body:JSON.stringify({name, age, gender})
        });
        await loadDashboard();
    } catch (error) {
        alert(error.message);
    }
}

async function deleteResident(id) {
    if (!confirm('Delete this resident and their linked records?')) return;
    try {
        await api(`/api/residents/${id}`, {method:'DELETE'});
        await loadDashboard();
    } catch (error) {
        alert(error.message);
    }
}

$('assignment-form').addEventListener('submit', async e => {
    e.preventDefault();
    try {
        const result = await api('/api/assignments', {
            method:'POST',
            body:JSON.stringify({
                resident_id:$('assignment-resident').value,
                room_id:$('assignment-room').value
            })
        });
        showMessage('assignment-message', result.message);
        e.target.reset();
        await loadDashboard();
    } catch (error) {
        showMessage('assignment-message', error.message, true);
    }
});

$('staff-form').addEventListener('submit', async e => {
    e.preventDefault();
    await submitForm('staff-form', '/api/staff', 'staff-message');
});

async function deleteStaff(id) {
    if (!confirm('Delete this staff member and their duty schedules?')) return;
    try {
        await api(`/api/staff/${id}`, {method:'DELETE'});
        await loadDashboard();
    } catch (error) {
        alert(error.message);
    }
}

$('inventory-form').addEventListener('submit', async e => {
    e.preventDefault();
    await submitForm('inventory-form', '/api/inventory', 'inventory-message');
});

$('consume-form').addEventListener('submit', async e => {
    e.preventDefault();
    try {
        const result = await api('/api/inventory/consume', {
            method:'POST',
            body:JSON.stringify({
                resource_id:$('consume-resource').value,
                quantity:$('consume-quantity').value
            })
        });
        showMessage('inventory-message', result.message);
        e.target.reset();
        await loadDashboard();
    } catch (error) {
        showMessage('inventory-message', error.message, true);
    }
});

$('medical-form').addEventListener('submit', async e => {
    e.preventDefault();
    await submitForm('medical-form', '/api/medical', 'medical-message');
});

$('incident-form').addEventListener('submit', async e => {
    e.preventDefault();
    await submitForm('incident-form', '/api/incidents', 'incident-message');
});

async function updateIncident(id) {
    const status = prompt('Enter new status: Open, Under Review, or Resolved');
    if (!status) return;

    try {
        const result = await api(`/api/incidents/${id}`, {
            method:'PUT',
            body:JSON.stringify({status})
        });
        await loadDashboard();
        showMessage('incident-message', result.message);
    } catch (error) {
        alert(error.message);
    }
}

$('schedule-form').addEventListener('submit', async e => {
    e.preventDefault();
    await submitForm('schedule-form', '/api/schedules', 'schedule-message');
});

loadDashboard();
