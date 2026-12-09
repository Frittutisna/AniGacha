let casinoBjState           = null;
let casinoGuestState        = null;
let casinoBusy              = false;
let casinoRlSelectedBet     = {type: "COLOR", value: "RED"};
let casinoRlLastSpin        = null;
let casinoRlWheelBuilt      = false;
let casinoRlWheelAngle      = 0;
let casinoRlBallAngle       = 0;
let casinoRlAnimRafId       = 0;
let casinoFxPair            = "USD/JPY";
let casinoFxLeverage        = 100;
let casinoFxRun             = null;
let casinoFxTimerId         = 0;
let casinoSynState          = null;
let casinoSynSelectedKey    = null;
let casinoSynGuestState     = null;

const ROULETTE_RED_NUMBERS = new Set([1, 3, 5, 7, 9, 12, 14, 16, 18, 19, 21, 23, 25, 27, 30, 32, 34, 36]);
const ROULETTE_WHEEL_ORDER = [0, 32, 15, 19, 4, 21, 2, 25, 17, 34, 6, 27, 13, 36, 11, 30, 8, 23, 10, 5, 24, 16, 33, 1, 20, 14, 31, 9, 22, 18, 29, 7, 28, 12, 35, 3, 26];

const FX_PAIR_META = {
    "USD/JPY": {decimals: 3, desc: "Macro drifts, sudden liquidity sweep wicks/reversals"},
    "AUD/JPY": {decimals: 3, desc: "Smooth risk-on momentum, abrupt risk-off drops"},
    "GBP/JPY": {decimals: 3, desc: "Extreme volatility, massive wicks against high leverage"},
    "EUR/CHF": {decimals: 5, desc: "Deceptively tight range, abruptly de-peg/surge/bleed"},
    "ZAR/JPY": {decimals: 4, desc: "Positive swap yield on Longs, bleeds value over time"},
    "TRY/JPY": {decimals: 4, desc: "Carry yield on Longs, chaotic slides, violent spikes"}
};

const DW_HOUSE_EXTRA_CARDS    = 3;
const SYNERGY_SWAP_STEP       = 5;
const CASINO_DAILY_BET_CAP    = 1000;

const CASINO_JST_DATE_FMT = new Intl.DateTimeFormat("en-CA", {
    timeZone    : "Asia/Tokyo",
    year        : "numeric",
    month       : "2-digit",
    day         : "2-digit"
});

let casinoBjLastDealerSig   = "";
let casinoBjLastPlayerSig   = "";
let casinoSynLastDealerSig  = "";
let casinoSynLastPlayerSig  = "";
let casinoSynDeckIndex      = null;

function getCasinoClientJstDate() {return CASINO_JST_DATE_FMT.format(new Date())}

function getRemainingDailyCasinoBet(gameKey) {
    if (!currentUser) return CASINO_DAILY_BET_CAP;

    const jstDate = activeDailyJstDate || getCasinoClientJstDate();
    if (!casinoDailyBet || casinoDailyBet.date !== jstDate) return CASINO_DAILY_BET_CAP;

    const used = Math.max(0, Math.floor(Number(casinoDailyBet[gameKey]) || 0));
    return Math.max(0, CASINO_DAILY_BET_CAP - used);
}

const SYNERGY_TIER_ORDER = {
    SSR : 9,
    SR  : 8,
    S   : 7,
    A   : 6,
    B   : 5,
    C   : 4,
    D   : 3,
    E   : 2,
    F   : 1
};

function syncHeaderNavButtons(currentPage) {
    const triples = {
        HOME    : ["QUIZ", "CASINO",    "TABI"],
        QUIZ    : ["HOME", "CASINO",    "TABI"],
        CASINO  : ["HOME", "QUIZ",      "TABI"],
        TABI    : ["HOME", "QUIZ",      "CASINO"]
    };

    const [firstTarget, secondTarget, thirdTarget] = triples[currentPage] || triples.HOME;

    const slots = [
        {btn: document.getElementById("page-nav-btn"),      icon: document.getElementById("page-nav-icon"),     target: firstTarget},
        {btn: document.getElementById("casino-nav-btn"),    icon: document.getElementById("casino-nav-icon"),   target: secondTarget},
        {btn: document.getElementById("tabi-nav-btn"),      icon: document.getElementById("tabi-nav-icon"),     target: thirdTarget}
    ];

    for (const {btn, icon, target} of slots) {
        if (btn) {
            btn.dataset.targetPage = target;
            btn.setAttribute("aria-label", NAV_LABELS[target]);

            btn.title = NAV_LABELS[target];
            btn.removeAttribute("data-tooltip");
        }

        if (icon) icon.innerHTML = NAV_ICONS[target];
    }
}

