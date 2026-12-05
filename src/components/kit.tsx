import { HugeiconsIcon, type IconSvgElement } from '@hugeicons/react';
import { ArrowLeft01Icon, Image01Icon, StickerIcon } from '@hugeicons/core-free-icons';
import { useState, type ReactNode } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { renderAvatarDataUri } from '../lib/avatar';
import { getInitials } from '../lib/format';
import { useAppStore } from '../store/useAppStore';

export function Icon({ icon, size = 22, stroke = 1.9 }: { icon: IconSvgElement; size?: number; stroke?: number }) {
  return <HugeiconsIcon icon={icon} size={size} strokeWidth={stroke} aria-hidden="true" />;
}

export function Sticker({
  src,
  alt = '',
  size,
  className = '',
  tilt = 0,
  eager,
  fluid,
}: {
  src: string;
  alt?: string;
  size: number;
  className?: string;
  tilt?: number;
  eager?: boolean;
  fluid?: boolean;
}) {
  const [broken, setBroken] = useState(false);
  if (broken) return null;
  return (
    <img
      src={src}
      alt={alt}
      width={size}
      height={size}
      loading={eager ? 'eager' : 'lazy'}
      decoding="async"
      draggable={false}
      onError={() => setBroken(true)}
      className={`sticker object-contain ${className}`}
      style={{
        width: fluid ? '100%' : size,
        height: fluid ? '100%' : size,
        maxWidth: fluid ? '100%' : undefined,
        maxHeight: fluid ? '100%' : undefined,
        transform: tilt ? `rotate(${tilt}deg)` : undefined,
      }}
    />
  );
}

/** Renders rounded photography for uploaded data URIs and die-cut Sticker cutouts for PNG assets. */
export function ArtThumb({
  src,
  size,
  tilt = 0,
  eager,
  fluid,
  className = '',
  photoClassName = '',
}: {
  src: string;
  size: number;
  tilt?: number;
  eager?: boolean;
  fluid?: boolean;
  className?: string;
  photoClassName?: string;
}) {
  if (src.startsWith('data:')) {
    return (
      <img
        src={src}
        alt=""
        draggable={false}
        className={`rounded-[14px] object-cover ring-2 ring-bone/85 ${photoClassName} ${className}`}
        style={
          photoClassName
            ? tilt
              ? { transform: `rotate(${tilt}deg)` }
              : undefined
            : { width: size, height: size, transform: tilt ? `rotate(${tilt}deg)` : undefined }
        }
      />
    );
  }
  return <Sticker src={src} size={size} tilt={tilt} eager={eager} fluid={fluid} className={className} />;
}

export function Avatar({
  name,
  handle,
  color,
  avatar,
  size = 40,
  ring,
  sticker,
}: {
  name: string;
  handle?: string;
  color: string;
  avatar?: string;
  size?: number;
  ring?: string;
  sticker?: boolean;
}) {
  const uri = avatar ? renderAvatarDataUri(avatar, color, Math.max(88, Math.round(size * 2))) : null;
  return (
    <span
      aria-hidden="true"
      className="inline-grid shrink-0 place-items-center overflow-hidden rounded-full font-display font-extrabold uppercase text-ink"
      style={{
        width: size,
        height: size,
        background: color,
        fontSize: size * 0.42,
        boxShadow: ring
          ? `0 0 0 2.5px ${ring}`
          : sticker
            ? '0 0 0 2.5px #f4eee4, 0 5px 0 rgb(21 18 15 / 0.3)'
            : undefined,
      }}
    >
      {uri ? <img src={uri} alt="" draggable={false} className="h-full w-full object-cover" /> : getInitials(name, handle)}
    </span>
  );
}

export function AvatarStack({
  people,
  size = 30,
  max = 4,
}: {
  people: Array<{ name: string; handle?: string; color: string; avatar?: string }>;
  size?: number;
  max?: number;
}) {
  const shown = people.slice(0, max);
  const extra = people.length - shown.length;
  return (
    <span className="flex items-center" aria-hidden="true">
      {shown.map((p, i) => (
        <span key={(p.handle ?? p.name) + i} style={{ marginLeft: i ? -size * 0.3 : 0 }}>
          <Avatar name={p.name} handle={p.handle} color={p.color} avatar={p.avatar} size={size} ring="#15120f" />
        </span>
      ))}
      {extra > 0 && (
        <span
          className="tnum grid place-items-center rounded-full bg-ink-3 font-mono text-[10px] text-bone"
          style={{ width: size, height: size, marginLeft: -size * 0.3, boxShadow: '0 0 0 2.5px #15120f' }}
        >
          +{extra}
        </span>
      )}
    </span>
  );
}

