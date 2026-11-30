from http.server import BaseHTTPRequestHandler
import hmac
import io
import json
import os
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont

W = 1080
H = 1350

INK = (21, 18, 15)
INK_2 = (31, 27, 22)
INK_3 = (43, 38, 33)
LINE = (58, 51, 44)
BONE = (244, 238, 228)
BONE_SINK = (196, 188, 174)
DUST = (173, 163, 149)
VOLT = (214, 248, 74)
VOLT_SINK = (138, 166, 11)
VOLT_DOT = (194, 228, 58)
HOT = (255, 90, 71)
ORANGE = (255, 154, 46)
SKY = (92, 168, 255)
MINT = (78, 232, 173)

PALETTE = [VOLT, ORANGE, SKY, HOT, MINT]
FONTS_DIR = Path(__file__).resolve().parent / "fonts"

PERIOD_ALIASES = {
    "DAILY PULSE": "TODAY",
    "ON-DEMAND REPORT": "RIGHT NOW",
    "LIVE SNAPSHOT": "RIGHT NOW",
}


def _load_font(filename: str, size: int, weight: int | None = None) -> ImageFont.FreeTypeFont | ImageFont.ImageFont:
    path = FONTS_DIR / filename
    try:
        font = ImageFont.truetype(str(path), size=size)
        if weight is not None:
            try:
                font.set_variation_by_axes([weight])
            except Exception:
                pass
        return font
    except Exception:
        return ImageFont.load_default()


def _fonts():
    return {
        "eyebrow": _load_font("mono.woff2", 20, 600),
        "title": _load_font("display.woff2", 92, 850),
        "h2": _load_font("display.woff2", 42, 850),
        "hero_kpi": _load_font("display.woff2", 122, 850),
        "kpi": _load_font("display.woff2", 64, 850),
        "body_b": _load_font("sans.woff2", 24, 700),
        "body": _load_font("sans.woff2", 22, 500),
        "small": _load_font("sans.woff2", 19, 500),
        "small_b": _load_font("sans.woff2", 19, 700),
        "mono": _load_font("mono.woff2", 21, 500),
        "mono_sm": _load_font("mono.woff2", 17, 600),
    }


def _truncate(text: str, max_len: int) -> str:
    s = str(text or "").strip()
    return s if len(s) <= max_len else s[: max(1, max_len - 1)].rstrip() + "…"


def _text_size(draw: ImageDraw.ImageDraw, text: str, font) -> tuple[int, int, int, int]:
    return draw.textbbox((0, 0), text, font=font)


