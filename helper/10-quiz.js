let aniQuizSongs            = [];
let aniQuizNames            = [];
let aniQuizIndex            = 0;
let aniQuizCorrect          = 0;
let aniQuizStreak           = 0;
let aniQuizBestStreak       = 0;
let aniQuizCurrent          = null;
let aniQuizTimer            = null;
let aniQuizAudioTimer       = null;
let aniQuizAnswered         = false;
let aniQuizRevealing        = false;
let aniQuizRun              = null;
let aniQuizDaily            = null;
let aniQuizCurrentReward    = 0;
let aniQuizChantingCorrect  = 0;
let aniQuizAudioPlaying     = false;
let aniQuizSelectedMcBtn    = null;

const ANI_QUIZ_MISSIONS = [{
    id          : "played20",
    name        : "Play 20 songs",
    reward      : 10,
    test        : s => s.songsPlayed >= 20,
    progress    : s => `${Math.min(s.songsPlayed, 20)}/20`
}, {
    id          : "played40",
    name        : "Play 40 songs",
    reward      : 10,
    test        : s => s.songsPlayed >= 40,
    progress    : s => `${Math.min(s.songsPlayed, 40)}/40`
}, {
    id          : "correct10",
    name        : "Get 10 correct answers",
    reward      : 10,
    test        : s => s.correct >= 10,
    progress    : s => `${Math.min(s.correct, 10)}/10`
}, {
    id          : "correct20",
    name        : "Get 20 correct answers",
    reward      : 10,
    test        : s => s.correct >= 20,
    progress    : s => `${Math.min(s.correct, 20)}/20`
}, {
    id          : "streak5",
    name        : "Get a 5-song streak",
    reward      : 10,
    test        : s => s.bestStreak >= 5,
    progress    : s => `${Math.min(s.bestStreak, 5)}/5`
}, {
    id          : "streak10",
    name        : "Get a 10-song streak",
    reward      : 10,
    test        : s => s.bestStreak >= 10,
    progress    : s => `${Math.min(s.bestStreak, 10)}/10`
}, {
    id          : "acc25",
    name        : "Get at least 25% in a round",
    reward      : 10,
    test        : s => s.bestRoundPct >= 25,
    progress    : s => `${Math.min(s.bestRoundPct, 25)}/25`
}, {
    id          : "acc50",
    name        : "Get at least 50% in a round",
    reward      : 10,
    test        : s => s.bestRoundPct >= 50,
    progress    : s => `${Math.min(s.bestRoundPct, 50)}/50`
}, {
    id          : "chanting",
    name        : "Get a chanting song right",
    reward      : 10,
    test        : s => s.chantingCorrect >= 1,
    progress    : s => `${Math.min(s.chantingCorrect, 1)}/1`
}, {
    id          : "shorttime",
    name        : "Complete a quiz below 20+0",
    reward      : 10,
    test        : s => s.shortTimeQuiz
}, {
    id          : "entry",
    name        : "Complete a quiz in Entry mode",
    reward      : 10,
    test        : s => s.entryQuiz
}, {
    id          : "alloptions",
    name        : "Complete a quiz with all options enabled",
    reward      : 10,
    test        : s => s.allOptionsQuiz
}];

const aniQuizNorm = s => String(s || "").trim().toLowerCase();

function aniQuizTitle(song) {
    const lang = typeof titleLang !== "undefined" ? titleLang : "JP";
    return lang === "JP" ? (song.romaji || song.english || "") : (song.english || song.romaji || "");
}

function aniQuizAccepted(song) {
    if (!song)                  return [];
    if (song._acceptedNorms)    return song._acceptedNorms;

    const norms         = [song.romaji, song.english, ...(Array.isArray(song.alts) ? song.alts : [])].filter(Boolean).map(aniQuizNorm);
    song._acceptedNorms = norms;

    return norms;
}

const AMQ_AUDIO_PREFIX      = "https://naedist.animemusicquiz.com/";
const QUIZ_CAT_MAP          = ["op", "ed", "in"];
const aniQuizCollator       = new Intl.Collator();
let aniQuizLoadPromise      = null;
let aniQuizPoolCache        = new Map();
let aniQuizSongByUrl        = new Map();
let aniQuizNamesSorted      = false;
let aniQuizLastQuery        = "";
let aniQuizLastMatchedItems = null;
let aniQuizPreloadAudio     = null;
let aniQuizPreloadedIndex   = -1;

const aniQuizDom = {
    loading         : document.getElementById("quiz-loading"),
    setup           : document.getElementById("quiz-setup"),
    active          : document.getElementById("quiz-active"),
    result          : document.getElementById("quiz-result"),
    startBtn        : document.getElementById("quiz-start"),
    poolCount       : document.getElementById("quiz-pool-count"),
    multPreview     : document.getElementById("quiz-mult-preview"),
    legTime         : document.getElementById("quiz-leg-time"),
    legMode         : document.getElementById("quiz-leg-mode"),
    legVintage      : document.getElementById("quiz-leg-vintage"),
    legDiff         : document.getElementById("quiz-leg-diff"),
    legType         : document.getElementById("quiz-leg-type"),
    legChant        : document.getElementById("quiz-leg-chant"),
    singleWrap      : document.getElementById("quiz-timer-single"),
    splitWrap       : document.getElementById("quiz-timer-2-8"),
    timeBar         : document.getElementById("quiz-time-bar"),
    timeBarSound    : document.getElementById("quiz-time-bar-sound"),
    timeBarExtra    : document.getElementById("quiz-time-bar-extra"),
    progress        : document.getElementById("quiz-progress"),
    score           : document.getElementById("quiz-score"),
    streak          : document.getElementById("quiz-streak"),
    best            : document.getElementById("quiz-best"),
    audio           : document.getElementById("quiz-audio"),
    entryWrap       : document.getElementById("quiz-entry-wrap"),
    mcWrap          : document.getElementById("quiz-mc-wrap"),
    answerInput     : document.getElementById("quiz-answer"),
    answerReveal    : document.getElementById("quiz-answer-reveal"),
    suggestions     : document.getElementById("quiz-suggestions"),
    submitBtn       : document.getElementById("quiz-submit"),
    skipBtn         : document.getElementById("quiz-skip"),
    endBtn          : document.getElementById("quiz-end"),
    missionsWrap    : document.getElementById("quiz-missions"),
    quizEarned      : document.getElementById("quiz-earned"),
    missionEarned   : document.getElementById("quiz-mission-earned")
};

[aniQuizDom.timeBar, aniQuizDom.timeBarSound, aniQuizDom.timeBarExtra].forEach(bar => {
    if (!bar) return;

    bar.style.transformOrigin   = "left center";
    bar.style.willChange        = "transform";
});

function aniQuizEnsureNamesSorted() {
    if (aniQuizNamesSorted) return;

    aniQuizNames.sort((a, b) => a.norm.length - b.norm.length || aniQuizCollator.compare(a.title, b.title));
    aniQuizNamesSorted = true;
}

