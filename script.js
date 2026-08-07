/**
 * script.js — GitHub Pages compatible, plain JS
 *
 * Behavior summary:
 * - Attempts to fetch("menu.json") (relative path).
 * - If fetch succeeds and contains menus[today], uses that data.
 * - If fetch fails (e.g. file://) or menu.json missing today's key, falls back to
 *   inline JSON embedded in index.html (menu-json-inline).
 * - Renders premium cards for the categories:
 *     Veg Curry, Dry Sabji or Side Dish, Dal, Non-Veg Curry, Add-Ons
 * - Splits comma-separated values into trimmed non-empty bullets.
 * - Displays "Not Available Today" in a lighter color for empty categories.
 * - Shows "Today's <Meal> Menu is not updated yet." if every category for that meal is blank.
 * - Displays a "Last updated" timestamp using browser time.
 * - Modular, well-commented, minimal DOM changes for performance.
 */

/* global UI element references */
const MENU_JSON_PATH = 'menu.json';
const menuEl = document.getElementById('menu');
const skeletonsEl = document.getElementById('skeletons');
const loaderEl = document.getElementById('loader');
const menuEmpty = document.getElementById('menu-empty');
const searchInput = document.getElementById('menu-search');
const tabLunch = document.getElementById('tab-lunch');
const tabDinner = document.getElementById('tab-dinner');
const categoriesContainer = document.getElementById('categories');
const yearEl = document.getElementById('year');
const dateEl = document.getElementById('current-date');
const mainEl = document.getElementById('main');
const siteHeader = document.querySelector('.site-header');

/* state */
let menusData = null;
let currentDayMenu = null;
let activeMeal = 'lunch'; // 'lunch' default
let todayKey = getTodayKey();
const tomorrowDate = new Date();
tomorrowDate.setDate(tomorrowDate.getDate() + 1);
const tomorrowKey = getDateKey(tomorrowDate);
let selectedDateKey = todayKey;

let revealObserver = null;

/* preferred category order (ensures consistent card order) */
const CATEGORY_ORDER = [
  "Veg Curry",
  "Dry Sabji or Side Dish",
  "Dal",
  "Non-Veg Curry",
  "Add-Ons"
];