function evaluateBlackjackHand(cards) {
    let total   = 0;
    let aces    = 0;

    for (const slotId of cards) {
        if (!slotId) continue;
        const rank = slotId.split(":")[1];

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
}

function renderCasinoCardHTML(slotId, cleanDeck = null) {
    if (!slotId) return `
        <div class="w-24 sm:w-28 rounded-lg overflow-hidden bg-slate-800 border-2 border-slate-600 text-white flex flex-col select-none shrink-0">
            <div class="relative aspect-[3/4] w-full flex items-center justify-center bg-gradient-to-br from-slate-700 to-slate-900">
                <span class="text-2xl font-black text-slate-400">?</span>
            </div>
            <div class="p-1 text-center bg-slate-900">
                <div class="font-bold text-xs leading-tight text-slate-400">Hidden</div>
            </div>
        </div>
    `;

    const [suit, rank]  = slotId.split(":");
    const suitStyle     = getDeckSuitStyle(suit);
    const rankLabel     = `${rank} ${suitStyle.symbol}`;
    const fullRankSuit  = `${getDeckRankFullName(rank)} of ${suit}`;
    const deck          = cleanDeck || (typeof getSanitizedDeck === "function" ? getSanitizedDeck(playerDeck) : playerDeck);
    const assignedKey   = deck?.[slotId] || null;
    const char          = assignedKey ? characterMap.get(assignedKey) : null;

    if (char) {
        const r             = char.rarity;
        const safeName      = escapeHTML(char.name);
        const listPrefix    = isListCharacter(char) ? "L" : "";
        const dupCount      = inventory[char.uniqueKey] || 1;
        const dupLevel      = dupCount >= 6 ? "3" : dupCount >= 3 ? "2" : dupCount === 2 ? "1" : "";
        const isLocked      = lockedCards.has(char.uniqueKey);

        const lockBadgeHtml = `
            <span aria-hidden="true"
                class="pointer-events-none absolute top-1.5 right-1.5 w-5 h-5 flex items-center justify-center rounded ${r.badge}">
                ${isLocked
                    ? `<svg class="w-3 h-3" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5">
                        <path stroke-linecap="round" stroke-linejoin="round" d="M16.5 10.5V6.75a4.5 4.5 0 10-9 0v3.75m-.75 11.25h10.5a2.25 2.25 0 002.25-2.25v-6.75a2.25 2.25 0 00-2.25-2.25H6.75a2.25 2.25 0 00-2.25 2.25v6.75a2.25 2.25 0 002.25 2.25z"/>
                       </svg>`
                    : `<svg class="w-3 h-3" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5">
                        <path stroke-linecap="round" stroke-linejoin="round" d="M13.5 10.5V6.75a4.5 4.5 0 119 0v3.75M3.75 21.75h10.5a2.25 2.25 0 002.25-2.25v-6.75a2.25 2.25 0 00-2.25-2.25H3.75a2.25 2.25 0 00-2.25 2.25v6.75a2.25 2.25 0 002.25 2.25z"/>
                       </svg>`}
            </span>`;

        const imgHtml = char.imageUrl
            ? `<img src="${char.imageUrl}" alt="${safeName}" decoding="async"
                onerror="this.style.display='none'; this.nextElementSibling.style.display='flex';"
                class="w-full h-full object-cover object-top" />
               <div style="display:none" class="w-full h-full bg-slate-200 dark:bg-slate-800 items-center justify-center text-slate-500 dark:text-slate-400 p-2 text-center">
                   <span class="text-sm font-bold leading-[1.05]">No<br>Image</span>
               </div>`
            : `<div class="w-full h-full bg-slate-200 dark:bg-slate-800 flex items-center justify-center text-slate-500 dark:text-slate-400 p-2 text-center">
                   <span class="text-sm font-bold leading-[1.05]">No<br>Image</span>
               </div>`;

        return `
            <div title="${escapeHTML(`${fullRankSuit}\n${char.name}\n${getAnimeTitle(char)}`)}"
                class="w-24 sm:w-28 rounded-lg overflow-hidden bg-white dark:bg-slate-900 ${r.border} flex flex-col text-left shrink-0">
                <div class="${r.badge} !border-0 overflow-hidden flex flex-col w-full h-full">
                    <div class="relative aspect-[3/4] w-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
                        ${imgHtml}
                        <span class="absolute top-1.5 left-1.5 px-1.5 py-0.5 rounded text-[10px] font-bold ${suitStyle.badge}">
                            ${escapeHTML(rankLabel)}
                        </span>
                        <span class="absolute bottom-1.5 left-1.5 px-1.5 py-0.5 rounded text-[10px] font-bold ${r.badge}">
                            ${listPrefix}${r.tier}${dupLevel}
                        </span>
                        ${lockBadgeHtml}
                    </div>
                    <div class="p-1 flex-1 flex flex-col justify-center text-center">
                        <div class="font-bold text-xs leading-tight line-clamp-1">${safeName}</div>
                    </div>
                </div>
            </div>
        `;
    }

    const emptyStyle = DECK_EMPTY_CARD_STYLES[suit] || DECK_EMPTY_CARD_STYLES.Spades;

    return `
        <div class="w-24 sm:w-28 rounded-lg overflow-hidden ${emptyStyle.cardBg} ${emptyStyle.border} text-white flex flex-col text-left shrink-0">
            <div class="overflow-hidden flex flex-col w-full h-full">
                <div class="relative aspect-[3/4] w-full flex items-center justify-center select-none">
                    <span class="absolute top-1.5 left-1 px-1 py-0.5 rounded text-[10px] font-bold text-white leading-none">
                        ${escapeHTML(rankLabel)}
                    </span>
                    ${renderPlayingCardCenter(rank, suitStyle.symbol)}
                    <span class="absolute bottom-1.5 right-1 px-1 py-0.5 rounded text-[10px] font-bold text-white leading-none rotate-180">
                        ${escapeHTML(rankLabel)}
                    </span>
                </div>
                <div class="p-1 flex-1 flex flex-col justify-center text-center ${emptyStyle.footerBg} text-white">
                    <div class="font-bold text-[11px] leading-tight line-clamp-1">${escapeHTML(fullRankSuit)}</div>
                </div>
            </div>
        </div>
    `;
}

function renderBlackjackUI() {
    const dealerWrap    = document.getElementById("bj-dealer-cards");
    const playerWrap    = document.getElementById("bj-player-cards");
    const dealerScoreEl = document.getElementById("bj-dealer-score");
    const playerScoreEl = document.getElementById("bj-player-score");
    const statusBanner  = document.getElementById("bj-status-banner");
    const actionRow     = document.getElementById("bj-action-controls");
    const betControls   = document.getElementById("bj-bet-controls");
    const betInput      = document.getElementById("bj-bet-input");
    const dealBtn       = document.getElementById("bj-deal-btn");
    const hitBtn        = document.getElementById("bj-hit-btn");
    const standBtn      = document.getElementById("bj-stand-btn");
    const isGuest       = !currentUser;
    betInput.disabled   = casinoBusy || casinoBjState?.status === "ACTIVE";

    if (isGuest) {
        const clamped = Math.min(1000, Math.max(1, Math.floor(Number(betInput.value) || 10)));
        if (String(clamped) !== betInput.value) betInput.value = clamped;
    }

    if (!casinoBjState) {
        if (casinoBjLastDealerSig !== "__EMPTY__") {
            dealerWrap.innerHTML    = `<span class="text-sm text-slate-500">Place a bet and press Deal</span>`;
            casinoBjLastDealerSig   = "__EMPTY__";
        }

        if (casinoBjLastPlayerSig !== "") {
            playerWrap.innerHTML    = "";
            casinoBjLastPlayerSig   = "";
        }

        dealerScoreEl   .textContent = "0";
        playerScoreEl   .textContent = "0";

        statusBanner    .classList  .add    ("hidden");
        actionRow       .classList  .add    ("hidden");
        actionRow       .classList  .remove ("grid");
        betControls     .classList  .remove ("opacity-50", "pointer-events-none");

        const remBj = getRemainingDailyCasinoBet("BLACKJACK");
        dealBtn.disabled = casinoBusy || !databaseReady || (!isGuest && (stars < 1 || remBj < 1));

        return;
    }

    const {status, bet, payout, playerCards, dealerCards, playerScore, dealerScore} = casinoBjState;

    const isActive  = status === "ACTIVE";
    const cleanDeck = typeof getSanitizedDeck === "function" ? getSanitizedDeck(playerDeck) : playerDeck;

    const makeBjSig = (cards) => cards.map(slotId => {
        if (!slotId) return "?";

        const key = cleanDeck?.[slotId] || "";
        return `${slotId}|${key}|${key ? (inventory[key] || 1) : 0}|${key && lockedCards.has(key) ? 1 : 0}`;
    }).join(",");

    const dealerSig = makeBjSig(dealerCards);
    const playerSig = makeBjSig(playerCards);

    if (dealerSig !== casinoBjLastDealerSig) {
        dealerWrap.innerHTML    = dealerCards.map(slotId => renderCasinoCardHTML(slotId, cleanDeck)).join("");
        casinoBjLastDealerSig   = dealerSig;
    }

    if (playerSig !== casinoBjLastPlayerSig) {
        playerWrap.innerHTML    = playerCards.map(slotId => renderCasinoCardHTML(slotId, cleanDeck)).join("");
        casinoBjLastPlayerSig   = playerSig;
    }

    dealerScoreEl.textContent = isActive ? `${dealerScore}+?` : `${dealerScore}`;
    playerScoreEl.textContent = `${playerScore}`;

    actionRow.classList.toggle("hidden",    !isActive);
    actionRow.classList.toggle("grid",      isActive);

    hitBtn      .disabled = casinoBusy || !isActive;
    standBtn    .disabled = casinoBusy || !isActive;

    betControls.classList.toggle("opacity-50",          isActive);
    betControls.classList.toggle("pointer-events-none", isActive);

    const remBj = getRemainingDailyCasinoBet("BLACKJACK");
    dealBtn.disabled = casinoBusy || isActive || (!isGuest && (stars < 1 || remBj < 1));

    if (isActive) statusBanner.classList.add("hidden");
    else {
        const profit    = payout - bet;
        const winCls    = "border-emerald-500/40 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300";
        const pushCls   = "border-amber-500/40 bg-amber-500/15 text-amber-700 dark:text-amber-300";
        const lossCls   = "border-rose-500/40 bg-rose-500/15 text-rose-700 dark:text-rose-300";

        const statusMap = {
            BLACKJACK           : {text: `Blackjack: Won ★ ${profit        .toLocaleString()}`,    cls: winCls},
            WIN                 : {text: `You Win: Won ★ ${profit          .toLocaleString()}`,    cls: winCls},
            DEALER_BUST         : {text: `Dealer Busts: Won ★ ${profit     .toLocaleString()}`,    cls: winCls},
            PUSH                : {text: `Push: Won ★ 0`,                                          cls: pushCls},
            BUST                : {text: `Bust: Lost ★ ${bet               .toLocaleString()}`,    cls: lossCls},
            DEALER_BLACKJACK    : {text: `Dealer Blackjack: Lost ★ ${bet   .toLocaleString()}`,    cls: lossCls},
            LOSE                : {text: `Dealer Wins: Lost ★ ${bet        .toLocaleString()}`,    cls: lossCls}
        };

        const info                  = statusMap[status] || statusMap.LOSE;
        statusBanner.textContent    = info.text;
        statusBanner.className      = `rounded-lg border px-3 py-2 text-center text-sm font-bold ${info.cls}`;
    }
}

function handleGuestBlackjack(subAction, bet = 10) {
    const fakeBet = Math.min(1000, Math.max(1, Math.floor(Number(bet) || 10)));

    if (subAction === "DEAL") {
        const shoe = [];
        for (const s of DECK_SUITS) {for (const r of DECK_RANKS) shoe.push(`${s}:${r}`)}

        for (let i = shoe.length - 1; i > 0; i--) {
            const j = Math.floor(Math.random() * (i + 1));
            [shoe[i], shoe[j]] = [shoe[j], shoe[i]];
        }

        const playerCards = [shoe.pop(), shoe.pop()];
        const dealerCards = [shoe.pop(), shoe.pop()];
        const playerScore = evaluateBlackjackHand(playerCards);
        const dealerScore = evaluateBlackjackHand(dealerCards);

        let status = "ACTIVE";
        let payout = 0;

        if      (playerScore === 21 && dealerScore === 21)  {status = "PUSH";               payout = fakeBet}
        else if (playerScore === 21)                        {status = "BLACKJACK";          payout = Math.floor(fakeBet * 2.5)}
        else if (dealerScore === 21)                        {status = "DEALER_BLACKJACK";   payout = 0}

        casinoGuestState = status === "ACTIVE" ? {bet: fakeBet, shoe, playerCards, dealerCards} : null;

        return {
            status,
            bet         : fakeBet,
            payout,
            playerCards,
            dealerCards : status === "ACTIVE" ? [dealerCards[0], null]                  : dealerCards,
            playerScore,
            dealerScore : status === "ACTIVE" ? evaluateBlackjackHand([dealerCards[0]]) : dealerScore
        };
    }

    if (!casinoGuestState) return null;
    const activeBet = casinoGuestState.bet || fakeBet;

    if (subAction === "HIT") {
        casinoGuestState.playerCards.push(casinoGuestState.shoe.pop());
        const playerScore = evaluateBlackjackHand(casinoGuestState.playerCards);

        if (playerScore > 21) {
            const res = {
                status      : "BUST",
                bet         : activeBet,
                payout      : 0,
                playerCards : casinoGuestState.playerCards,
                dealerCards : casinoGuestState.dealerCards,
                playerScore,
                dealerScore : evaluateBlackjackHand(casinoGuestState.dealerCards)
            };

            casinoGuestState = null;
            return res;
        }

        return {
            status      : "ACTIVE",
            bet         : activeBet,
            payout      : 0,
            playerCards : casinoGuestState.playerCards,
            dealerCards : [casinoGuestState.dealerCards[0], null],
            playerScore,
            dealerScore : evaluateBlackjackHand([casinoGuestState.dealerCards[0]])
        };
    }

    if (subAction === "STAND") {
        while (evaluateBlackjackHand(casinoGuestState.dealerCards) < 17 && casinoGuestState.shoe.length > 0) casinoGuestState.dealerCards.push(casinoGuestState.shoe.pop());

        const playerScore = evaluateBlackjackHand(casinoGuestState.playerCards);
        const dealerScore = evaluateBlackjackHand(casinoGuestState.dealerCards);

        let status = "LOSE";
        let payout = 0;

        if      (dealerScore >      21)             {status = "DEALER_BUST";    payout = activeBet * 2}
        else if (playerScore >      dealerScore)    {status = "WIN";            payout = activeBet * 2}
        else if (playerScore ===    dealerScore)    {status = "PUSH";           payout = activeBet}

        const res = {
            status,
            bet         : activeBet,
            payout,
            playerCards : casinoGuestState.playerCards,
            dealerCards : casinoGuestState.dealerCards,
            playerScore,
            dealerScore
        };

        casinoGuestState = null;
        return res;
    }

    return null;
}

const casinoSleep = (ms) => new Promise(resolve => setTimeout(resolve, ms));

async function runBlackjackAction(subAction) {
    if (casinoBusy || !databaseReady) return;

    const betInput  = document.getElementById("bj-bet-input");
    const rawBet    = Math.floor(Number(betInput.value) || 1);
    const bet       = currentUser ? Math.max(1, rawBet) : Math.min(1000, Math.max(1, rawBet));

    if (subAction === "DEAL") {
        if (currentUser) {
            const remBj = getRemainingDailyCasinoBet("BLACKJACK");

            if (remBj < 1) {
                showAlertModal("Reached daily bet limit", "Blackjack");
                return;
            }

            if (bet > remBj) {
                showAlertModal(`Exceeds daily bet limit (${remBj.toLocaleString()} Stars remaining)`, "Blackjack");
                return;
            }

            if (stars < bet) {
                showAlertModal("Not enough stars", "Blackjack");
                return;
            }
        }

        betInput.value = bet;
    }

    casinoBusy = true;
    renderBlackjackUI();

    try {
        let nextGame = null;

        if (!currentUser) nextGame = handleGuestBlackjack(subAction, bet);
        else {
            const payload   = subAction === "DEAL" ? {action: "CASINO_BLACKJACK", subAction: "DEAL", bet} : {action: "CASINO_BLACKJACK", subAction};
            const res       = await sendGachaAction(payload);

            if (res?.game) nextGame = res.game;
        }

        if (nextGame && subAction === "STAND" && Array.isArray(nextGame.dealerCards) && nextGame.dealerCards.length >= 2) {for (let i = 2; i <= nextGame.dealerCards.length; i++) {
                await casinoSleep(1000);

                if (i === nextGame.dealerCards.length) break;
                const shownCards = nextGame.dealerCards.slice(0, i);

                casinoBjState = {
                    ...nextGame,
                    status      : "ACTIVE",
                    dealerCards : shownCards,
                    dealerScore : evaluateBlackjackHand(shownCards)
                };

                renderBlackjackUI();
        }}

        if (nextGame) casinoBjState = nextGame;
    } finally {
        casinoBusy = false;
        renderBlackjackUI();
    }
}

(() => {
    const select    = document.getElementById("casino-game-select");
    const wrapper   = select?.closest(".custom-select-wrapper");
    const trigger   = wrapper?.querySelector(".custom-select-trigger");

    if (!select || !trigger) return;

    let longest = "";
    for (const opt of select.options) {if (opt.text.length > longest.length) longest = opt.text}

    const sizer         = document.createElement("span");
    sizer.className     = "invisible h-0 overflow-hidden block whitespace-nowrap text-sm font-bold";
    sizer.textContent   = longest;

    trigger.appendChild         (sizer);
    trigger.classList.remove    ("flex", "items-center", "justify-between");
    trigger.classList.add       ("block");
})();

const CASINO_RULES_TEXT = {
    BLACKJACK   : "Uses your Deck Collection/basic cards for empty slots\nJokers are worth 0 and never bust\nDealer stands on ≥17s\n2-card Blackjack pays 3:2",
    SYNERGY     : `Uses your 56-card Deck Collection; empty slots are unskinned for both sides\nYou draw 7 cards; Dealer draws ${7 + DW_HOUSE_EXTRA_CARDS} from an adaptive deck\nDealer reveals its 7 lowest-rank cards and synergy\nSwap cost increases by ${SYNERGY_SWAP_STEP} per-slot; swapped cards are discarded\nScores Card Synergy + best 5-card Poker Synergy (Jokers are wilds)\nHigher net score wins 1:1; ties push`,
    ROULETTE    : "Single-zero European wheel (0-36)\nRed/Black: 18 pockets, pays 1:1\nGreen/Numbers (1-6): 1 pocket, pays 35:1",
    FX          : "Compressed 5-minute FX chart (60 5-second candles)\nBlue = Bullish, Red = Bearish\nEntry includes pair spread; swap accrues per second on notional size\nLoss-cut triggers at ≤15% equity\nTake-Profit auto-closes at 4x margin\nAdditional orders in a session must match your initial direction\nSettle anytime before 05:00 or hold until market close"
};

const DW_RANK_ORDER         = Object.fromEntries(DECK_RANKS.map((r, i) => [r, 14 - i]));
const DW_SUIT_ORDER         = {Clubs: 0, Diamonds: 1, Hearts: 2, Spades: 3};
const DW_RANK_NUM           = {"2": 2, "3": 3, "4": 4, "5": 5, "6": 6, "7": 7, "8": 8, "9": 9, "10": 10, J: 11, Q: 12, K: 13, A: 14};
const DW_ROYAL_MASK         = (1 << 10) | (1 << 11) | (1 << 12) | (1 << 13) | (1 << 14);

const DW_POKER_HAND_META = {
    FIVE_OF_A_KIND  : {pts: 500,    label: "Five of a Kind"},
    ROYAL_FLUSH     : {pts: 400,    label: "Royal Flush"},
    STRAIGHT_FLUSH  : {pts: 250,    label: "Straight Flush"},
    FOUR_OF_A_KIND  : {pts: 200,    label: "Four of a Kind"},
    FULL_HOUSE      : {pts: 125,    label: "Full House"},
    FLUSH           : {pts: 100,    label: "Flush"},
    STRAIGHT        : {pts: 75,     label: "Straight"},
    THREE_OF_A_KIND : {pts: 50,     label: "Three of a Kind"},
    TWO_PAIR        : {pts: 30,     label: "Two Pair"},
    ONE_PAIR        : {pts: 15,     label: "One Pair"},
    HIGH_CARD       : {pts: 0,      label: "High Card"}
};

const DW_STRAIGHT_WINDOW_MASKS = [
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

function dwPopcnt(x) {
    let c = 0;

    while (x) {
        x &= x - 1;
        c++;
    }

    return c;
}

function shuffleArrayCopy(arr) {
    const copy = [...arr];

    for (let i = copy.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [copy[i], copy[j]] = [copy[j], copy[i]];
    }

    return copy;
}

function sortDeckWarSlots(slots = []) {
    return [...slots].sort((a, b) => {
        const [sa, ra]  = a.split(":");
        const [sb, rb]  = b.split(":");
        const diff      = (DW_RANK_ORDER[rb] || 0) - (DW_RANK_ORDER[ra] || 0);

        return diff !== 0 ? diff : (DW_SUIT_ORDER[sb] || 0) - (DW_SUIT_ORDER[sa] || 0);
    });
}

const DW_SUIT_IDX = {Spades: 0, Hearts: 1, Diamonds: 2, Clubs: 3};

function evaluateDeckWarPokerHand(slotIds = []) {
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

    for (let s = 0; s < 4; s++)                                             if (dwPopcnt(suitRanks[s] & DW_ROYAL_MASK)  + jokers >= 5) return "ROYAL_FLUSH";
    for (let s = 0; s < 4; s++) for (const wm of DW_STRAIGHT_WINDOW_MASKS)  if (dwPopcnt(suitRanks[s] & wm)             + jokers >= 5) return "STRAIGHT_FLUSH";

    if (maxRankCount + jokers >= 4) return "FOUR_OF_A_KIND";

    for (let r1 = 2; r1 <= 14; r1++) {
        const n1 = Math.max(0, 3 - rankCounts[r1]);
    
        if  (n1 > jokers)                                                                                   continue;
        for (let r2 = 2; r2 <= 14; r2++) if (r1 !== r2 && n1 + Math.max(0, 2 - rankCounts[r2]) <= jokers)   return "FULL_HOUSE";
    }

    for (let s = 0; s < 4; s++)                 if (suitCounts[s]               + jokers >= 5) return "FLUSH";
    for (const wm of DW_STRAIGHT_WINDOW_MASKS)  if (dwPopcnt(allRanksMask & wm) + jokers >= 5) return "STRAIGHT";

    if (maxRankCount + jokers >= 3) return "THREE_OF_A_KIND";

    for (let r1 = 2; r1 <= 14; r1++) {
        const n1 = Math.max(0, 2 - rankCounts[r1]);

        if  (n1 > jokers)                                                                           continue;
        for (let r2 = r1 + 1; r2 <= 14; r2++) if (n1 + Math.max(0, 2 - rankCounts[r2]) <= jokers)   return "TWO_PAIR";
    }

    if (maxRankCount + jokers >= 2) return "ONE_PAIR";
    return "HIGH_CARD";
}

function computeDeckWarCardSynergy(entries = [], maxSlots = 7, powerScale = 0.5) {
    const filledEntries = (entries || []).filter(e => e?.key && characterMap?.has(e.key));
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
        const c         = characterMap.get(entry.key);
        const tierPts   = SYNERGY_RARITY_POINTS?.[c.rarity?.tier] || 1;
        const level     = Math.max(0, Math.min(3, Number(entry.level) || 0));

        powerPts += Math.round((tierPts + level * 4) * powerScale);

        if (c.rootAnimeId)  franchiseCounts .set(c.rootAnimeId, (franchiseCounts    .get(c.rootAnimeId) || 0) + 1);
        if (c.source)       sourceCounts    .set(c.source,      (sourceCounts       .get(c.source)      || 0) + 1);

        const era = getCharacterEraKey(c);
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
}

function evaluateDeckWarHand(entries = [], maxSlots = 7) {
    const slotIds   = (entries || []).map(e => e.slotId);
    const cardSyn   = computeDeckWarCardSynergy(entries, maxSlots, 0.5);
    const pokerKey  = evaluateDeckWarPokerHand(slotIds);
    const pokerMeta = DW_POKER_HAND_META[pokerKey] || DW_POKER_HAND_META.HIGH_CARD;

    return {
        score       : cardSyn + pokerMeta.pts,
        cardSynergy : cardSyn,
        pokerKey,
        pokerLabel  : pokerMeta.label,
        pokerPts    : pokerMeta.pts
    };
}

function renderSynergyCardHTML(entry, {selectable = false, selected = false, hidden = false, isDealer = false} = {}) {
    if (hidden || !entry || !entry.slotId) return `
        <div class="w-full rounded-lg overflow-hidden bg-slate-800 border-2 border-slate-600 text-white flex flex-col select-none">
            <div class="relative aspect-[3/4] w-full flex items-center justify-center bg-gradient-to-br from-slate-700 to-slate-900">
                <span class="text-xl font-black text-slate-400">?</span>
            </div>
            <div class="p-1 text-center bg-slate-900">
                <div class="font-bold text-[11px] leading-tight text-slate-400">Hidden</div>
            </div>
        </div>
    `;

    const [suit, rank]  = entry.slotId.split(":");
    const suitStyle     = getDeckSuitStyle(suit);
    const rankLabel     = `${rank} ${suitStyle.symbol}`;
    const fullRankSuit  = `${getDeckRankFullName(rank)} of ${suit}`;
    const ringCls       = selected ? "ring-2 ring-indigo-500 -translate-y-0.5" : "";
    const cursorCls     = selectable ? "cursor-pointer hover:-translate-y-0.5 transition" : "";
    const tag           = selectable ? "button" : "div";
    const typeAttr      = selectable ? 'type="button"' : "";
    const slotAttr      = selectable ? `data-syn-hand-slot="${escapeHTML(entry.slotId)}"` : "";
    const char          = entry.key ? characterMap?.get(entry.key) : null;

    if (!char) {
        const emptyStyle = DECK_EMPTY_CARD_STYLES[suit] || DECK_EMPTY_CARD_STYLES.Spades;

        return `
            <${tag} ${typeAttr} ${slotAttr}
                title="${escapeHTML(`${fullRankSuit}\nUnskinned Card (0 Card Synergy)`)}"
                class="w-full rounded-lg overflow-hidden ${emptyStyle.cardBg} ${emptyStyle.border} ${ringCls} ${cursorCls} text-white flex flex-col text-left">
                <div class="overflow-hidden flex flex-col w-full h-full">
                    <div class="relative aspect-[3/4] w-full flex items-center justify-center select-none">
                        <span class="absolute top-1 left-1 px-1 py-0.5 rounded text-[10px] font-bold text-white leading-none">
                            ${escapeHTML(rankLabel)}
                        </span>
                        ${renderPlayingCardCenter(rank, suitStyle.symbol)}
                        <span class="absolute bottom-1 right-1 px-1 py-0.5 rounded text-[10px] font-bold text-white leading-none rotate-180">
                            ${escapeHTML(rankLabel)}
                        </span>
                    </div>
                    <div class="p-1 flex-1 flex flex-col justify-center text-center ${emptyStyle.footerBg} text-white">
                        <div class="font-bold text-[11px] leading-tight line-clamp-1">${escapeHTML(fullRankSuit)}</div>
                    </div>
                </div>
            </${tag}>
        `;
    }

    const r             = char.rarity;
    const safeName      = escapeHTML(char.name);
    const listPrefix    = !isDealer && isListCharacter(char) ? "L" : "";
    const lvlNum        = isDealer ? (Number(entry.level) || 0) : getCharacterLevel(inventory?.[char.uniqueKey] || 1);
    const dupLevel      = lvlNum > 0 ? String(lvlNum) : "";
    const isLocked      = lockedCards?.has(char.uniqueKey);

    const lockBadgeHtml = isDealer ? "" : `
        <span aria-hidden="true"
            class="pointer-events-none absolute top-1 right-1 w-4 h-4 sm:w-5 sm:h-5 flex items-center justify-center rounded ${r.badge}">
            ${isLocked
                ? `<svg class="w-2.5 h-2.5 sm:w-3 sm:h-3" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5">
                    <path stroke-linecap="round" stroke-linejoin="round" d="M16.5 10.5V6.75a4.5 4.5 0 10-9 0v3.75m-.75 11.25h10.5a2.25 2.25 0 002.25-2.25v-6.75a2.25 2.25 0 00-2.25-2.25H6.75a2.25 2.25 0 00-2.25 2.25v6.75a2.25 2.25 0 002.25 2.25z"/>
                   </svg>`
                : `<svg class="w-2.5 h-2.5 sm:w-3 sm:h-3" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5">
                    <path stroke-linecap="round" stroke-linejoin="round" d="M13.5 10.5V6.75a4.5 4.5 0 119 0v3.75M3.75 21.75h10.5a2.25 2.25 0 002.25-2.25v-6.75a2.25 2.25 0 00-2.25-2.25H3.75a2.25 2.25 0 00-2.25 2.25v6.75a2.25 2.25 0 002.25 2.25z"/>
                   </svg>`}
        </span>`;

    const imgHtml = char.imageUrl
        ? `<img src="${char.imageUrl}" alt="${safeName}" decoding="async"
            onerror="this.style.display='none'; this.nextElementSibling.style.display='flex';"
            class="w-full h-full object-cover object-top" />
           <div style="display:none" class="w-full h-full bg-slate-200 dark:bg-slate-800 items-center justify-center text-slate-500 dark:text-slate-400 p-1 text-center">
               <span class="text-xs font-bold leading-[1.05]">No<br>Image</span>
           </div>`
        : `<div class="w-full h-full bg-slate-200 dark:bg-slate-800 flex items-center justify-center text-slate-500 dark:text-slate-400 p-1 text-center">
               <span class="text-xs font-bold leading-[1.05]">No<br>Image</span>
           </div>`;

    return `
        <${tag} ${typeAttr} ${slotAttr}
            title="${escapeHTML(`${fullRankSuit}\n${char.name}\n${getAnimeTitle(char)}`)}"
            class="w-full rounded-lg overflow-hidden bg-white dark:bg-slate-900 ${r.border} ${ringCls} ${cursorCls} flex flex-col text-left">
            <div class="${r.badge} !border-0 overflow-hidden flex flex-col w-full h-full">
                <div class="relative aspect-[3/4] w-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
                    ${imgHtml}
                    <span class="absolute top-1 left-1 px-1 py-0.5 rounded text-[10px] font-bold ${suitStyle.badge}">
                        ${escapeHTML(rankLabel)}
                    </span>
                    ${lockBadgeHtml}
                    <span class="absolute bottom-1 left-1 px-1 py-0.5 rounded text-[10px] font-bold ${r.badge}">
                        ${listPrefix}${r.tier}${dupLevel}
                    </span>
                </div>
                <div class="p-1 flex-1 flex flex-col justify-center text-center">
                    <div class="font-bold text-[11px] leading-tight line-clamp-1">${safeName}</div>
                </div>
            </div>
        </${tag}>
    `;
}

function renderSynergyUI() {
    const dealerWrap    = document.getElementById("syn-dealer-cards");
    const playerWrap    = document.getElementById("syn-player-cards");
    const dealerScoreEl = document.getElementById("syn-dealer-score");
    const synScoreEl    = document.getElementById("syn-player-synergy");
    const swapCostEl    = document.getElementById("syn-swap-cost-total");
    const netScoreEl    = document.getElementById("syn-player-net");
    const statusBanner  = document.getElementById("syn-status-banner");
    const actionRow     = document.getElementById("syn-action-controls");
    const betControls   = document.getElementById("syn-bet-controls");
    const betInput      = document.getElementById("syn-bet-input");
    const startBtn      = document.getElementById("syn-start-btn");
    const swapBtn       = document.getElementById("syn-swap-btn");
    const finishBtn     = document.getElementById("syn-finish-btn");

    if (!dealerWrap || !playerWrap || !betInput || !startBtn) return;

    const isGuest       = !currentUser;
    const isActive      = casinoSynState?.status === "ACTIVE";
    betInput.disabled   = casinoBusy || isActive;

    if (isGuest) {
        const clamped = Math.min(1000, Math.max(1, Math.floor(Number(betInput.value) || 10)));
        if (String(clamped) !== betInput.value) betInput.value = clamped;
    }

    if (!casinoSynState) {
        dealerWrap.className = "flex flex-wrap justify-center gap-2 min-h-[8.5rem] items-center";
        playerWrap.className = "flex flex-wrap justify-center gap-2 min-h-[8.5rem] items-center";

        if (casinoSynLastDealerSig !== "__EMPTY__") {
            dealerWrap.innerHTML    = `<span class="text-sm text-slate-500">Place a bet and press Deal</span>`;
            casinoSynLastDealerSig  = "__EMPTY__";
        }

        if (casinoSynLastPlayerSig !== "") {
            playerWrap.innerHTML    = "";
            casinoSynLastPlayerSig  = "";
        }

        dealerScoreEl   .textContent = "0";
        synScoreEl      .textContent = "0";
        swapCostEl      .textContent = "0";
        netScoreEl      .textContent = "0";

        statusBanner?.  classList.add       ("hidden");
        actionRow?.     classList.add       ("hidden");
        actionRow?.     classList.remove    ("grid");
        betControls?.   classList.remove    ("opacity-50", "pointer-events-none");

        const remSyn        = getRemainingDailyCasinoBet("SYNERGY");
        startBtn.disabled   = casinoBusy || !databaseReady || (!isGuest && (stars < 1 || remSyn < 1));

        return;
    }

    const {
        status, bet, payout,
        playerHand              = [],
        dealerVisibleHand       = [],
        dealerHand              = [],
        dealerHiddenCount       = DW_HOUSE_EXTRA_CARDS,
        dealerVisibleSynergy    = null,
        dealerVisiblePoker      = "",
        revealedDealerIndices   = null,
        revealing               = false,
        playerSynergy           = 0,
        playerPoker             = "",
        slotSwapCounts          = [],
        totalSwapCost           = 0,
        playerNetSynergy        = 0,
        remainingShoe           = 49,
        dealerSynergy           = null,
        dealerPoker             = ""
    } = casinoSynState;

    dealerWrap.className = "flex flex-col gap-1.5 min-h-[8.5rem]";
    playerWrap.className = "grid grid-cols-4 sm:grid-cols-7 gap-1.5 min-h-[8.5rem] items-center";

    const canSwapPool = remainingShoe > 0;
    if (isActive && casinoSynSelectedKey && !playerHand.some(c => c.slotId === casinoSynSelectedKey)) casinoSynSelectedKey = null;

    const selectedIdx   = isActive && casinoSynSelectedKey ? playerHand.findIndex(c => c.slotId === casinoSynSelectedKey) : -1;
    const nextSwapCost  = selectedIdx !== -1 ? ((slotSwapCounts[selectedIdx] || 0) + 1) * SYNERGY_SWAP_STEP : SYNERGY_SWAP_STEP;

    if (isActive) {
        const dealerSig = `A|${dealerHiddenCount}|${dealerVisibleHand.map(c => `${c.slotId}:${c.key || ""}:${c.level || 0}`).join(",")}`;

        if (dealerSig !== casinoSynLastDealerSig) {
            const extraRowHtml      = dealerHiddenCount > 0 ? `<div class="dw-extra-row">${Array.from({length: Math.max(0, dealerHiddenCount)}, () => renderSynergyCardHTML(null, {hidden: true, isDealer: true})).join("")}</div>` : "";
            const baseRowHtml       = `<div class="grid grid-cols-4 sm:grid-cols-7 gap-1.5 items-center">${dealerVisibleHand.map(c => renderSynergyCardHTML(c, {isDealer: true})).join("")}</div>`;
            dealerWrap.innerHTML    = extraRowHtml + baseRowHtml;
            casinoSynLastDealerSig  = dealerSig;
        }

        dealerScoreEl.textContent = dealerVisibleSynergy != null ? `${dealerVisibleSynergy.toLocaleString()}+?${dealerVisiblePoker ? ` (${dealerVisiblePoker})` : ""}` : "?";
    } else {
        const revealedSet   = Array.isArray(revealedDealerIndices) ? new Set(revealedDealerIndices) : new Set(dealerHand.map((_, idx) => idx));
        const extraCount    = Math.max(0, dealerHand.length - 7);
        const dealerSig     = `F|${dealerHand.map((c, idx) => revealedSet.has(idx) ? `${c.slotId}:${c.key || ""}:${c.level || 0}` : "?").join(",")}`;

        if (dealerSig !== casinoSynLastDealerSig) {
            const renderIdxCard = (c, idx) => renderSynergyCardHTML(revealedSet.has(idx) ? c : null, {
                hidden      : !revealedSet.has(idx),
                isDealer    : true
            });

            const extraRowHtml      = extraCount > 0 ? `<div class="dw-extra-row">${dealerHand.slice(0, extraCount).map((c, idx) => renderIdxCard(c, idx)).join("")}</div>` : "";
            const baseRowHtml       = `<div class="grid grid-cols-4 sm:grid-cols-7 gap-1.5 items-center">${dealerHand.slice(extraCount).map((c, i) => renderIdxCard(c, extraCount + i)).join("")}</div>`;
            dealerWrap.innerHTML    = extraRowHtml + baseRowHtml;
            casinoSynLastDealerSig  = dealerSig;
        }

        if (revealing || revealedSet.size < dealerHand.length) {
            const revealedEntries   = dealerHand.filter((_, idx) => revealedSet.has(idx));
            const partialEval       = evaluateDeckWarHand(revealedEntries, revealedEntries.length);

            dealerScoreEl       .textContent = `${partialEval.score.toLocaleString()}+? (${partialEval.pokerLabel})`;
        } else dealerScoreEl    .textContent = `${Number(dealerSynergy || 0).toLocaleString()}${dealerPoker ? ` (${dealerPoker})` : ""}`;
    }

    const canSelectPlayer   = isActive && !casinoBusy;
    const playerSig         = `${canSelectPlayer ? 1 : 0}|${playerHand.map(c => `${c.slotId}:${c.key || ""}:${c.key ? (inventory?.[c.key] || 1) : 0}:${c.key && lockedCards?.has(c.key) ? 1 : 0}`).join(",")}`;

    if (playerSig !== casinoSynLastPlayerSig) {
        playerWrap.innerHTML = playerHand.map(c => renderSynergyCardHTML(c, {
            selectable  : canSelectPlayer,
            selected    : isActive && casinoSynSelectedKey === c.slotId,
            isDealer    : false
        })).join("");

        casinoSynLastPlayerSig = playerSig;
    } else if (canSelectPlayer) {
        playerWrap.querySelectorAll("[data-syn-hand-slot]").forEach(btn => {
            const sel = isActive && casinoSynSelectedKey === btn.getAttribute("data-syn-hand-slot");

            btn.classList.toggle("ring-2",              sel);
            btn.classList.toggle("ring-indigo-500",     sel);
            btn.classList.toggle("-translate-y-0.5",    sel);
        });
    }

    synScoreEl.textContent = `${playerSynergy.toLocaleString()}${playerPoker ? ` (${playerPoker})` : ""}`;
    swapCostEl.textContent = `${totalSwapCost.toLocaleString()}`;
    netScoreEl.textContent = `${playerNetSynergy.toLocaleString()}`;

    actionRow?.classList.toggle("hidden",   !isActive);
    actionRow?.classList.toggle("grid",     isActive);

    if (swapBtn) {
        swapBtn.textContent = selectedIdx !== -1 ? `Swap: ${nextSwapCost}` : "Swap";
        swapBtn.disabled    = casinoBusy || !isActive || selectedIdx === -1 || !canSwapPool;
    }

    if (finishBtn) finishBtn.disabled = casinoBusy || !isActive;

    betControls?.classList.toggle("opacity-50",             isActive);
    betControls?.classList.toggle("pointer-events-none",    isActive);

    const remSyn        = getRemainingDailyCasinoBet("SYNERGY");
    startBtn.disabled   = casinoBusy || isActive || (!isGuest && (stars < 1 || remSyn < 1));

    if (isActive || revealing) statusBanner?.classList.add("hidden");
    else if (statusBanner) {
        const profit    = payout - bet;
        const winCls    = "border-emerald-500/40 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300";
        const pushCls   = "border-amber-500/40 bg-amber-500/15 text-amber-700 dark:text-amber-300";
        const lossCls   = "border-rose-500/40 bg-rose-500/15 text-rose-700 dark:text-rose-300";
        let text        = `Dealer Wins ${Number(dealerSynergy).toLocaleString()}-${playerNetSynergy.toLocaleString()}: Lost ★ ${bet.toLocaleString()}`;
        let cls         = lossCls;

        if (status === "WIN") {
            text    = `You Win ${playerNetSynergy.toLocaleString()}-${Number(dealerSynergy).toLocaleString()}: Won ★ ${profit.toLocaleString()}`;
            cls     = winCls;
        } else if (status === "PUSH") {
            text    = `Push ${playerNetSynergy.toLocaleString()}-${Number(dealerSynergy).toLocaleString()}: Won ★ 0`;
            cls     = pushCls;
        }

        statusBanner.textContent    = text;
        statusBanner.className      = `rounded-lg border px-3 py-2 text-center text-sm font-bold ${cls}`;
    }
}

function getGuestDeckWarIndex() {
    const pool = characterPool || [];
    if (casinoSynDeckIndex && casinoSynDeckIndex.poolRef === pool && casinoSynDeckIndex.poolLen === pool.length) return casinoSynDeckIndex;

    const allSlots  = [];
    const bySlot    = new Map();

    for (const s of DECK_SUITS) {
        for (const r of DECK_RANKS) {
            const slotId = `${s}:${r}`;

            allSlots.push   (slotId);
            bySlot.set      (slotId, []);
        }
    }

    const studioFreq    = new Map();
    const eraFreq       = new Map();

    for (const c of pool) {
        const slotId = `${c.deckSuit || "Spades"}:${c.deckRank || "2"}`;

        if  (bySlot.has(slotId))            bySlot      .get(slotId).push(c);
        for (const s of c.studios || [])    studioFreq  .set(s, (studioFreq.get(s) || 0) + 1);

        const era = getCharacterEraKey(c);
        if (era) eraFreq.set(era, (eraFreq.get(era) || 0) + 1);
    }

    const topStudios    = Array.from(studioFreq .entries()).sort((a, b) => b[1] - a[1]).slice(0, 5).map(e => e[0]);
    const topEras       = Array.from(eraFreq    .entries()).sort((a, b) => b[1] - a[1]).slice(0, 3).map(e => e[0]);

    casinoSynDeckIndex = {poolRef: pool, poolLen: pool.length, allSlots, bySlot, topStudios, topEras};
    return casinoSynDeckIndex;
}

function buildGuestAdaptiveHouseDeck(cleanPlayerDeck, playerLevels) {
    const {allSlots, bySlot, topStudios, topEras} = getGuestDeckWarIndex();

    const playerDeckEntries = allSlots.map(slotId => ({
        slotId,
        key     : cleanPlayerDeck   [slotId] || null,
        level   : playerLevels      [slotId] || 0
    }));

    const playerTotalSyn    = computeDeckWarCardSynergy(playerDeckEntries, 56, 1.0);
    const norm              = Math.max(0, Math.min(1, (playerTotalSyn - 5200) / 19500));
    const pCurate           = norm;
    const targetStudio      = topStudios    [Math.floor(Math.random() * Math.max(1, topStudios  .length))] || null;
    const targetEra         = topEras       [Math.floor(Math.random() * Math.max(1, topEras     .length))] || null;
    const houseDeck         = {};

    for (const slotId of allSlots) {
        if (!cleanPlayerDeck[slotId]) continue;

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
            let val = (SYNERGY_RARITY_POINTS?.[c.rarity?.tier] || 1) * (0.4 + norm * 0.6);

            if (targetStudio    && c.studios?.has(targetStudio))        val += 55;
            if (targetEra       && getCharacterEraKey(c) === targetEra) val += 20;

            if (val > bestVal) {
                bestVal = val;
                best    = c;
            }
        }

        houseDeck[slotId] = best.uniqueKey;
    }

    return {allSlots, houseDeck};
}

function handleGuestSynergy(subAction, bet = 10) {
    const fakeBet = Math.min(1000, Math.max(1, Math.floor(Number(bet) || 10)));

    if (subAction === "START") {
        const cleanDeck     = typeof getSanitizedDeck === "function" ? getSanitizedDeck(playerDeck) : (playerDeck || {});
        const playerLevels  = {};

        for (const s of DECK_SUITS) {
            for (const r of DECK_RANKS) {
                const slotId            = `${s}:${r}`;
                const key               = cleanDeck[slotId];
                playerLevels[slotId]    = key ? getCharacterLevel(inventory?.[key] || 1) : 0;
            }
        }

        const {allSlots, houseDeck} = buildGuestAdaptiveHouseDeck(cleanDeck, playerLevels);

        const pShoe         = shuffleArrayCopy(allSlots);
        const playerSlots   = sortDeckWarSlots(pShoe.slice(0, 7));
        const playerShoe    = pShoe.slice(7);
        const hShoe         = shuffleArrayCopy(allSlots);
        const dealerSlots   = sortDeckWarSlots(hShoe.slice(0, 7 + DW_HOUSE_EXTRA_CARDS));

        const playerHand = playerSlots.map(slotId => ({
            slotId,
            key     : cleanDeck     [slotId] || null,
            level   : playerLevels  [slotId] || 0
        }));

        const dealerHand    = dealerSlots.map(slotId => ({
            slotId,
            key     : houseDeck     [slotId] || null,
            level   : playerLevels  [slotId] || 0
        }));

        const slotSwapCounts    = Array(7).fill(0);
        const hiddenCount       = Math.max             (0,              dealerHand.length - 7);
        const playerEval        = evaluateDeckWarHand  (playerHand,     7);
        const dealerVisHand     = dealerHand.slice     (hiddenCount);
        const dealerVisEval     = evaluateDeckWarHand  (dealerVisHand,  7);

        casinoSynGuestState = {
            bet                     : fakeBet,
            playerDeck              : cleanDeck,
            playerLevels, playerHand, playerShoe, dealerHand, slotSwapCounts,
            totalSwapCost           : 0,
            dealerVisHand,
            dealerVisibleSynergy    : dealerVisEval.score,
            dealerVisiblePoker      : dealerVisEval.pokerLabel
        };

        casinoSynSelectedKey = null;

        return {
            status                  : "ACTIVE",
            bet                     : fakeBet,
            payout                  : 0,
            playerHand,
            dealerVisibleHand       : dealerVisHand,
            dealerHiddenCount       : hiddenCount,
            dealerVisibleSynergy    : dealerVisEval .score,
            dealerVisiblePoker      : dealerVisEval .pokerLabel,
            playerSynergy           : playerEval    .score,
            playerPoker             : playerEval    .pokerLabel,
            slotSwapCounts          : [...slotSwapCounts],
            totalSwapCost           : 0,
            playerNetSynergy        : playerEval    .score,
            remainingShoe           : playerShoe    .length,
            dealerSynergy           : null,
            dealerPoker             : null
        };
    }

    if (!casinoSynGuestState) return null;
    const activeBet = casinoSynGuestState.bet || fakeBet;

    if (subAction === "SWAP") {
        const idx = casinoSynGuestState.playerHand.findIndex(c => c.slotId === casinoSynSelectedKey);
        if (idx === -1 || !casinoSynGuestState.playerShoe.length) return null;

        const nextSlotId = casinoSynGuestState.playerShoe.shift();

        const nextEntry = {
            slotId  : nextSlotId,
            key     : casinoSynGuestState.playerDeck?.      [nextSlotId] || null,
            level   : casinoSynGuestState.playerLevels?.    [nextSlotId] || 0
        };

        const slotSwaps = casinoSynGuestState.slotSwapCounts[idx] || 0;
        const cost      = (slotSwaps + 1) * SYNERGY_SWAP_STEP;

        casinoSynGuestState.playerHand      [idx]   =   nextEntry;
        casinoSynGuestState.slotSwapCounts  [idx]   =   slotSwaps + 1;
        casinoSynGuestState.totalSwapCost           +=  cost;
        casinoSynSelectedKey                        =   nextSlotId;

        const hiddenCount   = Math.max(0, casinoSynGuestState.dealerHand.length - 7);
        const playerEval    = evaluateDeckWarHand(casinoSynGuestState.playerHand, 7);
        const dealerVisHand = casinoSynGuestState.dealerVisHand || casinoSynGuestState.dealerHand.slice(hiddenCount);
        const dealerVisEval = typeof casinoSynGuestState.dealerVisibleSynergy === "number" ? {score: casinoSynGuestState.dealerVisibleSynergy, pokerLabel: casinoSynGuestState.dealerVisiblePoker || ""} : evaluateDeckWarHand(dealerVisHand, 7);

        return {
            status                  : "ACTIVE",
            bet                     : activeBet,
            payout                  : 0,
            playerHand              : [...casinoSynGuestState.playerHand],
            swappedInSlot           : nextSlotId,
            dealerVisibleHand       : dealerVisHand,
            dealerHiddenCount       : hiddenCount,
            dealerVisibleSynergy    : dealerVisEval         .score,
            dealerVisiblePoker      : dealerVisEval         .pokerLabel,
            playerSynergy           : playerEval            .score,
            playerPoker             : playerEval            .pokerLabel,
            slotSwapCounts          : [...casinoSynGuestState.slotSwapCounts],
            totalSwapCost           : casinoSynGuestState   .totalSwapCost,
            playerNetSynergy        : playerEval            .score - casinoSynGuestState.totalSwapCost,
            remainingShoe           : casinoSynGuestState   .playerShoe.length,
            dealerSynergy           : null,
            dealerPoker             : null
        };
    }

    if (subAction === "FINISH") {
        const playerEval        = evaluateDeckWarHand(casinoSynGuestState.playerHand, 7);
        const playerNetSynergy  = playerEval.score - casinoSynGuestState.totalSwapCost;
        const dealerEval        = evaluateDeckWarHand(casinoSynGuestState.dealerHand, casinoSynGuestState.dealerHand.length);
        const dealerSynergy     = dealerEval.score;

        let status = "LOSE";
        let payout = 0;

        if (playerNetSynergy > dealerSynergy) {
            status = "WIN";
            payout = activeBet * 2;
        } else if (playerNetSynergy === dealerSynergy) {
            status = "PUSH";
            payout = activeBet;
        }

        const res = {
            status,
            bet                 : activeBet,
            payout,
            playerHand          : [...casinoSynGuestState.playerHand],
            dealerHand          : [...casinoSynGuestState.dealerHand],
            dealerHiddenCount   : 0,
            playerSynergy       : playerEval            .score,
            playerPoker         : playerEval            .pokerLabel,
            totalSwapCost       : casinoSynGuestState   .totalSwapCost,
            playerNetSynergy,
            dealerSynergy,
            dealerPoker         : dealerEval            .pokerLabel
        };

        casinoSynGuestState     = null;
        casinoSynSelectedKey    = null;

        return res;
    }

    return null;
}

async function runSynergyAction(subAction) {
    if (casinoBusy || !databaseReady) return;

    const betInput  = document.getElementById("syn-bet-input");
    const rawBet    = Math.floor(Number(betInput?.value) || 1);
    const bet       = currentUser ? Math.max(1, rawBet) : Math.min(1000, Math.max(1, rawBet));

    if (subAction === "START") {
        if (currentUser) {
            const remSyn = getRemainingDailyCasinoBet("SYNERGY");

            if (remSyn < 1) {
                showAlertModal("Reached daily bet limit", "Deck War");
                return;
            }

            if (bet > remSyn) {
                showAlertModal(`Exceeds daily bet limit (${remSyn.toLocaleString()} Stars remaining)`, "Deck War");
                return;
            }

            if (stars < bet) {
                showAlertModal("Not enough stars", "Deck War");
                return;
            }
        }

        if (betInput) betInput.value = bet;
    }

    casinoBusy = true;
    renderSynergyUI();

    try {
        let nextGame = null;

        if (!currentUser) nextGame = handleGuestSynergy(subAction, bet);
        else {
            const payload = subAction === "START"
                ? {action: "CASINO_SYNERGY", subAction: "START", bet}
                : subAction === "SWAP"
                    ? {action: "CASINO_SYNERGY", subAction: "SWAP", removeSlot: casinoSynSelectedKey}
                    : {action: "CASINO_SYNERGY", subAction: "FINISH"};

            const res = await sendGachaAction(payload);
            if (res?.game) nextGame = res.game;
        }

        if (nextGame) {
            if (subAction === "SWAP" && nextGame.swappedInSlot) casinoSynSelectedKey = nextGame.swappedInSlot;

            if (subAction === "FINISH" && Array.isArray(nextGame.dealerHand) && nextGame.dealerHand.length > 7) {
                const totalCards    = nextGame.dealerHand.length;
                const hiddenCount   = totalCards - 7;
                const revealed      = new Set();

                for (let i = hiddenCount; i < totalCards; i++) revealed.add(i);

                casinoSynState = {
                    ...nextGame,
                    status                  : "REVEALING",
                    revealing               : true,
                    revealedDealerIndices   : Array.from(revealed)
                };

                renderSynergyUI();

                for (let idx = hiddenCount - 1; idx >= 0; idx--) {
                    await casinoSleep(1000);
                    revealed.add(idx);

                    casinoSynState = {
                        ...nextGame,
                        status                  : "REVEALING",
                        revealing               : idx > 0,
                        revealedDealerIndices   : Array.from(revealed)
                    };

                    renderSynergyUI();
                }

                casinoSynState = {
                    ...nextGame,
                    revealing               : false,
                    revealedDealerIndices   : Array.from({length: totalCards}, (_, i) => i)
                };
            } else casinoSynState = nextGame;
        }
    } finally {
        casinoBusy = false;
        renderSynergyUI();
    }
}

function ensureRouletteWheelBuilt() {
    if (casinoRlWheelBuilt) return;

    const svg = document.getElementById("rl-wheel-svg");
    if (!svg) return;

    const sliceDeg  = 360 / ROULETTE_WHEEL_ORDER.length;
    const outerR    = 99;
    const innerR    = 48;
    const labelR    = 91;
    const parts     = [];

    ROULETTE_WHEEL_ORDER.forEach((num, idx) => {
        const startDeg  = idx * sliceDeg - sliceDeg / 2 - 90;
        const endDeg    = startDeg + sliceDeg;
        const startRad  = (startDeg * Math.PI) / 180;
        const endRad    = (endDeg   * Math.PI) / 180;

        const x1 = (outerR * Math.cos(startRad)).toFixed(3);
        const y1 = (outerR * Math.sin(startRad)).toFixed(3);
        const x2 = (outerR * Math.cos(endRad))  .toFixed(3);
        const y2 = (outerR * Math.sin(endRad))  .toFixed(3);
        const x3 = (innerR * Math.cos(endRad))  .toFixed(3);
        const y3 = (innerR * Math.sin(endRad))  .toFixed(3);
        const x4 = (innerR * Math.cos(startRad)).toFixed(3);
        const y4 = (innerR * Math.sin(startRad)).toFixed(3);

        const fill      = num === 0 ? "#059669" : (ROULETTE_RED_NUMBERS.has(num) ? "#e11d48" : "#0f172a");
        const midDeg    = idx * sliceDeg;
        const midRad    = ((midDeg - 90) * Math.PI) / 180;
        const lx        = (labelR * Math.cos(midRad)).toFixed(3);
        const ly        = (labelR * Math.sin(midRad)).toFixed(3);

        parts.push(
            `<path d="M ${x1} ${y1} A ${outerR} ${outerR} 0 0 1 ${x2} ${y2} L ${x3} ${y3} A ${innerR} ${innerR} 0 0 0 ${x4} ${y4} Z" fill="${fill}" stroke="#334155" stroke-width="0.6"/>`,
            `<text x="${lx}" y="${ly}" fill="#ffffff" font-size="7.2" font-weight="800" text-anchor="middle" dominant-baseline="central" transform="rotate(${midDeg} ${lx} ${ly})">${num}</text>`
        );
    });

    svg.innerHTML       = parts.join("");
    casinoRlWheelBuilt  = true;
}

const ROULETTE_TRACK_TOP_RATIO  = 0.035;
const ROULETTE_POCKET_TOP_RATIO = 0.20;

let casinoRlDomCache        = null;
let casinoRlLastBallTop     = null;
let casinoRlBallTopRatio    = ROULETTE_TRACK_TOP_RATIO;

function getRouletteDom() {
    if (casinoRlDomCache && casinoRlDomCache.wheelEl) return casinoRlDomCache;

    casinoRlDomCache = {
        wheelEl     : document.getElementById("rl-wheel"),
        armEl       : document.getElementById("rl-ball-arm"),
        ballEl      : document.getElementById("rl-ball"),
        colorBtns   : Array.from(document.querySelectorAll(".rl-color-btn")),
        numberBtns  : Array.from(document.querySelectorAll(".rl-number-btn"))
    };

    return casinoRlDomCache;
}

function setRouletteWheelPose(wheelDeg, ballDeg, ballTopPx, dom = null) {
    const {wheelEl, armEl, ballEl} = dom || getRouletteDom();

    if (wheelEl)    wheelEl .style.transform = `rotate(${wheelDeg}deg)`;
    if (armEl)      armEl   .style.transform = `rotate(${ballDeg}deg)`;

    if (ballEl && ballTopPx !== casinoRlLastBallTop) {
        ballEl.style.transform  = `translate3d(-50%, ${ballTopPx}px, 0) translateY(-50%)`;
        casinoRlLastBallTop     = ballTopPx;
    }
}

function syncRouletteBallPosition(dom = null) {
    const d         = dom || getRouletteDom();
    const container = d.wheelEl?.parentElement;
    const size      = container ? container.offsetWidth : 0;

    if (!size) return;
    setRouletteWheelPose(casinoRlWheelAngle, casinoRlBallAngle, Math.round(size * casinoRlBallTopRatio), d);
}

window.addEventListener("resize", () => {if (!casinoBusy) syncRouletteBallPosition()});

function startRouletteFreeSpin() {
    cancelAnimationFrame(casinoRlAnimRafId);

    const dom               = getRouletteDom();
    const container         = dom.wheelEl?.parentElement;
    const size              = container ? container.offsetWidth : 520;
    const trackTop          = Math.round(size * ROULETTE_TRACK_TOP_RATIO);
    casinoRlBallTopRatio    = ROULETTE_TRACK_TOP_RATIO;
    let lastTime            = performance.now();

    const step = (now) => {
        const dt = Math.min(0.05, (now - lastTime) / 1000);
        lastTime = now;

        casinoRlWheelAngle  = (casinoRlWheelAngle + 420 * dt) % 360;
        casinoRlBallAngle   = (casinoRlBallAngle  - 760 * dt) % 360;

        setRouletteWheelPose(casinoRlWheelAngle, casinoRlBallAngle, trackTop, dom);
        casinoRlAnimRafId = requestAnimationFrame(step);
    };

    casinoRlAnimRafId = requestAnimationFrame(step);
}

function animateRouletteSpin(targetPocket) {
    cancelAnimationFrame(casinoRlAnimRafId);

    const dom               = getRouletteDom();
    const container         = dom.wheelEl?.parentElement;
    const size              = container ? container.offsetWidth : 520;
    const trackTop          = Math.round(size * ROULETTE_TRACK_TOP_RATIO);
    const pocketTop         = Math.round(size * ROULETTE_POCKET_TOP_RATIO);
    const bounceAmp         = size * 0.038;
    const pocketIdx         = Math.max(0, ROULETTE_WHEEL_ORDER.indexOf(targetPocket));
    const sliceDeg          = 360 / ROULETTE_WHEEL_ORDER.length;
    const pocketOffsetDeg   = pocketIdx * sliceDeg;
    const startWheel        = casinoRlWheelAngle;
    const startBall         = casinoRlBallAngle;
    const endWheel          = startWheel + 1080 + Math.random() * 360;
    const normalizedWheel   = ((endWheel % 360) + 360) % 360;
    const finalPocketAngle  = (normalizedWheel + pocketOffsetDeg) % 360;
    const baseTargetBall    = startBall - 1800;
    const currentMod        = ((baseTargetBall % 360) + 360) % 360;

    let delta = finalPocketAngle - currentMod;
    if (delta > 0) delta -= 360;

    const endBall       = baseTargetBall + delta;
    const duration      = 5000;
    const dropStart     = 0.50;
    const settleStart   = 0.78;
    const startTime     = performance.now();

    return new Promise((resolve) => {
        const step = (now) => {
            const t         = Math.min(1, (now - startTime) / duration);
            const wheelEase = 1 - Math.pow(1 - t, 3.2);
            const curWheel  = startWheel + (endWheel - startWheel) * wheelEase;

            let curBall, curTop;

            if (t < dropStart) {
                const p             = t / dropStart;
                const ease          = 1 - Math.pow(1 - p, 1.35);
                curBall             = startBall + (endBall - startBall) * (ease * 0.78);
                curTop              = trackTop;
            } else if (t < settleStart) {
                const p             = (t - dropStart) / (settleStart - dropStart);
                const dropEase      = 1 - Math.pow(1 - p, 2);
                const bounce        = Math.abs(Math.sin(p * Math.PI * 2.5)) * (1 - p) * bounceAmp;
                curBall             = startBall + (endBall - startBall) * (0.78 + dropEase * 0.19);
                curTop              = trackTop + (pocketTop - trackTop) * dropEase - bounce;
            } else {
                const p             = (t - settleStart) / (1 - settleStart);
                const settleEase    = 1 - Math.pow(1 - p, 2.5);
                const capturedBall  = (curWheel + pocketOffsetDeg);
                const preCapture    = startBall + (endBall - startBall) * 0.97;
                const diff          = ((capturedBall - preCapture + 540) % 360) - 180;

                curBall = preCapture + diff * settleEase;
                curTop  = pocketTop;
            }

            setRouletteWheelPose(curWheel, curBall, curTop, dom);

            if (t < 1) casinoRlAnimRafId = requestAnimationFrame(step);
            else {
                casinoRlWheelAngle      = ((endWheel % 360) + 360) % 360;
                casinoRlBallAngle       = (casinoRlWheelAngle + pocketOffsetDeg) % 360;
                casinoRlBallTopRatio    = ROULETTE_POCKET_TOP_RATIO;

                setRouletteWheelPose    (casinoRlWheelAngle, casinoRlBallAngle, pocketTop, dom);
                resolve                 ();
            }
        };

        casinoRlAnimRafId = requestAnimationFrame(step);
    });
}

let casinoRlGridBuilt = false;

function ensureRouletteNumberGridBuilt() {
    if (casinoRlGridBuilt) return;

    const grid = document.getElementById("rl-number-grid");
    if (!grid) return;

    const buttons = [];

    for (let num = 1; num <= 36; num++) {
        const bgClass = ROULETTE_RED_NUMBERS.has(num) ? "bg-[#e11d48]" : "bg-[#0f172a]";
        buttons.push(`<button type="button" data-rl-number="${num}" class="rl-number-btn py-1.5 rounded-lg ${bgClass} hover:opacity-90 text-white text-xs sm:text-sm font-bold tabular-nums transition">${num}</button>`);
    }

    grid.innerHTML      = buttons.join("");
    casinoRlGridBuilt   = true;
    casinoRlDomCache    = null;
}

function renderRouletteUI() {
    ensureRouletteWheelBuilt        ();
    ensureRouletteNumberGridBuilt   ();

    if (!casinoBusy) syncRouletteBallPosition();

    const betInput      = document.getElementById("rl-bet-input");
    const spinBtn       = document.getElementById("rl-spin-btn");
    const readoutEl     = document.getElementById("rl-center-readout");
    const pocketNumEl   = document.getElementById("rl-pocket-number");
    const pocketColEl   = document.getElementById("rl-pocket-color");
    const statusBanner  = document.getElementById("rl-status-banner");
    const isGuest       = !currentUser;

    if (!betInput || !spinBtn) return;
    betInput.disabled = casinoBusy;

    const remRl = getRemainingDailyCasinoBet("ROULETTE");
    spinBtn.disabled = casinoBusy || !databaseReady || (!isGuest && (stars < 1 || remRl < 1));

    if (isGuest) {
        const clamped = Math.min(1000, Math.max(1, Math.floor(Number(betInput.value) || 10)));
        if (String(clamped) !== betInput.value) betInput.value = clamped;
    }

    const {colorBtns, numberBtns} = getRouletteDom();

    for (const btn of colorBtns) {
        const isSelected    = casinoRlSelectedBet.type === "COLOR" && btn.dataset.rlColor === casinoRlSelectedBet.value;
        btn.disabled        = casinoBusy;

        btn.classList.toggle("opacity-55", !isSelected);
    }

    for (const btn of numberBtns) {
        const isSelected    = casinoRlSelectedBet.type === "NUMBER" && Number(btn.dataset.rlNumber) === casinoRlSelectedBet.value;
        btn.disabled        = casinoBusy;

        btn.classList.toggle("opacity-55", !isSelected);
    }

    const colorStyles = {
        RED     : "bg-[#e11d48] text-white",
        BLACK   : "bg-[#0f172a] text-white",
        GREEN   : "bg-[#059669] text-white"
    };

    const colorLabels = {
        RED     : "Red",
        BLACK   : "Black",
        GREEN   : "Green"
    };

    if (!casinoRlLastSpin || casinoRlLastSpin.spinning) {
        readoutEl?.     classList.add("hidden");
        statusBanner?.  classList.add("hidden");
    } else {
        const {pocket, resultColor, bet, payout, won}   = casinoRlLastSpin;
        const label                                     = colorLabels[resultColor] || resultColor;

        if (readoutEl) {
            readoutEl.className         = `absolute w-[38%] h-[38%] rounded-full flex flex-col items-center justify-center pointer-events-none transition-all ${colorStyles[resultColor] || ""}`;
            pocketNumEl.textContent     = pocket;
            pocketColEl.textContent     = label;
        }

        const profit    = payout - bet;
        const winCls    = "border-emerald-500/40 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300";
        const lossCls   = "border-rose-500/40 bg-rose-500/15 text-rose-700 dark:text-rose-300";

        if (statusBanner) {
            statusBanner.textContent = won
                ? `${pocket}-${label}: Won ★ ${profit  .toLocaleString()}`
                : `${pocket}-${label}: Lost ★ ${bet    .toLocaleString()}`;

            statusBanner.className = `rounded-lg border px-3 py-2 text-center text-sm font-bold ${won ? winCls : lossCls}`;
        }
    }
}

async function runRouletteSpin() {
    if (casinoBusy || !databaseReady) return;

    const betInput  = document.getElementById("rl-bet-input");
    const rawBet    = Math.floor(Number(betInput.value) || 1);
    const bet       = currentUser ? Math.max(1, rawBet) : Math.min(1000, Math.max(1, rawBet));

    if (currentUser) {
        const remRl = getRemainingDailyCasinoBet("ROULETTE");

        if (remRl < 1) {
            showAlertModal("Reached daily bet limit", "Roulette");
            return;
        }

        if (bet > remRl) {
            showAlertModal(`Exceeds daily bet limit (${remRl.toLocaleString()} Stars remaining)`, "Roulette");
            return;
        }

        if (stars < bet) {
            showAlertModal("Not enough stars", "Roulette");
            return;
        }
    }

    betInput.value      = bet;
    casinoBusy          = true;
    casinoRlLastSpin    = {spinning: true};

    renderRouletteUI();

    try {
        let spinResult = null;

        if (!currentUser) {
            const pocket        = Math.floor(Math.random() * 37);
            const resultColor   = pocket === 0 ? "GREEN" : (ROULETTE_RED_NUMBERS.has(pocket) ? "RED" : "BLACK");
            const isNumberBet   = casinoRlSelectedBet.type === "NUMBER";
            const won           = isNumberBet ? pocket === casinoRlSelectedBet.value : resultColor === casinoRlSelectedBet.value;
            const payout        = won ? ((isNumberBet || casinoRlSelectedBet.value === "GREEN") ? bet * 36 : bet * 2) : 0;

            spinResult = {
                pocket,
                resultColor,
                betColor    : isNumberBet ? null : casinoRlSelectedBet.value,
                betNumber   : isNumberBet ? casinoRlSelectedBet.value : null,
                bet,
                payout,
                won
            };
        } else {
            startRouletteFreeSpin();

            const payload   = casinoRlSelectedBet.type === "NUMBER" ? {action: "CASINO_ROULETTE", bet, number: casinoRlSelectedBet.value} : {action: "CASINO_ROULETTE", bet, color: casinoRlSelectedBet.value};
            const res       = await sendGachaAction(payload);

            if (res?.spin) spinResult = res.spin;
        }

        if (spinResult) {
            await animateRouletteSpin(spinResult.pocket);
            casinoRlLastSpin = spinResult;
        } else {
            cancelAnimationFrame(casinoRlAnimRafId);
            casinoRlLastSpin = null;
        }
    } finally {
        casinoBusy = false;
        renderRouletteUI();
    }
}

function generateClientFxPath(pair) {
    const configs = {
        "USD/JPY": {base: 154.200,  vol: 0.00018, drift:  0.0000000, spread: 0.00016, swapLong: -0.0000015, swapShort: -0.0000015, model: "FED_PIVOT"},
        "AUD/JPY": {base: 100.400,  vol: 0.00021, drift:  0.0000000, spread: 0.00017, swapLong:  0.0000004, swapShort: -0.0000024, model: "RISK_BAROMETER"},
        "GBP/JPY": {base: 195.800,  vol: 0.00030, drift:  0.0000000, spread: 0.00020, swapLong: -0.0000018, swapShort: -0.0000018, model: "KILLER_PAIR"},
        "EUR/CHF": {base: 0.94200,  vol: 0.00005, drift:  0.0000000, spread: 0.00015, swapLong: -0.0000016, swapShort: -0.0000016, model: "SNB_PEG"},
        "ZAR/JPY": {base: 8.4500,   vol: 0.00023, drift: -0.0000055, spread: 0.00020, swapLong:  0.0000060, swapShort: -0.0000105, model: "CARRY_TRAP"},
        "TRY/JPY": {base: 4.3800,   vol: 0.00029, drift: -0.0000085, spread: 0.00024, swapLong:  0.0000090, swapShort: -0.0000155, model: "LIRA_MELTDOWN"}
    };

    const cfg = configs[pair] || configs["USD/JPY"];

    const randn = () => {
        let u = 0;
        let v = 0;

        while (u === 0) u = Math.random();
        while (v === 0) v = Math.random();

        return Math.sqrt(-2.0 * Math.log(u)) * Math.cos(2.0 * Math.PI * v);
    };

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
                ret += regime + randn() * cfg.vol;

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

                    ret         +=  -cfg.vol * 0.42 + randn() * cfg.vol * 1.40;
                    wickDown    =   Math.max(wickDown, Math.abs(randn()) * cfg.vol * 1.0);
                } else {
                    ret += cfg.vol * 0.084 + randn() * cfg.vol * 0.80;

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
                ret             +=  regime + randn() * stepVol;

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
                    ret         +=  -dev * 0.18 + randn() * cfg.vol;
                } else {
                    regime  *= 0.985;
                    ret     += regime + randn() * (cfg.vol * 4.0);

                    if (Math.random() < 0.025) {
                        const jDir  =   Math.random() < 0.60 ? depegDir : -depegDir;
                        ret         +=  jDir * 0.0005 * (0.7 + Math.random() * 0.7);
                    }
                }
            } else if (cfg.model === "CARRY_TRAP") {
                regime *= 0.95;
                if (Math.random() < 0.04) regime = (Math.random() - 0.50) * cfg.vol * 0.75;
                ret += regime + randn() * cfg.vol;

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
                ret             +=  regime + randn() * stepVol;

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

    return {candles, base: cfg.base, swapLong: cfg.swapLong, swapShort: cfg.swapShort, spread: cfg.spread, swapScaled: true};
}

