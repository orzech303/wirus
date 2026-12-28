const firebaseConfig = {
  apiKey: "AIzaSyA6ybaS0nQeNzDX4svhPmUvMZbawOK5958",
  authDomain: "wirus-game.firebaseapp.com",
  databaseURL: "https://wirus-game-default-rtdb.europe-west1.firebasedatabase.app",
  projectId: "wirus-game",
  storageBucket: "wirus-game.firebasestorage.app",
  messagingSenderId: "500208958646",
  appId: "1:500208958646:web:09c62807cfc27db062ba17"
};

firebase.initializeApp(firebaseConfig);

const fbAuth = firebase.auth();
const fbDb = firebase.database();

// Logowanie anonimowe w tle - zwraca obietnicę z uid użytkownika
function ensureAuth() {
  return new Promise((resolve, reject) => {
    if (fbAuth.currentUser) {
      resolve(fbAuth.currentUser.uid);
      return;
    }
    fbAuth.signInAnonymously()
      .then((cred) => resolve(cred.user.uid))
      .catch(reject);
  });
}

// Przełącza referencję bazy na konkretny pokój: rooms/KOD
function setRoom(roomCode) {
  const code = String(roomCode || '').trim().toUpperCase();
  if (!code) {
    window.WirusFB.gameRef = null;
    window.WirusFB.roomCode = null;
    return null;
  }
  window.WirusFB.roomCode = code;
  window.WirusFB.gameRef = fbDb.ref('rooms/' + code);
  return window.WirusFB.gameRef;
}

// Jeśli w linku jest ?room=KOD, od razu ustawiamy pokój przy starcie
const urlRoom = new URLSearchParams(window.location.search).get('room');

window.WirusFB = {
  fbAuth,
  fbDb,
  gameRef: urlRoom ? fbDb.ref('rooms/' + urlRoom.trim().toUpperCase()) : null,
  roomCode: urlRoom ? urlRoom.trim().toUpperCase() : null,
  setRoom,
  ensureAuth
};
