import { setupConvexAuth } from '@convex-dev/auth/server';
import { setupUsernamePassword } from '@convex-dev/auth/methods/username-password/server';
import { components, internal } from './_generated/api';

/** Session and token lifetimes shared across password and Telegram auth flows. */
export const AUTH_SESSION_CONFIG = {
  accessTokenTtlSeconds: 60,
  // Players come back after days away; keep them signed in for a month of inactivity.
  refreshInactivityTimeoutSeconds: 30 * 24 * 60 * 60,
  sessionMaxLifetimeSeconds: 90 * 24 * 60 * 60,
} as const;

const auth = setupConvexAuth({
  component: components.auth,
  ...AUTH_SESSION_CONFIG,
});

export const { signOut, refreshSession, isAuthenticated } = auth;

/** Handle + password accounts. The handle is the username, so no email is needed. */
export const { signUpWithUsernamePassword, signInWithUsernamePassword, changePassword } = setupUsernamePassword(auth, {
  component: components.authPassword,
  usernameComponent: components.authUsername,
}).attachUserCallbacks({ createUser: internal.users.createUser });