function getVisibleFxCandles(candles, secIdx) {
    const clampedSec    = Math.min(299, Math.max(0, secIdx));
    const candleIdx     = Math.floor(clampedSec / 5);
    const subIdx        = clampedSec % 5;
    const visible       = [];

    for (let i = 0; i < candleIdx; i++) visible.push(candles[i]);

    const cur       = candles[candleIdx];
    const subTick   = cur.ticks?.[subIdx] || cur;
    let liveHigh    = cur.open;
    let liveLow     = cur.open;

    for (let s = 0; s <= subIdx; s++) {
        const pt = cur.ticks?.[s] || cur;

        if (pt.high > liveHigh) liveHigh = pt.high;
        if (pt.low  < liveLow)  liveLow  = pt.low;
    }

    visible.push({
        open    : cur.open,
        high    : liveHigh,
        low     : liveLow,
        close   : subTick.close
    });

    return visible;
}

function calcFxPortfolioState(run, secIdx) {
    const clampedSec    = Math.min(299, Math.max(0, secIdx));
    const curCandle     = run.candles[Math.floor(clampedSec / 5)];
    const tk            = curCandle.ticks?.[clampedSec % 5] || curCandle;
    const price         = tk.close ?? curCandle.close;
    const elapsed       = clampedSec + 1;
    const swapScaled    = run.swapScaled !== false;
    let totalMargin     = 0;
    let totalPnl        = 0;
    let worstPnl        = 0;
    let totalSwap       = 0;
    let notionalPerP    = 0;
    let notionalSum     = 0;

    for (const pos of run.positions) {
        if (pos.openSec > clampedSec) continue;

        const dir       = pos.side === "LONG" ? 1 : -1;
        const swapRate  = pos.side === "LONG" ? run.swapLong : run.swapShort;
        const worstP    = dir === 1 ? (tk.tickLow ?? price) : (tk.tickHigh ?? price);
        const move      = ((price  - pos.entryPrice) / pos.entryPrice) * dir;
        const worstMove = ((worstP - pos.entryPrice) / pos.entryPrice) * dir;
        const swapBase  = swapScaled ? pos.bet * pos.leverage : pos.bet;

        totalMargin     += pos.bet;
        totalPnl        += pos.bet  * pos.leverage  * move;
        worstPnl        += pos.bet  * pos.leverage  * worstMove;
        totalSwap       += swapBase * swapRate      * Math.max(0, elapsed - pos.openSec);
        notionalPerP    += (pos.bet * pos.leverage  * dir) / pos.entryPrice;
        notionalSum     += pos.bet  * pos.leverage  * dir;
    }

    const swapTotal     = Math.round(totalSwap);
    const rawEquity     = totalMargin + totalPnl + swapTotal;
    const worstEquity   = totalMargin + worstPnl + swapTotal;
    const marginCut     = totalMargin * 0.15;
    const takeProfit    = totalMargin * 4;
    const weightedEntry = notionalPerP !== 0 ? (notionalSum / notionalPerP) : 0;
    const weightedLiq   = notionalPerP !== 0 ? Math.max(0, (notionalSum - 0.85 * totalMargin - swapTotal) / notionalPerP) : 0;

    return {
        price, totalMargin, swapTotal, weightedEntry, weightedLiq,
        equity          : Math.min(takeProfit, Math.max(0, Math.round(rawEquity))),
        liquidated      : totalMargin > 0 && (worstEquity   <= marginCut || rawEquity <= marginCut),
        takeProfitHit   : totalMargin > 0 && rawEquity      >= takeProfit
    };
}

