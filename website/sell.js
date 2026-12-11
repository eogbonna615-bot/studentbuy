const bar = document.getElementById('bar');
const close = document.getElementById('close');
const nav = document.getElementById('navbar');
const shopLink = document.getElementById('shop-link');
const blogLink = document.getElementById('blog-link');
const aboutLink = document.getElementById('about-link');
const searchForm = document.querySelector('.search-container');
const searchInput = document.getElementById('site-search');
const topContactLink = document.getElementById('top-contact-link');
const heroShopButton = document.getElementById('hero-shop-button');
const footerContactLink = document.getElementById('footer-contact-link');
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
const signInError = document.querySelector('.sign-in-error');
const passwordInput = document.getElementById('sign-in-password');
const passwordToggle = document.querySelector('.password-toggle');
const accountStatus = document.getElementById('account-status');
const storageKey = 'just-sell-it-cart';
const wishlistStorageKey = 'just-sell-it-wishlist';
const sessionKey = 'just-sell-it-user';

let cart = loadCart();
let wishlist = loadWishlist();
let currentUser = loadUser();

function loadCart() {
    try {
        const savedCart = JSON.parse(localStorage.getItem(storageKey));
        return Array.isArray(savedCart) ? savedCart : [];
    } catch {
        return [];
    }
}

function saveCart() {
    localStorage.setItem(storageKey, JSON.stringify(cart));
}

function loadWishlist() {
    try {
        const savedWishlist = JSON.parse(localStorage.getItem(wishlistStorageKey));
        return Array.isArray(savedWishlist) ? savedWishlist : [];
    } catch {
        return [];
    }
}

function saveWishlist() {
    localStorage.setItem(wishlistStorageKey, JSON.stringify(wishlist));
}

function loadUser() {
    try {
        const savedUser = JSON.parse(localStorage.getItem(sessionKey));
        return savedUser && savedUser.name && savedUser.email ? savedUser : null;
    } catch {
        return null;
    }
}

function renderAccount() {
    const signedIn = Boolean(currentUser);
    signInButton.hidden = signedIn;
    signOutButton.hidden = !signedIn;
    accountStatus.hidden = !signedIn;

    if (signedIn) {
        accountStatus.textContent = `Signed in as ${currentUser.name}`;
    }
}

function openSignIn() {
    signInModal.hidden = false;
    document.body.classList.add('sign-in-open');
    document.getElementById('sign-in-name').focus();
}

function closeSignIn() {
    signInModal.hidden = true;
    signInError.hidden = true;
    document.body.classList.remove('sign-in-open');
}

function formatCurrency(value) {
    return `R${value.toFixed(2)}`;
}

function getCartTotal() {
    return cart.reduce((total, item) => total + item.price * item.quantity, 0);
}

function getCartCount() {
    return cart.reduce((count, item) => count + item.quantity, 0);
}

