const LOOP_STATIONS = [
    "Tokyo",
    "Kanda",
    "Akihabara",
    "Okachimachi",
    "Ueno",
    "Uguisudani",
    "Nippori",
    "Nishi-Nippori",
    "Tabata",
    "Komagome",
    "Sugamo",
    "Otsuka",
    "Ikebukuro",
    "Mejiro",
    "Takadanobaba",
    "Shin-Okubo",
    "Shinjuku",
    "Yoyogi",
    "Harajuku",
    "Shibuya",
    "Ebisu",
    "Meguro",
    "Gotanda",
    "Osaki",
    "Shinagawa",
    "Takanawa Gateway",
    "Tamachi",
    "Hamamatsucho",
    "Shimbashi",
    "Yurakucho"
];

const WEST_STATIONS = [
    "Tokyo",
    "Shinagawa",
    "Yokohama",
    "Odawara",
    "Atami",
    "Shizuoka",
    "Hamamatsu",
    "Toyohashi",
    "Nagoya",
    "Maibara",
    "Kyoto",
    "Shin-Osaka",
    "Okayama",
    "Hiroshima",
    "Kokura",
    "Hakata",
    "Kumamoto",
    "Kagoshima-Chuo",
    "Ibusuki",
    "Yamakawa",
    "Nishi-Oyama"
];

const NORTH_STATIONS = [
    "Tokyo",
    "Ueno",
    "Omiya",
    "Utsunomiya",
    "Koriyama",
    "Fukushima",
    "Sendai",
    "Ichinoseki",
    "Morioka",
    "Hachinohe",
    "Shin-Aomori",
    "Shin-Hakodate-Hokuto",
    "Oshamambe",
    "Otaru",
    "Sapporo",
    "Iwamizawa",
    "Takikawa",
    "Asahikawa",
    "Nayoro",
    "Horonobe",
    "Wakkanai"
];

const SCHEDULE = {
    1: {route: "West",  stations: WEST_STATIONS,    qCount: 7, maxStep: 5},
    2: {route: "North", stations: NORTH_STATIONS,   qCount: 7, maxStep: 5},
    3: {route: "West",  stations: WEST_STATIONS,    qCount: 6, maxStep: 5},
    4: {route: "North", stations: NORTH_STATIONS,   qCount: 6, maxStep: 5},
    5: {route: "West",  stations: WEST_STATIONS,    qCount: 5, maxStep: 5},
    6: {route: "North", stations: NORTH_STATIONS,   qCount: 5, maxStep: 5},
    0: {route: "Loop",  stations: LOOP_STATIONS,    qCount: 6, maxStep: 30}
};

const TIME_LIMIT                = 30;
const EXTRA_TIME_BONUS          = 15;
const TABI_SUG_BATCH_SIZE       = 50;
const tabiExpandedQuestionLogs  = new Set();
const tabiPromptsCacheMap       = new Map();
let tabiState                   = null;
let tabiTrainingState           = null;
let tabiWeeklyState             = null;
let tabiAnimeCatalog            = [];
let tabiPrewarmHandle           = null;
let tabiPrewarmUsingIdle        = false;
let tabiBusy                    = false;
let tabiSyncQueue               = Promise.resolve();
let tabiPendingSyncs            = 0;
let tabiTimerRaf                = null;
let tabiActiveQuestionKey       = null;
let tabiQuestionReadyAt         = 0;
let tabiTimerStartMs            = 0;
let tabiTimerTotalSec           = TIME_LIMIT;
let tabiDisambigState           = null;
let tabiPendingTargetPage       = null;
let tabiFilteredSuggestions     = [];
let tabiSuggestionIndex         = -1;
let tabiRenderedSugCount        = 0;

function tabiShuffleWithSeed(items, seedStr) {
    const arr = items.slice();
    const rng = tabiMulberry32(tabiHashSeed(seedStr));

    for (let i = arr.length - 1; i > 0; i--) {
        const j = Math.floor(rng() * (i + 1));
        [arr[i], arr[j]] = [arr[j], arr[i]];
    }

    return arr;
}

function tabiFormatTierAnswers(items, maxShown = 5, shuffleSeed = "") {
    if (!Array.isArray(items) || items.length === 0) return null;

    const ordered   = shuffleSeed ? tabiShuffleWithSeed(items, shuffleSeed) : items;
    const extraCnt  = ordered.length - maxShown;
    const parts     = extraCnt > 0 ? [...ordered.slice(0, maxShown).map(escapeHTML), escapeHTML(`${extraCnt.toLocaleString()} more`)] : ordered.map(escapeHTML);

    if (parts.length === 1) return parts[0];
    if (parts.length === 2) return `${parts[0]} and ${parts[1]}`;
                            return `${parts.slice(0, -1).join(", ")}, and ${parts[parts.length - 1]}`;
}

function tabiIsLexicalPrompt(prompt) {
    if (!prompt) return false;
    return String(prompt.rule || "").startsWith("LEX") || String(prompt.rule || "").startsWith("INT_LEX_");
}

function tabiIsPositionalPrompt(prompt) {
    if (!prompt || !Array.isArray(prompt.lexParts)) return false;
    return prompt.lexParts.some(lp => TABI_LEX_POSITIONAL.includes(lp.type));
}

function tabiHashSeed(str) {
    let h = 1779033703 ^ str.length;

    for (let i = 0; i < str.length; i++) {
        h = Math.imul(h ^ str.charCodeAt(i), 3432918353);
        h = (h << 13) | (h >>> 19);
    }

    return (h >>> 0);
}

function tabiMulberry32(seed) {return function () {
    let t = (seed += 0x6D2B79F5);

    t =         Math.imul(t ^ (t >>> 15),   t | 1);
    t ^= t +    Math.imul(t ^ (t >>> 7),    t | 61);

    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}}

function tabiGetJstDow(jstDateStr) {
    const [y, m, d] = jstDateStr.split("-").map(Number);
    return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
}

function tabiWithArticle(word) {
    const trimmed = String(word || "").trim();
    const article = /^[aeiou]/i.test(trimmed) ? "an" : "a";

    return `${article} ${trimmed}`;
}

const TABI_ERA_LABELS = {
    "Pre-2000s"     : "the 20th century",
    "2000s"         : "the 2000s",      
    "Early-2010s"   : "2010-2014",
    "Late-2010s"    : "2015-2019",
    "Early-2020s"   : "2020-2022",
    "Mid-2020s"     : "2023-2026"
};

function tabiFormatEra(title) {return TABI_ERA_LABELS[title] || `${title}`}

const tabiTierTableCache        = new Map();
let tabiAnimeMap                = new Map();
let tabiWarmPromise             = null;
let tabiCharsByNormName         = null;
let tabiAnimesByNormTitle       = null;
let tabiAllAnimesByNormTitle    = null;

function tabiBuildAnimeCatalog() {
    if (tabiAnimeCatalog.length > 0 || !characterPool.length) return;
    const byAnime = new Map();

    for (let i = 0; i < characterPool.length; i++) {
        const c     = characterPool[i];
        c._tabiIdx  = i;

        if (!c.animeId) continue;

        if (!byAnime.has(c.animeId)) byAnime.set(c.animeId, {
            animeId         : c.animeId,
            romaji          : c.animeRomaji     || c.animeEnglish   || `Anime #${c.animeId}`,
            english         : c.animeEnglish    || c.animeRomaji    || `Anime #${c.animeId}`,
            animeYear       : c.animeYear       ?? null,
            genres          : c.genres  instanceof Set ? c.genres   : new Set(c.genres  || []),
            studios         : c.studios instanceof Set ? c.studios  : new Set(c.studios || []),
            source          : c.source,
            animeCount      : Number(c.animeCount) || 0,
            animeRankIdx    : 0
        });
    }

    tabiAnimeCatalog    = Array.from(byAnime.values()).sort((a, b) => (b.animeCount - a.animeCount) || a.animeId.localeCompare(b.animeId));
    tabiAnimeMap        = new Map();

    for (let idx = 0; idx < tabiAnimeCatalog.length; idx++) {
        const entry         = tabiAnimeCatalog[idx];
        entry.animeRankIdx  = idx;

        tabiAnimeMap.set(entry.animeId, entry);
    }

    tabiCharsByNormName         = null;
    tabiAnimesByNormTitle       = null;
    tabiAllAnimesByNormTitle    = null;

    tabiTierTableCache.clear();
}

function tabiKeysToAnimeSet(keys, cacheProp, p) {
    if (!keys)          return null;
    if (p[cacheProp])   return p[cacheProp];
    if (keys._animeIds) return (p[cacheProp] = keys._animeIds);

    const ids = new Set();

    for (const k of keys) {
        const animeId = characterMap.get(k)?.animeId;
        if (animeId) ids.add(animeId);
    }

    keys._animeIds  = ids;
    p[cacheProp]    = ids;

    return ids;
}

const TABI_LEX_WORD_COUNTS  = ["ONE_WORD", "TWO_WORDS", "THREE_WORDS", "FOUR_WORDS", "FIVE_PLUS_WORDS"];
const TABI_LEX_POSITIONAL   = ["STARTS_WITH", "ENDS_WITH", "STARTS_ENDS"];
const TABI_LEX_CONTAINS     = ["HAS_LETTER", "HAS_LETTERS", "HAS_SUBSTRING"];
const TABI_LEX_TYPES        = [...TABI_LEX_WORD_COUNTS, "ALLITERATION", "DOUBLE_LETTER", ...TABI_LEX_POSITIONAL, ...TABI_LEX_CONTAINS, "HAS_NUMBER", "HAS_PUNCTUATION"];

function tabiIsValidLexCombo(typeA, typeB) {
    if (typeA === typeB)                                                                                            return false;
    if (TABI_LEX_WORD_COUNTS    .includes(typeA) && TABI_LEX_WORD_COUNTS    .includes(typeB))                       return false;
    if (TABI_LEX_POSITIONAL     .includes(typeA) && TABI_LEX_POSITIONAL     .includes(typeB))                       return false;
    if (TABI_LEX_CONTAINS       .includes(typeA) && TABI_LEX_CONTAINS       .includes(typeB))                       return false;
    if ((typeA === "ONE_WORD" && typeB === "ALLITERATION") || (typeB === "ONE_WORD" && typeA === "ALLITERATION"))   return false;
                                                                                                                    return true;
}

const TABI_LEX_COMBO_PAIRS = (() => {
    const pairs = [];

    for (let i = 0; i < TABI_LEX_TYPES.length; i++) {
        for (let j = i + 1; j < TABI_LEX_TYPES.length; j++) {
            if (tabiIsValidLexCombo(TABI_LEX_TYPES[i], TABI_LEX_TYPES[j])) pairs.push([TABI_LEX_TYPES[i], TABI_LEX_TYPES[j]]);
        }
    }

    return pairs;
})();

const TABI_LEX_FLAG_ALLIT   = 1;
const TABI_LEX_FLAG_DBL     = 2;
const TABI_LEX_FLAG_NUM     = 4;
const TABI_LEX_FLAG_PUNCT   = 8;

function tabiFirstAlphaCode(str) {
    for (let i = 0; i < str.length; i++) {
        const code = str.charCodeAt(i);

        if (code >= 65 && code <= 90)   return code;
        if (code >= 97 && code <= 122)  return code - 32;
    }

    return 0;
}

function tabiLastAlphaCode(str) {
    for (let i = str.length - 1; i >= 0; i--) {
        const code = str.charCodeAt(i);

        if (code >= 65 && code <= 90)   return code;
        if (code >= 97 && code <= 122)  return code - 32;
    }

    return 0;
}

function tabiFirstAlpha(str) {
    const code = tabiFirstAlphaCode(String(str || ""));
    return code ? String.fromCharCode(code) : null;
}

function tabiLastAlpha(str) {
    const code = tabiLastAlphaCode(String(str || ""));
    return code ? String.fromCharCode(code) : null;
}

function tabiComputeLexMeta(str) {
    const words = str.split(/\s+/).filter(Boolean);
    const wc    = words.length;
    let flags   = 0;

    if (wc >= 2) {
        const f0 = tabiFirstAlphaCode(words[0]);
        if (f0 !== 0 && f0 === tabiFirstAlphaCode(words[wc - 1])) flags |= TABI_LEX_FLAG_ALLIT;
    }

    if (/([A-Za-z])\1/i.test(str))      flags |= TABI_LEX_FLAG_DBL;
    if (/\d/.test(str))                 flags |= TABI_LEX_FLAG_NUM;
    if (/[^\p{L}\p{N}\s]/u.test(str))   flags |= TABI_LEX_FLAG_PUNCT;

    const upper = str.toUpperCase();
    let mask    = 0;

    for (let i = 0; i < upper.length; i++) {
        const code = upper.charCodeAt(i);
        if (code >= 65 && code <= 90) mask |= (1 << (code - 65));
    }

    return {wc, flags, first: tabiFirstAlphaCode(str), last: tabiLastAlphaCode(str), mask, upper};
}

function tabiGetCharLexMeta(c) {
    if (c._tabiLexMeta) return c._tabiLexMeta;

    const trimmed = String(c.name || "").trim();
    if (!trimmed) return (c._tabiLexMeta = []);

    return (c._tabiLexMeta = [tabiComputeLexMeta(trimmed)]);
}

function tabiGetAnimeLexMeta(a) {
    if (a._tabiLexMeta) return a._tabiLexMeta;

    const r     = String(a.romaji   || "").trim();
    const e     = String(a.english  || "").trim();
    const metas = [];

    if (r)              metas.push(tabiComputeLexMeta(r));
    if (e && e !== r)   metas.push(tabiComputeLexMeta(e));

    return (a._tabiLexMeta = metas);
}

