'use strict';

const api = {
    async request(path, options = {}) {
        const response = await fetch(path, { credentials: 'same-origin', ...options });
        const body = await response.json().catch(() => ({ error: { message: 'Invalid server response' } }));
        if (!response.ok) throw new Error(body.error?.message || 'Request failed');
        return body;
    },
    json(path, method, value) {
        return this.request(path, {
            method,
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(value)
        });
    }
};

const login = document.getElementById('admin-login');
const shell = document.getElementById('admin-shell');
const loginForm = document.getElementById('admin-login-form');
const loginStatus = document.getElementById('admin-login-status');
const signOut = document.getElementById('admin-sign-out');

function element(tag, text, className = '') {
    const node = document.createElement(tag);
    node.textContent = text;
    if (className) node.className = className;
    return node;
}

function money(value) {
    return `R${Number(value || 0).toFixed(2)}`;
}

async function loadDashboard() {
    const data = await api.request('/api/admin/dashboard');
    const values = data.analytics;
    document.getElementById('admin-users').textContent = values.total_users;
    document.getElementById('admin-sellers').textContent = values.total_sellers;
    document.getElementById('admin-products').textContent = values.total_products;
    document.getElementById('admin-sales').textContent = values.total_sales;
    document.getElementById('admin-revenue').textContent = money(values.revenue);
    document.getElementById('admin-commission').textContent = money(values.commission);
    document.getElementById('admin-pending').textContent = values.pending_orders;
    document.getElementById('admin-activity').textContent = values.user_activity;
}

async function loadSellers() {
    const data = await api.request('/api/admin/sellers');
    const list = document.getElementById('admin-seller-list');
    list.replaceChildren();
    data.sellers.forEach((seller) => {
        const row = element('article', '', 'data-row');
        const status = document.createElement('select');
        ['pending', 'verified', 'rejected', 'suspended'].forEach((value) => {
            const option = document.createElement('option');
            option.value = value;
            option.textContent = value;
            option.selected = seller.verification_status === value;
            status.append(option);
        });
        const save = element('button', 'Save');
        save.type = 'button';
        save.addEventListener('click', async () => {
            await api.json(`/api/admin/sellers/${seller.id}`, 'PATCH', {
                verificationStatus: status.value
            });
            await loadSellers();
        });
        row.append(element('strong', seller.store_name), element('p', `${seller.name} · ${seller.email}`), status, save);
        list.append(row);
    });
}

async function loadProducts() {
    const data = await api.request('/api/admin/products');
    const list = document.getElementById('admin-product-list');
    list.replaceChildren();
    data.products.forEach((product) => {
        const row = element('article', '', 'data-row');
        const status = document.createElement('select');
        ['draft', 'pending', 'active', 'rejected', 'inactive'].forEach((value) => {
            const option = document.createElement('option');
            option.value = value;
            option.textContent = value;
            option.selected = product.status === value;
            status.append(option);
        });
        const save = element('button', 'Save');
        save.type = 'button';
        save.addEventListener('click', async () => {
            await api.json(`/api/admin/products/${product.id}`, 'PATCH', { status: status.value });
            await loadProducts();
        });
        row.append(element('strong', product.name), element('p', `${product.store_name} · ${product.category_name}`), status, save);
        list.append(row);
    });
}

async function loadUsers() {
    const data = await api.request('/api/admin/users');
    const list = document.getElementById('admin-user-list');
    list.replaceChildren();
    data.users.forEach((user) => {
        list.append(element('article', `${user.name} · ${user.email} · ${user.role} · ${user.status}`, 'data-row'));
    });
}

async function loadOrders() {
    const data = await api.request('/api/admin/orders');
    const list = document.getElementById('admin-order-list');
    list.replaceChildren();
    data.orders.forEach((order) => {
        list.append(element('article', `${order.id} · ${order.buyer_name} · ${money(order.total)} · ${order.status} · ${order.payment_status || 'pending'}`, 'data-row'));
    });
}

async function loadAudit() {
    const data = await api.request('/api/admin/audit');
    const list = document.getElementById('admin-audit-list');
    list.replaceChildren();
    data.logs.forEach((log) => {
        list.append(element('article', `${log.created_at} · ${log.actor_name || 'System'} · ${log.action} · ${log.entity_type}`, 'data-row'));
    });
}

async function loadAdmin() {
    await Promise.all([loadDashboard(), loadSellers(), loadProducts(), loadUsers(), loadOrders(), loadAudit()]);
    login.hidden = true;
    shell.hidden = false;
    signOut.hidden = false;
}

loginForm.addEventListener('submit', async (event) => {
    event.preventDefault();
    const form = new FormData(loginForm);
    try {
        const result = await api.json('/api/auth/login', 'POST', {
            email: form.get('email'),
            password: form.get('password')
        });
        if (result.user.role !== 'admin') throw new Error('Administrator access is required.');
        await loadAdmin();
    } catch (error) {
        loginStatus.textContent = error.message;
    }
});

signOut.addEventListener('click', async () => {
    await api.request('/api/auth/logout', { method: 'POST' });
    window.location.reload();
});

api.request('/api/session').then((session) => {
    if (session.user?.role === 'admin') loadAdmin().catch((error) => {
        loginStatus.textContent = error.message;
    });
}).catch(() => {});