function renderCart() {
    const total = getCartTotal();
    const itemCount = getCartCount();

    cartCounts.forEach((count) => {
        count.textContent = itemCount;
        count.hidden = itemCount === 0;
    });

    cartSubtotal.textContent = formatCurrency(total);
    checkoutTotal.textContent = formatCurrency(total);
    checkoutButton.disabled = cart.length === 0;

    if (cart.length === 0) {
        cartItems.innerHTML = '<p class="empty-cart">Your cart is empty.</p>';
        return;
    }

    cartItems.innerHTML = cart.map((item) => `
        <article class="cart-item" data-cart-id="${item.id}">
            <img src="${item.image}" alt="${item.name}">
            <div class="cart-item-details">
                <h3>${item.name}</h3>
                <p>${formatCurrency(item.price)}</p>
                <div class="quantity-controls" aria-label="Quantity for ${item.name}">
                    <button type="button" data-action="decrease" aria-label="Decrease quantity">-</button>
                    <span>${item.quantity}</span>
                    <button type="button" data-action="increase" aria-label="Increase quantity">+</button>
                </div>
            </div>
            <button class="remove-item" type="button" data-action="remove" aria-label="Remove ${item.name}">
                <i class="fa-solid fa-trash"></i>
            </button>
        </article>
    `).join('');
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

function renderWishlist() {
    wishlistCounts.forEach((count) => {
        count.textContent = wishlist.length;
        count.hidden = wishlist.length === 0;
    });

    if (wishlist.length === 0) {
        wishlistItems.innerHTML = '<p class="empty-wishlist">Your wishlist is empty.</p>';
        return;
    }

    wishlistItems.innerHTML = wishlist.map((productId) => {
        const product = products.find((item) => item.id === productId);
        if (!product) return '';

        return `
            <article class="wishlist-item" data-wishlist-id="${product.id}">
                <img src="${product.image}" alt="${product.name}">
                <div class="wishlist-item-details">
                    <h3>${product.name}</h3>
                    <p>${formatListingPrice(product)}</p>
                    <button class="wishlist-add-cart" type="button" ${product.availability === 'sold-out' ? 'disabled' : ''}>${product.availability === 'sold-out' ? 'Sold Out' : 'Add to Cart'}</button>
                </div>
                <button class="wishlist-remove" type="button" aria-label="Remove ${product.name} from wishlist"><i class="fa-solid fa-trash"></i></button>
            </article>
        `;
    }).join('');
}

function openWishlist() {
    renderWishlist();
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

function toggleWishlist(productId) {
    const saved = wishlist.includes(productId);
    wishlist = saved ? wishlist.filter((id) => id !== productId) : [...wishlist, productId];
    saveWishlist();
    renderWishlist();
    updateWishlistButtons();
}

function updateWishlistButtons() {
    document.querySelectorAll('.wishlist-toggle').forEach((button) => {
        const saved = wishlist.includes(button.dataset.productId);
        button.classList.toggle('saved', saved);
        button.setAttribute('aria-pressed', String(saved));
        button.setAttribute('aria-label', `${saved ? 'Remove' : 'Add'} ${button.dataset.productName} ${saved ? 'from' : 'to'} wishlist`);
    });
}

function openCheckout() {
    if (cart.length === 0) return;
    closeCart();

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

if (bar) {
    bar.addEventListener('click', () => nav.classList.add('active'));
}

if (close) {
    close.addEventListener('click', () => nav.classList.remove('active'));
}

function goToProducts(event) {
    event.preventDefault();
    nav.classList.remove('active');
    document.getElementById('product1').scrollIntoView({ behavior: 'auto', block: 'start' });
    history.replaceState(null, '', '#product1');
}

if (shopLink) {
    shopLink.addEventListener('click', goToProducts);
}

if (heroShopButton) {
    heroShopButton.addEventListener('click', goToProducts);
}

if (blogLink) {
    blogLink.addEventListener('click', (event) => {
        event.preventDefault();
        nav.classList.remove('active');
        document.getElementById('blog').scrollIntoView({ behavior: 'auto', block: 'start' });
        history.replaceState(null, '', '#blog');
    });
}

if (aboutLink) {
    aboutLink.addEventListener('click', (event) => {
        event.preventDefault();
        nav.classList.remove('active');
        document.getElementById('feature-details').scrollIntoView({ behavior: 'auto', block: 'start' });
        history.replaceState(null, '', '#feature-details');
    });
}

if (topContactLink) {
    topContactLink.addEventListener('click', (event) => {
        event.preventDefault();
        nav.classList.remove('active');
        window.scrollTo({ top: document.documentElement.scrollHeight, behavior: 'auto' });
        history.replaceState(null, '', window.location.pathname);
    });
}

if (footerContactLink) {
    footerContactLink.addEventListener('click', (event) => {
        event.preventDefault();
        document.getElementById('contact-us').scrollIntoView({ behavior: 'auto', block: 'start' });
        history.replaceState(null, '', '#contact-us');
    });
}

cartToggles.forEach((toggle) => toggle.addEventListener('click', openCart));
footerViewCart.addEventListener('click', openCart);
footerViewWishlist.addEventListener('click', openWishlist);
wishlistClose.addEventListener('click', closeWishlist);
wishlistOverlay.addEventListener('click', closeWishlist);
cartClose.addEventListener('click', closeCart);
cartOverlay.addEventListener('click', closeCart);
checkoutButton.addEventListener('click', openCheckout);
checkoutClose.addEventListener('click', closeCheckout);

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
    passwordToggle.innerHTML = `<i class="fa-solid fa-${showingPassword ? 'eye' : 'eye-slash'}"></i>`;
});

signInForm.addEventListener('submit', (event) => {
    event.preventDefault();
    const formData = new FormData(signInForm);
    const name = formData.get('name').trim();
    const email = formData.get('email').trim().toLowerCase();
    const password = formData.get('password');

    if (name.length < 2 || !email.includes('@') || password.length < 6) {
        signInError.textContent = 'Enter your full name, a valid email, and a password of at least 6 characters.';
        signInError.hidden = false;
        return;
    }

    currentUser = { name, email };
    localStorage.setItem(sessionKey, JSON.stringify(currentUser));
    signInForm.reset();
    renderAccount();
    closeSignIn();

    if (cart.length > 0) {
        checkoutModal.hidden = false;
        document.body.classList.add('cart-open');
        checkoutClose.focus();
    }
});

signOutButton.addEventListener('click', () => {
    currentUser = null;
    localStorage.removeItem(sessionKey);
    renderAccount();
});

confirmOrderButton.addEventListener('click', () => {
    cart = [];
    saveCart();
    renderCart();
    closeCheckout();
    alert('Thank you! Your purchase has been confirmed.');
});

const categoryTabs = document.querySelectorAll('.category-tab');
const filterInputs = document.querySelectorAll('[data-filter]');
const productContainer = document.querySelector('.pro-container');
const resultsCount = document.querySelector('.results-count');
const activeCategoryTitle = document.getElementById('active-category-title');
const noResults = document.querySelector('.no-results');
const clearFiltersButton = document.querySelector('.clear-filters');
const subcategoryFilter = document.getElementById('subcategory-filter');
const filterToggle = document.querySelector('.filter-toggle');
const filterPanel = document.getElementById('product-filters');
const filterClose = document.querySelector('.filter-close');
const filterOverlay = document.querySelector('.filter-overlay');
const categoryNames = {
    food: 'Food & Beverages',
    books: 'Books & Academic Materials',
    stationery: 'Stationery & Study Supplies',
    electronics: 'Electronics & Technology',
    fashion: 'Clothing & Fashion',
    toiletries: 'Toiletries & Personal Care',
    services: 'Services'
};

/* Add a new listing here. The category and subcategory values must match the keys below. */
const products = [
    { id: 'meal-box', name: 'Homemade Meal Box', sellerName: 'Campus Kitchen', image: 'products/p1.png', category: 'food', subcategory: 'home-cooked-meals', condition: 'new', price: 45, seller: 'student', delivery: 'on-campus', availability: 'in-stock', location: 'bellville', listing: 'for-sale' },
    { id: 'baked-snacks', name: 'Fresh Baked Snack Box', sellerName: 'Student Bakery', image: 'products/p2.png', category: 'food', subcategory: 'baked-goods', condition: 'new', price: 65, seller: 'student-business', delivery: 'local', availability: 'in-stock', location: 'district-six', listing: 'for-sale' },
    { id: 'computer-textbook', name: 'Computer Science Textbook', sellerName: 'Student Seller', image: 'products/p3.png', category: 'books', subcategory: 'textbooks', condition: 'good', price: 320, seller: 'student', delivery: 'collection', availability: 'in-stock', location: 'mowbray', listing: 'for-sale' },
    { id: 'study-guide', name: 'Exam Study Guide Bundle', sellerName: 'Study Hub', image: 'products/p4.png', category: 'books', subcategory: 'study-guides', condition: 'like-new', price: 180, seller: 'student-business', delivery: 'shipping', availability: 'in-stock', location: 'bellville', listing: 'for-sale' },
    { id: 'stationery-kit', name: 'Stationery Starter Kit', sellerName: 'Campus Society', image: 'products/p5.png', category: 'stationery', subcategory: 'pens-pencils', condition: 'new', price: 85, seller: 'campus-club', delivery: 'on-campus', availability: 'in-stock', location: 'district-six', listing: 'for-sale' },
    { id: 'calculator-notebook', name: 'Calculator & Notebook Set', sellerName: 'Student Seller', image: 'products/p6.png', category: 'stationery', subcategory: 'calculators', condition: 'used', price: 35, seller: 'student', delivery: 'collection', availability: 'in-stock', location: 'mowbray', listing: 'trade' },
    { id: 'wireless-headphones', name: 'Wireless Headphones', sellerName: 'Student Seller', image: 'products/p7.png', category: 'electronics', subcategory: 'headphones', condition: 'like-new', price: 1250, seller: 'student', delivery: 'shipping', availability: 'in-stock', location: 'bellville', listing: 'for-sale' },
    { id: 'power-bank', name: 'Portable Power Bank', sellerName: 'Tech Student', image: 'products/p1.png', category: 'electronics', subcategory: 'power-banks', condition: 'good', price: 420, seller: 'student-business', delivery: 'local', availability: 'in-stock', location: 'other', listing: 'for-sale' },
    { id: 'campus-jacket', name: 'Campus Jacket', sellerName: 'Student Seller', image: 'products/p2.png', category: 'fashion', subcategory: 'jackets', condition: 'good', price: 240, seller: 'student', delivery: 'collection', availability: 'in-stock', location: 'district-six', listing: 'for-sale' },
    { id: 'backpack', name: 'Everyday Backpack', sellerName: 'Campus Fashion', image: 'products/p3.png', category: 'fashion', subcategory: 'bags', condition: 'fair', price: 120, seller: 'student-business', delivery: 'local', availability: 'sold-out', location: 'mowbray', listing: 'wanted' },
    { id: 'care-bundle', name: 'Personal Care Bundle', sellerName: 'Care Co.', image: 'products/p4.png', category: 'toiletries', subcategory: 'skincare', condition: 'new', price: 75, seller: 'student-business', delivery: 'on-campus', availability: 'in-stock', location: 'bellville', listing: 'for-sale' },
    { id: 'skincare-pack', name: 'Skincare Sample Pack', sellerName: 'Wellness Club', image: 'products/p5.png', category: 'toiletries', subcategory: 'hair-products', condition: 'new', price: 0, seller: 'campus-club', delivery: 'collection', availability: 'in-stock', location: 'district-six', listing: 'free' },
    { id: 'tutoring-session', name: 'One-to-One Tutoring Session', sellerName: 'Student Tutor', image: 'products/p6.png', category: 'services', subcategory: 'tutoring', condition: 'new', price: 150, seller: 'student', delivery: 'on-campus', availability: 'in-stock', location: 'mowbray', listing: 'for-sale' },
    { id: 'graphic-design', name: 'Graphic Design Service', sellerName: 'Design Student', image: 'products/p7.png', category: 'services', subcategory: 'graphic-design', condition: 'new', price: 500, seller: 'student-business', delivery: 'local', availability: 'in-stock', location: 'other', listing: 'for-sale' }
];

const subcategories = {
    food: ['Home-cooked meals', 'Snacks', 'Drinks', 'Baked goods', 'Fresh produce', 'Frozen foods', 'Sweets & desserts'],
    books: ['Textbooks', 'Study guides', 'Past papers', 'E-books', 'Novels', 'Reference books', 'Course notes'],
    stationery: ['Pens & pencils', 'Notebooks', 'Highlighters', 'Calculators', 'Art supplies', 'Sticky notes', 'Files & folders', 'Whiteboards'],
    electronics: ['Laptops', 'Tablets', 'Smartphones', 'Headphones', 'Chargers', 'Power banks', 'Keyboards', 'Computer accessories', 'Gaming equipment'],
    fashion: ['Men\'s clothing', 'Women\'s clothing', 'Shoes', 'Jackets', 'Sportswear', 'Formal wear', 'Bags', 'Jewellery', 'Watches'],
    toiletries: ['Soap & body wash', 'Shampoo & conditioner', 'Toothpaste & oral care', 'Deodorants', 'Skincare products', 'Hair products', 'Feminine hygiene products', 'Grooming products'],
    services: ['Tutoring', 'Graphic design', 'Web design', 'Photography', 'Hair cutting/styling', 'Delivery services', 'Tech support']
};
let activeCategory = 'food';
let productCards = [];
let searchTerm = '';

function toValue(value) {
    return value.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '');
}