function loadAniQuizData() {
    if (aniQuizLoadPromise) return aniQuizLoadPromise;

    aniQuizLoadPromise = (async () => {
        const loading = aniQuizDom.loading;
        loading?.classList.remove("hidden");

        try {
            const res = await fetch("./supabase/functions/AniGacha-Japan/quiz-data.json");
            if (!res.ok) throw new Error("Failed to fetch quiz-data.json (HTTP " + res.status + ")");
            const {names, songs} = await res.json();

            const rawNames = Array.isArray(names) ? names : [];
            const rawSongs = Array.isArray(songs) ? songs : [];

            aniQuizNames            = new Array(rawNames.length);
            aniQuizNamesSorted      = false;
            aniQuizLastQuery        = "";
            aniQuizLastMatchedItems = null;

            for (let i = 0; i < rawNames.length; i++) {
                const title     = rawNames[i];
                aniQuizNames[i] = {title, norm: aniQuizNorm(title)};
            }

            aniQuizSongs = new Array(rawSongs.length);
            aniQuizSongByUrl.clear();

            for (let i = 0; i < rawSongs.length; i++) {
                const [audioSuffix, romaji, english, alts, catCode, chanting, year, difficulty, type, song, artist_raw, songLength] = rawSongs[i];

                const video_url = audioSuffix.startsWith("http") ? audioSuffix : AMQ_AUDIO_PREFIX + audioSuffix;
                let category    = QUIZ_CAT_MAP[catCode] || null;

                if (!category && type) {
                    const lowerType = String(type).toLowerCase();
                    category        = lowerType.includes("opening") ? "op" : lowerType.includes("ending") ? "ed" : lowerType.includes("insert") ? "in" : null;
                }

                const isChanting    = chanting === 1;
                const yearNum       = year ? Number(year) : null;
                const diffNum       = difficulty != null && difficulty !== "" ? Number(difficulty) : null;
                const parsedLen     = Number(songLength);

                const songObj = {
                    video_url, romaji, english, alts, type, category,
                    chanting        : isChanting ? "yes" : "no",
                    isChanting,
                    vintage         : year                          ? String(year)  : "",
                    yearNum         : Number.isFinite(yearNum)      ? yearNum       : null,
                    difficulty,
                    diffNum         : Number.isFinite(diffNum)      ? diffNum       : null,
                    songLength      : Number.isFinite(parsedLen)    ? parsedLen     : null,
                    start_sample    : 0,
                    song, artist_raw
                };

                aniQuizSongs[i] = songObj;
                aniQuizSongByUrl.set(video_url, songObj);
            }

            aniQuizPoolCache.clear          ();
            aniQuizResetMcIndex             ();
            loading?.classList.add          ("hidden");
            aniQuizRenderMissions           ();
            aniQuizUpdateSettingsPreview    ();

            if (typeof requestIdleCallback === "function")  requestIdleCallback (() => aniQuizEnsureNamesSorted(), {timeout: 1500});
            else                                            setTimeout          (() => aniQuizEnsureNamesSorted(), 0);
        } catch (e) {
            aniQuizLoadPromise = null;
            if (loading) loading.textContent = "Quiz data could not be loaded: " + e.message;
            console.error(e);
        }
    })();

    return aniQuizLoadPromise;
}

const VINTAGE_CHECKPOINTS   = [1980, 1985, 1990, 1995, 2000, 2005, 2010, 2015, 2020, 2025];
const DIFF_CHECKPOINTS      = [20, 25, 30, 35, 40, 45, 50, 55, 60];

function aniQuizSettings() {
    const cats              = ["op", "ed", "in"].filter(k => document.getElementById("quiz-" + k).checked);
    const [sound, extra]    = document.getElementById("quiz-time").value.split(",").map(Number);
    const vMinRaw           = document.getElementById("quiz-vintage-min")?. value;
    const vMaxRaw           = document.getElementById("quiz-vintage-max")?. value;
    const dMinRaw           = document.getElementById("quiz-diff-min")?.    value;
    const dMaxRaw           = document.getElementById("quiz-diff-max")?.    value;

    return {
        cats,
        chanting    : document.getElementById("quiz-chanting").checked,
        sound,
        extra,
        mode        : document.getElementById("quiz-mode").value,
        count       : Number(document.getElementById("quiz-count").value),
        vintageMin  : vMinRaw ? Number(vMinRaw) : null,
        vintageMax  : vMaxRaw ? Number(vMaxRaw) : null,
        diffMin     : dMinRaw ? Number(dMinRaw) : null,
        diffMax     : dMaxRaw ? Number(dMaxRaw) : null
    };
}

function aniQuizVintageM(vMin, vMax) {
    const startIdx      = vMin === null ? 0 : VINTAGE_CHECKPOINTS.indexOf(vMin) + 1;
    const endIdx        = vMax === null ? VINTAGE_CHECKPOINTS.length + 1 : VINTAGE_CHECKPOINTS.indexOf(vMax) + 1;
    const excludedSpans = 11 - (endIdx - startIdx);

    return Math.max(0.5, Number((1 - excludedSpans * 0.05).toFixed(2)));
}

function aniQuizDiffM(dMin, dMax) {
    const lowerSteps = dMin === null ? 0 : (dMin - 20) / 5 + 1;
    const upperSteps = dMax === null ? 9 : (dMax - 20) / 5;

    return Math.max(0.25, Number((2 - (lowerSteps + upperSteps) * 0.25).toFixed(2)));
}

function aniQuizMultiplier(settings, best) {
    const catM      = settings.cats.length === 3 ? 1 : settings.cats.length === 2 ? .8 : .6;
    const chantM    = settings.chanting ? 1 : .8;
    const timeM     = settings.sound === 20 ? 1 : settings.sound === 15 ? 1.2 : settings.sound === 5 ? 1.6 : 1.4;
    const modeM     = settings.mode === "entry" ? 1 : .4;
    const streakM   = best >= 15 ? 1.6 : best >= 10 ? 1.4 : best >= 5 ? 1.2 : 1;
    const vintageM  = aniQuizVintageM(settings.vintageMin, settings.vintageMax);
    const diffM     = aniQuizDiffM(settings.diffMin, settings.diffMax);
    const rawValue  = catM * chantM * timeM * modeM * streakM * vintageM * diffM;

    return {
        value: Math.min(4, Math.max(0.25, rawValue)),
        parts: {catM, chantM, timeM, modeM, streakM, vintageM, diffM}
    };
}

let aniQuizLastTimerMode = null;

function aniQuizUpdateTimerBars(s, elapsed, total) {
    const isTwoEight = s.sound === 2 && s.extra === 8;

    if (aniQuizLastTimerMode !== isTwoEight) {
        aniQuizLastTimerMode = isTwoEight;

        aniQuizDom.singleWrap?. classList.toggle("hidden", isTwoEight);
        aniQuizDom.splitWrap?.  classList.toggle("hidden", !isTwoEight);
    }

    if (isTwoEight) {
        const shortRem = Math.max(0, Math.min(2, 2 - elapsed));
        const longRem  = Math.max(0, Math.min(8, 8 - Math.max(0, elapsed - 2)));

        if (aniQuizDom.timeBarExtra) aniQuizDom.timeBarExtra.style.transform = `scaleX(${shortRem / 2})`;
        if (aniQuizDom.timeBarSound) aniQuizDom.timeBarSound.style.transform = `scaleX(${longRem  / 8})`;
    } else {
        const remaining = Math.max(0, total - elapsed);
        if (aniQuizDom.timeBar) aniQuizDom.timeBar.style.transform = `scaleX(${remaining / total})`;
    }
}

