/* ============================================================
   host.js — logika Hosta (stołu) oparta na Firebase RTDB.
   Każda gra zapisywana jest w osobnym węźle /rooms/{roomCode}.
   ============================================================ */

const Host = {
  roomCode: null,
  state: null,
  started: false,
  isPlaying: false,
  viewMode: 'table', // 'table' | 'game'
  unsubscribe: null,

  init(asPlayer = false) {
    WirusFB.ensureAuth()
      .then(() => {
        const code = generujKodPokoju();
        this.isPlaying = Boolean(asPlayer);
        this.viewMode = asPlayer ? 'game' : 'table';
        WirusFB.ensureAuth()

        const initialState = {
          roomCode: code,
          started: false,
          players: [],
          deck: [],
          discard: [],
          turnIndex: 0,
          turnPlayedCard: false,
          log: [],
          winnerId: null,
          lastUpdated: firebase.database.ServerValue.TIMESTAMP
        };

        return WirusFB.gameRef.set(initialState).then(() => {
          // Automatyczne wyczyszczenie pokoju, gdy Host zamknie kartę / rozłączy się
          WirusFB.gameRef.onDisconnect().remove();
          this.nasluchuj();

          pokazEkran('host-lobby');
          document.getElementById('room-code').textContent = code;
          const link = zbudujLinkDolaczenia(code);
          document.getElementById('room-link').value = link;
          wygenerujQR('qr-code', link);
          if (this.isPlaying) {
            Client.init(code);
          } else {
            pokazEkran('host-lobby');
          }
        });
      })
      .catch((err) => {
        console.error('Firebase init error:', err);
        pokazToast('Błąd połączenia z Firebase: ' + err.message);
        pokazEkran('landing');
      });
  },

  nasluchuj() {
    if (this.unsubscribe && WirusFB.gameRef) {
      WirusFB.gameRef.off('value', this.unsubscribe);
    }
    this.unsubscribe = WirusFB.gameRef.on('value', (snap) => {
      const raw = snap.val();
      if (!raw) return;
      this.state = normalizujStan(raw);
      this.started = this.state.started;

      if (!this.state.started) {
        this.renderLobby();
      } else {
        this.updateToggleVisibility();
        if (this.isPlaying && this.viewMode === 'game') {
          Client.state = this.state;
          pokazEkran('client-game');
          Client.render();
        } else {
          pokazEkran('host-game');
          this.renderTable();
        }
      }
    });
  },

  kickPlayer(id) {
    if (!this.state || !WirusFB.gameRef) return;
    const updated = this.state.players.filter((p) => p.id !== id);
    WirusFB.gameRef.child('players').set(updated);
    WirusFB.gameRef.child('lastUpdated').set(firebase.database.ServerValue.TIMESTAMP);
  },

  renderLobby() {
    const list = document.getElementById('lobby-players');
    list.innerHTML = '';
    const players = (this.state && this.state.players) ? this.state.players : [];

    players.forEach((p) => {
      const li = document.createElement('li');
      li.className = 'lobby-player';
      li.innerHTML = `<span>${escapeHtml(p.nick)}</span>`;
      const btn = document.createElement('button');
      btn.className = 'btn-icon';
      btn.textContent = '✕';
      btn.title = 'Wyrzuć gracza';
      btn.onclick = () => this.kickPlayer(p.id);
      li.appendChild(btn);
      list.appendChild(li);
    });

    document.getElementById('lobby-count').textContent = `${players.length} / 6`;
    document.getElementById('btn-start-game').disabled = players.length < 2;
  },

  startGame() {
    const players = (this.state && this.state.players) ? this.state.players : [];
    if (players.length < 2 || !WirusFB.gameRef) return;
    const newState = WirusEngine.stworzStanGry(players);
    newState.roomCode = this.roomCode;
    newState.lastUpdated = firebase.database.ServerValue.TIMESTAMP;
    WirusFB.gameRef.set(newState);
  },

  restartGame() {
    if (!this.state || !WirusFB.gameRef) return;
    const resetState = WirusEngine.zresetujStanGry(this.state);
    resetState.roomCode = this.roomCode;
    resetState.lastUpdated = firebase.database.ServerValue.TIMESTAMP;
    document.getElementById('winner-banner').classList.add('hidden');
    WirusFB.gameRef.set(resetState);
  },

  renderTable() {
    const s = this.state;
    document.getElementById('deck-count').textContent = s.deck.length;
    document.getElementById('discard-count').textContent = s.discard.length;

    const aktualny = WirusEngine.aktualnyGracz(s);
    document.getElementById('turn-indicator').textContent = s.winnerId
      ? '🏆 Gra zakończona'
      : `Tura gracza: ${aktualny ? aktualny.nick : ''}`;

    const board = document.getElementById('host-board');
    board.innerHTML = '';
    s.players.forEach((p) => {
      const card = document.createElement('div');
      card.className = 'player-board' +
        (aktualny && p.id === aktualny.id && !s.winnerId ? ' active' : '') +
        (p.connected ? '' : ' disconnected');
      card.innerHTML = `
        <div class="player-board-head">
          <span class="player-name">${escapeHtml(p.nick)}</span>
          <span class="player-hand-count">🂠 ${p.hand.length}</span>
        </div>
        <div class="organ-row">${renderOrgansHTML(p.organs)}</div>
      `;
      board.appendChild(card);
    });

    const log = document.getElementById('event-log');
    log.innerHTML = s.log.map((l) => `<div class="log-line">${escapeHtml(l.msg)}</div>`).join('');

    if (s.winnerId) {
      const zwyciezca = WirusEngine.znajdzGracza(s, s.winnerId);
      document.getElementById('winner-banner').classList.remove('hidden');
      document.getElementById('winner-name').textContent = zwyciezca ? zwyciezca.nick : '';
    } else {
      document.getElementById('winner-banner').classList.add('hidden');
    }
  },

  reset() {
    if (WirusFB.gameRef) {
      if (this.unsubscribe) {
        WirusFB.gameRef.off('value', this.unsubscribe);
        this.unsubscribe = null;
      }
      WirusFB.gameRef.onDisconnect().cancel();
      WirusFB.gameRef.remove();
    }
    WirusFB.setRoom(null);
    if (typeof WirusSession !== 'undefined') WirusSession.clear();
    this.roomCode = null;
    this.state = null;
    this.started = false;
    this.isPlaying = false;
    this.viewMode = 'table';
    this.updateToggleVisibility();
  },

  setViewMode(mode) {
    if (!this.isPlaying || !this.started) return;
    this.viewMode = mode;
    this.updateToggleVisibility();
    if (mode === 'game') {
      Client.state = this.state;
      pokazEkran('client-game');
      Client.render();
    } else {
      pokazEkran('host-game');
      this.renderTable();
    }
  },

  updateToggleVisibility() {
    const show = Boolean(this.isPlaying && this.started);
    const tTable = document.getElementById('host-mode-toggle-table');
    const tGame = document.getElementById('host-mode-toggle-game');
    if (tTable) tTable.classList.toggle('hidden', !show);
    if (tGame) tGame.classList.toggle('hidden', !show);
  }
};

