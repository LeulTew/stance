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
INK_3 = (45, 39, 32)
LINE = (64, 56, 46)
BONE = (244, 238, 228)
DUST = (168, 159, 147)
VOLT = (214, 248, 74)
HOT = (255, 90, 71)
ORANGE = (255, 154, 46)
SKY = (92, 168, 255)
MINT = (78, 232, 173)

PALETTE = [VOLT, ORANGE, SKY, HOT, MINT]
FONTS_DIR = Path(__file__).resolve().parent / "fonts"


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
        "eyebrow": _load_font("mono.woff2", 22, 600),
        "title": _load_font("display.woff2", 84, 800),
        "h2": _load_font("display.woff2", 44, 800),
        "kpi": _load_font("display.woff2", 68, 800),
        "body_b": _load_font("sans.woff2", 26, 700),
        "body": _load_font("sans.woff2", 24, 500),
        "small": _load_font("sans.woff2", 20, 500),
        "mono": _load_font("mono.woff2", 22, 500),
        "mono_sm": _load_font("mono.woff2", 18, 500),
    }


def _truncate(text: str, max_len: int) -> str:
    s = str(text or "").strip()
    return s if len(s) <= max_len else s[: max(1, max_len - 1)].rstrip() + "…"


def _bar_color(pct: float) -> tuple[int, int, int]:
    if pct >= 70:
        return VOLT
    if pct >= 45:
        return ORANGE
    return HOT


