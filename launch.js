/* ============================================================================
   WTW LAUNCH MODULE — deep-link join, identity, install, onboarding
   ----------------------------------------------------------------------------
   Loaded AFTER the main app script, so every app global (G, openSheet, toast,
   freshState, liveConnect, …) is already defined and init() has run.

   Design rule: this file is PURELY ADDITIVE. It never edits app internals; it
   only calls documented globals and installs its own delegated click handler on
   [data-w] so the app's own [data-a] chain is untouched. Deleting this one
   <script> tag returns the app to stock v30 behaviour.
   ========================================================================== */
(function () {
  'use strict';

  if (typeof window.G === 'undefined' || typeof window.openSheet !== 'function') {
    console.warn('[wtw-launch] app globals missing — launch module inert');
    return;
  }

  var LAUNCH_VERSION = 'v31';
  var ROOM_RE = /^wtw-[a-z0-9]{6,16}$/;

  /* ---------- small helpers (never assume app helpers exist) ---------- */
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function say(msg, kind) { try { window.toast(msg, kind); } catch (e) {} }
  function save() { try { window.persist(); } catch (e) {} }

  /* ---------- deep link parsing ----------
     Accepts BOTH  #join=wtw-xxx  and  ?join=wtw-xxx .
     Hash is preferred (never sent to the server, survives static hosting), but
     some messaging apps rewrite links, so we read either. */
  function readJoinCode() {
    var hay = (location.hash || '') + '&' + (location.search || '');
    var m = /[#?&]join=(wtw-[a-z0-9]{6,16})/i.exec(hay);
    return m ? m[1].toLowerCase() : null;
  }
  function readJoinName() {
    var hay = (location.hash || '') + '&' + (location.search || '');
    var m = /[#?&]who=([^&#]{1,30})/i.exec(hay);
    try { return m ? decodeURIComponent(m[1]).trim() : ''; } catch (e) { return ''; }
  }
  function clearLink() {
    try {
      history.replaceState(null, '', location.pathname + location.search.replace(/[?&]join=[^&]*/i, '').replace(/^&/, '?'));
    } catch (e) {}
  }

  /* ---------- does this phone hold a round worth protecting? ---------- */
  function localRoundHasScores() {
    try {
      return (G.players || []).some(function (p) {
        return (p.holes || []).some(function (h) { return h != null; });
      });
    } catch (e) { return false; }
  }

  /* ---------- reset to a clean round, preserving device identity + prefs ----------
     Critical: a joiner arriving with a stale local round would otherwise
     broadcast those old players/scores into the host's room (liveRoster +
     liveSnapshot are called by the app's liveJoin). We reset first, and we
     deliberately DO NOT re-broadcast: a joiner listens, the host owns the field. */
  function resetForJoin(room, who) {
    var keepDev = (G.live && G.live.dev) || '';
    var keepSettings = G.settings ? JSON.parse(JSON.stringify(G.settings)) : null;
    var archive = (G.archive || []).slice();

    // Preserve an in-progress round in the archive rather than destroying it.
    if (localRoundHasScores() && !G.finalized) {
      try {
        archive.push({
          name: (G.event && G.event.name ? G.event.name : 'Round') + ' (auto-saved before join)',
          date: new Date().toISOString().slice(0, 10),
          savedAt: Date.now(),
          state: JSON.parse(JSON.stringify({ event: G.event, course: G.course, players: G.players, teams: G.teams }))
        });
      } catch (e) {}
    }

    window.liveResetTransport();
    window.G = window.freshState();
    if (keepSettings) G.settings = keepSettings;
    G.archive = archive;
    G.live.dev = keepDev;
    G.live.room = room;
    G.live.on = true;
    G.live.who = who || '';
    G.live.clk = 0;
    G.live.reg = {};
    G.live.feed = [];
    try { window.ensureDev(); } catch (e) {}
    save();
  }

  /* =========================================================================
     JOIN SHEET — what a player who tapped the text link actually sees first.
     Deliberately minimal: one field, one button. No format pickers, no fees.
     ======================================================================= */
  function joinSheet(room) {
    var known = (G.live && G.live.who) || readJoinName() || '';
    var warn = '';
    if (localRoundHasScores() && G.live.room !== room) {
      warn = '<div class="w-warn">You have a round in progress on this phone. ' +
             'It will be saved to your history and replaced by this one.</div>';
    }
    openSheet(
      '<div class="w-join">' +
        '<div class="w-join-mark">⛳</div>' +
        '<h2>Join the round</h2>' +
        '<p class="muted w-join-sub">You have been invited to score live with the group. ' +
          'Everyone sees the same card as it is filled in.</p>' +
        '<div class="w-room">Room <b>' + esc(room) + '</b></div>' +
        '<label class="w-lab" for="wJoinName">Your name</label>' +
        '<input id="wJoinName" class="w-input" type="text" autocomplete="name" ' +
          'placeholder="e.g. Riley" maxlength="20" value="' + esc(known) + '">' +
        warn +
        '<button class="w-cta" data-w="joinGo">Join round</button>' +
        '<button class="ghost w-skip" data-w="joinSkip">Not now — just look around</button>' +
      '</div>'
    );
    setTimeout(function () {
      var el = document.getElementById('wJoinName');
      if (el && !el.value) el.focus();
    }, 260);
  }

  function joinGo() {
    var el = document.getElementById('wJoinName');
    var who = el ? el.value.trim().slice(0, 20) : '';
    if (!who) { say('Enter your name so the group knows who is scoring', 'err'); if (el) el.focus(); return; }
    var room = pendingRoom;
    if (!room || !ROOM_RE.test(room)) { say('That invite link is not valid', 'err'); closeSheet(); return; }

    if (G.live.room !== room && (window.liveQueue.length || window.liveSending)) {
      say('Unsynced scores remain. Reconnect and finish syncing before switching rooms.', 'err'); return;
    }
    if (G.live.room !== room) resetForJoin(room, who);
    else { G.live.on = true; G.live.who = who; save(); }

    try { window.liveConnect(); } catch (e) {}
    try { window.liveSetStatus('queued'); } catch (e) {}
    closeSheet();
    say('Joined — pulling the round…');
    waitForRoster(room);
  }

  /* =========================================================================
     ROSTER WAIT + IDENTITY PICKER
     The host owns the field. We listen until players arrive over SSE
     (ntfy replays with ?since=all, so a late joiner still gets everything),
     then ask the one question that matters: which of these is you.
     ======================================================================= */
  var rosterTimer = null;
  function waitForRoster(room, startedAt) {
    startedAt = startedAt || Date.now();
    if (rosterTimer) clearTimeout(rosterTimer);

    if (!G.live.on || G.live.room !== room) return;      // user bailed

    if ((G.players || []).length > 0) { identitySheet(); return; }

    var waited = Date.now() - startedAt;
    if (waited > 15000) { rosterEmptySheet(room); return; }

    if (waited > 1200 && !document.querySelector('.w-wait')) {
      openSheet(
        '<div class="w-join">' +
          '<div class="w-spin" aria-hidden="true"></div>' +
          '<h2 class="w-wait">Getting the round…</h2>' +
          '<p class="muted">Pulling the player list from the group.</p>' +
        '</div>'
      );
    }
    rosterTimer = setTimeout(function () { waitForRoster(room, startedAt); }, 700);
  }

  function rosterEmptySheet(room) {
    openSheet(
      '<div class="w-join">' +
        '<div class="w-join-mark">⏳</div>' +
        '<h2>Waiting on the group</h2>' +
        '<p class="muted">You are connected to <b>' + esc(room) + '</b>, but nobody has ' +
          'shared the player list yet. That usually means the organiser has not started ' +
          'the round on their phone.</p>' +
        '<button class="w-cta" data-w="rosterRetry">Check again</button>' +
        '<button class="ghost w-skip" data-w="joinSkip">Continue anyway</button>' +
      '</div>'
    );
  }

  function identitySheet() {
    var ps = (G.players || []).slice();
    if (!ps.length) { closeSheet(); return; }
    var rows = ps.map(function (p, i) {
      var hi = (p.hi != null && p.hi !== '') ? ('HI ' + p.hi) : 'no index';
      return '<button class="w-pick" data-w="pickMe" data-i="' + i + '">' +
               '<span class="w-pick-nm">' + esc(p.name) + '</span>' +
               '<span class="w-pick-hi">' + esc(hi) + '</span>' +
             '</button>';
    }).join('');
    openSheet(
      '<div class="w-join">' +
        '<h2>Which one are you?</h2>' +
        '<p class="muted w-join-sub">Tap your name. This is only used to label the ' +
          'scores you enter.</p>' +
        '<div class="w-picks">' + rows + '</div>' +
        '<button class="ghost w-skip" data-w="pickNone">I am not on this list</button>' +
      '</div>'
    );
  }

  function pickMe(i) {
    var p = (G.players || [])[i];
    if (!p) { closeSheet(); return; }
    G.live.who = p.name;
    G.live.meId = p.id;
    save();
    closeSheet();
    say('You are scoring as ' + p.name);
    try { window.nav('play'); } catch (e) {}
  }

  /* =========================================================================
     SHARE — replaces the stock "open the app -> More -> Live round -> type
     wtw-xxxxxxxxx" instructions with a one-tap link.
     ======================================================================= */
  function shareUrlFor(room) {
    return location.origin + location.pathname + '#join=' + room;
  }
  function installShareOverride() {
    if (typeof window.liveShareCode !== 'function') return;
    window.liveShareCode = function () {
      var room = G.live && G.live.room;
      if (!room) { say('Start a live room first', 'err'); return; }
      var url = shareUrlFor(room);
      var text = 'Join our golf round — tap to score live:\n' + url;
      if (navigator.share) {
        navigator.share({ title: 'Worth The Win — live round', text: text, url: url })
          .catch(function () {});
      } else if (navigator.clipboard) {
        navigator.clipboard.writeText(url).then(function () {
          say('Invite link copied — text it to the group');
        }, function () { shareFallbackSheet(url); });
      } else {
        shareFallbackSheet(url);
      }
    };
  }
  function shareFallbackSheet(url) {
    openSheet(
      '<div class="w-join">' +
        '<h2>Invite the group</h2>' +
        '<p class="muted w-join-sub">Send this link. Anyone who taps it joins this round.</p>' +
        '<input class="w-input" id="wShareUrl" readonly value="' + esc(url) + '">' +
        '<button class="w-cta" data-w="copyShare">Copy link</button>' +
        '<button class="ghost w-skip" data-w="closeW">Done</button>' +
      '</div>'
    );
  }

  /* =========================================================================
     FIRST RUN — someone who opened the bare URL and has never used the app.
     One screen, three lines, then out of the way.
     ======================================================================= */
  var SEEN_KEY = 'wtw_launch_seen_v1';
  function firstRunSheet() {
    openSheet(
      '<div class="w-join">' +
        '<div class="w-join-mark">⛳</div>' +
        '<h2>Worth The Win</h2>' +
        '<p class="muted w-join-sub">Live scoring, skins, and settlement for your weekend group.</p>' +
        '<div class="w-steps">' +
          '<div class="w-step"><b>1</b><span>Set up the event and add players</span></div>' +
          '<div class="w-step"><b>2</b><span>Start a live room and text the link to the group</span></div>' +
          '<div class="w-step"><b>3</b><span>Everyone scores — the card and the money stay in sync</span></div>' +
        '</div>' +
        '<button class="w-cta" data-w="firstRunGo">Get started</button>' +
      '</div>'
    );
  }

  /* =========================================================================
     ADD TO HOME SCREEN — iOS gives no install prompt, so we show the gesture
     once, and only to iOS Safari users who are not already installed.
     ======================================================================= */
  function isIOS() { return /iphone|ipad|ipod/i.test(navigator.userAgent); }
  function isStandalone() {
    return (window.navigator.standalone === true) ||
           (window.matchMedia && window.matchMedia('(display-mode: standalone)').matches);
  }
  var A2HS_KEY = 'wtw_a2hs_dismissed_v1';
  function maybeShowInstallHint() {
    if (!isIOS() || isStandalone()) return;
    try { if (localStorage.getItem(A2HS_KEY)) return; } catch (e) {}
    var bar = document.createElement('div');
    bar.className = 'w-a2hs';
    bar.innerHTML =
      '<div class="w-a2hs-txt">Add to your home screen for full-screen play and offline scoring.' +
        '<div class="w-a2hs-how">Tap <b>Share</b> <span class="w-share-ic">􀈂</span> then <b>Add to Home Screen</b></div>' +
      '</div>' +
      '<button class="w-a2hs-x" data-w="a2hsClose" aria-label="Dismiss">×</button>';
    document.body.appendChild(bar);
    setTimeout(function () { bar.classList.add('in'); }, 400);
  }

  /* ---------- delegated actions (own namespace: data-w) ---------- */
  var pendingRoom = null;
  document.addEventListener('click', function (e) {
    var el = e.target.closest ? e.target.closest('[data-w]') : null;
    if (!el) return;
    var a = el.getAttribute('data-w');
    try {
      if (a === 'joinGo') joinGo();
      else if (a === 'joinSkip') { closeSheet(); }
      else if (a === 'rosterRetry') waitForRoster(G.live.room);
      else if (a === 'pickMe') pickMe(parseInt(el.getAttribute('data-i'), 10));
      else if (a === 'pickNone') { closeSheet(); say('Add yourself on the Home tab'); try { window.nav('home'); } catch (x) {} }
      else if (a === 'copyShare') {
        var i = document.getElementById('wShareUrl');
        if (i) { i.select(); try { document.execCommand('copy'); say('Link copied'); } catch (x) {} }
      }
      else if (a === 'closeW') closeSheet();
      else if (a === 'firstRunGo') { try { localStorage.setItem(SEEN_KEY, '1'); } catch (x) {} closeSheet(); }
      else if (a === 'a2hsClose') {
        try { localStorage.setItem(A2HS_KEY, '1'); } catch (x) {}
        var b = document.querySelector('.w-a2hs'); if (b) b.remove();
      }
    } catch (err) {
      console.error('[wtw-launch]', err);
    }
  }, false);

  /* ---------- service worker ---------- */
  function registerSW() {
    if (!('serviceWorker' in navigator)) return;
    if (location.protocol === 'file:') return;
    navigator.serviceWorker.register('sw.js').catch(function (e) {
      console.warn('[wtw-launch] sw registration failed', e);
    });
  }

  /* ---------- boot ---------- */
  function boot() {
    installShareOverride();
    registerSW();

    var room = readJoinCode();
    if (room) {
      pendingRoom = room;
      if (G.live && G.live.on && G.live.room === room) {
        try { window.liveConnect(); } catch (e) {}
        say('Back in the round');
        if (!(G.players || []).length) waitForRoster(room);
      } else {
        joinSheet(room);
      }
      return;                                   // never stack first-run on top of a join
    }

    var seen = false;
    try { seen = !!localStorage.getItem(SEEN_KEY); } catch (e) {}
    if (!seen && !(G.players || []).length && !localRoundHasScores()) {
      firstRunSheet();
    } else {
      setTimeout(maybeShowInstallHint, 2500);
    }
  }

  // init() has already run synchronously above us; boot on next tick so any
  // first paint settles first.
  setTimeout(boot, 60);

  /* A second invite arriving while the app is already open changes only the
     hash — the browser fires hashchange and does NOT reload, so boot() never
     runs again. This is the common case, not an edge case: tapping a link when
     the app is already open focuses the existing tab rather than starting a new
     one, so without this a player taps the invite and nothing happens. */
  window.addEventListener('hashchange', function () {
    var room = readJoinCode();
    if (!room) return;
    if (G.live && G.live.on && G.live.room === room) return;   // already in it
    pendingRoom = room;
    joinSheet(room);
  });

  window.WTW_LAUNCH = {
    version: LAUNCH_VERSION,
    readJoinCode: readJoinCode,
    shareUrlFor: shareUrlFor,
    joinSheet: joinSheet,
    identitySheet: identitySheet,
    firstRunSheet: firstRunSheet,
    resetForJoin: resetForJoin,
    _setPendingRoom: function (r) { pendingRoom = r; }
  };
})();
