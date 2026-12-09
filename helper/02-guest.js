let cachedListTierMapVer    = -1;
let cachedListTierMap       = null;

function buildClientGlobalBuckets() {
    if (clientGlobalBuckets) return clientGlobalBuckets;

    const buckets = {};
    RARITIES.forEach(r => {buckets[r.tier] = []});

    for (let i = 0; i < characterPool.length; i++) {
        const c = characterPool[i];
        buckets[c.rarity.tier].push(c);
    }

    RARITIES.forEach(r => {if (buckets[r.tier].length === 0 && characterPool.length > 0) buckets[r.tier].push(characterPool[0])});

    clientGlobalBuckets = buckets;
    return buckets;
}

function getClientCategoryTierMap(bannerType, globalBuckets) {
    if (bannerType === "LIST") {
        if (cachedListTierMap && cachedListTierMapVer === clientAnilistEligibleVer) return cachedListTierMap;

        cachedListTierMap       = buildClientTierMapFromKeys(anilistEligibleKeys, globalBuckets);
        cachedListTierMapVer    = clientAnilistEligibleVer;

        return cachedListTierMap;
    }

    const active = THEMED_BANNERS[bannerType]?.active;

    if (!active)            return null;
    if (!active._tierMap)   active._tierMap = buildClientTierMapFromKeys(active.eligibleKeys, globalBuckets);

    return active._tierMap;
}

function buildClientTierMapFromKeys(eligibleKeys, globalBuckets) {
    const tierMap = {};
    RARITIES.forEach(r => { tierMap[r.tier] = []; });

    for (const k of eligibleKeys) {
        const c = characterMap.get(k);
        if (c) tierMap[c.rarity.tier].push(c);
    }

    RARITIES.forEach((r, idx) => {
        if (tierMap[r.tier].length > 0) return;

        for (let d = idx + 1; d < RARITIES.length; d++) {if (tierMap[RARITIES[d].tier].length > 0) {
            tierMap[r.tier] = tierMap[RARITIES[d].tier];
            return;
        }}

        tierMap[r.tier] = globalBuckets[r.tier];
    });

    return tierMap;
}

function selectClientRarityTier(guaranteeTier, customRarities = RARITIES) {
    const allowed = guaranteeTier === "A" ? GUARANTEED_A_PLUS : (guaranteeTier === "B" ? GUARANTEED_B_PLUS : null);

    if (allowed) {
        const eligible      = customRarities.filter(r => allowed.has(r.tier));
        const totalWeight   = eligible.reduce((sum, r) => sum + r.spawn, 0);
        const rand          = Math.random() * totalWeight;
        let cumulative      = 0;

        for (const r of eligible) {
            cumulative += r.spawn;
            if (rand < cumulative) return r.tier;
        }

        return guaranteeTier;
    }

    const rand      = Math.random();
    let cumulative  = 0;
    let selected    = customRarities[customRarities.length - 1].tier;

    for (const r of customRarities) {
        cumulative += r.spawn;
        if (rand < cumulative) { selected = r.tier; break; }
    }

    return selected;
}

