async function loadSharedCollection(target, {pushHistory = false, fallbackRedirect = !pushHistory} = {}) {
    const reqBody = {action: "GET_SHARED_PROFILE"};

    if      (typeof target === "string")    reqBody.userId      = target;
    else if (target?.userId)                reqBody.userId      = target.userId;
    else if (target?.username)              reqBody.username    = target.username;

    const {data, error} = await sb.functions.invoke("AniGacha-Japan", {body: reqBody});

    if (error || !data?.profile) {
        const onClose = fallbackRedirect ? () => {window.location.href = window.location.origin + window.location.pathname} : null;
        showAlertModal("Could not load shared collection; link or username may be invalid", "Share", onClose);

        return false;
    }

    isSharedView = true;

    if (activeSparkBanner)      exitSparkMode       ();
    if (activeFiftyFiftyBanner) exitFiftyFiftyMode  ();

    document.getElementById("results-section")?.        classList.add("hidden");
    document.getElementById("share-collection-btn")?.   classList.add("hidden");

    const profile   = data.profile;
    inventory       = profile.inventory                 || {};
    lockedCards     = new Set(profile.lockedCards       || []);
    playerDeck      = profile.deck && typeof profile.deck === "object" && !Array.isArray(profile.deck) ? {...profile.deck} : {};
    anilistUsername = profile.anilistUsername           || null;
    anilistAnimeIds = new Set((profile.anilistAnimeIds  || []).map(v => normalizeId(v)).filter(Boolean));
    currentPage     = 1;

    rebuildAnilistEligibleKeys();

    const topSection = document.getElementById("gacha-top-section");

    topSection.classList.add    ("hidden");
    topSection.classList.remove ("flex", "lg:grid");

    document.getElementById("deck-builder-btn")?.   classList.remove    ("hidden");
    document.getElementById("sell-all-btn").        classList.add       ("hidden");
    document.getElementById("filter-own-section")?. classList.add       ("hidden");

    const sharedBanner  = document.getElementById("shared-view-banner");
    const playerLabel   = profile.displayName || "Player";

    sharedBanner.classList.remove("hidden");
    document.getElementById("shared-username").textContent = playerLabel;

    const deckBtn = document.getElementById("deck-builder-btn");

    if (deckBtn) {
        deckBtn.setAttribute("data-tooltip-title",  "Deck Collection");
        deckBtn.setAttribute("aria-label",          "Deck Collection");
        deckBtn.setAttribute("title",               `See ${playerLabel}'s 56-card deck`);
    }

    const anilistLink = document.getElementById("shared-anilist-link");

    if (anilistUsername) {
        anilistLink.textContent = `AniList: ${anilistUsername}`;
        anilistLink.href        = `https://anilist.co/user/${encodeURIComponent(anilistUsername)}`;

        anilistLink.classList.remove("hidden");
    } else {
        anilistLink.textContent = "";
        anilistLink.href        = "#";

        anilistLink.classList.add("hidden");
    }

    const frame         = document.getElementById("shared-photo-frame");
    const img           = document.getElementById("shared-photo-img");
    const placeholder   = document.getElementById("shared-photo-placeholder");
    const photo         = profile.profilePhoto;
    frame.className     = `w-10 h-10 sm:w-14 sm:h-14 rounded-lg sm:rounded-xl overflow-hidden ${getRarityBgClass(photo?.tier)} ${getRarityBorderClass(photo?.tier)} flex items-center justify-center shrink-0`;
    const char          = photo?.uniqueKey ? characterMap.get(photo.uniqueKey) : null;

    if (char && char.imageUrl) {
        img.src             = char.imageUrl;
        img.style.cssText   = buildPhotoTransformStyle(photo);

        img         .classList.remove   ("hidden");
        placeholder .classList.add      ("hidden");
    } else {
        img.src             = "";
        img.style.cssText   = "";

        img         .classList.add      ("hidden");
        placeholder .classList.remove   ("hidden");
    }

    if (pushHistory) {
        const nextQuery = profile.displayName ? `?user=${encodeURIComponent(profile.displayName)}` : profile.userId ? `?share=${encodeURIComponent(profile.userId)}` : "";
        if (nextQuery) window.history.pushState({}, "", `${window.location.origin}${window.location.pathname}${nextQuery}`);
    }

    if (typeof syncPageNavigation === "function") syncPageNavigation("SHARED");

    renderInventory();
    window.scrollTo({top: 0, behavior: "instant"});

    return true;
}

