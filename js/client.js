/* ============================================================
   client.js — logika Klienta (gracza) oparta na Firebase RTDB.
   Działa w 100% kompatybilnie z aplikacją Android.
   ============================================================ */

const WirusSession = {
  save(roomCode, nick) {
    if (roomCode) {
      localStorage.setItem('wirus_last_room', String(roomCode).trim().toUpperCase());
    }
    if (nick) {
      localStorage.setItem('wirus_last_nick', String(nick).trim());
    }
  },
  getRoom() {
    return localStorage.getItem('wirus_last_room');
  },
  getNick() {
    return localStorage.getItem('wirus_last_nick');
  },
  clear() {
    localStorage.removeItem('wirus_last_room');
  }
};

const Client = {
  roomCode: null,
  nick: null,
  playerId: null,
  state: null,
  unsubscribe: null,
  discardMode: false,
  selectedDiscards: new Set(),

  init(roomCode) {
    this.roomCode = roomCode.toUpperCase();
    WirusFB.setRoom(this.roomCode);
    document.getElementById('client-room-code').textContent = this.roomCode;
    const nickInput = document.getElementById('client-nick-input');
    const savedNick = WirusSession.getNick();
    if (nickInput && savedNick && !nickInput.value) {
      nickInput.value = savedNick;
    }
    pokazEkran('client-nick');
  },

  polacz(nick) {
    const baseNick = przycinNick(nick);
    const isHostPlayer = Host.isPlaying && Host.roomCode === this.roomCode;
    this.nick = isHostPlayer && !baseNick.endsWith(' (host)')
      ? `${baseNick} (host)`
      : baseNick;

    WirusFB.ensureAuth()
      .then((uid) => {
        this.playerId = uid;
        return WirusFB.gameRef.once('value');
      })
      .then((snap) => {
        const raw = snap.val();
        if (!raw) {
          pokazToast('Brak aktywnego pokoju.');
          WirusSession.clear();
          pokazEkran('client-nick');
          return;
        }
        const s = normalizujStan(raw);

        // Jeśli gra trwa, pozwalamy wrócić tylko graczowi, który już w niej jest
        if (s.started) {
          if (!s.players.some((p) => p.id === this.playerId)) {
            pokazToast('Gra już się rozpoczęła.');
            pokazEkran('client-nick');
            return;
          }
          WirusSession.save(this.roomCode, this.nick);
          this.nasluchuj();
          return;
        }

        if (s.players.length >= 6 && !s.players.some((p) => p.id === this.playerId)) {
          pokazToast('Pokój jest pełny (max 6 graczy).');
          pokazEkran('client-nick');
          return;
        }

        if (!s.players.some((p) => p.id === this.playerId)) {
          s.players.push({
            id: this.playerId,
            nick: this.nick,
            hand: [],
            organs: {},
            connected: true
          });
          return WirusFB.gameRef.child('players').set(s.players).then(() => {
            WirusFB.gameRef.child('lastUpdated').set(firebase.database.ServerValue.TIMESTAMP);
            WirusSession.save(this.roomCode, this.nick);
            this.nasluchuj();
          });
        } else {
          WirusSession.save(this.roomCode, this.nick);
          this.nasluchuj();
        }
      })
      .catch((err) => {
        console.error('Client connect error:', err);
        pokazToast('Nie udało się połączyć: ' + err.message);
        pokazEkran('client-nick');
      });
  },

  nasluchuj() {
    if (this.unsubscribe && WirusFB.gameRef) {
      WirusFB.gameRef.off('value', this.unsubscribe);
    }
    this.unsubscribe = WirusFB.gameRef.on('value', (snap) => {
      const raw = snap.val();
      if (!raw) {
        pokazToast('Host zakończył grę.');
        WirusSession.clear();
        pokazEkran('landing');
        return;
      }
      this.state = normalizujStan(raw);

      if (!this.state.started) {
        if (Host.isPlaying && Host.roomCode === this.roomCode) {
          Host.state = this.state;
          pokazEkran('host-lobby');
          Host.renderLobby();
        } else {
          pokazEkran('client-lobby');
          this.renderLobby(this.state.players);
        }
      } else {
        if (Host.isPlaying && Host.roomCode === this.roomCode) {
          Host.state = this.state;
          Host.started = true;
          Host.updateToggleVisibility();
          if (Host.viewMode === 'table') {
            pokazEkran('host-game');
            Host.renderTable();
            return;
          }
        }
        pokazEkran('client-game');
        this.render();
      }
    });
  },

  renderLobby(players) {
    const list = document.getElementById('client-lobby-players');
    list.innerHTML = players.map((p) => `<li>${escapeHtml(p.nick)}</li>`).join('');
  },

  send(action) {
    if (!this.state || !WirusFB.gameRef) return;

    if (action.type === 'restart') {
      const resetState = WirusEngine.zresetujStanGry(this.state);
      resetState.roomCode = this.state.roomCode;
      resetState.lastUpdated = firebase.database.ServerValue.TIMESTAMP;
      WirusFB.gameRef.set(resetState);
      return;
    }

    const wynik = WirusEngine.wykonajAkcje(this.state, this.playerId, action);
    if (!wynik.ok) {
      pokazToast(wynik.blad);
      return;
    }
    this.state.lastUpdated = firebase.database.ServerValue.TIMESTAMP;
    WirusFB.gameRef.set(this.state);
  },

  mnie() {
    return this.state.players.find((p) => p.id === this.playerId);
  },

  render() {
    const s = this.state;
    const ja = this.mnie();
    if (!ja) {
      pokazToast('Nie jesteś w tej grze.');
      WirusSession.clear();
      pokazEkran('landing');
      return;
    }
    const aktualny = s.players[s.turnIndex];
    const mojaTura = aktualny && aktualny.id === this.playerId && !s.winnerId;

    document.getElementById('client-turn-indicator').textContent = s.winnerId
      ? '🏆 Gra zakończona!'
      : mojaTura ? 'Twoja tura!' : `Tura gracza: ${aktualny ? aktualny.nick : ''}`;
    document.getElementById('client-turn-indicator').classList.toggle('my-turn', mojaTura);

    // stół — organy wszystkich graczy (bieżący gracz zawsze na samej górze)
    const sortedPlayers = [...(s.players || [])].sort((a, b) => {
      if (a.id === this.playerId) return -1;
      if (b.id === this.playerId) return 1;
      return 0;
    });

    const board = document.getElementById('client-board');
    board.innerHTML = sortedPlayers.map((p) => `
      <div class="mini-board ${p.id === this.playerId ? 'me' : ''}">
        <div class="mini-board-name">${escapeHtml(p.nick)}${p.id === this.playerId ? ' (Ty)' : ''}</div>
        <div class="organ-row small">${renderOrgansHTML(p.organs)}</div>
      </div>
    `).join('');

    // ręka
    const hand = document.getElementById('client-hand');
    hand.innerHTML = '';
    (ja.hand || []).forEach((card) => {
      const el = document.createElement('div');
      el.className = 'hand-card';
      if (this.discardMode && this.selectedDiscards.has(card.id)) {
        el.classList.add('selected');
      }

      el.innerHTML = `
        <img
          src="${pobierzObrazekKarty(card)}"
          alt="${nazwaKarty(card)}"
          class="hand-card-img"
          onerror="this.style.display='none'; this.nextElementSibling.style.display='flex';"
        >
        <div class="hand-card-fallback" style="display:none;">
          <div class="hand-card-icon">${pobierzIkoneKarty(card)}</div>
        </div>
        <div class="hand-card-name">${nazwaKarty(card)}</div>
      `;
      el.onclick = () => this.onCardClick(card, mojaTura);
      hand.appendChild(el);
    });

    document.getElementById('deck-count-client').textContent = s.deck.length;

    // log
    document.getElementById('client-log').innerHTML = s.log.slice(0, 6).map((l) => `<div class="log-line">${escapeHtml(l.msg)}</div>`).join('');

    // przycisk trybu odrzucania
    const canDiscard = mojaTura && !s.turnPlayedCard;
    if (!canDiscard) {
      this.discardMode = false;
      this.selectedDiscards.clear();
    }
    const discardBtn = document.getElementById('btn-discard-mode');
    discardBtn.classList.toggle('hidden', !canDiscard);
    discardBtn.textContent = this.discardMode ? 'Anuluj' : 'Odrzuć 1 kartę';
    document.getElementById('btn-confirm-discard').classList.toggle('hidden', !canDiscard || !this.discardMode);

    if (s.winnerId) {
      const zwyciezca = s.players.find((p) => p.id === s.winnerId);
      document.getElementById('client-winner-banner').classList.remove('hidden');
      document.getElementById('client-winner-name').textContent = (zwyciezca ? zwyciezca.nick : '') + (zwyciezca && zwyciezca.id === this.playerId ? ' (Ty!)' : '');
    } else {
      document.getElementById('client-winner-banner').classList.add('hidden');
    }
  },

  onCardClick(card, mojaTura) {
    if (!mojaTura) { pokazToast('Nie Twoja tura.'); return; }
    if (this.state.turnPlayedCard) { pokazToast('W tej turze zagrano już kartę.'); return; }

    if (this.discardMode) {
      if (this.selectedDiscards.has(card.id)) {
        this.selectedDiscards.delete(card.id);
      } else {
        this.selectedDiscards.clear();
        this.selectedDiscards.add(card.id);
      }
      this.render();
      return;
    }

    this.rozpocznijWyborCelu(card);
  },

  toggleDiscardMode() {
    this.discardMode = !this.discardMode;
    this.selectedDiscards.clear();
    this.render();
  },

  confirmDiscard() {
    if (this.selectedDiscards.size === 0) { pokazToast('Zaznacz przynajmniej jedną kartę.'); return; }
    const cardIds = [...this.selectedDiscards];
    this.discardMode = false;
    this.selectedDiscards.clear();
    this.send({ type: 'discard', cardIds });
    this.render();
  },

  rozpocznijWyborCelu(card) {
    const s = this.state, ja = this.mnie();
    const { KOLORY } = window.WirusCards;

    switch (card.type) {
      case 'organ':
        this.send({ type: 'organ', cardId: card.id });
        return;

      case 'wymiana_reki':
        pokazModalPotwierdzenia('Wymienić całą rękę na nową?', () => this.send({ type: 'wymiana_reki', cardId: card.id }));
        return;

      case 'wirus':
      case 'podwojny_wirus': {
        const { czyKolorPasuje } = window.WirusCards;
        const opcje = [];
        s.players.forEach((p) => {
          if (p.id === this.playerId) return;
          [...KOLORY, 'wild', 'prosthetic'].forEach((k) => {
            const o = p.organs[k];
            if (!o) return;
            if (o.status === 'quarantine' || o.status === 'prosthetic') return;
            if (card.type === 'wirus' && o.status === 'immune') return;
            if (czyKolorPasuje(card.color, o.color)) {
              opcje.push({ etykieta: `${p.nick} — ${opisOrganu(o)}`, targetPlayerId: p.id, targetColor: k });
            }
          });
        });
        pokazModalWyboru('Wybierz organ do zaatakowania', opcje, (opt) =>
          this.send({ type: card.type, cardId: card.id, targetPlayerId: opt.targetPlayerId, targetColor: opt.targetColor }));
        return;
      }

      case 'lek':
      case 'podwojny_lek': {
        const { czyKolorPasuje } = window.WirusCards;
        const opcje = [];
        [...KOLORY, 'wild'].forEach((k) => {
          const o = ja.organs[k];
          if (!o || o.status === 'immune' || o.status === 'quarantine') return;
          if (czyKolorPasuje(card.color, o.color)) {
            opcje.push({ etykieta: opisOrganu(o), targetColor: k });
          }
        });
        pokazModalWyboru('Wybierz własny organ do wyleczenia', opcje, (opt) =>
          this.send({ type: card.type, cardId: card.id, targetColor: opt.targetColor }));
        return;
      }

      case 'kwarantanna': {
        const opcje = [];
        [...KOLORY, 'wild', 'prosthetic'].forEach((k) => {
          const o = ja.organs[k];
          if (!o || o.status !== 'clean') return;
          opcje.push({ etykieta: opisOrganu(o), targetColor: k });
        });
        pokazModalWyboru('Wybierz organ do objęcia kwarantanną', opcje, (opt) =>
          this.send({ type: 'kwarantanna', cardId: card.id, targetColor: opt.targetColor }));
        return;
      }

      case 'zamiana': {
        const opcje = s.players.filter((p) => p.id !== this.playerId).map((p) => ({ etykieta: p.nick, targetPlayerId: p.id }));
        pokazModalWyboru('Z kim zamienić się ciałem?', opcje, (opt) =>
          this.send({ type: 'zamiana', cardId: card.id, targetPlayerId: opt.targetPlayerId }));
        return;
      }

      case 'kradziez': {
        const opcje = [];
        s.players.forEach((p) => {
          if (p.id === this.playerId) return;
          [...KOLORY, 'wild'].forEach((k) => {
            const o = p.organs[k];
            if (!o || o.status === 'immune') return;
            opcje.push({ etykieta: `${p.nick} — ${opisOrganu(o)}`, targetPlayerId: p.id, targetColor: k });
          });
        });
        pokazModalWyboru('Który organ ukraść?', opcje, (opt) =>
          this.send({ type: 'kradziez', cardId: card.id, targetPlayerId: opt.targetPlayerId, targetColor: opt.targetColor }));
        return;
      }

      case 'zarazenie': {
        const zrodla = [];
        [...KOLORY, 'wild'].forEach((k) => {
          const o = ja.organs[k];
          if (o && o.status === 'infected') zrodla.push({ etykieta: opisOrganu(o), sourceColor: k, sourceColorFull: o.color });
        });
        if (zrodla.length === 0) { pokazToast('Nie masz zarażonego organu do przeniesienia.'); return; }
        const wybierzZrodlo = (zrodlo) => {
          const opcje = [];
          s.players.forEach((p) => {
            if (p.id === this.playerId) return;
            [...KOLORY, 'wild'].forEach((k) => {
              const o = p.organs[k];
              if (!o) return;
              if (zrodlo.sourceColorFull === 'wild' || o.color === zrodlo.sourceColorFull || o.color === 'wild') {
                opcje.push({ etykieta: `${p.nick} — ${opisOrganu(o)}`, targetPlayerId: p.id, targetColor: k });
              }
            });
          });
          pokazModalWyboru('Na kogo przenieść wirusa?', opcje, (opt) =>
            this.send({ type: 'zarazenie', cardId: card.id, sourceColor: zrodlo.sourceColor, targetPlayerId: opt.targetPlayerId, targetColor: opt.targetColor }));
        };
        if (zrodla.length === 1) wybierzZrodlo(zrodla[0]);
        else pokazModalWyboru('Który Twój organ jest źródłem wirusa?', zrodla, wybierzZrodlo);
        return;
      }
    }
  }
};