function handleGuestGachaAction(payload) {
    const action        = payload.action;
    const rolledResults = [];

    if (action === "SUMMON") {
        const bannerType    = payload.bannerType || "STANDARD";
        const isThemed      = ALL_THEMED_KEYS.includes(bannerType);
        const isListBanner  = bannerType === "LIST";

        if (isThemed        && !THEMED_BANNERS[bannerType]?.active)                     return null;
        if (isListBanner    && (!anilistUsername || anilistEligibleKeys.size === 0))    return null;

        const isHOF             = bannerType === "HOF";
        const customRarities    = isHOF ? HOF_RARITIES : RARITIES;
        const globalBuckets     = buildClientGlobalBuckets();
        const categoryTierMap   = (isThemed || isListBanner) ? getClientCategoryTierMap(bannerType, globalBuckets) : null;
        const todayJst          = activeDailyJstDate || getCurrentJstDate();
        let activeFiftyKey      = null;

        if (isThemed) {
            const themedSelection = fiftyFifty.THEMED?.[bannerType];
            if (themedSelection?.date === todayJst) activeFiftyKey = themedSelection.uniqueKey;
        } else activeFiftyKey = fiftyFifty[bannerType] || null;

        let activeFiftyChar = activeFiftyKey ? characterMap.get(activeFiftyKey) : null;

        if (activeFiftyChar && (!FIFTY_FIFTY_TIERS.has(activeFiftyChar.rarity.tier) || (inventory[activeFiftyKey] || 0) >= 6)) {
            activeFiftyChar = null;

            if (isThemed) delete    fiftyFifty.THEMED[bannerType];
            else                    fiftyFifty[bannerType] = null;
        }

        for (let i = 0; i < 10; i++) {
            const guaranteeTier     = i === 0 ? (isHOF ? "A" : "B") : null;
            const isCategorySlot    = Boolean(categoryTierMap && (isListBanner || i < 5));
            const tier              = selectClientRarityTier(guaranteeTier, customRarities);
            const pool              = isCategorySlot ? categoryTierMap[tier] : globalBuckets[tier];

            let chosen;

            if (activeFiftyChar && activeFiftyChar.rarity.tier === tier && (inventory[activeFiftyChar.uniqueKey] || 0) < 6 && Math.random() < 0.5)  chosen = activeFiftyChar;
            else                                                                                                                                    chosen = pool[Math.floor(Math.random() * pool.length)];

            const prevCount             = inventory[chosen.uniqueKey] || 0;
            const isMaxed               = prevCount >= 6;
            const autoSoldStars         = isMaxed ? chosen.rarity.sellValue : 0;
            const count                 = isMaxed ? prevCount : prevCount + 1;
            inventory[chosen.uniqueKey] = count;

            if (activeFiftyChar && chosen.uniqueKey === activeFiftyChar.uniqueKey && count >= 6) {
                activeFiftyChar = null;

                if (isThemed)   delete fiftyFifty.THEMED[bannerType];
                else            fiftyFifty[bannerType] = null;
            }

            if (AUTO_LOCK_TIERS.has(tier)) lockedCards.add(chosen.uniqueKey);

            const sparkKey = isThemed ? "THEMED" : bannerType;
            sparkPoints[sparkKey] = (sparkPoints[sparkKey] || 0) + 1;

            if      (isThemed)      THEMED_BANNERS[bannerType].pulls++;
            else if (isListBanner)  listPulls++;
            else if (isHOF)         hofPulls++;
            else                    totalPulls++;

            rolledResults.push({uniqueKey: chosen.uniqueKey, occurrenceCount: count, autoSoldStars});
        }
    } else if (action === "SELL") {
        const key = payload.uniqueKey;

        if (inventory[key] > 0 && !lockedCards.has(key)) {
            delete inventory[key];
            for (const [slotId, assignedKey] of Object.entries(playerDeck)) {if (assignedKey === key) delete playerDeck[slotId]}
        }
    } else if (action === "SELL_ALL") {
        for (const [key,    count]          of Object.entries(inventory))   if (count > 0 && !lockedCards.has(key)) delete inventory    [key];
        for (const [slotId, assignedKey]    of Object.entries(playerDeck))  if (!inventory[assignedKey])            delete playerDeck   [slotId];
    } else if (action === "SAVE_DECK") playerDeck = payload.deck && typeof payload.deck === "object" ? {...payload.deck} : {};
    else if (action === "SPARK") {
        const {bannerType, uniqueKey}   = payload;
        const char                      = characterMap.get(uniqueKey);
        const sparkKey                  = ALL_THEMED_KEYS.includes(bannerType) ? "THEMED" : bannerType;

        if (!char || (inventory[uniqueKey] || 0) >= 6)              return null;
        if (!isCharacterSparkableInBanner(char, bannerType))        return null;
        if ((sparkPoints[sparkKey] || 0) < char.rarity.sparkCost)   return null;

        sparkPoints[sparkKey]   -=  char.rarity.sparkCost;
        inventory[uniqueKey]    =   (inventory[uniqueKey] || 0) + 1;

        lockedCards.add(uniqueKey);
    } else if (action === "SET_FIFTY_FIFTY") {
        const {bannerType, uniqueKey}   = payload;
        const isThemed                  = ALL_THEMED_KEYS.includes(bannerType);

        if (!uniqueKey) {
            if (isThemed)   delete fiftyFifty.THEMED[bannerType];
            else            fiftyFifty[bannerType] = null;
        } else {
            const char = characterMap.get(uniqueKey);

            if (!char || (inventory[uniqueKey] || 0) >= 6)          return null;
            if (!FIFTY_FIFTY_TIERS.has(char.rarity.tier))           return null;
            if (!isCharacterEligibleForBanner(char, bannerType))    return null;

            if (isThemed) {fiftyFifty.THEMED[bannerType] = {
                    date        : activeDailyJstDate || getCurrentJstDate(),
                    uniqueKey   : uniqueKey
            }} else fiftyFifty[bannerType] = uniqueKey;
        }
    } else if (action === "TOGGLE_LOCK") {
        const key = payload.uniqueKey;

        if (inventory[key]) {
            if (lockedCards.has(key))   lockedCards.delete  (key);
            else                        lockedCards.add     (key);
        }
    }

    if (action === "TOGGLE_LOCK") {
        const hasLockFilter = getCheckedValues("#filter-lock-group").size > 0;
        renderInventory(!hasLockFilter);
    } else {
        updateStarsUI               ();
        updateSparkButtonsUI        ();
        updateFiftyFiftyButtonsUI   ();
        renderInventory             ();
    }

    return {rolledResults};
}