async function exitSharedCollection() {
    isSharedView = false;

    const cleanUrl = window.location.origin + window.location.pathname;
    window.history.replaceState({}, "", cleanUrl);

    document.getElementById("shared-view-banner")?.classList.add("hidden");
    const deckBtn = document.getElementById("deck-builder-btn");

    if (deckBtn) {
        deckBtn.classList.remove("hidden");

        deckBtn.setAttribute("data-tooltip-title",  "Deck Builder");
        deckBtn.setAttribute("aria-label",          "Deck Builder");
        deckBtn.setAttribute("title",               "Construct a 56-card deck from characters you own");
    }

    document.getElementById("filter-own-section")?.classList.remove("hidden");
    const topSection = document.getElementById("gacha-top-section");

    topSection?.classList.remove    ("hidden");
    topSection?.classList.add       ("flex", "lg:grid");

    if      (typeof closeCasinoPage     === "function") closeCasinoPage     ();
    else if (typeof syncPageNavigation  === "function") syncPageNavigation  ("HOME");

    window.scrollTo({top: 0, behavior: "instant"});

    if (currentUser) {
        document.getElementById("share-collection-btn")?.classList.remove("hidden");
        document.querySelectorAll('#filter-own-group input[type="checkbox"]').forEach(cb => {cb.checked = cb.value === "OWNED"});

        await sendGachaAction({action: "INIT", discordName});
    } else {
        applySaveState({
            stars                       : 0,
            inventory                   : {},
            lockedCards                 : [],
            sparkPoints                 : {STANDARD: 0, THEMED: 0, HOF: 0, LIST: 0},
            fiftyFifty                  : {STANDARD: null, HOF: null, LIST: null, THEMED: null},
            totalPulls                  : 0,
            hofPulls                    : 0,
            listPulls                   : 0,
            themedPulls                 : {ERA: 0, FRANCHISE: 0, GENRE: 0, SOURCE: 0, STUDIO: 0, TAG: 0},
            lastDailyStarsDate          : null,
            lastFreeSummonDate          : null,
            profilePhoto                : null,
            displayName                 : null,
            lastNameChangeJstYear       : null,
            anilistUsername             : null,
            anilistAnimeIds             : [],
            linkedAnilistHistory        : [],
            lastAnilistChangeJstYear    : null,
            deck                        : {}
        });

        if (databaseReady) applyDailyBanners(getClientDailyBanners());
        hintBannerSwipe();
    }
}

const shareModal = document.getElementById("share-modal");

document.getElementById("share-collection-btn")?.addEventListener("click", async () => {
    if (!currentUser || !shareModal) return;
    const shareUrl = `${window.location.origin}${window.location.pathname}?share=${encodeURIComponent(currentUser.id)}`;

    try {
        await navigator.clipboard.writeText(shareUrl);
        shareModal.classList.remove("hidden");
    } catch {prompt("Copy your collection share link:", shareUrl)}
});

shareModal?.addEventListener("click", (e) => {if (e.target === shareModal) shareModal.classList.add("hidden")});

const playerSearchModal     = document.getElementById("player-search-modal");
const playerSearchInput     = document.getElementById("player-search-input");
const playerSearchResults   = document.getElementById("player-search-results");
let playerSearchDebounceId  = null;
let playerSearchSeq         = 0;
let playerSearchItems       = [];
let playerSearchActiveIdx   = -1;

function closePlayerSearchModal() {playerSearchModal?.classList.add("hidden")}

function renderPlayerSearchMessage(msg) {
    if (!playerSearchResults) return;
    playerSearchResults.innerHTML = `<div class="py-4 text-center text-xs text-slate-500 dark:text-slate-400">${escapeHTML(msg)}</div>`;
}

const PLAYER_SEARCH_ACTIVE_CLASSES      = ["bg-indigo-600/15",      "dark:bg-indigo-500/20",    "border-indigo-500/40"];
const PLAYER_SEARCH_INACTIVE_CLASSES    = ["border-transparent",    "hover:bg-slate-100",       "dark:hover:bg-slate-800"];

function updatePlayerSearchHighlight(nextIdx) {
    if (!playerSearchResults) return;

    if (playerSearchActiveIdx >= 0) {
        const prevBtn = playerSearchResults.querySelector(`[data-player-idx="${playerSearchActiveIdx}"]`);

        if (prevBtn) {
            prevBtn.classList.remove    (...PLAYER_SEARCH_ACTIVE_CLASSES);
            prevBtn.classList.add       (...PLAYER_SEARCH_INACTIVE_CLASSES);
        }
    }

    playerSearchActiveIdx = nextIdx;

    if (playerSearchActiveIdx >= 0) {
        const nextBtn = playerSearchResults.querySelector(`[data-player-idx="${playerSearchActiveIdx}"]`);

        if (nextBtn) {
            nextBtn.classList.remove    (...PLAYER_SEARCH_INACTIVE_CLASSES);
            nextBtn.classList.add       (...PLAYER_SEARCH_ACTIVE_CLASSES);
            nextBtn.scrollIntoView      ({block: "nearest"});
        }
    }
}

