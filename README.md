# K-POP Live Tour, Birthday Calendar & Chart Intel (EN JSON) — K-POP Scraper & API

[![Run on Apify](https://apify.com/actor-badge?actor=solid_solifuge/kpop-live-tour-birthday-chart-intel)](https://apify.com/solid_solifuge/kpop-live-tour-birthday-chart-intel)

All-in-one, **zero-maintenance K-POP Scraper & English JSON Intelligence API** for **K-POP fandom apps, X (Twitter) / Discord / Telegram bots, K-POP media blogs, and AI Agents (MCP)**.

Collects four high-engagement K-POP data feeds in a single lightweight run (~2 seconds, no headless browser overhead, zero API keys required):

1. **Idol Birthdays & Debut Anniversaries (`birthdays`)** — Combines curated flagship 3rd–5th gen groups **PLUS live Wikidata SPARQL auto-discovery** covering **hundreds of mid-size agency idols, soloists, and rising rookies** with exact KST D-Day countdowns, turning ages, **ready-to-use X hashtags (`#Happy___Day`)**, and **English X post drafts**.
2. **World Tour, Japan Dome & Rookie Showcase Signals (`tours`)** — Real-time K-POP concert, Japan Dome (Tokyo Dome, Kyocera Dome), US/Global tour, and rookie showcase/fan-con announcements with detected venues/cities and direct source links.
3. **Global Apple Music Charts (`charts`)** — Official live Apple Music chart rankings across **South Korea (`kr`)**, **Japan (`jp`)**, **US (`us`)**, and **UK (`gb`)** with K-POP relevance tagging.
4. **Official Label & Rookie Distributor YouTube MV Releases (`mv_releases`)** — Real-time video feed from **6 major agencies** (HYBE LABELS, JYP, SMTOWN, YG, STARSHIP, KQ) **PLUS 3 top distributor channels** (`1theK`, `Stone Music Entertainment`, `M2`) with automatic `isRookieOrDebut` classification and HD thumbnail URLs.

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

## Connect via Apify MCP (Claude Desktop / Cursor)

```json
{
  "mcpServers": {
    "apify": {
      "url": "https://mcp.apify.com/?actors=solid_solifuge/kpop-live-tour-birthday-chart-intel",
      "headers": {
        "Authorization": "Bearer YOUR_APIFY_API_TOKEN"
      }
    }
  }
}
```

Ask your AI agent: *"Which K-POP idols have birthdays in the next 7 days, and what are the latest HYBE/JYP MV releases?"*

---

## Use Cases

- **X (Twitter) / Discord / Telegram K-POP Bots:** Automate daily D-Day birthday posts (`#Happy___Day`) and breaking tour alerts.
- **K-POP News Blogs & Tour Trackers:** Power automated tour calendars, Japan Dome guides, and weekly chart briefings.
- **AI Agents & MCP Workflows:** Answer real-time fandom queries without maintaining fragile scrapers.

---

## Pricing (Pay Per Event)

| Event | Price | Example Cost |
| --- | --- | --- |
| `kpop-intel-module` | **$0.01 / module** | **$0.01** (1 module) – **$0.04** (all 4 modules) |

---

## FAQ

- **Can I filter for specific groups or artists?** Yes, pass group/artist names in the `artists` array (or leave `[]` for all groups).
- **Are dates aligned to Korea Standard Time (KST)?** Yes, birthday D-Day calculations use KST (`UTC+9`).