function aniQuizGetFilteredPool(settings) {
    if (!settings.cats.length) return [];

    const hasOp     = settings.cats.includes("op");
    const hasEd     = settings.cats.includes("ed");
    const hasIn     = settings.cats.includes("in");
    const catMask   = (hasOp ? 1 : 0) | (hasEd ? 2 : 0) | (hasIn ? 4 : 0);

    const cacheKey = `${catMask}|${settings.chanting ? 1 : 0}|${settings.vintageMin ?? ""}|${settings.vintageMax ?? ""}|${settings.diffMin ?? ""}|${settings.diffMax ?? ""}`;
    if (aniQuizPoolCache.has(cacheKey)) return aniQuizPoolCache.get(cacheKey);

    const vMin          = settings.vintageMin;
    const vMax          = settings.vintageMax;
    const dMin          = settings.diffMin;
    const dMax          = settings.diffMax;
    const checkVintage  = vMin !== null || vMax !== null;
    const checkDiff     = dMin !== null || dMax !== null;
    const allowChanting = settings.chanting;
    const pool          = [];

    for (let i = 0; i < aniQuizSongs.length; i++) {
        const s = aniQuizSongs[i];

        if      (s.category === "op") if (!hasOp)   continue;
        else if (s.category === "ed") if (!hasEd)   continue;
        else if (s.category === "in") if (!hasIn)   continue;
        else                                        continue;

        if (!allowChanting && s.isChanting) continue;

        if (checkVintage) {
            const year = s.yearNum;

            if (year === null)                  continue;
            if (vMin !== null && year <  vMin)  continue;
            if (vMax !== null && year >= vMax)  continue;
        }

        if (checkDiff) {
            const diff = s.diffNum;

            if (diff === null)                  continue;
            if (dMin !== null && diff <  dMin)  continue;
            if (dMax !== null && diff >= dMax)  continue;
        }

        pool.push(s);
    }

    aniQuizPoolCache.set(cacheKey, pool);
    return pool;
}

function aniQuizUpdateSettingsPreview() {
    const settings          = aniQuizSettings();
    const {value, parts}    = aniQuizMultiplier(settings, 0);
    const fmtLeg            = (n) => `×${Number(n.toFixed(2))}`;

    if (aniQuizDom.legTime)     aniQuizDom.legTime      .textContent = fmtLeg(parts.timeM);
    if (aniQuizDom.legMode)     aniQuizDom.legMode      .textContent = fmtLeg(parts.modeM);
    if (aniQuizDom.legVintage)  aniQuizDom.legVintage   .textContent = fmtLeg(parts.vintageM);
    if (aniQuizDom.legDiff)     aniQuizDom.legDiff      .textContent = fmtLeg(parts.diffM);
    if (aniQuizDom.legType)     aniQuizDom.legType      .textContent = fmtLeg(parts.catM);
    if (aniQuizDom.legChant)    aniQuizDom.legChant     .textContent = fmtLeg(parts.chantM);

    const multEl = aniQuizDom.multPreview;

    if (multEl) {
        const rounded       = Math.round(value * 100) / 100;
        multEl.textContent  = `×${rounded}`;

        const multColor = rounded > 1
            ? "text-indigo-600 dark:text-indigo-400"
            : rounded < 1
                ? "text-rose-600 dark:text-rose-400"
                : "text-slate-700 dark:text-slate-200";

        multEl.className = `font-bold tabular-nums ${multColor}`;
    }

    if (!aniQuizSongs.length) return;

    const poolCount = aniQuizGetFilteredPool(settings).length;
    const isValid   = poolCount >= 100 && poolCount >= settings.count;
    const poolEl    = aniQuizDom.poolCount;

    if (poolEl) {
        poolEl.textContent = poolCount.toLocaleString();

        const songColor = poolCount >= 100
            ? "text-indigo-600 dark:text-indigo-400"
            : "text-rose-600 dark:text-rose-400";

        poolEl.className = `font-bold tabular-nums ${songColor}`;
    }

    if (aniQuizDom.startBtn) aniQuizDom.startBtn.disabled = !isValid;
}

async function aniQuizStart() {
    const startBtn = document.getElementById("quiz-start");
    if (startBtn.disabled) return;

    startBtn.disabled       = true;
    startBtn.textContent    = "Starting...";

    try {await aniQuizStartInternal()}
    catch (error) {
        console.error("Quiz start failed:", error);
        showAlertModal("Could not start the quiz; please try again", "Quiz");
    } finally {if (!aniQuizRun) {
        startBtn.textContent = "Start";
        aniQuizUpdateSettingsPreview();
    }}
}

async function aniQuizStartInternal() {
    const settings = aniQuizSettings();

    if (!settings.cats.length) {
        showAlertModal("Select at least one song category", "Quiz");
        return;
    }

    const pool = aniQuizGetFilteredPool(settings);

    if (pool.length < 100) {
        showAlertModal(`Only ${pool.length} songs match these settings; at least 100 valid songs are required`, "Quiz");
        return;
    }

    const serverSettings = {
        categories  : settings.cats,
        chanting    : settings.chanting,
        sound       : settings.sound,
        extra       : settings.extra,
        mode        : settings.mode,
        count       : settings.count,
        vintageMin  : settings.vintageMin,
        vintageMax  : settings.vintageMax,
        diffMin     : settings.diffMin,
        diffMax     : settings.diffMax
    };

    let selectedSongs   = pool;
    let quizId          = null;

    if (typeof currentUser !== "undefined" && currentUser) {
        const result = await sendGachaAction({action: "QUIZ_START", settings: serverSettings});

        if (!result?.quizId || !Array.isArray(result.songUrls)) {
            showAlertModal("Could not create a secure quiz session", "Quiz");
            return;
        }

        selectedSongs = result.songUrls.map(url => aniQuizSongByUrl.get(url));

        if (selectedSongs.length !== settings.count || selectedSongs.some(song => !song)) {
            showAlertModal("Server-issued quiz songs couldn't be loaded; please try again", "Quiz");
            return;
        }

        quizId = result.quizId;
    } else {
        const shuffled  = pool.slice();
        const len       = shuffled.length;
        const seenSongs = new Set();
        selectedSongs   = [];

        for (let i = 0; i < len && selectedSongs.length < settings.count; i++) {
            const j     = i + Math.floor(Math.random() * (len - i));
            const song  = shuffled[j];
            shuffled[j] = shuffled[i];
            shuffled[i] = song;

            const sig = [song.romaji, song.english, ...(Array.isArray(song.alts) ? song.alts : [])].filter(Boolean).sort().join("|");
            if (seenSongs.has(sig)) continue;

            seenSongs.add       (sig);
            selectedSongs.push  (song);
        }
    }

    aniQuizRun = {
        settings,
        songs   : selectedSongs,
        answers : [],
        id      : quizId || crypto.randomUUID()
    };

    aniQuizIndex            = 0;
    aniQuizCorrect          = 0;
    aniQuizStreak           = 0;
    aniQuizBestStreak       = 0;
    aniQuizChantingCorrect  = 0;
    aniQuizPreloadedIndex   = -1;

    for (let i = 0; i < selectedSongs.length; i++) selectedSongs[i]._startReady = false;

    aniQuizDom.setup?.  classList.add       ("hidden");
    aniQuizDom.result?. classList.add       ("hidden");
    aniQuizDom.active?. classList.remove    ("hidden");

    aniQuizNext();
}

function aniQuizClearTimers() {
    if (aniQuizTimer !== null) cancelAnimationFrame(aniQuizTimer);
    clearTimeout(aniQuizAudioTimer);

    aniQuizTimer        = null;
    aniQuizAudioTimer   = null;
}

function aniQuizClearPreload() {
    aniQuizPreloadedIndex = -1;
    if (!aniQuizPreloadAudio) return;

    aniQuizPreloadAudio.onloadedmetadata = null;

    aniQuizPreloadAudio.pause           ();
    aniQuizPreloadAudio.removeAttribute ("src");
    aniQuizPreloadAudio.load            ();
}