let casinoFxChartPool   = null;
let casinoFxDomCache    = null;

function getForexDom() {
    if (casinoFxDomCache && casinoFxDomCache.betInput) return casinoFxDomCache;

    casinoFxDomCache = {
        betInput        : document.getElementById("fx-bet-input"),
        closeBtn        : document.getElementById("fx-close-btn"),
        longBtn         : document.getElementById("fx-long-btn"),
        shortBtn        : document.getElementById("fx-short-btn"),
        overlay         : document.getElementById("fx-chart-overlay"),
        banner          : document.getElementById("fx-status-banner"),
        pairTitle       : document.getElementById("fx-pair-title"),
        pairDesc        : document.getElementById("fx-pair-desc"),
        currentPrice    : document.getElementById("fx-current-price"),
        timerLabel      : document.getElementById("fx-timer-label"),
        equityLabel     : document.getElementById("fx-equity-label"),
        swapLabel       : document.getElementById("fx-swap-label"),
        liqPrice        : document.getElementById("fx-liq-price"),
        posCount        : document.getElementById("fx-pos-count"),
        pairBtns        : Array.from(document.querySelectorAll(".fx-pair-btn")),
        levBtns         : Array.from(document.querySelectorAll(".fx-lev-btn"))
    };

    return casinoFxDomCache;
}