def _draw_pill(draw: ImageDraw.ImageDraw, x: int, y: int, text: str, font, bg, fg, pad_x: int = 20, pad_y: int = 10) -> int:
    bbox = draw.textbbox((0, 0), text, font=font)
    tw = bbox[2] - bbox[0]
    th = bbox[3] - bbox[1]
    w = tw + pad_x * 2
    h = th + pad_y * 2
    draw.rounded_rectangle([x, y, x + w, y + h], radius=h // 2, fill=bg)
    draw.text((x + pad_x, y + pad_y - 2), text, font=font, fill=fg)
    return w


def _draw_header(draw: ImageDraw.ImageDraw, f, eyebrow: str, badge: str, title: str, subtitle: str) -> int:
    draw.text((64, 56), eyebrow.upper(), font=f["eyebrow"], fill=DUST)
    bw = draw.textbbox((0, 0), badge, font=f["mono_sm"])[2] + 34
    _draw_pill(draw, W - 64 - bw, 46, badge, f["mono_sm"], INK_3, VOLT, pad_x=17, pad_y=9)

    draw.text((64, 96), _truncate(title.upper(), 28), font=f["title"], fill=BONE)
    draw.text((64, 194), _truncate(subtitle, 56), font=f["body"], fill=DUST)
    draw.line([(64, 242), (W - 64, 242)], fill=LINE, width=2)
    return 266


def _draw_footer(draw: ImageDraw.ImageDraw, f, left_text: str, right_text: str):
    draw.line([(64, H - 88), (W - 64, H - 88)], fill=LINE, width=2)
    draw.text((64, H - 64), left_text, font=f["mono_sm"], fill=DUST)
    rb = draw.textbbox((0, 0), right_text, font=f["mono_sm"])
    rw = rb[2] - rb[0]
    draw.text((W - 64 - rw, H - 64), right_text, font=f["mono_sm"], fill=VOLT)


def render_player_digest(data: dict) -> bytes:
    img = Image.new("RGB", (W, H), INK)
    draw = ImageDraw.Draw(img)
    f = _fonts()

    handle = str(data.get("handle") or "player").lstrip("@")
    display_name = str(data.get("displayName") or handle)
    total_picks = int(data.get("totalPicks") or 0)
    week_picks = int(data.get("weekPicks") or 0)
    friend_count = int(data.get("friendCount") or 0)

    y = _draw_header(
        draw,
        f,
        "STANCE · FRIEND PULSE",
        f"@{handle}",
        f"{display_name}",
        f"{total_picks} total picks  ·  +{week_picks} this week  ·  {friend_count} friends",
    )

    # Section 1: Top Categories horizontal bars
    cats = (data.get("categories") or [])[:5]
    card_h = 330
    draw.rounded_rectangle([64, y, W - 64, y + card_h], radius=28, fill=INK_2, outline=LINE, width=2)
    draw.text((92, y + 24), "TOP CATEGORIES", font=f["h2"], fill=BONE)
    if not cats:
        draw.text((92, y + 110), "Pick a few cards in Quick 15 to fill ur category bars.", font=f["body"], fill=DUST)
    else:
        max_total = max(1, max(int(c.get("count") or 0) for c in cats))
        row_y = y + 86
        for idx, c in enumerate(cats):
            name = _truncate(str(c.get("name") or ""), 22)
            cnt = int(c.get("count") or 0)
            tot = max(1, int(c.get("total") or cnt or 1))
            fill_ratio = min(1.0, max(0.06, cnt / max_total))
            bar_x = 340
            bar_w = W - 64 - 110 - bar_x
            draw.text((92, row_y + 4), name, font=f["small"], fill=BONE)
            draw.rounded_rectangle([bar_x, row_y + 6, bar_x + bar_w, row_y + 28], radius=11, fill=INK_3)
            draw.rounded_rectangle([bar_x, row_y + 6, bar_x + int(bar_w * fill_ratio), row_y + 28], radius=11, fill=PALETTE[idx % len(PALETTE)])
            cnt_txt = f"{cnt}/{tot}"
            cb = draw.textbbox((0, 0), cnt_txt, font=f["mono_sm"])
            draw.text((W - 92 - (cb[2] - cb[0]), row_y + 5), cnt_txt, font=f["mono_sm"], fill=DUST)
            row_y += 46

    y += card_h + 24

    # Section 2: Friend Match Table
    friends = (data.get("friends") or [])[:5]
    tbl_h = 408
    draw.rounded_rectangle([64, y, W - 64, y + tbl_h], radius=28, fill=INK_2, outline=LINE, width=2)
    draw.text((92, y + 24), "FRIEND MATCH TABLE", font=f["h2"], fill=BONE)

    if not friends:
        draw.text((92, y + 120), "No friend overlaps yet.", font=f["body_b"], fill=BONE)
        draw.text((92, y + 162), "Send ur invite link in Friends -> Add to compare takes.", font=f["body"], fill=DUST)
    else:
        hdr_y = y + 86
        draw.text((92, hdr_y), "FRIEND", font=f["mono_sm"], fill=DUST)
        draw.text((460, hdr_y), "SHARED", font=f["mono_sm"], fill=DUST)
        draw.text((620, hdr_y), "AGREEMENT", font=f["mono_sm"], fill=DUST)
        draw.line([(92, hdr_y + 30), (W - 92, hdr_y + 30)], fill=LINE, width=1)

        row_y = hdr_y + 44
        for fr in friends:
            fhandle = "@" + _truncate(str(fr.get("handle") or ""), 16)
            fname = _truncate(str(fr.get("displayName") or fhandle), 16)
            shared = int(fr.get("shared") or 0)
            pct = max(0, min(100, int(fr.get("matchPct") or 0)))
            col = _bar_color(pct)

            draw.text((92, row_y), fname, font=f["body_b"], fill=BONE)
            draw.text((92, row_y + 28), fhandle, font=f["mono_sm"], fill=DUST)
            draw.text((470, row_y + 10), f"{shared}", font=f["mono"], fill=BONE)

            bx = 620
            bw = 250
            draw.rounded_rectangle([bx, row_y + 14, bx + bw, row_y + 32], radius=9, fill=INK_3)
            if pct > 0:
                draw.rounded_rectangle([bx, row_y + 14, bx + max(18, int(bw * (pct / 100.0))), row_y + 32], radius=9, fill=col)
            pct_txt = f"{pct}%"
            pb = draw.textbbox((0, 0), pct_txt, font=f["mono"])
            draw.text((W - 92 - (pb[2] - pb[0]), row_y + 8), pct_txt, font=f["mono"], fill=col)

            row_y += 58

    y += tbl_h + 24

    # Section 3: Highlighted Take / Disagreement
    hl = data.get("highlight") or {}
    hl_h = 198
    draw.rounded_rectangle([64, y, W - 64, y + hl_h], radius=28, fill=INK_3, outline=LINE, width=2)
    if hl.get("question"):
        tag = "SPICIEST SPLIT" if hl.get("kind") == "split" else "LOCKED TOGETHER"
        tag_col = HOT if hl.get("kind") == "split" else VOLT
        draw.text((92, y + 24), tag, font=f["eyebrow"], fill=tag_col)
        draw.text((92, y + 58), _truncate(str(hl.get("question")), 52), font=f["body_b"], fill=BONE)
        draw.text(
            (92, y + 104),
            f"U: {_truncate(str(hl.get('myChoice') or ''), 22)}   ·   @{_truncate(str(hl.get('friendHandle') or ''), 14)}: {_truncate(str(hl.get('friendChoice') or ''), 22)}",
            font=f["body"],
            fill=DUST,
        )
        draw.text((92, y + 144), "Tap Open Stance below to check full verdicts.", font=f["small"], fill=VOLT)
    else:
        draw.text((92, y + 32), "KEEP THE STREAK GOING", font=f["eyebrow"], fill=VOLT)
        draw.text((92, y + 72), "New picks unlock sharper friend verdicts.", font=f["body_b"], fill=BONE)
        draw.text((92, y + 116), "Tap Open Stance below to play a quick deck.", font=f["body"], fill=DUST)

    _draw_footer(draw, f, "@where_u_stand_bot", "where-u-stand.vercel.app")
    buf = io.BytesIO()
    img.save(buf, format="PNG", optimize=True)
    return buf.getvalue()


def render_owner_report(data: dict) -> bytes:
    img = Image.new("RGB", (W, H), INK)
    draw = ImageDraw.Draw(img)
    f = _fonts()

    period = str(data.get("periodLabel") or "LIVE SNAPSHOT")
    total_users = int(data.get("totalUsers") or 0)
    dau = int(data.get("dau") or 0)
    wau = int(data.get("wau") or 0)
    total_picks = int(data.get("totalPicks") or 0)
    picks_24h = int(data.get("picks24h") or 0)
    picks_7d = int(data.get("picks7d") or 0)
    new_users_24h = int(data.get("newUsers24h") or 0)
    new_users_7d = int(data.get("newUsers7d") or 0)
    friends_total = int(data.get("acceptedFriendships") or 0)

    y = _draw_header(
        draw,
        f,
        "STANCE · OWNER USAGE REPORT",
        period,
        "USAGE & ENGAGEMENT",
        f"{total_users} accounts  ·  {friends_total} friend links  ·  {total_picks} picks",
    )

    # 2x2 KPI Grid
    kpis = [
        ("TOTAL USERS", f"{total_users}", f"+{new_users_7d} / 7d (+{new_users_24h} 24h)", BONE),
        ("DAU (24H)", f"{dau}", f"{round((dau / max(1, total_users)) * 100)}% of total users", VOLT),
        ("WAU (7D)", f"{wau}", f"{round((wau / max(1, total_users)) * 100)}% weekly active", SKY),
        ("TOTAL PICKS", f"{total_picks}", f"+{picks_7d} / 7d (+{picks_24h} 24h)", ORANGE),
    ]
    kw = (W - 128 - 20) // 2
    kh = 144
    for idx, (label, val, sub, accent) in enumerate(kpis):
        col_i = idx % 2
        row_i = idx // 2
        kx = 64 + col_i * (kw + 20)
        ky = y + row_i * (kh + 14)
        draw.rounded_rectangle([kx, ky, kx + kw, ky + kh], radius=24, fill=INK_2, outline=LINE, width=2)
        draw.text((kx + 24, ky + 16), label, font=f["mono_sm"], fill=DUST)
        draw.text((kx + 24, ky + 40), val, font=f["kpi"], fill=accent)
        draw.text((kx + 24, ky + 110), sub, font=f["small"], fill=DUST)

    y += 2 * kh + 14 + 18

    # Surface Split Card (Web / PWA / TMA)
    surf = data.get("surfaces") or {}
    tma_u = int(surf.get("tma") or 0)
    pwa_u = int(surf.get("pwa") or 0)
    web_u = int(surf.get("web") or 0)
    linked_tg = int(data.get("telegramLinkedUsers") or 0)
    both_linked = int(data.get("dualSurfaceUsers") or 0)
    surf_sum = max(1, tma_u + pwa_u + web_u)

    sh = 154
    draw.rounded_rectangle([64, y, W - 64, y + sh], radius=24, fill=INK_2, outline=LINE, width=2)
    draw.text((92, y + 16), "SURFACE SPLIT & SYNC", font=f["h2"], fill=BONE)
    draw.text((92, y + 66), f"Telegram: {tma_u}   ·   PWA: {pwa_u}   ·   Web: {web_u}   ·   TG+Web Linked: {both_linked}/{linked_tg}", font=f["small"], fill=DUST)

    bar_x = 92
    bar_w = W - 184
    bar_y = y + 104
    draw.rounded_rectangle([bar_x, bar_y, bar_x + bar_w, bar_y + 26], radius=13, fill=INK_3)
    cx = bar_x
    for cnt, col in ((tma_u, VOLT), (pwa_u, SKY), (web_u, ORANGE)):
        if cnt > 0:
            seg = max(14, int(bar_w * (cnt / surf_sum)))
            draw.rounded_rectangle([cx, bar_y, min(bar_x + bar_w, cx + seg), bar_y + 26], radius=13, fill=col)
            cx += seg

    y += sh + 18

    # Activation Funnel
    funnel = data.get("funnel") or {}
    fh = 226
    draw.rounded_rectangle([64, y, W - 64, y + fh], radius=24, fill=INK_2, outline=LINE, width=2)
    draw.text((92, y + 16), "ACTIVATION FUNNEL", font=f["h2"], fill=BONE)
    f_rows = [
        ("Signed up", int(funnel.get("signedUp") or total_users), BONE),
        ("1+ pick", int(funnel.get("pickedOne") or 0), VOLT),
        ("15+ picks", int(funnel.get("pickedFifteen") or 0), SKY),
        ("1+ friend", int(funnel.get("hasFriend") or 0), MINT),
    ]
    base = max(1, f_rows[0][1])
    fy = y + 70
    for label, val, col in f_rows:
        pct = round((val / base) * 100)
        bx = 260
        bw = W - 64 - 190 - bx
        draw.text((92, fy), label, font=f["small"], fill=BONE)
        draw.rounded_rectangle([bx, fy + 4, bx + bw, fy + 22], radius=10, fill=INK_3)
        if val > 0:
            draw.rounded_rectangle([bx, fy + 4, bx + max(14, int(bw * (val / base))), fy + 22], radius=10, fill=col)
        rt = f"{val} ({pct}%)"
        rb = draw.textbbox((0, 0), rt, font=f["mono_sm"])
        draw.text((W - 92 - (rb[2] - rb[0]), fy + 2), rt, font=f["mono_sm"], fill=DUST)
        fy += 37

    y += fh + 18

    # Top Categories
    cats = (data.get("topCategories") or [])[:4]
    ch = 204
    draw.rounded_rectangle([64, y, W - 64, y + ch], radius=24, fill=INK_3, outline=LINE, width=2)
    draw.text((92, y + 16), "MOST PLAYED CATEGORIES", font=f["h2"], fill=BONE)
    cy = y + 68
    for i, c in enumerate(cats):
        cname = _truncate(str(c.get("name") or ""), 28)
        ccnt = int(c.get("picks") or 0)
        draw.text((92, cy), f"{i + 1}. {cname}", font=f["body"], fill=BONE)
        pt = f"{ccnt} picks"
        pb = draw.textbbox((0, 0), pt, font=f["mono_sm"])
        draw.text((W - 92 - (pb[2] - pb[0]), cy + 4), pt, font=f["mono_sm"], fill=PALETTE[i % len(PALETTE)])
        cy += 31

    _draw_footer(draw, f, "Stance Analytics · @where_u_stand_bot", "Owner Only")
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
            self.end_headers()
            self.wfile.write(err)
            return

        self.send_response(200)
        self.send_header("Content-Type", "image/png")
        self.send_header("Cache-Control", "no-store")
        self.send_header("Content-Length", str(len(png)))
        self.end_headers()
        self.wfile.write(png)
