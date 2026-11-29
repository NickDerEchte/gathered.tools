const defaultFeedUrl = "/data/v2.json";
const serviceFeed = "/data/service.json";

// --- STATE MANAGEMENT ---
let activeFeedUrls = JSON.parse(localStorage.getItem('gathered_feeds_v2')) || [defaultFeedUrl, serviceFeed];
let loadedFeedsMetadata = [];
let allLoadedTools = [];
let activeFilter = null; // kept for compatibility (not used for tags now)
let activeTags = []; // array of selected tags, most-recent-first
let activePricing = null;
let activeFeedUrl = null;
let activeNameQuery = null; // tool-name search text (from the search field)
let pendingFeedUrl = null;
let pendingFeedMeta = null;

// --- CORE LOGIC ---
async function initApp() {
    // Show loading screen
    const loadingScreen = document.getElementById('loading-screen');
    loadingScreen.style.display = 'flex';
    loadingScreen.style.opacity = '1';

    // Run the fetch AND a minimum 1-second delay concurrently
    const fetchPromise = fetchAllFeeds(activeFeedUrls);
    const minimumDelay = new Promise(resolve => setTimeout(resolve, 1300));

    // Wait for both to finish
    const [fetchResult] = await Promise.all([fetchPromise, minimumDelay]);

    allLoadedTools = fetchResult.allTools;
    loadedFeedsMetadata = fetchResult.feedsMetadata;

    renderTools();
    renderSettingsList();
    await handleAddFeedQuery();

    // Hide loading screen smoothly
    loadingScreen.style.opacity = '0';
    setTimeout(() => {
        loadingScreen.style.display = 'none';
        // Show welcome popup only after loading animation is finished
        if (typeof showWelcomePopupIfNeeded === 'function') {
            showWelcomePopupIfNeeded();
        }
    }, 300);
}

async function fetchAllFeeds(urls) {
    let allTools = [];
    let feedsMetadata = [];

    try {
        const responses = await Promise.all(urls.map(url => fetch(url).catch(e => null)));

        for (let i = 0; i < responses.length; i++) {
            const response = responses[i];
            const feedUrl = urls[i];

            if (!response || !response.ok) continue;

            const data = await response.json();

            if (data["tooldata-version"] === "v2" || data["tooldata-version"] === "v2.1" || data["tooldata-version"] === "v3") {
                // Attach _feedUrl to each tool for sorting later
                const toolsWithFeed = data.tools.map(tool => ({ ...tool, _feedUrl: feedUrl }));
                allTools = allTools.concat(toolsWithFeed);
                feedsMetadata.push({
                    url: feedUrl,
                    name: data["feed-name"],
                    author: data["feed-author"],
                    authorSrc: data["feed-author-src"],
                    icon: data["feed-icon"] || 'data/fallback.jpg',
                    updated: data["updated"] || 'Unknown',
                    version: data["tooldata-version"] || 'v2',
                    description: data["feed-description"] || '',
                    banner: data["feed-banner"] || '',
                    infoLink: data["feed-info-link"] || ''
                });
            }
        }
        return {
            allTools,
            feedsMetadata
        };
    } catch (error) {
        console.error("Critical error fetching feeds:", error);
        return {
            allTools: [],
            feedsMetadata: []
        };
    }
}


// name (:

function credits() {
    console.log(`%c
███╗   ██╗██╗ ██████╗██╗  ██╗                 
████╗  ██║██║██╔════╝██║ ██╔╝                 
██╔██╗ ██║██║██║     █████╔╝                  
██║╚██╗██║██║██║     ██╔═██╗                  
██║ ╚████║██║╚██████╗██║  ██╗                 
╚═╝  ╚═══╝╚═╝ ╚═════╝╚═╝  ╚═╝                 
%c                                              
███████╗██╗ ██████╗ ███╗   ██╗███████╗██████╗ 
██╔════╝██║██╔════╝ ████╗  ██║██╔════╝██╔══██╗
█████╗  ██║██║  ███╗██╔██╗ ██║█████╗  ██████╔╝
██╔══╝  ██║██║   ██║██║╚██╗██║██╔══╝  ██╔══██╗
██║     ██║╚██████╔╝██║ ╚████║███████╗██║  ██║
╚═╝     ╚═╝ ╚═════╝ ╚═╝  ╚═══╝╚══════╝╚═╝  ╚═╝
%c
(c) 2026 gathered.tools by Nick Figner. All rights reserved. nickfigner.com
%c`,

   "color: #28AFD4; font-family: monospace;", 
   "color: #28afd494; font-family: monospace;", 
   "background-color: #222317; color: #606140; font-family: monospace; font-weight: bold;", 
   "");
}

