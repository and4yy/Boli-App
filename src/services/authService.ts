import {
  GoogleAuthProvider,
  onAuthStateChanged,
  signInWithPopup,
  User,
} from 'firebase/auth';
import { auth } from '../firebase';

const provider = new GoogleAuthProvider();
provider.setCustomParameters({
  prompt: 'select_account',
});

export const initAuth = (onAuthChanged: (user: User | null) => void) => {
  return onAuthStateChanged(auth, (user: User | null) => {
    onAuthChanged(user);
  });
};

export const googleSignIn = async (): Promise<User> => {
  try {
    const result = await signInWithPopup(auth, provider);
    return result.user;
  } catch (err: any) {
    if (err?.code === 'auth/popup-blocked') {
      throw new Error(
        'Google Sign-In popup was blocked by your browser. Please allow popups and try again.'
      );
    }
    if (err?.code === 'auth/popup-closed-by-user') {
      throw new Error('Google Sign-In was cancelled before completing.');
    }
    throw err;
  }
};

export const getCurrentUser = (): User | null => {
  return auth.currentUser;
};

export const logout = async (): Promise<void> => {
  await auth.signOut();
};
