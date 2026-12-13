import {serve}          from "std/http/server.ts";
import {createClient}   from "@supabase/supabase-js";

const corsHeaders = {
    "Access-Control-Allow-Origin"   :  "*",
    "Access-Control-Allow-Headers"  : "authorization, x-client-info, apikey, content-type",
};

const RARITIES = [
    {tier: "SSR",   spawn: 0.00125, sparkCost: 1000,    sellValue: 256},
    {tier: "SR",    spawn: 0.00250, sparkCost: 600,     sellValue: 128},
    {tier: "S",     spawn: 0.00500, sparkCost: 300,     sellValue: 64},
    {tier: "A",     spawn: 0.02000, sparkCost: 200,     sellValue: 32},
    {tier: "B",     spawn: 0.04000, sparkCost: 100,     sellValue: 16},
    {tier: "C",     spawn: 0.08000, sparkCost: 60,      sellValue: 8},
    {tier: "D",     spawn: 0.16000, sparkCost: 30,      sellValue: 4},
    {tier: "E",     spawn: 0.32000, sparkCost: 20,      sellValue: 2},
    {tier: "F",     spawn: 0.37125, sparkCost: 10,      sellValue: 1},
];

const HOF_RARITIES = RARITIES.map(r => {
    let spawn = r.spawn;

    if (r.tier === "SSR" || r.tier === "SR" || r.tier === "S")  spawn *= 2;
    if (r.tier === "F")                                         spawn -= 0.00875;

    return {...r, spawn};
});

const COSTS = {
    STANDARD    : 80,
    ERA         : 100,
    FRANCHISE   : 100,
    GENRE       : 100,
    SOURCE      : 100,
    STUDIO      : 100,
    TAG         : 100,
    HOF         : 140,
    LIST        : 120
};

const GUARANTEED_B_PLUS = new Set(["SSR", "SR", "S", "A", "B"]);
const GUARANTEED_A_PLUS = new Set(["SSR", "SR", "S", "A"]);
const AUTO_LOCK_TIERS   = new Set(["SSR", "SR", "S"]);
const FIFTY_FIFTY_TIERS = new Set(["SSR", "SR", "S"]);
const VALID_DECK_SUITS  = new Set(["Spades", "Hearts", "Diamonds", "Clubs"]);
const VALID_DECK_RANKS  = new Set(["R", "A", "K", "Q", "J", "10", "9", "8", "7", "6", "5", "4", "3", "2"]);
const THEMED_KEYS       = ["ERA", "FRANCHISE", "GENRE", "SOURCE", "STUDIO", "TAG"];
const rarityInfoMap     = new Map(RARITIES.map(r => [r.tier, r]));
const SERVER_DATA_URL   = "https://frittutisna.github.io/AniGacha/supabase/functions/AniGacha-Japan/server-data.json";
const JST_DATE_FMT      = new Intl.DateTimeFormat("en-CA", {timeZone: "Asia/Tokyo", year: "numeric", month: "2-digit", day: "2-digit"});

let cachedData          = null;
let dataLoadPromise     = null;
let cachedDailyBanners  = null;
let cachedTabiPrompts   = {date: null, prompts: null};

function getGameData() {
    if (cachedData)         return cachedData;
    if (dataLoadPromise)    return dataLoadPromise;

    dataLoadPromise = (async () => {
        try {
            const response = await fetch(SERVER_DATA_URL);
            if (!response.ok) throw new Error(`Failed to load server-data.json from GitHub Pages: (HTTP ${response.status})`)

            const parsed            = await response.json();
            const animesMap         = parsed.animes || {};
            const charList          = parsed.chars;
            const charMap           = new Map();
            const animeToCharKeys   = new Map();
            const globalBuckets     = {};

            RARITIES.forEach(r => globalBuckets[r.tier] = []);

            for (let charIdx = 0; charIdx < charList.length; charIdx++) {
                const [uniqueKey, tier, animeId = null, deckRank = "2", deckSuit = "Spades", name = ""] = charList[charIdx];

                const normAnimeId   = animeId       ? String(animeId).trim()                    :   null;
                const animeMeta     = normAnimeId   ? animesMap[normAnimeId]                    :   null;
                const rawDateInt    = animeMeta?.[1]                                            ??  null;
                const animeYear     = rawDateInt    ? Math.floor(Number(rawDateInt) / 10000)    :   null;

                charMap.set(uniqueKey, {
                    charIdx, uniqueKey, tier, name,
                    animeId     : normAnimeId,
                    rootAnimeId : animeMeta?.[0] || normAnimeId,
                    animeYear,
                    romaji      : animeMeta?.[6] || null,
                    english     : animeMeta?.[7] || null,
                    genres      : Array.isArray(animeMeta?.[2]) ? animeMeta[2] : [],
                    tags        : Array.isArray(animeMeta?.[3]) ? animeMeta[3] : [],
                    studios     : Array.isArray(animeMeta?.[4]) ? animeMeta[4] : [],
                    source      : animeMeta?.[5] || null,
                    deckRank, deckSuit
                });

                globalBuckets[tier].push(uniqueKey);

                if (normAnimeId) {
                    let arr = animeToCharKeys.get(normAnimeId);

                    if (!arr) {
                        arr = [];
                        animeToCharKeys.set(normAnimeId, arr);
                    }

                    arr.push(uniqueKey);
                }
            }

            const sortedAnimeIds = Array.from(animeToCharKeys.keys()).sort((a, b) => {
                const countA = Number(animesMap[a]?.[8]) || 0;
                const countB = Number(animesMap[b]?.[8]) || 0;

                return (countB - countA) || a.localeCompare(b);
            });

            const animeRankMap = new Map(sortedAnimeIds.map((id, idx) => [id, idx]));
            RARITIES.forEach(r => {if (globalBuckets[r.tier].length === 0) globalBuckets[r.tier].push(charList[0][0])});

            cachedData = {charList, charMap, animeToCharKeys, animeRankMap, globalBuckets, themedOptions: parsed.themedOptions};
            return cachedData;

        } catch (error) {
            dataLoadPromise = null;
            throw error;
        }
    })();

    return dataLoadPromise;
}

const QUIZ_DATA_URL         = "https://frittutisna.github.io/AniGacha/supabase/functions/AniGacha-Japan/quiz-data.json";
const AMQ_AUDIO_PREFIX      = "https://naedist.animemusicquiz.com/";
const QUIZ_CAT_BITS         = {op: 1, ed: 2, in: 4};
const QUIZ_VINTAGE_POINTS   = [1980, 1985, 1990, 1995, 2000, 2005, 2010, 2015, 2020, 2025];
const QUIZ_DIFF_POINTS      = [20, 25, 30, 35, 40, 45, 50, 55, 60];
const cachedQuizPools       = new Map();

const QUIZ_MISSIONS = {
    played20    : {reward: 10, ready: p => p.songsPlayed            >=  20},
    played40    : {reward: 10, ready: p => p.songsPlayed            >=  40},
    correct10   : {reward: 10, ready: p => p.correct                >=  10},
    correct20   : {reward: 10, ready: p => p.correct                >=  20},
    streak5     : {reward: 10, ready: p => p.bestStreak             >=  5},
    streak10    : {reward: 10, ready: p => p.bestStreak             >=  10},
    acc25       : {reward: 10, ready: p => (p.bestRoundPct || 0)    >=  25},
    acc50       : {reward: 10, ready: p => (p.bestRoundPct || 0)    >=  50},
    chanting    : {reward: 10, ready: p => p.chantingCorrect        >=  1},
    shorttime   : {reward: 10, ready: p => p.shortTimeQuiz          === true},
    entry       : {reward: 10, ready: p => p.entryQuiz              === true},
    alloptions  : {reward: 10, ready: p => p.allOptionsQuiz         === true}
};

let cachedQuizSongs         = null;
let quizSongsLoadPromise    = null;

function getQuizSongsMeta() {
    if (cachedQuizSongs)        return cachedQuizSongs;
    if (quizSongsLoadPromise)   return quizSongsLoadPromise;

    quizSongsLoadPromise = (async () => {
        try {
            const res = await fetch(QUIZ_DATA_URL);
            if (!res.ok) throw new Error(`Failed to load quiz-data.json (HTTP ${res.status})`);

            const parsed    = await res.json();
            const rawSongs  = Array.isArray(parsed?.songs) ? parsed.songs : [];
            const list      = new Array(rawSongs.length);

            for (let i = 0; i < rawSongs.length; i++) {
                const [audioSuffix, romaji, english, alts, catCode, chanting, year, difficulty] = rawSongs[i];

                list[i] = {
                    video_url   : audioSuffix.startsWith("http") ? audioSuffix : AMQ_AUDIO_PREFIX + audioSuffix,
                    romaji, english, alts,
                    catBit      : catCode   === 1 ? 2 : catCode === 2 ? 4 : 1,
                    chanting    : chanting  === 1,
                    year, difficulty
                };
            }

            cachedQuizSongs = list;
            cachedQuizPools.clear();

            return cachedQuizSongs;
        } catch (error) {
            quizSongsLoadPromise = null;
            throw error;
        }
    })();

    return quizSongsLoadPromise;
}

function normalizeQuizAnswer(value) {return String(value || "")
    .normalize      ("NFKD")
    .toLowerCase    ()
    .replace        (/[\u0300-\u036f]/g, "")
    .replace        (/&/g, "and")
    .replace        (/[^a-z0-9]/g, "");
}

function validateQuizSettings(settings) {
    if (!settings || typeof settings !== "object") throw new Error("Invalid quiz settings");
    const categories = Array.isArray(settings.categories) ? [...new Set(settings.categories)] : [];

    if (!categories.length || categories.some(c => !["op", "ed", "in"].includes(c)))    throw new Error("Invalid quiz categories");
    if (!["entry", "mc"].includes(settings.mode))                                       throw new Error("Invalid quiz mode");

    const count = Number(settings.count);
    if (![20, 40, 60, 80, 100].includes(count)) throw new Error("Invalid quiz length");

    const sound = Number(settings.sound);
    const extra = Number(settings.extra);

    if (!((sound === 20 && extra === 0) || (sound === 15 && extra === 0) || (sound === 5 && extra === 0) || (sound === 2 && extra === 8))) throw new Error("Invalid quiz time settings");

    const vintageMin    = settings.vintageMin   == null ? null : Number(settings.vintageMin);
    const vintageMax    = settings.vintageMax   == null ? null : Number(settings.vintageMax);
    const diffMin       = settings.diffMin      == null ? null : Number(settings.diffMin);
    const diffMax       = settings.diffMax      == null ? null : Number(settings.diffMax);

    if (
        (vintageMin !== null && !QUIZ_VINTAGE_POINTS.includes(vintageMin)) ||
        (vintageMax !== null && !QUIZ_VINTAGE_POINTS.includes(vintageMax)) ||
        (vintageMin !== null && vintageMax !== null && vintageMin >= vintageMax)
    ) throw new Error("Invalid vintage range");

    if (
        (diffMin !== null && !QUIZ_DIFF_POINTS.includes(diffMin)) ||
        (diffMax !== null && !QUIZ_DIFF_POINTS.includes(diffMax)) ||
        (diffMin !== null && diffMax !== null && diffMin >= diffMax)
    ) throw new Error("Invalid difficulty range");

    return {
        categories,
        chanting    : settings.chanting === true,
        mode        : settings.mode,
        count, sound, extra, vintageMin, vintageMax, diffMin, diffMax
    };
}

function getFilteredServerQuizSongs(settings, songs) {
    let catMask = 0;
    for (let i = 0; i < settings.categories.length; i++) catMask |= (QUIZ_CAT_BITS[settings.categories[i]] || 0);

    const cacheKey = `${catMask}|${settings.chanting ? 1 : 0}|${settings.vintageMin ?? ""}|${settings.vintageMax ?? ""}|${settings.diffMin ?? ""}|${settings.diffMax ?? ""}`;

    const cached = cachedQuizPools.get(cacheKey);
    if (cached) return cached;

    const vMin          = settings.vintageMin;
    const vMax          = settings.vintageMax;
    const dMin          = settings.diffMin;
    const dMax          = settings.diffMax;
    const checkVintage  = vMin !== null || vMax !== null;
    const checkDiff     = dMin !== null || dMax !== null;
    const allowChanting = settings.chanting;
    const pool          = [];

    for (let i = 0; i < songs.length; i++) {
        const song = songs[i];

        if ((song.catBit & catMask) === 0)      continue;
        if (!allowChanting && song.chanting)    continue;

        if (checkVintage) {
            if (song.year === null)                 continue;
            if (vMin !== null && song.year <  vMin) continue;
            if (vMax !== null && song.year >= vMax) continue;
        }

        if (checkDiff) {
            if (song.difficulty === null)                   continue;
            if (dMin !== null && song.difficulty <  dMin)   continue;
            if (dMax !== null && song.difficulty >= dMax)   continue;
        }

        pool.push(song);
    }

    if (cachedQuizPools.size >= 64) cachedQuizPools.clear();
    cachedQuizPools.set(cacheKey, pool);

    return pool;
}

async function fetchAnilistUserAnimeIds(username) {
    const query = `
        query ($userName: String) {
            MediaListCollection(userName: $userName, type: ANIME, status_in: [CURRENT, COMPLETED]) {
                user { name }
                lists {
                    entries {
                        mediaId
                    }
                }
            }
        }
    `;

    const res = await fetch("https://graphql.anilist.co", {
        method  : "POST",
        headers : {"Content-Type": "application/json", "Accept": "application/json"},
        body    : JSON.stringify({query, variables: {userName: username}}),
    });

    const json = await res.json().catch(() => null);

    if (!res.ok || json?.errors || !json?.data?.MediaListCollection) throw new Error(json?.errors?.[0]?.message || "Could not fetch AniList user list");

    const collection    = json.data.MediaListCollection;
    const canonicalName = collection.user?.name || username;
    const ids           = new Set();

    for (const list of collection.lists || []) {for (const entry of list.entries || []) if (entry?.mediaId) ids.add(String(entry.mediaId))}
    return {canonicalName, animeIds: Array.from(ids)};
}

function getKeysForAnimeIds(animeIds, gameData) {
    const keys = [];

    for (const id of animeIds) {
        const matched = gameData.animeToCharKeys.get(String(id));
        if (matched) keys.push(...matched);
    }

    return keys;
}

function getJSTDateString() {return JST_DATE_FMT.format(new Date())}

function hashSeed(str) {
    let h = 1779033703 ^ str.length;

    for (let i = 0; i < str.length; i++) {
        h = Math.imul(h ^ str.charCodeAt(i), 3432918353);
        h = (h << 13) | (h >>> 19);
    }

    return (h >>> 0);
}

function mulberry32(seed) {return function () {
    let t = (seed += 0x6D2B79F5);

    t =     Math.imul(t ^ (t >>> 15), t | 1);
    t ^=    t + Math.imul(t ^ (t >>> 7), t | 61);

    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}}

function getDailyThemedBanners(gameData) {
    const jstDate = getJSTDateString();
    if (cachedDailyBanners && cachedDailyBanners.jstDate === jstDate) return cachedDailyBanners;

    const rng           = mulberry32(hashSeed(`anigacha-daily-${jstDate}`));
    const shuffledCats  = [...THEMED_KEYS];

    for (let i = shuffledCats.length - 1; i > 0; i--) {
        const j = Math.floor(rng() * (i + 1));
        [shuffledCats[i], shuffledCats[j]] = [shuffledCats[j], shuffledCats[i]];
    }

    const activeCategories  = shuffledCats.slice(0, 2);
    const activeEntries     = {};
    const activeTitles      = {};

    for (const cat of activeCategories) {
        const options   = gameData.themedOptions[cat];
        const chosen    = options[Math.floor(rng() * options.length)];
        const idxs      = chosen.idxs;
        const keys      = new Array(idxs.length);
        const keySet    = new Set();

        for (let i = 0; i < idxs.length; i++) {
            const k = gameData.charList[idxs[i]][0];
            keys[i] = k;

            keySet.add(k);
        }

        activeEntries   [cat] = {title: chosen.title, keys, keySet, tierMap: null};
        activeTitles    [cat] = chosen.title;
    }

    cachedDailyBanners = {jstDate, activeCategories, activeEntries, bannerPayload: {jstDate, activeCategories, activeTitles}};
    return cachedDailyBanners;
}

function buildTierMapFromKeys(keys, gameData) {
    const tierMap = {};
    RARITIES.forEach(r => tierMap[r.tier] = []);

    for (const k of keys) {
        const c = gameData.charMap.get(k);
        if (c) tierMap[c.tier].push(k);
    }

    RARITIES.forEach((r, idx) => {
        if (tierMap[r.tier].length > 0) return;

        for (let d = idx + 1; d < RARITIES.length; d++) {if (tierMap[RARITIES[d].tier].length > 0) {
            tierMap[r.tier] = tierMap[RARITIES[d].tier];
            return;
        }}

        tierMap[r.tier] = gameData.globalBuckets[r.tier];
    });

    return tierMap;
}

function selectRarityTier(guaranteeTier, customRarities = RARITIES) {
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

        if (rand < cumulative) {
            selected = r.tier;
            break;
        }
    }

    return selected;
}

function getSellMultiplier(count) {
    if (count >=    6) return 4;
    if (count >=    3) return 3;
    if (count ===   2) return 2;
    return 1;
}