function ensureFxChartPool() {
    const svg = document.getElementById("fx-chart-svg");

    if (!svg)                                               return null;
    if (casinoFxChartPool && casinoFxChartPool.svg === svg) return casinoFxChartPool;

    const SVG_NS    = "http://www.w3.org/2000/svg";
    const W         = 600;
    const H         = 240;
    const slotW     = W / 60;
    const bodyW     = Math.max(4, slotW * 0.62);
    const frag      = document.createDocumentFragment();
    const gridLines = [];

    for (let g = 1; g <= 3; g++) {
        const line  = document.createElementNS(SVG_NS, "line");
        const gy    = ((H / 4) * g).toFixed(1);

        line.setAttribute("x1",             "0");
        line.setAttribute("y1",             gy);
        line.setAttribute("x2",             String(W));
        line.setAttribute("y2",             gy);
        line.setAttribute("stroke",         "#1e293b");
        line.setAttribute("stroke-width",   "1");
        line.setAttribute("display",        "none");

        frag.appendChild    (line);
        gridLines.push      (line);
    }

    const entryLine = document.createElementNS(SVG_NS, "line");

    entryLine.setAttribute("x1",                "0");
    entryLine.setAttribute("x2",                String(W));
    entryLine.setAttribute("stroke",            "#facc15");
    entryLine.setAttribute("stroke-width",      "1.2");
    entryLine.setAttribute("stroke-dasharray",  "4 3");
    entryLine.setAttribute("display",           "none");

    frag.appendChild(entryLine);
    const liqLine = document.createElementNS(SVG_NS, "line");

    liqLine.setAttribute("x1",                  "0");
    liqLine.setAttribute("x2",                  String(W));
    liqLine.setAttribute("stroke",              "#f43f5e");
    liqLine.setAttribute("stroke-width",        "1.2");
    liqLine.setAttribute("stroke-dasharray",    "2 2");
    liqLine.setAttribute("display",             "none");

    frag.appendChild(liqLine);

    const wicks     = [];
    const bodies    = [];
    const bodyWStr  = bodyW.toFixed(2);

    for (let i = 0; i < 60; i++) {
        const cx    = (i + 0.5) * slotW;
        const cxStr = cx.toFixed(2);
        const rxStr = (cx - bodyW / 2).toFixed(2);
        const wick  = document.createElementNS(SVG_NS, "line");

        wick.setAttribute("x1",             cxStr);
        wick.setAttribute("x2",             cxStr);
        wick.setAttribute("stroke-width",   "1.2");
        wick.setAttribute("display",        "none");

        const body = document.createElementNS(SVG_NS, "rect");

        body.setAttribute("x",              rxStr);
        body.setAttribute("width",          bodyWStr);
        body.setAttribute("display",        "none");

        frag.appendChild(wick);
        frag.appendChild(body);

        wicks   .push(wick);
        bodies  .push(body);
    }

    svg.innerHTML = "";
    svg.appendChild(frag);

    casinoFxChartPool = {svg, gridLines, entryLine, liqLine, wicks, bodies, lastVisibleCount: 0};
    return casinoFxChartPool;
}