function formatListingPrice(product) {
    return product.listing === 'free' ? 'Free' : formatCurrency(product.price);
}

function addProductToCart(product) {
    const existingItem = cart.find((item) => item.id === product.id);

    if (existingItem) {
        existingItem.quantity += 1;
    } else {
        cart.push({
            id: product.id,
            name: product.name,
            image: product.image,
            price: product.price,
            quantity: 1
        });
    }

    saveCart();
    renderCart();
    openCart();
}

function renderProducts() {
    productContainer.innerHTML = products.map((product) => {
        const soldOut = product.availability === 'sold-out';
        return `
            <article class="pro"
                data-product-id="${product.id}"
                data-category="${product.category}"
                data-subcategory="${product.subcategory}"
                data-condition="${product.condition}"
                data-price="${product.price}"
                data-seller="${product.seller}"
                data-delivery="${product.delivery}"
                data-availability="${product.availability}"
                data-location="${product.location}"
                data-listing="${product.listing}">
                <img src="${product.image}" alt="${product.name}">
                <button class="wishlist-toggle" type="button" data-product-id="${product.id}" data-product-name="${product.name}" aria-label="Add ${product.name} to wishlist" aria-pressed="false">
                    <i class="fa-solid fa-heart"></i>
                </button>
                <div class="description">
                    <span>${product.sellerName}</span>
                    <h5>${product.name}</h5>
                    <div class="star" aria-label="5 out of 5 stars">
                        <i class="fas fa-star"></i><i class="fas fa-star"></i><i class="fas fa-star"></i><i class="fas fa-star"></i><i class="fas fa-star"></i>
                    </div>
                    <h4>${formatListingPrice(product)}</h4>
                    <button class="cart-btn" type="button" ${soldOut ? 'disabled' : ''}>${soldOut ? 'Sold Out' : 'Add to Cart'}</button>
                </div>
            </article>
        `;
    }).join('');

    productCards = [...productContainer.querySelectorAll('.pro')];
    productCards.forEach((card, index) => {
        card.querySelector('.cart-btn').addEventListener('click', () => addProductToCart(products[index]));
        card.querySelector('.wishlist-toggle').addEventListener('click', () => toggleWishlist(products[index].id));
    });
    updateWishlistButtons();
}

