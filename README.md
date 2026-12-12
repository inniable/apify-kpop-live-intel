# K-POP Live Tour, Birthday Calendar & Chart Intel (EN JSON)

All-in-one, **zero-maintenance English JSON intelligence API** for **K-POP fandom apps, X (Twitter) / Discord / Telegram bots, K-POP media blogs, and AI Agents (MCP)**.

Collects four high-engagement K-POP data feeds in a single lightweight run (~2 seconds, no headless browser overhead, zero API keys required):

1. **Idol Birthdays & Debut Anniversaries (`birthdays`)** — Combines curated flagship 3rd–5th gen groups **PLUS live Wikidata SPARQL auto-discovery** to cover **hundreds of mid-size agency idols, soloists, and rising rookies** (e.g., Weeekly, Lapillus, tripleS, STAYC, QWER, PLAVE, P1Harmony, SHINee, ZEROBASEONE, and more) with exact KST D-Day countdowns, turning ages, **ready-to-use X hashtags (`#Happy___Day`)**, and **English X post drafts**.
2. **World Tour, Japan Dome & Rookie Showcase Signals (`tours`)** — Real-time K-POP concert, Japan Dome (Tokyo Dome, Kyocera Dome), US/Global tour, **and mid-size/rookie debut showcase & fan-con announcements** with detected venues/cities and direct source links.
3. **Global Apple Music Charts (`charts`)** — Official live Apple Music chart rankings across **South Korea (`kr`)**, **Japan (`jp`)**, **US (`us`)**, and **UK (`gb`)** with K-POP relevance tagging.
4. **Official Label & Mid-Size/Rookie Distributor YouTube MV Releases (`mv_releases`)** — Real-time video feed from **6 major agencies** (HYBE LABELS, JYP, SMTOWN, YG, STARSHIP, KQ) **PLUS 3 top mid-size & rookie distributor channels (`1theK`, `Stone Music Entertainment`, `M2`)** with automatic `isRookieOrDebut` classification and HD thumbnail URLs.

---

## Example Input

```json
{
  "modes": ["birthdays", "tours", "charts", "mv_releases"],
  "artists": [],
  "birthdayWindowDays": 14,
  "tourRegions": ["Japan", "Global"],
  "chartCountries": ["kr", "jp", "us"],
  "maxItemsPerModule": 10
}
```

## Example Output (Birthday Record)

```json
{
  "recordType": "birthday",
  "group": "ZEROBASEONE",
  "memberNameEn": "Kim Jiwoong",
  "memberNameKo": "김지웅",
  "title": "Kim Jiwoong (ZEROBASEONE) — Turning 28",
  "eventDate": "2026-12-14",
  "daysUntil": 2,
  "dDayLabel": "D-2",
  "xHashtags": "#HappyJiwoongDay #ZEROBASEONE #KPOP",
  "xPostDraft": "[D-2] Kim Jiwoong (ZEROBASEONE) turns 28 on 2026-12-14! Get ready to celebrate, ZEROSE! #HappyJiwoongDay #ZEROBASEONE #KPOP"
}
```

---

## Use Cases
- **X (Twitter) / Discord / Telegram K-POP Bots:** Automate daily D-Day birthday posts (`#Happy___Day`) and breaking tour alerts.
- **K-POP News Blogs & Tour Trackers:** Power automated tour calendars, Japan Dome guides, and weekly chart briefings.
- **AI Agents & MCP Workflows:** Connect directly via Apify MCP to answer *"Which K-POP idols have birthdays this week?"* or *"What are the latest HYBE/JYP MV releases?"*.

---

## Pricing (Pay Per Event)
- **`kpop-intel-module`**: `$0.01` per intelligence module executed (`$0.01` for 1 module, `$0.04` for all 4 modules in a single run).