function renderForexChart(candles, entryPrice, liqPrice, secIdx = null) {
    const pool = ensureFxChartPool();
    if (!pool) return;

    const {gridLines, entryLine, liqLine, wicks, bodies} = pool;

    if (!candles || candles.length === 0) {
        for (let g = 0; g < gridLines.length; g++) gridLines[g].setAttribute("display", "none");

        entryLine   .setAttribute("display", "none");
        liqLine     .setAttribute("display", "none");

        for (let i = 0; i < pool.lastVisibleCount; i++) {
            wicks   [i].setAttribute("display", "none");
            bodies  [i].setAttribute("display", "none");
        }

        pool.lastVisibleCount = 0;
        return;
    }

    const useLiveSec    = typeof secIdx === "number";
    const clampedSec    = useLiveSec ? Math.min(299, Math.max(0, secIdx)) : 0;
    const candleIdx     = useLiveSec ? Math.floor(clampedSec / 5) : candles.length - 1;
    const subIdx        = useLiveSec ? clampedSec % 5 : 4;
    const count         = Math.min(60, candleIdx + 1);
    const curCandle     = candles[candleIdx];
    const subTick       = useLiveSec ? (curCandle.ticks?.[subIdx] || curCandle) : curCandle;
    let liveHigh        = curCandle.open;
    let liveLow         = curCandle.open;

    if (useLiveSec) {
        for (let s = 0; s <= subIdx; s++) {
            const pt = curCandle.ticks?.[s] || curCandle;

            if (pt.high > liveHigh) liveHigh    = pt.high;
            if (pt.low  < liveLow)  liveLow     = pt.low;
        }
    } else {
        liveHigh    = curCandle.high;
        liveLow     = curCandle.low;
    }

    const liveClose = subTick.close;
    let minP        = Infinity;
    let maxP        = -Infinity;

    for (let i = 0; i < count; i++) {
        const lo = i === candleIdx ? liveLow    : candles[i].low;
        const hi = i === candleIdx ? liveHigh   : candles[i].high;

        if (lo < minP) minP = lo;
        if (hi > maxP) maxP = hi;
    }

    if (entryPrice != null) {
        if (entryPrice < minP) minP = entryPrice;
        if (entryPrice > maxP) maxP = entryPrice;
    }

    const pad = (maxP - minP) * 0.12 || maxP * 0.002;

    minP -= pad;
    maxP += pad;

    const H         = 240;
    const invSpan   = H / (maxP - minP);
    const toYNum    = (p) => H - (p - minP) * invSpan;

    for (let g = 0; g < gridLines.length; g++) gridLines[g].removeAttribute("display");

    if (entryPrice != null) {
        const ey = toYNum(entryPrice).toFixed(2);

        entryLine.setAttribute      ("y1",      ey);
        entryLine.setAttribute      ("y2",      ey);
        entryLine.removeAttribute   ("display");
    } else entryLine.setAttribute   ("display", "none");

    if (liqPrice != null && liqPrice >= minP && liqPrice <= maxP) {
        const ly = toYNum(liqPrice).toFixed(2);

        liqLine.setAttribute    ("y1",      ly);
        liqLine.setAttribute    ("y2",      ly);
        liqLine.removeAttribute ("display");
    } else liqLine.setAttribute ("display", "none");

    for (let i = 0; i < count; i++) {
        const isLast    = i === candleIdx;
        const c         = candles[i];
        const open      = c.open;
        const high      = isLast ? liveHigh  : c.high;
        const low       = isLast ? liveLow   : c.low;
        const close     = isLast ? liveClose : c.close;
        const color     = close >= open ? "#3b82f6" : "#ef4444";
        const yHigh     = toYNum(high);
        const yLow      = toYNum(low);
        const yTop      = toYNum(open > close ? open : close);
        const yBot      = toYNum(open < close ? open : close);
        const bodyH     = Math.max(1.5, yBot - yTop);
        const wick      = wicks[i];

        wick.setAttribute       ("y1",      yHigh   .toFixed(2));
        wick.setAttribute       ("y2",      yLow    .toFixed(2));
        wick.setAttribute       ("stroke",  color);
        wick.removeAttribute    ("display");

        const body = bodies[i];

        body.setAttribute       ("y",       yTop    .toFixed(2));
        body.setAttribute       ("height",  bodyH   .toFixed(2));
        body.setAttribute       ("fill",    color);
        body.removeAttribute    ("display");
    }

    for (let i = count; i < pool.lastVisibleCount; i++) {
        wicks   [i].setAttribute("display", "none");
        bodies  [i].setAttribute("display", "none");
    }

    pool.lastVisibleCount = count;
}

