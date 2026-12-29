// backend/config/firebase.js
const { initializeApp, cert } = require('firebase-admin/app');
const { getAuth } = require('firebase-admin/auth');
const { getFirestore, FieldValue } = require('firebase-admin/firestore');

let serviceAccount;
try {
  // Load the service account key you downloaded
  serviceAccount = require('../serviceAccountKey.json');
} catch (error) {
  throw new Error(`Could not load backend/serviceAccountKey.json (${error.code || 'invalid JSON'}). Download it from Firebase Console > Project settings > Service accounts.`);
}

const app = initializeApp({ credential: cert(serviceAccount) });

module.exports = { db: getFirestore(app), auth: getAuth(app), FieldValue };