function aniQuizPickRandomStart(duration, total) {
    const windowNeeded  = total * 2;
    const maxStart      = Math.max(0, duration - windowNeeded);

    return Math.random() * maxStart;
}

function aniQuizPreloadNext() {
    if (!aniQuizRun) return;

    const nextIdx = aniQuizIndex + 1;
    if (nextIdx >= aniQuizRun.songs.length || aniQuizPreloadedIndex === nextIdx) return;

    aniQuizPreloadedIndex   = nextIdx;
    const nextSong          = aniQuizRun.songs[nextIdx];
    const s                 = aniQuizRun.settings;
    const total             = s.sound + s.extra;

    if (!nextSong._startReady) {
        nextSong.start_sample   = Number.isFinite(nextSong.songLength) ? aniQuizPickRandomStart(nextSong.songLength, total) : 0;
        nextSong._startReady    = true;
    }

    if (!aniQuizPreloadAudio) {
        aniQuizPreloadAudio         = document.createElement("audio");
        aniQuizPreloadAudio.preload = "auto";
        aniQuizPreloadAudio.muted   = true;
    }

    const pre = aniQuizPreloadAudio;

    pre.onloadedmetadata = () => {
        if (!Number.isFinite(nextSong.songLength) && Number.isFinite(pre.duration)) nextSong.start_sample = aniQuizPickRandomStart(pre.duration, total);

        const maxStart  = Math.max(0, (pre.duration || Infinity) - total * 2);
        const target    = Math.min(nextSong.start_sample, maxStart);

        if (target > 0) pre.currentTime = target;
    };

    pre.src = nextSong.video_url;
    pre.load();
}

let aniQuizSwipeQueue = [];
let aniQuizSwipeRafId = null;

function aniQuizFlushSwipeQueue() {
    aniQuizSwipeRafId   = null;
    const batch         = aniQuizSwipeQueue;
    aniQuizSwipeQueue   = [];
    const measurements  = new Array(batch.length);

    for (let i = 0; i < batch.length; i++) {
        const {el, span} = batch[i];

        if (!el.isConnected || !span.isConnected) {
            measurements[i] = null;
            continue;
        }

        const style         = getComputedStyle(el);
        const padX          = parseFloat(style.paddingLeft) + parseFloat(style.paddingRight);
        const innerWidth    = el.getBoundingClientRect().width - padX - parseFloat(style.borderLeftWidth) - parseFloat(style.borderRightWidth);
        const textWidth     = span.getBoundingClientRect().width;
        measurements[i]     = Math.ceil(textWidth - innerWidth);
    }

    for (let i = 0; i < batch.length; i++) {
        const overflow = measurements[i];

        if (overflow !== null && overflow > 2) {
            const span = batch[i].span;
            const dist = overflow + 8;

            span.style      .setProperty    ("--quiz-swipe-dist",   `-${dist}px`);
            span.style      .setProperty    ("--quiz-swipe-dur",    `${Math.max(2.8, dist / 75 + 1.4).toFixed(1)}s`);
            span.classList  .add            ("quiz-marquee-track");
        }
    }
}

function aniQuizSetSwipeText(el, text) {
    el.textContent      = "";
    const span          = document.createElement("span");
    span.className      = "inline-block whitespace-nowrap";
    span.textContent    = text;

    el.appendChild          (span);
    aniQuizSwipeQueue.push  ({el, span});

    if (aniQuizSwipeRafId === null) aniQuizSwipeRafId = requestAnimationFrame(aniQuizFlushSwipeQueue);
}

function aniQuizNext() {
    aniQuizClearTimers();
    if (aniQuizIndex >= aniQuizRun.songs.length) { aniQuizFinish(); return; }

    aniQuizCurrent          = aniQuizRun.songs[aniQuizIndex];
    aniQuizAnswered         = false;
    aniQuizRevealing        = false;
    aniQuizAudioPlaying     = false;
    aniQuizSelectedMcBtn    = null;

    const s     = aniQuizRun.settings;
    const audio = aniQuizDom.audio;
    const total = s.sound + s.extra;

    aniQuizUpdateTimerBars(s, 0, total);

    aniQuizDom.progress.textContent     = `${aniQuizIndex + 1}/${s.count}`;
    aniQuizDom.score.textContent        = aniQuizCorrect;
    aniQuizDom.streak.textContent       = aniQuizStreak;
    aniQuizDom.best.textContent         = aniQuizBestStreak;
    aniQuizDom.suggestions.textContent  = "";

    aniQuizFilteredNames    = [];
    aniQuizSuggestionIndex  = -1;
    aniQuizRenderedSugCount = 0;
    aniQuizLastQuery        = "";
    aniQuizLastMatchedItems = null;

    aniQuizDom.suggestions.classList.add("hidden");

    const answerInput   = aniQuizDom.answerInput;
    const answerReveal  = aniQuizDom.answerReveal;
    answerInput.value   = "";

    answerInput.removeAttribute("title");

    answerInput.disabled    = false;
    answerInput.className   = "w-full h-10 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 text-sm font-bold";

    answerReveal.classList.add("hidden");
    answerReveal.textContent = "";

    const isMc = s.mode === "mc";

    aniQuizDom.entryWrap.classList.toggle("hidden", isMc);
    aniQuizDom.mcWrap.classList.toggle("hidden", !isMc);

    const skipBtn   = aniQuizDom.skipBtn;
    const endBtn    = aniQuizDom.endBtn;

    skipBtn.textContent = "Skip";

    skipBtn.className = isMc
        ? "h-10 sm:h-auto sm:order-first px-4 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-sm font-semibold transition flex items-center justify-center"
        : "h-10 sm:order-first px-4 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-sm font-semibold transition";

    endBtn.className = isMc
        ? "h-10 sm:h-auto px-4 rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-sm font-semibold transition flex items-center justify-center"
        : "h-10 px-4 rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-sm font-semibold transition";

    audio.onloadedmetadata  = null;
    audio.loop              = false;
    audio.muted             = false;
    audio.src               = aniQuizCurrent.video_url;
    audio.currentTime       = 0;
    audio.volume            = .35;

    audio.removeAttribute("controls");

    if (!aniQuizCurrent._startReady) {
        aniQuizCurrent.start_sample = Number.isFinite(aniQuizCurrent.songLength) ? aniQuizPickRandomStart(aniQuizCurrent.songLength, total) : 0;
        aniQuizCurrent._startReady  = true;
    }

    const currentSong = aniQuizCurrent;

    audio.onloadedmetadata = () => {
        if (aniQuizCurrent !== currentSong)                                                 return;
        if (!Number.isFinite(currentSong.songLength) && Number.isFinite(audio.duration))    currentSong.start_sample = aniQuizPickRandomStart(audio.duration, total);

        const maxStart      = Math.max(0, (audio.duration || Infinity) - total * 2);
        audio.currentTime   = Math.min(currentSong.start_sample, maxStart);
    };

    audio.play().catch(() => {
        const unlockPlay = () => {if (!aniQuizAnswered && !aniQuizAudioPlaying && aniQuizRun) audio.play().catch(() => {})};

        document.addEventListener("pointerdown", unlockPlay, {once: true});
        document.addEventListener("keydown",     unlockPlay, {once: true});
    });

    if (isMc)   aniQuizMakeChoices();
    else        answerInput.focus();
}

const aniQuizMcTouched  = [];
let aniQuizMcEntries    = null;
let aniQuizMcInvJp      = null;
let aniQuizMcInvEn      = null;
let aniQuizMcCounts     = null;