function renderForexTick() {
    if (!casinoFxRun) return;

    const dom           = getForexDom();
    const meta          = FX_PAIR_META[casinoFxPair] || FX_PAIR_META["USD/JPY"];
    const remainingSec  = Math.max(0, 299 - casinoFxRun.sec);
    const mm            = String(Math.floor(remainingSec / 60)).padStart(2, "0");
    const ss            = String(remainingSec % 60).padStart(2, "0");

    dom.currentPrice    .textContent = casinoFxRun.currentPrice.toFixed(meta.decimals);
    dom.timerLabel      .textContent = `${mm}:${ss}`;
    dom.equityLabel     .textContent = `★ ${casinoFxRun.equity.toLocaleString()}`;
    dom.swapLabel       .textContent = `★ ${casinoFxRun.swapTotal >= 0 ? "+" : ""}${casinoFxRun.swapTotal}`;
    dom.liqPrice        .textContent = casinoFxRun.liqPrice ? casinoFxRun.liqPrice.toFixed(meta.decimals) : "0";
    dom.posCount        .textContent = String(casinoFxRun.positions.length);

    renderForexChart(casinoFxRun.candles, casinoFxRun.entryPrice, casinoFxRun.liqPrice, casinoFxRun.sec);
}

function renderForexUI() {
    const dom           = getForexDom();
    const meta          = FX_PAIR_META[casinoFxPair] || FX_PAIR_META["USD/JPY"];
    const isGuest       = !currentUser;
    const isRunning     = Boolean(casinoFxRun && !casinoFxRun.done);
    const activeSide    = isRunning ? casinoFxRun.positions[0]?.side : null;

    if (!dom.betInput) return;
    dom.betInput.disabled = casinoBusy;

    const remFx = getRemainingDailyCasinoBet("FX");

    dom.longBtn .disabled = casinoBusy || !databaseReady || (!isGuest && (stars < 1 || remFx < 1)) || activeSide === "SHORT";
    dom.shortBtn.disabled = casinoBusy || !databaseReady || (!isGuest && (stars < 1 || remFx < 1)) || activeSide === "LONG";

    if (isGuest) {
        const clamped = Math.min(1000, Math.max(1, Math.floor(Number(dom.betInput.value) || 10)));
        if (String(clamped) !== dom.betInput.value) dom.betInput.value = clamped;
    }

    dom.closeBtn.classList.toggle("hidden", !isRunning);
    dom.closeBtn.disabled = casinoBusy || !isRunning;

    for (const btn of dom.pairBtns) {
        const active = btn.dataset.fxPair === casinoFxPair;
        btn.disabled = casinoBusy || isRunning;

        btn.className = `fx-pair-btn py-1.5 px-2 rounded-lg border text-left transition ${active
            ? "border-indigo-500 bg-indigo-500/15 text-indigo-700 dark:text-indigo-300"
            : "border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 text-slate-700 dark:text-slate-300 opacity-75 hover:opacity-100"
        }`;
    }

    for (const btn of dom.levBtns) {
        const active = Number(btn.dataset.fxLev) === casinoFxLeverage;
        btn.disabled = casinoBusy;

        btn.className = `fx-lev-btn py-1.5 rounded-lg border text-xs font-bold tabular-nums transition ${active
            ? "border-indigo-500 bg-indigo-600 text-white"
            : "border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200"
        }`;
    }

    dom.pairTitle   .textContent = casinoFxPair;
    dom.pairDesc    .textContent = meta.desc;

    if (!casinoFxRun) {
        dom.currentPrice    .textContent = "0";
        dom.timerLabel      .textContent = "05:00";
        dom.equityLabel     .textContent = "0";
        dom.swapLabel       .textContent = "★ 0";
        dom.liqPrice        .textContent = "0";
        dom.posCount        .textContent = "0";

        dom.overlay?.   classList.remove    ("hidden");
        dom.banner?.    classList.add       ("hidden");

        renderForexChart([], null, null, null);
        return;
    }

    dom.overlay?.classList.add("hidden");
    renderForexTick();

    if (!casinoFxRun.done) dom.banner?.classList.add("hidden");
    else if (dom.banner) {
        const profit    = casinoFxRun.payout - casinoFxRun.totalMargin;
        const winCls    = "border-emerald-500/40 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300";
        const lossCls   = "border-rose-500/40 bg-rose-500/15 text-rose-700 dark:text-rose-300";

        if (casinoFxRun.liquidated) {
            dom.banner.textContent  = `Margin Call: Lost ★ ${casinoFxRun.totalMargin.toLocaleString()}`;
            dom.banner.className    = `rounded-lg border px-3 py-2 text-center text-sm font-bold ${lossCls}`;
        } else if (profit >= 0) {
            dom.banner.textContent  = `Closed: Won ★ ${profit.toLocaleString()}`;
            dom.banner.className    = `rounded-lg border px-3 py-2 text-center text-sm font-bold ${winCls}`;
        } else {
            dom.banner.textContent  = `Closed: Lost ★ ${Math.abs(profit).toLocaleString()}`;
            dom.banner.className    = `rounded-lg border px-3 py-2 text-center text-sm font-bold ${lossCls}`;
        }
    }
}

