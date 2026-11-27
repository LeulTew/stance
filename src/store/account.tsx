import { useMemo, type ReactNode } from 'react';
import { ConvexReactClient, useConvexAuth, useQuery } from 'convex/react';
import { ConvexAuthProvider, useAuthActions } from '@convex-dev/auth/react';
import { useSignInWithUsernamePassword, useSignUpWithUsernamePassword } from '@convex-dev/auth/methods/username-password/react';
import { api } from '../../convex/_generated/api';
import { createConvexRemote, watchCircle, withTimeout } from '../lib/convexRemote';
import type { Remote } from '../lib/sync';
import { AppProvider } from './useAppStore';

/** `timedOut`: no answer in time, but the server may still have done it. */
export type AuthResult = { error: string | null; timedOut?: boolean };

export interface AccountBridge {
  /** True until Convex knows whether this device is signed in. */
  loading: boolean;
  authenticated: boolean;
  me: { id: string; handle: string; displayName: string; color: string; createdAt: number; hasRecovery: boolean } | null | undefined;
  remote: (userId: string) => Remote;
  watch: (onChange: () => void) => () => void;
  handleAvailable: (handle: string) => Promise<boolean>;
  signUp: (handle: string, password: string) => Promise<AuthResult>;
  signIn: (handle: string, password: string) => Promise<AuthResult>;
  signOut: () => Promise<void>;
  finishSignUp: (p: { displayName: string; color: string }) => Promise<void>;
  createRecoveryCode: () => Promise<string>;
  createShortLink: (payload: string) => Promise<string>;
  getShortLink: (code: string) => Promise<string | null>;
  resetPassword: (handle: string, code: string, newPassword: string) => Promise<{ error: string | null; newCode?: string }>;
  requestFriend: (handle: string) => Promise<string>;
  respondFriend: (peerId: string, accept: boolean) => Promise<string>;
  removeFriend: (peerId: string) => Promise<string>;
}

const OFFLINE = 'No connection. Try again when u are online.';
const SLOW = 'The server is not answering. Check ur connection and try again.';

type UserError = { error: string; minimumLength?: number; maximumLength?: number; retryAfterMs?: number; cause?: unknown };

/** Plain words for every error the sign-in methods can return. */
export function describeAuthError(e: UserError): string {
  switch (e.error) {
    case 'USERNAME_TAKEN':
      return 'That handle is taken. Try another.';
    case 'USER_NOT_FOUND':
      return 'No account with that handle.';
    case 'INVALID_CREDENTIALS':
      return 'Wrong password.';
    case 'RATE_LIMITED':
      return `Too many tries. Wait ${Math.ceil((e.retryAfterMs ?? 60_000) / 1000)}s and try again.`;
    case 'PASSWORD_TOO_SHORT':
      return `Password needs ${e.minimumLength ?? 10}+ characters.`;
    case 'PASSWORD_TOO_LONG':
      return `Password can be at most ${e.maximumLength ?? 1000} characters.`;
    case 'PASSWORD_TOO_COMMON':
      return 'That password is too common. Pick a harder one.';
    case 'PASSWORD_HAS_SURROUNDING_WHITESPACE':
      return 'No spaces at the start or end of the password.';
    case 'USERNAME_TOO_SHORT':
    case 'USERNAME_TOO_LONG':
    case 'USERNAME_HAS_SURROUNDING_WHITESPACE':
    case 'USERNAME_HAS_INVALID_CHARACTERS':
      return 'Handle can only use a-z, 0-9 and _.';
    default:
      return navigator.onLine ? 'Something went wrong. Try again.' : 'No connection. Try again when u are online.';
  }
}

function Bridge({ client, children }: { client: ConvexReactClient; children: ReactNode }) {
  const { isLoading, isAuthenticated } = useConvexAuth();
  const me = useQuery(api.users.me, isAuthenticated ? {} : 'skip');
  const { signOut } = useAuthActions();
  const { signIn } = useSignInWithUsernamePassword(api.auth);
  const { signUp } = useSignUpWithUsernamePassword(api.auth);

  const account = useMemo<AccountBridge>(
    () => ({
      loading: isLoading || (isAuthenticated && me === undefined),
      authenticated: isAuthenticated,
      me,
      remote: (userId) => createConvexRemote(client, userId),
      watch: (onChange) => watchCircle(client, onChange),
      handleAvailable: (handle) => withTimeout(client.query(api.users.handleAvailable, { handle }), 8000),
      async signUp(handle, password) {
        if (!navigator.onLine) return { error: OFFLINE };
        try {
          const r = await withTimeout(signUp({ username: handle, password }));
          return { error: r.status === 'complete' ? null : describeAuthError(r.userError as UserError) };
        } catch {
          return { error: SLOW, timedOut: true };
        }
      },
      async signIn(handle, password) {
        if (!navigator.onLine) return { error: OFFLINE };
        try {
          const r = await withTimeout(signIn({ username: handle, password }));
          return { error: r.status === 'complete' ? null : describeAuthError(r.userError as UserError) };
        } catch {
          return { error: SLOW };
        }
      },
      signOut,
      async finishSignUp(p) {
        await withTimeout(client.mutation(api.users.finishSignUp, p));
      },
      createRecoveryCode: () => withTimeout(client.mutation(api.recovery.createCode, {})),
      createShortLink: (payload) => withTimeout(client.mutation(api.challenges.create, { payload }), 8000),
      getShortLink: (code) => withTimeout(client.query(api.challenges.get, { code })),
      async resetPassword(handle, code, newPassword) {
        if (!navigator.onLine) return { error: OFFLINE };
        try {
          const r = await withTimeout(client.mutation(api.recovery.resetPassword, { handle, code, newPassword }));
          if (r.ok) return { error: null, newCode: r.newCode };
          return { error: /^[A-Z_]+$/.test(r.error) ? describeAuthError({ error: r.error }) : r.error };
        } catch {
          return { error: SLOW };
        }
      },
      requestFriend: (handle) => withTimeout(client.mutation(api.friends.request, { handle })),
      respondFriend: (peerId, accept) => withTimeout(client.mutation(api.friends.respond, { peerId, accept })),
      removeFriend: (peerId) => withTimeout(client.mutation(api.friends.remove, { peerId })),
    }),
    [client, isLoading, isAuthenticated, me, signIn, signUp, signOut]
  );

  return <AppProvider account={account}>{children}</AppProvider>;
}

const CONVEX_URL = import.meta.env.VITE_CONVEX_URL as string | undefined;
const client = CONVEX_URL ? new ConvexReactClient(CONVEX_URL) : null;

/** Accounts when a Convex deployment is configured; otherwise guest mode on this device. */
export function AccountProvider({ children }: { children: ReactNode }) {
  if (!client) return <AppProvider account={null}>{children}</AppProvider>;
  return (
    <ConvexAuthProvider client={client} api={api.auth}>
      <Bridge client={client}>{children}</Bridge>
    </ConvexAuthProvider>
  );
}