function tabiCompileLexPart(part) {
    switch (part.type) {
        case "ONE_WORD"         : return (m) => m.wc ===    1;
        case "TWO_WORDS"        : return (m) => m.wc ===    2;
        case "THREE_WORDS"      : return (m) => m.wc ===    3;
        case "FOUR_WORDS"       : return (m) => m.wc ===    4;
        case "FIVE_PLUS_WORDS"  : return (m) => m.wc >=     5;
        case "ALLITERATION"     : return (m) => (m.flags & TABI_LEX_FLAG_ALLIT) !== 0;
        case "DOUBLE_LETTER"    : return (m) => (m.flags & TABI_LEX_FLAG_DBL)   !== 0;
        case "HAS_NUMBER"       : return (m) => (m.flags & TABI_LEX_FLAG_NUM)   !== 0;
        case "HAS_PUNCTUATION"  : return (m) => (m.flags & TABI_LEX_FLAG_PUNCT) !== 0;
        case "STARTS_WITH"      : {const c      = part.val.charCodeAt(0);                                                       return (m) => m.first           === c}
        case "ENDS_WITH"        : {const c      = part.val.charCodeAt(0);                                                       return (m) => m.last            === c}
        case "STARTS_ENDS"      : {const c1     = part.val.charCodeAt(0), c2 = part.val2.charCodeAt(0);                         return (m) => m.first           === c1 && m.last === c2}
        case "HAS_LETTER"       : {const bit    = 1 << (part.val.charCodeAt(0) - 65);                                           return (m) => (m.mask & bit)    !== 0}
        case "HAS_LETTERS"      : {const bits   = (1 << (part.val.charCodeAt(0) - 65)) | (1 << (part.val2.charCodeAt(0) - 65)); return (m) => (m.mask & bits)   === bits}

        case "HAS_SUBSTRING": {
            const sub   = part.val;
            let bits    = 0;

            for (let i = 0; i < sub.length; i++) {
                const code = sub.charCodeAt(i);
                if (code >= 65 && code <= 90) bits |= (1 << (code - 65));
            }

            return (m) => (m.mask & bits) === bits && m.upper.includes(sub);
        }

        default: return () => false;
    }
}

function tabiCompileLexMatcher(lexParts) {
    if (!Array.isArray(lexParts) || !lexParts.length) return () => false;

    if (lexParts.length === 1) {
        const fn0 = tabiCompileLexPart(lexParts[0]);

        return (metas) => {
            for (let i = 0; i < metas.length; i++) if (fn0(metas[i])) return true;
            return false;
        };
    }

    if (lexParts.length === 2) {
        const fn0 = tabiCompileLexPart(lexParts[0]);
        const fn1 = tabiCompileLexPart(lexParts[1]);

        return (metas) => {
            for (let i = 0; i < metas.length; i++) {
                const m = metas[i];
                if (fn0(m) && fn1(m)) return true;
            }

            return false;
        };
    }

    const fns = lexParts.map(tabiCompileLexPart);

    return (metas) => {
        for (let i = 0; i < metas.length; i++) {
            const m     = metas[i];
            let allOk   = true;

            for (let j = 0; j < fns.length; j++) {
                if (!fns[j](m)) {
                    allOk = false;
                    break;
                }
            }

            if (allOk) return true;
        }

        return false;
    };
}

function tabiCheckSingleLexPart(str, part) {
    switch (part.type) {
        case "ONE_WORD"         : return str.split(/\s+/).filter(Boolean).length ===    1;
        case "TWO_WORDS"        : return str.split(/\s+/).filter(Boolean).length ===    2;
        case "THREE_WORDS"      : return str.split(/\s+/).filter(Boolean).length ===    3;
        case "FOUR_WORDS"       : return str.split(/\s+/).filter(Boolean).length ===    4;
        case "FIVE_PLUS_WORDS"  : return str.split(/\s+/).filter(Boolean).length >=     5;

        case "ALLITERATION": {
            const words = str.split(/\s+/).filter(Boolean);
            if (words.length < 2) return false;

            const f0 = tabiFirstAlphaCode(words[0]);
            return f0 !== 0 && f0 === tabiFirstAlphaCode(words[words.length - 1]);
        }

        case "DOUBLE_LETTER"    : return /([A-Za-z])\1/i.test(str);
        case "STARTS_WITH"      : return tabiFirstAlphaCode(str) === part.val.charCodeAt(0);
        case "ENDS_WITH"        : return tabiLastAlphaCode (str) === part.val.charCodeAt(0);
        case "STARTS_ENDS"      : return tabiFirstAlphaCode(str) === part.val.charCodeAt(0) && tabiLastAlphaCode(str) === part.val2.charCodeAt(0);
        case "HAS_LETTER"       : return str.toUpperCase().includes(part.val);
        case "HAS_LETTERS"      : {const u = str.toUpperCase(); return u.includes(part.val) && u.includes(part.val2)}
        case "HAS_SUBSTRING"    : return str.toUpperCase().includes(part.val);
        case "HAS_NUMBER"       : return /\d/.test(str);
        case "HAS_PUNCTUATION"  : return /[^\p{L}\p{N}\s]/u.test(str);
        default                 : return false;
    }
}

function tabiGetCharacterNameVariants(name) {
    const trimmed = String(name || "").trim();
    if (!trimmed) return [];

    const words = trimmed.split(/\s+/);
    return words.length === 2 ? [trimmed, `${words[1]} ${words[0]}`] : [trimmed];
}

function tabiCheckLexicalRule(rawStrings, lexParts) {
    if (!rawStrings || !Array.isArray(lexParts) || !lexParts.length) return false;

    for (let i = 0; i < rawStrings.length; i++) {
        const raw = rawStrings[i];
        if (!raw) continue;

        const str   = String(raw).trim();
        if (!str) continue;

        let ok = true;

        for (let j = 0; j < lexParts.length; j++) {
            if (!tabiCheckSingleLexPart(str, lexParts[j])) {
                ok = false;
                break;
            }
        }

        if (ok) return true;
    }

    return false;
}


function tabiCompilePromptMatcher(p) {
    if (p._matcher) return p._matcher;
    let fn;

    if (p.kind === "PERSON") {
        switch (p.rule) {
            case "GENRE": {
                const g = p.value;
                fn      = (c) => tabiHasGenre(c.genres, g);

                break;
            }

            case "SOURCE": {
                const s = p.value;
                fn      = (c) => c.source === s;

                break;
            }

            case "ERA":
            case "STUDIO":
            case "FRANCHISE": {
                const ks = p.keys;
                fn      = (c) => Boolean(ks?.has(c.uniqueKey));

                break;
            }

            case "INT_GENRE_ERA":
            case "INT_GENRE_STUDIO":
            case "INT_GENRE_FRANCHISE": {
                const g     = p.genre;
                const ks    = p.keys;
                fn          = (c) => Boolean(ks?.has(c.uniqueKey)) && tabiHasGenre(c.genres, g);

                break;
            }

            case "INT_GENRE_SOURCE": {
                const g = p.genre;
                const s = p.source;
                fn      = (c) => c.source === s && tabiHasGenre(c.genres, g);

                break;
            }

            case "INT_SOURCE_ERA":
            case "INT_SOURCE_STUDIO": {
                const s     = p.source;
                const ks    = p.keys;
                fn          = (c) => c.source === s && Boolean(ks?.has(c.uniqueKey));

                break;
            }

            case "INT_ERA_STUDIO":
            case "INT_ERA_FRANCHISE":
            case "INT_STUDIO_FRANCHISE": {
                const ka    = p.keysA;
                const kb    = p.keysB;
                fn          = (c) => Boolean(ka?.has(c.uniqueKey)) && Boolean(kb?.has(c.uniqueKey));

                break;
            }

            case "INT_LEX_GENRE": {
                const g     = p.genre;
                const lm    = tabiCompileLexMatcher(p.lexParts);
                fn          = (c) => tabiHasGenre(c.genres, g) && lm(tabiGetCharLexMeta(c));

                break;
            }

            case "INT_LEX_SOURCE": {
                const s     = p.source;
                const lm    = tabiCompileLexMatcher(p.lexParts);
                fn          = (c) => c.source === s && lm(tabiGetCharLexMeta(c));

                break;
            }

            case "INT_LEX_ERA":
            case "INT_LEX_STUDIO":
            case "INT_LEX_FRANCHISE": {
                const ks    = p.keys;
                const lm    = tabiCompileLexMatcher(p.lexParts);
                fn          = (c) => Boolean(ks?.has(c.uniqueKey)) && lm(tabiGetCharLexMeta(c));

                break;
            }

            case "LEX":
            case "LEX_COMBO": {
                const lm    = tabiCompileLexMatcher(p.lexParts);
                fn          = (c) => lm(tabiGetCharLexMeta(c));

                break;
            }

            default: {
                fn = () => true;
                break;
            }
        }
    } else {
        switch (p.rule) {
            case "GENRE": {
                const g = p.value;
                fn      = (a) => tabiHasGenre(a.genres, g);

                break;
            }

            case "SOURCE": {
                const s = p.value;
                fn      = (a) => a.source === s;

                break;
            }

            case "ERA":
            case "STUDIO":
            case "TAG": {
                const ks    = tabiKeysToAnimeSet(p.keys, "_animeIds", p);
                fn          = (a) => Boolean(ks?.has(a.animeId));

                break;
            }

            case "INT_GENRE_ERA":
            case "INT_GENRE_STUDIO":
            case "INT_GENRE_TAG": {
                const g     = p.genre;
                const ks    = tabiKeysToAnimeSet(p.keys, "_animeIds", p);
                fn          = (a) => Boolean(ks?.has(a.animeId)) && tabiHasGenre(a.genres, g);

                break;
            }

            case "INT_GENRE_SOURCE": {
                const g = p.genre;
                const s = p.source;
                fn      = (a) => a.source === s && tabiHasGenre(a.genres, g);

                break;
            }

            case "INT_SOURCE_ERA":
            case "INT_SOURCE_STUDIO":
            case "INT_SOURCE_TAG": {
                const s     = p.source;
                const ks    = tabiKeysToAnimeSet(p.keys, "_animeIds", p);
                fn          = (a) => a.source === s && Boolean(ks?.has(a.animeId));

                break;
            }

            case "INT_ERA_STUDIO":
            case "INT_ERA_TAG":
            case "INT_STUDIO_TAG": {
                const ka    = tabiKeysToAnimeSet(p.keysA, "_animeIdsA", p);
                const kb    = tabiKeysToAnimeSet(p.keysB, "_animeIdsB", p);
                fn          = (a) => Boolean(ka?.has(a.animeId)) && Boolean(kb?.has(a.animeId));

                break;
            }

            case "INT_LEX_GENRE": {
                const g     = p.genre;
                const lm    = tabiCompileLexMatcher(p.lexParts);
                fn          = (a) => tabiHasGenre(a.genres, g) && lm(tabiGetAnimeLexMeta(a));

                break;
            }

            case "INT_LEX_SOURCE": {
                const s     = p.source;
                const lm    = tabiCompileLexMatcher(p.lexParts);
                fn          = (a) => a.source === s && lm(tabiGetAnimeLexMeta(a));

                break;
            }

            case "INT_LEX_ERA":
            case "INT_LEX_STUDIO":
            case "INT_LEX_TAG": {
                const ks    = tabiKeysToAnimeSet(p.keys, "_animeIds", p);
                const lm    = tabiCompileLexMatcher(p.lexParts);
                fn          = (a) => Boolean(ks?.has(a.animeId)) && lm(tabiGetAnimeLexMeta(a));

                break;
            }

            case "LEX":
            case "LEX_COMBO": {
                const lm    = tabiCompileLexMatcher(p.lexParts);
                fn          = (a) => lm(tabiGetAnimeLexMeta(a));

                break;
            }

            default: {
                fn = () => true;
                break;
            }
        }
    }

    p._matcher = fn;
    return fn;
}

function tabiCheckPromptCandidate(p, id) {
    const matcher = tabiCompilePromptMatcher(p);

    if (p.kind === "PERSON") {
        const c = characterMap.get(id);
        return c ? matcher(c) : false;
    }

    const a = tabiAnimeMap.get(id);
    return a ? matcher(a) : false;
}

function tabiGetPromptSignature(p) {
    const lexSig = (p.lexParts || []).map(lp => [lp.type, lp.val, lp.val2].filter(Boolean).join(":")).join("+");
    return [p.kind, p.rule, p.value, p.genre, p.era, p.studio, p.source, p.franchise, p.tag, lexSig].filter(Boolean).join("|");
}

function tabiGetPromptCriteria(p) {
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
}

function tabiGetMovementTier(idx, totalCount, maxStep, kind = "WORK") {
    const rankRatio     = idx >= 0 ? (idx / Math.max(1, totalCount - 1)) : 0;
    const curvedRatio   = Math.pow(rankRatio, kind === "PERSON" ? 0.5 : 0.75);

    return Math.max(1, Math.min(maxStep, Math.ceil(curvedRatio * maxStep)));
}

function tabiGetTierTable(totalCount, maxStep, kind = "WORK") {
    const cacheKey = `${kind}:${totalCount}:${maxStep}`;

    const existing = tabiTierTableCache.get(cacheKey);
    if (existing) return existing;

    const table = new Uint8Array(totalCount);
    for (let i = 0; i < totalCount; i++) table[i] = tabiGetMovementTier(i, totalCount, maxStep, kind);
    tabiTierTableCache.set(cacheKey, table);

    return table;
}