window.onload = credits;


// --- FILTERING LOGIC ---
function setFilter(type, value) {
    if (type === 'tag') {
        const container = document.getElementById('tag-selector');

        // FLIP: capture positions before DOM change
        const beforeRects = {};
        if (container) {
            Array.from(container.children).forEach(btn => {
                beforeRects[btn.textContent] = btn.getBoundingClientRect();
            });
        }

        // toggle tag in activeTags (keep most-recent-first)
        const existing = activeTags.indexOf(value);
        if (existing > -1) {
            activeTags.splice(existing, 1);
        } else {
            activeTags.unshift(value);
        }

        // Re-render selector and tools
        renderTools();

        // FLIP: animate from previous positions to new ones
        requestAnimationFrame(() => {
            const containerAfter = document.getElementById('tag-selector');
            if (!containerAfter) return;
            Array.from(containerAfter.children).forEach(btn => {
                const tag = btn.textContent;
                const before = beforeRects[tag];
                if (!before) return;
                const after = btn.getBoundingClientRect();
                const dx = before.left - after.left;
                const dy = before.top - after.top;
                if (dx === 0 && dy === 0) return;
                btn.style.transition = 'none';
                btn.style.transform = `translate(${dx}px, ${dy}px)`;
                // force layout
                btn.getBoundingClientRect();
                btn.style.transition = 'transform 320ms cubic-bezier(.2,.9,.2,1)';
                btn.style.transform = '';
                btn.addEventListener('transitionend', function cleanup() {
                    btn.style.transition = '';
                    btn.style.transform = '';
                    btn.removeEventListener('transitionend', cleanup);
                });
            });
        });

        // keep page at top so user sees filter change
        window.scrollTo({
            top: 0,
            behavior: 'smooth'
        });
        return;
    }

    if (type === 'pricing') {
        // single pricing filter - toggle
        if (activePricing === value) activePricing = null;
        else activePricing = value;
        // clear tags when switching to pricing? keep both active (allow combined filtering)
        renderTools();
        window.scrollTo({
            top: 0,
            behavior: 'smooth'
        });
        return;
    }

    if (type === 'name') {
        const q = (value || '').trim();
        activeNameQuery = q || null; // empty value clears the search
        renderTools();
        window.scrollTo({
            top: 0,
            behavior: 'smooth'
        });
        return;
    }

    if (type === 'feed') {
        if (activeFeedUrl === value) activeFeedUrl = null;
        else activeFeedUrl = value;
        renderTools();
        window.scrollTo({
            top: 0,
            behavior: 'smooth'
        });
        return;
    }

    // fallback (preserve compatibility)
    activeFilter = {
        type,
        value
    };
    renderTools();
    window.scrollTo({
        top: 0,
        behavior: 'smooth'
    });
}

function clearFilter() {
    activeTags = [];
    activePricing = null;
    activeFeedUrl = null;
    activeNameQuery = null;
    activeFilter = null;
    renderTools();
}