function opisOrganu(o) {
  const { KOLOR_META } = window.WirusCards;
  return `${KOLOR_META[o.color].nazwa} (${statusEtykieta(o.status)})`;
}

function kolorTla(card) {
  const { KOLOR_META } = window.WirusCards;
  if (card.color && KOLOR_META[card.color]) {
    return card.color === 'wild' ? '#fd03e4' : KOLOR_META[card.color].hex;
  }
  return 'var(--action-card)';
}

/* ---------- Modale wyboru celu ---------- */
function pokazModalWyboru(tytul, opcje, onWybor) {
  const modal = document.getElementById('target-modal');
  document.getElementById('target-modal-title').textContent = tytul;
  const body = document.getElementById('target-modal-body');
  if (opcje.length === 0) {
    body.innerHTML = '<p class="modal-empty">Brak dostępnych celów dla tej karty.</p>';
  } else {
    body.innerHTML = '';
    opcje.forEach((opt) => {
      const btn = document.createElement('button');
      btn.className = 'target-option';
      btn.textContent = opt.etykieta;
      btn.onclick = () => { ukryjModal(); onWybor(opt); };
      body.appendChild(btn);
    });
  }
  modal.classList.remove('hidden');
}

function pokazModalPotwierdzenia(tekst, onPotwierdz) {
  const modal = document.getElementById('target-modal');
  document.getElementById('target-modal-title').textContent = tekst;
  const body = document.getElementById('target-modal-body');
  body.innerHTML = '';
  const btn = document.createElement('button');
  btn.className = 'target-option';
  btn.textContent = 'Tak, potwierdzam';
  btn.onclick = () => { ukryjModal(); onPotwierdz(); };
  body.appendChild(btn);
  modal.classList.remove('hidden');
}

function ukryjModal() {
  document.getElementById('target-modal').classList.add('hidden');
}