function tabiHasEnoughMatches(prompt, maxStep = 5, minPerTier = 5) {
    const tierCounts    = new Uint16Array(maxStep + 1);
    const minTotal      = maxStep * minPerTier;
    const matcher       = tabiCompilePromptMatcher(prompt);
    let satisfiedTiers  = 0;

    if (prompt.kind === "PERSON") {
        const totalChars    = characterPool.length;
        const tierTable     = tabiGetTierTable(totalChars, maxStep, "PERSON");
        const iterKeys      = (prompt.keysA && prompt.keysB) ? (prompt.keysA.size <= prompt.keysB.size ? prompt.keysA : prompt.keysB) : prompt.keys;

        if (iterKeys) {
            if (iterKeys.size < minTotal) return false;

            for (const k of iterKeys) {
                const c = characterMap.get(k);
                if (!c || !matcher(c)) continue;

                const tier = tierTable[c._tabiIdx];
                if (tierCounts[tier] < minPerTier) if (++tierCounts[tier] === minPerTier && ++satisfiedTiers === maxStep) return true;
            }

            return false;
        }

        for (let i = 0; i < totalChars; i++) {
            if (!matcher(characterPool[i])) continue;

            const tier = tierTable[i];
            if (tierCounts[tier] < minPerTier) if (++tierCounts[tier] === minPerTier && ++satisfiedTiers === maxStep) return true;
        }
    } else {
        const totalAnimes   = tabiAnimeCatalog.length;
        const tierTable     = tabiGetTierTable(totalAnimes, maxStep, "WORK");
        let iterIds         = null;

        if (prompt.keysA && prompt.keysB) {
            const setA  = tabiKeysToAnimeSet(prompt.keysA, "_animeIdsA", prompt);
            const setB  = tabiKeysToAnimeSet(prompt.keysB, "_animeIdsB", prompt);
            iterIds     = setA.size <= setB.size ? setA : setB;
        } else if (prompt.keys) iterIds = tabiKeysToAnimeSet(prompt.keys, "_animeIds", prompt);

        if (iterIds) {
            if (iterIds.size < minTotal) return false;

            for (const animeId of iterIds) {
                const anime = tabiAnimeMap.get(animeId);
                if (!anime || !matcher(anime)) continue;

                const tier = tierTable[anime.animeRankIdx];
                if (tierCounts[tier] < minPerTier) if (++tierCounts[tier] === minPerTier && ++satisfiedTiers === maxStep) return true;
            }

            return false;
        }

        for (let i = 0; i < totalAnimes; i++) {
            const anime = tabiAnimeCatalog[i];
            if (!matcher(anime)) continue;

            const tier = tierTable[anime.animeRankIdx ?? i];
            if (tierCounts[tier] < minPerTier) if (++tierCounts[tier] === minPerTier && ++satisfiedTiers === maxStep) return true;
        }
    }

    return false;
}

function tabiMatchesSingleLexicalPrompt(str, prompt) {
    const text = String(str || "").trim();
    if (!text || !prompt) return false;
    return tabiCheckLexicalRule([text], prompt.lexParts);
}

function tabiResolveAnimeTitleForPrompt(anime, prompt, lang = titleLang) {
    const fallback = lang === "EN" ? (anime?.english || anime?.romaji || anime?.animeId || "") : (anime?.romaji || anime?.english || anime?.animeId || "");
    if (!anime || !tabiIsLexicalPrompt(prompt)) return fallback;

    const preferred = lang === "EN" ? anime.english : anime.romaji;
    const secondary = lang === "EN" ? anime.romaji  : anime.english;

    if (tabiMatchesSingleLexicalPrompt(preferred, prompt)) return preferred.trim();
    if (tabiMatchesSingleLexicalPrompt(secondary, prompt)) return secondary.trim();

    return fallback;
}

function tabiGetAnswersByTier(prompt, maxStep = 5) {
    if (!prompt)                                                            return [];
    if (prompt._answersByTier && prompt._answersByTierLang === titleLang)   return prompt._answersByTier;

    const tiers     = Array.from({length: maxStep}, () => []);
    const matcher   = tabiCompilePromptMatcher(prompt);

    if (prompt.kind === "PERSON") {
        const totalChars    = characterPool.length;
        const tierTable     = tabiGetTierTable(totalChars, maxStep, "PERSON");

        for (let i = 0; i < totalChars; i++) {
            const c = characterPool[i];
            if (matcher(c)) tiers[tierTable[i] - 1].push(c.name);
        }
    } else {
        const totalAnimes   = tabiAnimeCatalog.length;
        const tierTable     = tabiGetTierTable(totalAnimes, maxStep, "WORK");

        for (let i = 0; i < totalAnimes; i++) {
            const anime = tabiAnimeCatalog[i];

            if (matcher(anime)) {
                const tier  = tierTable[anime.animeRankIdx ?? i];
                const label = tabiResolveAnimeTitleForPrompt(anime, prompt, titleLang);

                tiers[tier - 1].push(label);
            }
        }
    }

    const deduped               = tiers.map(list => Array.from(new Set(list)));
    prompt._answersByTier       = deduped;
    prompt._answersByTierLang   = titleLang;

    return deduped;
}

function tabiPickValidPrompt(rng, builders, usedSignatures, usedCriteria, maxStep = 5, minPerTier = 5) {
    const isUnused = (_, sig, criteria) => !usedSignatures.has(sig) && !criteria.some(c => usedCriteria.has(c));

    const recordUsed = (sig, criteria) => {
        usedSignatures.add(sig);
        for (const c of criteria) usedCriteria.add(c);
    };

    for (let attempt = 0; attempt < 100; attempt++) {
        const fn        = builders[Math.floor(rng() * builders.length)];
        const candidate = fn();

        if (!candidate) continue;

        const sig       = tabiGetPromptSignature    (candidate);
        const criteria  = tabiGetPromptCriteria     (candidate);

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

        if (tabiHasEnoughMatches(candidate, maxStep, minPerTier)) {
            recordUsed(sig, criteria);
            return candidate;
        }
    }

    for (const fn of builders) {
        const fallback = fn();
        if (!fallback) continue;

        const sig       = tabiGetPromptSignature    (fallback);
        const criteria  = tabiGetPromptCriteria     (fallback);

        if (isUnused(fallback, sig, criteria)) {
            recordUsed(sig, criteria);
            return fallback;
        }
    }

    return builders[0]();
}