let actionInFlight  = false;
let lockInFlight    = false;
let sellInFlight    = false;

function updateLockButtonsUI() {document.querySelectorAll(".lock-card-btn").forEach(btn => {btn.disabled = lockInFlight})}

function updateSellButtonsUI() {
    document.querySelectorAll(".sell-card-btn").forEach(btn => {
        const key       = btn.getAttribute("data-sell-key");
        btn.disabled    = sellInFlight || (key ? lockedCards.has(key) : false);
    });

    updateSellAllUI();
}

async function handleGuestLinkAnilist(username) {
    const query = `
        query ($userName: String) {
            MediaListCollection(userName: $userName, type: ANIME, status_in: [CURRENT, COMPLETED]) {
                user {name}
                lists {entries {mediaId}}
            }
        }
    `;

    const res = await fetch("https://graphql.anilist.co", {
        method  : "POST",
        headers : { "Content-Type": "application/json", "Accept": "application/json" },
        body    : JSON.stringify({query, variables: {userName: username}})
    });

    const json = await res.json().catch(() => null);

    if (!res.ok || json?.errors || !json?.data?.MediaListCollection) {
        showAlertModal(json?.errors?.[0]?.message || "Could not fetch AniList user list", "AniList");
        return null;
    }

    const collection    = json.data.MediaListCollection;
    const ids           = new Set();

    for (const list of collection.lists || []) {for (const entry of list.entries || []) if (entry?.mediaId) ids.add(normalizeId(entry.mediaId))}

    anilistUsername         = collection.user?.name || username;
    viewerAnilistUsername   = anilistUsername;
    anilistAnimeIds         = ids;

    rebuildAnilistEligibleKeys  ();
    applyDailyBanners           (lastDailyBannersPayload || getClientDailyBanners());
    updateHeaderProfileUI       ();
    renderInventory             ();

    if (lastResults.length > 0 && !document.getElementById("results-section").classList.contains("hidden")) renderResults(lastResults, false, lastBannerType);
    return {ok: true};
}