function renderPlayerSearchList() {
    if (!playerSearchResults) return;

    if (!playerSearchItems.length) {
        renderPlayerSearchMessage("No players found");
        return;
    }

    playerSearchResults.innerHTML = playerSearchItems.map((p, idx) => {
        const photo         = p.profilePhoto;
        const char          = photo?.uniqueKey ? characterMap.get(photo.uniqueKey) : null;
        const frameClass    = `w-8 h-8 rounded-lg overflow-hidden ${getRarityBgClass(photo?.tier)} ${getRarityBorderClass(photo?.tier)} flex items-center justify-center shrink-0`;

        const avatarHtml = char && char.imageUrl
            ? `<img src="${escapeHTML(char.imageUrl)}" alt="${escapeHTML(p.displayName)}" loading="lazy" decoding="async" style="${escapeHTML(buildPhotoTransformStyle(photo))}" class="w-full h-full object-cover object-top pointer-events-none" />`
            : `<span class="text-[10px] font-bold text-slate-500 dark:text-slate-400">?</span>`;

        const activeCls     = idx === playerSearchActiveIdx ? PLAYER_SEARCH_ACTIVE_CLASSES.join(" ") : PLAYER_SEARCH_INACTIVE_CLASSES.join(" ");
        const anilistHtml   = p.anilistUsername ? `<div class="text-[11px] text-[#02A9FF] truncate leading-tight">AniList: ${escapeHTML(p.anilistUsername)}</div>` : "";

        return `
            <button type="button" data-player-idx="${idx}"
                class="w-full p-1.5 rounded-lg border flex items-center gap-2.5 text-left transition-colors ${activeCls}">
                <span class="${frameClass}">${avatarHtml}</span>
                <span class="min-w-0 flex-1">
                    <div class="text-xs font-bold text-slate-900 dark:text-white truncate leading-tight">${escapeHTML(p.displayName)}</div>
                    ${anilistHtml}
                </span>
            </button>
        `;
    }).join("");
}

async function runPlayerSearch(query) {
    const seq = ++playerSearchSeq;
    renderPlayerSearchMessage("Searching...");

    const {data, error} = await sb.functions.invoke("AniGacha-Japan", {body: {action: "SEARCH_PLAYERS", query}});
    if (seq !== playerSearchSeq) return;

    if (error || !Array.isArray(data?.players)) {
        playerSearchItems       = [];
        playerSearchActiveIdx   = -1;

        renderPlayerSearchMessage("Could not search players");
        return;
    }

    playerSearchItems       = data.players;
    playerSearchActiveIdx   = -1;

    renderPlayerSearchList();
}

async function navigateToSearchedPlayer(player) {
    if (!player) return;

    closePlayerSearchModal();
    await loadSharedCollection({userId: player.userId, username: player.displayName}, {pushHistory: true, fallbackRedirect: false});
}

document.getElementById("player-search-btn")?.addEventListener("click", () => {
    if (!databaseReady || !playerSearchModal || !playerSearchInput) return;

    playerSearchInput.value = "";
    playerSearchItems       = [];
    playerSearchActiveIdx   = -1;

    playerSearchModal.classList .remove ("hidden");
    playerSearchInput           .focus  ();

    runPlayerSearch("");
});

playerSearchModal?.addEventListener("click", (e) => {if (e.target === playerSearchModal) closePlayerSearchModal()});

playerSearchInput?.addEventListener("input", () => {
    clearTimeout(playerSearchDebounceId);

    const q = playerSearchInput.value.trim();
    playerSearchDebounceId = setTimeout(() => {runPlayerSearch(q)}, 200);
});

playerSearchInput?.addEventListener("keydown", async (e) => {
    if (e.key === "ArrowDown") {
        if (!playerSearchItems.length) return;
        e.preventDefault();

        updatePlayerSearchHighlight((playerSearchActiveIdx + 1) % playerSearchItems.length);
        return;
    }

    if (e.key === "ArrowUp") {
        if (!playerSearchItems.length) return;
        e.preventDefault();

        updatePlayerSearchHighlight(playerSearchActiveIdx <= 0 ? playerSearchItems.length - 1 : playerSearchActiveIdx - 1);
        return;
    }

    if (e.key === "Enter") {
        e.preventDefault();

        if (playerSearchActiveIdx >= 0 && playerSearchItems[playerSearchActiveIdx]) {
            await navigateToSearchedPlayer(playerSearchItems[playerSearchActiveIdx]);
            return;
        }

        const raw = playerSearchInput.value.trim();

        if (raw) {
            closePlayerSearchModal();
            await loadSharedCollection({username: raw}, {pushHistory: true, fallbackRedirect: false});
        }
    }
});