function aniQuizResetMcIndex() {
    aniQuizMcEntries        = null;
    aniQuizMcInvJp          = null;
    aniQuizMcInvEn          = null;
    aniQuizMcCounts         = null;
    aniQuizMcTouched.length = 0;
}

function aniQuizMakeBigrams(str) {
    const clean = String(str || "").toLowerCase().replace(/\s+/g, "");

    const len = clean.length - 1;
    if (len <= 0) return new Uint32Array(0);

    const seen = new Set();
    for (let i = 0; i < len; i++) seen.add((clean.charCodeAt(i) << 16) | clean.charCodeAt(i + 1));

    const arr = new Uint32Array(seen.size);

    let k = 0;
    for (const v of seen) arr[k++] = v;

    arr.sort();
    return arr;
}

function aniQuizBigramSim(arrA, arrB, strA, strB) {
    if (strA === strB) return 1;

    const lenA = arrA.length;
    const lenB = arrB.length;

    if (!lenA || !lenB) return 0;

    let i       = 0;
    let j       = 0;
    let common  = 0;

    while (i < lenA && j < lenB) {
        const a = arrA[i];
        const b = arrB[j];

        if (a === b) {
            common++;
            i++;
            j++;
        } else if (a < b) i++;
        else j++;
    }

    return (2 * common) / (lenA + lenB);
}

function aniQuizEnsureMcBase() {
    if (aniQuizMcEntries) return;

    const seen = new Set();
    const list = [];

    for (let i = 0; i < aniQuizSongs.length; i++) {
        const s         = aniQuizSongs[i];
        const jp        = s.romaji  || s.english    || "";
        const en        = s.english || s.romaji     || "";
        const normJp    = aniQuizNorm(jp);
        const normEn    = aniQuizNorm(en);
        const key       = `${normJp}|${normEn}`;

        if ((!normJp && !normEn) || seen.has(key)) continue;
        seen.add(key);

        list.push({
            jp, en, normJp, normEn,
            allNorms    : aniQuizAccepted(s),
            gramsJp     : null,
            gramsEn     : null
        });
    }

    aniQuizMcEntries    = list;
    aniQuizMcCounts     = new Uint16Array(list.length);
}

function aniQuizEnsureMcLangIndex(useJp) {
    aniQuizEnsureMcBase();

    if (useJp   && aniQuizMcInvJp) return aniQuizMcInvJp;
    if (!useJp  && aniQuizMcInvEn) return aniQuizMcInvEn;

    const inv = new Map();

    for (let i = 0; i < aniQuizMcEntries.length; i++) {
        const entry = aniQuizMcEntries[i];
        const grams = aniQuizMakeBigrams(useJp ? entry.jp : entry.en);

        if (useJp)  entry.gramsJp = grams;
        else        entry.gramsEn = grams;

        for (let j = 0; j < grams.length; j++) {
            const g     = grams[j];
            let bucket  = inv.get(g);

            if (!bucket) {
                bucket = [];
                inv.set(g, bucket);
            }

            bucket.push(i);
        }
    }

    if (useJp)  aniQuizMcInvJp = inv;
    else        aniQuizMcInvEn = inv;

    return inv;
}

function aniQuizChoiceLabel(choice) {
    const lang = typeof titleLang !== "undefined" ? titleLang : "JP";
    return lang === "JP" ? (choice.jp || choice.en || "") : (choice.en || choice.jp || "");
}

function aniQuizRefreshMcLanguage() {document.querySelectorAll("#quiz-mc-wrap button").forEach(b => {
    const label = aniQuizChoiceLabel({jp: b.dataset.jp, en: b.dataset.en});
    if (label) aniQuizSetSwipeText(b, label);
})}

function aniQuizMakeChoices() {
    const useJp             = (typeof titleLang !== "undefined" ? titleLang : "JP") === "JP";
    const inv               = aniQuizEnsureMcLangIndex(useJp);
    const correctJp         = aniQuizCurrent.romaji || aniQuizCurrent.english || "";
    const correctEn         = aniQuizCurrent.english || aniQuizCurrent.romaji || "";
    const correctChoice     = {jp: correctJp, en: correctEn, isCorrect: true};
    const correctDisplay    = useJp ? correctJp : correctEn;
    const correctGrams      = aniQuizMakeBigrams(correctDisplay);
    const correctGramLen    = correctGrams.length;
    const acceptedSet       = new Set(aniQuizAccepted(aniQuizCurrent));
    const counts            = aniQuizMcCounts;
    const touched           = aniQuizMcTouched;
    touched.length          = 0;

    for (let i = 0; i < correctGramLen; i++) {
        const bucket = inv.get(correctGrams[i]);
        if (!bucket) continue;

        for (let j = 0; j < bucket.length; j++) {
            const idx = bucket[j];
            if (counts[idx] === 0) touched.push(idx);
            counts[idx]++;
        }
    }

    const seenDisplay   = new Set();
    const candidates    = [];

    for (let i = 0; i < touched.length; i++) {
        const idx       = touched[i];
        const common    = counts[idx];
        counts[idx]     = 0;
        const entry     = aniQuizMcEntries[idx];
        const normDisp  = useJp ? entry.normJp : entry.normEn;

        if (!normDisp || seenDisplay.has(normDisp))         continue;
        if (entry.allNorms.some(n => acceptedSet.has(n)))   continue;

        seenDisplay.add(normDisp);

        const disp  = useJp                     ? entry.jp      : entry.en;
        const grams = useJp                     ? entry.gramsJp : entry.gramsEn;
        const score = disp === correctDisplay   ? 1             : (2 * common) / (correctGramLen + grams.length);

        candidates.push({jp: entry.jp, en: entry.en, grams, disp, isCorrect: false, score});
    }

    if (candidates.length < 50) {
        for (let i = 0; i < aniQuizMcEntries.length && candidates.length < 50; i++) {
            const entry     = aniQuizMcEntries[i];
            const normDisp  = useJp ? entry.normJp : entry.normEn;

            if (!normDisp || seenDisplay.has(normDisp))         continue;
            if (entry.allNorms.some(n => acceptedSet.has(n)))   continue;

            seenDisplay.add(normDisp);

            const disp  = useJp ? entry.jp      : entry.en;
            const grams = useJp ? entry.gramsJp : entry.gramsEn;

            candidates.push({jp: entry.jp, en: entry.en, grams, disp, isCorrect: false, score: 0});
        }
    }

    candidates.sort((a, b) => b.score - a.score);

    const pool = candidates.slice(0, 50);
    const opts = [];

    if (pool.length > 0) {
        opts.push(pool.shift());
        const clusterWeight = 0.45;

        while (opts.length < 3 && pool.length > 0) {
            let bestIdx     = 0;
            let bestScore   = -Infinity;

            for (let i = 0; i < pool.length; i++) {
                const cand  = pool[i];
                let simSum  = 0;

                for (let k = 0; k < opts.length; k++) simSum += aniQuizBigramSim(cand.grams, opts[k].grams, cand.disp, opts[k].disp);
                const combinedScore = cand.score + clusterWeight * (simSum / opts.length);

                if (combinedScore > bestScore) {
                    bestScore = combinedScore;
                    bestIdx   = i;
                }
            }

            opts.push(pool.splice(bestIdx, 1)[0]);
        }
    }

    opts.push(correctChoice);

    for (let i = opts.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [opts[i], opts[j]] = [opts[j], opts[i]];
    }

    const wrap          = aniQuizDom.mcWrap;
    wrap.textContent    = "";
    const frag          = document.createDocumentFragment();

    for (let i = 0; i < opts.length; i++) {
        const opt   = opts[i];
        const b     = document.createElement("button");

        b.type              = "button";
        b.dataset.jp        = opt.jp;
        b.dataset.en        = opt.en;
        b.dataset.correct   = opt.isCorrect ? "1" : "0";
        b.className         = "min-w-0 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 p-3 text-sm font-semibold hover:border-indigo-500 text-left overflow-hidden transition";

        aniQuizSetSwipeText(b, aniQuizChoiceLabel(opt));

        b.addEventListener("click", () => {
            aniQuizSelectedMcBtn    = b;
            const curUseJp          = (typeof titleLang !== "undefined" ? titleLang : "JP") === "JP";

            aniQuizResolve(opt.isCorrect, curUseJp ? (opt.jp || opt.en) : (opt.en || opt.jp));
        });

        frag.appendChild(b);
    }

    wrap.appendChild(frag);
}