function populateSubcategories() {
    subcategoryFilter.innerHTML = '<option value="">All subcategories</option>';
    subcategories[activeCategory].forEach((subcategory) => {
        const option = document.createElement('option');
        option.value = toValue(subcategory);
        option.textContent = subcategory;
        subcategoryFilter.appendChild(option);
    });
}

function getSelectedValues(filterName) {
    return [...filterInputs]
        .filter((input) => input.dataset.filter === filterName && input.checked)
        .map((input) => input.value);
}

function matchesPriceRange(price, ranges) {
    if (ranges.length === 0) return true;

    return ranges.some((range) => {
        if (range === 'under-50') return price < 50;
        if (range === '50-100') return price >= 50 && price <= 100;
        if (range === '100-250') return price > 100 && price <= 250;
        if (range === '250-500') return price > 250 && price <= 500;
        if (range === '500-1000') return price > 500 && price <= 1000;
        if (range === 'above-1000') return price > 1000;
        return false;
    });
}

function matchesFilterGroup(card, filterName) {
    const selectedValues = getSelectedValues(filterName);
    return selectedValues.length === 0 || selectedValues.includes(card.dataset[filterName]);
}

function matchesSearch(card) {
    if (!searchTerm) return true;

    const product = products.find((item) => item.id === card.dataset.productId);
    if (!product) return false;

    const searchableText = [
        product.name,
        product.sellerName,
        categoryNames[product.category],
        subcategories[product.category].find((name) => toValue(name) === product.subcategory),
        product.condition,
        product.seller,
        product.delivery,
        product.location,
        product.listing
    ].filter(Boolean).join(' ').toLowerCase();

    return searchableText.includes(searchTerm);
}