/* ---------- Wspólna normalizacja stanu z Firebase ---------- */
function normalizujStan(raw) {
  const players = raw.players ? Object.values(raw.players) : [];
  return {
    roomCode: raw.roomCode || '',
    started: Boolean(raw.started),
    players: players.map((p) => ({
      id: p.id || '',
      nick: p.nick || 'Gracz',
      hand: p.hand ? Object.values(p.hand) : [],
      organs: p.organs || {},
      connected: p.connected !== false
    })),
    deck: raw.deck ? Object.values(raw.deck) : [],
    discard: raw.discard ? Object.values(raw.discard) : [],
    turnIndex: raw.turnIndex || 0,
    turnPlayedCard: Boolean(raw.turnPlayedCard),
    log: raw.log ? Object.values(raw.log) : [],
    winnerId: raw.winnerId || null
  };
}

function renderOrgansHTML(organs) {
  const { KOLORY, KOLOR_META } = window.WirusCards;
  const kolory = [...KOLORY, 'wild', 'prosthetic'];
  return kolory
    .filter((k) => organs[k])
    .map((k) => {
      const o = organs[k];
      const meta = KOLOR_META[o.color];
      const statusIkona = { clean: '', vaccine: '💊', immune: '🧪', infected: '🦠', quarantine: '🛡️', prosthetic: '🔒' }[o.status] || '';
      const bg = o.color === 'wild' ? 'var(--wild-gradient)' : meta.hex;
      const organIkona = meta.ikona || '🫀';
      return `<div class="organ-chip" style="background:${bg}" title="${meta.organ} - ${statusEtykieta(o.status)}">${organIkona}<span class="organ-status">${statusIkona}</span></div>`;
    })
    .join('') || '<span class="organ-empty">— brak organów —</span>';
}

function statusEtykieta(status) {
  return { clean: 'Zdrowy', vaccine: 'Zaszczepiony', immune: 'Odporny', infected: 'Zarażony', quarantine: 'Kwarantanna', prosthetic: 'Bioniczny (niewrażliwy)' }[status] || status;
}

function generujKodPokoju() {
  const znaki = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let kod = '';
  for (let i = 0; i < 5; i++) kod += znaki[Math.floor(Math.random() * znaki.length)];
  return kod;
}

function zbudujLinkDolaczenia(code) {
  const url = new URL(window.location.href);
  url.search = '';
  url.hash = '';
  url.searchParams.set('room', code);
  return url.toString();
}

function przycinNick(nick) {
  return (nick || 'Gracz').trim().slice(0, 16) || 'Gracz';
}

function escapeHtml(str) {
  const div = document.createElement('div');
  div.textContent = str;
  return div.innerHTML;
}
