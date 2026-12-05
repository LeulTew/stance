import { GuessedAlert } from '../components/GuessedAlert';
import {
  ArrowRight01Icon,
  Cancel01Icon,
  Copy01Icon,
  QrCodeIcon,
  Search01Icon,
  Share08Icon,
  Tick02Icon,
  UserAdd01Icon,
} from '@hugeicons/core-free-icons';
import QRCode from 'qrcode';
import { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { toast } from 'sonner';
import { FriendFilterBar } from '../components/FriendFilterBar';
import { SegmentedTabs, type SegmentedOption } from '../components/SegmentedTabs';
import { Avatar, Empty, Icon, PageHead } from '../components/kit';
import { formatPlural, sanitizeHandle } from '../lib/format';
import { resolveFriendScope, type CategoryFilterId, type PackFilterId } from '../lib/friendFilters';
import { extractHandleOrQuery, resolveInviteShareUrl } from '../lib/friendSearch';
import { computeComparison } from '../lib/insights';
import { copyTextSafe, shareLink } from '../lib/share';
import { buildTelegramMiniAppUrl, getRuntime, hasTelegramBotConfig } from '../lib/runtime';
import { haptic } from '../lib/telegram';
import { useAppStore } from '../store/useAppStore';
import type { FriendRecord, FriendSearchResult } from '../types/stance';

type Tab = 'circle' | 'requests' | 'add';

function matchTone(pct: number | null) {
  if (pct === null) return 'text-dust';
  return pct >= 60 ? 'text-volt' : pct < 40 ? 'text-hot' : 'text-bone';
}

/** One person row: face, name, handle, and whatever goes on the right. */
function PersonRow({ f, sub, children }: { f: FriendRecord; sub: string; children: React.ReactNode }) {
  return (
    <li className="flex min-h-[72px] items-center gap-3 rounded-[22px] bg-ink-2 p-3">
      <Avatar
        name={f.profile.displayName}
        handle={f.profile.handle}
        color={f.profile.monogramColor}
        avatar={f.profile.avatar}
        size={46}
      />
      <span className="min-w-0 flex-1">
        <span className="block font-semibold [overflow-wrap:anywhere]">{f.profile.displayName}</span>
        <span className="flex flex-wrap items-center gap-x-2 font-mono text-xs text-dust [overflow-wrap:anywhere]">
          <span>@{f.profile.handle}</span>
          <span>{sub}</span>
        </span>
      </span>
      {children}
    </li>
  );
}

export function FriendsPage() {
  const {
    user,
    authState,
    sync,
    friends,
    friendSuggestions,
    stances,
    packs,
    allQuestions,
    customQuestions,
    refreshCircle,
    refreshSuggestions,
    searchFriends,
    addFriendByHandle,
    acceptFriend,
    declineFriend,
    removeFriend,
  } = useAppStore();
  const [params, setParams] = useSearchParams();
  const invitedBy = sanitizeHandle(params.get('add') ?? '');
  const incoming = friends.filter((f) => f.status === 'pending_incoming');
  const outgoing = friends.filter((f) => f.status === 'pending_outgoing');
  const raw = params.get('tab');
  const requested: Tab | null = raw === 'circle' || raw === 'requests' || raw === 'add' ? raw : null;
  const tab: Tab = requested ?? (invitedBy ? 'add' : incoming.length ? 'requests' : 'circle');

  const acceptedFriends = useMemo(() => friends.filter((f) => f.status === 'accepted'), [friends]);
  const circleStanceSets = useMemo(() => [stances, ...acceptedFriends.map((f) => f.stances)], [stances, acceptedFriends]);
  const { packScopes, activePack, categoryScopes, activeCat, scopedQuestions, scopedIds } = useMemo(
    () =>
      resolveFriendScope({
        rawPack: params.get('pack'),
        rawCat: params.get('cat'),
        packs,
        allQuestions,
        customQuestions,
        stanceSets: circleStanceSets,
      }),
    [params, packs, allQuestions, customQuestions, circleStanceSets]
  );

  const setTab = (t: Tab) => setParams(new URLSearchParams({ tab: t }), { replace: true });
  const setScope = (nextPack: PackFilterId, nextCat: CategoryFilterId) => {
    const next = new URLSearchParams({ tab: 'circle' });
    if (nextPack !== 'all') next.set('pack', nextPack);
    if (nextCat !== 'all') next.set('cat', nextCat);
    setParams(next, { replace: true });
  };

  const [handleInput, setHandleInput] = useState(invitedBy);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [working, setWorking] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [searchResults, setSearchResults] = useState<FriendSearchResult[]>([]);
  const [searching, setSearching] = useState(false);
  const [showQr, setShowQr] = useState(false);
  const [qrDataUrl, setQrDataUrl] = useState<string | null>(null);

  useEffect(() => {
    if (invitedBy) setHandleInput(invitedBy);
  }, [invitedBy]);

  useEffect(() => {
    if (authState === 'signedIn' && sync.online) void refreshCircle();
  }, [authState, sync.online, refreshCircle]);

  useEffect(() => {
    if (authState !== 'signedIn' || !sync.online) return;
    if (tab === 'add' || acceptedFriends.length < 4) {
      void refreshSuggestions();
    }
  }, [authState, sync.online, tab, acceptedFriends.length, refreshSuggestions]);

  const parsedInput = useMemo(() => extractHandleOrQuery(handleInput), [handleInput]);

  useEffect(() => {
    if (tab !== 'add' || authState !== 'signedIn' || !sync.online) {
      setSearchResults([]);
      setSearching(false);
      return;
    }
    const cleanQ = parsedInput.searchQuery;
    if (cleanQ.length < 2) {
      setSearchResults([]);
      setSearching(false);
      return;
    }
    let cancelled = false;
    setSearching(true);
    const timer = window.setTimeout(() => {
      void searchFriends(cleanQ).then((rows) => {
        if (cancelled) return;
        setSearchResults(rows);
        setSearching(false);
      });
    }, 210);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [tab, authState, sync.online, parsedInput.searchQuery, searchFriends]);

  useEffect(() => {
    if (!showQr || !user) return;
    let active = true;
    const qrTarget = resolveInviteShareUrl(user.handle, location.origin);
    void QRCode.toDataURL(qrTarget, {
      width: 240,
      margin: 1,
      color: { dark: '#15120f', light: '#f4eee4' },
    })
      .then((url) => {
        if (active) setQrDataUrl(url);
      })
      .catch(() => {
        if (active) setQrDataUrl(null);
      });
    return () => {
      active = false;
    };
  }, [showQr, user]);

  const scopedFiltered = activePack !== 'all' || activeCat !== 'all';

  const circle = useMemo(
    () =>
      acceptedFriends
        .map((f) => {
          const c = computeComparison({
            myStances: stances,
            targetName: f.profile.displayName,
            targetHandle: f.profile.handle,
            targetColor: f.profile.monogramColor,
            targetStances: f.stances,
            questionPool: allQuestions,
            focusQuestionIds: scopedIds,
          });
          const answeredInScope = scopedQuestions.filter((q) => Boolean(f.stances[q.id])).length;
          const fullScope = !scopedFiltered || answeredInScope >= scopedQuestions.length;
          return {
            f,
            pct: c.overlapCount && fullScope ? c.matchPercent : null,
            shared: c.overlapCount,
            answeredInScope,
          };
        })
        .sort((a, b) => (b.pct ?? -1) - (a.pct ?? -1) || b.shared - a.shared || b.answeredInScope - a.answeredInScope),
    [acceptedFriends, stances, allQuestions, scopedIds, scopedQuestions, scopedFiltered]
  );
  // The search box only shows for big circles; ignore a leftover search once it is gone.
  const q = circle.length > 6 ? query.trim().toLowerCase().replace(/^@/, '') : '';
  const shown = q ? circle.filter(({ f }) => f.profile.displayName.toLowerCase().includes(q) || f.profile.handle.includes(q)) : circle;

  const add = async (e: React.FormEvent) => {
    e.preventDefault();
    const targetHandle = sanitizeHandle(parsedInput.searchQuery);
    if (!targetHandle) return setError('Type their @handle or paste an invite link');
    setBusy(true);
    const res = await addFriendByHandle(targetHandle);
    setBusy(false);
    if (!res.ok) return setError(res.message);
    // Close the keyboard: the field is done, and a lingering focus kept the dock hidden.
    (document.activeElement as HTMLElement | null)?.blur?.();
    if (getRuntime().isTma) haptic('success');
    toast.success(res.message);
    setHandleInput('');
    setSearchResults([]);
    setError(null);
    setTab(res.result === 'friends' ? 'circle' : 'requests');
  };

  const act = async (id: string, fn: (id: string) => Promise<void>, done: string) => {
    setWorking(id);
    try {
      await fn(id);
      if (getRuntime().isTma) haptic('success');
      toast.success(done);
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setWorking(null);
    }
  };

  const addSuggested = async (profileId: string, suggestedHandle: string) => {
    setWorking(profileId);
    try {
      const res = await addFriendByHandle(suggestedHandle);
      if (!res.ok) {
        toast.error(res.message);
        return;
      }
      if (getRuntime().isTma) haptic('success');
      toast.success(res.message);
      setSearchResults((prev) =>
        prev.map((row) =>
          row.profile.id === profileId
            ? { ...row, relationship: res.result === 'friends' ? 'accepted' : 'pending_outgoing' }
            : row,
        ),
      );
    } finally {
      setWorking(null);
    }
  };

  const webInviteUrl = user ? `${location.origin}/i/${user.handle}` : location.origin;
  const tgInviteUrl = user && hasTelegramBotConfig() ? buildTelegramMiniAppUrl(`i_${user.handle}`) : null;
  const inviteUrl = getRuntime().isTma && tgInviteUrl ? tgInviteUrl : webInviteUrl;
  const inviteText = user
    ? tgInviteUrl && inviteUrl !== webInviteUrl
      ? `Add me on Stance, I'm @${user.handle}. I wanna know where u stand?\n\nWeb: ${webInviteUrl}`
      : tgInviteUrl
        ? `Add me on Stance, I'm @${user.handle}. I wanna know where u stand?\n\nTelegram: ${tgInviteUrl}`
        : `Add me on Stance, I'm @${user.handle}. I wanna know where u stand?`
    : 'I wanna know where u stand?';
  const shareInvite = () => shareLink({ url: inviteUrl, text: inviteText });
  const copyHandle = async () => {
    if (!user) return;
    if (await copyTextSafe(`@${user.handle}`)) {
      toast.success('Handle copied');
    } else {
      toast.error('Could not copy');
    }
  };

  const tabs: Array<SegmentedOption<Tab>> = [
    { value: 'circle', label: 'Circle', count: circle.length },
    { value: 'requests', label: 'Requests', badge: incoming.length, badgeSrText: ' new' },
    { value: 'add', label: 'Add' },
  ];

  return (
    <div>
      <PageHead title="Friends" account />

      <GuessedAlert className="mb-4" />

      <SegmentedTabs<Tab>
        mode="group"
        ariaLabel="Friends sections"
        options={tabs}
        value={tab}
        onChange={setTab}
        className="mb-6"
      />

      {tab === 'circle' && (
        <section aria-label="Ur circle">
          {circle.length === 0 ? (
            <Empty
              art="/assets/obj/couch-and-lamp.png"
              title="Nobody here yet"
              body="Add a handle or send ur link."
              action={
                <button type="button" onClick={() => setTab('add')} className="btn btn-volt">
                  <Icon icon={UserAdd01Icon} size={20} /> Add friends
                </button>
              }
            />
          ) : (
            <>
              {circle.length > 6 && (
                <label className="relative mb-3 block">
                  <span className="sr-only">Find a friend</span>
                  <span className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-dust">
                    <Icon icon={Search01Icon} size={18} />
                  </span>
                  <input className="field pl-11" placeholder="Find a friend" value={query} onChange={(e) => setQuery(e.target.value)} autoCapitalize="none" autoCorrect="off" spellCheck={false} />
                </label>
              )}
              <FriendFilterBar
                packScopes={packScopes}
                activePack={activePack}
                categoryScopes={categoryScopes}
                activeCat={activeCat}
                onPackChange={(nextPack) => setScope(nextPack, 'all')}
                onCategoryChange={(nextCat) => setScope(activePack, nextCat)}
                packAriaLabel="Filter circle by pack"
                categoryAriaLabel="Filter circle by category"
                className="mb-4"
              />
              <ul className="space-y-2">
                {shown.map(({ f, pct, shared, answeredInScope }) => {
                  const nextQuery = new URLSearchParams();
                  if (activePack !== 'all') nextQuery.set('pack', activePack);
                  if (activeCat !== 'all') nextQuery.set('cat', activeCat);
                  const suffix = nextQuery.toString() ? `?${nextQuery.toString()}` : '';
                  return (
                    <li key={f.profile.id}>
                      <Link to={`/friends/${f.profile.handle}${suffix}`} className="lift flex min-h-[76px] items-center gap-3 rounded-[22px] bg-ink-2 px-3 py-3">
                        <Avatar
                          name={f.profile.displayName}
                          handle={f.profile.handle}
                          color={f.profile.monogramColor}
                          avatar={f.profile.avatar}
                          size={48}
                        />
                        <span className="min-w-0 flex-1">
                          <span className="block font-semibold [overflow-wrap:anywhere]">{f.profile.displayName}</span>
                          <span className="tnum flex flex-wrap items-center gap-x-2 text-xs text-dust [overflow-wrap:anywhere]">
                            <span className="font-mono">@{f.profile.handle}</span>
                            {shared > 0 && <span>{shared} shared</span>}
                            <span>{answeredInScope}/{scopedQuestions.length}</span>
                          </span>
                        </span>
                        <span className={`poster tnum shrink-0 text-4xl ${matchTone(pct)}`}>
                          {pct === null ? '?' : `${pct}%`}
                          <span className="sr-only">
                            {pct === null
                              ? shared > 0
                                ? ' finish filter to unlock percentage'
                                : ' no shared picks yet'
                              : ' match'}
                          </span>
                        </span>
                        <Icon icon={ArrowRight01Icon} size={18} />
                      </Link>
                    </li>
                  );
                })}
                {shown.length === 0 && <li className="py-6 text-center text-dust">No friend matches “{query}”.</li>}
              </ul>
              {scopedFiltered && (
                <p className="mt-4 text-center text-sm text-dust">
                  % unlocks once they finish every question in this filter.
                </p>
              )}
              {circle.length < 3 && friendSuggestions.length > 0 && (
                <div className="mt-6 rounded-[28px] bg-ink-2 p-3.5">
                  <div className="flex items-center justify-between gap-2">
                    <h2 className="poster text-xl">People u may know</h2>
                    <button type="button" onClick={() => setTab('add')} className="text-xs font-semibold text-volt">
                      See all ({friendSuggestions.length})
                    </button>
                  </div>
                  <div className="mt-3 flex items-center justify-between gap-3">
                    <div className="flex min-w-0 items-center gap-2.5">
                      <Avatar
                        name={friendSuggestions[0].profile.displayName}
                        handle={friendSuggestions[0].profile.handle}
                        color={friendSuggestions[0].profile.monogramColor}
                        avatar={friendSuggestions[0].profile.avatar}
                        size={40}
                      />
                      <span className="min-w-0">
                        <span className="block text-sm font-semibold [overflow-wrap:anywhere]">{friendSuggestions[0].profile.displayName}</span>
                        <span className="flex flex-wrap items-center gap-x-2 font-mono text-xs text-dust [overflow-wrap:anywhere]">
                          <span>@{friendSuggestions[0].profile.handle}</span>
                          <span>{formatPlural(friendSuggestions[0].mutualCount, 'mutual')}</span>
                        </span>
                      </span>
                    </div>
                    <button
                      type="button"
                      disabled={working === friendSuggestions[0].profile.id}
                      onClick={() => void addSuggested(friendSuggestions[0].profile.id, friendSuggestions[0].profile.handle)}
                      className="btn btn-volt min-h-11 shrink-0 rounded-[14px] px-4 text-sm font-semibold"
                    >
                      Add
                    </button>
                  </div>
                </div>
              )}
            </>
          )}
        </section>
      )}

      {tab === 'requests' && (
        <section aria-label="Requests" className="space-y-8">
          {incoming.length === 0 && outgoing.length === 0 && (
            <Empty art="/assets/obj/wrapped-gift.png" title="No requests" />
          )}
          {incoming.length > 0 && (
            <div>
              <h2 className="poster mb-3 text-2xl">Wants in</h2>
              <ul className="space-y-2">
                {incoming.map((f) => (
                  <PersonRow key={f.profile.id} f={f} sub="wants to be friends">
                    <button type="button" disabled={working === f.profile.id} aria-label={`Accept ${f.profile.displayName}`} onClick={() => act(f.profile.id, acceptFriend, `U and @${f.profile.handle} are friends`)} className="grid h-11 w-11 place-items-center rounded-full bg-volt text-ink active:scale-95 disabled:opacity-50">
                      <Icon icon={Tick02Icon} />
                    </button>
                    <button type="button" disabled={working === f.profile.id} aria-label={`Decline ${f.profile.displayName}`} onClick={() => act(f.profile.id, declineFriend, 'Request declined')} className="grid h-11 w-11 place-items-center rounded-full bg-ink-3 active:scale-95 disabled:opacity-50">
                      <Icon icon={Cancel01Icon} />
                    </button>
                  </PersonRow>
                ))}
              </ul>
            </div>
          )}
          {outgoing.length > 0 && (
            <div>
              <h2 className="poster mb-3 text-2xl">Sent</h2>
              <ul className="space-y-2">
                {outgoing.map((f) => (
                  <PersonRow key={f.profile.id} f={f} sub="waiting">
                    <button type="button" disabled={working === f.profile.id} aria-label={`Cancel request to @${f.profile.handle}`} onClick={() => act(f.profile.id, removeFriend, 'Request cancelled')} className="min-h-11 rounded-full bg-ink-3 px-4 text-sm font-semibold active:scale-95 disabled:opacity-50">
                      Cancel
                    </button>
                  </PersonRow>
                ))}
              </ul>
            </div>
          )}
        </section>
      )}

      {tab === 'add' && (
        <section aria-label="Add friends" className="space-y-6">
          <form onSubmit={add} noValidate>
            <label htmlFor="add-handle" className="mb-2 block text-sm font-semibold text-dust">
              {invitedBy ? `@${invitedBy} invited u. Add them:` : 'Name, @handle, or invite link'}
            </label>
            <div className="flex gap-2">
              <div className="relative min-w-0 flex-1">
                <span className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-dust">
                  <Icon icon={Search01Icon} size={18} />
                </span>
                <input
                  id="add-handle"
                  className="field pl-11"
                  value={handleInput}
                  onChange={(e) => {
                    const nextRaw = e.target.value;
                    const parsed = extractHandleOrQuery(nextRaw);
                    if (parsed.extractedHandle) {
                      setHandleInput(parsed.extractedHandle);
                      toast.success(`Found @${parsed.extractedHandle}`);
                    } else {
                      setHandleInput(nextRaw);
                    }
                    setError(null);
                  }}
                  autoCapitalize="none"
                  autoCorrect="off"
                  spellCheck={false}
                  enterKeyHint="search"
                  placeholder="Name or @handle"
                  aria-invalid={Boolean(error)}
                  aria-describedby={error ? 'add-err' : undefined}
                />
              </div>
              <button type="submit" disabled={busy} className="btn btn-volt shrink-0 px-5">
                {busy ? 'One sec' : 'Add'}
              </button>
            </div>
            {error && (
              <p id="add-err" role="alert" className="mt-2 text-sm text-hot">
                {error}
              </p>
            )}
          </form>

          {parsedInput.searchQuery.length >= 2 && (
            <section aria-labelledby="search-res-h" className="space-y-2.5">
              <div className="flex items-baseline justify-between gap-2">
                <h2 id="search-res-h" className="poster text-2xl">Matches</h2>
                <span className="text-xs font-medium text-dust">
                  {searching ? 'Searching' : formatPlural(searchResults.length, 'person', 'people')}
                </span>
              </div>
              {searchResults.length > 0 ? (
                <ul className="space-y-2">
                  {searchResults.map((r) => {
                    const isBusy = working === r.profile.id;
                    const subParts = [`@${r.profile.handle}`];
                    if (r.mutualCount > 0) subParts.push(formatPlural(r.mutualCount, 'mutual'));
                    if (r.sharedQuestionsCount > 0) subParts.push(formatPlural(r.sharedQuestionsCount, 'shared'));
                    return (
                      <li key={r.profile.id} className="flex min-h-[72px] items-center gap-3 rounded-[26px] bg-ink-2 p-3">
                        <Avatar
                          name={r.profile.displayName}
                          handle={r.profile.handle}
                          color={r.profile.monogramColor}
                          avatar={r.profile.avatar}
                          size={46}
                        />
                        <span className="min-w-0 flex-1">
                          <span className="block truncate font-semibold" dir="auto">{r.profile.displayName}</span>
                          <span className="mt-0.5 flex flex-wrap gap-1">
                            {subParts.map((part) => (
                              <span key={part} className="rounded-full bg-ink-3 px-2 py-0.5 font-mono text-[11px] text-dust">
                                {part}
                              </span>
                            ))}
                          </span>
                        </span>
                        {r.relationship === 'accepted' ? (
                          <Link
                            to={`/friends/${r.profile.handle}`}
                            className="inline-flex min-h-11 shrink-0 items-center rounded-[14px] bg-ink-3 px-3.5 text-sm font-semibold text-volt"
                          >
                            Friends
                          </Link>
                        ) : r.relationship === 'pending_outgoing' ? (
                          <span className="inline-flex min-h-11 shrink-0 items-center rounded-[14px] bg-ink-3 px-3.5 text-sm font-semibold text-dust">
                            Sent
                          </span>
                        ) : r.relationship === 'pending_incoming' ? (
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => void addSuggested(r.profile.id, r.profile.handle)}
                            className="btn btn-volt min-h-11 shrink-0 rounded-[14px] px-4 text-sm font-semibold disabled:opacity-50"
                          >
                            {isBusy ? 'One sec' : 'Accept'}
                          </button>
                        ) : (
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => void addSuggested(r.profile.id, r.profile.handle)}
                            className="btn btn-volt min-h-11 shrink-0 rounded-[14px] px-4 text-sm font-semibold disabled:opacity-50"
                          >
                            {isBusy ? 'Sending' : 'Add'}
                          </button>
                        )}
                      </li>
                    );
                  })}
                </ul>
              ) : !searching ? (
                <p className="rounded-[18px] bg-ink-2 px-4 py-3 text-sm text-dust">
                  No match for &ldquo;{parsedInput.searchQuery}&rdquo;.
                </p>
              ) : null}
            </section>
          )}

          {friendSuggestions.length > 0 && (
            <section aria-labelledby="mutuals-h" className="space-y-3">
              <h2 id="mutuals-h" className="poster text-2xl">People u may know</h2>
              <ul className="space-y-2">
                {friendSuggestions.map((s) => {
                  const mutualText =
                    s.mutualNames.length > 0
                      ? `${formatPlural(s.mutualCount, 'mutual')} (${s.mutualNames.join(', ')})`
                      : formatPlural(s.mutualCount, 'mutual');
                  const sharedText = s.sharedQuestionsCount > 0 ? `, ${formatPlural(s.sharedQuestionsCount, 'shared pick')}` : '';
                  const isBusy = working === s.profile.id;
                  return (
                    <li key={s.profile.id} className="flex min-h-[72px] items-center gap-3 rounded-[26px] bg-ink-2 p-3">
                      <Avatar
                        name={s.profile.displayName}
                        handle={s.profile.handle}
                        color={s.profile.monogramColor}
                        avatar={s.profile.avatar}
                        size={46}
                      />
                      <span className="min-w-0 flex-1">
                        <span className="block font-semibold [overflow-wrap:anywhere]" dir="auto">{s.profile.displayName}</span>
                        <span className="block font-mono text-xs text-dust [overflow-wrap:anywhere]">@{s.profile.handle}</span>
                        <span className="block text-xs text-dust [overflow-wrap:anywhere]">{mutualText}{sharedText}</span>
                      </span>
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => void addSuggested(s.profile.id, s.profile.handle)}
                        className="btn btn-volt min-h-11 shrink-0 rounded-[14px] px-4 text-sm font-semibold disabled:opacity-50"
                      >
                        {isBusy ? 'Sending' : 'Add'}
                      </button>
                    </li>
                  );
                })}
              </ul>
            </section>
          )}

          {user && (
            <div className="rounded-[30px] bg-ink-2 p-3.5">
              <p className="text-sm font-semibold text-dust">Or let them add u</p>
              <p className="mt-1 font-mono text-2xl [overflow-wrap:anywhere]">@{user.handle}</p>
              <div className="mt-3 grid grid-cols-3 gap-2">
                <button type="button" onClick={() => void copyHandle()} className="btn btn-ghost px-3 text-sm">
                  <Icon icon={Copy01Icon} size={18} />
                  <span>Copy</span>
                </button>
                <button
                  type="button"
                  aria-expanded={showQr}
                  onClick={() => {
                    if (getRuntime().isTma) haptic('tap');
                    setShowQr((v) => !v);
                  }}
                  className={`btn px-3 text-sm ${showQr ? 'btn-volt' : 'btn-ghost'}`}
                >
                  <Icon icon={QrCodeIcon} size={18} />
                  <span>QR</span>
                </button>
                <button type="button" onClick={() => void shareInvite()} className="btn btn-volt px-3 text-sm">
                  <Icon icon={Share08Icon} size={18} />
                  <span>Invite</span>
                </button>
              </div>
              {showQr && qrDataUrl && (
                <div className="mt-4 flex flex-col items-center rounded-[16px] bg-bone p-4 text-ink">
                  <img src={qrDataUrl} alt={`QR invite for @${user.handle}`} width={196} height={196} className="rounded-xl" />
                  <p className="mt-2 font-mono text-xs font-bold">@{user.handle}</p>
                </div>
              )}
            </div>
          )}
        </section>
      )}
    </div>
  );
}