function aniQuizResolve(correct, submittedAnswer = null) {
    if (aniQuizAnswered) return;

    aniQuizAnswered     = true;
    aniQuizRevealing    = true;

    aniQuizClearTimers();

    if (correct) {
        aniQuizCorrect++;
        aniQuizStreak++;

        aniQuizBestStreak = Math.max(aniQuizBestStreak, aniQuizStreak);
        if (aniQuizCurrent?.isChanting) aniQuizChantingCorrect++;
    } else aniQuizStreak = 0;

    aniQuizRun.answers.push({song: aniQuizCurrent, correct, submittedAnswer: submittedAnswer == null ? null : String(submittedAnswer)});

    aniQuizDom.score    .textContent = aniQuizCorrect;
    aniQuizDom.streak   .textContent = aniQuizStreak;
    aniQuizDom.best     .textContent = aniQuizBestStreak;

    aniQuizRenderMissions   ();
    aniQuizPreloadNext      ();

    const title             = aniQuizTitle(aniQuizCurrent);
    const type              = String(aniQuizCurrent.type || "").toUpperCase();
    const typeMatch         = type.match(/(OPENING|ENDING|INSERT)\s*(\d*)/i);
    const shortType         = (typeMatch ? ({ OPENING: "OP", ENDING: "ED", INSERT: "IN" }[typeMatch[1].toUpperCase()] || typeMatch[1]) : type).toUpperCase() + (typeMatch && typeMatch[2] ? typeMatch[2] : "");
    const fullMeta          = `${title} (${shortType}): ${aniQuizCurrent.song || ""} by ${aniQuizCurrent.artist_raw || ""}`;
    const answerInput       = aniQuizDom.answerInput;
    const answerReveal      = aniQuizDom.answerReveal;
    answerInput.disabled    = true;

    answerInput.classList.add("hidden");
    answerReveal.className  = `w-full h-10 rounded-lg border px-3 text-sm font-bold flex items-center overflow-hidden ${correct ? 'border-blue-500 bg-blue-50 dark:bg-blue-950/40 text-blue-700 dark:text-blue-300' : 'border-rose-500 bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300'}`;

    aniQuizSetSwipeText(answerReveal, fullMeta);
    aniQuizDom.suggestions.textContent = "";

    aniQuizFilteredNames    = [];
    aniQuizSuggestionIndex  = -1;
    aniQuizRenderedSugCount = 0;
    aniQuizLastQuery        = "";
    aniQuizLastMatchedItems = null;

    aniQuizDom.suggestions.classList.add("hidden");
    const mcButtons = aniQuizDom.mcWrap.children;

    for (let i = 0; i < mcButtons.length; i++) {
        const b     = mcButtons[i];
        b.disabled  = true;

        const isRightOption = b.dataset.correct === "1";
        const isChosenWrong = !correct && b === aniQuizSelectedMcBtn;

        if      (isRightOption) b.className = "min-w-0 rounded-lg border border-blue-500 bg-blue-50 dark:bg-blue-950/40 text-blue-700 dark:text-blue-300 p-3 text-sm font-bold text-left overflow-hidden transition";
        else if (isChosenWrong) b.className = "min-w-0 rounded-lg border border-rose-500 bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300 p-3 text-sm font-bold text-left overflow-hidden transition";
        else                    b.className = "min-w-0 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 opacity-50 p-3 text-sm font-semibold text-left overflow-hidden transition";
    }

    aniQuizDom.skipBtn.textContent = "Skip";
    aniQuizDom.skipBtn.classList.remove("hidden");

    const s         = aniQuizRun.settings;
    const total     = s.sound + s.extra;
    const audio     = aniQuizDom.audio;
    const baseStart = aniQuizCurrent.start_sample || 0;

    audio.loop  = false;
    audio.muted = false;

    if (audio.readyState < 1 || audio.currentTime < baseStart)  audio.currentTime = Number.isFinite(audio.duration) ? Math.min(baseStart, Math.max(0, audio.duration - total)) : baseStart;
    if (audio.paused)                                           audio.play().catch(() => {});

    const start = performance.now();
    aniQuizUpdateTimerBars(s, 0, total);

    const tick = (now) => {
        const elapsed = (now - start) / 1000;
        aniQuizUpdateTimerBars(s, elapsed, total);

        if (elapsed >= total) {
            aniQuizClearTimers();
            aniQuizIndex++;
            aniQuizNext();
        } else aniQuizTimer = requestAnimationFrame(tick);
    };

    aniQuizTimer = requestAnimationFrame(tick);
}

function aniQuizAdvanceReveal() {
    if (!aniQuizRevealing) return;

    aniQuizClearTimers();
    aniQuizDom.audio.pause();

    aniQuizIndex++;
    aniQuizNext();
}


async function aniQuizFinish() {
    aniQuizClearTimers  ();
    aniQuizClearPreload ();

    aniQuizDom.active?. classList.add       ("hidden");
    aniQuizDom.setup?.  classList.remove    ("hidden");

    const startBtn = aniQuizDom.startBtn;

    if (startBtn) {
        startBtn.textContent = "Start";
        aniQuizUpdateSettingsPreview();
    }

    let reward          = 0;
    let missionState    = null;

    if (typeof currentUser !== "undefined" && currentUser) {
        const result = await sendGachaAction({
            action  : "QUIZ_COMPLETE",
            quizId  : aniQuizRun.id,
            answers : aniQuizRun.answers.map(item => ({
                video_url   : item.song.video_url,
                answer      : item.submittedAnswer,
                skipped     : item.submittedAnswer == null || !String(item.submittedAnswer).trim()
            }))
        });

        if (result) {
            reward          = result.quizReward         || 0;
            missionState    = result.save?.quizDaily    || null;
        }
    }

    aniQuizCurrentReward = reward;
    if (missionState) aniQuizDaily = missionState;

    aniQuizRenderMissions();
}