playerSearchResults?.addEventListener("click", async (e) => {
    const btn = e.target.closest("[data-player-idx]");
    if (!btn) return;

    const idx = Number(btn.getAttribute("data-player-idx"));
    if (Number.isInteger(idx) && playerSearchItems[idx]) await navigateToSearchedPlayer(playerSearchItems[idx]);
});

window.addEventListener("popstate", async () => {
    if (!databaseReady) return;

    const params    = new URLSearchParams(window.location.search);
    const nextId    = params.get("share")?. trim() || null;
    const nextUser  = params.get("user")?.  trim() || null;

    if      (nextId)        await loadSharedCollection({userId: nextId},        {pushHistory: false, fallbackRedirect: false});
    else if (nextUser)      await loadSharedCollection({username: nextUser},    {pushHistory: false, fallbackRedirect: false});
    else if (isSharedView)  await exitSharedCollection();
});

async function loadCloudSave(user) {
    currentUser = user;
    discordName = user.user_metadata?.full_name || user.user_metadata?.name || "Account";

    document.getElementById("header-username").textContent = displayName || discordName;

    document.getElementById("header-logged-out")    .classList.add      ("hidden");
    document.getElementById("header-logged-in")     .classList.remove   ("hidden");

    if (!isSharedView) document.getElementById("share-collection-btn").classList.remove("hidden");
    await sendGachaAction({action: "INIT", discordName});
}

sb.auth.onAuthStateChange((event, session) => {
    if (session?.user) {
        const isSameUser    = currentUser?.id === session.user.id;
        currentUser         = session.user;

        if (event === "TOKEN_REFRESHED" && isSameUser)  return;
        if (databaseReady)                              loadCloudSave(session.user);
    } else {
        currentUser         = null;
        activeDailyJstDate  = null;

        if (typeof aniQuizAbortToHome === "function") aniQuizAbortToHome();

        document.getElementById("header-logged-in")     .classList.add      ("hidden");
        document.getElementById("header-logged-out")    .classList.remove   ("hidden");
        document.getElementById("share-collection-btn") .classList.add      ("hidden");
        document.getElementById("photo-modal")          .classList.add      ("hidden");

        if (isSharedView) {
            viewerAnilistUsername   = null;
            displayName             = null;
            profilePhoto            = null;

            updateHeaderProfileUI   ();
            updateStarsUI           ();

            return;
        }

        document.getElementById("results-section").classList.add("hidden");

        if (activeSparkBanner)      exitSparkMode       ();
        if (activeFiftyFiftyBanner) exitFiftyFiftyMode  ();

        document.querySelectorAll('#filter-own-group input[type="checkbox"]').forEach(cb => {cb.checked = false});

        applySaveState({
            stars                       : 0,
            inventory                   : {},
            lockedCards                 : [],
            sparkPoints                 : {STANDARD: 0, ERA: 0, FRANCHISE: 0, GENRE: 0, SOURCE: 0, STUDIO: 0, TAG: 0, HOF: 0, LIST: 0},
            fiftyFifty                  : {STANDARD: null, HOF: null, LIST: null, THEMED: null},
            totalPulls                  : 0,
            hofPulls                    : 0,
            listPulls                   : 0,
            themedPulls                 : {ERA: 0, FRANCHISE: 0, GENRE: 0, SOURCE: 0, STUDIO: 0, TAG: 0},
            lastDailyStarsDate          : null,
            lastFreeSummonDate          : null,
            profilePhoto                : null,
            displayName                 : null,
            lastNameChangeJstYear       : null,
            anilistUsername             : null,
            anilistAnimeIds             : [],
            linkedAnilistHistory        : [],
            lastAnilistChangeJstYear    : null,
            casinoDailyBet              : null
        });

        if (typeof tabiState !== "undefined") {
            tabiState           = null;
            tabiTrainingState   = null;
            tabiWeeklyState     = null;
        }

        if (databaseReady) {
            applyDailyBanners(getClientDailyBanners());
            if (typeof tabiRender === "function") tabiRender();
        }
    }
});

initDatabase();