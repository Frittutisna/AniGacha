async function initDatabase() {
    try {
        const res = await fetch("./supabase/functions/AniGacha-Japan/client-data.json");
        if (!res.ok) throw new Error(`Failed to fetch client-data.json (HTTP ${res.status})`);

        const {animes, chars: rawChars, themedOptions} = await res.json();

        const fallbackRarity        = RARITIES[RARITIES.length - 1];
        const fallbackRarityOrder   = RARITIES.length - 1;
        const fallbackRankOrder     = DECK_RANK_ORDER.get("2") ?? 13;
        const EMPTY_SET             = new Set();
        const EMPTY_ARR             = [];
        const hydratedAnimes        = new Map();

        for (const [id, a] of Object.entries(animes)) {
            const romaji    = a[0];
            const english   = a[1];
            const rawGenres = a[6];
            const rawTags   = a[7];
            const rawStudio = a[8];
            const source    = a[9];

            hydratedAnimes.set(id, {
                animeRomaji         : romaji,
                animeEnglish        : english,
                animeRomajiLower    : romaji    ? romaji    .toLowerCase() : "",
                animeEnglishLower   : english   ? english   .toLowerCase() : "",
                animeCount          : a[10],
                animeDate           : a[3],
                rawDateInt          : a[4],
                animeYear           : a[4] ? Math.floor(a[4] / 10000) : null,
                rootAnimeId         : a[5],
                genres              : rawGenres .length ? new Set(rawGenres)                    : EMPTY_SET,
                tags                : rawTags   .length ? new Set(rawTags)                      : EMPTY_SET,
                studios             : rawStudio .length ? new Set(rawStudio)                    : EMPTY_SET,
                genresLower         : rawGenres .length ? rawGenres .map(g => g.toLowerCase())  : EMPTY_ARR,
                tagsLower           : rawTags   .length ? rawTags   .map(t => t.toLowerCase())  : EMPTY_ARR,
                studiosLower        : rawStudio .length ? rawStudio .map(s => s.toLowerCase())  : EMPTY_ARR,
                source,
                sourceLower         : source ? source.toLowerCase() : ""
            });
        }

        const totalChars    = rawChars.length;
        const chars         = new Array(totalChars);
        const charMap       = new Map();
        const byAnime       = new Map();
        const buckets       = {};

        RARITIES.forEach(r => {buckets[r.tier] = []});

        for (let i = 0; i < totalChars; i++) {
            const [uniqueKey, name, animeId, imgSuffix, count, tier, deckRank, deckSuit] = rawChars[i];

            const a             = animeId   ? hydratedAnimes.get(animeId)                                                               : null;
            const imageUrl      = imgSuffix ? (imgSuffix.startsWith("http") ? imgSuffix : IMAGE_PREFIX + imgSuffix.replace(/^\/+/, "")) : null;
            const rarity        = RARITY_BY_TIER.get(tier) || fallbackRarity;
            const resolvedRank  = deckRank || "2";
            const resolvedSuit  = deckSuit || "Spades";

            const charObj = {
                uniqueKey, name,
                nameLower           : name.toLowerCase(),
                animeId,
                rootAnimeId         : a ? a.rootAnimeId         : animeId,
                animeRomaji         : a ? a.animeRomaji         : null,
                animeEnglish        : a ? a.animeEnglish        : null,
                animeRomajiLower    : a ? a.animeRomajiLower    : "",
                animeEnglishLower   : a ? a.animeEnglishLower   : "",
                imageUrl, count,
                animeCount          : a ? a.animeCount          : 0,
                animeDate           : a ? a.animeDate           : null,
                rawDateInt          : a ? a.rawDateInt          : null,
                animeYear           : a ? a.animeYear           : null,
                genres              : a ? a.genres              : EMPTY_SET,
                tags                : a ? a.tags                : EMPTY_SET,
                studios             : a ? a.studios             : EMPTY_SET,
                genresLower         : a ? a.genresLower         : EMPTY_ARR,
                tagsLower           : a ? a.tagsLower           : EMPTY_ARR,
                studiosLower        : a ? a.studiosLower        : EMPTY_ARR,
                source              : a ? a.source              : null,
                sourceLower         : a ? a.sourceLower         : "",
                rarity,
                rarityOrder         : RARITY_ORDER      .get(rarity.tier)   ?? fallbackRarityOrder,
                deckRank            : resolvedRank,
                deckRankOrder       : DECK_RANK_ORDER   .get(resolvedRank)  ?? fallbackRankOrder,
                deckSuit            : resolvedSuit
            };

            chars[i] = charObj;
            charMap.set(uniqueKey, charObj);
            buckets[rarity.tier].push(charObj);

            if (animeId) {
                let arr = byAnime.get(animeId);

                if (!arr) {
                    arr = [];
                    byAnime.set(animeId, arr);
                }

                arr.push(uniqueKey);
            }
        }

        RARITIES.forEach(r => {if (buckets[r.tier].length === 0 && totalChars > 0) buckets[r.tier].push(chars[0])});

        characterPool       = chars;
        characterMap        = charMap;
        animeToCharKeys     = byAnime;
        allAnimesMap        = hydratedAnimes;
        clientGlobalBuckets = buckets;

        rebuildAnilistEligibleKeys(true);

        ALL_THEMED_KEYS.forEach(key => {
            THEMED_BANNERS[key].allOptions = (themedOptions[key] || []).map(opt => {
                let cachedKeys  = null;
                const entry     = {...opt};

                Object.defineProperty(entry, "eligibleKeys", {
                    enumerable  : true,
                    get         : () => {
                        if (!cachedKeys) {
                            const idxs = entry.idxs || EMPTY_ARR;
                            cachedKeys = new Set();

                            for (let i = 0; i < idxs.length; i++) {
                                const c = chars[idxs[i]];
                                if (c) cachedKeys.add(c.uniqueKey);
                            }
                        }

                        return cachedKeys;
                    }
                });

                return entry;
            });
        });

        databaseReady = true;
        tabiWarmUp();

        if (isSharedView) {
            await loadSharedCollection(sharedUserId ? {userId: sharedUserId} : {username: sharedUsername});

            if (currentUser) await loadCloudSave(currentUser);
            else {
                updateHeaderProfileUI   ();
                updateStarsUI           ();
            }
        } else {
            if (currentUser) await loadCloudSave(currentUser);
            else {
                applyDailyBanners       (getClientDailyBanners());
                updateHeaderProfileUI   ();
                renderInventory         ();
            }

            hintBannerSwipe();
        }
    } catch (err) {
        console.error(err);

        const errorDetailEl = document.getElementById("error-detail");
        if (errorDetailEl) errorDetailEl.textContent = err.message;
    }
}