import { initializeApp, cert, getApps, App } from 'firebase-admin/app';
import { logger } from '../shared/logger';
import { env } from './env';

let firebaseApp: App | null = null;

if (!getApps().length) {
  if (env.FIREBASE_PROJECT_ID && env.FIREBASE_CLIENT_EMAIL && env.FIREBASE_PRIVATE_KEY) {
    const privateKey = env.FIREBASE_PRIVATE_KEY.replace(/\\n/g, '\n');
    
    firebaseApp = initializeApp({
      credential: cert({
        projectId: env.FIREBASE_PROJECT_ID,
        clientEmail: env.FIREBASE_CLIENT_EMAIL,
        privateKey,
      }),
      storageBucket: env.FIREBASE_STORAGE_BUCKET,
    });
    logger.info('Firebase Admin initialized successfully');
  } else {
    logger.warn('Firebase credentials missing. Firebase services will not work.');
  }
} else {
  firebaseApp = getApps()[0];
}

export { firebaseApp };