function aniQuizAbortToHome() {
    aniQuizClearTimers  ();
    aniQuizClearPreload ();

    const audio = aniQuizDom.audio;

    if (audio) {
        audio.onloadedmetadata  = null;
        audio.pause             ();
        audio.removeAttribute   ("src");
        audio.load              ();
    }

    aniQuizRun              = null;
    aniQuizCurrent          = null;
    aniQuizIndex            = 0;
    aniQuizCorrect          = 0;
    aniQuizStreak           = 0;
    aniQuizBestStreak       = 0;
    aniQuizChantingCorrect  = 0;
    aniQuizAnswered         = false;
    aniQuizRevealing        = false;
    aniQuizAudioPlaying     = false;
    aniQuizSelectedMcBtn    = null;
    aniQuizFilteredNames    = [];
    aniQuizSuggestionIndex  = -1;
    aniQuizRenderedSugCount = 0;
    aniQuizLastQuery        = "";
    aniQuizLastMatchedItems = null;

    document.getElementById("quiz-end-modal")?.classList.add("hidden");

    aniQuizDom.active?. classList.add       ("hidden");
    aniQuizDom.result?. classList.add       ("hidden");
    aniQuizDom.setup?.  classList.remove    ("hidden");

    const startBtn = aniQuizDom.startBtn;

    if (startBtn) {
        startBtn.textContent = "Start";
        aniQuizUpdateSettingsPreview();
    }

    const quizPage = document.getElementById("quiz-page");
    if (quizPage && !quizPage.classList.contains("hidden") && typeof switchHeaderPage === "function") switchHeaderPage("HOME");
}

let aniQuizSyncingMissions  = false;
let aniQuizMissionStatusEls = null;

const ANI_QUIZ_MISSION_BASE_CLS = "shrink-0 self-stretch min-w-[4.75rem] flex items-center justify-center px-2.5 py-1 rounded text-sm leading-none font-bold ";
const ANI_QUIZ_MISSION_DONE_CLS = ANI_QUIZ_MISSION_BASE_CLS + "bg-emerald-100 text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300";
const ANI_QUIZ_MISSION_PEND_CLS = ANI_QUIZ_MISSION_BASE_CLS + "bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300";

function aniQuizGetLiveProgress() {
    const d             = aniQuizDaily || {};
    const base          = d.progress || {};
    const inRun         = Boolean(aniQuizRun && !aniQuizDom.active.classList.contains("hidden"));
    const synced        = (inRun && d.activeQuizProgress?.[aniQuizRun.id]) || {songsPlayed: 0, correct: 0, chantingCorrect: 0};
    const runCompleted  = inRun && aniQuizRun.answers.length === aniQuizRun.songs.length;
    const s             = aniQuizRun?.settings;
    const runPct        = (inRun && aniQuizRun.songs.length > 0) ? Math.floor((aniQuizCorrect / aniQuizRun.songs.length) * 100) : 0;

    return {
        songsPlayed     : Math.max(0, (base.songsPlayed || 0) - synced.songsPlayed) + (inRun ? aniQuizRun.answers.length : 0),
        correct         : Math.max(0, (base.correct || 0) - synced.correct) + (inRun ? aniQuizCorrect : 0),
        bestStreak      : Math.max(base.bestStreak || 0, inRun ? aniQuizBestStreak : 0),
        chantingCorrect : Math.max(0, (base.chantingCorrect || 0) - synced.chantingCorrect) + (inRun ? aniQuizChantingCorrect : 0),
        bestRoundPct    : Math.max(base.bestRoundPct || 0, runPct),
        shortTimeQuiz   : Boolean(base.shortTimeQuiz || (runCompleted && (s.sound !== 20 || s.extra !== 0))),
        entryQuiz       : Boolean(base.entryQuiz || (runCompleted && s.mode === "entry")),
        allOptionsQuiz  : Boolean(base.allOptionsQuiz || (runCompleted && s.cats.length === 3 && s.chanting && s.vintageMin === null && s.vintageMax === null && s.diffMin === null && s.diffMax === null))
    };
}

function aniQuizRenderMissions() {
    const wrap = aniQuizDom.missionsWrap;
    if (!wrap) return;

    const d             = aniQuizDaily || {};
    const claimedSet    = new Set(d.claimedMissions || []);
    const liveProgress  = aniQuizGetLiveProgress();

    if (!aniQuizMissionStatusEls || !wrap.childElementCount) {
        wrap.textContent        = "";
        aniQuizMissionStatusEls = new Array(ANI_QUIZ_MISSIONS.length);
        const frag              = document.createDocumentFragment();

        for (let i = 0; i < ANI_QUIZ_MISSIONS.length; i++) {
            const m         = ANI_QUIZ_MISSIONS[i];
            const card      = document.createElement("div");
            card.className  = "rounded-lg border border-slate-200 dark:border-slate-700 p-2 flex items-center justify-between gap-2";
            const label     = document.createElement("div");
            label.className = "mr-3 flex flex-col justify-center gap-0.5";
            label.innerHTML = `<div class="font-semibold leading-tight">${m.name}</div><div class="text-slate-900 dark:text-slate-100 font-semibold leading-tight flex items-center gap-1"><span class="leading-none">★</span><span>${m.reward}</span></div>`;
            const status    = document.createElement("span");

            card.append         (label, status);
            frag.appendChild    (card);

            aniQuizMissionStatusEls[i] = status;
        }

        wrap.appendChild(frag);
    }

    let liveMissionEarned = d.missionEarned || 0;

    for (let i = 0; i < ANI_QUIZ_MISSIONS.length; i++) {
        const m         = ANI_QUIZ_MISSIONS[i];
        const claimed   = claimedSet.has(m.id);
        const passed    = m.test(liveProgress);
        const done      = claimed || passed;
        const status    = aniQuizMissionStatusEls[i];
        const nextCls   = done ? ANI_QUIZ_MISSION_DONE_CLS : ANI_QUIZ_MISSION_PEND_CLS;
        const nextTxt   = done ? "Done" : (m.progress ? m.progress(liveProgress) : "Pending");

        if (status.className    !== nextCls)                            status.className    =   nextCls;
        if (status.textContent  !== nextTxt)                            status.textContent  =   nextTxt;
        if (!claimed && passed && liveMissionEarned + m.reward <= 120)  liveMissionEarned   +=  m.reward;
    }

    const quizEarned = d.quizEarned || 0;

    if (aniQuizDom.quizEarned)      aniQuizDom.quizEarned       .textContent = `${quizEarned}/120`;
    if (aniQuizDom.missionEarned)   aniQuizDom.missionEarned    .textContent = `${liveMissionEarned}/120`;
}

document.addEventListener("keydown", e => {if (e.key === "Enter" && aniQuizRevealing && document.activeElement?.id !== "quiz-answer") {
    e.preventDefault        ();
    aniQuizAdvanceReveal    ();
}});

const quizAudio = aniQuizDom.audio;

if (quizAudio) {
    quizAudio.addEventListener("playing", () => {
        aniQuizAudioPlaying = true;
        aniQuizPreloadNext();

        if (aniQuizTimer === null && aniQuizRun && !aniQuizAnswered) {
            const s     = aniQuizRun.settings;
            const total = s.sound + s.extra;
            const start = performance.now();

            aniQuizUpdateTimerBars(s, 0, total);

            const tick = (now) => {
                const elapsed = (now - start) / 1000;
                aniQuizUpdateTimerBars(s, elapsed, total);
                if (!quizAudio.muted && elapsed >= s.sound) quizAudio.muted = true;

                if (elapsed >= total)   {
                    aniQuizTimer = null;
                    aniQuizResolve(false);
                } else aniQuizTimer = requestAnimationFrame(tick);
            };

            aniQuizTimer = requestAnimationFrame(tick);
        }
    });

    quizAudio.addEventListener("pause", () => {aniQuizAudioPlaying = false});
    quizAudio.addEventListener("error", () => {if (!aniQuizAnswered && aniQuizRun) aniQuizResolve(false)});
}

document.querySelectorAll("#quiz-setup-form select, #quiz-setup-form input").forEach(el => {el.addEventListener("change", () => {if (typeof aniQuizUpdateSettingsPreview === "function") aniQuizUpdateSettingsPreview()})});
aniQuizDom.startBtn.addEventListener("click", aniQuizStart);