async function sendGachaAction(payload) {
    if (!currentUser) {
        if (!databaseReady)                     return null;
        if (payload.action === "LINK_ANILIST")  return await handleGuestLinkAnilist(payload.anilistUsername);

        return handleGuestGachaAction(payload);
    }

    const isBackgroundSync = payload.action === "QUIZ_MISSION_PROGRESS" || payload.action === "TABI_ANSWER";

    if (!isBackgroundSync) {
        if (actionInFlight) return null;
        actionInFlight = true;

        updateStarsUI               ();
        updateSparkButtonsUI        ();
        updateFiftyFiftyButtonsUI   ();
    }

    try {
        const {data, error} = await sb.functions.invoke("AniGacha-Japan", {body: payload});

        if (error || data?.error) {
            let serverMsg   = data?.error;
            let statusInfo  = "";

            if (!serverMsg && error?.context) {
                if (typeof error.context.text === "function") {
                    const status = error.context.status;
                    if (status) statusInfo = `HTTP ${status}`;

                    const rawText = await error.context.text().catch(() => "");

                    if (rawText) {
                        try {
                            const parsed    = JSON.parse(rawText);
                            serverMsg       = parsed?.error || parsed?.message || rawText;
                        } catch {serverMsg  = rawText.slice(0, 160);}
                    }
                } else if (error.context.message) serverMsg = error.context.message;
            }

            const detail    = serverMsg || error?.message || "Unknown error";
            const prefix    = [payload.action, statusInfo].filter(Boolean).join(" • ");
            const fullMsg   = `${prefix}: ${detail}`;

            console.error("Server action failed:", fullMsg, error);
            if (payload.action !== "INIT") showAlertModal(fullMsg, "Error");
            return null;
        }

        if (data.dailyBanners) {
            lastDailyBannersPayload = data.dailyBanners;
            if (data.dailyBanners.jstDate) activeDailyJstDate = data.dailyBanners.jstDate;
        }

        if (data.save) applySaveState(data.save);
        else {
            if (typeof data.stars               === "number")   stars               = data.stars;
            if (typeof data.lastDailyStarsDate  === "string")   lastDailyStarsDate  = data.lastDailyStarsDate;
            if (Array.isArray(data.lockedCards))                lockedCards         = new Set(data.lockedCards);
            if (data.soldKey && inventory[data.soldKey])        delete inventory[data.soldKey];
            if (data.deck && typeof data.deck   === "object")   playerDeck          = {...data.deck};

            if (data.fiftyFifty && typeof data.fiftyFifty === "object") fiftyFifty = {
                STANDARD    : data.fiftyFifty.STANDARD  || null,
                HOF         : data.fiftyFifty.HOF       || null,
                LIST        : data.fiftyFifty.LIST      || null,
                THEMED      : data.fiftyFifty.THEMED    || {}
            };

            if (typeof data.stars === "number" || typeof data.lastDailyStarsDate === "string") updateStarsUI();

            if (data.casinoDailyBet && typeof data.casinoDailyBet === "object") {
                casinoDailyBet = {...data.casinoDailyBet};
                if (data.casinoDailyBet.date) activeDailyJstDate = data.casinoDailyBet.date;
            }

            if (data.tabiDaily || data.tabiWeekly) {
                if (typeof tabiApplyState === "function" && payload.action !== "TABI_ANSWER") tabiApplyState(data, false);
            } else if (data.dailyBanners) applyDailyBanners(data.dailyBanners);
        }

        return data;
    } finally {if (!isBackgroundSync) {
        actionInFlight = false;

        updateStarsUI               ();
        updateSparkButtonsUI        ();
        updateFiftyFiftyButtonsUI   ();
    }}
}

const ALL_THEMED_KEYS = Object.keys(THEMED_BANNERS);
ALL_THEMED_KEYS.forEach(key => document.getElementById(THEMED_BANNERS[key].cardElId).classList.add("hidden"));