'use strict';

const api = {
    async request(path, options = {}) {
        const response = await fetch(path, {
            credentials: 'same-origin',
            ...options,
            headers: options.headers || {}
        });
        const body = await response.json().catch(() => ({ error: 'The server returned an invalid response' }));
        if (!response.ok) throw new Error(body.error?.message || body.error || 'Request failed');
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

const bar = document.getElementById('bar');
const close = document.getElementById('close');
const nav = document.getElementById('navbar');
const heroUploadButton = document.getElementById('hero-shop-button');
const cartToggles = document.querySelectorAll('.cart-toggle');
const cartDrawer = document.getElementById('cart-drawer');
const cartOverlay = document.querySelector('.cart-overlay');
const cartClose = document.querySelector('.cart-close');
const cartItems = document.querySelector('.cart-items');
const cartSubtotal = document.querySelector('.cart-subtotal strong');
const cartCounts = document.querySelectorAll('.cart-count');
const checkoutButton = document.querySelector('.checkout-btn');
const checkoutModal = document.querySelector('.checkout-modal');
const checkoutClose = document.querySelector('.checkout-close');
const checkoutTotal = document.querySelector('.checkout-total strong');
const confirmOrderButton = document.querySelector('.confirm-order-btn');
const signInButton = document.getElementById('sign-in-button');
const signOutButton = document.getElementById('sign-out-button');
const footerViewCart = document.getElementById('footer-view-cart');
const footerViewWishlist = document.getElementById('footer-view-wishlist');
const wishlistDrawer = document.getElementById('wishlist-drawer');
const wishlistOverlay = document.querySelector('.wishlist-overlay');
const wishlistClose = document.querySelector('.wishlist-close');
const wishlistItems = document.querySelector('.wishlist-items');
const wishlistCounts = document.querySelectorAll('.wishlist-count');
const signInModal = document.querySelector('.sign-in-modal');
const signInClose = document.querySelector('.sign-in-close');
const signInForm = document.getElementById('sign-in-form');
const forgotPasswordButton = document.getElementById('forgot-password-button');
const passwordResetForm = document.getElementById('password-reset-form');
const resetPasswordInput = document.getElementById('reset-password');
const authMode = document.getElementById('auth-mode');
const accountRole = document.getElementById('account-role');
const storeName = document.getElementById('store-name');
const storeNameLabel = document.getElementById('store-name-label');
const signInName = document.getElementById('sign-in-name');
const signInSubmit = signInForm.querySelector('.sign-in-submit');
const signInError = document.querySelector('.sign-in-error');
const passwordInput = document.getElementById('sign-in-password');
const passwordToggle = document.querySelector('.password-toggle');
const accountStatus = document.getElementById('account-status');
const productUploadForm = document.getElementById('product-upload-form');
const productImagesInput = document.getElementById('product-images');
const productImagePreview = document.getElementById('product-image-preview');
const productUploadStatus = document.getElementById('product-upload-status');
const productCategory = document.getElementById('product-category');
const marketplaceSearch = document.getElementById('marketplace-search');
const marketplaceCategory = document.getElementById('marketplace-category');
const productGrid = document.getElementById('product-grid');
const orderList = document.getElementById('order-list');

let currentUser = null;
let products = [];
let cart = [];
let wishlist = [];
let imageUrls = [];
let checkoutIdempotencyKey = '';

function formatCurrency(value) {
    return `R${Number(value).toFixed(2)}`;
}

function setStatus(element, message, isError = false) {
    element.textContent = message;
    element.classList.toggle('error', isError);
}

function createElement(tagName, className, text) {
    const element = document.createElement(tagName);
    if (className) element.className = className;
    if (text !== undefined) element.textContent = text;
    return element;
}

function createSafeImage(url, alt, className) {
    const image = document.createElement('img');
    if (typeof url === 'string' && (url.startsWith('/uploads/') || url.startsWith('https://'))) {
        image.src = url;
    }
    image.alt = alt;
    if (className) image.className = className;
    return image;
}

function renderAccount() {
    const signedIn = Boolean(currentUser);
    signInButton.hidden = signedIn;
    signOutButton.hidden = !signedIn;
    accountStatus.hidden = !signedIn;
    accountStatus.textContent = signedIn
        ? `Signed in as ${currentUser.name}${currentUser.emailVerified ? '' : ' — verify your email'}`
        : '';
}

function openSignIn() {
    signInModal.hidden = false;
    document.body.classList.add('sign-in-open');
    authMode.focus();
}

function updateAuthMode() {
    const registering = authMode.value === 'register';
    signInName.required = registering;
    signInName.disabled = !registering;
    signInName.closest('label').textContent = registering ? 'Full name' : 'Full name (not required for sign in)';
    signInSubmit.textContent = registering ? 'Create account' : 'Sign in';
    accountRole.disabled = !registering;
    const seller = registering && accountRole.value === 'seller';
    storeName.hidden = !seller;
    storeNameLabel.hidden = !seller;
    storeName.required = seller;
}

function closeSignIn() {
    signInModal.hidden = true;
    signInError.hidden = true;
    document.body.classList.remove('sign-in-open');
}

function openCart() {
    cartDrawer.classList.add('open');
    cartDrawer.setAttribute('aria-hidden', 'false');
    cartOverlay.hidden = false;
    cartToggles.forEach((toggle) => toggle.setAttribute('aria-expanded', 'true'));
    document.body.classList.add('cart-open');
    cartClose.focus();
}

function closeCart() {
    cartDrawer.classList.remove('open');
    cartDrawer.setAttribute('aria-hidden', 'true');
    cartOverlay.hidden = true;
    cartToggles.forEach((toggle) => toggle.setAttribute('aria-expanded', 'false'));
    document.body.classList.remove('cart-open');
}

function openWishlist() {
    wishlistDrawer.classList.add('open');
    wishlistDrawer.setAttribute('aria-hidden', 'false');
    wishlistOverlay.hidden = false;
    document.body.classList.add('wishlist-open');
    wishlistClose.focus();
}

function closeWishlist() {
    wishlistDrawer.classList.remove('open');
    wishlistDrawer.setAttribute('aria-hidden', 'true');
    wishlistOverlay.hidden = true;
    document.body.classList.remove('wishlist-open');
}

function getCartDetails() {
    return cart.map((item) => {
        const product = products.find((entry) => entry.id === item.product_id);
        return product ? { ...item, product } : null;
    }).filter(Boolean);
}

function renderCart() {
    const details = getCartDetails();
    const count = details.reduce((total, item) => total + item.quantity, 0);
    const total = details.reduce((sum, item) => sum + item.product.price * item.quantity, 0);

    cartCounts.forEach((element) => {
        element.textContent = count;
        element.hidden = count === 0;
    });
    cartSubtotal.textContent = formatCurrency(total);
    checkoutTotal.textContent = formatCurrency(total);
    checkoutButton.disabled = details.length === 0;

    cartItems.replaceChildren();
    if (details.length === 0) {
        cartItems.append(createElement('p', 'empty-cart', 'Your cart is empty.'));
        return;
    }

    details.forEach(({ product, quantity }) => {
        const article = createElement('article', 'cart-item');
        article.dataset.cartId = product.id;
        article.append(createSafeImage(product.images[0], product.name));

        const detailsElement = createElement('div', 'cart-item-details');
        detailsElement.append(createElement('h3', '', product.name), createElement('p', '', formatCurrency(product.price)));
        const controls = createElement('div', 'quantity-controls');
        controls.setAttribute('aria-label', `Quantity for ${product.name}`);
        const decrease = createElement('button', '', '-');
        decrease.type = 'button';
        decrease.dataset.action = 'decrease';
        decrease.setAttribute('aria-label', 'Decrease quantity');
        const increase = createElement('button', '', '+');
        increase.type = 'button';
        increase.dataset.action = 'increase';
        increase.setAttribute('aria-label', 'Increase quantity');
        controls.append(decrease, createElement('span', '', String(quantity)), increase);
        detailsElement.append(controls);

        const remove = createElement('button', 'remove-item');
        remove.type = 'button';
        remove.dataset.action = 'remove';
        remove.setAttribute('aria-label', `Remove ${product.name}`);
        remove.append(createElement('i', 'fa-solid fa-trash'));
        article.append(detailsElement, remove);
        cartItems.append(article);
    });
}

function renderWishlist() {
    wishlistCounts.forEach((element) => {
        element.textContent = wishlist.length;
        element.hidden = wishlist.length === 0;
    });

    const savedProducts = wishlist.map((id) => products.find((product) => product.id === id)).filter(Boolean);
    wishlistItems.replaceChildren();
    if (savedProducts.length === 0) {
        wishlistItems.append(createElement('p', 'empty-wishlist', 'Your wishlist is empty.'));
        return;
    }

    savedProducts.forEach((product) => {
        const article = createElement('article', 'wishlist-item');
        article.dataset.wishlistId = product.id;
        article.append(createSafeImage(product.images[0], product.name));
        const details = createElement('div', 'wishlist-item-details');
        const addButton = createElement('button', 'wishlist-add-cart', 'Add to Cart');
        addButton.type = 'button';
        details.append(createElement('h3', '', product.name), createElement('p', '', formatCurrency(product.price)), addButton);
        const remove = createElement('button', 'wishlist-remove');
        remove.type = 'button';
        remove.setAttribute('aria-label', `Remove ${product.name} from wishlist`);
        remove.append(createElement('i', 'fa-solid fa-trash'));
        article.append(details, remove);
        wishlistItems.append(article);
    });
}

async function saveCart() {
    if (!currentUser) return;
    await api.json('/api/cart', 'PUT', { items: cart });
}

async function saveWishlist() {
    if (!currentUser) return;
    await api.json('/api/wishlist', 'PUT', { productIds: wishlist });
}

async function loadAccountData() {
    const session = await api.request('/api/session');
    currentUser = session.user;
    renderAccount();

    if (!currentUser) {
        cart = [];
        wishlist = [];
        renderCart();
        renderWishlist();
        await loadOrders();
        return;
    }

    const [cartData, wishlistData] = await Promise.all([
        api.request('/api/cart'),
        api.request('/api/wishlist')
    ]);
    cart = cartData.items;
    wishlist = wishlistData.productIds;
    renderCart();
    renderWishlist();
    await loadOrders();
}

async function loadProducts() {
    const data = await api.request('/api/products');
    products = data.products;
    renderProductGrid();
    renderCart();
    renderWishlist();
}

function renderProductGrid() {
    const search = marketplaceSearch.value.trim().toLowerCase();
    const category = marketplaceCategory.value;
    const filtered = products.filter((product) => {
        const matchesSearch = !search || `${product.name} ${product.description} ${product.seller_name}`.toLowerCase().includes(search);
        const matchesCategory = !category || product.category_slug === category;
        return matchesSearch && matchesCategory;
    });
    productGrid.replaceChildren();
    if (!filtered.length) {
        productGrid.append(createElement('p', '', 'No products match your search.'));
        return;
    }
    filtered.forEach((product) => {
        const card = createElement('article', 'marketplace-card');
        card.append(createSafeImage(product.images[0], product.name));
        const content = createElement('div', 'marketplace-card-content');
        content.append(
            createElement('h3', '', product.name),
            createElement('p', '', product.seller_name),
            createElement('p', '', `${formatCurrency(product.price)} · ${Number(product.average_rating || 0).toFixed(1)} / 5 (${product.review_count || 0})`)
        );
        const actions = createElement('div', 'marketplace-card-actions');
        const cartButton = createElement('button', '', 'Add to cart');
        cartButton.type = 'button';
        cartButton.addEventListener('click', async () => {
            if (!currentUser) {
                openSignIn();
                return;
            }
            const existing = cart.find((item) => item.product_id === product.id);
            if (existing) existing.quantity += 1;
            else cart.push({ product_id: product.id, quantity: 1 });
            renderCart();
            await saveCart();
        });
        const wishlistButton = createElement('button', '', 'Save');
        wishlistButton.type = 'button';
        wishlistButton.addEventListener('click', async () => {
            if (!currentUser) {
                openSignIn();
                return;
            }
            if (!wishlist.includes(product.id)) wishlist.push(product.id);
            renderWishlist();
            await saveWishlist();
        });
        actions.append(cartButton, wishlistButton);
        content.append(actions);
        card.append(content);
        productGrid.append(card);
    });
}

async function loadUploadCategories() {
    const data = await api.request('/api/categories');
    productCategory.replaceChildren();
    data.categories.forEach((category) => {
        const option = document.createElement('option');
        option.value = category.id;
        option.textContent = category.name;
        productCategory.append(option);
        const filterOption = option.cloneNode(true);
        marketplaceCategory.append(filterOption);
    });
}

function updateImagePreview() {
    imageUrls.forEach((url) => URL.revokeObjectURL(url));
    imageUrls = [...productImagesInput.files].map((file) => URL.createObjectURL(file));
    productImagePreview.replaceChildren();

    imageUrls.forEach((url, index) => {
        const image = document.createElement('img');
        image.src = url;
        image.alt = `Selected product image ${index + 1}`;
        productImagePreview.appendChild(image);
    });
}

async function submitProduct(event) {
    event.preventDefault();
    if (!currentUser) {
        setStatus(productUploadStatus, 'Sign in before uploading a product.', true);
        openSignIn();
        return;
    }
    if (!productUploadForm.checkValidity()) {
        productUploadForm.reportValidity();
        return;
    }

    const submitButton = productUploadForm.querySelector('.upload-submit');
    submitButton.disabled = true;
    setStatus(productUploadStatus, 'Uploading...');

    try {
        const result = await api.request('/api/seller/products', {
            method: 'POST',
            body: new FormData(productUploadForm)
        });
        products.push(result.product);
        productUploadForm.reset();
        updateImagePreview();
        setStatus(productUploadStatus, 'Your product was uploaded successfully.');
    } catch (error) {
        setStatus(productUploadStatus, error.message, true);
    } finally {
        submitButton.disabled = false;
    }
}

async function submitSignIn(event) {
    event.preventDefault();
    const formData = new FormData(signInForm);
    const mode = formData.get('mode');
    const role = formData.get('role');
    const name = (formData.get('name') || '').trim();
    const email = formData.get('email').trim().toLowerCase();
    const password = formData.get('password');

    if ((mode === 'register' && name.length < 2) || !email.includes('@') || password.length < 12) {
        signInError.textContent = 'Enter your full name, a valid email, and a 12–128 character passphrase.';
        signInError.hidden = false;
        return;
    }

    async function requestPasswordReset() {
        const email = signInForm.elements.email.value.trim().toLowerCase();
        if (!email.includes('@')) {
            signInError.textContent = 'Enter your email address first.';
            signInError.hidden = false;
            return;
        }
        try {
            await api.json('/api/auth/password-reset/request', 'POST', { email });
            signInError.textContent = 'If an account exists for that email, a reset link has been sent.';
            signInError.hidden = false;
        } catch (error) {
            signInError.textContent = error.message;
            signInError.hidden = false;
        }
    }

    async function submitPasswordReset(event) {
        event.preventDefault();
        const token = new URLSearchParams(window.location.search).get('reset');
        if (!token || resetPasswordInput.value.length < 12) {
            signInError.textContent = 'Use a valid reset link and a 12–128 character passphrase.';
            signInError.hidden = false;
            return;
        }
        try {
            await api.json('/api/auth/password-reset', 'POST', { token, password: resetPasswordInput.value });
            passwordResetForm.hidden = true;
            signInForm.hidden = false;
            signInError.textContent = 'Your password was reset. Sign in with your new passphrase.';
            signInError.hidden = false;
        } catch (error) {
            signInError.textContent = error.message;
            signInError.hidden = false;
        }
    }

    try {
        const endpoint = mode === 'login' ? '/api/auth/login' : '/api/auth/register';
        const result = await api.json(endpoint, 'POST', {
            name,
            email,
            password,
            role,
            storeName: formData.get('storeName')
        });
        currentUser = result.user;
        signInForm.reset();
        renderAccount();
        closeSignIn();
        await loadAccountData();
    } catch (error) {
        signInError.textContent = error.message;
        signInError.hidden = false;
    }
}

async function signOut() {
    await api.request('/api/auth/logout', { method: 'POST' });
    currentUser = null;
    cart = [];
    wishlist = [];
    renderAccount();
    renderCart();
    renderWishlist();
    await loadOrders();
}

async function confirmOrder() {
    const button = confirmOrderButton;
    button.disabled = true;
    try {
        if (!checkoutIdempotencyKey) {
            const random = crypto.getRandomValues(new Uint8Array(24));
            checkoutIdempotencyKey = Array.from(random, (value) => value.toString(16).padStart(2, '0')).join('');
        }
        const result = await api.request('/api/orders', {
            method: 'POST',
            headers: { 'Idempotency-Key': checkoutIdempotencyKey }
        });
        const form = document.createElement('form');
        form.method = 'POST';
        form.action = result.checkoutUrl;
        Object.entries(result.checkoutFields).forEach(([name, value]) => {
            const input = document.createElement('input');
            input.type = 'hidden';
            input.name = name;
            input.value = value;
            form.append(input);
        });
        document.body.append(form);
        form.submit();
    } catch (error) {
        alert(error.message);
        button.disabled = false;
    }
}

async function loadOrders() {
    if (!currentUser) {
        orderList.replaceChildren(createElement('p', '', 'Sign in to view your orders.'));
        return;
    }
    try {
        const data = await api.request('/api/orders');
        orderList.replaceChildren();
        if (data.orders.length === 0) {
            orderList.append(createElement('p', '', 'You have no orders yet.'));
            return;
        }
        data.orders.forEach((order) => {
            const article = createElement('article', 'order-card');
            article.append(
                createElement('h3', '', `Order ${order.id}`),
                createElement('p', '', `Status: ${order.status}`),
                createElement('p', '', `Payment: ${order.payment_status || 'pending'}`),
                createElement('p', '', `Total: ${formatCurrency(order.total)}`)
            );
            const disputeDetails = document.createElement('details');
            const summary = createElement('summary', '', 'Open a dispute');
            const reason = document.createElement('textarea');
            reason.name = 'reason';
            reason.rows = 3;
            reason.minLength = 10;
            reason.maxLength = 2000;
            reason.placeholder = 'Describe the issue with this order';
            const submit = createElement('button', '', 'Submit dispute');
            submit.type = 'button';
            submit.addEventListener('click', async () => {
                if (reason.value.trim().length < 10) {
                    reason.setCustomValidity('Describe the issue in at least 10 characters.');
                    reason.reportValidity();
                    return;
                }
                reason.setCustomValidity('');
                submit.disabled = true;
                try {
                    await api.json('/api/orders/disputes', 'POST', { orderId: order.id, reason: reason.value.trim() });
                    disputeDetails.replaceChildren(createElement('p', '', 'Your dispute was submitted for review.'));
                } catch (error) {
                    alert(error.message);
                    submit.disabled = false;
                }
            });
            disputeDetails.append(summary, reason, submit);
            article.append(disputeDetails);
            orderList.append(article);
        });
    } catch (error) {
        orderList.replaceChildren(createElement('p', 'error', error.message));
    }

}

async function verifyEmailFromUrl() {
    const token = new URLSearchParams(window.location.search).get('verify');
    if (!token) return;
    try {
        await api.json('/api/auth/verify-email', 'POST', { token });
        setStatus(productUploadStatus, 'Your email was verified successfully.');
        await loadAccountData();
    } catch (error) {
        setStatus(productUploadStatus, error.message, true);
    }
}

function openCheckout() {
    if (cart.length === 0) return;
    if (!currentUser) {
        openSignIn();
        return;
    }
    checkoutModal.hidden = false;
    document.body.classList.add('cart-open');
    checkoutClose.focus();
}

function closeCheckout() {
    checkoutModal.hidden = true;
    document.body.classList.remove('cart-open');
}

if (bar) bar.addEventListener('click', () => nav.classList.add('active'));
if (close) close.addEventListener('click', () => nav.classList.remove('active'));

heroUploadButton.addEventListener('click', () => {
    nav.classList.remove('active');
    document.getElementById('product-upload').scrollIntoView({ behavior: 'smooth', block: 'start' });
});

cartToggles.forEach((toggle) => toggle.addEventListener('click', openCart));
footerViewCart.addEventListener('click', openCart);
footerViewWishlist.addEventListener('click', openWishlist);
wishlistClose.addEventListener('click', closeWishlist);
wishlistOverlay.addEventListener('click', closeWishlist);
cartClose.addEventListener('click', closeCart);
cartOverlay.addEventListener('click', closeCart);
checkoutButton.addEventListener('click', openCheckout);
checkoutClose.addEventListener('click', closeCheckout);
confirmOrderButton.addEventListener('click', confirmOrder);

checkoutModal.addEventListener('click', (event) => {
    if (event.target === checkoutModal) closeCheckout();
});

signInButton.addEventListener('click', openSignIn);
signInClose.addEventListener('click', closeSignIn);
signInModal.addEventListener('click', (event) => {
    if (event.target === signInModal) closeSignIn();
});

passwordToggle.addEventListener('click', () => {
    const showingPassword = passwordInput.type === 'text';
    passwordInput.type = showingPassword ? 'password' : 'text';
    passwordToggle.setAttribute('aria-label', showingPassword ? 'Show password' : 'Hide password');
    const icon = createElement('i', `fa-solid fa-${showingPassword ? 'eye' : 'eye-slash'}`);
    passwordToggle.replaceChildren(icon);
});

signInForm.addEventListener('submit', submitSignIn);
forgotPasswordButton.addEventListener('click', requestPasswordReset);
passwordResetForm.addEventListener('submit', submitPasswordReset);
authMode.addEventListener('change', updateAuthMode);
accountRole.addEventListener('change', updateAuthMode);
signOutButton.addEventListener('click', signOut);
productImagesInput.addEventListener('change', updateImagePreview);
productUploadForm.addEventListener('submit', submitProduct);
marketplaceSearch.addEventListener('input', renderProductGrid);
marketplaceCategory.addEventListener('change', renderProductGrid);

cartItems.addEventListener('click', async (event) => {
    const actionButton = event.target.closest('[data-action]');
    if (!actionButton) return;
    const item = cart.find((entry) => entry.product_id === actionButton.closest('.cart-item').dataset.cartId);
    if (!item) return;

    if (actionButton.dataset.action === 'increase') item.quantity += 1;
    if (actionButton.dataset.action === 'decrease') item.quantity -= 1;
    if (actionButton.dataset.action === 'remove' || item.quantity <= 0) {
        cart = cart.filter((entry) => entry.product_id !== item.product_id);
    }
    renderCart();
    await saveCart().catch((error) => alert(error.message));
});

wishlistItems.addEventListener('click', async (event) => {
    const item = event.target.closest('.wishlist-item');
    if (!item) return;
    const productId = item.dataset.wishlistId;

    if (event.target.closest('.wishlist-remove')) {
        wishlist = wishlist.filter((id) => id !== productId);
    }
    if (event.target.closest('.wishlist-add-cart')) {
        const existing = cart.find((entry) => entry.product_id === productId);
        if (existing) existing.quantity += 1;
        else cart.push({ product_id: productId, quantity: 1 });
        renderCart();
        await saveCart().catch((error) => alert(error.message));
        closeWishlist();
        openCart();
        return;
    }

    renderWishlist();
    await saveWishlist().catch((error) => alert(error.message));
});

document.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape') return;
    if (!signInModal.hidden) closeSignIn();
    else if (wishlistDrawer.classList.contains('open')) closeWishlist();
    else if (!checkoutModal.hidden) closeCheckout();
    else if (cartDrawer.classList.contains('open')) closeCart();
});

Promise.all([loadProducts(), loadAccountData(), loadUploadCategories()])
    .then(verifyEmailFromUrl)
    .catch((error) => {
        setStatus(productUploadStatus, `Unable to connect to the backend: ${error.message}`, true);
    });

updateAuthMode();

if (new URLSearchParams(window.location.search).has('reset')) {
    signInForm.hidden = true;
    passwordResetForm.hidden = false;
    openSignIn();
}