function tabiGetDailyPrompts(jstDate, customSeedKey = null, forcedDow = null) {
    const isAuth    = Boolean(currentUser);
    const dow       = forcedDow !== null ? forcedDow : tabiGetJstDow(jstDate);
    const cfg       = SCHEDULE[dow];
    const seedKey   = customSeedKey || (isAuth ? `anigacha-tabi-${jstDate}` : `anigacha-tabi-guest-${jstDate}`);
    const rng       = tabiMulberry32(tabiHashSeed(seedKey));

    const cached = tabiPromptsCacheMap.get(seedKey);
    if (cached && cached.length > 0) return cached;

    if (tabiPrewarmedTrainSeed?.seedKey === seedKey && tabiPrewarmedTrainSeed.prompts?.length > 0) {
        tabiPromptsCacheMap.set(seedKey, tabiPrewarmedTrainSeed.prompts);
        return tabiPrewarmedTrainSeed.prompts;
    }

    const types = dow === 0 ? (() => {
        const arr = ["PERSON", "PERSON", "PERSON", "WORK", "WORK", "WORK"];

        for (let i = arr.length - 1; i > 0; i--) {
            const j             = Math.floor(rng() * (i + 1));
            [arr[i], arr[j]]    = [arr[j], arr[i]];
        }

        return arr;
    })() : Array(cfg.qCount).fill(dow % 2 === 1 ? "PERSON" : "WORK");

    const eras              = THEMED_BANNERS.ERA        ?.allOptions || [];
    const franchises        = THEMED_BANNERS.FRANCHISE  ?.allOptions || [];
    const genres            = THEMED_BANNERS.GENRE      ?.allOptions || [];
    const studios           = THEMED_BANNERS.STUDIO     ?.allOptions || [];
    const sources           = THEMED_BANNERS.SOURCE     ?.allOptions || [];
    const tags              = THEMED_BANNERS.TAG        ?.allOptions || [];
    const letters           = "ABCDEFGHIJKLMNOPQRSTUVWXYZ".split("");
    const prompts           = [];
    const usedSignatures    = new Set();
    const usedCriteria      = new Set();
    let lastBucketIdx       = -1;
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

    const formatLexClause = (part, noun, possessive, includeLocation = true) => {
        const inLoc = includeLocation ? ` in ${possessive} ${noun}` : "";

        switch (part.type) {
            case "ONE_WORD"         : return `has a 1-word ${noun}`;
            case "TWO_WORDS"        : return `has a 2-word ${noun}`;
            case "THREE_WORDS"      : return `has a 3-word ${noun}`;
            case "FOUR_WORDS"       : return `has a 4-word ${noun}`;
            case "FIVE_PLUS_WORDS"  : return `has 5+ words${inLoc}`;
            case "ALLITERATION"     : return `has the first/last words${inLoc} starting with the same letter`;
            case "DOUBLE_LETTER"    : return `has doubled letters${inLoc}`;
            case "STARTS_WITH"      : return `starts with the letter ${part.val}`;
            case "ENDS_WITH"        : return `ends with the letter ${part.val}`;
            case "STARTS_ENDS"      : return `starts/ends with ${part.val}/${part.val2}`;
            case "HAS_LETTER"       : return `contains the letter ${part.val}`;
            case "HAS_LETTERS"      : return `contains both letters ${part.val} and ${part.val2}`;
            case "HAS_SUBSTRING"    : return `contains "${part.val}"`;
            case "HAS_NUMBER"       : return `has 0-9${inLoc}`;
            case "HAS_PUNCTUATION"  : return `has a punctuation/symbol${inLoc}`;
            default                 : return "";
        }
    };

    const formatLexStandaloneText = (kind, lexParts) => {
        const subject       = kind === "PERSON" ? "a character" : "an anime";
        const noun          = kind === "PERSON" ? "full name"   : "full title";
        const possessive    = kind === "PERSON" ? "their"       : "its";

        if (lexParts.length === 1) {
            const p = lexParts[0];

            if (p.type === "ONE_WORD")          return `Name ${subject} with a 1-word ${noun}`;
            if (p.type === "TWO_WORDS")         return `Name ${subject} with a 2-word ${noun}`;
            if (p.type === "THREE_WORDS")       return `Name ${subject} with a 3-word ${noun}`;
            if (p.type === "FOUR_WORDS")        return `Name ${subject} with a 4-word ${noun}`;
            if (p.type === "FIVE_PLUS_WORDS")   return `Name ${subject} whose ${noun} has 5+ words`;
            if (p.type === "ALLITERATION")      return `Name ${subject} whose first/last words start with the same letter`;
            if (p.type === "DOUBLE_LETTER")     return `Name ${subject} whose ${noun} has doubled letters`;
            if (p.type === "STARTS_WITH")       return `Name ${subject} whose ${noun} starts with the letter ${p.val}`;
            if (p.type === "ENDS_WITH")         return `Name ${subject} whose ${noun} ends with the letter ${p.val}`;
            if (p.type === "STARTS_ENDS")       return `Name ${subject} whose ${noun} starts/ends with ${p.val}/${p.val2}`;
            if (p.type === "HAS_LETTER")        return `Name ${subject} whose ${noun} contains the letter ${p.val}`;
            if (p.type === "HAS_LETTERS")       return `Name ${subject} whose ${noun} contains both letters ${p.val} and ${p.val2}`;
            if (p.type === "HAS_SUBSTRING")     return `Name ${subject} whose ${noun} contains "${p.val}"`;
            if (p.type === "HAS_NUMBER")        return `Name ${subject} with 0-9 in ${possessive} ${noun}`;
            if (p.type === "HAS_PUNCTUATION")   return `Name ${subject} with a punctuation/symbol in ${possessive} ${noun}`;
        }

        const LOC_TYPES     = new Set(["FIVE_PLUS_WORDS", "ALLITERATION", "DOUBLE_LETTER", "HAS_NUMBER", "HAS_PUNCTUATION"]);
        const WORD_TYPES    = new Set(["ONE_WORD", "TWO_WORDS", "THREE_WORDS", "FOUR_WORDS"]);

        const c1HasNoun = WORD_TYPES    .has(lexParts[0].type);
        const c2HasNoun = LOC_TYPES     .has(lexParts[1].type) || WORD_TYPES.has(lexParts[1].type);

        const c1    = formatLexClause(lexParts[0], noun, possessive, !c2HasNoun);
        let c2      = formatLexClause(lexParts[1], noun, possessive, !c1HasNoun);

        if (c1.startsWith("has ") && c2.startsWith("has ")) c2 = c2.slice(4);
        return `Name ${subject} that ${c1} and ${c2}`;
    };

    const formatLexIntersectionSuffix = (kind, part, avoidWith = false) => {
        const noun = kind === "PERSON"  ? "full name"   : "full title";
        const prep = avoidWith          ? "having"      : "with";

        switch (part.type) {
            case "ONE_WORD"         : return `${prep} a 1-word ${noun}`;
            case "TWO_WORDS"        : return `${prep} a 2-word ${noun}`;
            case "THREE_WORDS"      : return `${prep} a 3-word ${noun}`;
            case "FOUR_WORDS"       : return `${prep} a 4-word ${noun}`;
            case "FIVE_PLUS_WORDS"  : return `whose ${noun} has 5+ words`;
            case "ALLITERATION"     : return `whose first/last words start with the same letter`;
            case "DOUBLE_LETTER"    : return `whose ${noun} has doubled letters`;
            case "STARTS_WITH"      : return `whose ${noun} starts with the letter ${part.val}`;
            case "ENDS_WITH"        : return `whose ${noun} ends with the letter ${part.val}`;
            case "STARTS_ENDS"      : return `whose ${noun} starts/ends with ${part.val}/${part.val2}`;
            case "HAS_LETTER"       : return `whose ${noun} contains the letter ${part.val}`;
            case "HAS_LETTERS"      : return `whose ${noun} contains both letters ${part.val} and ${part.val2}`;
            case "HAS_SUBSTRING"    : return `whose ${noun} contains "${part.val}"`;
            case "HAS_NUMBER"       : return `${prep} 0-9`;
            case "HAS_PUNCTUATION"  : return `${prep} a punctuation/symbol`;
            default                 : return "";
        }
    };

    const buildLexicalBuilders = (kind) => [
        ...TABI_LEX_TYPES.map(type => () => {
            const lexParts = [buildLexPart(type)];
            return {kind, rule: "LEX", lexParts, text: formatLexStandaloneText(kind, lexParts)};
        }),

        ...TABI_LEX_COMBO_PAIRS.map(([typeA, typeB]) => () => {
            const partA     = buildLexPart(typeA);
            const excluded  = TABI_LEX_POSITIONAL.includes(typeA) && TABI_LEX_CONTAINS.includes(typeB) ? [partA.val, partA.val2].filter(Boolean) : [];
            const partB     = buildLexPart(typeB, excluded);
            const lexParts  = [partA, partB];

            return {kind, rule: "LEX_COMBO", lexParts, text: formatLexStandaloneText(kind, lexParts)};
        })
    ];

    const CATEGORY_META = {
        GENRE       : {pool: genres,        prop: "genre",      hasKeys: false, text: (k, v) => k === "PERSON" ?    `Name a character from ${tabiWithArticle(v)} anime`         : `Name ${tabiWithArticle(v)} anime`},
        ERA         : {pool: eras,          prop: "era",        hasKeys: true,  text: (k, v) => k === "PERSON" ?    `Name a character from an anime in ${tabiFormatEra(v)}`     : `Name an anime from ${tabiFormatEra(v)}`},
        STUDIO      : {pool: studios,       prop: "studio",     hasKeys: true,  text: (k, v) => k === "PERSON" ?    `Name a character from ${tabiWithArticle(v)} anime`         : `Name ${tabiWithArticle(v)} anime`},
        SOURCE      : {pool: sources,       prop: "source",     hasKeys: false, text: (k, v) => k === "PERSON" ?    `Name a character from ${tabiWithArticle(v)} adaptation`    : `Name ${tabiWithArticle(v)} adaptation`},
        FRANCHISE   : {pool: franchises,    prop: "franchise",  hasKeys: true,  text: (_, v) =>                     `Name a character from the ${v} franchise`},
        TAG         : {pool: tags,          prop: "tag",        hasKeys: true,  text: (_, v) =>                     `Name an anime with ${tabiWithArticle(v)} tag`}
    };

    const INTERSECTION_SPECS = {
        GENRE_ERA           : (k, g,    e)      => k === "PERSON" ? `Name a character from ${tabiWithArticle(g)} anime in ${tabiFormatEra(e)}`                  : `Name ${tabiWithArticle(g)} anime from ${tabiFormatEra(e)}`,
        GENRE_STUDIO        : (k, g,    s)      => k === "PERSON" ? `Name a character from ${tabiWithArticle(g)} anime made by ${s}`                            : `Name ${tabiWithArticle(g)} anime made by ${s}`,
        GENRE_SOURCE        : (k, g,    src)    => k === "PERSON" ? `Name a character from ${tabiWithArticle(g)} anime adapted from ${tabiWithArticle(src)}`    : `Name ${tabiWithArticle(g)} anime adapted from ${tabiWithArticle(src)}`,
        GENRE_FRANCHISE     : (_, g,    f)      =>                  `Name a character from ${tabiWithArticle(g)} anime in the ${f} franchise`,
        GENRE_TAG           : (_, g,    t)      =>                  `Name ${tabiWithArticle(g)} anime with ${tabiWithArticle(t)} tag`,
        ERA_STUDIO          : (k, e,    s)      => k === "PERSON" ? `Name a character from ${tabiWithArticle(s)} anime in ${tabiFormatEra(e)}`                  : `Name ${tabiWithArticle(s)} anime from ${tabiFormatEra(e)}`,
        SOURCE_ERA          : (k, src,  e)      => k === "PERSON" ? `Name a character from ${tabiWithArticle(src)} adaptation in ${tabiFormatEra(e)}`           : `Name ${tabiWithArticle(src)} adaptation from ${tabiFormatEra(e)}`,
        ERA_FRANCHISE       : (_, e,    f)      =>                  `Name a character from the ${f} franchise in ${tabiFormatEra(e)}`,
        ERA_TAG             : (_, e,    t)      =>                  `Name an anime with ${tabiWithArticle(t)} tag from ${tabiFormatEra(e)}`,
        SOURCE_STUDIO       : (k, src,  s)      => k === "PERSON" ? `Name a character from ${tabiWithArticle(src)} adaptation made by ${s}`                     : `Name ${tabiWithArticle(src)} adaptation made by ${s}`,
        STUDIO_FRANCHISE    : (_, s,    f)      =>                  `Name a character from the ${f} franchise made by ${s}`,
        STUDIO_TAG          : (_, s,    t)      =>                  `Name ${tabiWithArticle(s)} anime with ${tabiWithArticle(t)} tag`,
        SOURCE_TAG          : (_, src,  t)      =>                  `Name ${tabiWithArticle(src)} adaptation with ${tabiWithArticle(t)} tag`
    };

    const buildKindBuilders = (kind) => {
        const catKeys = kind === "PERSON" ? ["GENRE", "ERA", "STUDIO", "SOURCE", "FRANCHISE"] : ["GENRE", "ERA", "STUDIO", "SOURCE", "TAG"];

        const singleBuilders = catKeys
            .filter (cat => CATEGORY_META[cat].pool.length)
            .map    (cat => () => {
                const meta  = CATEGORY_META[cat];
                const item  = pick(meta.pool);
                const obj   = {kind, rule: cat, value: item.title, text: meta.text(kind, item.title)};

                if (meta.hasKeys) obj.keys = item.eligibleKeys;
                return obj;
            });

        const intersectionBuilders = [];

        for (let a = 0; a < catKeys.length; a++) {
            for (let b = a + 1; b < catKeys.length; b++) {
                const catA  = catKeys[a];
                const catB  = catKeys[b];
                const metaA = CATEGORY_META[catA];
                const metaB = CATEGORY_META[catB];

                if (!metaA.pool.length || !metaB.pool.length) continue;

                const forwardKey    = `${catA}_${catB}`;
                const reverseKey    = `${catB}_${catA}`;
                const isReverse     = !INTERSECTION_SPECS[forwardKey];
                const ruleKey       = isReverse ? reverseKey : forwardKey;

                if (!INTERSECTION_SPECS[ruleKey]) continue;
                const [firstMeta, secondMeta] = isReverse ? [metaB, metaA] : [metaA, metaB];

                intersectionBuilders.push(() => {
                    const item1 = pick(firstMeta    .pool);
                    const item2 = pick(secondMeta   .pool);

                    const obj = {
                        kind,
                        rule                : `INT_${ruleKey}`,
                        [firstMeta  .prop]  : item1.title,
                        [secondMeta .prop]  : item2.title,
                        text                : INTERSECTION_SPECS[ruleKey](kind, item1.title, item2.title)
                    };

                    if      (firstMeta  .hasKeys && secondMeta.hasKeys) {obj.keysA  = item1.eligibleKeys; obj.keysB = item2.eligibleKeys}
                    else if (firstMeta  .hasKeys)                       obj.keys    = item1.eligibleKeys;
                    else if (secondMeta .hasKeys)                       obj.keys    = item2.eligibleKeys;

                    return obj;
                });
            }
        }

        for (const cat of catKeys) {
            const meta = CATEGORY_META[cat];
            if (!meta.pool.length) continue;

            for (const lexType of TABI_LEX_TYPES) {intersectionBuilders.push(() => {
                const item      = pick(meta.pool);
                const lexParts  = [buildLexPart(lexType)];

                const obj      = {
                    kind,
                    rule        : `INT_LEX_${cat}`,
                    [meta.prop] : item.title,
                    lexParts,
                    text        : `${meta.text(kind, item.title)} ${formatLexIntersectionSuffix(kind, lexParts[0], cat === "TAG")}`
                };

                if (meta.hasKeys) obj.keys = item.eligibleKeys;
                return obj;
            })}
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

            prompts.push(tabiPickValidPrompt(rng, buckets[chosenBucketIdx], usedSignatures, usedCriteria, cfg.maxStep, dow === 0 ? 1 : 5));
        }
    }

    if (tabiPromptsCacheMap.size >= 12) {
        const activeTrainKey    = tabiTrainingState?.seedKey;
        const dailyPrefix       = isAuth ? `anigacha-tabi-${jstDate}` : `anigacha-tabi-guest-${jstDate}`;

        for (const k of tabiPromptsCacheMap.keys()) {
            if (k !== activeTrainKey && k !== dailyPrefix && k !== tabiPrewarmedTrainSeed?.seedKey) {
                tabiPromptsCacheMap.delete(k);
                break;
            }
        }
    }

    tabiPromptsCacheMap.set(seedKey, prompts);
    return prompts;
}

function tabiIsMultiComponentPrompt(prompt) {
    if (!prompt) return false;

    const rule = String(prompt.rule || "");
    return (rule.startsWith("INT_") || rule === "LEX_COMBO" || (Array.isArray(prompt.lexParts) && (prompt.lexParts.length > 1 || prompt.lexParts.some(lp => lp.type === "STARTS_ENDS" || lp.type === "HAS_LETTERS"))));
}

let tabiTimerBarEl      = null;
let tabiTimerExtraBarEl = null;
let tabiExtraBarVisible = false;

function tabiUpdateTimerBars(remaining) {
    const barEl             = tabiTimerBarEl        || (tabiTimerBarEl      = document.getElementById("tabi-timer-bar"));
    const extraBarEl        = tabiTimerExtraBarEl   || (tabiTimerExtraBarEl = document.getElementById("tabi-timer-bar-extra"));
    const baseRemaining     = Math.min(TIME_LIMIT, Math.max(0, remaining));
    const extraRemaining    = Math.max(0, remaining - TIME_LIMIT);

    if (barEl) barEl.style.width = `${(baseRemaining / TIME_LIMIT) * 100}%`;

    if (extraBarEl) {
        if (extraRemaining > 0) {
            if (!tabiExtraBarVisible) {
                extraBarEl.classList.remove("hidden");
                tabiExtraBarVisible = true;
            }

            extraBarEl.style.width = `${Math.min(100, (extraRemaining / TIME_LIMIT) * 100)}%`;
        } else if (tabiExtraBarVisible) {
            extraBarEl.classList.add("hidden");

            extraBarEl.style.width  = "0%";
            tabiExtraBarVisible     = false;
        }
    }
}

function tabiStopTimer() {
    if (tabiTimerRaf !== null) {
        cancelAnimationFrame(tabiTimerRaf);
        tabiTimerRaf = null;
    }

    tabiActiveQuestionKey = null;
}

function tabiStartQuestionTimer(questionKey, initialLimit = TIME_LIMIT) {
    if (tabiActiveQuestionKey === questionKey && tabiTimerRaf !== null) return;
    tabiStopTimer();

    tabiActiveQuestionKey   = questionKey;
    tabiTimerStartMs        = performance.now();
    tabiTimerTotalSec       = initialLimit;
    tabiTimerBarEl          = document.getElementById("tabi-timer-bar");
    tabiTimerExtraBarEl     = document.getElementById("tabi-timer-bar-extra");
    tabiExtraBarVisible     = Boolean(tabiTimerExtraBarEl && !tabiTimerExtraBarEl.classList.contains("hidden"));

    tabiUpdateTimerBars(tabiTimerTotalSec);

    const tick = (now) => {
        if (tabiActiveQuestionKey !== questionKey) return;

        const elapsed   = (now - tabiTimerStartMs) / 1000;
        const remaining = Math.max(0, tabiTimerTotalSec - elapsed);

        tabiUpdateTimerBars(remaining);

        if (remaining <= 0) {
            tabiStopTimer       ();
            tabiSubmitAnswer    (true);
        } else tabiTimerRaf = requestAnimationFrame(tick);
    };

    tabiTimerRaf = requestAnimationFrame(tick);
}

function tabiEnsureLocalState() {
    const today = activeDailyJstDate || getCurrentJstDate();

    if (!tabiState || tabiState.date !== today) tabiState = {
        date            : today,
        started         : false,
        completed       : false,
        dailyAwarded    : false,
        dailyEarned     : 0,
        station         : 0,
        laps            : 0,
        qIndex          : 0,
        answers         : []
    };

    if (!tabiWeeklyState) tabiWeeklyState = {weekStart: today, completedDates: [], weeklyAwarded: false};
}

function tabiApplyState(saveData, shouldRender = true) {
    if (!saveData)              return;
    if (saveData.tabiDaily)     tabiState       = {...saveData.tabiDaily};
    if (saveData.tabiWeekly)    tabiWeeklyState = {...saveData.tabiWeekly};
    if (shouldRender)           tabiRender();
}

let tabiPrewarmedTrainSeed = null;

function tabiCancelTrainingPrewarm() {
    if (tabiPrewarmHandle === null)                                         return;
    if (tabiPrewarmUsingIdle && typeof cancelIdleCallback === "function")   cancelIdleCallback  (tabiPrewarmHandle);
    else                                                                    clearTimeout        (tabiPrewarmHandle);

    tabiPrewarmHandle       = null;
    tabiPrewarmUsingIdle    = false;
}

function tabiPrewarmTraining() {
    if (!databaseReady || !characterPool.length) return;

    const activeRun = tabiActiveRun();
    if (activeRun?.started && !activeRun?.completed) return;

    tabiBuildAnimeCatalog   ();
    tabiEnsureLocalState    ();

    const today = activeDailyJstDate || getCurrentJstDate();
    if (tabiPrewarmedTrainSeed?.date === today && tabiPrewarmedTrainSeed.prompts?.length > 0) return;

    const nextSeed  = `anigacha-tabi-train-${today}-${Date.now()}-${Math.random()}`;
    const prompts   = tabiGetDailyPrompts(today, nextSeed, 0);

    tabiPrewarmedTrainSeed = {date: today, seedKey: nextSeed, prompts};
}