async function persistPlayerSave(adminClient, userId, saveVersion, save) {
    const {data, error} = await adminClient.rpc("save_player_save_cas", {
        p_user_id           : userId,
        p_expected_version  : saveVersion,
        p_save_data         : save
    });

    if (error) {
        console.error("Save persistence failed:", error);
        throw new Error("Failed to save player data");
    }

    const result = Array.isArray(data) ? data[0] : data;

    if (!result?.success) {
        return new Response(
            JSON.stringify({
                error   : "Save conflict. Please retry your action.",
                code    : "SAVE_CONFLICT"
            }), {
                status  : 409,
                headers : {...corsHeaders, "Content-Type": "application/json"}
            }
        );
    }

    return null;
}

serve(async (req) => {
    if (req.method === "OPTIONS") return new Response("ok", {headers: corsHeaders});

    try {
        const body      = await req.json().catch(() => ({ action: "INIT" }));
        const action    = body.action || "INIT";

        if (action === "GET_SHARED_PROFILE") {
            const targetUserId      = typeof body.userId    === "string" ? body.userId      .trim() : "";
            const targetUsername    = typeof body.username  === "string" ? body.username    .trim() : "";

            if (!targetUserId && !targetUsername) return new Response(JSON.stringify({error: "Missing userId or username"}), {
                status  : 400,
                headers : {...corsHeaders, "Content-Type": "application/json"}
            });

            const adminClient = createClient(
                Deno.env.get("SUPABASE_URL"),
                Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")
            );

            let row     = null;
            let error   = null;

            if (targetUserId) {
                const res   = await adminClient.from("player_saves").select("user_id, save_data").eq("user_id", targetUserId).maybeSingle();
                row         = res.data;
                error       = res.error;
            } else {
                const escaped   = targetUsername.replace(/[\\%_]/g, "\\$&");
                const res       = await adminClient.from("player_saves").select("user_id, save_data").ilike("save_data->>displayName", escaped).limit(5);
                error           = res.error;
                const rows      = Array.isArray(res.data) ? res.data : [];
                row             = rows.find(r => r.save_data?.displayName === targetUsername) || rows[0] || null;
            }

            if (error || !row?.save_data) return new Response(JSON.stringify({error: "Shared collection not found"}), {
                status  : 404,
                headers : {...corsHeaders, "Content-Type": "application/json"},
            });

            const s = row.save_data;

            return new Response(JSON.stringify({profile: {
                    userId          : row.user_id,
                    displayName     : s.displayName || "Player",
                    profilePhoto    : s.profilePhoto || null,
                    anilistUsername : s.anilistUsername || null,
                    anilistAnimeIds : Array.isArray(s.anilistAnimeIds) ? s.anilistAnimeIds : [],
                    inventory       : s.inventory || {},
                    lockedCards     : Array.isArray(s.lockedCards) ? s.lockedCards : [],
                    deck            : s.deck && typeof s.deck === "object" && !Array.isArray(s.deck) ? s.deck : {},
            }}), {headers: {...corsHeaders, "Content-Type": "application/json"}});
        }

        if (action === "SEARCH_PLAYERS") {
            const rawQuery = typeof body.query === "string" ? body.query.trim().slice(0, 32) : "";

            const adminClient = createClient(
                Deno.env.get("SUPABASE_URL"),
                Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")
            );

            const selectCols    = "user_id, displayName:save_data->>displayName, anilistUsername:save_data->>anilistUsername, profilePhoto:save_data->profilePhoto";
            let rows            = [];

            if (!rawQuery) {
                const {data, error} = await adminClient.from("player_saves").select(selectCols).not("save_data->>displayName", "is", null).limit(20);

                if (error) return new Response(JSON.stringify({error: "Could not search players"}), {
                    status  : 500,
                    headers : {...corsHeaders, "Content-Type": "application/json"}
                });

                rows = Array.isArray(data) ? data : [];
            } else {
                const escaped = rawQuery.replace(/[\\%_]/g, "\\$&");
                const pattern = `%${escaped}%`;

                const [byName, byAnilist] = await Promise.all([
                    adminClient.from("player_saves").select(selectCols).ilike("save_data->>displayName",        pattern).limit(20),
                    adminClient.from("player_saves").select(selectCols).ilike("save_data->>anilistUsername",    pattern).limit(20)
                ]);

                if (byName.error && byAnilist.error) return new Response(JSON.stringify({error: "Could not search players"}), {
                    status  : 500,
                    headers : {...corsHeaders, "Content-Type": "application/json"}
                });

                const seen = new Set();

                for (const r of [...(byName.data || []), ...(byAnilist.data || [])]) {
                    if (!r?.user_id || seen.has(r.user_id)) continue;

                    seen.add    (r.user_id);
                    rows.push   (r);
                }
            }

            const qLower = rawQuery.toLowerCase();

            const rankRow = (r) => {
                if (!qLower) return 3;

                const name  = String(r.displayName      || "").toLowerCase();
                const al    = String(r.anilistUsername  || "").toLowerCase();

                if (name === qLower)            return 0;
                if (name.startsWith(qLower))    return 1;
                if (al === qLower)              return 2;
                if (al.startsWith(qLower))      return 3;

                return 4;
            };

            const players = rows
                .filter (r => r?.user_id && r.displayName)
                .sort   ((a, b) => (rankRow(a) - rankRow(b)) || String(a.displayName).localeCompare(String(b.displayName), undefined, {sensitivity: "base"}))
                .slice  (0, 20)
                .map    (r => ({
                    userId          : r.user_id,
                    displayName     : r.displayName,
                    anilistUsername : r.anilistUsername || null,
                    profilePhoto    : r.profilePhoto && typeof r.profilePhoto === "object" ? r.profilePhoto : null
                }));

            return new Response(JSON.stringify({players}), {headers: {...corsHeaders, "Content-Type": "application/json"}});
        }

        const authHeader = req.headers.get("Authorization");
        if (!authHeader) return new Response(JSON.stringify({error: "Unauthorized"}), {status: 401, headers: corsHeaders});

        const authClient = createClient(
            Deno.env.get("SUPABASE_URL"),
            Deno.env.get("SUPABASE_ANON_KEY"),
            {global: {headers: {Authorization: authHeader}}}
        );

        const token                                 = authHeader.replace(/^Bearer\s+/i, "");
        const {data: claimsData, error: claimsErr}  = await authClient.auth.getClaims(token);
        const userId                                = claimsData?.claims?.sub;

        if (claimsErr || !userId) return new Response(JSON.stringify({error: "Unauthorized"}), {status: 401, headers: corsHeaders});

        const adminClient = createClient(
            Deno.env.get("SUPABASE_URL"),
            Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")
        );

        const RATE_LIMITS = {
            INIT                    : 10,
            SUMMON                  : 100,
            SPARK                   : 100,
            SELL                    : 100,
            SELL_ALL                : 10,
            SET_PROFILE             : 10,
            SAVE_DECK               : 10,
            LINK_ANILIST            : 10,
            UNLINK_ANILIST          : 10,
            SET_FIFTY_FIFTY         : 100,
            TOGGLE_LOCK             : 100,
            CLAIM_DAILY_STARS       : 10,
            QUIZ_START              : 10,
            QUIZ_COMPLETE           : 10,
            QUIZ_MISSION_PROGRESS   : 100,
            QUIZ_CLAIM_MISSION      : 100,
            CASINO_BLACKJACK        : 100,
            CASINO_SYNERGY          : 100,
            CASINO_ROULETTE         : 100,
            CASINO_FX               : 100,
            TABI_START              : 10,
            TABI_ANSWER             : 100,
            TABI_ABORT              : 10
        };

        const actionLimit = RATE_LIMITS[action] ?? 10;

        const {data: rateAllowed, error: rateError} = await adminClient.rpc("check_api_rate_limit", {
            p_user_id       : userId,
            p_action        : action,
            p_max_requests  : actionLimit
        });

        if (rateError) {
            console.error("Rate limiter database error:", rateError);

            return new Response(JSON.stringify({error: "Request validation temporarily unavailable"}), {
                status  : 503,
                headers : {...corsHeaders, "Content-Type": "application/json"}
            });
        }

        if (rateAllowed !== true) {return new Response(JSON.stringify({
            error   : "Too many requests. Please wait before trying again.",
            code    : "RATE_LIMITED"
        }), {
            status  : 429,
            headers : {
                ...corsHeaders,
                "Content-Type"  : "application/json",
                "Retry-After"   : "60"
            }
        })}

        if (action === "QUIZ_MISSION_PROGRESS") throw new Error("Client-submitted quiz mission progress is disabled");

        if (action === "QUIZ_START") {
            const settings  = validateQuizSettings(body.settings);
            const allSongs  = await getQuizSongsMeta();
            const pool      = getFilteredServerQuizSongs(settings, allSongs);

            if (pool.length < 100) throw new Error("Quiz pool must include at least 100 valid songs");

            const len       = pool.length;
            const swaps     = new Map();
            const selected  = [];
            const seenSongs = new Set();

            for (let i = 0; i < len && selected.length < settings.count; i++) {
                const j     = i + Math.floor(Math.random() * (len - i));
                const idxJ  = swaps.get(j) ?? j;
                const idxI  = swaps.get(i) ?? i;

                swaps.set(j, idxI);
                const song = pool[idxJ];

                const sig = [song.romaji, song.english, ...song.alts].filter(Boolean).sort().join("|");
                if (seenSongs.has(sig)) continue;

                seenSongs.add(sig);
                selected.push(song);
            }

            const privateSongs  = selected.map(song => ({video_url: song.video_url, acceptedAnswers: [song.romaji, song.english, ...song.alts].filter(Boolean), chanting: song.chanting}));
            const expiresAt     = new Date(Date.now() + 120 * 60 * 1000).toISOString();

            const {data: session, error} = await adminClient.from("quiz_sessions").insert({
                user_id     : userId,
                quiz_date   : getJSTDateString(),
                settings,
                songs       : privateSongs,
                expires_at  : expiresAt
            }).select("id").single();

            if (error || !session) {
                console.error("Quiz session creation failed:", error);
                throw new Error("Could not create quiz session");
            }

            return new Response(JSON.stringify({
                quizId      : session.id,
                songUrls    : selected.map(song => song.video_url),
                expiresAt
            }), {headers: {...corsHeaders, "Content-Type": "application/json"}});
        }

        const isLightAction = (
            action  === "CASINO_BLACKJACK"  ||
            action  === "CASINO_ROULETTE"   ||
            action  === "CASINO_FX"         ||
            action  === "TOGGLE_LOCK"       ||
            action  === "CLAIM_DAILY_STARS" ||
            action  === "LINK_ANILIST"      ||
            action  === "UNLINK_ANILIST"    ||
            (action === "SET_PROFILE" && !(body.photo && body.photo.uniqueKey))
        );

        const [gameData, { data: existing, error: loadError }] = await Promise.all([
            isLightAction ? Promise.resolve(null) : getGameData(),
            adminClient.from("player_saves").select("save_data, save_version").eq("user_id", userId).maybeSingle()
        ]);

        if (loadError) throw new Error("Failed to load player save");
        const saveVersion = existing?.save_version ?? null;

        const save = existing?.save_data ?? {
            stars                       : 1200,
            inventory                   : {},
            lockedCards                 : [],
            sparkPoints                 : {STANDARD: 0, THEMED: 0, HOF: 0, LIST: 0},
            fiftyFifty                  : {STANDARD: null, HOF: null, LIST: null, THEMED: {}},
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
            deck                        : {},
        };

        if (!save.deck || typeof save.deck !== "object" || Array.isArray(save.deck))    save.deck                   = {};
        if (!save.sparkPoints)                                                          save.sparkPoints            = {};
        if (typeof save.sparkPoints.THEMED  !== "number")                               save.sparkPoints.THEMED     = 0;

        for (const k of THEMED_KEYS) {
            if (typeof save.sparkPoints[k] === "number") {
                save.sparkPoints.THEMED += save.sparkPoints[k];
                delete save.sparkPoints[k];
            }
        }

        if (typeof save.sparkPoints.LIST                !== "number")   save.sparkPoints.LIST       = 0;
        if (typeof save.listPulls                       !== "number")   save.listPulls              = 0;
        if (!Array.isArray(save.anilistAnimeIds))                       save.anilistAnimeIds        = [];
        if (!Array.isArray(save.linkedAnilistHistory))                  save.linkedAnilistHistory   = [];
        if (!save.fiftyFifty || typeof save.fiftyFifty  !== "object")   save.fiftyFifty             = {STANDARD: null, HOF: null, LIST: null, THEMED: {}};

        const dailyBanners = isLightAction ? {jstDate: getJSTDateString(), activeCategories: [], activeEntries: {}, bannerPayload: null} : getDailyThemedBanners(gameData);

        if  (!save.fiftyFifty.THEMED || typeof save.fiftyFifty.THEMED !== "object" || Array.isArray(save.fiftyFifty.THEMED))                                                        save.fiftyFifty.THEMED = {};
        for (const [category, selection] of Object.entries(save.fiftyFifty.THEMED)) if (!THEMED_KEYS.includes(category) || !selection || selection.date !== dailyBanners.jstDate)   delete save.fiftyFifty.THEMED[category];

        const bannerPayload = dailyBanners.bannerPayload;

        const emptyQuizDaily = () => ({
            date                : dailyBanners.jstDate,
            quizEarned          : 0,
            missionEarned       : 0,
            claimedMissions     : [],
            completedQuizIds    : [],
            progress            : {
                songsPlayed         : 0,
                correct             : 0,
                bestStreak          : 0,
                chantingCorrect     : 0,
                bestRoundPct        : 0,
                allCategoriesQuiz   : false,
                entryQuiz           : false,
                shortTimeQuiz       : false,
                allOptionsQuiz      : false
            }
        });

        const DAILY_CASINO_BET_LIMIT = 1000;

        const emptyCasinoDailyBet = () => ({
            date        : dailyBanners.jstDate,
            BLACKJACK   : 0,
            ROULETTE    : 0,
            FX          : 0,
            SYNERGY     : 0
        });

        if (!save.casinoDailyBet || save.casinoDailyBet.date !== dailyBanners.jstDate)  save.casinoDailyBet     = emptyCasinoDailyBet();
        else for (const g of ["BLACKJACK", "ROULETTE", "FX", "SYNERGY"])                save.casinoDailyBet[g]  = Math.max(0, Math.floor(Number(save.casinoDailyBet[g]) || 0));

        if (!save.quizDaily || save.quizDaily.date !== dailyBanners.jstDate) save.quizDaily = emptyQuizDaily();
        else {
            save.quizDaily.quizEarned       = Math.max(0, Math.min(120, Number(save.quizDaily.quizEarned)       || 0));
            save.quizDaily.missionEarned    = Math.max(0, Math.min(120, Number(save.quizDaily.missionEarned)    || 0));

            if (!Array.isArray(save.quizDaily.claimedMissions))     save.quizDaily.claimedMissions  = [];
            if (!Array.isArray(save.quizDaily.completedQuizIds))    save.quizDaily.completedQuizIds = [];
            if (!save.quizDaily.progress)                           save.quizDaily.progress         = emptyQuizDaily().progress;

            save.quizDaily.progress.chantingCorrect = Math.max(0,               Math.floor(Number(save.quizDaily.progress.chantingCorrect)  || 0));
            save.quizDaily.progress.bestRoundPct    = Math.max(0, Math.min(100, Math.floor(Number(save.quizDaily.progress.bestRoundPct)     || 0)));

            save.quizDaily.progress.shortTimeQuiz   = save.quizDaily.progress.shortTimeQuiz     === true;
            save.quizDaily.progress.allOptionsQuiz  = save.quizDaily.progress.allOptionsQuiz    === true;
        }

        const getJstWeekMonday = (jstDateStr) => {
            const [y, m, d] = jstDateStr.split("-").map(Number);
            const dt        = new Date(Date.UTC(y, m - 1, d));
            const day       = dt.getUTCDay();
            const diffToMon = (day + 6) % 7;

            dt.setUTCDate(dt.getUTCDate() - diffToMon);
            return dt.toISOString().slice(0, 10);
        };

        const currentWeekStart = getJstWeekMonday(dailyBanners.jstDate);

        if (!save.tabiWeekly || save.tabiWeekly.weekStart !== currentWeekStart) save.tabiWeekly = {
            weekStart       : currentWeekStart,
            completedDates  : [],
            weeklyAwarded   : false
        };

        if (!save.tabiDaily || save.tabiDaily.date !== dailyBanners.jstDate) save.tabiDaily = {
            date            : dailyBanners.jstDate,
            started         : false,
            completed       : false,
            dailyAwarded    : false,
            dailyEarned     : 0,
            station         : 0,
            laps            : 0,
            qIndex          : 0,
            answers         : []
        };

        if (action === "INIT") {
            const incomingDiscordName = typeof body.discordName === "string" ? body.discordName.trim().slice(0, 24) : "";
            if (!save.displayName && incomingDiscordName) save.displayName = incomingDiscordName;

            if (!existing || existing.save_data?.quizDaily?.date !== dailyBanners.jstDate || (!existing.save_data?.displayName && save.displayName)) {
                const conflictResponse = await persistPlayerSave(adminClient, userId, saveVersion, save);
                if (conflictResponse) return conflictResponse;
            }

            const clientSave = {...save};

            if (save.blackjack && Array.isArray(save.blackjack.playerCards) && Array.isArray(save.blackjack.dealerCards)) {
                const evalInitBjHand = (cards) => {
                    let total   = 0;
                    let aces    = 0;

                    for (const card of cards) {
                        const rank = String(card).split(":")[1];

                        if      (rank === "R")                                  total   += 0;
                        else if (rank === "A")                                  {total  += 11; aces++}
                        else if (rank === "K" || rank === "Q" || rank === "J")  total   += 10;
                        else                                                    total   += Number(rank) || 0;
                    }

                    while (total > 21 && aces > 0) {
                        total -= 10;
                        aces--;
                    }

                    return total;
                };

                clientSave.blackjack = {
                    status      : "ACTIVE",
                    bet         : save.blackjack.bet,
                    payout      : 0,
                    playerCards : save.blackjack.playerCards,
                    dealerCards : [save.blackjack.dealerCards[0], null],
                    playerScore : evalInitBjHand(save.blackjack.playerCards),
                    dealerScore : evalInitBjHand([save.blackjack.dealerCards[0]])
                };
            }

            return new Response(JSON.stringify({save: clientSave, dailyBanners: bannerPayload}), {headers: {...corsHeaders, "Content-Type": "application/json"}});
        }

        if (action === "QUIZ_COMPLETE") {
            const quizId = String(body.quizId || "");
            if (!/^[0-9a-f-]{36}$/i.test(quizId)) throw new Error("Invalid quiz session");

            const {data: session, error: sessionError} = await adminClient
                .from           ("quiz_sessions")
                .select         ("*")
                .eq             ("id", quizId)
                .eq             ("user_id", userId)
                .maybeSingle    ();

            if (sessionError || !session)       throw new Error("Quiz session not found");
            if (session.status !== "active")    throw new Error("Quiz session has already been submitted");

            if (new Date(session.expires_at).getTime() < Date.now()) {
                await adminClient
                    .from   ("quiz_sessions")
                    .update ({status: "expired"})
                    .eq     ("id", quizId)
                    .eq     ("status", "active");

                throw new Error("Quiz session expired");
            }

            if (session.quiz_date !== dailyBanners.jstDate) throw new Error("Quiz session belongs to another day");
            const submitted = body.answers;

            if (!Array.isArray(submitted) || submitted.length < 1 || submitted.length > session.songs.length) throw new Error("Invalid submitted answers");
            const privateSongs = session.songs;

            let correct         = 0;
            let bestStreak      = 0;
            let currentStreak   = 0;
            let chantingCorrect = 0;

            for (let i = 0; i < submitted.length; i++) {
                const answer    = submitted     [i];
                const expected  = privateSongs  [i];

                if (!answer || answer.video_url !== expected.video_url || typeof answer.skipped !== "boolean") throw new Error("Invalid quiz answer sequence");

                const normalized    = normalizeQuizAnswer(answer.answer);
                const accepted      = expected.acceptedAnswers.map(normalizeQuizAnswer);
                const isCorrect     = !answer.skipped && normalized.length > 0 && accepted.includes(normalized);

                if (isCorrect) {
                    correct++;
                    currentStreak++;

                    bestStreak = Math.max(bestStreak, currentStreak);
                    if (expected.chanting) chantingCorrect++;
                } else currentStreak = 0;
            }

            const {data: claimed, error: claimError} = await adminClient
                .from           ("quiz_sessions")
                .update         ({status: "processing"})
                .eq             ("id", quizId)
                .eq             ("user_id", userId)
                .eq             ("status", "active")
                .select         ("id")
                .maybeSingle    ();

            if (claimError || !claimed) throw new Error("Quiz session has already been claimed");
            let saveCommitted = false;

            try {
                saveCommitted       = true;
                const settings      = session.settings;
                const songsPlayed   = submitted.length;
                const roundSongs    = privateSongs.length;
                const daily         = save.quizDaily;

                if (daily.completedQuizIds.includes(quizId)) throw new Error("Quiz already completed");

                const categoryM = settings.categories.length === 3 ? 1 : settings.categories.length === 2 ? 0.8 : 0.6;
                const chantingM = settings.chanting ? 1 : 0.8;
                const sound     = Number(settings.sound);
                const extra     = Number(settings.extra);
                const timeM     = sound === 20 && extra === 0 ? 1 : sound === 15 && extra === 0 ? 1.2 : sound === 5 && extra === 0 ? 1.6 : sound === 2 && extra === 8 ? 1.4 : null;

                if (timeM === null) throw new Error("Invalid quiz time control");

                const vMin              = settings.vintageMin;
                const vMax              = settings.vintageMax;
                const dMin              = settings.diffMin;
                const dMax              = settings.diffMax;
                const vStart            = vMin === null ? 0                                 : QUIZ_VINTAGE_POINTS.indexOf(vMin) + 1;
                const vEnd              = vMax === null ? QUIZ_VINTAGE_POINTS.length + 1    : QUIZ_VINTAGE_POINTS.indexOf(vMax) + 1;
                const vintageM          = Math.max(0.5, Number((1 - (11 - (vEnd - vStart)) * 0.05).toFixed(2)));
                const dLowerSteps       = dMin === null ? 0 : (dMin - 20) / 5 + 1;
                const dUpperSteps       = dMax === null ? 9 : (dMax - 20) / 5;
                const diffM             = Math.max(0.25, Number((2 - (dLowerSteps + dUpperSteps) * 0.25).toFixed(2)));
                const modeM             = settings.mode === "entry" ? 1 : 0.4;
                const streakM           = bestStreak >= 15 ? 1.6 : bestStreak >= 10 ? 1.4 : bestStreak >= 5 ? 1.2 : 1;
                const rawMultiplier     = categoryM * chantingM * timeM * modeM * streakM * vintageM * diffM;
                const multiplier        = Math.min(4, Math.max(0.25, rawMultiplier));
                const requestedReward   = Math.max(0, Math.round(correct * multiplier));
                const quizReward        = Math.min(requestedReward, Math.max(0, 120 - daily.quizEarned));

                daily.quizEarned    += quizReward;
                save.stars          += quizReward;

                daily.completedQuizIds.push(quizId);

                const roundPct = roundSongs >= 20 ? Math.floor((correct / roundSongs) * 100) : 0;
                const progress = daily.progress;

                progress.songsPlayed        += songsPlayed;
                progress.correct            += correct;
                progress.chantingCorrect    += chantingCorrect;

                progress.bestStreak     = Math.max(progress.bestStreak, bestStreak);
                progress.bestRoundPct   = Math.max(progress.bestRoundPct || 0, roundPct);
                const completed         = songsPlayed === roundSongs;

                progress.allCategoriesQuiz  ||= (completed && settings.categories.length === 3);
                progress.entryQuiz          ||= (completed && settings.mode === "entry");
                progress.shortTimeQuiz      ||= (completed && (sound !== 20 || extra !== 0));

                progress.allOptionsQuiz ||= (
                    completed                           &&
                    settings.categories.length === 3    &&
                    settings.chanting                   &&
                    settings.vintageMin === null        &&
                    settings.vintageMax === null        &&
                    settings.diffMin    === null        &&
                    settings.diffMax    === null
                );

                let missionReward   = 0;
                const claimedSet    = new Set(daily.claimedMissions);

                for (const [missionId, mission] of Object.entries(QUIZ_MISSIONS)) {
                    if (!claimedSet.has(missionId) && mission.ready(progress) && daily.missionEarned + mission.reward <= 120) {
                        claimedSet.add(missionId);
                        daily.claimedMissions.push(missionId);

                        daily.missionEarned += mission.reward;
                        save.stars          += mission.reward;
                        missionReward       += mission.reward;
                    }
                }

                const conflictResponse = await persistPlayerSave(adminClient, userId, saveVersion, save);

                if (conflictResponse) {
                    await adminClient
                        .from   ("quiz_sessions")
                        .update ({status: "active"})
                        .eq     ("id", quizId)
                        .eq     ("status", "processing");

                    return conflictResponse;
                }

                const {error: finishError} = await adminClient
                    .from   ("quiz_sessions")
                    .update ({
                        status          : "completed",
                        completed_at    : new Date().toISOString(),
                        result          : {songsPlayed, correct, bestStreak, chantingCorrect, quizReward, missionReward}
                    })
                    .eq     ("id", quizId)
                    .eq     ("status", "processing");

                if (finishError) {
                    console.error("Quiz session finalization failed:", finishError);
                    throw new Error("Could not finalize quiz session");
                }

                return new Response(JSON.stringify({save, quizReward, missionReward, requestedReward, multiplier, dailyBanners: bannerPayload}), {headers: {...corsHeaders, "Content-Type": "application/json"}});

            } catch (error) {
                if (!saveCommitted) {await adminClient
                    .from   ("quiz_sessions")
                    .update ({status: "active"})
                    .eq     ("id", quizId)
                    .eq     ("status", "processing");
                }

                throw error;
            }
        } else if (action === "QUIZ_CLAIM_MISSION") {
            const missionId = String(body.missionId || "");
            const mission   = QUIZ_MISSIONS[missionId];

            if (!mission) throw new Error("Unknown quiz mission");

            const daily = save.quizDaily;

            if (daily.claimedMissions.includes(missionId))  throw new Error("Mission already claimed");
            if (!mission.ready(daily.progress))             throw new Error("Mission requirements not met");
            if (daily.missionEarned + mission.reward > 120) throw new Error("Daily mission reward cap reached");

            daily.claimedMissions.push(missionId);

            daily.missionEarned += mission.reward;
            save.stars          += mission.reward;

            const conflictResponse = await persistPlayerSave(adminClient, userId, saveVersion, save); 
            if (conflictResponse) return conflictResponse;
            return new Response(JSON.stringify({save, missionReward: mission.reward, dailyBanners: bannerPayload}), {headers: {...corsHeaders, "Content-Type": "application/json"}});
        } else if (action === "CASINO_BLACKJACK") {
            const BJ_SUITS = ["Spades", "Hearts", "Diamonds", "Clubs"];
            const BJ_RANKS = ["R", "A", "K", "Q", "J", "10", "9", "8", "7", "6", "5", "4", "3", "2"];

            const evalBjHand = (cards) => {
                let total   = 0;
                let aces    = 0;

                for (const card of cards) {
                    const rank = String(card).split(":")[1];

                    if      (rank === "R")                                  total   += 0;
                    else if (rank === "A")                                  {total  += 11; aces++}
                    else if (rank === "K" || rank === "Q" || rank === "J")  total   += 10;
                    else                                                    total   += Number(rank) || 0;
                }

                while (total > 21 && aces > 0) {
                    total -= 10;
                    aces--;
                }

                return total;
            };

            const subAction = body.subAction;

            if (subAction === "DEAL") {
                const bet               = Math.floor(Number(body.bet));
                const remainingDaily    = DAILY_CASINO_BET_LIMIT - save.casinoDailyBet.BLACKJACK;

                if (!Number.isFinite(bet) || bet < 1 || bet > 1000) throw new Error("Bet must be between 1 and 1,000 Stars");
                if (bet > remainingDaily)                           throw new Error(`Exceeds daily bet limit (${remainingDaily.toLocaleString()} Stars remaining)`);
                if (save.stars < bet)                               throw new Error("Not enough stars");

                const shoe = [];
                for (const s of BJ_SUITS) {for (const r of BJ_RANKS) shoe.push(`${s}:${r}`)}

                for (let i = shoe.length - 1; i > 0; i--) {
                    const j = Math.floor(Math.random() * (i + 1));
                    [shoe[i], shoe[j]] = [shoe[j], shoe[i]];
                }

                save.stars                      -= bet;
                save.casinoDailyBet.BLACKJACK   += bet;

                const playerCards = [shoe.pop(), shoe.pop()];
                const dealerCards = [shoe.pop(), shoe.pop()];
                const playerScore = evalBjHand(playerCards);
                const dealerScore = evalBjHand(dealerCards);

                let status = "ACTIVE";
                let payout = 0;

                if (playerScore === 21 || dealerScore === 21) {
                    if (playerScore === 21 && dealerScore === 21) {
                        status = "PUSH";
                        payout = bet;
                    } else if (playerScore === 21) {
                        status = "BLACKJACK";
                        payout = Math.floor(bet * 2.5);
                    } else {
                        status = "DEALER_BLACKJACK";
                        payout = 0;
                    }

                    save.stars      +=  payout;
                    save.blackjack  =   null;
                } else save.blackjack = {bet, shoe, playerCards, dealerCards};

                const conflictResponse = await persistPlayerSave(adminClient, userId, saveVersion, save);
                if (conflictResponse) return conflictResponse;

                return new Response(JSON.stringify({
                    stars           : save.stars,
                    casinoDailyBet  : save.casinoDailyBet,
                    game: {
                        status, bet, payout, playerCards,
                        dealerCards : status === "ACTIVE" ? [dealerCards[0], null]          : dealerCards,
                        playerScore,
                        dealerScore : status === "ACTIVE" ? evalBjHand([dealerCards[0]])    : dealerScore
                    }
                }), {headers: {...corsHeaders, "Content-Type": "application/json"}});
            }

            const bj = save.blackjack;
            if (!bj || !Array.isArray(bj.shoe) || !Array.isArray(bj.playerCards) || !Array.isArray(bj.dealerCards)) throw new Error("No active Blackjack hand");

            if (subAction === "HIT") {
                bj.playerCards.push(bj.shoe.pop());
                const playerScore = evalBjHand(bj.playerCards);

                if (playerScore > 21) {
                    const dealerScore   = evalBjHand(bj.dealerCards);
                    save.blackjack      = null;

                    const conflictResponse = await persistPlayerSave(adminClient, userId, saveVersion, save);
                    if (conflictResponse) return conflictResponse;

                    return new Response(JSON.stringify({
                        stars           : save.stars,
                        casinoDailyBet  : save.casinoDailyBet,
                        game: {
                            status      : "BUST",
                            bet         : bj.bet,
                            payout      : 0,
                            playerCards : bj.playerCards,
                            dealerCards : bj.dealerCards,
                            playerScore,
                            dealerScore
                        }
                    }), {headers: {...corsHeaders, "Content-Type": "application/json"}});
                }

                const conflictResponse = await persistPlayerSave(adminClient, userId, saveVersion, save);
                if (conflictResponse) return conflictResponse;

                return new Response(JSON.stringify({
                    stars           : save.stars,
                    casinoDailyBet  : save.casinoDailyBet,
                    game: {
                        status      : "ACTIVE",
                        bet         : bj.bet,
                        payout      : 0,
                        playerCards : bj.playerCards,
                        dealerCards : [bj.dealerCards[0], null],
                        playerScore,
                        dealerScore : evalBjHand([bj.dealerCards[0]])
                    }
                }), {headers: {...corsHeaders, "Content-Type": "application/json"}});
            }

            if (subAction === "STAND") {
                while (evalBjHand(bj.dealerCards) < 17 && bj.shoe.length > 0) bj.dealerCards.push(bj.shoe.pop());

                const playerScore = evalBjHand(bj.playerCards);
                const dealerScore = evalBjHand(bj.dealerCards);

                let status = "LOSE";
                let payout = 0;

                if (dealerScore > 21) {
                    status = "DEALER_BUST";
                    payout = bj.bet * 2;
                } else if (playerScore > dealerScore) {
                    status = "WIN";
                    payout = bj.bet * 2;
                } else if (playerScore === dealerScore) {
                    status = "PUSH";
                    payout = bj.bet;
                }

                save.stars      +=  payout;
                save.blackjack  =   null;

                const conflictResponse = await persistPlayerSave(adminClient, userId, saveVersion, save);
                if (conflictResponse) return conflictResponse;

                return new Response(JSON.stringify({
                    stars           : save.stars,
                    casinoDailyBet  : save.casinoDailyBet,
                    game: {
                        status,
                        bet         : bj.bet,
                        payout,
                        playerCards : bj.playerCards,
                        dealerCards : bj.dealerCards,
                        playerScore,
                        dealerScore
                    }
                }), {headers: {...corsHeaders, "Content-Type": "application/json"}});
            }

            throw new Error("Invalid Blackjack action");
        } else if (action === "CASINO_ROULETTE") {
            const RED_NUMBERS       = new Set([1, 3, 5, 7, 9, 12, 14, 16, 18, 19, 21, 23, 25, 27, 30, 32, 34, 36]);
            const bet               = Math.floor(Number(body.bet));
            const betColor          = body.color    != null ?   String(body.color).toUpperCase() : null;
            const betNumber         = body.number   != null ?   Number(body.number) : null;
            const validColor        = betColor      !== null && ["RED", "BLACK", "GREEN"].includes(betColor);
            const validNumber       = betNumber     !== null && Number.isInteger(betNumber) && betNumber >= 1 && betNumber <= 36;
            const remainingDaily    = DAILY_CASINO_BET_LIMIT - save.casinoDailyBet.ROULETTE;

            if ((!validColor && !validNumber) || (validColor && validNumber))   throw new Error("Invalid bet selection");
            if (!Number.isFinite(bet) || bet < 1 || bet > 1000)                 throw new Error("Bet must be between 1 and 1,000 Stars");
            if (bet > remainingDaily)                                           throw new Error(`Exceeds daily bet limit (${remainingDaily.toLocaleString()} Stars remaining)`);
            if (save.stars < bet)                                               throw new Error("Not enough stars");

            save.stars                   -=  bet;
            save.casinoDailyBet.ROULETTE +=  bet;

            const pocket = Math.floor(Math.random() * 37);

            const resultColor   = pocket === 0  ? "GREEN"                                                       : (RED_NUMBERS.has(pocket) ? "RED" : "BLACK");
            const won           = validNumber   ? (pocket === betNumber)                                        : (resultColor === betColor);
            const payout        = won           ? ((validNumber || betColor === "GREEN") ? bet * 36 : bet * 2)  : 0;

            save.stars += payout;

            const conflictResponse = await persistPlayerSave(adminClient, userId, saveVersion, save);
            if (conflictResponse) return conflictResponse;

            return new Response(JSON.stringify({
                stars           : save.stars,
                casinoDailyBet  : save.casinoDailyBet,
                spin: {
                    pocket,
                    resultColor,
                    betColor,
                    betNumber,
                    bet,
                    payout,
                    won
                }
            }), {headers: {...corsHeaders, "Content-Type": "application/json"}});
        } else if (action === "CASINO_FX") {
            const FX_CONFIGS = {
                "USD/JPY": {base: 154.200,  vol: 0.00018, drift:  0.0000000, spread: 0.00016, swapLong: -0.0000015, swapShort: -0.0000015, model: "FED_PIVOT"},
                "AUD/JPY": {base: 100.400,  vol: 0.00021, drift:  0.0000000, spread: 0.00017, swapLong:  0.0000004, swapShort: -0.0000024, model: "RISK_BAROMETER"},
                "GBP/JPY": {base: 195.800,  vol: 0.00030, drift:  0.0000000, spread: 0.00020, swapLong: -0.0000018, swapShort: -0.0000018, model: "KILLER_PAIR"},
                "EUR/CHF": {base: 0.94200,  vol: 0.00005, drift:  0.0000000, spread: 0.00015, swapLong: -0.0000016, swapShort: -0.0000016, model: "SNB_PEG"},
                "ZAR/JPY": {base: 8.4500,   vol: 0.00023, drift: -0.0000055, spread: 0.00020, swapLong:  0.0000060, swapShort: -0.0000105, model: "CARRY_TRAP"},
                "TRY/JPY": {base: 4.3800,   vol: 0.00029, drift: -0.0000085, spread: 0.00024, swapLong:  0.0000090, swapShort: -0.0000155, model: "LIRA_MELTDOWN"}
            };

            const fxRandn = () => {
                let u = 0;
                let v = 0;

                while (u === 0) u = Math.random();
                while (v === 0) v = Math.random();

                return Math.sqrt(-2.0 * Math.log(u)) * Math.cos(2.0 * Math.PI * v);
            };

            const generateFxCandles = (cfg) => {
                const candles   = [];
                let price       = cfg.base;
                let regime      = 0;
                let volMult     = 1.0;
                let riskOffLeft = 0;
                let depegged    = false;
                let depegDir    = 0;
                const willDepeg = cfg.model === "SNB_PEG" && Math.random() < 0.42;
                const depegSec  = willDepeg ? 35 + Math.floor(Math.random() * 215) : -1;

                for (let cIdx = 0; cIdx < 60; cIdx++) {
                    const open  = price;
                    const ticks = [];
                    let high    = open;
                    let low     = open;
                    let close   = open;

                    for (let t = 0; t < 5; t++) {
                        const sec       = cIdx * 5 + t;
                        const prev      = close;
                        let ret         = cfg.drift;
                        let wickUp      = 0;
                        let wickDown    = 0;

                        if (cfg.model === "FED_PIVOT") {
                            regime *= 0.96;
                            if (sec === 0 || Math.random() < 0.04) regime = (Math.random() - 0.50) * cfg.vol * 1.15;
                            ret += regime + fxRandn() * cfg.vol;

                            if (Math.random() < 0.028) {
                                const sweepDir = Math.random() < 0.50 ? 1 : -1;
                                const sweepMag = cfg.vol * (3.0 + Math.random() * 3.8);

                                if (sweepDir > 0)   wickUp      = Math.max(wickUp,      sweepMag);
                                else                wickDown    = Math.max(wickDown,    sweepMag);

                                ret -= sweepDir * sweepMag * (0.28 + Math.random() * 0.30);
                                if (Math.random() < 0.55) regime = -sweepDir * cfg.vol * (0.35 + Math.random() * 0.45);
                            }
                        } else if (cfg.model === "RISK_BAROMETER") {
                            if (riskOffLeft > 0) {
                                riskOffLeft--;

                                ret         +=  -cfg.vol * 0.42 + fxRandn() * cfg.vol * 1.40;
                                wickDown    =   Math.max(wickDown, Math.abs(fxRandn()) * cfg.vol * 1.0);
                            } else {
                                ret += cfg.vol * 0.084 + fxRandn() * cfg.vol * 0.80;

                                if (Math.random() < 0.015) {
                                    const drop  =   cfg.vol * (2.3 + Math.random() * 2.4);
                                    ret         -=  drop;
                                    wickDown    =   Math.max(wickDown, drop * 0.40);
                                    riskOffLeft =   4 + Math.floor(Math.random() * 4);
                                }
                            }
                        } else if (cfg.model === "KILLER_PAIR") {
                            if (Math.random() < 0.06) {
                                volMult = 0.72 + Math.random() * 0.85;
                                regime  = (Math.random() - 0.50) * cfg.vol * 0.85;
                            }

                            const stepVol   =   cfg.vol * volMult;
                            ret             +=  regime + fxRandn() * stepVol;

                            if (Math.random() < 0.048) {
                                const w1 = stepVol * (2.0 + Math.random() * 2.8);
                                const w2 = stepVol * (0.9 + Math.random() * 1.8);

                                if (Math.random() < 0.50) {
                                    wickUp      = Math.max(wickUp,      w1);
                                    wickDown    = Math.max(wickDown,    w2);
                                } else {
                                    wickDown    = Math.max(wickDown,    w1);
                                    wickUp      = Math.max(wickUp,      w2);
                                }
                            }
                        } else if (cfg.model === "SNB_PEG") {
                            if (!depegged && sec === depegSec) {
                                depegged    =   true;
                                depegDir    =   Math.random() < 0.50 ? -1 : 1;
                                const shock =   0.0012 + Math.random() * 0.0014;
                                ret         +=  depegDir * shock;

                                if (depegDir > 0)   wickUp      = Math.max(wickUp,      shock * 0.35);
                                else                wickDown    = Math.max(wickDown,    shock * 0.35);

                                regime = depegDir * (0.000014 + Math.random() * 0.000016);
                            } else if (!depegged) {
                                const dev   =   (prev - cfg.base) / cfg.base;
                                ret         +=  -dev * 0.18 + fxRandn() * cfg.vol;
                            } else {
                                regime  *= 0.985;
                                ret     += regime + fxRandn() * (cfg.vol * 4.0);

                                if (Math.random() < 0.025) {
                                    const jDir  =   Math.random() < 0.60 ? depegDir : -depegDir;
                                    ret         +=  jDir * 0.0005 * (0.7 + Math.random() * 0.7);
                                }
                            }
                        } else if (cfg.model === "CARRY_TRAP") {
                            regime *= 0.95;
                            if (Math.random() < 0.04) regime = (Math.random() - 0.50) * cfg.vol * 0.75;
                            ret += regime + fxRandn() * cfg.vol;

                            if (Math.random() < 0.020) {
                                const jDir = Math.random() < 0.58 ? -1 : 1;
                                const jMag = cfg.vol * (2.0 + Math.random() * 2.4);

                                ret += jDir * jMag;

                                if (jDir < 0)   wickDown    = Math.max(wickDown,    jMag * 0.35);
                                else            wickUp      = Math.max(wickUp,      jMag * 0.35);
                            }
                        } else if (cfg.model === "LIRA_MELTDOWN") {
                            regime *= 0.95;

                            if (Math.random() < 0.06) {
                                volMult = 0.75 + Math.random() * 0.85;
                                regime  = (Math.random() - 0.50) * cfg.vol * 0.85;
                            }

                            const stepVol   =   cfg.vol * volMult;
                            ret             +=  regime + fxRandn() * stepVol;

                            if (Math.random() < 0.028) {
                                const jDir = Math.random() < 0.56 ? -1 : 1;
                                const jMag = stepVol * (2.2 + Math.random() * 3.0);

                                ret += jDir * jMag;

                                if (jDir > 0)   wickUp      = Math.max(wickUp,      jMag * 0.65);
                                else            wickDown    = Math.max(wickDown,    jMag * 0.45);
                            }
                        }

                        ret     = Math.max(-0.0040, Math.min(0.0040, ret));
                        close   = Math.max(cfg.base * 0.4, prev * (1 + ret));

                        const tickHigh  = Math.max(prev, close) * (1 + Math.min(0.0030, wickUp));
                        const tickLow   = Math.max(cfg.base * 0.4, Math.min(prev, close) * (1 - Math.min(0.0030, wickDown)));

                        if (tickHigh    > high) high    = tickHigh;
                        if (tickLow     < low)  low     = tickLow;

                        ticks.push({high, low, close, tickHigh, tickLow});
                    }

                    candles.push({open, high, low, close, ticks});
                    price = close;
                }

                return candles;
            };

            const evaluateFxSession = (fxSession, upToSec) => {
                const limit         = Math.min(299, Math.max(0, upToSec));
                const swapScaled    = fxSession.swapScaled === true;
                let liquidated      = false;
                let takeProfitHit   = false;
                let swapTotal       = 0;
                let finalEquity     = fxSession.totalMargin;

                const prePos = fxSession.positions.map(pos => {
                    const dir       = pos.side === "LONG" ? 1 : -1;
                    const notional  = pos.bet * pos.leverage;

                    return {
                        bet         : pos.bet,
                        openSec     : pos.openSec,
                        entryPrice  : pos.entryPrice,
                        dir,
                        notionalDir : notional * dir,
                        invEntry    : 1 / pos.entryPrice,
                        swapPerSec  : (swapScaled ? notional : pos.bet) * (dir === 1 ? fxSession.swapLong : fxSession.swapShort)
                    };
                });

                for (let s = 0; s <= limit; s++) {
                    const c             = fxSession.candles[Math.floor(s / 5)];
                    const tk            = c.ticks?.[s % 5] || c;
                    const closeP        = tk.close      ?? c.close;
                    const tkLow         = tk.tickLow    ?? closeP;
                    const tkHigh        = tk.tickHigh   ?? closeP;
                    const elapsed       = s + 1;
                    let activeMargin    = 0;
                    let closePnlSum     = 0;
                    let worstPnlSum     = 0;
                    let swapSum         = 0;

                    for (let i = 0; i < prePos.length; i++) {
                        const pos = prePos[i];
                        if (pos.openSec > s) continue;

                        const worstP = pos.dir === 1 ? tkLow : tkHigh;

                        activeMargin    += pos.bet;
                        closePnlSum     += pos.notionalDir  * (closeP   - pos.entryPrice) * pos.invEntry;
                        worstPnlSum     += pos.notionalDir  * (worstP   - pos.entryPrice) * pos.invEntry;
                        swapSum         += pos.swapPerSec   * (elapsed  - pos.openSec);
                    }

                    if (activeMargin <= 0) continue;

                    swapTotal       = Math.round(swapSum);
                    const worstEq   = activeMargin + worstPnlSum + swapTotal;
                    const closeEq   = activeMargin + closePnlSum + swapTotal;

                    if (worstEq <= activeMargin * 0.15 || closeEq <= activeMargin * 0.15) {
                        liquidated  = true;
                        finalEquity = 0;

                        break;
                    }

                    const maxPayout = activeMargin * 4;

                    if (closeEq >= maxPayout) {
                        takeProfitHit   = true;
                        finalEquity     = maxPayout;

                        break;
                    }

                    finalEquity = Math.max(0, Math.round(closeEq));
                }

                return {liquidated, takeProfitHit, swapTotal, payout: liquidated ? 0 : finalEquity};
            };

            const subAction = String(body.subAction || "");

            if (subAction === "OPEN") {
                const pair              = String(body.pair || "");
                const side              = String(body.side || "").toUpperCase();
                const leverage          = Number(body.leverage);
                const bet               = Math.floor(Number(body.bet));
                const remainingDaily    = DAILY_CASINO_BET_LIMIT - save.casinoDailyBet.FX;

                if (!FX_CONFIGS[pair])                              throw new Error("Invalid currency pair");
                if (side !== "LONG" && side !== "SHORT")            throw new Error("Invalid trade direction");
                if (![100, 250, 500, 1000].includes(leverage))      throw new Error("Invalid leverage");
                if (!Number.isFinite(bet) || bet < 1 || bet > 1000) throw new Error("Bet must be between 1 and 1,000 Stars");
                if (bet > remainingDaily)                           throw new Error(`Exceeds daily bet limit (${remainingDaily.toLocaleString()} Stars remaining)`);

                if (save.fxSession) {
                    const prevSec   =   save.fxSession.openedAt ? Math.min(299, Math.max(Number(save.fxSession.lastSec) || 0, Math.floor((Date.now() - save.fxSession.openedAt) / 1000))) : 299;
                    const prevRes   =   evaluateFxSession(save.fxSession, prevSec);
                    save.stars      +=  prevRes.payout;
                    save.fxSession  =   null;
                }

                if (save.stars < bet) throw new Error("Not enough stars");

                save.stars              -= bet;
                save.casinoDailyBet.FX  += bet;

                const cfg           = FX_CONFIGS[pair];
                const dir           = side === "LONG" ? 1 : -1;
                const candles       = generateFxCandles(cfg);
                const entryPrice    = cfg.base * (1 + dir * cfg.spread);

                save.fxSession = {
                    sessionId   : crypto.randomUUID(),
                    pair, candles,
                    swapLong    : cfg.swapLong,
                    swapShort   : cfg.swapShort,
                    spread      : cfg.spread,
                    swapScaled  : true,
                    openedAt    : Date.now(),
                    lastSec     : 0,
                    totalMargin : bet,
                    positions   : [{side, leverage, bet, entryPrice, openSec: 0}]
                };

                const conflictResponse = await persistPlayerSave(adminClient, userId, saveVersion, save);
                if (conflictResponse) return conflictResponse;

                return new Response(JSON.stringify({
                    stars           : save.stars,
                    casinoDailyBet  : save.casinoDailyBet,
                    session         : save.fxSession
                }), {headers: {...corsHeaders, "Content-Type": "application/json"}});
            }

            if (subAction === "ADD") {
                const fxSession         = save.fxSession;
                const sessionId         = String(body.sessionId || "");
                const side              = String(body.side || "").toUpperCase();
                const leverage          = Number(body.leverage);
                const bet               = Math.floor(Number(body.bet));
                const remainingDaily    = DAILY_CASINO_BET_LIMIT - save.casinoDailyBet.FX;

                if (!fxSession || fxSession.sessionId !== sessionId)    throw new Error("No active Forex session");
                if (side !== "LONG" && side !== "SHORT")                throw new Error("Invalid trade direction");
                if (fxSession.positions[0]?.side !== side)              throw new Error("Cannot hedge opposite direction in active session");
                if (![100, 250, 500, 1000].includes(leverage))          throw new Error("Invalid leverage");
                if (!Number.isFinite(bet) || bet < 1 || bet > 1000)     throw new Error("Bet must be between 1 and 1,000 Stars");
                if (bet > remainingDaily)                               throw new Error(`Exceeds daily bet limit (${remainingDaily.toLocaleString()} Stars remaining)`);
                if (save.stars < bet)                                   throw new Error("Not enough stars");

                const serverSec = fxSession.openedAt ? Math.min(299, Math.max(0, Math.floor((Date.now() - fxSession.openedAt) / 1000))) : 299;
                const minSec    = Math.min(299, Math.max(0, Number(fxSession.lastSec) || 0));
                const reqSec    = Math.min(299, Math.max(0, Math.floor(Number(body.atSec) || 0)));
                const atSec     = Math.min(299, Math.min(serverSec + 1, Math.max(minSec, reqSec)));

                const preCheck = evaluateFxSession(fxSession, atSec);
                if (preCheck.liquidated || preCheck.takeProfitHit) throw new Error("Forex session has already ended");

                save.stars              -= bet;
                save.casinoDailyBet.FX  += bet;

                const cIdx      = Math.floor(atSec / 5);
                const subIdx    = atSec % 5;
                const dir       = side === "LONG" ? 1 : -1;
                const livePrice = fxSession.candles[cIdx].ticks?.[subIdx]?.close ?? fxSession.candles[cIdx].close;
                const markPrice = livePrice * (1 + dir * (fxSession.spread || 0));

                fxSession.positions.push({side, leverage, bet, entryPrice: markPrice, openSec: atSec});

                fxSession.totalMargin   +=  bet;
                fxSession.lastSec       =   atSec;

                const conflictResponse = await persistPlayerSave(adminClient, userId, saveVersion, save);
                if (conflictResponse) return conflictResponse;

                return new Response(JSON.stringify({
                    stars           : save.stars,
                    casinoDailyBet  : save.casinoDailyBet,
                    session         : {
                        positions   : fxSession.positions,
                        totalMargin : fxSession.totalMargin
                    }
                }), {headers: {...corsHeaders, "Content-Type": "application/json"}});
            }

            if (subAction === "SETTLE") {
                const fxSession = save.fxSession;
                const sessionId = String(body.sessionId || "");

                if (!fxSession || fxSession.sessionId !== sessionId) throw new Error("No active Forex session");

                const serverSec =   fxSession.openedAt ? Math.min(299, Math.max(0, Math.floor((Date.now() - fxSession.openedAt) / 1000))) : 299;
                const minSec    =   Math.min(299, Math.max(0, Number(fxSession.lastSec) || 0));
                const reqSec    =   Math.min(299, Math.max(0, Math.floor(Number(body.closeSec) || 0)));
                const closeSec  =   serverSec >= 299 ? 299 : Math.min(299, Math.min(serverSec + 1, Math.max(minSec, reqSec)));
                const res       =   evaluateFxSession(fxSession, closeSec);
                save.stars      +=  res.payout;
                save.fxSession  =   null;

                const conflictResponse = await persistPlayerSave(adminClient, userId, saveVersion, save);
                if (conflictResponse) return conflictResponse;

                return new Response(JSON.stringify({
                    stars           : save.stars,
                    casinoDailyBet  : save.casinoDailyBet,
                    result          : {
                        liquidated  : res.liquidated,
                        swapTotal   : res.swapTotal,
                        payout      : res.payout
                    }
                }), {headers: {...corsHeaders, "Content-Type": "application/json"}});
            }

            throw new Error("Invalid Forex action");
        } else if (action === "CASINO_SYNERGY") {
            const SWAP_STEP         = 5;
            const HOUSE_EXTRA_CARDS = 3;
            const DW_SUITS          = ["Spades", "Hearts", "Diamonds", "Clubs"];
            const DW_RANKS          = ["R", "A", "K", "Q", "J", "10", "9", "8", "7", "6", "5", "4", "3", "2"];
            const DW_RANK_ORDER     = Object.fromEntries(DW_RANKS.map((r, i) => [r, 14 - i]));
            const DW_SUIT_ORDER     = {Clubs: 0, Diamonds: 1, Hearts: 2, Spades: 3};
            const DW_RANK_NUM       = {"2": 2, "3": 3, "4": 4, "5": 5, "6": 6, "7": 7, "8": 8, "9": 9, "10": 10, J: 11, Q: 12, K: 13, A: 14};
            const RARITY_PTS        = {SSR: 128, SR: 64, S: 32, A: 16, B: 8, C: 4, D: 3, E: 2, F: 1};
            const ROYAL_MASK        = (1 << 10) | (1 << 11) | (1 << 12) | (1 << 13) | (1 << 14);

            const POKER_HAND_META = {
                FIVE_OF_A_KIND  : {pts: 500, label: "Five of a Kind"},
                ROYAL_FLUSH     : {pts: 400, label: "Royal Flush"},
                STRAIGHT_FLUSH  : {pts: 250, label: "Straight Flush"},
                FOUR_OF_A_KIND  : {pts: 200, label: "Four of a Kind"},
                FULL_HOUSE      : {pts: 125, label: "Full House"},
                FLUSH           : {pts: 100, label: "Flush"},
                STRAIGHT        : {pts: 75,  label: "Straight"},
                THREE_OF_A_KIND : {pts: 50,  label: "Three of a Kind"},
                TWO_PAIR        : {pts: 30,  label: "Two Pair"},
                ONE_PAIR        : {pts: 15,  label: "One Pair"},
                HIGH_CARD       : {pts: 0,   label: "High Card"}
            };

            const STRAIGHT_WINDOW_MASKS = [
                [14, 2,  3,  4,  5],
                [2,  3,  4,  5,  6],
                [3,  4,  5,  6,  7],
                [4,  5,  6,  7,  8],
                [5,  6,  7,  8,  9],
                [6,  7,  8,  9,  10],
                [7,  8,  9,  10, 11],
                [8,  9,  10, 11, 12],
                [9,  10, 11, 12, 13],
                [10, 11, 12, 13, 14]
            ].map(w => w.reduce((m, r) => m | (1 << r), 0));

            const popcnt = (x) => {
                let c = 0;

                while (x) {
                    x &= x - 1;
                    c++;
                }

                return c;
            };

            const getCardLevel = (count) => count >= 6 ? 3 : count >= 3 ? 2 : count === 2 ? 1 : 0;

            const getEraKey = (year) => {
                if (!year)          return null;
                if (year < 2000)    return "Pre-2000s";
                if (year < 2010)    return "2000s";

                const start = Math.floor(year / 5) * 5;
                return `${start}-${start + 4}`;
            };

            const sortSlotsByRank = (slots) => [...slots].sort((a, b) => {
                const [sa, ra]  = a.split(":");
                const [sb, rb]  = b.split(":");
                const diff      = (DW_RANK_ORDER[rb] || 0) - (DW_RANK_ORDER[ra] || 0);

                return diff !== 0 ? diff : (DW_SUIT_ORDER[sb] || 0) - (DW_SUIT_ORDER[sa] || 0);
            });

            const DW_SUIT_IDX = {Spades: 0, Hearts: 1, Diamonds: 2, Clubs: 3};

            const evaluateBestPokerHand = (slotIds) => {
                let jokers          = 0;
                const rankCounts    = new Int8Array(15);
                const suitCounts    = new Int8Array(4);
                const suitRanks     = [0, 0, 0, 0];
                let allRanksMask    = 0;

                for (const slotId of (slotIds || [])) {
                    if (!slotId) continue;
                    const [suit, rank] = slotId.split(":");

                    if (rank === "R") {
                        jokers++;
                        continue;
                    }

                    const rn = DW_RANK_NUM  [rank];
                    const si = DW_SUIT_IDX  [suit];

                    if (!rn || si == null) continue;

                    rankCounts[rn]++;
                    suitCounts[si]++;

                    suitRanks[si]   |= (1 << rn);
                    allRanksMask    |= (1 << rn);
                }

                let maxRankCount = 0;
                for (let r = 2; r <= 14; r++) if (rankCounts[r] > maxRankCount) maxRankCount = rankCounts[r];

                if (maxRankCount + jokers >= 5) return "FIVE_OF_A_KIND";

                for (let s = 0; s < 4; s++)                                         if (popcnt(suitRanks[s] & ROYAL_MASK)   + jokers >= 5) return "ROYAL_FLUSH";
                for (let s = 0; s < 4; s++) for (const wm of STRAIGHT_WINDOW_MASKS) if (popcnt(suitRanks[s] & wm)           + jokers >= 5) return "STRAIGHT_FLUSH";

                if (maxRankCount + jokers >= 4) return "FOUR_OF_A_KIND";

                for (let r1 = 2; r1 <= 14; r1++) {
                    const n1 = Math.max(0, 3 - rankCounts[r1]);

                    if  (n1 > jokers)                                                                                   continue;
                    for (let r2 = 2; r2 <= 14; r2++) if (r1 !== r2 && n1 + Math.max(0, 2 - rankCounts[r2]) <= jokers)   return "FULL_HOUSE";
                }

                for (let s = 0; s < 4; s++)             if (suitCounts[s]               + jokers >= 5) return "FLUSH";
                for (const wm of STRAIGHT_WINDOW_MASKS) if (popcnt(allRanksMask & wm)   + jokers >= 5) return "STRAIGHT";

                if (maxRankCount + jokers >= 3) return "THREE_OF_A_KIND";

                for (let r1 = 2; r1 <= 14; r1++) {
                    const n1 = Math.max(0, 2 - rankCounts[r1]);

                    if  (n1 > jokers)                                                                           continue;
                    for (let r2 = r1 + 1; r2 <= 14; r2++) if (n1 + Math.max(0, 2 - rankCounts[r2]) <= jokers)   return "TWO_PAIR";
                }

                if (maxRankCount + jokers >= 2) return "ONE_PAIR";
                return "HIGH_CARD";
            };

            const evalCardSynergy = (entries, maxSlots, powerScale = 0.5) => {
                const filledEntries = (entries || []).filter(e => e?.key && gameData.charMap.has(e.key));
                const filled        = filledEntries.length;

                if (filled === 0) return 0;

                const completionPts = filled * 2 + (filled === maxSlots ? 16 : 0);
                let powerPts        = 0;

                const franchiseCounts   = new Map();
                const studioCounts      = new Map();
                const sourceCounts      = new Map();
                const eraCounts         = new Map();
                const genreCounts       = new Map();
                const tagCounts         = new Map();

                for (const entry of filledEntries) {
                    const c         = gameData.charMap.get(entry.key);
                    const tierPts   = RARITY_PTS[c.tier] || 1;
                    const level     = Math.max(0, Math.min(3, Number(entry.level) || 0));

                    powerPts += Math.round((tierPts + level * 4) * powerScale);

                    if (c.rootAnimeId)  franchiseCounts .set(c.rootAnimeId, (franchiseCounts    .get(c.rootAnimeId) || 0) + 1);
                    if (c.source)       sourceCounts    .set(c.source,      (sourceCounts       .get(c.source)      || 0) + 1);

                    const era = getEraKey(c.animeYear);
                    if (era) eraCounts.set(era, (eraCounts.get(era) || 0) + 1);

                    for (const s of c.studios   || []) studioCounts .set(s, (studioCounts   .get(s) || 0) + 1);
                    for (const g of c.genres    || []) genreCounts  .set(g, (genreCounts    .get(g) || 0) + 1);
                    for (const t of c.tags      || []) tagCounts    .set(t, (tagCounts      .get(t) || 0) + 1);
                }

                const calcPairSum = (countMap, weight, maxItems = Infinity) => {
                    const counts    = Array.from(countMap.values()).filter(cnt => cnt >= 2).sort((a, b) => b - a).slice(0, maxItems);
                    let pts         = 0;

                    for (const cnt of counts) pts += ((cnt * (cnt - 1)) / 2) * weight;
                    return Math.round(pts);
                };

                return (
                    completionPts + powerPts                +
                    calcPairSum(franchiseCounts,    16)     +
                    calcPairSum(studioCounts,       8)      +
                    calcPairSum(eraCounts,          4)      +
                    calcPairSum(genreCounts,        2, 3)   +
                    calcPairSum(sourceCounts,       1)      +
                    calcPairSum(tagCounts,          1, 3)
                );
            };

            const evalDeckWarHand = (entries, maxSlots) => {
                const slotIds   = (entries || []).map(e => e.slotId);
                const cardSyn   = evalCardSynergy(entries, maxSlots, 0.5);
                const pokerKey  = evaluateBestPokerHand(slotIds);
                const pokerMeta = POKER_HAND_META[pokerKey] || POKER_HAND_META.HIGH_CARD;

                return {
                    score       : cardSyn + pokerMeta.pts,
                    cardSynergy : cardSyn,
                    pokerKey,
                    pokerLabel  : pokerMeta.label,
                    pokerPts    : pokerMeta.pts
                };
            };

            const getSanitizedServerDeck = () => {
                const clean     = {};
                const usedKeys  = new Set();

                for (const suit of DW_SUITS) {
                    for (const rank of DW_RANKS) {
                        const slotId    = `${suit}:${rank}`;
                        const key       = save.deck?.[slotId];

                        if (!key || usedKeys.has(key) || !(save.inventory?.[key] > 0)) continue;

                        const c = gameData.charMap.get(key);
                        if (!c || c.deckSuit !== suit || c.deckRank !== rank) continue;

                        usedKeys.add(key);
                        clean[slotId] = key;
                    }
                }

                return clean;
            };

            const shuffle = (arr) => {
                const copy = [...arr];

                for (let i = copy.length - 1; i > 0; i--) {
                    const j             = Math.floor(Math.random() * (i + 1));
                    [copy[i], copy[j]]  = [copy[j], copy[i]];
                }

                return copy;
            };

            const getDeckWarIndex = () => {
                if (gameData.deckWarIndex) return gameData.deckWarIndex;

                const allSlots  = [];
                const bySlot    = new Map();

                for (const s of DW_SUITS) {
                    for (const r of DW_RANKS) {
                        const slotId = `${s}:${r}`;

                        allSlots.push   (slotId);
                        bySlot.set      (slotId, []);
                    }
                }

                const studioFreq    = new Map();
                const eraFreq       = new Map();

                for (const c of gameData.charMap.values()) {
                    const slotId = `${c.deckSuit || "Spades"}:${c.deckRank || "2"}`;

                    if  (bySlot.has(slotId))            bySlot      .get(slotId).push(c);
                    for (const s of c.studios || [])    studioFreq  .set(s, (studioFreq.get(s) || 0) + 1);

                    const era = getEraKey(c.animeYear);
                    if (era) eraFreq.set(era, (eraFreq.get(era) || 0) + 1);
                }

                const topStudios    = Array.from(studioFreq .entries()).sort((a, b) => b[1] - a[1]).slice(0, 5).map(e => e[0]);
                const topEras       = Array.from(eraFreq    .entries()).sort((a, b) => b[1] - a[1]).slice(0, 3).map(e => e[0]);

                gameData.deckWarIndex = {allSlots, bySlot, topStudios, topEras};
                return gameData.deckWarIndex;
            };

            const buildAdaptiveHouseDeck = (playerDeck, playerLevels) => {
                const {allSlots, bySlot, topStudios, topEras} = getDeckWarIndex();

                const playerDeckEntries = allSlots.map(slotId => ({
                    slotId,
                    key     : playerDeck    [slotId] || null,
                    level   : playerLevels  [slotId] || 0
                }));

                const playerTotalSyn    = evalCardSynergy(playerDeckEntries, 56, 1.0);
                const norm              = Math.max(0, Math.min(1, (playerTotalSyn - 5200) / 19500));
                const pCurate           = norm;
                const targetStudio      = topStudios    [Math.floor(Math.random() * Math.max(1, topStudios  .length))] || null;
                const targetEra         = topEras       [Math.floor(Math.random() * Math.max(1, topEras     .length))] || null;
                const houseDeck         = {};

                for (const slotId of allSlots) {
                    if (!playerDeck[slotId]) continue;

                    const pool = bySlot.get(slotId);
                    if (!pool || !pool.length) continue;

                    if (Math.random() >= pCurate) {
                        houseDeck[slotId] = pool[Math.floor(Math.random() * pool.length)].uniqueKey;
                        continue;
                    }

                    let best    = pool[0];
                    let bestVal = -1;
                    const step  = pool.length > 120 ? Math.floor(pool.length / 120) : 1;

                    for (let i = 0; i < pool.length; i += step) {
                        const c = pool[i];
                        let val = (RARITY_PTS[c.tier] || 1) * (0.4 + norm * 0.6);

                        if (targetStudio    && (c.studios || []).includes(targetStudio))    val += 55;
                        if (targetEra       && getEraKey(c.animeYear) === targetEra)        val += 20;

                        if (val > bestVal) {
                            bestVal = val;
                            best    = c;
                        }
                    }

                    houseDeck[slotId] = best.uniqueKey;
                }

                return {allSlots, houseDeck};
            };

            const subAction = String(body.subAction || "");

            if (subAction === "START") {
                const bet               = Math.floor(Number(body.bet));
                const remainingDaily    = DAILY_CASINO_BET_LIMIT - save.casinoDailyBet.SYNERGY;

                if (!Number.isFinite(bet) || bet < 1 || bet > 1000) throw new Error("Bet must be between 1 and 1,000 Stars");
                if (bet > remainingDaily)                           throw new Error(`Exceeds daily bet limit (${remainingDaily.toLocaleString()} Stars remaining)`);
                if (save.stars < bet)                               throw new Error("Not enough stars");

                save.stars                  -= bet;
                save.casinoDailyBet.SYNERGY += bet;

                const playerDeck    = getSanitizedServerDeck();
                const playerLevels  = {};

                for (const s of DW_SUITS) {
                    for (const r of DW_RANKS) {
                        const slotId            = `${s}:${r}`;
                        const key               = playerDeck[slotId];
                        playerLevels[slotId]    = key ? getCardLevel(save.inventory?.[key] || 1) : 0;
                    }
                }

                const {allSlots, houseDeck} = buildAdaptiveHouseDeck(playerDeck, playerLevels);

                const pShoe         = shuffle(allSlots);
                const playerSlots   = sortSlotsByRank(pShoe.slice(0, 7));
                const playerShoe    = pShoe.slice(7);
                const hShoe         = shuffle(allSlots);
                const dealerSlots   = sortSlotsByRank(hShoe.slice(0, 7 + HOUSE_EXTRA_CARDS));

                const playerHand = playerSlots.map(slotId => ({
                    slotId,
                    key     : playerDeck    [slotId] || null,
                    level   : playerLevels  [slotId] || 0
                }));

                const dealerHand = dealerSlots.map(slotId => ({
                    slotId,
                    key     : houseDeck     [slotId] || null,
                    level   : playerLevels  [slotId] || 0
                }));

                const slotSwapCounts = Array(7).fill(0);
                const hiddenCount    = Math.max         (0,             dealerHand.length - 7);
                const playerEval     = evalDeckWarHand  (playerHand,    7);
                const dealerVisHand  = dealerHand.slice (hiddenCount);
                const dealerVisEval  = evalDeckWarHand  (dealerVisHand, 7);

                save.synergySession = {
                    version                 : 2,
                    bet, playerDeck, playerLevels, playerHand, playerShoe, dealerHand, slotSwapCounts,
                    totalSwapCost           : 0,
                    dealerVisibleSynergy    : dealerVisEval.score,
                    dealerVisiblePoker      : dealerVisEval.pokerLabel
                };

                const conflictResponse = await persistPlayerSave(adminClient, userId, saveVersion, save);
                if (conflictResponse) return conflictResponse;

                return new Response(JSON.stringify({
                    stars           : save.stars,
                    casinoDailyBet  : save.casinoDailyBet,
                    game: {
                        status                  : "ACTIVE",
                        bet,
                        payout                  : 0,
                        playerHand,
                        dealerVisibleHand       : dealerVisHand,
                        dealerHiddenCount       : hiddenCount,
                        dealerVisibleSynergy    : dealerVisEval .score,
                        dealerVisiblePoker      : dealerVisEval .pokerLabel,
                        playerSynergy           : playerEval    .score,
                        playerPoker             : playerEval    .pokerLabel,
                        slotSwapCounts,
                        totalSwapCost           : 0,
                        playerNetSynergy        : playerEval    .score,
                        remainingShoe           : playerShoe    .length,
                        dealerSynergy           : null,
                        dealerPoker             : null
                    }
                }), {headers: {...corsHeaders, "Content-Type": "application/json"}});
            }

            const syn = save.synergySession;
            if (!syn || syn.version !== 2 || !Array.isArray(syn.playerHand) || !Array.isArray(syn.dealerHand)) throw new Error("No active Deck War session");

            if (subAction === "SWAP") {
                const removeSlot    = String(body.removeSlot || "");
                const idx           = syn.playerHand.findIndex(c => c.slotId === removeSlot);

                if (idx === -1)                                                 throw new Error("Card is not in your current hand");
                if (!Array.isArray(syn.playerShoe) || !syn.playerShoe.length)   throw new Error("No cards remaining in your deck to swap in");

                const nextSlotId = syn.playerShoe.shift();

                const nextEntry  = {
                    slotId  : nextSlotId,
                    key     : syn.playerDeck?.      [nextSlotId] || null,
                    level   : syn.playerLevels?.    [nextSlotId] || 0
                };

                if (!Array.isArray(syn.slotSwapCounts) || syn.slotSwapCounts.length !== syn.playerHand.length) syn.slotSwapCounts = Array(syn.playerHand.length).fill(0);

                const slotSwaps = Math.max(0, Math.floor(Number(syn.slotSwapCounts[idx]) || 0));
                const cost      = (slotSwaps + 1) * SWAP_STEP;

                syn.playerHand      [idx]   =   nextEntry;
                syn.slotSwapCounts  [idx]   =   slotSwaps + 1;
                syn.totalSwapCost           +=  cost;

                const conflictResponse = await persistPlayerSave(adminClient, userId, saveVersion, save);
                if (conflictResponse) return conflictResponse;

                const hiddenCount   = Math.max              (0,                 syn.dealerHand.length - 7);
                const playerEval    = evalDeckWarHand       (syn.playerHand,    7);
                const dealerVisHand = syn.dealerHand.slice  (hiddenCount);
                const dealerVisEval = typeof syn.dealerVisibleSynergy === "number" ? {score: syn.dealerVisibleSynergy, pokerLabel: syn.dealerVisiblePoker || ""} : evalDeckWarHand(dealerVisHand, 7);

                return new Response(JSON.stringify({
                    stars           : save.stars,
                    casinoDailyBet  : save.casinoDailyBet,
                    game: {
                        status                  : "ACTIVE",
                        bet                     : syn.bet,
                        payout                  : 0,
                        playerHand              : syn               .playerHand,
                        swappedInSlot           : nextSlotId,
                        dealerVisibleHand       : dealerVisHand,
                        dealerHiddenCount       : hiddenCount,
                        dealerVisibleSynergy    : dealerVisEval     .score,
                        dealerVisiblePoker      : dealerVisEval     .pokerLabel,
                        playerSynergy           : playerEval        .score,
                        playerPoker             : playerEval        .pokerLabel,
                        slotSwapCounts          : syn               .slotSwapCounts,
                        totalSwapCost           : syn               .totalSwapCost,
                        playerNetSynergy        : playerEval        .score - syn.totalSwapCost,
                        remainingShoe           : syn.playerShoe    .length,
                        dealerSynergy           : null,
                        dealerPoker             : null
                    }
                }), {headers: {...corsHeaders, "Content-Type": "application/json"}});
            }

            if (subAction === "FINISH") {
                const playerEval        = evalDeckWarHand(syn.playerHand, 7);
                const playerNetSynergy  = playerEval.score - syn.totalSwapCost;
                const dealerEval        = evalDeckWarHand(syn.dealerHand, syn.dealerHand.length);
                const dealerSynergy     = dealerEval.score;

                let status = "LOSE";
                let payout = 0;

                if (playerNetSynergy > dealerSynergy) {
                    status = "WIN";
                    payout = syn.bet * 2;
                } else if (playerNetSynergy === dealerSynergy) {
                    status = "PUSH";
                    payout = syn.bet;
                }

                save.stars += payout;

                const finalState = {
                    status,
                    bet                 : syn           .bet,
                    payout,
                    playerHand          : syn           .playerHand,
                    dealerHand          : syn           .dealerHand,
                    dealerHiddenCount   : 0,
                    playerSynergy       : playerEval    .score,
                    playerPoker         : playerEval    .pokerLabel,
                    totalSwapCost       : syn           .totalSwapCost,
                    playerNetSynergy,
                    dealerSynergy,
                    dealerPoker         : dealerEval    .pokerLabel
                };

                save.synergySession = null;

                const conflictResponse = await persistPlayerSave(adminClient, userId, saveVersion, save);
                if (conflictResponse) return conflictResponse;

                return new Response(JSON.stringify({
                    stars           : save.stars,
                    casinoDailyBet  : save.casinoDailyBet,
                    game            : finalState
                }), {headers: {...corsHeaders, "Content-Type": "application/json"}});
            }

            throw new Error("Invalid Deck War action");
        } else if (action === "TABI_ABORT") {
            const td = save.tabiDaily;

            if (!td.started)    throw new Error("Today's Tabi hasn't started");
            if (td.completed)   throw new Error("Today's Tabi has ended");

            td.completed    = true;
            td.dailyAwarded = true;
            td.dailyEarned  = 0;

            const conflictResponse = await persistPlayerSave(adminClient, userId, saveVersion, save);
            if (conflictResponse) return conflictResponse;
            return new Response(JSON.stringify({tabiDaily: save.tabiDaily, tabiWeekly: save.tabiWeekly, stars: save.stars, dailyBanners: bannerPayload}), {headers: {...corsHeaders, "Content-Type": "application/json"}});
        } else if (action === "TABI_START") {
            if (save.tabiDaily.completed) throw new Error("Today's Tabi has ended");
            save.tabiDaily.started = true;

            const conflictResponse = await persistPlayerSave(adminClient, userId, saveVersion, save);
            if (conflictResponse) return conflictResponse;
            return new Response(JSON.stringify({tabiDaily: save.tabiDaily, tabiWeekly: save.tabiWeekly, stars: save.stars, dailyBanners: bannerPayload}), {headers: {...corsHeaders, "Content-Type": "application/json"}});
        } else if (action === "TABI_ANSWER") {
            const [y, m, d] = dailyBanners.jstDate.split("-").map(Number);
            const dow       = new Date(Date.UTC(y, m - 1, d)).getUTCDay();

            const DAY_CONFIG = {
                1: {route: "West",  qCount: 7, target: 20, maxStep: 5,  types: Array(7).fill("PERSON")},
                2: {route: "North", qCount: 7, target: 20, maxStep: 5,  types: Array(7).fill("WORK")},
                3: {route: "West",  qCount: 6, target: 20, maxStep: 5,  types: Array(6).fill("PERSON")},
                4: {route: "North", qCount: 6, target: 20, maxStep: 5,  types: Array(6).fill("WORK")},
                5: {route: "West",  qCount: 5, target: 20, maxStep: 5,  types: Array(5).fill("PERSON")},
                6: {route: "North", qCount: 5, target: 20, maxStep: 5,  types: Array(5).fill("WORK")},
                0: {route: "Loop",  qCount: 6, target: 30, maxStep: 30, types: null}
            };

            const cfg                   = DAY_CONFIG[dow];
            const rng                   = mulberry32(hashSeed(`anigacha-tabi-${dailyBanners.jstDate}`));
            const TABI_LEX_WORD_COUNTS  = ["ONE_WORD", "TWO_WORDS", "THREE_WORDS", "FOUR_WORDS", "FIVE_PLUS_WORDS"];
            const TABI_LEX_POSITIONAL   = ["STARTS_WITH", "ENDS_WITH", "STARTS_ENDS"];
            const TABI_LEX_CONTAINS     = ["HAS_LETTER", "HAS_LETTERS", "HAS_SUBSTRING"];
            const TABI_LEX_TYPES        = [...TABI_LEX_WORD_COUNTS, "ALLITERATION", "DOUBLE_LETTER", ...TABI_LEX_POSITIONAL, ...TABI_LEX_CONTAINS, "HAS_NUMBER", "HAS_PUNCTUATION"];

            const isValidLexCombo = (typeA, typeB) => {
                if (typeA === typeB)                                                                                            return false;
                if (TABI_LEX_WORD_COUNTS    .includes(typeA) && TABI_LEX_WORD_COUNTS    .includes(typeB))                       return false;
                if (TABI_LEX_POSITIONAL     .includes(typeA) && TABI_LEX_POSITIONAL     .includes(typeB))                       return false;
                if (TABI_LEX_CONTAINS       .includes(typeA) && TABI_LEX_CONTAINS       .includes(typeB))                       return false;
                if ((typeA === "ONE_WORD" && typeB === "ALLITERATION") || (typeB === "ONE_WORD" && typeA === "ALLITERATION"))   return false;
                                                                                                                                return true;
            };

            const TABI_LEX_COMBO_PAIRS = (() => {
                const pairs = [];

                for (let i = 0; i < TABI_LEX_TYPES.length; i++) {
                    for (let j = i + 1; j < TABI_LEX_TYPES.length; j++) {
                        if (isValidLexCombo(TABI_LEX_TYPES[i], TABI_LEX_TYPES[j])) pairs.push([TABI_LEX_TYPES[i], TABI_LEX_TYPES[j]]);
                    }
                }

                return pairs;
            })();

            const firstAlphaCode = (str) => {
                for (let i = 0; i < str.length; i++) {
                    const code = str.charCodeAt(i);

                    if (code >= 65 && code <= 90)   return code;
                    if (code >= 97 && code <= 122)  return code - 32;
                }

                return 0;
            };

            const lastAlphaCode = (str) => {
                for (let i = str.length - 1; i >= 0; i--) {
                    const code = str.charCodeAt(i);

                    if (code >= 65 && code <= 90)   return code;
                    if (code >= 97 && code <= 122)  return code - 32;
                }

                return 0;
            };

            const checkSingleLexPart = (str, part) => {
                switch (part.type) {
                    case "ONE_WORD"         : return str.split(/\s+/).filter(Boolean).length === 1;
                    case "TWO_WORDS"        : return str.split(/\s+/).filter(Boolean).length === 2;
                    case "THREE_WORDS"      : return str.split(/\s+/).filter(Boolean).length === 3;
                    case "FOUR_WORDS"       : return str.split(/\s+/).filter(Boolean).length === 4;
                    case "FIVE_PLUS_WORDS"  : return str.split(/\s+/).filter(Boolean).length >=  5;

                    case "ALLITERATION"     : {
                        const words = str.split(/\s+/).filter(Boolean);
                        if (words.length < 2) return false;

                        const f0 = firstAlphaCode(words[0]);
                        return f0 !== 0 && f0 === firstAlphaCode(words[words.length - 1]);
                    }

                    case "DOUBLE_LETTER"    : return /([A-Za-z])\1/i.test(str);
                    case "STARTS_WITH"      : return firstAlphaCode(str) === part.val.charCodeAt(0);
                    case "ENDS_WITH"        : return lastAlphaCode (str) === part.val.charCodeAt(0);
                    case "STARTS_ENDS"      : return firstAlphaCode(str) === part.val.charCodeAt(0) && lastAlphaCode(str) === part.val2.charCodeAt(0);
                    case "HAS_LETTER"       : return str.toUpperCase().includes(part.val);
                    case "HAS_LETTERS"      : {const u = str.toUpperCase(); return u.includes(part.val) && u.includes(part.val2)}
                    case "HAS_SUBSTRING"    : return str.toUpperCase().includes(part.val);
                    case "HAS_NUMBER"       : return /\d/.test(str);
                    case "HAS_PUNCTUATION"  : return /[^\p{L}\p{N}\s]/u.test(str);
                    default                 : return false;
                }
            };

            const checkLexicalRule = (rawStrings, lexParts) => {
                if (!rawStrings || !Array.isArray(lexParts) || !lexParts.length) return false;

                for (let i = 0; i < rawStrings.length; i++) {
                    const raw = rawStrings[i];
                    if (!raw) continue;

                    const str = String(raw).trim();
                    if (!str) continue;

                    let ok = true;

                    for (let j = 0; j < lexParts.length; j++) {
                        if (!checkSingleLexPart(str, lexParts[j])) {
                            ok = false;
                            break;
                        }
                    }

                    if (ok) return true;
                }

                return false;
            };

            const hasGenre = (target, g) => Array.isArray(target.genres) ? target.genres.includes(g) : Boolean(target.genres?.has?.(g));

            const checkPromptRule = (prompt, target, idxSetItem) => {
                const rule = prompt.rule;

                if (rule === "GENRE")                   return hasGenre(target, prompt.value);
                if (rule === "SOURCE")                  return target.source === prompt.value;
                if (rule === "ERA"                  ||
                    rule === "STUDIO"               ||
                    rule === "FRANCHISE"            ||
                    rule === "TAG")                     return Boolean(prompt.idxs?.has(idxSetItem));
                if (rule === "INT_GENRE_ERA"        ||
                    rule === "INT_GENRE_STUDIO"     ||
                    rule === "INT_GENRE_FRANCHISE"  ||
                    rule === "INT_GENRE_TAG")           return Boolean(prompt.idxs?.has(idxSetItem))    &&  hasGenre(target, prompt.genre);
                if (rule === "INT_GENRE_SOURCE")        return target.source === prompt.source          &&  hasGenre(target, prompt.genre);
                if (rule === "INT_SOURCE_ERA"       ||
                    rule === "INT_SOURCE_STUDIO"    ||
                    rule === "INT_SOURCE_TAG")          return target.source === prompt.source          &&  Boolean(prompt.idxs?.has(idxSetItem));
                if (rule === "INT_ERA_STUDIO"       ||
                    rule === "INT_ERA_FRANCHISE"    ||
                    rule === "INT_ERA_TAG"          ||
                    rule === "INT_STUDIO_FRANCHISE" ||
                    rule === "INT_STUDIO_TAG")          return Boolean(prompt.idxsA?.has(idxSetItem))   &&  Boolean(prompt.idxsB?.has(idxSetItem));
                if (rule === "INT_LEX_GENRE")           return hasGenre(target, prompt.genre)           &&  checkLexicalRule(prompt.kind === "PERSON" ? [target.name] : [target.romaji, target.english], prompt.lexParts);
                if (rule === "INT_LEX_SOURCE")          return target.source === prompt.source          &&  checkLexicalRule(prompt.kind === "PERSON" ? [target.name] : [target.romaji, target.english], prompt.lexParts);
                if (rule === "INT_LEX_ERA"          ||
                    rule === "INT_LEX_STUDIO"       ||
                    rule === "INT_LEX_FRANCHISE"    ||
                    rule === "INT_LEX_TAG")             return Boolean(prompt.idxs?.has(idxSetItem))    &&  checkLexicalRule(prompt.kind === "PERSON" ? [target.name] : [target.romaji, target.english], prompt.lexParts);
                if (rule === "LEX"                  ||
                    rule === "LEX_COMBO")               return                                              checkLexicalRule(prompt.kind === "PERSON" ? [target.name] : [target.romaji, target.english], prompt.lexParts);

                return false;
            };

            const getPromptSignature = (p) => {
                const lexSig = (p.lexParts || []).map(lp => [lp.type, lp.val, lp.val2].filter(Boolean).join(":")).join("+");
                return [p.kind, p.rule, p.value, p.genre, p.era, p.studio, p.source, p.franchise, p.tag, lexSig].filter(Boolean).join("|");
            };

            const getPromptCriteria = (p) => {
                const criteria = [];

                if (["GENRE", "ERA", "STUDIO", "SOURCE", "FRANCHISE", "TAG"].includes(p.rule) && p.value)   criteria.push(`${p.rule}:${p.value}`);
                if (p.genre)                                                                                criteria.push(`GENRE:${p.genre}`);
                if (p.era)                                                                                  criteria.push(`ERA:${p.era}`);
                if (p.studio)                                                                               criteria.push(`STUDIO:${p.studio}`);
                if (p.source)                                                                               criteria.push(`SOURCE:${p.source}`);
                if (p.franchise)                                                                            criteria.push(`FRANCHISE:${p.franchise}`);
                if (p.tag)                                                                                  criteria.push(`TAG:${p.tag}`);

                for (const lp of (p.lexParts || [])) {
                    criteria.push(`LEX:${lp.type}`);

                    if (lp.val)     criteria.push(`LEX_VAL:${lp.val}`);
                    if (lp.val2)    criteria.push(`LEX_VAL:${lp.val2}`);
                }

                return criteria;
            };

            const getMovementTier = (idx, totalCount, maxStep, kind = "WORK") => {
                const rankRatio     = idx >= 0 ? (idx / Math.max(1, totalCount - 1)) : 0;
                const curvedRatio   = Math.pow(rankRatio, kind === "PERSON" ? 0.5 : 0.75);

                return Math.max(1, Math.min(maxStep, Math.ceil(curvedRatio * maxStep)));
            };

            const hasEnoughMatches = (prompt, minPerTier = (dow === 0 ? 1 : 5)) => {
                const tierCounts    = new Array(cfg.maxStep + 1).fill(0);
                let satisfiedTiers  = 0;

                const recordTier = (tier) => {
                    if (tierCounts[tier] < minPerTier) {
                        tierCounts[tier] += 1;

                        if (tierCounts[tier] === minPerTier) {
                            satisfiedTiers += 1;
                            if (satisfiedTiers === cfg.maxStep) return true;
                        }
                    }

                    return false;
                };

                if (prompt.kind === "PERSON") {
                    const totalChars    = gameData.charList.length;
                    const iterIdxs      = (prompt.idxsA && prompt.idxsB) ? (prompt.idxsA.size <= prompt.idxsB.size ? prompt.idxsA : prompt.idxsB) : prompt.idxs;

                    if (iterIdxs) {
                        if (iterIdxs.size < cfg.maxStep * minPerTier) return false;

                        for (const charIdx of iterIdxs) {
                            const row = gameData.charList[charIdx];
                            if (!row) continue;

                            const c = gameData.charMap.get(row[0]);

                            if (c && checkPromptRule(prompt, c, charIdx)) {
                                const tier = getMovementTier(charIdx, totalChars, cfg.maxStep, "PERSON");
                                if (recordTier(tier)) return true;
                            }
                        }

                        return false;
                    }

                    for (const c of gameData.charMap.values()) {
                        if (checkPromptRule(prompt, c, c.charIdx)) {
                            const tier = getMovementTier(c.charIdx, totalChars, cfg.maxStep, "PERSON");
                            if (recordTier(tier)) return true;
                        }
                    }
                } else {
                    const totalAnimes   = Math.max(1, gameData.animeRankMap.size);
                    let animeIdx        = 0;

                    for (const [animeId, keysForAnime] of gameData.animeToCharKeys.entries()) {
                        const repChar = gameData.charMap.get(keysForAnime[0]);

                        if (repChar && checkPromptRule(prompt, repChar, repChar.charIdx)) {
                            const rankIdx   = gameData.animeRankMap.get(animeId) ?? animeIdx;
                            const tier      = getMovementTier(rankIdx, totalAnimes, cfg.maxStep);

                            if (recordTier(tier)) return true;
                        }

                        animeIdx += 1;
                    }
                }

                return false;
            };

            const pickValidPrompt = (builders, usedSignatures, usedCriteria) => {
                const isUnused      = (_, sig, criteria) => !usedSignatures.has(sig) && !criteria.some(c => usedCriteria.has(c));
                const minPerTier    = dow === 0 ? 1 : 5;

                const recordUsed = (sig, criteria) => {
                    usedSignatures.add(sig);
                    for (const c of criteria) usedCriteria.add(c);
                };

                for (let attempt = 0; attempt < 100; attempt++) {
                    const fn        = builders[Math.floor(rng() * builders.length)];
                    const candidate = fn();

                    if (!candidate) continue;

                    const sig       = getPromptSignature    (candidate);
                    const criteria  = getPromptCriteria     (candidate);

                    if (!isUnused(candidate, sig, criteria)) continue;

                    if (candidate.lexParts?.length === 2) {
                        const posPart   = candidate.lexParts.find(p => TABI_LEX_POSITIONAL  .includes(p.type));
                        const contPart  = candidate.lexParts.find(p => TABI_LEX_CONTAINS    .includes(p.type));

                        if (posPart && contPart) {
                            const posLetters    = [posPart.val, posPart.val2].filter(Boolean);
                            const contChars     = contPart.type === "HAS_SUBSTRING" ? contPart.val.split("") : [contPart.val, contPart.val2].filter(Boolean);

                            if (posLetters.some(l => contChars.includes(l))) continue;
                        }
                    }

                    if (hasEnoughMatches(candidate, minPerTier)) {
                        recordUsed(sig, criteria);
                        return candidate;
                    }
                }

                for (const fn of builders) {
                    const fallback = fn();
                    if (!fallback) continue;

                    const sig       = getPromptSignature    (fallback);
                    const criteria  = getPromptCriteria     (fallback);

                    if (isUnused(fallback, sig, criteria)) {
                        recordUsed(sig, criteria);
                        return fallback;
                    }
                }

                return builders[0]();
            };

            const buildDailyPrompts = () => {
                const types = dow === 0 ? (() => {
                    const arr = ["PERSON", "PERSON", "PERSON", "WORK", "WORK", "WORK"];

                    for (let i = arr.length - 1; i > 0; i--) {
                        const j             = Math.floor(rng() * (i + 1));
                        [arr[i], arr[j]]    = [arr[j], arr[i]];
                    }

                    return arr;
                })() : cfg.types;

                const prompts           = [];
                const usedSignatures    = new Set();
                const usedCriteria      = new Set();
                let lastBucketIdx       = -1;
                const eras              = gameData.themedOptions.ERA        || [];
                const franchises        = gameData.themedOptions.FRANCHISE  || [];
                const genres            = gameData.themedOptions.GENRE      || [];
                const studios           = gameData.themedOptions.STUDIO     || [];
                const sources           = gameData.themedOptions.SOURCE     || [];
                const tags              = gameData.themedOptions.TAG        || [];
                const letters           = "ABCDEFGHIJKLMNOPQRSTUVWXYZ".split("");
                const pick              = (arr) => arr[Math.floor(rng() * arr.length)];

                const pickDistinctTwo = (arr) => {
                    const idx1  = Math.floor(rng() * arr.length);
                    let idx2    = Math.floor(rng() * (arr.length - 1));

                    if (idx2 >= idx1) idx2 += 1;
                    return [arr[idx1], arr[idx2]];
                };

                const buildLexPart = (type, excludedLetters = []) => {
                    const pool = excludedLetters.length ? letters.filter(l => !excludedLetters.includes(l)) : letters;

                    switch (type) {
                        case "STARTS_WITH"      :
                        case "ENDS_WITH"        :
                        case "HAS_LETTER"       : return {type, val: pick(pool)};
                        case "STARTS_ENDS"      : {const l1 = pick(pool), l2 = pick(pool);          return {type, val: l1, val2: l2}}
                        case "HAS_LETTERS"      : {const [l1, l2] = pickDistinctTwo(pool).sort();   return {type, val: l1, val2: l2}}
                        case "HAS_SUBSTRING"    : {const l1 = pick(pool), l2 = pick(pool);          return {type, val: `${l1}${l2}`}}
                        default                 : return {type};
                    }
                };

                const buildLexicalBuilders = (kind) => [
                    ...TABI_LEX_TYPES       .map(type               => () => ({kind, rule: "LEX", lexParts: [buildLexPart(type)]})),
                    ...TABI_LEX_COMBO_PAIRS .map(([typeA, typeB])   => () => {
                        const partA     = buildLexPart(typeA);
                        const excluded  = TABI_LEX_POSITIONAL.includes(typeA) && TABI_LEX_CONTAINS.includes(typeB) ? [partA.val, partA.val2].filter(Boolean) : [];
                        const partB     = buildLexPart(typeB, excluded);

                        return {kind, rule: "LEX_COMBO", lexParts: [partA, partB]};
                    })
                ];

                const CATEGORY_META = {
                    GENRE       : {pool: genres,        prop: "genre",      hasIdxs: false},
                    ERA         : {pool: eras,          prop: "era",        hasIdxs: true},
                    STUDIO      : {pool: studios,       prop: "studio",     hasIdxs: true},
                    SOURCE      : {pool: sources,       prop: "source",     hasIdxs: false},
                    FRANCHISE   : {pool: franchises,    prop: "franchise",  hasIdxs: true},
                    TAG         : {pool: tags,          prop: "tag",        hasIdxs: true}
                };

                const REVERSE_PAIRS = new Set(["ERA_SOURCE", "STUDIO_SOURCE", "FRANCHISE_SOURCE", "TAG_SOURCE"]);
                const getIdxSet     = (item) => item._idxSet || (item._idxSet = new Set(item.idxs));

                const buildKindBuilders = (kind) => {
                    const catKeys = kind === "PERSON" ? ["GENRE", "ERA", "STUDIO", "SOURCE", "FRANCHISE"] : ["GENRE", "ERA", "STUDIO", "SOURCE", "TAG"];

                    const singleBuilders = catKeys
                        .filter (cat => CATEGORY_META[cat].pool.length)
                        .map    (cat => () => {
                            const meta  = CATEGORY_META[cat];
                            const item  = pick(meta.pool);
                            const obj   = {kind, rule: cat, value: item.title};

                            if (meta.hasIdxs) obj.idxs = getIdxSet(item);
                            return obj;
                        });

                    const intersectionBuilders = [];

                    for (let a = 0; a < catKeys.length; a++) {
                        for (let b = a + 1; b < catKeys.length; b++) {
                            const catA  = catKeys[a];
                            const catB  = catKeys[b];
                            const metaA = CATEGORY_META[catA];
                            const metaB = CATEGORY_META[catB];

                            if (!metaA.pool.length || !metaB.pool.length || (catA === "SOURCE" && catB === "FRANCHISE") || (catA === "FRANCHISE" && catB === "SOURCE")) continue;
                            const isReverse = REVERSE_PAIRS.has(`${catA}_${catB}`);

                            const [firstCat,    secondCat]  = isReverse ? [catB,    catA]   : [catA,    catB];
                            const [firstMeta,   secondMeta] = isReverse ? [metaB,   metaA]  : [metaA,   metaB];

                            intersectionBuilders.push(() => {
                                const item1 = pick(firstMeta    .pool);
                                const item2 = pick(secondMeta   .pool);

                                const obj = {
                                    kind,
                                    rule                : `INT_${firstCat}_${secondCat}`,
                                    [firstMeta  .prop]  : item1.title,
                                    [secondMeta .prop]  : item2.title
                                };

                                if      (firstMeta  .hasIdxs && secondMeta.hasIdxs) {obj.idxsA  = getIdxSet(item1); obj.idxsB = getIdxSet(item2)}
                                else if (firstMeta  .hasIdxs)                       obj.idxs    = getIdxSet(item1);
                                else if (secondMeta .hasIdxs)                       obj.idxs    = getIdxSet(item2);

                                return obj;
                            });
                        }
                    }

                    for (const cat of catKeys) {
                        const meta = CATEGORY_META[cat];
                        if (!meta.pool.length) continue;

                        for (const lexType of TABI_LEX_TYPES) {
                            intersectionBuilders.push(() => {
                                const item = pick(meta.pool);

                                const obj = {
                                    kind,
                                    rule        : `INT_LEX_${cat}`,
                                    [meta.prop] : item.title,
                                    lexParts    : [buildLexPart(lexType)]
                                };

                                if (meta.hasIdxs) obj.idxs = getIdxSet(item);
                                return obj;
                            });
                        }
                    }

                    return {singleBuilders, intersectionBuilders, lexicalBuilders: buildLexicalBuilders(kind)};
                };

                const buildersByKind = {PERSON: buildKindBuilders("PERSON"), WORK: buildKindBuilders("WORK")};

                for (let i = 0; i < cfg.qCount; i++) {
                    const kind                                                      = types[i];
                    const {singleBuilders, intersectionBuilders, lexicalBuilders}   = buildersByKind[kind];
                    const buckets                                                   = [singleBuilders, intersectionBuilders, lexicalBuilders].filter(b => b.length);

                    if (buckets.length) {
                        const eligibleIndices   = buckets.map((_, idx) => idx).filter(idx => buckets.length === 1 || idx !== lastBucketIdx);
                        const chosenBucketIdx   = pick(eligibleIndices);
                        lastBucketIdx           = chosenBucketIdx;

                        prompts.push(pickValidPrompt(buckets[chosenBucketIdx], usedSignatures, usedCriteria));
                    }
                }

                return prompts;
            };

            let prompts;

            if (cachedTabiPrompts.date === dailyBanners.jstDate && cachedTabiPrompts.prompts) prompts = cachedTabiPrompts.prompts;
            else {
                prompts = buildDailyPrompts();
                cachedTabiPrompts = {date: dailyBanners.jstDate, prompts};
            }

            const td = save.tabiDaily;

            if (!td.started)                    throw new Error("Start today's Tabi first");
            if (td.completed)                   throw new Error("Today's Tabi has ended");
            if (td.qIndex >= prompts.length)    throw new Error("No questions remaining");

            const prompt        = prompts[td.qIndex];
            const passed        = body.passed === true;
            const uniqueKey     = typeof body.uniqueKey === "string" ? body.uniqueKey   .trim() : "";
            const animeId       = typeof body.animeId   === "string" ? body.animeId     .trim() : "";
            let stationsMoved   = 0;
            let obscurityPct    = 0;

            if (!passed) {
                if (prompt.kind === "PERSON") {
                    const char = gameData.charMap.get(uniqueKey);
                    if (!char) throw new Error("Character not found");

                    let charIdx         = char.charIdx;
                    const hasFranchise  = Boolean(prompt.franchise) || String(prompt.rule || "").includes("FRANCHISE");

                    if (!checkPromptRule(prompt, char, charIdx))        throw new Error("Wrong character");
                    if (!hasFranchise && body.disambiguated !== true)   throw new Error("Specify the anime this character is from");

                    const normTargetName    = String(char.name || "").trim().toLowerCase();
                    const targetAnimeTitles = new Set([char.romaji, char.english].filter(Boolean).map(t => t.trim().toLowerCase()));

                    for (const candidate of gameData.charMap.values()) {
                        if (candidate.charIdx <= charIdx || (String(candidate.name || "").trim().toLowerCase() !== normTargetName)) continue;

                        const sharesScope = hasFranchise || candidate.animeId === char.animeId || (char.rootAnimeId && candidate.rootAnimeId === char.rootAnimeId) || [candidate.romaji, candidate.english].filter(Boolean).some(t => targetAnimeTitles.has(t.trim().toLowerCase()));
                        if (sharesScope && checkPromptRule(prompt, candidate, candidate.charIdx)) charIdx = candidate.charIdx;
                    }

                    const rankRatio     = charIdx >= 0 ? (charIdx / Math.max(1, gameData.charList.length - 1)) : 0;
                    const curvedRatio   = Math.pow      (rankRatio, 0.5);
                    obscurityPct        = Math.round    (rankRatio * 100);
                    stationsMoved       = Math.max      (1, Math.min(cfg.maxStep, Math.ceil(curvedRatio * cfg.maxStep)));
                } else {
                    const keysForAnime = gameData.animeToCharKeys.get(animeId);
                    if (!keysForAnime || keysForAnime.length === 0) throw new Error("Anime not found");

                    const repChar = gameData.charMap.get(keysForAnime[0]);
                    if (!repChar || !checkPromptRule(prompt, repChar, repChar.charIdx)) throw new Error("Wrong anime");

                    const animeIdx      = gameData.animeRankMap.get(animeId) ?? Math.max(0, gameData.animeRankMap.size - 1);
                    const rankRatio     = animeIdx / Math.max(1, gameData.animeRankMap.size - 1);
                    const curvedRatio   = Math.pow      (rankRatio, 0.75);
                    obscurityPct        = Math.round    (rankRatio * 100);
                    stationsMoved       = Math.max      (1, Math.min(cfg.maxStep, Math.ceil(curvedRatio * cfg.maxStep)));
                }
            }

            if (dow === 0) {
                const totalSteps    =   td.station + stationsMoved;
                td.laps             +=  Math.floor(totalSteps / 30);
                td.station          =   totalSteps % 30;
            } else td.station       =   Math.min(20, td.station + stationsMoved);

            td.answers.push({
                qIndex      : td.qIndex,
                kind        : prompt.kind,
                uniqueKey   : prompt.kind === "PERSON"  ? uniqueKey : null,
                animeId     : prompt.kind === "WORK"    ? animeId   : null,
                stationsMoved, obscurityPct
            });

            td.qIndex += 1;

            if (td.qIndex >= cfg.qCount || (dow !== 0 && td.station === 20)) {
                td.completed = true;

                if (!td.dailyAwarded) {
                    td.dailyAwarded = true;
                    let earnedStars = 0;

                    if (dow === 0) {
                        const distFromTokyo = Math.min(td.station, 30 - td.station);
                        earnedStars         = (20 * Math.min(5, td.laps)) + Math.max(0, 20 - (5 * distFromTokyo));
                    } else earnedStars      = 6 * td.station;

                    td.dailyEarned  = earnedStars;
                    save.stars      += earnedStars;

                    if (earnedStars >= 120) {
                        if (!save.tabiWeekly.completedDates.includes(dailyBanners.jstDate)) save.tabiWeekly.completedDates.push(dailyBanners.jstDate);

                        if (save.tabiWeekly.completedDates.length >= 5 && !save.tabiWeekly.weeklyAwarded) {
                            save.tabiWeekly.weeklyAwarded = true;
                            save.stars += 120;
                        }
                    }
                }
            }

            const conflictResponse = await persistPlayerSave(adminClient, userId, saveVersion, save);
            if (conflictResponse) return conflictResponse;
            return new Response(JSON.stringify({tabiDaily: save.tabiDaily, tabiWeekly: save.tabiWeekly, stars: save.stars, dailyBanners: bannerPayload}), {headers: {...corsHeaders, "Content-Type": "application/json"}});
        }

        const lockedSet     = new Set(save.lockedCards || []);
        const rolledResults = [];
        let playerAnilistAnimeSet = null;
        const getPlayerAnilistAnimeSet = () => playerAnilistAnimeSet || (playerAnilistAnimeSet = new Set(save.anilistAnimeIds.map(String)));

        if (action === "LINK_ANILIST") {
            const rawAnilist = typeof body.anilistUsername === "string" ? body.anilistUsername.trim().slice(0, 32) : "";
            if (!rawAnilist) throw new Error("AniList username is required");

            const currentJstYear        = dailyBanners.jstDate.slice(0, 4);
            const historySet            = new Set(save.linkedAnilistHistory.map(s => s.toLowerCase()));
            const isSameCurrent         = save.anilistUsername && rawAnilist.toLowerCase() === save.anilistUsername.toLowerCase();
            const isPreviouslyLinked    = historySet.has(rawAnilist.toLowerCase());

            if (!isSameCurrent && !isPreviouslyLinked) {
                if (save.lastAnilistChangeJstYear === currentJstYear) throw new Error("You have already used your AniList account change this year (resets Jan 1 JST)");
                save.lastAnilistChangeJstYear = currentJstYear;
            }

            const {canonicalName, animeIds} = await fetchAnilistUserAnimeIds(rawAnilist);

            save.anilistUsername = canonicalName;
            save.anilistAnimeIds = animeIds;

            historySet.add(rawAnilist       .toLowerCase());
            historySet.add(canonicalName    .toLowerCase());

            save.linkedAnilistHistory = Array.from(historySet);
        } else if (action === "UNLINK_ANILIST") {
            save.anilistUsername = null;
            save.anilistAnimeIds = [];
            save.fiftyFifty.LIST = null;
        } else if (action === "SET_FIFTY_FIFTY") {
            const bannerType    = body.bannerType;
            const uniqueKey     = body.uniqueKey || null;
            const isThemed      = THEMED_KEYS.includes(bannerType);
            const validBanner   = bannerType === "STANDARD" || bannerType === "HOF" || bannerType === "LIST" || isThemed;

            if (!validBanner) throw new Error("Invalid banner type");

            if (!uniqueKey) {
                if (isThemed)   delete save.fiftyFifty.THEMED[bannerType];
                else            save.fiftyFifty[bannerType] = null;
            } else {
                const char = gameData.charMap.get(uniqueKey);

                if (!char)                                                                  throw new Error("Invalid character");
                if (!FIFTY_FIFTY_TIERS.has(char.tier))                                      throw new Error("Only S, SR, or SSR characters can be selected for 50/50");
                if ((save.inventory[uniqueKey] || 0) >= 6)                                  throw new Error("Character is already maxed out");

                if (isThemed) {
                    const availableCategories = dailyBanners.activeCategories;

                    if (!availableCategories.includes(bannerType))                          throw new Error("Banner not active today");
                    if (!dailyBanners.activeEntries[bannerType].keySet.has(uniqueKey))      throw new Error("Character not in banner");

                    save.fiftyFifty.THEMED[bannerType] = {
                        date        : dailyBanners.jstDate,
                        uniqueKey   : uniqueKey
                    };
                } else if (bannerType === "LIST") {
                    if (!save.anilistUsername)                                              throw new Error("AniList account not linked");
                    if (!char.animeId || !getPlayerAnilistAnimeSet().has(char.animeId))     throw new Error("Character not in AniList");

                    save.fiftyFifty.LIST            = uniqueKey;
                } else save.fiftyFifty[bannerType]  = uniqueKey;
            }

            const conflictResponse = await persistPlayerSave(adminClient, userId, saveVersion, save);
            if (conflictResponse) return conflictResponse;

            return new Response(JSON.stringify({fiftyFifty: save.fiftyFifty}), {headers: {...corsHeaders, "Content-Type": "application/json"}});
        } else if (action === "SUMMON") {
            const bannerType    = body.bannerType || "STANDARD";
            const isThemed      = THEMED_KEYS.includes(bannerType);
            const isListBanner  = bannerType === "LIST";

            if (isThemed) {
                const availableCategories = dailyBanners.activeCategories;
                if (!availableCategories.includes(bannerType)) throw new Error("That themed banner is not active today");
            }

            if (isListBanner && !save.anilistUsername) throw new Error("Link your AniList account first");

            const isFreeStandard    = bannerType === "STANDARD" && save.lastFreeSummonDate !== dailyBanners.jstDate;
            const cost              = isFreeStandard ? 0 : (COSTS[bannerType] ?? 80);

            if (save.stars < cost) throw new Error("Not enough stars");

            save.stars -= cost;
            if (isFreeStandard) save.lastFreeSummonDate = dailyBanners.jstDate;

            const isHOF             = bannerType === "HOF";
            const customRarities    = isHOF ? HOF_RARITIES : RARITIES;
            let categoryTierMap     = null;

            if (isThemed) {
                const entry = dailyBanners.activeEntries[bannerType];
                if (!entry.tierMap) entry.tierMap = buildTierMapFromKeys(entry.keys, gameData);
                categoryTierMap = entry.tierMap;
            } else if (isListBanner) {
                const listKeys = getKeysForAnimeIds(save.anilistAnimeIds, gameData);
                if (listKeys.length === 0) throw new Error("No characters in the database matched your AniList");
                categoryTierMap = buildTierMapFromKeys(listKeys, gameData);
            }

            let activeFiftyKey = null;

            if (isThemed) {
                const themedSelection = save.fiftyFifty.THEMED?.[bannerType];
                if (themedSelection?.date === dailyBanners.jstDate) activeFiftyKey = themedSelection.uniqueKey;
            } else                                                  activeFiftyKey = save.fiftyFifty[bannerType] || null;

            let activeFiftyChar = activeFiftyKey ? gameData.charMap.get(activeFiftyKey) : null;

            if (activeFiftyChar && (!FIFTY_FIFTY_TIERS.has(activeFiftyChar.tier) || (save.inventory[activeFiftyKey] || 0) >= 6)) {
                activeFiftyChar = null;

                if (isThemed)   delete save.fiftyFifty.THEMED[bannerType];
                else            save.fiftyFifty[bannerType] = null;
            }

            for (let i = 0; i < 10; i++) {
                const guaranteeTier     = i === 0 ? (isHOF ? "A" : "B") : null;
                const isCategorySlot    = Boolean(categoryTierMap && (isListBanner || i < 5));
                const tier              = selectRarityTier(guaranteeTier, customRarities);
                const pool              = isCategorySlot ? categoryTierMap[tier] : gameData.globalBuckets[tier];

                let chosenKey;

                if (activeFiftyChar && activeFiftyChar.tier === tier && (save.inventory[activeFiftyChar.uniqueKey] || 0) < 6 && Math.random() < 0.5)    chosenKey = activeFiftyChar.uniqueKey;
                else                                                                                                                                    chosenKey = pool[Math.floor(Math.random() * pool.length)];

                const prevCount             = save.inventory[chosenKey] || 0;
                const isMaxed               = prevCount >= 6;
                const autoSoldStars         = isMaxed ? rarityInfoMap.get(tier).sellValue : 0;
                const count                 = isMaxed ? prevCount : prevCount + 1;

                save.inventory[chosenKey] = count;

                if (activeFiftyChar && chosenKey === activeFiftyChar.uniqueKey && count >= 6) {
                    activeFiftyChar = null;

                    if (isThemed)   delete save.fiftyFifty.THEMED[bannerType];
                    else            save.fiftyFifty[bannerType] = null;
                }

                if (autoSoldStars > 0)          save.stars += autoSoldStars;
                if (AUTO_LOCK_TIERS.has(tier))  lockedSet.add(chosenKey);

                const sparkKey              = isThemed ? "THEMED" : bannerType;
                save.sparkPoints[sparkKey]  = (save.sparkPoints[sparkKey] || 0) + 1;

                if      (isThemed)      save.themedPulls[bannerType]    = (save.themedPulls[bannerType] || 0) + 1;
                else if (isListBanner)  save.listPulls                  = (save.listPulls               || 0) + 1;
                else if (isHOF)         save.hofPulls                   = (save.hofPulls                || 0) + 1;
                else                    save.totalPulls                 = (save.totalPulls              || 0) + 1;

                rolledResults.push({uniqueKey: chosenKey, occurrenceCount: count, autoSoldStars});
            }
        } else if (action === "SELL") {
            const key   = body.uniqueKey;
            const count = save.inventory[key] || 0;
            const char  = gameData.charMap.get(key);

            if (!char || count <= 0 || lockedSet.has(key)) throw new Error("Cannot sell card");
            save.stars += rarityInfoMap.get(char.tier).sellValue * getSellMultiplier(count);
            delete save.inventory[key];
            for (const [slotId, assignedKey] of Object.entries(save.deck)) {if (assignedKey === key) delete save.deck[slotId]}

            const conflictResponse = await persistPlayerSave(adminClient, userId, saveVersion, save);
            if (conflictResponse) return conflictResponse;

            return new Response(JSON.stringify({stars: save.stars, soldKey: key, deck: save.deck}), {headers: {...corsHeaders, "Content-Type": "application/json"}});
        } else if (action === "SELL_ALL") {
            for (const [key, count] of Object.entries(save.inventory)) {
                if (count > 0 && !lockedSet.has(key)) {
                    const char = gameData.charMap.get(key);

                    if (char) {
                        save.stars += rarityInfoMap.get(char.tier).sellValue * getSellMultiplier(count);
                        delete save.inventory[key];
                    }
                }
            }

            for (const [slotId, assignedKey] of Object.entries(save.deck)) if (!save.inventory[assignedKey]) delete save.deck[slotId];
        } else if (action === "SAVE_DECK") {
            const incoming = body.deck;
            if (!incoming || typeof incoming !== "object" || Array.isArray(incoming))   throw new Error("Invalid deck payload");

            const nextDeck  = {};
            const usedChars = new Set();

            for (const [slotId, uniqueKey] of Object.entries(incoming)) {
                if (!uniqueKey) continue;
                const [suit, rank] = String(slotId).split(":");

                if (!VALID_DECK_SUITS.has(suit) || !VALID_DECK_RANKS.has(rank))         throw new Error(`Invalid deck slot: ${slotId}`);
                if (typeof uniqueKey !== "string")                                      throw new Error("Invalid character key");
                if (usedChars.has(uniqueKey))                                           throw new Error("Duplicate character in deck");
                if (!(save.inventory[uniqueKey] > 0))                                   throw new Error("You must own every character in your deck");

                const char = gameData.charMap.get(uniqueKey);

                if (!char)                                                              throw new Error("Character not found");
                if (char.deckSuit !== suit || char.deckRank !== rank)                   throw new Error(`${uniqueKey} does not match ${rank} of ${suit}`);

                usedChars.add(uniqueKey);
                nextDeck[slotId] = uniqueKey;
            }

            save.deck = nextDeck;

            const conflictResponse = await persistPlayerSave(adminClient, userId, saveVersion, save);
            if (conflictResponse) return conflictResponse;

            return new Response(JSON.stringify({deck: save.deck}), {headers: {...corsHeaders, "Content-Type": "application/json"}});
        } else if (action === "SPARK") {
            const {bannerType, uniqueKey}   = body;
            const isThemed                  = THEMED_KEYS.includes(bannerType);

            if (isThemed) {
                const availableCategories = dailyBanners.activeCategories;

                if (!availableCategories.includes(bannerType))                      throw new Error("Banner not active today");
                if (!dailyBanners.activeEntries[bannerType].keySet.has(uniqueKey))  throw new Error("Character not in banner");
            } else if (bannerType === "LIST") {
                if (!save.anilistUsername) throw new Error("AniList account not linked");

                const char = gameData.charMap.get(uniqueKey);
                if (!char?.animeId || !getPlayerAnilistAnimeSet().has(char.animeId)) throw new Error("Character not in AniList");
            }

            const char      = gameData.charMap.get(uniqueKey);
            const cost      = char      ? rarityInfoMap.get(char.tier).sparkCost    : Infinity;
            const sparkKey  = isThemed  ? "THEMED"                                  : bannerType;

            if (!char)                                      throw new Error("Invalid character");
            if ((save.inventory[uniqueKey]  || 0) >= 6)     throw new Error("Character is already maxed out");
            if ((save.sparkPoints[sparkKey] || 0) < cost)   throw new Error("Not enough spark points");

            save.sparkPoints[sparkKey]  -=  cost;
            save.inventory[uniqueKey]   =   (save.inventory[uniqueKey] || 0) + 1;

            lockedSet.add(uniqueKey);
        } else if (action === "TOGGLE_LOCK") {
            const key = body.uniqueKey;

            if (save.inventory[key]) {
                if (lockedSet.has(key)) lockedSet.delete    (key);
                else                    lockedSet.add       (key);
            }

            save.lockedCards = Array.from(lockedSet);

            const conflictResponse = await persistPlayerSave(adminClient, userId, saveVersion, save);
            if (conflictResponse) return conflictResponse;

            return new Response(JSON.stringify({ok: true, lockedCards: save.lockedCards}), {headers: {...corsHeaders, "Content-Type": "application/json"}});
        } else if (action === "CLAIM_DAILY_STARS") {
            if (save.lastDailyStarsDate === dailyBanners.jstDate) throw new Error("Daily stars already claimed today");

            save.stars              +=  120;
            save.lastDailyStarsDate =   dailyBanners.jstDate;

            const conflictResponse = await persistPlayerSave(adminClient, userId, saveVersion, save);
            if (conflictResponse) return conflictResponse;

            return new Response(JSON.stringify({stars: save.stars, lastDailyStarsDate: save.lastDailyStarsDate}), {headers: {...corsHeaders, "Content-Type": "application/json"}});
        } else if (action === "SET_PROFILE") {
            const currentJstYear    = dailyBanners.jstDate.slice(0, 4);
            const discordName       = typeof body.discordName === "string" ? body.discordName.trim().slice(0, 24) : "";
            const rawName           = typeof body.displayName === "string" ? body.displayName.trim().slice(0, 24) : "";
            const nextName          = rawName || discordName;

            if (nextName && nextName !== save.displayName) {
                const isDiscordVariant = discordName !== "" && nextName.toLowerCase() === discordName.toLowerCase();

                if (!isDiscordVariant) {
                    if (save.lastNameChangeJstYear === currentJstYear) throw new Error("You have already used your custom name change this year (resets Jan 1 JST)");
                    save.lastNameChangeJstYear = currentJstYear;
                }

                save.displayName = nextName;
            }

            if (typeof body.anilistUsername === "string" && body.anilistUsername.trim() !== "") {
                const rawAnilist = body.anilistUsername.trim().slice(0, 32);

                if (rawAnilist !== save.anilistUsername) {
                    const historySet            = new Set(save.linkedAnilistHistory.map(s => s.toLowerCase()));
                    const isSameCaseVariant     = save.anilistUsername && rawAnilist.toLowerCase() === save.anilistUsername.toLowerCase();
                    const isPreviouslyLinked    = historySet.has(rawAnilist.toLowerCase());

                    if (!isSameCaseVariant && !isPreviouslyLinked) {
                        if (save.lastAnilistChangeJstYear === currentJstYear) throw new Error("You have already used your AniList account change this year (resets Jan 1 JST)");
                        save.lastAnilistChangeJstYear = currentJstYear;
                    }

                    const {canonicalName, animeIds} = await fetchAnilistUserAnimeIds(rawAnilist);
                    save.anilistUsername            = canonicalName;
                    save.anilistAnimeIds            = animeIds;

                    historySet.add(rawAnilist       .toLowerCase());
                    historySet.add(canonicalName    .toLowerCase());

                    save.linkedAnilistHistory = Array.from(historySet);
                }
            }

            if (body.photo && body.photo.uniqueKey) {
                const key   = body.photo.uniqueKey;
                const char  = gameData.charMap.get(key);

                if (!char || !(save.inventory[key] > 0)) throw new Error("You must own this character to set them as your photo");
                const clamp = (n, min, max, fallback) => typeof n === "number" && Number.isFinite(n) ? Math.min(Math.max(n, min), max) : fallback;

                save.profilePhoto = {
                    uniqueKey   : key,
                    tier        : char.tier,
                    x           : clamp(body.photo.x,       -100,   100,    0),
                    y           : clamp(body.photo.y,       -100,   100,    0),
                    zoom        : clamp(body.photo.zoom,    1,      3,      0),
                    rotate      : clamp(body.photo.rotate,  -180,   180,    0),
                };
            }
        }

        save.lockedCards = Array.from(lockedSet);

        const conflictResponse = await persistPlayerSave(adminClient, userId, saveVersion, save);
        if (conflictResponse) return conflictResponse;

        const responsePayload = bannerPayload ? {save, rolledResults, dailyBanners: bannerPayload} : {save, rolledResults};
        return new Response(JSON.stringify(responsePayload), {headers: {...corsHeaders, "Content-Type": "application/json"}});
    } catch (err) {return new Response(JSON.stringify({error: err.message}), {
        status  : 400,
        headers : { ...corsHeaders, "Content-Type": "application/json"}
    })}
});