function applyMarketplaceFilters() {
    let visibleCount = 0;

    productCards.forEach((card) => {
        const price = Number(card.dataset.price);
        const matches = (searchTerm || card.dataset.category === activeCategory)
            && matchesSearch(card)
            && (!subcategoryFilter.value || card.dataset.subcategory === subcategoryFilter.value)
            && matchesFilterGroup(card, 'condition')
            && matchesPriceRange(price, getSelectedValues('price'))
            && matchesFilterGroup(card, 'seller')
            && matchesFilterGroup(card, 'delivery')
            && matchesFilterGroup(card, 'availability')
            && matchesFilterGroup(card, 'location')
            && matchesFilterGroup(card, 'listing');

        card.hidden = !matches;
        if (matches) visibleCount += 1;
    });

    resultsCount.textContent = `${visibleCount} ${visibleCount === 1 ? 'product' : 'products'}`;
    activeCategoryTitle.textContent = searchTerm ? `Search results for "${searchInput.value.trim()}"` : categoryNames[activeCategory];
    noResults.hidden = visibleCount !== 0;
    productContainer.scrollLeft = 0;
}

categoryTabs.forEach((tab) => {
    tab.addEventListener('click', () => {
        activeCategory = tab.dataset.category;
        categoryTabs.forEach((categoryTab) => categoryTab.classList.toggle('active', categoryTab === tab));
        searchTerm = '';
        searchInput.value = '';
        subcategoryFilter.value = '';
        populateSubcategories();
        applyMarketplaceFilters();
    });
});