function tabiScheduleTrainingPrewarm() {
    if (!databaseReady || !characterPool.length) return;

    const activeRun = tabiActiveRun();
    if (activeRun?.started && !activeRun?.completed) return;

    const today = activeDailyJstDate || getCurrentJstDate();
    if (tabiPrewarmedTrainSeed?.date === today && tabiPrewarmedTrainSeed.prompts?.length > 0) return;

    tabiCancelTrainingPrewarm();

    const run = () => {
        tabiPrewarmHandle       = null;
        tabiPrewarmUsingIdle    = false;

        tabiPrewarmTraining();
    };

    if (typeof requestIdleCallback === "function") {
        tabiPrewarmUsingIdle    = true;
        tabiPrewarmHandle       = requestIdleCallback(run, {timeout: 2000});
    } else {
        tabiPrewarmUsingIdle    = false;
        tabiPrewarmHandle       = setTimeout(run, 100);
    }
}

function tabiWarmUp() {
    if (tabiWarmPromise)                            return tabiWarmPromise;
    if (!databaseReady || !characterPool.length)    return Promise.resolve();

    tabiWarmPromise = new Promise((resolve) => {
        const run = () => {
            tabiBuildAnimeCatalog       ();
            tabiEnsureLocalState        ();
            tabiGetDailyPrompts         (tabiState.date);
            tabiScheduleTrainingPrewarm ();
            resolve                     ();
        };

        if (typeof requestIdleCallback === "function")  requestIdleCallback(run, {timeout: 1500});
        else                                            setTimeout(run, 0);
    });

    return tabiWarmPromise;
}

function tabiActiveRun() {return tabiTrainingState || tabiState}

function tabiGetRunContext() {
    const run           = tabiActiveRun();
    const isTraining    = Boolean(tabiTrainingState);
    const jstDate       = run.date;
    const dow           = isTraining ? 0                                                                                : tabiGetJstDow(jstDate);
    const cfg           = SCHEDULE[dow];
    const prompts       = isTraining ? (run.prompts || (run.prompts = tabiGetDailyPrompts(jstDate, run.seedKey, 0)))    : tabiGetDailyPrompts(jstDate);
    const logPrefix     = isTraining ? run.seedKey                                                                      : jstDate;

    return {run, isTraining, jstDate, dow, cfg, prompts, logPrefix};
}

function tabiOnPageOpen() {
    if (!databaseReady) return;

    const expectedKey   = tabiTrainingState ? tabiTrainingState.seedKey : `${Boolean(currentUser) ? "anigacha-tabi-" : "anigacha-tabi-guest-"}${tabiState?.date || activeDailyJstDate || getCurrentJstDate()}`;
    const hasPrompts    = Boolean(tabiTrainingState?.prompts?.length) || tabiPromptsCacheMap.has(expectedKey);

    if (tabiAnimeCatalog.length > 0 && hasPrompts) {
        tabiEnsureLocalState    ();
        tabiRender              ();

        return;
    }

    requestAnimationFrame(() => {
        tabiBuildAnimeCatalog   ();
        tabiEnsureLocalState    ();
        tabiRender              ();
    });
}

function tabiRenderLogHTML(logPrefix, cfg, prompts, runState = tabiActiveRun()) {return (runState?.answers || []).map((a, i) => {
    const qIdx          = Number.isInteger(a.qIndex) ? a.qIndex : i;
    const promptObj     = prompts[qIdx];
    const promptText    = promptObj?.text || "";
    let entityTitle     = "Passed";
    let charAnimeTitle  = "";

    if (a.uniqueKey) {
        const char      = characterMap.get(a.uniqueKey);
        entityTitle     = char?.name || a.uniqueKey;
        const animeObj  = char?.animeId ? tabiAnimeMap.get(char.animeId) : null;

        charAnimeTitle = animeObj
            ? (titleLang === "EN" ? animeObj.english                                : animeObj.romaji)
            : (titleLang === "EN" ? (char?.animeEnglish || char?.animeRomaji || "") : (char?.animeRomaji || char?.animeEnglish || ""));
    } else if (a.animeId) {
        const an    = tabiAnimeMap.get(a.animeId);
        entityTitle = an ? tabiResolveAnimeTitleForPrompt(an, promptObj, titleLang) : a.animeId;
    }

    const stepLabel     = a.stationsMoved;
    const animePart     = charAnimeTitle ? ` <span class="text-xs font-normal text-slate-500 dark:text-slate-400">from ${escapeHTML(charAnimeTitle)}</span>` : "";
    const logKey        = `${logPrefix}:${qIdx}`;
    const isOpen        = tabiExpandedQuestionLogs.has(logKey);
    const tiersData     = (isOpen && promptObj) ? tabiGetAnswersByTier(promptObj, cfg.maxStep) : [];
    const visibleTiers  = cfg.maxStep === 30 ? [6, 12, 18, 24, 30] : tiersData.map((_, i) => i + 1);

    const tiersHTML = (isOpen && tiersData.length) ? `
        <div class="pt-1.5 space-y-1.5 text-[11px] text-slate-600 dark:text-slate-300">
            <div class="space-y-0.5">
                ${visibleTiers.map((tierNum) => {
                    const items         = tiersData[tierNum - 1] || [];
                    const formattedList = tabiFormatTierAnswers(items, 5, `${logPrefix}:${qIdx}:${tierNum}:${titleLang}`);

                    return `
                        <div class="leading-snug">
                            <span class="font-bold text-slate-700 dark:text-slate-200 tabular-nums">${tierNum}:</span>
                            <span>${formattedList || `<span class="italic text-slate-400 dark:text-slate-500">None</span>`}</span>
                        </div>
                    `;
                }).join("")}
            </div>
            <div class="space-y-1">
                <input type="text" data-tabi-log-search="${qIdx}" placeholder="Search all answers" autocomplete="off"
                    class="tabi-log-search-input w-full h-7 rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:border-indigo-500"/>
                <div data-tabi-log-results="${qIdx}" class="hidden max-h-32 overflow-y-auto rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 divide-y divide-slate-100 dark:divide-slate-800"></div>
            </div>
        </div>
    ` : "";

    return `
        <div class="px-3 py-2 mt-3 mb-3 rounded-lg bg-slate-100 dark:bg-slate-800/80 space-y-0.5">
            <div class="flex items-center justify-between gap-2 text-sm font-bold">
                <span class="truncate">Q${qIdx + 1}: ${escapeHTML(entityTitle)}${animePart}</span>
                <span class="shrink-0 inline-flex items-center gap-1 tabular-nums">
                    <span>${stepLabel}</span>
                    <button type="button" data-tabi-log-key="${escapeHTML(logKey)}" aria-expanded="${isOpen}"
                        aria-label="Toggle possible answers for Q${qIdx + 1}"
                        class="tabi-log-toggle inline-flex items-center justify-center w-4 h-4 rounded text-slate-500 dark:text-slate-400 transition">
                        <svg class="w-3 h-3 transition-transform duration-150 ${isOpen ? "rotate-180" : ""}" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2">
                            <path stroke-linecap="round" stroke-linejoin="round" d="M19 9l-7 7-7-7" />
                        </svg>
                    </button>
                </span>
            </div>
            ${promptText ? `<div class="text-xs text-slate-500 dark:text-slate-400 leading-snug">${escapeHTML(promptText)}</div>` : ""}
            ${tiersHTML}
        </div>
    `;
}).join("")}