/* small helpers */
function getDateKey(date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function getTodayKey() {
  const d = new Date();
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
}
function formatDateTime(d) {
  return d.toLocaleString(undefined, { year:'numeric', month:'short', day:'numeric', hour:'2-digit', minute:'2-digit', second:'2-digit' });
}
function formatDateShort(d) {
  return d.toLocaleDateString(undefined, { weekday:'short', year:'numeric', month:'short', day:'numeric' });
}
function splitItems(raw) {
  if (raw === undefined || raw === null) return [];
  return String(raw).split(',').map(s => s.trim()).filter(Boolean);
}
function capitalizeFirst(s) { return s ? s.charAt(0).toUpperCase() + s.slice(1) : s; }
function emojiForCategory(cat) {
  const map = { 'Veg Curry':'🥦', 'Dry Sabji or Side Dish':'🥘', 'Dal':'🍲', 'Non-Veg Curry':'🍗', 'Add-Ons':'🧂' };
  return map[cat] || '🍽️';
}
function getGradientFor(cat) {
  const map = {
    'Veg Curry': 'linear-gradient(135deg,#10b981,#34d399)',
    'Dry Sabji or Side Dish': 'linear-gradient(135deg,#f97316,#fb7185)',
    'Dal': 'linear-gradient(135deg,#f59e0b,#f97316)',
    'Non-Veg Curry': 'linear-gradient(135deg,#ef4444,#f97316)',
    'Add-Ons': 'linear-gradient(135deg,#7c3aed,#a78bfa)'
  };
  return map[cat] || 'linear-gradient(135deg,#111827,#0b1220)';
}

/* adjust main padding to avoid header overlap (mobile fix)
   Reduced default gap: cap the padding so extremely tall headers don't create huge empty space.
*/
function adjustMainPadding() {
  if (!mainEl || !siteHeader) return;
  try {
    const h = Math.ceil(siteHeader.getBoundingClientRect().height);
    // Add a small extra gap (2px) so content doesn't touch the header, but cap at 140px
    const padding = Math.min(h + 2, 140);
    mainEl.style.paddingTop = `${padding}px`;
  } catch (e) {
    // ignore
  }
}

let _resizeTimer = null;
function scheduleAdjustMainPadding() {
  clearTimeout(_resizeTimer);
  _resizeTimer = setTimeout(adjustMainPadding, 100);
}

/* ripple on interactive elements (delegated) */
document.addEventListener('pointerdown', (e) => {
  const btn = e.target.closest('.ripple');
  if (!btn) return;
  const rect = btn.getBoundingClientRect();
  const span = document.createElement('span');
  span.className = 'ripple-el';
  const size = Math.max(rect.width, rect.height) * 0.9;
  span.style.width = span.style.height = `${size}px`;
  const x = e.clientX - rect.left - size / 2;
  const y = e.clientY - rect.top - size / 2;
  span.style.left = `${x}px`;
  span.style.top = `${y}px`;
  btn.appendChild(span);
  span.addEventListener('animationend', () => span.remove(), { once: true });
}, { passive: true });

/* wire tabs */
tabLunch.addEventListener('click', () => switchMeal('lunch', tabLunch));
tabDinner.addEventListener('click', () => switchMeal('dinner', tabDinner));
// debounce search to reduce re-renders
let _searchTimer = null;
searchInput.addEventListener('input', () => {
  clearTimeout(_searchTimer);
  _searchTimer = setTimeout(() => renderMenuForActiveMeal(), 180);
});

/* initial header timestamps */
if (yearEl) yearEl.textContent = new Date().getFullYear();
if (dateEl) dateEl.textContent = formatDateShort(new Date());

/* startup */
document.addEventListener('DOMContentLoaded', init);
window.addEventListener('resize', scheduleAdjustMainPadding);
window.addEventListener('orientationchange', scheduleAdjustMainPadding);

/* Initialize: fetch menu.json or use inline fallback */
async function init() {
  showLoader(true);
  showSkeletons(true, 6);
  try {
    // Try to fetch external menu.json (works on GitHub Pages)
    const res = await fetch(MENU_JSON_PATH, { cache: 'no-store' });
    if (res.ok) {
      const obj = await res.json();
      if (obj && typeof obj.menus === 'object') {
        menusData = obj.menus;
      }
    }
  } catch (err) {
    // fetch failed (likely file://). We'll fall back below.
    menusData = null;
  }

  // Fallback: try to read inline JSON from <script id="menu-json-inline">
  if (!menusData) {
    try {
      const inline = document.getElementById('menu-json-inline');
      if (inline) {
        const parsed = JSON.parse(inline.textContent);
        if (parsed && typeof parsed.menus === 'object') {
          menusData = parsed.menus;
        }
      }
    } catch (err) {
      menusData = null;
    }
  }

  // Load the currently selected date (Today by default).
  currentDayMenu = menusData && menusData[selectedDateKey]
    ? menusData[selectedDateKey]
    : null;

  // Build category chips (if data exists)
  buildCategoryChips();

  // Prepare reveal observer
  setupRevealObserver();

  // Ensure main padding is correct (fix mobile header overlap)
  adjustMainPadding();

  // Render initially with fade
  await delay(120);
  renderMenuWithFade();

  showLoader(false);
  showSkeletons(false);
}

/* UI utilities */
function showLoader(visible) {
  if (!loaderEl) return;
  loaderEl.style.display = visible ? 'block' : 'none';
  loaderEl.setAttribute('aria-hidden', visible ? 'false' : 'true');
}
function showSkeletons(show, count = 6) {
  if (!skeletonsEl) return;
  skeletonsEl.innerHTML = '';
  if (!show) {
    skeletonsEl.style.display = 'none';
    return;
  }
  skeletonsEl.style.display = 'grid';
  for (let i=0;i<count;i++){
    const sk = document.createElement('div');
    sk.className = 'skeleton to-reveal';
    sk.innerHTML = `<div class="skele-media"></div><div class="skele-body"><div class="skel-line"></div><div class="skel-line skel-short"></div></div>`;
    skeletonsEl.appendChild(sk);
  }
  requestAnimationFrame(()=>skeletonsEl.querySelectorAll('.to-reveal').forEach(el=>el.classList.add('revealed')));
}

/* Build category chips (per active meal) */
function buildCategoryChips(){
  categoriesContainer.innerHTML = '';
  if (!currentDayMenu) return;

  // Determine meal object based on activeMeal
  const mealKey = activeMeal.toLowerCase();
  const mealObj = currentDayMenu[mealKey] || currentDayMenu[capitalizeFirst(mealKey)] || null;
  if (!mealObj || typeof mealObj !== 'object') return;

  const keys = Array.from(new Set([
    ...CATEGORY_ORDER.filter(k=>k in mealObj),
    ...Object.keys(mealObj)
  ]));

  // Create an "All" button first to show all categories
  const allBtn = document.createElement('button');
  allBtn.type = 'button';
  allBtn.className = 'category-btn ripple';
  allBtn.textContent = 'All';
  allBtn.setAttribute('data-cat', 'All');
  allBtn.setAttribute('aria-pressed', 'true'); // default selected
  allBtn.addEventListener('click', () => {
    Array.from(categoriesContainer.children).forEach(c => c.setAttribute('aria-pressed','false'));
    allBtn.setAttribute('aria-pressed','true');
    renderMenuForActiveMeal(null); // show all
    allBtn.focus();
  });
  categoriesContainer.appendChild(allBtn);

  keys.forEach(k=>{
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'category-btn ripple';
    btn.textContent = k;
    btn.setAttribute('data-cat', k);
    btn.setAttribute('aria-pressed', 'false');
    btn.addEventListener('click', () => {
      Array.from(categoriesContainer.children).forEach(c => c.setAttribute('aria-pressed','false'));
      btn.setAttribute('aria-pressed','true');
      renderMenuForActiveMeal(k);
      btn.focus();
    });
    categoriesContainer.appendChild(btn);
  });
}

/* Fade switch when changing meals */
async function renderMenuWithFade() {
  if (!menuEl) return;
  menuEl.classList.add('fade-out');
  await delay(220);
  renderMenuForActiveMeal();
  menuEl.classList.remove('fade-out');
  requestAnimationFrame(() => {
    menuEl.classList.add('fade-in');
    setTimeout(()=>menuEl.classList.remove('fade-in'),420);
  });
  // header height might change after rendering, adjust padding
  scheduleAdjustMainPadding();
}

/* Main rendering function for the active meal */
function renderMenuForActiveMeal(categoryFilter = null) {
  clearMenuArea();

  if (!currentDayMenu) {
    showGlobalNotUpdated();
    return;
  }

  // support JSON where meals can be nested by 'lunch'/'dinner' or capitalized keys
  const mealKey = activeMeal.toLowerCase();
  let mealObj = null;
  if (mealKey in currentDayMenu) mealObj = currentDayMenu[mealKey];
  else if (capitalizeFirst(mealKey) in currentDayMenu) mealObj = currentDayMenu[capitalizeFirst(mealKey)];
  else {
    // If not nested, maybe the day menu is already the meal object
    mealObj = currentDayMenu;
  }

  if (!mealObj || typeof mealObj !== 'object') {
    const note = document.createElement('div');
    note.className = 'empty-state';
    note.textContent = `${getSelectedDateLabel()} ${capitalizeFirst(activeMeal)} Menu is not updated yet.`;
    menuEl.appendChild(note);
    appendLastUpdated();
    return;
  }

  // categories to render
  const categories = Array.from(new Set([...CATEGORY_ORDER.filter(c=>c in mealObj), ...Object.keys(mealObj)]));

  // apply filter if set
  const toRender = categoryFilter ? categories.filter(c => c === categoryFilter) : categories;

  // check all blank
  const allBlank = toRender.every(cat => {
    const raw = mealObj[cat];
    return !raw || String(raw).trim() === '';
  });

  if (allBlank) {
    const msg = document.createElement('div');
    msg.className = 'empty-state';
    msg.textContent = `${getSelectedDateLabel()} ${capitalizeFirst(activeMeal)} Menu is not updated yet.`;
    menuEl.appendChild(msg);
    appendLastUpdated();
    return;
  }

  // render cards
  toRender.forEach(cat => {
    const raw = mealObj[cat] ?? '';
    const items = splitItems(raw);
    const card = buildCard(cat, items);
    menuEl.appendChild(card);
    if (revealObserver) revealObserver.observe(card);
  });

  appendLastUpdated();
  // adjust padding after content rendered
  scheduleAdjustMainPadding();
}

/* Build a premium card element */
function buildCard(categoryName, items) {
  const section = document.createElement('section');
  section.className = 'card to-reveal';
  section.setAttribute('aria-label', categoryName);
  section.tabIndex = 0;

  const media = document.createElement('div');
  media.className = 'card-media';
  const emoji = document.createElement('div');
  emoji.className = 'card-emoji';
  emoji.textContent = emojiForCategory(categoryName);
  media.style.background = getGradientFor(categoryName);
  media.appendChild(emoji);
  section.appendChild(media);

  const content = document.createElement('div');
  content.className = 'card-content';
  const titleRow = document.createElement('div');
  titleRow.className = 'card-title';
  const h3 = document.createElement('h3');
  h3.textContent = categoryName;
  titleRow.appendChild(h3);
  content.appendChild(titleRow);

  if (!items || items.length === 0) {
    const na = document.createElement('div');
    na.className = 'card-desc not-available';
    na.textContent = 'Not Available Today';
    content.appendChild(na);
  } else {
    const ul = document.createElement('ul');
    ul.className = 'menu-list';
    // optionally filter by search input
    const search = (searchInput.value || '').trim().toLowerCase();
    const visible = search ? items.filter(it => it.toLowerCase().includes(search)) : items;
    if (visible.length === 0) {
      const filteredNote = document.createElement('div');
      filteredNote.className = 'card-desc not-available';
      filteredNote.textContent = 'No items match your search.';
      content.appendChild(filteredNote);
    } else {
      visible.forEach(it => {
        const li = document.createElement('li');
        li.className = 'menu-item';
        li.textContent = it;
        ul.appendChild(li);
      });
      content.appendChild(ul);
    }
  }

  section.appendChild(content);
  return section;
}

/* Last updated footer */
function appendLastUpdated() {
  const existing = menuEl.querySelector('.menu-footer');
  if (existing) existing.remove();
  const footer = document.createElement('div');
  footer.className = 'menu-footer';
  footer.textContent = '';
  // footer.textContent = `Last updated: ${formatDateTime(new Date())}`;
  menuEl.appendChild(footer);
}

/* reveal observer for scroll animations */
function setupRevealObserver() {
  if (revealObserver) revealObserver.disconnect();
  revealObserver = new IntersectionObserver((entries) => {
    entries.forEach(entry => {
      if (entry.isIntersecting) {
        entry.target.classList.add('revealed');
        revealObserver.unobserve(entry.target);
      }
    });
  }, { threshold: 0.12 });
}

/* clear area */
function clearMenuArea() {
  if (revealObserver) revealObserver.disconnect();
  menuEl.innerHTML = '';
  menuEmpty.hidden = true;
}

/* global not updated */
function getSelectedDateLabel() {
  if (selectedDateKey === tomorrowKey) return "Tomorrow's";
  if (selectedDateKey === todayKey) return "Today's";
  return formatDateShortFromKey(selectedDateKey);
}

function formatDateShortFromKey(key) {
  const parts = key.split('-').map(Number);
  if (parts.length !== 3 || parts.some(Number.isNaN)) return "Selected";
  const d = new Date(parts[0], parts[1] - 1, parts[2]);
  return d.toLocaleDateString(undefined, {
    weekday: 'short',
    day: 'numeric',
    month: 'short'
  });
}

function showGlobalNotUpdated() {
  clearMenuArea();
  const msg = document.createElement('div');
  msg.className = 'empty-state';
  msg.textContent = `${getSelectedDateLabel()} Menu is not updated yet.`;
  menuEl.appendChild(msg);
  appendLastUpdated();
}

/* generic delay */
function delay(ms){ return new Promise(res=>setTimeout(res, ms)); }

/* switch meals */
function switchMeal(meal, btn) {
  if (activeMeal === meal) return;
  activeMeal = meal;
  tabLunch.setAttribute('aria-pressed', activeMeal === 'lunch' ? 'true' : 'false');
  tabDinner.setAttribute('aria-pressed', activeMeal === 'dinner' ? 'true' : 'false');
  Array.from(categoriesContainer?.children || []).forEach(c => c.setAttribute('aria-pressed','false'));
  // rebuild category chips for the selected meal
  buildCategoryChips();
  renderMenuWithFade();
}

/* small utility */
function delaySync(ms) { return new Promise(r => setTimeout(r, ms)); }

/* expose a global re-render helper (optional) */
window.BURMANS = {
  reRender: () => renderMenuWithFade()
};


/* Today / Tomorrow menu selector */
function formatMenuSelectorDate(date) {
  return date.toLocaleDateString(undefined, {
    weekday: 'short',
    day: 'numeric',
    month: 'short'
  });
}

function updateDateSelectorUI() {
  const todayButton = document.getElementById('today-menu-button');
  const tomorrowButton = document.getElementById('tomorrow-menu-button');
  if (!todayButton || !tomorrowButton) return;

  const todaySelected = selectedDateKey === todayKey;
  todayButton.classList.toggle('active', todaySelected);
  tomorrowButton.classList.toggle('active', !todaySelected);
  todayButton.setAttribute('aria-pressed', todaySelected ? 'true' : 'false');
  tomorrowButton.setAttribute('aria-pressed', todaySelected ? 'false' : 'true');
}

function initializeMenuDateSelector() {
  const todayButton = document.getElementById('today-menu-button');
  const tomorrowButton = document.getElementById('tomorrow-menu-button');
  const todayDateEl = document.getElementById('today-menu-date');
  const tomorrowDateEl = document.getElementById('tomorrow-menu-date');

  if (!todayButton || !tomorrowButton) return;

  const today = new Date();
  const tomorrow = new Date(today);
  tomorrow.setDate(tomorrow.getDate() + 1);

  if (todayDateEl) todayDateEl.textContent = formatMenuSelectorDate(today);
  if (tomorrowDateEl) tomorrowDateEl.textContent = formatMenuSelectorDate(tomorrow);

  todayButton.addEventListener('click', () => selectMenuDate(todayKey));
  tomorrowButton.addEventListener('click', () => selectMenuDate(tomorrowKey));

  updateDateSelectorUI();
}

async function selectMenuDate(dateKey) {
  if (selectedDateKey === dateKey) return;

  selectedDateKey = dateKey;

  // Load the selected date. If it doesn't exist, currentDayMenu becomes null.
  currentDayMenu = menusData && menusData[selectedDateKey]
    ? menusData[selectedDateKey]
    : null;

  updateDateSelectorUI();

  // Rebuild categories for the newly selected date and render the selected meal.
  buildCategoryChips();
  await renderMenuWithFade();
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', initializeMenuDateSelector);
} else {
  initializeMenuDateSelector();
}