searchForm.addEventListener('submit', (event) => {
    event.preventDefault();
    searchTerm = searchInput.value.trim().toLowerCase();
    applyMarketplaceFilters();
    document.getElementById('product1').scrollIntoView({ behavior: 'auto', block: 'start' });
    history.replaceState(null, '', '#product1');
});

searchInput.addEventListener('input', () => {
    searchTerm = searchInput.value.trim().toLowerCase();
    applyMarketplaceFilters();
});

filterInputs.forEach((input) => input.addEventListener('change', applyMarketplaceFilters));
subcategoryFilter.addEventListener('change', applyMarketplaceFilters);

clearFiltersButton.addEventListener('click', () => {
    filterInputs.forEach((input) => {
        input.checked = false;
    });
    subcategoryFilter.value = '';
    applyMarketplaceFilters();
});

function openFilters() {
    filterPanel.classList.add('open');
    filterPanel.setAttribute('aria-hidden', 'false');
    filterToggle.setAttribute('aria-expanded', 'true');
    filterOverlay.hidden = false;
    document.body.classList.add('filters-open');
    filterClose.focus();
}

function closeFilters() {
    filterPanel.classList.remove('open');
    filterPanel.setAttribute('aria-hidden', 'true');
    filterToggle.setAttribute('aria-expanded', 'false');
    filterOverlay.hidden = true;
    document.body.classList.remove('filters-open');
}

filterToggle.addEventListener('click', openFilters);
filterClose.addEventListener('click', closeFilters);
filterOverlay.addEventListener('click', closeFilters);

document.querySelector('.carousel-button.previous').addEventListener('click', () => {
    productContainer.scrollBy({ left: -productContainer.clientWidth * 0.8, behavior: 'smooth' });
});

document.querySelector('.carousel-button.next').addEventListener('click', () => {
    productContainer.scrollBy({ left: productContainer.clientWidth * 0.8, behavior: 'smooth' });
});

cartItems.addEventListener('click', (event) => {
    const actionButton = event.target.closest('[data-action]');
    if (!actionButton) return;

    const cartItem = actionButton.closest('.cart-item');
    const item = cart.find((entry) => entry.id === cartItem.dataset.cartId);
    if (!item) return;

    if (actionButton.dataset.action === 'increase') item.quantity += 1;
    if (actionButton.dataset.action === 'decrease') item.quantity -= 1;
    if (actionButton.dataset.action === 'remove' || item.quantity <= 0) {
        cart = cart.filter((entry) => entry.id !== item.id);
    }

    saveCart();
    renderCart();
});

wishlistItems.addEventListener('click', (event) => {
    const wishlistItem = event.target.closest('.wishlist-item');
    if (!wishlistItem) return;

    const product = products.find((item) => item.id === wishlistItem.dataset.wishlistId);
    if (!product) return;

    if (event.target.closest('.wishlist-remove')) {
        toggleWishlist(product.id);
    }

    if (event.target.closest('.wishlist-add-cart') && product.availability !== 'sold-out') {
        closeWishlist();
        addProductToCart(product);
    }
});

document.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape') return;
    if (!signInModal.hidden) closeSignIn();
    else if (wishlistDrawer.classList.contains('open')) closeWishlist();
    else if (!checkoutModal.hidden) closeCheckout();
    else if (filterPanel.classList.contains('open')) closeFilters();
    else if (cartDrawer.classList.contains('open')) closeCart();
});

renderAccount();
renderProducts();
renderWishlist();
updateWishlistButtons();
populateSubcategories();
applyMarketplaceFilters();
renderCart();