def _draw_text_centered_y(draw: ImageDraw.ImageDraw, x: int, cy: int, text: str, font, fill):
    l, t, r, b = _text_size(draw, text, font)
    th = b - t
    draw.text((x - l, cy - th // 2 - t), text, font=font, fill=fill)


def _draw_text_right(draw: ImageDraw.ImageDraw, right_x: int, y: int, text: str, font, fill):
    l, _, r, _ = _text_size(draw, text, font)
    draw.text((right_x - (r - l), y), text, font=font, fill=fill)


def _draw_pill(
    draw: ImageDraw.ImageDraw,
    x: int,
    y: int,
    text: str,
    font,
    bg,
    fg,
    pad_x: int = 18,
    height: int = 38,
) -> int:
    l, t, r, b = _text_size(draw, text, font)
    tw = r - l
    th = b - t
    w = tw + pad_x * 2
    draw.rounded_rectangle([x, y, x + w, y + height], radius=height // 2, fill=bg)
    draw.text((x + pad_x - l, y + (height - th) // 2 - t), text, font=font, fill=fg)
    return w


def _draw_chip_row(draw: ImageDraw.ImageDraw, x: int, y: int, chips: list[tuple[str, str, tuple[int, int, int]]], f):
    cx = x
    for num_txt, label_txt, accent in chips:
        nb = _text_size(draw, num_txt, f["mono_sm"])
        lb = _text_size(draw, label_txt, f["small"])
        nw = nb[2] - nb[0]
        lw = lb[2] - lb[0]
        chip_w = 18 + nw + 10 + lw + 18
        chip_h = 38
        draw.rounded_rectangle([cx, y, cx + chip_w, y + chip_h], radius=19, fill=INK_2)
        _draw_text_centered_y(draw, cx + 18, y + chip_h // 2, num_txt, f["mono_sm"], accent)
        _draw_text_centered_y(draw, cx + 18 + nw + 10, y + chip_h // 2, label_txt, f["small"], BONE)
        cx += chip_w + 10


def _draw_sink_block(
    draw: ImageDraw.ImageDraw,
    x: int,
    y: int,
    w: int,
    h: int,
    radius: int,
    fill: tuple[int, int, int],
    sink_fill: tuple[int, int, int],
    sink: int = 7,
):
    draw.rounded_rectangle([x, y + sink, x + w, y + h + sink], radius=radius, fill=sink_fill)
    draw.rounded_rectangle([x, y, x + w, y + h], radius=radius, fill=fill)


def _draw_halftone_corner(draw: ImageDraw.ImageDraw, x: int, y: int, w: int, h: int, dot_fill: tuple[int, int, int]):
    step = 18
    start_x = x + w - 150
    start_y = y + 18
    for gy in range(start_y, y + h - 56, step):
        for gx in range(start_x, x + w - 20, step):
            if (gx - start_x) + (gy - start_y) * 0.4 > 40:
                draw.ellipse([gx - 2, gy - 2, gx + 2, gy + 2], fill=dot_fill)


def _bar_color(pct: float) -> tuple[int, int, int]:
    if pct >= 70:
        return VOLT
    if pct >= 45:
        return ORANGE
    return HOT


def _draw_footer(draw: ImageDraw.ImageDraw, f, left_text: str, right_text: str):
    draw.line([(60, H - 72), (W - 60, H - 72)], fill=LINE, width=2)
    draw.text((60, H - 48), left_text, font=f["mono_sm"], fill=DUST)
    _draw_text_right(draw, W - 60, H - 48, right_text, f["mono_sm"], VOLT)


def _clean_period_label(raw: str) -> str:
    key = str(raw or "").strip().upper()
    return PERIOD_ALIASES.get(key, key or "TODAY")


def render_player_digest(data: dict) -> bytes:
    img = Image.new("RGB", (W, H), INK)
    draw = ImageDraw.Draw(img)
    f = _fonts()

    handle = str(data.get("handle") or "player").lstrip("@")
    display_name = str(data.get("displayName") or handle)
    total_picks = int(data.get("totalPicks") or 0)
    week_picks = int(data.get("weekPicks") or 0)
    friend_count = int(data.get("friendCount") or 0)

    # Header
    draw.text((60, 48), "YOUR WEEK", font=f["eyebrow"], fill=DUST)
    handle_badge = f"@{_truncate(handle, 20)}"
    hb = _text_size(draw, handle_badge, f["mono_sm"])
    _draw_pill(draw, W - 60 - (hb[2] - hb[0] + 36), 40, handle_badge, f["mono_sm"], INK_3, VOLT, pad_x=18, height=36)

    draw.text((60, 78), _truncate(display_name.upper(), 22), font=f["title"], fill=BONE)
    _draw_chip_row(
        draw,
        60,
        180,
        [
            (f"{total_picks}", "pick" if total_picks == 1 else "picks", VOLT),
            (f"+{week_picks}", "this week", SKY),
            (f"{friend_count}", "friend" if friend_count == 1 else "friends", ORANGE),
        ],
        f,
    )

    y = 242

    # Section 1: Topics U Play (borderless raised tone block)
    cats = (data.get("categories") or [])[:5]
    card_h = max(180, 108 + max(1, len(cats)) * 46)
    draw.rounded_rectangle([60, y, W - 60, y + card_h], radius=28, fill=INK_2)
    draw.text((92, y + 26), "TOPICS U PLAY", font=f["h2"], fill=BONE)
    if not cats:
        draw.text((92, y + 100), "Pick a few cards in Quick 15 to fill these bars.", font=f["body"], fill=DUST)
    else:
        max_total = max(1, max(int(c.get("count") or 0) for c in cats))
        row_y = y + 90
        for idx, c in enumerate(cats):
            name = _truncate(str(c.get("name") or ""), 22)
            cnt = int(c.get("count") or 0)
            tot = max(1, int(c.get("total") or cnt or 1))
            fill_ratio = min(1.0, max(0.06, cnt / max_total))
            bar_x = 342
            bar_w = W - 60 - 118 - bar_x
            draw.text((92, row_y + 2), name, font=f["small_b"], fill=BONE)
            draw.rounded_rectangle([bar_x, row_y + 4, bar_x + bar_w, row_y + 24], radius=10, fill=INK_3)
            draw.rounded_rectangle([bar_x, row_y + 4, bar_x + max(18, int(bar_w * fill_ratio)), row_y + 24], radius=10, fill=PALETTE[idx % len(PALETTE)])
            _draw_text_right(draw, W - 92, row_y + 3, f"{cnt}/{tot}", f["mono_sm"], DUST)
            row_y += 46

    y += card_h + 22

    # Section 2: Closest Matches (borderless tone block sized to rows)
    friends = (data.get("friends") or [])[:5]
    hl_h = 220
    footer_top = H - 94
    max_tbl_h = footer_top - hl_h - 22 - y
    tbl_h = min(max_tbl_h, max(220, 152 + len(friends) * 58)) if friends else min(max_tbl_h, 236)
    draw.rounded_rectangle([60, y, W - 60, y + tbl_h], radius=28, fill=INK_2)
    draw.text((92, y + 26), "CLOSEST MATCHES", font=f["h2"], fill=BONE)

    if not friends:
        draw.text((92, y + 104), "No friend matches yet.", font=f["body_b"], fill=BONE)
        draw.text((92, y + 144), "Share ur invite link in Friends to compare picks.", font=f["body"], fill=DUST)
    else:
        hdr_y = y + 88
        draw.text((92, hdr_y), "FRIEND", font=f["mono_sm"], fill=DUST)
        draw.text((462, hdr_y), "SHARED", font=f["mono_sm"], fill=DUST)
        draw.text((616, hdr_y), "MATCH", font=f["mono_sm"], fill=DUST)
        draw.line([(92, hdr_y + 28), (W - 92, hdr_y + 28)], fill=LINE, width=1)

        row_y = hdr_y + 44
        for fr in friends:
            fhandle = "@" + _truncate(str(fr.get("handle") or ""), 16)
            fname = _truncate(str(fr.get("displayName") or fhandle), 16)
            shared = int(fr.get("shared") or 0)
            pct = max(0, min(100, int(fr.get("matchPct") or 0)))
            col = _bar_color(pct)

            draw.text((92, row_y), fname, font=f["body_b"], fill=BONE)
            draw.text((92, row_y + 28), fhandle, font=f["mono_sm"], fill=DUST)
            draw.text((472, row_y + 10), f"{shared}", font=f["mono"], fill=BONE)

            bx = 616
            bw = 252
            draw.rounded_rectangle([bx, row_y + 14, bx + bw, row_y + 32], radius=9, fill=INK_3)
            if pct > 0:
                draw.rounded_rectangle([bx, row_y + 14, bx + max(18, int(bw * (pct / 100.0))), row_y + 32], radius=9, fill=col)
            _draw_text_right(draw, W - 92, row_y + 8, f"{pct}%", f["mono"], col)

            row_y += 58

    y += tbl_h + 22

    # Section 3: Highlighted card (Bone block with dark sink + opposing answer pills)
    hl = data.get("highlight") or {}
    hl_h = min(230, footer_top - y)
    if hl.get("question"):
        is_split = hl.get("kind") == "split"
        _draw_sink_block(draw, 60, y, W - 120, hl_h, 28, BONE, BONE_SINK, sink=6)
        tag = "BIGGEST SPLIT" if is_split else "SAME TAKE"
        _draw_pill(draw, 92, y + 24, tag, f["mono_sm"], HOT if is_split else INK, INK if is_split else VOLT, pad_x=14, height=30)
        draw.text((92, y + 70), _truncate(str(hl.get("question")), 50), font=f["body_b"], fill=INK)

        my_chip = f"U: {_truncate(str(hl.get('myChoice') or ''), 22)}"
        fr_chip = f"@{_truncate(str(hl.get('friendHandle') or ''), 14)}: {_truncate(str(hl.get('friendChoice') or ''), 22)}"
        w1 = _draw_pill(draw, 92, y + 116, my_chip, f["small_b"], INK, VOLT if not is_split else BONE, pad_x=16, height=36)
        _draw_pill(draw, 92 + w1 + 12, y + 116, fr_chip, f["small_b"], INK, HOT if is_split else VOLT, pad_x=16, height=36)
        draw.text((92, y + 168), "Open Stance below for full verdicts.", font=f["small_b"], fill=INK_3)
    else:
        _draw_sink_block(draw, 60, y, W - 120, hl_h, 28, VOLT, VOLT_SINK, sink=6)
        _draw_halftone_corner(draw, 60, y, W - 120, hl_h, VOLT_DOT)
        _draw_pill(draw, 92, y + 24, "NEXT UP", f["mono_sm"], INK, VOLT, pad_x=14, height=30)
        draw.text((92, y + 72), "Play a few more cards to compare with friends.", font=f["body_b"], fill=INK)
        draw.text((92, y + 114), "Open Quick 15 from the button below.", font=f["body"], fill=INK_3)

    _draw_footer(draw, f, "@where_u_stand_bot", "where-u-stand.vercel.app")
    buf = io.BytesIO()
    img.save(buf, format="PNG", optimize=True)
    return buf.getvalue()


def render_owner_report(data: dict) -> bytes:
    img = Image.new("RGB", (W, H), INK)
    draw = ImageDraw.Draw(img)
    f = _fonts()

    period = _clean_period_label(str(data.get("periodLabel") or "TODAY"))
    total_users = int(data.get("totalUsers") or 0)
    dau = int(data.get("dau") or 0)
    wau = int(data.get("wau") or 0)
    total_picks = int(data.get("totalPicks") or 0)
    picks_24h = int(data.get("picks24h") or 0)
    picks_7d = int(data.get("picks7d") or 0)
    new_users_24h = int(data.get("newUsers24h") or 0)
    new_users_7d = int(data.get("newUsers7d") or 0)
    friends_total = int(data.get("acceptedFriendships") or 0)
    dau_pct = round((dau / max(1, total_users)) * 100)
    wau_pct = round((wau / max(1, total_users)) * 100)

    # Header: clean Stance title + right status badge (no duplicate stat strip right above cards)
    draw.text((60, 48), "STANCE", font=f["eyebrow"], fill=DUST)
    pb = _text_size(draw, period, f["mono_sm"])
    _draw_pill(draw, W - 60 - (pb[2] - pb[0] + 36), 40, period, f["mono_sm"], INK_3, VOLT, pad_x=18, height=36)

    draw.text((60, 78), "STANCE NUMBERS", font=f["title"], fill=BONE)
    draw.text((60, 174), "Last 24h activity, total growth, and where people play.", font=f["body"], fill=DUST)

    # Row 1: Asymmetric color blocks (Volt 24h Active + Bone Picks Made) with signature tactile sink edge
    y = 224
    hero_h = 258
    left_w = 490
    gap = 20
    right_x = 60 + left_w + gap
    right_w = W - 60 - right_x

    # Left Hero Block (Volt)
    _draw_sink_block(draw, 60, y, left_w, hero_h, 28, VOLT, VOLT_SINK, sink=7)
    _draw_halftone_corner(draw, 60, y, left_w, hero_h, VOLT_DOT)
    draw.text((90, y + 26), "ACTIVE TODAY", font=f["mono_sm"], fill=INK)
    dau_str = f"{dau}"
    db = _text_size(draw, dau_str, f["hero_kpi"])
    draw.text((90, y + 52), dau_str, font=f["hero_kpi"], fill=INK)
    _draw_pill(draw, 90 + (db[2] - db[0]) + 18, y + 100, f"{dau_pct}% OF USERS", f["mono_sm"], INK, VOLT, pad_x=14, height=32)
    _draw_pill(draw, 90, y + hero_h - 58, f"{wau} active in 7d ({wau_pct}%)", f["small_b"], INK, BONE, pad_x=16, height=36)

    # Right Hero Block (Bone)
    _draw_sink_block(draw, right_x, y, right_w, hero_h, 28, BONE, BONE_SINK, sink=7)
    draw.text((right_x + 30, y + 26), "PICKS MADE", font=f["mono_sm"], fill=INK)
    draw.text((right_x + 30, y + 52), f"{total_picks}", font=f["hero_kpi"], fill=INK)
    p1w = _draw_pill(draw, right_x + 30, y + hero_h - 58, f"+{picks_24h} in 24h", f["small_b"], INK, VOLT, pad_x=16, height=36)
    _draw_pill(draw, right_x + 30 + p1w + 10, y + hero_h - 58, f"+{picks_7d} in 7d", f["small_b"], INK_3, BONE, pad_x=16, height=36)

    y += hero_h + 24

    # Row 2: Compact warm charcoal tone cards (People & Friendships) — aligned vertically to numeral center
    sub_h = 128
    half_w = (W - 120 - gap) // 2
    rx = 60 + half_w + gap

    draw.rounded_rectangle([60, y, 60 + half_w, y + sub_h], radius=24, fill=INK_2)
    draw.text((88, y + 20), "PEOPLE", font=f["mono_sm"], fill=DUST)
    pb_u = _text_size(draw, f"{total_users}", f["kpi"])
    draw.text((88, y + 46), f"{total_users}", font=f["kpi"], fill=BONE)
    u_cy = y + 46 + (pb_u[1] + pb_u[3]) // 2
    u_chip_x = 88 + (pb_u[2] - pb_u[0]) + 18
    uw = _draw_pill(draw, u_chip_x, u_cy - 16, f"+{new_users_24h} today", f["small_b"], INK_3, VOLT, pad_x=14, height=32)
    _draw_pill(draw, u_chip_x + uw + 8, u_cy - 16, f"+{new_users_7d} 7d", f["small"], INK, DUST, pad_x=12, height=32)

    linked_tg = int(data.get("telegramLinkedUsers") or 0)
    both_linked = int(data.get("dualSurfaceUsers") or 0)
    draw.rounded_rectangle([rx, y, rx + half_w, y + sub_h], radius=24, fill=INK_2)
    draw.text((rx + 28, y + 20), "FRIENDSHIPS", font=f["mono_sm"], fill=DUST)
    pb_f = _text_size(draw, f"{friends_total}", f["kpi"])
    draw.text((rx + 28, y + 46), f"{friends_total}", font=f["kpi"], fill=SKY)
    f_cy = y + 46 + (pb_f[1] + pb_f[3]) // 2
    _draw_pill(draw, rx + 28 + (pb_f[2] - pb_f[0]) + 18, f_cy - 16, f"{both_linked}/{linked_tg} tg+web", f["small_b"], INK_3, BONE, pad_x=14, height=32)

    y += sub_h + 18

    # Row 3: Where They Play (borderless, proportional stacked bar + color swatches, zero middle dots)
    surf = data.get("surfaces") or {}
    tma_u = int(surf.get("tma") or 0)
    pwa_u = int(surf.get("pwa") or 0)
    web_u = int(surf.get("web") or 0)
    surf_sum = max(1, tma_u + pwa_u + web_u)

    sh = 148
    draw.rounded_rectangle([60, y, W - 60, y + sh], radius=24, fill=INK_2)
    draw.text((90, y + 22), "WHERE THEY PLAY", font=f["h2"], fill=BONE)

    legend_items = [("TELEGRAM", tma_u, VOLT), ("PWA", pwa_u, SKY), ("WEB", web_u, ORANGE)]
    # Measure total legend width to right-align cleanly
    leg_widths = []
    for lname, lval, _ in legend_items:
        txt = f"{lname} {lval}"
        tb = _text_size(draw, txt, f["mono_sm"])
        leg_widths.append((txt, 14 + 8 + (tb[2] - tb[0])))
    total_leg_w = sum(w for _, w in leg_widths) + 22 * (len(leg_widths) - 1)
    lx = W - 90 - total_leg_w
    for (lname, lval, lcol), (txt, iw) in zip(legend_items, leg_widths):
        draw.rounded_rectangle([lx, y + 32, lx + 14, y + 46], radius=4, fill=lcol)
        draw.text((lx + 22, y + 29), txt, font=f["mono_sm"], fill=BONE)
        lx += iw + 22

    bar_x = 90
    bar_w = W - 180
    bar_y = y + 86
    bar_h = 30
    draw.rounded_rectangle([bar_x, bar_y, bar_x + bar_w, bar_y + bar_h], radius=15, fill=INK_3)
    nonzero = [(cnt, col) for cnt, col in ((tma_u, VOLT), (pwa_u, SKY), (web_u, ORANGE)) if cnt > 0]
    if nonzero:
        seg_gap = 6
        usable_w = bar_w - seg_gap * (len(nonzero) - 1)
        widths = [max(24, round(usable_w * (cnt / surf_sum))) for cnt, _ in nonzero]
        diff = sum(widths) - usable_w
        if diff != 0:
            max_idx = max(range(len(widths)), key=lambda idx: widths[idx])
            widths[max_idx] = max(24, widths[max_idx] - diff)
        cx = bar_x
        for (_, col), sw in zip(nonzero, widths):
            draw.rounded_rectangle([cx, bar_y, min(bar_x + bar_w, cx + sw), bar_y + bar_h], radius=12, fill=col)
            cx += sw + seg_gap

    y += sh + 18

    # Row 4: How Far They Got (borderless funnel bars)
    funnel = data.get("funnel") or {}
    fh = 216
    draw.rounded_rectangle([60, y, W - 60, y + fh], radius=24, fill=INK_2)
    draw.text((90, y + 20), "HOW FAR THEY GOT", font=f["h2"], fill=BONE)
    _draw_text_right(draw, W - 90, y + 32, f"OUT OF {total_users} ACCOUNTS", f["mono_sm"], DUST)

    f_rows = [
        ("Signed up", int(funnel.get("signedUp") or total_users), BONE),
        ("Picked 1+", int(funnel.get("pickedOne") or 0), VOLT),
        ("Hit 15+", int(funnel.get("pickedFifteen") or 0), SKY),
        ("Has a friend", int(funnel.get("hasFriend") or 0), MINT),
    ]
    base = max(1, f_rows[0][1])
    fy = y + 74
    for label, val, col in f_rows:
        pct = round((val / base) * 100)
        bx = 248
        bw = W - 60 - 186 - bx
        draw.text((90, fy), label, font=f["small_b"], fill=BONE)
        draw.rounded_rectangle([bx, fy + 3, bx + bw, fy + 21], radius=9, fill=INK_3)
        if val > 0:
            draw.rounded_rectangle([bx, fy + 3, bx + max(18, int(bw * (val / base))), fy + 21], radius=9, fill=col)
        _draw_text_right(draw, W - 156, fy + 1, f"{val}", f["mono_sm"], BONE)
        _draw_text_right(draw, W - 90, fy + 1, f"{pct}%", f["mono_sm"], col)
        fy += 34

    y += fh + 18

    # Row 5: Top Topics (stepped INK_3 tone block, mini magnitude bars, clean tabular counts)
    cats = (data.get("topCategories") or [])[:4]
    ch = 210
    draw.rounded_rectangle([60, y, W - 60, y + ch], radius=24, fill=INK_3)
    draw.text((90, y + 20), "TOP TOPICS", font=f["h2"], fill=BONE)
    _draw_text_right(draw, W - 90, y + 32, "PICKS", f["mono_sm"], DUST)

    max_cat = max(1, max((int(c.get("picks") or 0) for c in cats), default=1))
    cy = y + 72
    for i, c in enumerate(cats):
        cname = _truncate(str(c.get("name") or ""), 26)
        ccnt = int(c.get("picks") or 0)
        col = PALETTE[i % len(PALETTE)]
        draw.text((90, cy + 2), f"0{i + 1}", font=f["mono_sm"], fill=col)
        draw.text((132, cy), cname, font=f["body"], fill=BONE)

        bar_x = 580
        bar_w = W - 60 - 118 - bar_x
        draw.rounded_rectangle([bar_x, cy + 6, bar_x + bar_w, cy + 20], radius=7, fill=INK_2)
        if ccnt > 0:
            draw.rounded_rectangle([bar_x, cy + 6, bar_x + max(14, int(bar_w * (ccnt / max_cat))), cy + 20], radius=7, fill=col)
        _draw_text_right(draw, W - 90, cy + 2, f"{ccnt}", f["mono_sm"], col)
        cy += 33

    _draw_footer(draw, f, "@where_u_stand_bot", "where-u-stand.vercel.app")
    buf = io.BytesIO()
    img.save(buf, format="PNG", optimize=True)
    return buf.getvalue()


def render_stats_png(payload: dict) -> bytes:
    kind = payload.get("kind")
    if kind == "owner_report":
        return render_owner_report(payload)
    return render_player_digest(payload)


class handler(BaseHTTPRequestHandler):
    def do_GET(self):
        body = json.dumps({"ok": True, "service": "stance-stats-renderer"}).encode("utf-8")
        self.send_response(200)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_POST(self):
        secret = (os.environ.get("BOT_RENDER_SECRET") or "").strip()
        if secret:
            auth = self.headers.get("Authorization") or ""
            expected = f"Bearer {secret}"
            if not hmac.compare_digest(auth, expected):
                self.send_response(401)
                self.end_headers()
                self.wfile.write(b'{"error":"Unauthorized"}')
                return

        try:
            length = int(self.headers.get("Content-Length") or "0")
            if length <= 0 or length > 262144:
                self.send_response(400)
                self.end_headers()
                self.wfile.write(b'{"error":"Bad payload size"}')
                return
            raw = self.rfile.read(length)
            payload = json.loads(raw.decode("utf-8"))
            png = render_stats_png(payload)
        except Exception as exc:
            err = json.dumps({"error": str(exc)}).encode("utf-8")
            self.send_response(400)
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(err)))
            self.end_headers()
            self.wfile.write(err)
            return

        self.send_response(200)
        self.send_header("Content-Type", "image/png")
        self.send_header("Cache-Control", "no-store")
        self.send_header("Content-Length", str(len(png)))
        self.end_headers()
        self.wfile.write(png)