export function BackButton({ to, label = 'Back' }: { to?: string; label?: string }) {
  const nav = useNavigate();
  return (
    <button
      type="button"
      aria-label={label}
      onClick={() => (to ? nav(to) : window.history.length > 1 ? nav(-1) : nav('/'))}
      className="grid h-11 w-11 shrink-0 place-items-center rounded-full bg-ink-2 text-bone transition-transform active:scale-95"
    >
      <Icon icon={ArrowLeft01Icon} />
    </button>
  );
}

export function AccountButton() {
  const { user } = useAppStore();
  if (user) {
    return (
      <Link to="/me" aria-label="Ur account" className="shrink-0 rounded-full active:scale-95">
        <Avatar name={user.displayName} handle={user.handle} color={user.monogramColor} avatar={user.avatar} size={40} />
      </Link>
    );
  }
  return (
    <Link to="/auth" className="chip shrink-0">
      Join
    </Link>
  );
}

export function PageHead({
  title,
  back,
  right,
  sticky = true,
  immersive = false,
  account = false,
}: {
  title: string;
  back?: string | true;
  right?: ReactNode;
  sticky?: boolean;
  immersive?: boolean;
  account?: boolean;
}) {
  const stickyClass = sticky ? (immersive ? 'stance-sticky-top-immersive' : 'stance-sticky-top') : 'pt-2';
  return (
    <header className={`${stickyClass} flex items-center justify-between gap-3 pb-3`}>
      <div className="flex min-w-0 items-center gap-3">
        {back && <BackButton to={back === true ? undefined : back} />}
        <h1 className="poster min-w-0 truncate text-[26px] sm:text-[32px]">{title}</h1>
      </div>
      {(right || account) && (
        <div className="flex shrink-0 items-center gap-2">
          {right}
          {account && <AccountButton />}
        </div>
      )}
    </header>
  );
}

/** Rubber stamp used for verdicts and locked picks. */
export function Stamp({ children, color = '#15120f', className = '' }: { children: ReactNode; color?: string; className?: string }) {
  return (
    <span
      className={`poster inline-block w-fit -rotate-6 rounded-[10px] border-[3px] px-2.5 pb-0.5 pt-1 text-xl ${className}`}
      style={{ color, borderColor: color }}
    >
      {children}
    </span>
  );
}

export function Empty({ art, title, body, action }: { art: string; title: string; body?: string; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center px-6 py-12 text-center">
      <Sticker src={art} size={96} tilt={-8} />
      <h2 className="poster mt-5 text-3xl">{title}</h2>
      {body && <p className="mt-2 max-w-[30ch] text-dust">{body}</p>}
      {action && <div className="mt-6">{action}</div>}
    </div>
  );
}

/** Who sees what: friends get the uploaded photo, public links fall back to the sticker. */
export function PhotoAudience({ photo, sticker, className = '' }: { photo?: string | null; sticker?: string | null; className?: string }) {
  return (
    <div className={`flex flex-wrap items-center justify-center gap-2 ${className}`} role="note" aria-label="Friends see ur photo. Public links use ur sticker.">
      <span className="chip min-h-8 gap-1.5 px-2.5 font-mono text-[11px]" aria-hidden="true">
        {photo ? <img src={photo} alt="" className="h-5 w-5 rounded-[6px] object-cover" /> : <Icon icon={Image01Icon} size={14} />}
        FRIENDS
      </span>
      <span className="chip min-h-8 gap-1.5 px-2.5 font-mono text-[11px]" aria-hidden="true">
        {sticker ? <img src={sticker} alt="" className="sticker h-5 w-5 object-contain" /> : <Icon icon={StickerIcon} size={14} />}
        PUBLIC
      </span>
    </div>
  );
}