function tabiRender() {
    if (!databaseReady) return;

    tabiBuildAnimeCatalog   ();
    tabiEnsureLocalState    ();

    const {run, isTraining, jstDate, dow, cfg, prompts, logPrefix} = tabiGetRunContext();

    const curStationName    = cfg.stations[run.station] || "Tokyo";
    const dailyEarned       = tabiState.dailyEarned ?? (tabiState.dailyAwarded ? 120 : 0);

    document.getElementById("tabi-daily-reward").innerHTML = isTraining ? `<span>Training</span>` : `<span>★</span> <span>${dailyEarned}/120</span>`;

    const daysDone      = Math.min(5, tabiWeeklyState.completedDates?.length || 0);
    const weeklyStar    = tabiWeeklyState.weeklyAwarded ? 120 : 0;

    document.getElementById("tabi-weekly-label")    .textContent    = `Weekly Stars: ${daysDone}/5`;
    document.getElementById("tabi-weekly-reward")   .innerHTML      = `<span>★</span> <span>${weeklyStar}/120</span>`;

    const routeEndpoints    = dow === 0 ? "Tokyo ↻ Tokyo"               : `${cfg.stations[0]} ➜ ${cfg.stations[20]}`;
    const lapStr            = dow === 0 ? `Lap ${run.laps || 0}/5, `    : "";

    document.getElementById("tabi-track-endpoints").textContent = `${cfg.route}: ${routeEndpoints}, ${lapStr}currently in ${curStationName}`;
    const nodesEl = document.getElementById("tabi-track-nodes");

    if (dow === 0) {
        const orderedIndices    = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 19, 18, 17, 16, 15, 14, 13, 12, 11, 10, 20, 21, 22, 23, 24, 25, 26, 27, 28, 29]
        nodesEl.className       = `grid grid-cols-10 gap-2 justify-items-center py-1`;

        nodesEl.innerHTML = orderedIndices.map((idx) => {
            const stName    = cfg.stations[idx];
            const isCurrent = idx === run.station;
            const dotClass  = isCurrent ? "bg-indigo-600 text-white scale-110 ring-2 ring-indigo-400/50 z-10" : "bg-slate-200 dark:bg-slate-800 text-slate-600 dark:text-slate-400";

            return `<div title="${escapeHTML(stName)}" class="w-7 h-7 rounded-full flex items-center justify-center text-xs font-bold cursor-help transition ${dotClass}">${idx}</div>`;
        }).join("");
    } else {
        const orderedIndices    = [0, 1, 2, 3, 4, 5, 6, 13, 12, 11, 10, 9, 8, 7, 14, 15, 16, 17, 18, 19, 20];
        nodesEl.className       = "grid grid-cols-7 gap-2 justify-items-center py-1";

        nodesEl.innerHTML = orderedIndices.map((idx) => {
            const stName    = cfg.stations[idx];
            const isCurrent = idx ===   run.station;
            const isPassed  = idx <     run.station;
            const dotClass  = isCurrent ? "bg-indigo-600 text-white scale-110" : isPassed ? "bg-emerald-500/80 text-white" : "bg-slate-200 dark:bg-slate-800 text-slate-600 dark:text-slate-400";

            return `<div title="${escapeHTML(stName)}" class="w-7 h-7 rounded-full flex items-center justify-center text-xs font-bold cursor-help transition ${dotClass}">${idx}</div>`;
        }).join("");
    }

    const idlePanel = document.getElementById("tabi-idle-panel");
    const playPanel = document.getElementById("tabi-play-panel");
    const startBtn  = document.getElementById("tabi-start-btn");
    const trainBtn  = document.getElementById("tabi-train-btn");
    const summaryEl = document.getElementById("tabi-summary-banner");
    const historyEl = document.getElementById("tabi-history-list");

    if (!run.started || run.completed) {
        tabiStopTimer();

        idlePanel.classList.remove  ("hidden");
        playPanel.classList.add     ("hidden");

        historyEl.innerHTML = tabiRenderLogHTML(logPrefix, cfg, prompts, run);
        const summaryRowEl  = document.getElementById("tabi-summary-row");
        const startWrapEl   = document.getElementById("tabi-start-wrap");
        const rulesPill     = document.getElementById("tabi-rules-pill");

        if (rulesPill) {
            const rulesText = "Travel between stations by entering the answers to each question\nReach the terminus in the allocated questions\nQuestion count reduces as the week progresses\nOn Sundays/In Training Mode, you must do 5+ laps and return to Tokyo\nObscure answers move you further\n30-60 seconds per question\n5 perfect days in a week awards ★ 120";

            rulesPill.setAttribute      ("data-tooltip", rulesText);
            rulesPill.removeAttribute   ("title");
        }

        startWrapEl .classList.remove("hidden");
        startBtn    .classList.toggle("hidden", tabiState.completed);

        startBtn.disabled               = tabiBusy;
        if (trainBtn) trainBtn.disabled = tabiBusy;

        if (run.completed) {
            summaryRowEl?.  classList.remove("hidden");
            summaryEl.      classList.remove("hidden");

            const trainGoalMet  = isTraining && run.laps >= 5 && run.station === 0;
            const maxWon        = isTraining ? trainGoalMet : dailyEarned >= 120;
            const partialWin    = !isTraining && dailyEarned > 0;

            summaryEl.className = `flex-1 min-w-0 rounded-lg border px-3 py-2 text-center text-sm font-bold ${
                maxWon
                    ? "border-emerald-500/40 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300"
                    : partialWin
                        ? "border-amber-500/40 bg-amber-500/15 text-amber-700 dark:text-amber-300"
                        : "border-rose-500/40 bg-rose-500/15 text-rose-700 dark:text-rose-300"
            }`;

            const mapsUrl       = `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${curStationName} Station, Japan`)}`;
            const stationLink   = `<a href="${mapsUrl}" target="_blank" rel="noopener noreferrer" class="underline decoration-dotted underline-offset-2 hover:opacity-80"> ${escapeHTML(curStationName)} Station</a>`;

            if (isTraining) summaryEl.innerHTML = maxWon ? "Reached the end of your Virtual Tabi!" : `Virtual Tabi ended at ${stationLink}`;
            else            summaryEl.innerHTML = maxWon ? `Reached the end of your Tabi! (★ ${dailyEarned})` : `Tabi ended at ${stationLink} (★ ${dailyEarned})`;
        } else {
            summaryRowEl?.  classList.add("hidden");
            summaryEl.      classList.add("hidden");
        }

        return;
    }

    idlePanel.classList.add     ("hidden");
    playPanel.classList.remove  ("hidden");

    const prompt    = prompts[run.qIndex];
    const qKey      = `${logPrefix}:${run.qIndex}`;

    if (tabiDisambigState && tabiDisambigState.qKey !== qKey) tabiDisambigState = null;

    const isDisambig    = Boolean(tabiDisambigState);
    const typeLabel     = isDisambig ? "Anime" : (prompt.kind === "PERSON" ? "Character" : "Anime");

    document.getElementById("tabi-prompt-subtitle") .textContent = `Q${run.qIndex + 1}/${cfg.qCount} • ${typeLabel}`;
    document.getElementById("tabi-prompt-text")     .textContent = isDisambig ? `Which anime is ${tabiDisambigState.charName} from?` : prompt.text;

    const stepLogEl = document.getElementById("tabi-step-log");
    const logHTML   = tabiRenderLogHTML(logPrefix, cfg, prompts, run);

    stepLogEl.innerHTML = logHTML;
    stepLogEl.classList.toggle("hidden", logHTML.trim() === "");

    const inputEl = document.getElementById("tabi-answer-input");
    const backBtn = document.getElementById("tabi-disambig-back-btn");
    const sugWrap = document.getElementById("tabi-suggestions");

    inputEl.placeholder = (!isDisambig && tabiIsLexicalPrompt(prompt)) ? "Auto-Complete Available" : "Dropdown Available";
    inputEl.disabled    = tabiBusy;

    if (backBtn) {
        backBtn.classList.toggle("hidden", !isDisambig);
        backBtn.disabled = tabiBusy;
    }

    if (sugWrap) {
        sugWrap.innerHTML = "";
        sugWrap.classList.add("hidden");
    }

    tabiFilteredSuggestions = [];
    tabiSuggestionIndex     = -1;
    tabiRenderedSugCount    = 0;

    if (!tabiBusy) {
        if (tabiActiveQuestionKey !== qKey) {
            tabiQuestionReadyAt = performance.now();
            const initialLimit  = TIME_LIMIT + (tabiIsMultiComponentPrompt(prompt) ? EXTRA_TIME_BONUS : 0) + (tabiNeedsDisambig(prompt) ? EXTRA_TIME_BONUS : 0);

            tabiStartQuestionTimer(qKey, initialLimit);
        }

        if (document.activeElement !== inputEl) inputEl.focus();
    }
}

function tabiHasGenre(genreCollection, targetGenre) {
    if (!genreCollection)                           return false;
    if (typeof genreCollection.has === "function")  return genreCollection.has      (targetGenre);
    if (Array.isArray(genreCollection))             return genreCollection.includes (targetGenre);

    return false;
}

function tabiHandleTrainStart() {
    if (tabiBusy) return;

    tabiCancelTrainingPrewarm   ();
    tabiBuildAnimeCatalog       ();
    tabiEnsureLocalState        ();

    const today             = activeDailyJstDate || getCurrentJstDate();
    const prewarmed         = tabiPrewarmedTrainSeed?.date === today && tabiPrewarmedTrainSeed.prompts?.length  ? tabiPrewarmedTrainSeed    : null;
    const seedKey           = prewarmed                                                                         ? prewarmed.seedKey         : `anigacha-tabi-train-${today}-${Date.now()}-${Math.random()}`;
    const prompts           = prewarmed                                                                         ? prewarmed.prompts         : tabiGetDailyPrompts(today, seedKey, 0);
    tabiPrewarmedTrainSeed  = null;
    tabiDisambigState       = null;

    tabiPromptsCacheMap.set(seedKey, prompts);

    tabiTrainingState = {
        date        : today,
        seedKey,
        prompts,
        started     : true,
        completed   : false,
        station     : 0,
        laps        : 0,
        qIndex      : 0,
        answers     : []
    };

    tabiRender();
}

async function tabiHandleStart() {
    if (tabiBusy) return;

    tabiTrainingState = null;
    tabiDisambigState = null;

    tabiEnsureLocalState();

    if (currentUser) {
        tabiBusy = true;
        tabiRender();

        try {await sendGachaAction({action: "TABI_START"})}
        finally {
            tabiBusy = false;
            tabiRender();
        }

    } else {
        tabiState.started = true;
        tabiRender();
    }
}

function tabiNormalizeText(str) {
    let s = String(str || "");
    if (/[^\x00-\x7F]/.test(s)) s = s.normalize("NFKD").replace(/[\u0300-\u036f]/g, "");
    return s.toLowerCase().replace(/&/g, "and").replace(/[^a-z0-9]/g, "");
}

let tabiLevPrev = new Int32Array(256);

function tabiLevenshtein(a, b) {
    if (a === b) return 0;

    const aLen = a.length;
    const bLen = b.length;

    if (!aLen)                      return bLen;
    if (!bLen)                      return aLen;
    if (tabiLevPrev.length <= bLen) tabiLevPrev = new Int32Array(bLen + 64);

    const prev = tabiLevPrev;
    for (let j = 0; j <= bLen; j++) prev[j] = j;

    for (let i = 1; i <= aLen; i++) {
        const aCode = a.charCodeAt(i - 1);
        let diag    = prev[0];
        prev[0]     = i;

        for (let j = 1; j <= bLen; j++) {
            const temp  = prev[j];
            const cost  = aCode === b.charCodeAt(j - 1) ? 0 : 1;
            const ins   = prev[j] + 1;
            const del   = prev[j - 1] + 1;
            const sub   = diag + cost;
            prev[j]     = ins < del ? (ins < sub ? ins : sub) : (del < sub ? del : sub);
            diag        = temp;
        }
    }

    return prev[bLen];
}

function tabiFindClosestFuzzyMatch(rawInput, prompt) {
    const normQuery = tabiNormalizeText(rawInput);
    if (!normQuery || !prompt) return null;

    const qLen          = normQuery.length;
    const candidates    = tabiGetCandidatePool(prompt);
    const allowSwapped  = !tabiIsPositionalPrompt(prompt);
    let bestTitle       = null;
    let bestTier        = 3;
    let bestScore       = Infinity;

    for (let i = 0; i < candidates.length; i++) {
        const cand  = candidates[i];
        const title = cand.title;
        const norms = allowSwapped ? cand.norms : null;

        if (norms) {
            for (let k = 0; k < norms.length; k++) {
                const n = norms[k];
                if (!n) continue;

                if (n === normQuery) return title;

                let tier    = 3;
                let score   = 0;

                if (n.startsWith(normQuery)) {
                    tier    = 1;
                    score   = n.length - qLen;
                } else if (bestTier >= 2 && n.includes(normQuery)) {
                    tier    = 2;
                    score   = n.indexOf(normQuery) * 10 + (n.length - qLen);
                } else continue;

                if (tier < bestTier || (tier === bestTier && score < bestScore)) {
                    bestTier    = tier;
                    bestScore   = score;
                    bestTitle   = title;
                }
            }
        } else {
            const n = cand.norm;

            if (!n)                 continue;
            if (n === normQuery)    return title;

            let tier    = 3;
            let score   = 0;

            if (n.startsWith(normQuery)) {
                tier    = 1;
                score   = n.length - qLen;
            } else if (bestTier >= 2 && n.includes(normQuery)) {
                tier    = 2;
                score   = n.indexOf(normQuery) * 10 + (n.length - qLen);
            } else continue;

            if (tier < bestTier || (tier === bestTier && score < bestScore)) {
                bestTier    = tier;
                bestScore   = score;
                bestTitle   = title;
            }
        }
    }

    if (bestTitle !== null) return bestTitle;

    for (let i = 0; i < candidates.length; i++) {
        const cand  = candidates[i];
        const title = cand.title;
        const norms = (allowSwapped && cand.norms) ? cand.norms : [cand.norm];

        for (let k = 0; k < norms.length; k++) {
            const n = norms[k];
            if (!n) continue;

            const nLen      = n.length;
            const maxLen    = nLen > qLen ? nLen : qLen;
            const lenDiff   = nLen > qLen ? nLen - qLen : qLen - nLen;
            const maxDist   = Math.max(2, Math.floor(maxLen * 0.4));

            if (lenDiff > maxDist)          continue;
            if (lenDiff * 11 > bestScore)   continue;

            const dist = tabiLevenshtein(normQuery, n);
            if (dist > maxDist) continue;

            const score = dist * 10 + lenDiff;

            if (score < bestScore || (score === bestScore && bestTitle !== null && title.localeCompare(bestTitle) < 0)) {
                bestScore   = score;
                bestTitle   = title;
            }
        }
    }

    return bestTitle;
}

function tabiHasFranchiseComponent(prompt) {
    if (!prompt) return false;
    return Boolean(prompt.franchise) || String(prompt.rule || "").includes("FRANCHISE");
}

function tabiNeedsDisambig(prompt) {return Boolean(prompt && prompt.kind === "PERSON" && !tabiHasFranchiseComponent(prompt))}

function tabiEnsureCharNormIndex() {
    if (tabiCharsByNormName) return tabiCharsByNormName;
    const map = new Map();

    for (let i = 0; i < characterPool.length; i++) {
        const c         = characterPool[i];
        const variants  = tabiGetCharacterNameVariants(c.name);
        let prevNorm    = null;

        for (let v = 0; v < variants.length; v++) {
            const norm = tabiNormalizeText(variants[v]);
            if (!norm || norm === prevNorm) continue;

            prevNorm    = norm;
            let bucket  = map.get(norm);

            if (!bucket) {
                bucket = [];
                map.set(norm, bucket);
            }

            bucket.push(c);
        }
    }

    tabiCharsByNormName = map;
    return map;
}

function tabiEnsureAnimeNormIndex() {
    if (tabiAnimesByNormTitle) return tabiAnimesByNormTitle;
    const map = new Map();

    for (let i = 0; i < tabiAnimeCatalog.length; i++) {
        const a     = tabiAnimeCatalog[i];
        const normR = tabiNormalizeText(a.romaji);
        const normE = tabiNormalizeText(a.english);

        if (normR) {
            let bucket = map.get(normR);

            if (!bucket) {
                bucket = [];
                map.set(normR, bucket);
            }

            bucket.push(a);
        }

        if (normE && normE !== normR) {
            let bucket = map.get(normE);

            if (!bucket) {
                bucket = [];
                map.set(normE, bucket);
            }

            bucket.push(a);
        }
    }

    tabiAnimesByNormTitle = map;
    return map;
}

function tabiEnsureAllAnimeNormIndex() {
    if (tabiAllAnimesByNormTitle) return tabiAllAnimesByNormTitle;
    const map = new Map();

    const addEntry = (animeId, rootAnimeId, romaji, english) => {
        const entry = {animeId, rootAnimeId: rootAnimeId || animeId, romaji, english};
        const normR = tabiNormalizeText(romaji);
        const normE = tabiNormalizeText(english);

        if (normR) {
            let bucket = map.get(normR);

            if (!bucket) {
                bucket = [];
                map.set(normR, bucket);
            }

            bucket.push(entry);
        }

        if (normE && normE !== normR) {
            let bucket = map.get(normE);

            if (!bucket) {
                bucket = [];
                map.set(normE, bucket);
            }

            bucket.push(entry);
        }
    };

    if (typeof allAnimesMap !== "undefined" && allAnimesMap.size > 0) for (const [animeId, a] of allAnimesMap.entries()) addEntry(animeId, a.rootAnimeId, a.animeRomaji, a.animeEnglish);
    else {
        for (let i = 0; i < tabiAnimeCatalog.length; i++) {
            const a = tabiAnimeCatalog[i];
            addEntry(a.animeId, a.animeId, a.romaji, a.english);
        }
    }

    tabiAllAnimesByNormTitle = map;
    return map;
}

function tabiFindMatchingCharacters(rawInput, prompt) {
    const q = tabiNormalizeText(rawInput);
    if (!q || !prompt || prompt.kind !== "PERSON") return [];

    const bucket = tabiEnsureCharNormIndex().get(q);
    if (!bucket) return [];

    const matcher       = tabiCompilePromptMatcher  (prompt);
    const allowSwapped  = !tabiIsPositionalPrompt   (prompt);

    return allowSwapped ? bucket.filter(matcher) : bucket.filter(c => tabiNormalizeText(c.name) === q && matcher(c));
}

function tabiFindExactMatch(rawInput, prompt) {
    const q = tabiNormalizeText(rawInput);
    if (!q || !prompt || !tabiState) return null;

    const bucket = tabiEnsureAnimeNormIndex().get(q);
    if (!bucket) return null;

    const matcher   = tabiCompilePromptMatcher(prompt);
    let best        = null;

    for (let i = 0; i < bucket.length; i++) {
        const a = bucket[i];
        if (matcher(a) && (!best || a.animeRankIdx > best.animeRankIdx)) best = a;
    }

    return best ? best.animeId : null;
}

function tabiFindDisambigCharacter(rawAnimeInput, candidates) {
    const q = tabiNormalizeText(rawAnimeInput);
    if (!q || !Array.isArray(candidates) || !candidates.length) return null;

    const matchedAnimes     = tabiEnsureAllAnimeNormIndex().get(q) || [];
    const matchedAnimeIds   = new Set();
    const matchedRootIds    = new Set();

    for (let i = 0; i < matchedAnimes.length; i++) {
        const a = matchedAnimes[i];

        if (a.animeId)      matchedAnimeIds .add(a.animeId);
        if (a.rootAnimeId)  matchedRootIds  .add(a.rootAnimeId);
    }

    let best    = null;
    let bestIdx = -1;

    for (let i = 0; i < candidates.length; i++) {
        const c = candidates[i];

        const anime = c.animeId ? tabiAnimeMap.get(c.animeId)   : null;
        const t1    = anime     ? anime.romaji                  : c.animeRomaji;
        const t2    = anime     ? anime.english                 : c.animeEnglish;

        const cRootId = c.rootAnimeId || c.animeId;

        const isMatch =
            (c.animeId && matchedAnimeIds   .has(c.animeId))    ||
            (cRootId   && matchedRootIds    .has(cRootId))      ||
            (c.animeId && matchedRootIds    .has(c.animeId))    ||
            tabiNormalizeText(t1) === q || tabiNormalizeText(t2) === q;

        if (!isMatch) continue;
        const idx = c._tabiIdx ?? characterPool.findIndex(x => x.uniqueKey === c.uniqueKey);

        if (idx >= bestIdx) {
            best    = c;
            bestIdx = idx;
        }
    }

    return best ? best.uniqueKey : null;
}

function tabiCancelDisambig() {
    if (tabiBusy || !tabiDisambigState) return;

    tabiDisambigState   = null;
    tabiQuestionReadyAt = performance.now();

    const inputEl = document.getElementById("tabi-answer-input");
    if (inputEl) inputEl.value = "";

    tabiHideSuggestions ();
    tabiRender          ();
}

async function tabiSubmitAnswer(timedOut = false) {
    const activeRun = tabiActiveRun();
    if (tabiBusy || !activeRun?.started || activeRun?.completed) return;

    const {run, isTraining, jstDate, dow, cfg, prompts, logPrefix}  = tabiGetRunContext();
    const qKey                                                      = `${logPrefix}:${run.qIndex}`;

    const prompt = prompts[run.qIndex];
    if (!prompt) return;

    let selectedId = null;

    const rejectWrongAnswer = () => {
        const inputEl = document.getElementById("tabi-answer-input");
        if (!inputEl) return;

        inputEl.value = "";
        inputEl.classList.add("border-rose-500", "ring-2", "ring-rose-500/40");

        setTimeout(() => {inputEl.classList.remove("border-rose-500", "ring-2", "ring-rose-500/40")}, 250);
        inputEl.focus();
    };

    if (!timedOut) {
        const rawText = document.getElementById("tabi-answer-input")?.value || "";

        if (tabiDisambigState && tabiDisambigState.qKey === qKey) selectedId = tabiFindDisambigCharacter(rawText, tabiDisambigState.candidates);
        else if (prompt.kind === "PERSON") {
            const matches = tabiFindMatchingCharacters(rawText, prompt);

            if (matches.length >= 1) {
                if (tabiHasFranchiseComponent(prompt)) selectedId = matches[matches.length - 1].uniqueKey;
                else {
                    tabiDisambigState = {
                        qKey,
                        charName    : matches[0].name,
                        candidates  : matches
                    };

                    tabiQuestionReadyAt = performance.now();

                    const inputEl = document.getElementById("tabi-answer-input");
                    if (inputEl) inputEl.value = "";

                    tabiRender();
                    return;
                }
            } else selectedId = null;
        } else selectedId = tabiFindExactMatch(rawText, prompt);
    }

    if (!timedOut && !selectedId) {
        rejectWrongAnswer();
        return;
    }

    tabiStopTimer();

    const wasDisambiguated  = Boolean(tabiDisambigState);
    tabiDisambigState       = null;

    if (currentUser && !isTraining) {
        const payload = {
            action        : "TABI_ANSWER",
            passed        : timedOut,
            disambiguated : wasDisambiguated,
            uniqueKey     : prompt.kind === "PERSON" ? selectedId : null,
            animeId       : prompt.kind === "WORK"   ? selectedId : null
        };

        tabiPendingSyncs += 1;

        tabiSyncQueue = tabiSyncQueue.then(async () => {
            const res = await sendGachaAction(payload);
            tabiPendingSyncs = Math.max(0, tabiPendingSyncs - 1);

            if      (res    && tabiPendingSyncs === 0) tabiApplyState(res, true);
            else if (!res   && tabiPendingSyncs === 0) await sendGachaAction({action: "INIT", discordName});
        });
    }

    let stationsMoved   = 0;
    let obscurityPct    = 0;

    if (!timedOut) {
        if (prompt.kind === "PERSON") {
            const charObj       = characterMap.get(selectedId);
            const idx           = charObj?._tabiIdx ?? characterPool.findIndex(c => c.uniqueKey === selectedId);
            const rankRatio     = idx >= 0 ? (idx / Math.max(1, characterPool.length - 1)) : 0;
            const curvedRatio   = Math.pow      (rankRatio, 0.5);
            obscurityPct        = Math.round    (rankRatio * 100);
            stationsMoved       = Math.max      (1, Math.min(cfg.maxStep, Math.ceil(curvedRatio * cfg.maxStep)));
        } else {
            const an            = tabiAnimeMap.get(selectedId);
            const rankRatio     = an ? (an.animeRankIdx / Math.max(1, tabiAnimeCatalog.length - 1)) : 0;
            const curvedRatio   = Math.pow      (rankRatio, 0.75);
            obscurityPct        = Math.round    (rankRatio * 100);
            stationsMoved       = Math.max      (1, Math.min(cfg.maxStep, Math.ceil(curvedRatio * cfg.maxStep)));
        }
    }

    if (dow === 0) {
        const totalSteps    =   run.station + stationsMoved;
        run.laps            +=  Math.floor(totalSteps / 30);
        run.station         =   totalSteps % 30;
    } else run.station      =   Math.min(20, run.station + stationsMoved);

    run.answers.push({
        qIndex      : run.qIndex,
        kind        : prompt.kind,
        uniqueKey   : (!timedOut && prompt.kind === "PERSON")   ? selectedId : null,
        animeId     : (!timedOut && prompt.kind === "WORK")     ? selectedId : null,
        stationsMoved, obscurityPct
    });

    run.qIndex += 1;

    if (run.qIndex >= cfg.qCount || (dow !== 0 && run.station === 20)) {
        run.completed = true;

        if (isTraining) tabiScheduleTrainingPrewarm();
        else if (!run.dailyAwarded) {
            run.dailyAwarded    = true;
            let earnedStars     = 0;

            if (dow === 0) {
                const distFromTokyo = Math.min(run.station, 30 - run.station);
                earnedStars         = (20 * Math.min(5, run.laps)) + Math.max(0, 20 - (5 * distFromTokyo));
            } else earnedStars      = 6 * run.station;

            run.dailyEarned = earnedStars;

            if (earnedStars >= 120) {
                if (!tabiWeeklyState.completedDates.includes(jstDate))  tabiWeeklyState.completedDates.push(jstDate);
                if (tabiWeeklyState.completedDates.length >= 5)         tabiWeeklyState.weeklyAwarded = true;
            }
        }
    }

    document.getElementById("tabi-answer-input").value = "";
    tabiRender();
}

document.getElementById("tabi-start-btn")?.         addEventListener("click", tabiHandleStart);
document.getElementById("tabi-train-btn")?.         addEventListener("click", tabiHandleTrainStart);
document.getElementById("tabi-disambig-back-btn")?. addEventListener("click", tabiCancelDisambig);

function tabiHandleTierToggleClick(e) {
    const btn = e.target.closest(".tabi-log-toggle");
    if (!btn) return;

    const key = btn.getAttribute("data-tabi-log-key");
    if (!key) return;

    if (tabiExpandedQuestionLogs.has(key))  tabiExpandedQuestionLogs.delete (key);
    else                                    tabiExpandedQuestionLogs.add    (key);

    const historyEl = document.getElementById("tabi-history-list");
    const stepLogEl = document.getElementById("tabi-step-log");

    const {run, cfg, prompts, logPrefix}    = tabiGetRunContext();
    const logHTML                           = tabiRenderLogHTML(logPrefix, cfg, prompts, run);

    if (historyEl && !historyEl.closest("#tabi-idle-panel")?.classList.contains("hidden"))  historyEl.innerHTML = logHTML;
    if (stepLogEl && !stepLogEl.classList.contains("hidden"))                               stepLogEl.innerHTML = logHTML;
}

function tabiGetSearchableAnswers(prompt, maxStep) {
    if (!prompt)                                                                    return [];
    if (prompt._searchableAnswers && prompt._searchableAnswersLang === titleLang)   return prompt._searchableAnswers;

    const list      = [];
    const matcher   = tabiCompilePromptMatcher(prompt);

    if (prompt.kind === "PERSON") {
        const totalChars    = characterPool.length;
        const tierTable     = tabiGetTierTable(totalChars, maxStep, "PERSON");
        const dedupedByPair = new Map();
        const allowSwapped  = !tabiIsPositionalPrompt(prompt);

        for (let i = 0; i < totalChars; i++) {
            const c = characterPool[i];
            if (!matcher(c)) continue;

            const tier      = tierTable[i];
            const animeObj  = c.animeId ? tabiAnimeMap.get(c.animeId) : null;

            const animeName = animeObj
                ? (titleLang === "EN" ? animeObj.english : animeObj.romaji)
                : (titleLang === "EN" ? (c.animeEnglish || c.animeRomaji || "") : (c.animeRomaji || c.animeEnglish || ""));

            const label         = animeName ? `${c.name} from ${animeName}` : c.name;
            const nameVariants  = allowSwapped ? tabiGetCharacterNameVariants(c.name) : [c.name];
            const norms         = [...new Set([...nameVariants.map(tabiNormalizeText), tabiNormalizeText(label)].filter(Boolean))];
            const pairKey       = `${tabiNormalizeText(c.name)}|${tabiNormalizeText(animeName)}`;

            dedupedByPair.set(pairKey, {label, tier, norms});
        }

        list.push(...dedupedByPair.values());
    } else {
        const totalAnimes   = tabiAnimeCatalog.length;
        const tierTable     = tabiGetTierTable(totalAnimes, maxStep, "WORK");

        for (let i = 0; i < totalAnimes; i++) {
            const anime = tabiAnimeCatalog[i];
            if (!matcher(anime)) continue;

            const tier  = tierTable[anime.animeRankIdx ?? i];
            const label = tabiResolveAnimeTitleForPrompt(anime, prompt, titleLang);
            const norms = [...new Set([anime.romaji, anime.english, label].map(tabiNormalizeText).filter(Boolean))];

            list.push({label, tier, norms});
        }
    }

    prompt._searchableAnswers       = list;
    prompt._searchableAnswersLang   = titleLang;

    return list;
}

function tabiHandleLogAnswerSearch(e) {
    const input = e.target.closest(".tabi-log-search-input");
    if (!input) return;

    const qIdx      = Number(input.getAttribute("data-tabi-log-search"));
    const container = input.parentElement;

    const resultsEl = container?.querySelector(`[data-tabi-log-results="${qIdx}"]`);
    if (!resultsEl) return;

    const q = tabiNormalizeText(input.value);

    if (!q) {
        resultsEl.innerHTML = "";
        resultsEl.classList.add("hidden");
        return;
    }

    const {cfg, prompts}    = tabiGetRunContext();
    const promptObj         = prompts[qIdx];
    const entries           = tabiGetSearchableAnswers(promptObj, cfg.maxStep);
    const matched           = [];

    for (let i = 0; i < entries.length; i++) {
        const entry     = entries[i];
        let bestTier    = Infinity;

        for (const n of entry.norms) {
            if (!n.includes(q)) continue;

            const rank = n === q ? 0 : n.startsWith(q) ? 1 : 2;
            if (rank < bestTier) bestTier = rank;
        }

        if (bestTier !== Infinity) matched.push({entry, bestTier});
    }

    matched.sort((a, b) => a.bestTier - b.bestTier || a.entry.label.length - b.entry.label.length || a.entry.label.localeCompare(b.entry.label));

    if (!matched.length) {
        resultsEl.innerHTML = `<div class="px-2 py-1.5 text-[11px] italic text-slate-400 dark:text-slate-500">No matching answers</div>`;
        resultsEl.classList.remove("hidden");
        return;
    }

    resultsEl.innerHTML = matched.slice(0, 50).map(({entry}) => `
        <div class="px-2 py-1 flex items-center justify-between gap-2 text-[11px]">
            <span class="truncate text-slate-700 dark:text-slate-200">${escapeHTML(entry.label)}</span>
            <span class="shrink-0 font-bold text-slate-700 dark:text-slate-200 tabular-nums">${entry.tier}</span>
        </div>
    `).join("");

    resultsEl.classList.remove("hidden");
}

document.getElementById("tabi-history-list")?.  addEventListener("click", tabiHandleTierToggleClick);
document.getElementById("tabi-step-log")?.      addEventListener("click", tabiHandleTierToggleClick);
document.getElementById("tabi-history-list")?.  addEventListener("input", tabiHandleLogAnswerSearch);
document.getElementById("tabi-step-log")?.      addEventListener("input", tabiHandleLogAnswerSearch);

let tabiSugDebounceTimer = null;

function tabiHideSuggestions() {
    if (tabiSugDebounceTimer !== null) {
        clearTimeout(tabiSugDebounceTimer);
        tabiSugDebounceTimer = null;
    }

    const wrap = document.getElementById("tabi-suggestions");

    if (wrap) {
        wrap.innerHTML = "";
        wrap.classList.add("hidden");
    }

    tabiFilteredSuggestions = [];
    tabiSuggestionIndex     = -1;
    tabiRenderedSugCount    = 0;
}

const tabiCandidatePoolCache    = {PERSON: null, WORK: null, DISAMBIG: null};
const tabiTitleCollator         = typeof Intl !== "undefined" ? new Intl.Collator() : null;

function tabiCompareTitles(a, b) {return tabiTitleCollator ? tabiTitleCollator.compare(a, b) : a.localeCompare(b)}

function tabiGetCandidatePool(prompt) {
    const kind = tabiDisambigState ? "DISAMBIG" : prompt.kind;
    if (tabiCandidatePoolCache[kind]) return tabiCandidatePoolCache[kind];

    const seen = new Set();
    const list = [];

    if (kind === "PERSON") {
        const buildNormMap  = !tabiCharsByNormName;
        const normMap       = buildNormMap ? new Map() : null;

        for (let i = 0; i < characterPool.length; i++) {
            const c         = characterPool[i];
            const name      = c.name;
            const variants  = tabiGetCharacterNameVariants(name);
            const norms     = [];
            let prevNorm    = null;

            for (let v = 0; v < variants.length; v++) {
                const n = tabiNormalizeText(variants[v]);
                if (!n || n === prevNorm) continue;

                prevNorm = n;
                norms.push(n);

                if (normMap) {
                    let bucket = normMap.get(n);

                    if (!bucket) {
                        bucket = [];
                        normMap.set(n, bucket);
                    }

                    bucket.push(c);
                }
            }

            if (!norms.length || seen.has(norms[0])) continue;

            seen.add    (norms[0]);
            list.push   ({title: name, norm: norms[0], norms});
        }

        if (normMap) tabiCharsByNormName = normMap;
    } else if (kind === "DISAMBIG") {
        const buildNormMap  = !tabiAllAnimesByNormTitle;
        const normMap       = buildNormMap ? new Map() : null;

        const processAnime = (animeId, rootAnimeId, romaji, english) => {
            const entry = normMap ? {animeId, rootAnimeId: rootAnimeId || animeId, romaji, english} : null;
            const normR = tabiNormalizeText(romaji);
            const normE = tabiNormalizeText(english);

            if (normR) {
                if (normMap) {
                    let bucket = normMap.get(normR);

                    if (!bucket) {
                        bucket = [];
                        normMap.set(normR, bucket);
                    }

                    bucket.push(entry);
                }

                if (!seen.has(normR)) {
                    seen.add    (normR);
                    list.push   ({title: romaji, norm: normR});
                }
            }

            if (normE && normE !== normR) {
                if (normMap) {
                    let bucket = normMap.get(normE);

                    if (!bucket) {
                        bucket = [];
                        normMap.set(normE, bucket);
                    }

                    bucket.push(entry);
                }

                if (!seen.has(normE)) {
                    seen.add    (normE);
                    list.push   ({title: english, norm: normE});
                }
            }
        };

        if (typeof allAnimesMap !== "undefined" && allAnimesMap.size > 0) for (const [animeId, a] of allAnimesMap.entries()) processAnime(animeId, a.rootAnimeId, a.animeRomaji, a.animeEnglish);
        else {
            for (let i = 0; i < tabiAnimeCatalog.length; i++) {
                const a = tabiAnimeCatalog[i];
                processAnime(a.animeId, a.animeId, a.romaji, a.english);
            }
        }

        if (normMap) tabiAllAnimesByNormTitle = normMap;
    } else {
        const buildNormMap  = !tabiAnimesByNormTitle;
        const normMap       = buildNormMap ? new Map() : null;

        for (let i = 0; i < tabiAnimeCatalog.length; i++) {
            const a     = tabiAnimeCatalog[i];
            const normR = tabiNormalizeText(a.romaji);
            const normE = tabiNormalizeText(a.english);

            if (normR) {
                if (normMap) {
                    let bucket = normMap.get(normR);

                    if (!bucket) {
                        bucket = [];
                        normMap.set(normR, bucket);
                    }

                    bucket.push(a);
                }

                if (!seen.has(normR)) {
                    seen.add    (normR);
                    list.push   ({title: a.romaji, norm: normR});
                }
            }

            if (normE && normE !== normR) {
                if (normMap) {
                    let bucket = normMap.get(normE);

                    if (!bucket) {
                        bucket = [];
                        normMap.set(normE, bucket);
                    }

                    bucket.push(a);
                }

                if (!seen.has(normE)) {
                    seen.add    (normE);
                    list.push   ({title: a.english, norm: normE});
                }
            }
        }

        if (normMap) tabiAnimesByNormTitle = normMap;
    }

    list.sort((a, b) => a.norm.length - b.norm.length || tabiCompareTitles(a.title, b.title));
    tabiCandidatePoolCache[kind] = list;

    return list;
}

function tabiRankMatches(candidates, normQuery) {
    const tier0 = [];
    const tier1 = [];
    const tier2 = [];

    for (let i = 0; i < candidates.length; i++) {
        const cand      = candidates[i];
        const norms     = cand.norms;
        let bestTier    = 3;

        if (norms) {
            for (let k = 0; k < norms.length; k++) {
                const n = norms[k];
                if (!n.includes(normQuery)) continue;

                const tier = n === normQuery ? 0 : n.startsWith(normQuery) ? 1 : 2;

                if (tier < bestTier) {
                    bestTier = tier;
                    if (bestTier === 0) break;
                }
            }
        } else {
            const n = cand.norm;
            if (n.includes(normQuery)) bestTier = n === normQuery ? 0 : n.startsWith(normQuery) ? 1 : 2;
        }

        if      (bestTier === 0) tier0.push(cand.title);
        else if (bestTier === 1) tier1.push(cand.title);
        else if (bestTier === 2) tier2.push(cand.title);
    }

    return tier0.concat(tier1, tier2);
}

function tabiAppendSuggestionBatch(wrap, inputEl, targetCount) {
    const end = Math.min(tabiFilteredSuggestions.length, targetCount);
    if (tabiRenderedSugCount >= end) return;

    const frag = document.createDocumentFragment();

    for (let i = tabiRenderedSugCount; i < end; i++) {
        const v = tabiFilteredSuggestions[i];
        const b = document.createElement("button");

        b.type          = "button";
        b.className     = `block w-full text-left px-3 py-2 text-xs hover:bg-indigo-50 dark:hover:bg-slate-800 truncate ${i === tabiSuggestionIndex ? "bg-indigo-100 dark:bg-slate-800" : ""}`;
        b.textContent   = v;

        b.addEventListener("click", () => {
            inputEl.value = v;
            tabiHideSuggestions();
            inputEl.focus();
        });

        frag.appendChild(b);
    }

    wrap.appendChild(frag);
    tabiRenderedSugCount = end;
}

function tabiRenderSuggestions(wrap, inputEl) {
    wrap.innerHTML          = "";
    wrap.scrollTop          = 0;
    tabiRenderedSugCount    = 0;

    if (!tabiFilteredSuggestions.length) {
        wrap.classList.add("hidden");
        return;
    }

    tabiAppendSuggestionBatch(wrap, inputEl, TABI_SUG_BATCH_SIZE);
    wrap.classList.remove("hidden");

    wrap.style.maxHeight = "10rem";
    wrap.style.overflowY = "auto";
}

document.getElementById("tabi-suggestions")?.addEventListener("scroll", (e) => {
    const wrap = e.currentTarget;
    if (tabiRenderedSugCount < tabiFilteredSuggestions.length && wrap.scrollTop + wrap.clientHeight >= wrap.scrollHeight - 40) tabiAppendSuggestionBatch(wrap, document.getElementById("tabi-answer-input"), tabiRenderedSugCount + TABI_SUG_BATCH_SIZE);
}, {passive: true});

document.getElementById("tabi-answer-input")?.addEventListener("input", (e) => {
    const inputEl   = e.target;
    const wrap      = document.getElementById("tabi-suggestions");
    const activeRun = tabiActiveRun();

    if (!wrap || !activeRun?.started || activeRun?.completed) return;

    const {prompts} = tabiGetRunContext();
    const prompt    = prompts?.[activeRun.qIndex];

    if (!prompt || (!tabiDisambigState && tabiIsLexicalPrompt(prompt))) {
        tabiHideSuggestions();
        return;
    }

    const q             = tabiNormalizeText(inputEl.value);
    tabiSuggestionIndex = -1;

    if (!q) {
        tabiHideSuggestions();
        return;
    }

    if (tabiSugDebounceTimer !== null) clearTimeout(tabiSugDebounceTimer);

    tabiSugDebounceTimer = setTimeout(() => {
        tabiSugDebounceTimer = null;

        const latestQ = tabiNormalizeText(inputEl.value);
        if (!latestQ) return;

        tabiFilteredSuggestions = tabiRankMatches(tabiGetCandidatePool(prompt), latestQ);
        tabiRenderSuggestions(wrap, inputEl);
    }, 250);
});

document.getElementById("tabi-answer-input")?.addEventListener("keydown", (e) => {
    const wrap  = document.getElementById("tabi-suggestions");
    const total = tabiFilteredSuggestions.length;

    if (total && wrap && !wrap.classList.contains("hidden")) {
        if (e.key === "ArrowDown" || e.key === "ArrowUp") {
            e.preventDefault();

            tabiSuggestionIndex = (tabiSuggestionIndex + (e.key === "ArrowDown" ? 1 : -1) + total) % total;
            if (tabiSuggestionIndex >= tabiRenderedSugCount)tabiAppendSuggestionBatch(wrap, e.currentTarget, tabiSuggestionIndex + TABI_SUG_BATCH_SIZE);

            const items = wrap.querySelectorAll("button");

            items.forEach((b, i) => {
                b.classList.toggle("bg-indigo-100",     i === tabiSuggestionIndex);
                b.classList.toggle("dark:bg-slate-800", i === tabiSuggestionIndex);
            });

            items[tabiSuggestionIndex]?.scrollIntoView({block: "nearest"});
            return;
        }

        if (e.key === "Escape") {
            e.stopPropagation   ();
            tabiHideSuggestions ();

            return;
        }
    } else if (e.key === "Escape" && tabiDisambigState) {
        e.preventDefault    ();
        e.stopPropagation   ();
        tabiCancelDisambig  ();

        return;
    }

    if (e.key === "Enter") {
        e.preventDefault();
        if (e.repeat) return;

        if (!document.getElementById("alert-modal")?.classList.contains("hidden")) return;

        if (wrap && !wrap.classList.contains("hidden") && tabiSuggestionIndex >= 0) {
            const choices = [...wrap.querySelectorAll("button")];

            if (choices[tabiSuggestionIndex]) {
                choices[tabiSuggestionIndex].click();
                return;
            }
        }

        const activeRun = tabiActiveRun();
        const prompt    = activeRun?.started && !activeRun?.completed ? tabiGetRunContext().prompts?.[activeRun.qIndex] : null;
        const rawVal    = e.currentTarget.value.trim();
        const isEmpty   = rawVal === "";

        if (isEmpty && performance.now() - tabiQuestionReadyAt < 250) return;

        if (!isEmpty && prompt && !tabiDisambigState && tabiIsLexicalPrompt(prompt)) {
            const closest = tabiFindClosestFuzzyMatch(rawVal, prompt);

            if (closest && closest.toLowerCase() !== rawVal.toLowerCase()) {
                e.currentTarget.value = closest;

                tabiHideSuggestions();
                return;
            }
        }

        tabiHideSuggestions ();
        tabiSubmitAnswer    (isEmpty);
    }
});

function tabiBuildShareText() {
    tabiEnsureLocalState();
    const {run, isTraining, jstDate, dow, cfg} = tabiGetRunContext();

    let totalStations   = Number(run.station) || 0;
    let target          = 20;
    let bracket         = `(${totalStations}/${target})`;
    const playerLine    = isTraining ? "Training" : (currentUser ? (displayName || discordName) : "Guest");
    const moves         = (run.answers || []).map(a => String(Number(a.stationsMoved) || 0)).join("-");
    const siteUrl       = "https://frittutisna.github.io/AniGacha";
    const stationName   = cfg.stations[totalStations] || "Tokyo";
    const modeHeader    = `AniGacha-Tabi: ${jstDate}`;

    if (dow === 0) {
        const laps = Number(run.laps) || 0;
        totalStations += laps * 30;

        target  = 150;
        bracket = `(${laps}/5, ${totalStations}/${target})`
    }

    return [`Account: ${playerLine}`, modeHeader, `${stationName} ${bracket}: ${moves}`, siteUrl].join("\n");
}

document.getElementById("tabi-share-btn")?.addEventListener("click", async () => {
    if (!tabiActiveRun()?.completed) return;

    const shareText     = tabiBuildShareText();
    const shareModalEl  = document.getElementById("share-modal");

    try {
        await navigator.    clipboard.writeText (shareText);
        shareModalEl?.      classList.remove    ("hidden");
    } catch {prompt("Copy your Tabi result:", shareText);}
});

const tabiAbortModal = document.getElementById("tabi-abort-modal");

const closeTabiAbortModal = () => {
    tabiPendingTargetPage = null;
    tabiAbortModal?.classList.add("hidden");
};

function tabiPromptAbort(targetPage = "HOME") {
    tabiPendingTargetPage = targetPage;
    tabiAbortModal?.classList.remove("hidden");
    document.getElementById("tabi-abort-confirm")?.focus();
}

async function tabiConfirmAbort() {
    if (tabiBusy) return;

    tabiDisambigState = null;
    const destination = tabiPendingTargetPage;

    closeTabiAbortModal ();
    tabiStopTimer       ();

    if (tabiTrainingState) {
        tabiTrainingState.completed = true;
        tabiRender();
        tabiScheduleTrainingPrewarm();
    } else if (currentUser) {
        tabiBusy = true;

        try {
            await tabiSyncQueue;
            if (!tabiState?.completed) await sendGachaAction({action: "TABI_ABORT"});
        } finally {
            tabiBusy = false;
            tabiRender();
        }
    } else if (tabiState) {
        tabiState.completed     = true;
        tabiState.dailyAwarded  = true;
        tabiState.dailyEarned   = 0;

        tabiRender();
    }

    if (destination && typeof switchHeaderPage === "function") switchHeaderPage(destination);
}

document.getElementById("tabi-abort-cancel")?.  addEventListener("click",           closeTabiAbortModal);
document.getElementById("tabi-abort-confirm")?. addEventListener("click",           tabiConfirmAbort);
tabiAbortModal?.                                addEventListener("click",           (e) => {if (e.target === tabiAbortModal)                                        closeTabiAbortModal ()});
window.                                         addEventListener("beforeunload",    (e) => {if (tabiState?.started && !tabiState?.completed && !tabiTrainingState)  e.preventDefault    ()});