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
const gameRef = fbDb.ref('game');

// Logowanie anonimowe w tle — zwraca obietnicę z uid użytkownika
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

window.WirusFB = {
  fbAuth,
  fbDb,
  gameRef,
  ensureAuth
};