// Render a tag selector bar at the top sorted by frequency (desc)
function renderTagSelector() {
    const container = document.getElementById('tag-selector');
    if (!container) return;

    const counts = getTagCounts();

    // Sort tags by frequency, but keep selected tags (activeTags) first in their selected order
    const remaining = Object.keys(counts).filter(t => !activeTags.includes(t)).sort((a, b) => counts[b] - counts[a]);
    const tags = [...activeTags.filter(t => counts[t]), ...remaining];

    if (tags.length === 0) {
        container.innerHTML = '';
        return;
    }

    container.innerHTML = tags.map(tag => {
        const selected = activeTags.includes(tag);
        const safeTag = tag.replace(/'/g, "\\'");
        return `<button class="tag-selector-pill ${selected ? 'selected' : ''}" onclick="setFilter('tag', '${safeTag}')">${tag}${selected ? '<img src="data/close.svg" class="pill-close" alt="remove">' : ''}</button>`;
    }).join('');
}

// Render a price selector bar (single selection) sorted by frequency
function renderPriceSelector() {
    const container = document.getElementById('price-selector');
    if (!container) return;

    const counts = getPricingCounts();
    const prices = Object.keys(counts).sort((a, b) => counts[b] - counts[a]);

    if (prices.length === 0) {
        container.innerHTML = '';
        return;
    }

    container.innerHTML = prices.map(p => {
        const selected = activePricing === p;
        const safe = p.replace(/'/g, "\\'");
        return `<button class="price-pill ${selected ? 'selected' : ''}" onclick="setFilter('pricing', '${safe}')">${p} <span style="opacity:.7;margin-left:6px">(${counts[p]})</span></button>`;
    }).join('');
}

function renderFeedSelector() {
    const container = document.getElementById('feed-selector');
    if (!container) return;

    const visibleFeeds = loadedFeedsMetadata.filter(feed => feed.url !== serviceFeed);
    if (visibleFeeds.length <= 1) {
        container.innerHTML = '';
        return;
    }

    container.innerHTML = visibleFeeds.map(feed => {
        const selected = activeFeedUrl === feed.url ? 'selected' : '';
        const safeUrl = feed.url.replace(/'/g, "\\'");
        const icon = feed.icon || 'data/fallback.jpg';
        const name = feed.name || 'Feed';
        return `<button class="feed-selector-pill ${selected}" onclick="setFilter('feed', '${safeUrl}')"><img src="${icon}" class="feed-selector-pill-icon" alt="${name}"><span>${name}</span></button>`;
    }).join('');
}

function getPricingCounts() {
    const counts = {};
    allLoadedTools.forEach(tool => {
        const p = (tool.pricing || 'Unknown');
        counts[p] = (counts[p] || 0) + 1;
    });
    return counts;
}

// Helper: return counts map of all tags
function getTagCounts() {
    const counts = {};
    allLoadedTools.forEach(tool => {
        if (!tool.tags) return;
        tool.tags.forEach(t => {
            counts[t] = (counts[t] || 0) + 1;
        });
    });
    return counts;
}

// --- UI RENDERING ---
function renderTools() {
    const grid = document.getElementById('tools-grid');
    const filterContainer = document.getElementById('filter-container');
    grid.innerHTML = '';

    // Prepare filter container: price selector, tag selector on top, then active filter banner
    filterContainer.innerHTML = `
    <div id="feed-selector" class="feed-selector" aria-hidden="false"></div>
    <div id="price-selector" class="price-selector" aria-hidden="false"></div>
    <div style="display:flex;align-items:center;gap:1rem;margin-bottom:0.2rem;">
      <span style="font-size:1.1rem;font-weight:600;opacity:.7;">Select a Tag</span>
      <div id="tag-selector" class="tag-selector" aria-hidden="false"></div>
    </div>
    <div id="active-filter-banner" class="active-filter-banner"></div>
  `;

    // Render feed selector, price selector, then tags
    renderFeedSelector();
    renderPriceSelector();
    renderTagSelector();

    // Wire up search autocomplete (tags + tool names)
    const searchInput = document.getElementById('tag-search');
    const suggestions = document.getElementById('tag-suggestions');
    if (searchInput && suggestions) {
        const closeSuggestions = () => {
            searchInput.value = '';
            suggestions.classList.remove('show');
            suggestions.innerHTML = '';
        };
        const addSuggestion = (label, count, onPick) => {
            const row = document.createElement('div');
            row.className = 'tag-suggestion';
            row.setAttribute('role', 'option');
            row.textContent = label;
            if (count !== null) {
                const c = document.createElement('span');
                c.style.cssText = 'opacity:.6;margin-left:8px';
                c.textContent = `(${count})`;
                row.appendChild(c);
            }
            row._pick = onPick;
            row.addEventListener('click', () => { onPick(); closeSuggestions(); });
            suggestions.appendChild(row);
        };
        const addHeading = text => {
            const h = document.createElement('div');
            h.className = 'suggestion-heading';
            h.textContent = text;
            suggestions.appendChild(h);
        };

        searchInput.oninput = function () {
            const q = this.value.trim().toLowerCase();
            suggestions.innerHTML = '';
            if (q.length === 0) {
                suggestions.classList.remove('show');
                return;
            }

            const counts = getTagCounts();
            const tags = Object.keys(counts).filter(t => t.toLowerCase().includes(q));
            tags.sort((a, b) => counts[b] - counts[a]);

            // Unique tool names that match; names starting with the query come first
            const seen = new Set();
            const tools = allLoadedTools.filter(tool => {
                const name = (tool.name || '').toLowerCase();
                if (!name.includes(q) || seen.has(name)) return false;
                seen.add(name);
                return true;
            });
            tools.sort((a, b) => {
                const aStarts = a.name.toLowerCase().startsWith(q) ? 0 : 1;
                const bStarts = b.name.toLowerCase().startsWith(q) ? 0 : 1;
                return aStarts - bStarts || a.name.localeCompare(b.name);
            });

            if (tags.length === 0 && tools.length === 0) {
                suggestions.classList.remove('show');
                return;
            }

            suggestions.classList.add('show');
            const showHeadings = tags.length > 0 && tools.length > 0;
            if (tags.length) {
                if (showHeadings) addHeading('Tags');
                tags.slice(0, 6).forEach(t => addSuggestion(t, counts[t], () => setFilter('tag', t)));
            }
            if (tools.length) {
                if (showHeadings) addHeading('Tools');
                tools.slice(0, 6).forEach(tool => addSuggestion(tool.name, null, () => setFilter('name', tool.name)));
            }
        };
        // keyboard: Enter selects the first suggestion, or searches tool names for the typed text
        searchInput.onkeydown = function (evt) {
            if (evt.key !== 'Enter') return;
            const first = suggestions.querySelector('.tag-suggestion');
            const typed = this.value.trim();
            if (first && first._pick) first._pick();
            else if (typed) setFilter('name', typed);
            else return;
            closeSuggestions();
            evt.preventDefault();
        };
    }

    // Active Filter Banner
    const activeBanner = document.getElementById('active-filter-banner');
    if (activeNameQuery) {
        activeBanner.innerHTML = '';
        const btn = document.createElement('button');
        btn.className = 'clear-filter-btn';
        btn.onclick = () => setFilter('name', '');
        btn.append('✕ Clear search: ');
        const strong = document.createElement('strong');
        strong.textContent = `"${activeNameQuery}"`;
        btn.appendChild(strong);
        activeBanner.appendChild(btn);
    } else if (activeFilter) {
        const prefix = activeFilter.type === 'pricing' ? 'Price: ' : 'Tag: ';
        activeBanner.innerHTML = `<button class="clear-filter-btn" onclick="clearFilter()">✕ Clear Filter: <strong>${prefix}${activeFilter.value}</strong></button>`;
    } else {
        activeBanner.innerHTML = '';
    }

    // 2. Filter the tools
    let toolsToRender = [...allLoadedTools]; // Copy array

    if (activeFeedUrl) {
        toolsToRender = toolsToRender.filter(tool => tool._feedUrl === activeFeedUrl);
    }

    // Apply active tag filters (multiple) and pricing (if set)
    if (activeTags && activeTags.length > 0) {
        toolsToRender = toolsToRender.filter(tool => {
            if (!tool.tags) return false;
            return activeTags.every(t => tool.tags.includes(t));
        });
    }

    if (activePricing) {
        toolsToRender = toolsToRender.filter(tool => tool.pricing && tool.pricing.toLowerCase() === activePricing.toLowerCase());
    }

    if (activeNameQuery) {
        const q = activeNameQuery.toLowerCase();
        toolsToRender = toolsToRender.filter(tool => (tool.name || '').toLowerCase().includes(q));
    }

    if ((!activeTags || activeTags.length === 0) && !activePricing) {
        // Sort: Highlighted tools first, then by newest feed order, with non-highlighted serviceFeed tools always at the bottom
        toolsToRender.sort((a, b) => {
            if (a.highlight && !b.highlight) return -1;
            if (!a.highlight && b.highlight) return 1;
            // Non-highlighted serviceFeed tools always at the bottom
            const aIsService = !a.highlight && a._feedUrl === serviceFeed;
            const bIsService = !b.highlight && b._feedUrl === serviceFeed;
            if (aIsService && !bIsService) return 1;
            if (!aIsService && bIsService) return -1;
            // Otherwise, sort by newest feed order
            const aFeedIdx = activeFeedUrls.lastIndexOf(a._feedUrl);
            const bFeedIdx = activeFeedUrls.lastIndexOf(b._feedUrl);
            return bFeedIdx - aFeedIdx;
        });
    }

    // 4. Render
    if (toolsToRender.length === 0) {
        grid.innerHTML = '<p>No tools found for this criteria.</p>';
        return;
    }

    toolsToRender.forEach(tool => {
        const imgSrc = tool.image || 'data/fallback.jpg';
        const isHighlighted = tool.highlight === true;

        const card = document.createElement('div');
        // Add the highlighted class if applicable
        card.className = `tool-card ${isHighlighted ? 'highlighted' : ''}`;

        card.innerHTML = `
      
      <div class="tool-content">
      <img src="${imgSrc}" class="tool-img" alt="${tool.name} preview" loading="lazy" onerror="this.src='data/fallback.jpg'">
        <div class="tool-name">${tool.name}</div>
        <div class="tool-desc">${tool.description}</div>
        
        <div class="tool-meta">
          <svg style="width: 16px; height: 16px;" fill="none" viewBox="0 0 24 24" stroke-width="1.5" stroke="currentColor"><path stroke-linecap="round" stroke-linejoin="round" d="M12 6v12m-3-2.818l.879.659c1.171.879 3.07.879 4.242 0 1.172-.879 1.172-2.303 0-3.182C13.536 12.219 12.768 12 12 12c-.725 0-1.45-.22-2.003-.659-1.106-.879-1.106-2.303 0-3.182s2.9-.879 4.006 0l.415.33M21 12a9 9 0 11-18 0 9 9 0 0118 0z" /></svg>
          <span class="filter-pill" onclick="setFilter('pricing', '${tool.pricing}')">${tool.pricing}</span>
        </div>
        
        <div class="tool-meta">
          <svg style="width: 16px; height: 16px;" fill="none" viewBox="0 0 24 24" stroke-width="1.5" stroke="currentColor"><path stroke-linecap="round" stroke-linejoin="round" d="M9.568 3H5.25A2.25 2.25 0 003 5.25v4.318c0 .597.237 1.17.659 1.591l9.581 9.581c.699.699 1.78.872 2.607.33a18.095 18.095 0 005.223-5.223c.542-.827.369-1.908-.33-2.607L11.16 3.66A2.25 2.25 0 009.568 3z" /><path stroke-linecap="round" stroke-linejoin="round" d="M6 6h.008v.008H6V6z" /></svg>
          ${tool.tags.map((tag, idx) => `<span class="filter-pill" onclick="setFilter('tag', '${tag}')">${tag}</span>${idx < tool.tags.length - 1 ? ', ' : ''}`).join('')}
        </div>
        
        <button class="open-btn" style="margin-top: auto;" onclick="window.open('${tool.url}', '_blank')">Open</button>
      </div>
    `;
        grid.appendChild(card);
    });
}

function renderSettingsList() {
    const list = document.getElementById('feeds-list');
    list.innerHTML = '';

    // Sort feeds so serviceFeed is always first
    const sortedFeeds = [...loadedFeedsMetadata].sort((a, b) => {
        if (a.url === serviceFeed) return -1;
        if (b.url === serviceFeed) return 1;
        return 0;
    });

    sortedFeeds.forEach(feed => {
        const item = document.createElement('div');
        item.className = 'feed-item';

        const authorHtml = feed.authorSrc ?
            `<a href="${feed.authorSrc}" target="_blank">${feed.author}</a>` :
            feed.author;

        const versionChip = (feed.version === 'v2' || feed.version === 'v2.1') ? `<span class="version-chip">${feed.version}</span>` : '';

        // Prevent removal of service.json feed
        let removeBtnHtml = '';
        if (feed.url !== serviceFeed) {
            removeBtnHtml = `<button onclick="removeFeed('${feed.url}')" style="background: transparent; border: none; font-size: 1.2rem;"><img src="data/delete.svg" class="icon-buttons"></button>`;
        }

        item.innerHTML = `
      <div class="feed-left">
        <img src="${feed.icon}" class="feed-icon" alt="Feed Icon" onerror="this.src='https://gathered.tools/icon.png'">
        <div class="feed-info">
          <strong>${feed.name} ${versionChip}</strong>
          <span class="feed-meta">by ${authorHtml} &bull; Updated ${feed.updated}</span>
        </div>
      </div>
      ${removeBtnHtml}
    `;
        list.appendChild(item);
    });
}

// --- USER ACTIONS ---
async function fetchFeedData(url) {
    try {
        const res = await fetch(url);
        if (!res.ok) throw new Error(`Fetch failed (${res.status})`);
        return await res.json();
    } catch (err) {
        // Fallback via anonymous proxy for CORS / host restrictions.
        const proxyUrl = `https://api.allorigins.win/raw?url=${encodeURIComponent(url)}`;
        const proxyRes = await fetch(proxyUrl);
        if (!proxyRes.ok) throw err;
        const text = await proxyRes.text();
        return JSON.parse(text);
    }
}

async function addNewFeed() {
    const input = document.getElementById('new-feed-url');
    const url = normalizeFeedUrl(input.value.trim());

    if (!url) return alert("Please enter a URL");
    if (isFeedActive(url)) return alert("Feed already active!");

    try {
        const data = await fetchFeedData(url);
        if (data["tooldata-version"] !== "v2" && data["tooldata-version"] !== "v2.1" && data["tooldata-version"] !== "v3") throw new Error("Not a v2, v2.1, or v3 feed");

        activeFeedUrls.push(url);
        localStorage.setItem('gathered_feeds_v2', JSON.stringify(activeFeedUrls));
        input.value = '';

        // Completely re-initialize the app when a new feed is added
        initApp();
    } catch (err) {
        console.error('Feed add failed:', err);
        alert("Invalid feed! Make sure it is a valid tool data v2 JSON URL and accessible from your browser.");
    }
}

// Same feed on gathered.tools and on a local/dev copy: compare by path, so
// "/data/x.json" and "https://gathered.tools/data/x.json" count as one feed.
function feedKey(feedUrl) {
    try {
        const u = new URL(feedUrl, window.location.origin);
        return (u.hostname === 'gathered.tools' || u.origin === window.location.origin) ? u.pathname : u.href;
    } catch (e) {
        return feedUrl;
    }
}

function isFeedActive(feedUrl) {
    const key = feedKey(feedUrl);
    return activeFeedUrls.some(url => feedKey(url) === key);
}

function normalizeFeedUrl(feedUrl) {
    if (!feedUrl) return feedUrl;
    const trimmed = feedUrl.trim();
    if (/^https?:\/\//i.test(trimmed)) return trimmed;
    if (/^\/\//.test(trimmed)) return window.location.protocol + trimmed;
    if (/^[./]/.test(trimmed)) return trimmed;
    return `https://${trimmed}`;
}

function clearAddFeedQueryParam() {
    const url = new URL(window.location.href);
    url.searchParams.delete('addfeed');
    url.searchParams.delete('addfeedur');
    url.searchParams.delete('addfeedurl');
    window.history.replaceState({}, document.title, url.pathname + url.search);
}

function showAddFeedConfirmation(meta) {
    const modal = document.getElementById('add-feed-confirmation');
    if (!modal) return;
    const modalContent = modal.querySelector('.add-feed-confirmation-content');

    // Set banner and background
    const bannerContainer = document.getElementById('confirm-feed-banner-container');
    const bannerEl = document.getElementById('confirm-feed-banner');
    if (meta.banner) {
        bannerEl.src = meta.banner;
        bannerEl.style.display = 'block';
        bannerContainer.style.display = 'block';
        if (modalContent) modalContent.classList.add('has-banner');
    } else {
        bannerEl.style.display = 'none';
        bannerContainer.style.display = 'none';
        if (modalContent) modalContent.classList.remove('has-banner');
    }

    // Set icon and basic info
    document.getElementById('confirm-feed-icon').src = meta.icon || 'data/fallback.jpg';
    document.getElementById('confirm-feed-name').textContent = meta.name || 'Unknown Feed';
    
    // Set author with link
    const authorEl = document.getElementById('confirm-feed-author');
    authorEl.textContent = meta.author || 'Unknown author';
    authorEl.href = meta.authorSrc || '#';
    
    // Set description
    const descEl = document.getElementById('confirm-feed-description');
    if (meta.description) {
        descEl.textContent = meta.description;
        descEl.style.display = 'block';
    } else {
        descEl.style.display = 'none';
    }
    
    // Set learn more link
    const infoEl = document.getElementById('confirm-feed-info-link');
    if (meta.infoLink) {
        infoEl.href = meta.infoLink;
        infoEl.parentElement.style.display = 'flex';
    } else {
        infoEl.parentElement.style.display = 'none';
    }

    modal.classList.add('show');
    document.body.style.overflow = 'hidden';
}

function closeAddFeedConfirmation() {
    const modal = document.getElementById('add-feed-confirmation');
    if (!modal) return;
    modal.classList.remove('show');
    document.body.style.overflow = '';
    pendingFeedUrl = null;
    pendingFeedMeta = null;
    clearAddFeedQueryParam();
}

async function confirmAddFeed() {
    if (!pendingFeedUrl) return closeAddFeedConfirmation();
    activeFeedUrls.push(pendingFeedUrl);
    localStorage.setItem('gathered_feeds_v2', JSON.stringify(activeFeedUrls));
    closeAddFeedConfirmation();
    await initApp();
}

async function handleAddFeedQuery() {
    const searchParams = new URLSearchParams(window.location.search);
    const rawFeedUrl = searchParams.get('addfeed') || searchParams.get('addfeedur') || searchParams.get('addfeedurl');
    if (!rawFeedUrl) return;

    const feedUrl = normalizeFeedUrl(rawFeedUrl);
    if (isFeedActive(feedUrl)) {
        alert('This feed is already active.');
        clearAddFeedQueryParam();
        return;
    }

    try {
        const data = await fetchFeedData(feedUrl);
        if (data["tooldata-version"] !== "v2" && data["tooldata-version"] !== "v2.1" && data["tooldata-version"] !== "v3") throw new Error('Not a v2, v2.1, or v3 feed');

        pendingFeedUrl = feedUrl;
        pendingFeedMeta = {
            url: feedUrl,
            icon: data['feed-icon'] || 'data/fallback.jpg',
            name: data['feed-name'] || 'Unknown Feed',
            author: data['feed-author'] || 'Unknown author',
            authorSrc: data['feed-author-src'] || '#',
            version: data['tooldata-version'],
            description: data['feed-description'] || '',
            banner: data['feed-banner'] || '',
            infoLink: data['feed-info-link'] || ''
        };
        showAddFeedConfirmation(pendingFeedMeta);
    } catch (err) {
        console.error('Feed preview failed:', err);
        alert('Unable to preview this feed. Please check the URL and make sure it is a valid v2, v2.1, or v3 feed.');
        clearAddFeedQueryParam();
    }
}

function removeFeed(urlToRemove) {
    activeFeedUrls = activeFeedUrls.filter(url => url !== urlToRemove);
    localStorage.setItem('gathered_feeds_v2', JSON.stringify(activeFeedUrls));
    initApp();
}

function toggleModal(show) {
    // Close modal when clicking outside of it
    document.getElementById('settings-modal').addEventListener('click', function (e) {
        if (e.target === this) toggleModal(false);
    });

    const modal = document.getElementById('settings-modal');
    if (show) {
        modal.classList.add('show');
    } else {
        modal.classList.remove('show');
    }
}

// --- BOOTSTRAP ---
document.addEventListener('DOMContentLoaded', initApp);