aniQuizDom.submitBtn.addEventListener("click", () => {
    const answer    = aniQuizDom.answerInput.value;
    const correct   = aniQuizAccepted(aniQuizCurrent).includes(aniQuizNorm(answer));

    aniQuizResolve(correct, answer);
});

aniQuizDom.answerInput.addEventListener("keydown", e => {if (e.key === "Enter") {
    e.preventDefault();
    if (aniQuizRevealing) { aniQuizAdvanceReveal(); return; }

    const suggestions   = aniQuizDom.suggestions;
    const chosen        = !suggestions.classList.contains("hidden") && aniQuizSuggestionIndex >= 0 ? suggestions.children[aniQuizSuggestionIndex] : null;

    if (chosen) {
        chosen.click();
        return;
    }

    aniQuizDom.submitBtn.click();
}});

aniQuizDom.skipBtn.addEventListener("click", () => {
    if (aniQuizRevealing)   aniQuizAdvanceReveal    ();
    else                    aniQuizResolve          (false);
});

let aniQuizEndToHome    = false;
const quizEndModal      = document.getElementById("quiz-end-modal");

const closeQuizEndModal = () => {
    aniQuizEndToHome = false;
    quizEndModal?.classList.add("hidden");
};

aniQuizDom.endBtn.addEventListener("click", () => {
    aniQuizEndToHome = false;
    quizEndModal?.classList.remove("hidden");
    document.getElementById("quiz-end-confirm")?.focus();
});

document.getElementById("quiz-end-cancel")?.addEventListener("click", closeQuizEndModal);
quizEndModal?.addEventListener("click", (e) => {if (e.target === quizEndModal) closeQuizEndModal()});

document.getElementById("quiz-end-confirm")?.addEventListener("click", () => {
    const goHome = aniQuizEndToHome;

    closeQuizEndModal   ();
    aniQuizClearTimers  ();

    aniQuizDom.audio.pause();
    aniQuizIndex = aniQuizRun.songs.length;

    aniQuizFinish();
    if (goHome && pageNavBtn) pageNavBtn.click();
});

function aniQuizRankMatches(normQuery) {
    aniQuizEnsureNamesSorted();

    const source    = (aniQuizLastQuery && aniQuizLastMatchedItems && normQuery.startsWith(aniQuizLastQuery)) ? aniQuizLastMatchedItems : aniQuizNames;
    const matched   = [];
    const exact     = [];
    const prefix    = [];
    const substr    = [];
    const qLen      = normQuery.length;

    for (let i = 0; i < source.length; i++) {
        const item = source[i];

        const idx = item.norm.indexOf(normQuery);
        if (idx === -1) continue;

        matched.push(item);

        if (idx === 0) {
            if (item.norm.length === qLen)  exact   .push(item.title);
            else                            prefix  .push(item.title);
        } else                              substr  .push(item.title);
    }

    aniQuizLastQuery        = normQuery;
    aniQuizLastMatchedItems = matched;

    return exact.concat(prefix, substr);
}

const ANI_QUIZ_SUG_BATCH_SIZE   = 50;
const ANI_QUIZ_SUG_BASE_CLS     = "block w-full text-left px-3 py-2 text-xs hover:bg-indigo-50 dark:hover:bg-slate-800 truncate";
let aniQuizSuggestionIndex      = -1;
let aniQuizFilteredNames        = [];
let aniQuizRenderedSugCount     = 0;

function aniQuizAppendSuggestionBatch(wrap, targetCount) {
    const end = Math.min(aniQuizFilteredNames.length, targetCount);
    if (aniQuizRenderedSugCount >= end) return;

    const frag = document.createDocumentFragment();

    for (let i = aniQuizRenderedSugCount; i < end; i++) {
        const v = aniQuizFilteredNames[i];
        const b = document.createElement("button");

        b.type          = "button";
        b.className     = i === aniQuizSuggestionIndex ? `${ANI_QUIZ_SUG_BASE_CLS} bg-indigo-100 dark:bg-slate-800` : ANI_QUIZ_SUG_BASE_CLS;
        b.textContent   = v;

        frag.appendChild(b);
    }

    wrap.appendChild(frag);
    aniQuizRenderedSugCount = end;
}

function aniQuizRenderSuggestions(wrap) {
    wrap.textContent        = "";
    wrap.scrollTop          = 0;
    aniQuizRenderedSugCount = 0;

    if (!aniQuizFilteredNames.length) {
        wrap.classList.add("hidden");
        return;
    }

    aniQuizAppendSuggestionBatch(wrap, ANI_QUIZ_SUG_BATCH_SIZE);
    wrap.classList.remove("hidden");

    wrap.style.maxHeight = "10rem";
    wrap.style.overflowY = "auto";
}

aniQuizDom.suggestions?.addEventListener("click", (e) => {
    const btn = e.target.closest("button");
    if (!btn || !aniQuizDom.suggestions.contains(btn)) return;

    aniQuizDom.answerInput.value    = btn.textContent;
    aniQuizFilteredNames            = [];
    aniQuizSuggestionIndex          = -1;
    aniQuizRenderedSugCount         = 0;
    aniQuizLastQuery                = "";
    aniQuizLastMatchedItems         = null;

    aniQuizDom.suggestions.classList.add("hidden");
});

aniQuizDom.suggestions?.addEventListener("scroll", (e) => {
    const wrap = e.currentTarget;
    if (aniQuizRenderedSugCount < aniQuizFilteredNames.length && wrap.scrollTop + wrap.clientHeight >= wrap.scrollHeight - 40) aniQuizAppendSuggestionBatch(wrap, aniQuizRenderedSugCount + ANI_QUIZ_SUG_BATCH_SIZE);
}, {passive: true});

aniQuizDom.answerInput.addEventListener("keydown", e => {
    const wrap  = aniQuizDom.suggestions;
    const total = aniQuizFilteredNames.length;

    if (!total || wrap.classList.contains("hidden")) return;

    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        e.preventDefault();

        const prevIndex = aniQuizSuggestionIndex;

        aniQuizSuggestionIndex = (aniQuizSuggestionIndex + (e.key === "ArrowDown" ? 1 : -1) + total) % total;
        if (aniQuizSuggestionIndex >= aniQuizRenderedSugCount) aniQuizAppendSuggestionBatch(wrap, aniQuizSuggestionIndex + ANI_QUIZ_SUG_BATCH_SIZE);

        const prevEl = prevIndex >= 0 ? wrap.children[prevIndex] : null;
        if (prevEl) prevEl.classList.remove("bg-indigo-100", "dark:bg-slate-800");

        const nextEl = wrap.children[aniQuizSuggestionIndex];

        if (nextEl) {
            nextEl.classList.add("bg-indigo-100", "dark:bg-slate-800");
            nextEl.scrollIntoView({ block: "nearest" });
        }
    }

    if (e.key === "Escape") {
        wrap.classList.add("hidden");
        aniQuizSuggestionIndex = -1;
    }
});

aniQuizDom.answerInput.addEventListener("input", e => {
    const wrap  = aniQuizDom.suggestions;
    const q     = aniQuizNorm(e.target.value);

    aniQuizSuggestionIndex = -1;

    if (!q) {
        aniQuizFilteredNames    = [];
        aniQuizLastQuery        = "";
        aniQuizLastMatchedItems = null;
        wrap.textContent        = "";

        wrap.classList.add("hidden");
        return;
    }

    aniQuizFilteredNames = aniQuizRankMatches(q);
    aniQuizRenderSuggestions(wrap);
});