async function settleForexPosition(secIdx) {
    clearInterval(casinoFxTimerId);
    casinoFxTimerId = 0;

    if (!casinoFxRun || casinoFxRun.done) return;

    const clampedSec            = Math.min(299, Math.max(0, secIdx));
    const state                 = calcFxPortfolioState(casinoFxRun, clampedSec);
    casinoFxRun.sec             = clampedSec;
    casinoFxRun.currentPrice    = state.price;
    casinoFxRun.equity          = state.liquidated ? 0 : state.equity;
    casinoFxRun.swapTotal       = state.swapTotal;
    casinoFxRun.liquidated      = state.liquidated;
    casinoFxRun.payout          = state.liquidated ? 0 : state.equity;
    casinoFxRun.done            = true;

    if (currentUser && casinoFxRun.sessionId) {
        casinoBusy = true;
        renderForexUI();

        try {
            const res = await sendGachaAction({
                action      : "CASINO_FX",
                subAction   : "SETTLE",
                sessionId   : casinoFxRun.sessionId,
                closeSec    : clampedSec
            });

            if (res?.result) {
                casinoFxRun.payout      = res.result.payout;
                casinoFxRun.liquidated  = res.result.liquidated;
                casinoFxRun.swapTotal   = res.result.swapTotal;
            }
        } finally {casinoBusy = false}
    }

    renderForexUI();
}

function startFxSecondLoop() {
    clearInterval(casinoFxTimerId);

    casinoFxTimerId = setInterval(() => {
        if (!casinoFxRun || casinoFxRun.done) {
            clearInterval(casinoFxTimerId);
            return;
        }

        const nextSec = casinoFxRun.sec + 1;

        if (nextSec > 299) {
            settleForexPosition(299);
            return;
        }

        const state                 = calcFxPortfolioState(casinoFxRun, nextSec);
        casinoFxRun.sec             = nextSec;
        casinoFxRun.currentPrice    = state.price;
        casinoFxRun.equity          = state.equity;
        casinoFxRun.swapTotal       = state.swapTotal;
        casinoFxRun.entryPrice      = state.weightedEntry;
        casinoFxRun.liqPrice        = state.weightedLiq;

        if (state.liquidated || state.takeProfitHit) settleForexPosition(nextSec);
        else renderForexTick();
    }, 1000);
}

async function placeForexOrder(side) {
    if (casinoBusy || !databaseReady) return;

    const betInput  = document.getElementById("fx-bet-input");
    const rawBet    = Math.floor(Number(betInput.value) || 1);
    const bet       = currentUser ? Math.max(1, rawBet) : Math.min(1000, Math.max(1, rawBet));

    if (currentUser) {
        const remFx = getRemainingDailyCasinoBet("FX");

        if (remFx < 1) {
            showAlertModal("Reached daily bet limit", "Forex");
            return;
        }

        if (bet > remFx) {
            showAlertModal(`Exceeds daily bet limit (${remFx.toLocaleString()} Stars remaining)`, "Forex");
            return;
        }

        if (stars < bet) {
            showAlertModal("Not enough stars", "Forex");
            return;
        }
    }

    betInput.value = bet;

    casinoBusy = true;
    renderForexUI();

    try {
        if (!casinoFxRun || casinoFxRun.done) {
            if (!currentUser) {
                const sim           = generateClientFxPath(casinoFxPair);
                const dir           = side === "LONG" ? 1 : -1;
                const entryPrice    = sim.base * (1 + dir * sim.spread);
                const initPrice     = sim.candles[0].ticks?.[0]?.close ?? sim.candles[0].close;

                casinoFxRun = {
                    sessionId       : null,
                    pair            : casinoFxPair,
                    candles         : sim.candles,
                    swapLong        : sim.swapLong,
                    swapShort       : sim.swapShort,
                    spread          : sim.spread,
                    swapScaled      : sim.swapScaled,
                    sec             : 0,
                    currentPrice    : initPrice,
                    positions       : [{side, leverage: casinoFxLeverage, bet, entryPrice, openSec: 0}],
                    totalMargin     : bet,
                    entryPrice,
                    liqPrice        : entryPrice * (1 - dir * (0.85 / casinoFxLeverage)),
                    equity          : bet,
                    swapTotal       : 0,
                    payout          : 0,
                    liquidated      : false,
                    done            : false
                };
            } else {
                const res = await sendGachaAction({
                    action      : "CASINO_FX",
                    subAction   : "OPEN",
                    pair        : casinoFxPair,
                    side,
                    leverage    : casinoFxLeverage,
                    bet
                });

                if (!res?.session) return;

                const s             = res.session;
                const dir           = side === "LONG" ? 1 : -1;
                const entryPrice    = s.positions[0]?.entryPrice ?? s.candles[0].open;
                const initPrice     = s.candles[0].ticks?.[0]?.close ?? s.candles[0].close;

                casinoFxRun = {
                    sessionId       : s.sessionId,
                    pair            : s.pair,
                    candles         : s.candles,
                    swapLong        : s.swapLong,
                    swapShort       : s.swapShort,
                    spread          : s.spread,
                    swapScaled      : s.swapScaled !== false,
                    sec             : 0,
                    currentPrice    : initPrice,
                    positions       : s.positions,
                    totalMargin     : s.totalMargin,
                    entryPrice,
                    liqPrice        : entryPrice * (1 - dir * (0.85 / casinoFxLeverage)),
                    equity          : s.totalMargin,
                    swapTotal       : 0,
                    payout          : 0,
                    liquidated      : false,
                    done            : false
                };
            }

            const initState             = calcFxPortfolioState(casinoFxRun, 0);
            casinoFxRun.currentPrice    = initState.price;
            casinoFxRun.equity          = initState.equity;
            casinoFxRun.swapTotal       = initState.swapTotal;
            casinoFxRun.entryPrice      = initState.weightedEntry;
            casinoFxRun.liqPrice        = initState.weightedLiq;

            if (initState.liquidated || initState.takeProfitHit) {
                await settleForexPosition(0);
                return;
            }

            startFxSecondLoop();
        } else {
            const curSec = casinoFxRun.sec;

            if (!currentUser) {
                const dir = side === "LONG" ? 1 : -1;

                casinoFxRun.positions.push({
                    side,
                    leverage    : casinoFxLeverage,
                    bet,
                    entryPrice  : casinoFxRun.currentPrice * (1 + dir * (casinoFxRun.spread || 0)),
                    openSec     : curSec
                });

                casinoFxRun.totalMargin = (casinoFxRun.totalMargin || 0) + bet;
            } else {
                const res = await sendGachaAction({
                    action      : "CASINO_FX",
                    subAction   : "ADD",
                    sessionId   : casinoFxRun.sessionId,
                    side,
                    leverage    : casinoFxLeverage,
                    bet,
                    atSec       : curSec
                });

                if (!res?.session) return;

                casinoFxRun.positions   = res.session.positions;
                casinoFxRun.totalMargin = res.session.totalMargin;
            }

            const nextState             = calcFxPortfolioState(casinoFxRun, curSec);
            casinoFxRun.currentPrice    = nextState.price;
            casinoFxRun.equity          = nextState.equity;
            casinoFxRun.swapTotal       = nextState.swapTotal;
            casinoFxRun.entryPrice      = nextState.weightedEntry;
            casinoFxRun.liqPrice        = nextState.weightedLiq;

            if (nextState.liquidated || nextState.takeProfitHit) await settleForexPosition(curSec);
        }
    } finally {
        casinoBusy = false;
        renderForexUI();
    }
}

document.getElementById("casino-game-select")?.addEventListener("change", (e) => {
    const val           = e.target.value;
    const isBlackjack   = val === "BLACKJACK";
    const isSynergy     = val === "SYNERGY";
    const isRoulette    = val === "ROULETTE";
    const isFx          = val === "FX";
    const hasRules      = Boolean(CASINO_RULES_TEXT[val]);

    const labels = {
        SYNERGY     : "Deck War",
        ROULETTE    : "Roulette",
        FX          : "Forex"
    };

    const rulesPill = document.getElementById("casino-rules-pill");

    if (rulesPill) {
        rulesPill.classList.toggle("hidden", !hasRules);

        if (hasRules) {
            rulesPill.setAttribute      ("data-tooltip", CASINO_RULES_TEXT[val]);
            rulesPill.removeAttribute   ("title");
        }
    }

    document.getElementById("bj-bet-controls")?.        classList.toggle("hidden", !isBlackjack);
    document.getElementById("casino-blackjack-board")?. classList.toggle("hidden", !isBlackjack);

    if (!isBlackjack) {
        const actionControls = document.getElementById("bj-action-controls");

        actionControls?.classList.add       ("hidden");
        actionControls?.classList.remove    ("grid");
    }

    document.getElementById("rl-bet-controls")?.        classList.toggle("hidden", !isRoulette);
    document.getElementById("casino-roulette-board")?.  classList.toggle("hidden", !isRoulette);
    document.getElementById("fx-bet-controls")?.        classList.toggle("hidden", !isFx);
    document.getElementById("casino-fx-board")?.        classList.toggle("hidden", !isFx);
    document.getElementById("syn-bet-controls")?.       classList.toggle("hidden", !isSynergy);
    document.getElementById("casino-synergy-board")?.   classList.toggle("hidden", !isSynergy);
    document.getElementById("casino-coming-soon")?.     classList.toggle("hidden", isBlackjack || isSynergy || isRoulette || isFx);

    if      (isBlackjack)   renderBlackjackUI       ();
    else if (isSynergy)     renderSynergyUI         ();
    else if (isRoulette)    renderRouletteUI        ();
    else if (isFx)          renderForexUI           ();
    else                    document.getElementById ("casino-coming-soon-title").textContent = `${labels[val] || val}: Coming Soon`;
});

document.getElementById("bj-deal-btn")?.    addEventListener("click", () => runBlackjackAction("DEAL"));
document.getElementById("bj-hit-btn")?.     addEventListener("click", () => runBlackjackAction("HIT"));
document.getElementById("bj-stand-btn")?.   addEventListener("click", () => runBlackjackAction("STAND"));

document.querySelectorAll(".rl-color-btn").forEach(btn => {btn.addEventListener("click", () => {
    if (casinoBusy) return;

    casinoRlSelectedBet = {type: "COLOR", value: btn.dataset.rlColor};
    renderRouletteUI();
})});

document.getElementById("rl-number-grid")?.addEventListener("click", (e) => {
    const btn = e.target.closest(".rl-number-btn");
    if (!btn || casinoBusy) return;

    casinoRlSelectedBet = {type: "NUMBER", value: Number(btn.dataset.rlNumber)};
    renderRouletteUI();
});

document.getElementById("rl-spin-btn")?.addEventListener("click", runRouletteSpin);

document.querySelectorAll(".fx-pair-btn").forEach(btn => {btn.addEventListener("click", () => {
    if (casinoBusy || (casinoFxRun && !casinoFxRun.done)) return;
    casinoFxPair = btn.dataset.fxPair;
    renderForexUI();
})});

document.querySelectorAll(".fx-lev-btn").forEach(btn => {btn.addEventListener("click", () => {
    if (casinoBusy) return;

    casinoFxLeverage = Number(btn.dataset.fxLev);
    renderForexUI();
})});

document.getElementById("fx-long-btn")?.    addEventListener("click", () => placeForexOrder("LONG"));
document.getElementById("fx-short-btn")?.   addEventListener("click", () => placeForexOrder("SHORT"));
document.getElementById("fx-close-btn")?.   addEventListener("click", () => {if (casinoFxRun && !casinoFxRun.done) settleForexPosition(casinoFxRun.sec)});

document.getElementById("syn-start-btn")?.  addEventListener("click", () => runSynergyAction("START"));
document.getElementById("syn-swap-btn")?.   addEventListener("click", () => runSynergyAction("SWAP"));
document.getElementById("syn-finish-btn")?. addEventListener("click", () => runSynergyAction("FINISH"));

document.getElementById("syn-player-cards")?.addEventListener("click", (e) => {
    if (casinoBusy || casinoSynState?.status !== "ACTIVE") return;

    const cardBtn = e.target.closest("[data-syn-hand-slot]");
    if (!cardBtn) return;

    const slotId = cardBtn.getAttribute("data-syn-hand-slot");
    casinoSynSelectedKey = casinoSynSelectedKey === slotId ? null : slotId;

    renderSynergyUI();
});