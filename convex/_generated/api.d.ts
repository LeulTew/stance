/* eslint-disable */
/**
 * Generated `api` utility.
 *
 * THIS CODE IS AUTOMATICALLY GENERATED.
 *
 * To regenerate, run `npx convex dev`.
 * @module
 */

import type * as analytics from "../analytics.js";
import type * as auth from "../auth.js";
import type * as bot from "../bot.js";
import type * as challenges from "../challenges.js";
import type * as circle from "../circle.js";
import type * as friends from "../friends.js";
import type * as guesses from "../guesses.js";
import type * as link from "../link.js";
import type * as questions from "../questions.js";
import type * as recovery from "../recovery.js";
import type * as rules from "../rules.js";
import type * as stacks from "../stacks.js";
import type * as stances from "../stances.js";
import type * as telegram from "../telegram.js";
import type * as users from "../users.js";

import type {
  ApiFromModules,
  FilterApi,
  FunctionReference,
} from "convex/server";

declare const fullApi: ApiFromModules<{
  analytics: typeof analytics;
  auth: typeof auth;
  bot: typeof bot;
  challenges: typeof challenges;
  circle: typeof circle;
  friends: typeof friends;
  guesses: typeof guesses;
  link: typeof link;
  questions: typeof questions;
  recovery: typeof recovery;
  rules: typeof rules;
  stacks: typeof stacks;
  stances: typeof stances;
  telegram: typeof telegram;
  users: typeof users;
}>;

/**
 * A utility for referencing Convex functions in your app's public API.
 *
 * Usage:
 * ```js
 * const myFunctionReference = api.myModule.myFunction;
 * ```
 */
export declare const api: FilterApi<
  typeof fullApi,
  FunctionReference<any, "public">
>;

/**
 * A utility for referencing Convex functions in your app's internal API.
 *
 * Usage:
 * ```js
 * const myFunctionReference = internal.myModule.myFunction;
 * ```
 */
export declare const internal: FilterApi<
  typeof fullApi,
  FunctionReference<any, "internal">
>;

export declare const components: {
  auth: import("@convex-dev/auth/_generated/component.js").ComponentApi<"auth">;
  authPassword: import("@convex-dev/auth/components/password/_generated/component.js").ComponentApi<"authPassword">;
  authUsername: import("@convex-dev/auth/components/username/_generated/component.js").ComponentApi<"authUsername">;
};
