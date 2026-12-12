import { Actor, log } from 'apify';
import { KPOP_GROUPS, KPOP_MEMBERS, OFFICIAL_LABEL_YOUTUBE_CHANNELS } from './kpopCalendarDb.js';

const USER_AGENT =
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36';

async function fetchText(url, timeoutMs = 12000) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
        const res = await fetch(url, {
            headers: {
                'User-Agent': USER_AGENT,
                Accept: 'application/json, application/xml, text/xml, text/plain, */*',
            },
            signal: controller.signal,
        });
        if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
        return await res.text();
    } finally {
        clearTimeout(timer);
    }
}

async function fetchJson(url, timeoutMs = 12000) {
    const text = await fetchText(url, timeoutMs);
    return JSON.parse(text);
}

function decodeXmlEntities(str) {
    return String(str || '')
        .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
        .replace(/&amp;/g, '&')
        .replace(/&lt;/g, '<')
        .replace(/&gt;/g, '>')
        .replace(/&quot;/g, '"')
        .replace(/&#39;/g, "'")
        .replace(/&apos;/g, "'")
        .trim();
}

function getKstTodayParts() {
    // Current date in Asia/Seoul (UTC+9)
    const nowKst = new Date(Date.now() + 9 * 60 * 60 * 1000);
    return {
        year: nowKst.getUTCFullYear(),
        month: nowKst.getUTCMonth() + 1,
        day: nowKst.getUTCDate(),
        iso: nowKst.toISOString().slice(0, 10),
    };
}

function computeNextAnnualOccurrence(originalIsoDate, kstToday) {
    const [origYear, month, day] = originalIsoDate.split('-').map(Number);
    const todayUtc = Date.UTC(kstToday.year, kstToday.month - 1, kstToday.day);

    let nextYear = kstToday.year;
    let nextUtc = Date.UTC(nextYear, month - 1, day);
    if (nextUtc < todayUtc) {
        nextYear += 1;
        nextUtc = Date.UTC(nextYear, month - 1, day);
    }

    const daysUntil = Math.round((nextUtc - todayUtc) / (24 * 60 * 60 * 1000));
    const eventIso = `${nextYear}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    const milestoneNumber = nextYear - origYear;

    return { eventIso, daysUntil, milestoneNumber };
}

function matchesArtistFilter(text, artistFilters) {
    if (!artistFilters || artistFilters.length === 0) return true;
    const hay = String(text || '').toLowerCase();
    return artistFilters.some((a) => hay.includes(String(a).toLowerCase()));
}

function detectKnownGroup(text) {
    const hay = String(text || '').toLowerCase();
    for (const g of KPOP_GROUPS) {
        if (hay.includes(g.group.toLowerCase())) return g.group;
    }
    return null;
}

function buildHashtags(...rawTags) {
    const seen = new Set();
    const out = [];
    for (const raw of rawTags) {
        const cleaned = String(raw || '').replace(/[^A-Za-z0-9_]/g, '').slice(0, 24);
        if (!cleaned) continue;
        const key = cleaned.toLowerCase();
        if (seen.has(key)) continue;
        seen.add(key);
        out.push(`#${cleaned}`);
    }
    return out.join(' ');
}

function detectVenueOrCity(text) {
    const patterns = [
        'Tokyo Dome',
        'Kyocera Dome',
        'Belluna Dome',
        'Vantelin Dome',
        'Fukuoka PayPay Dome',
        'Saitama Super Arena',
        'Yokohama Arena',
        'KSPO Dome',
        'Gocheok Sky Dome',
        'Seoul World Cup Stadium',
        'SoFi Stadium',
        'MetLife Stadium',
        'Wembley Stadium',
        'O2 Arena',
        'Madison Square Garden',
        'Japan',
        'Tokyo',
        'Osaka',
        'Seoul',
        'US',
        'North America',
        'Europe',
        'Asia',
    ];
    const found = patterns.filter((p) => new RegExp(`\\b${p.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i').test(text));
    return found.slice(0, 3);
}

// ---------------------------------------------------------------------------
// MODULE 1: Birthdays & Debut Anniversaries (KST) + Live Wikidata Discovery
// ---------------------------------------------------------------------------
async function fetchWikidataKpopBirthdays(kstToday, windowDays, artistFilters) {
    // Collect unique months spanned by the lookahead window (much faster on Wikidata than per-day OR filters)
    const todayUtc = Date.UTC(kstToday.year, kstToday.month - 1, kstToday.day);
    const months = new Set();
    const scanDays = Math.min(windowDays, 60);
    for (let offset = 0; offset <= scanDays; offset += 5) {
        months.add(new Date(todayUtc + offset * 24 * 60 * 60 * 1000).getUTCMonth() + 1);
    }
    months.add(new Date(todayUtc + scanDays * 24 * 60 * 60 * 1000).getUTCMonth() + 1);
    const monthFilter = [...months].map((m) => `MONTH(?dob) = ${m}`).join(' || ');

    const sparql = `
SELECT ?person ?personLabel ?groupLabel ?dob WHERE {
  {
    SELECT DISTINCT ?person ?dob WHERE {
      ?person wdt:P136 wd:Q213665 ;
              wdt:P31 wd:Q5 ;
              wdt:P569 ?dob .
      FILTER(${monthFilter})
    } LIMIT 250
  }
  OPTIONAL { ?person wdt:P463 ?group . }
  SERVICE wikibase:label { bd:serviceParam wikibase:language "en". }
}
`;

    try {
        const url = `https://query.wikidata.org/sparql?format=json&query=${encodeURIComponent(sparql)}`;
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 15000);
        const res = await fetch(url, {
            headers: {
                'User-Agent': 'KpopLiveIntelActor/1.1 (https://kpoplives.net)',
                Accept: 'application/sparql-results+json',
            },
            signal: controller.signal,
        });
        clearTimeout(timer);
        if (!res.ok) throw new Error(`Wikidata HTTP ${res.status}`);
        const data = await res.json();
        const rows = data?.results?.bindings || [];

        // Collapse multiple group rows per person
        const byPerson = new Map();
        for (const r of rows) {
            const pid = r.person?.value;
            const nameEn = r.personLabel?.value;
            const dobRaw = r.dob?.value || '';
            if (!pid || !nameEn || /^Q\d+$/.test(nameEn) || !/^\d{4}-\d{2}-\d{2}/.test(dobRaw)) continue;
            const dob = dobRaw.slice(0, 10);
            const grp = r.groupLabel?.value && !/^Q\d+$/.test(r.groupLabel.value) ? r.groupLabel.value : null;

            if (!byPerson.has(pid)) {
                byPerson.set(pid, { pid, nameEn, nameKo: null, dob, groups: grp ? [grp] : [] });
            } else if (grp && !byPerson.get(pid).groups.includes(grp)) {
                byPerson.get(pid).groups.push(grp);
            }
        }

        const discovered = [];
        for (const p of byPerson.values()) {
            const groupName = p.groups[0] || 'K-POP Solo / Artist';
            if (!matchesArtistFilter(`${groupName} ${p.nameEn} ${p.nameKo || ''}`, artistFilters)) continue;
            const { eventIso, daysUntil, milestoneNumber } = computeNextAnnualOccurrence(p.dob, kstToday);
            if (daysUntil > windowDays || milestoneNumber < 14 || milestoneNumber > 70) continue;

            const dLabel = daysUntil === 0 ? 'TODAY (D-DAY)' : `D-${daysUntil}`;
            const bdayTag = `Happy${p.nameEn.replace(/[^A-Za-z0-9]/g, '')}Day`;
            const hashtags = buildHashtags(bdayTag, groupName !== 'K-POP Solo / Artist' ? groupName : '', 'KPOP');

            discovered.push({
                recordType: 'birthday',
                discoveryTier: 'DISCOVERED_WIKIDATA',
                group: groupName,
                memberNameEn: p.nameEn,
                memberNameKo: p.nameKo,
                title: `${p.nameEn} (${groupName}) — Turning ${milestoneNumber}`,
                eventDate: eventIso,
                originalDate: p.dob,
                daysUntil,
                dDayLabel: dLabel,
                milestoneNumber,
                agency: null,
                fandom: null,
                regionOrCountry: 'KST (Global)',
                xHashtags: hashtags,
                xPostDraft:
                    daysUntil === 0
                        ? `Happy ${milestoneNumber}th Birthday to ${p.nameEn}${groupName !== 'K-POP Solo / Artist' ? ` of ${groupName}` : ''}! ${hashtags}`
                        : `[${dLabel}] ${p.nameEn}${groupName !== 'K-POP Solo / Artist' ? ` (${groupName})` : ''} turns ${milestoneNumber} on ${eventIso}! ${hashtags}`,
                sourceUrl: p.pid,
                fetchedAtUtc: new Date().toISOString(),
            });
        }
        return discovered;
    } catch (err) {
        log.warning(`Wikidata K-POP birthday discovery skipped: ${err.message}`);
        return [];
    }
}

async function runBirthdaysModule(windowDays, artistFilters, includeAllKpopWikidata) {
    const kstToday = getKstTodayParts();
    const groupMap = new Map(KPOP_GROUPS.map((g) => [g.group, g]));
    const items = [];
    const seenKeys = new Set();

    // 1. Curated flagship member birthdays
    for (const m of KPOP_MEMBERS) {
        if (!matchesArtistFilter(`${m.group} ${m.nameEn} ${m.nameKo}`, artistFilters)) continue;
        const { eventIso, daysUntil, milestoneNumber } = computeNextAnnualOccurrence(m.birthday, kstToday);
        if (daysUntil <= windowDays) {
            const gInfo = groupMap.get(m.group) || {};
            const dLabel = daysUntil === 0 ? 'TODAY (D-DAY)' : `D-${daysUntil}`;
            const hashtags = buildHashtags(m.tag, gInfo.tag || m.group, 'KPOP');
            seenKeys.add(`${m.nameEn.toLowerCase()}|${m.birthday.slice(5)}`);
            if (m.nameKo) seenKeys.add(`${m.nameKo}|${m.birthday.slice(5)}`);
            items.push({
                recordType: 'birthday',
                discoveryTier: 'MAJOR_CURATED',
                group: m.group,
                memberNameEn: m.nameEn,
                memberNameKo: m.nameKo,
                title: `${m.nameEn} (${m.group}) — Turning ${milestoneNumber}`,
                eventDate: eventIso,
                originalDate: m.birthday,
                daysUntil,
                dDayLabel: dLabel,
                milestoneNumber,
                agency: gInfo.agency || null,
                fandom: gInfo.fandom || null,
                regionOrCountry: 'KST (Global)',
                xHashtags: hashtags,
                xPostDraft:
                    daysUntil === 0
                        ? `Happy ${milestoneNumber}th Birthday to ${m.nameEn} of ${m.group}! Wishing an unforgettable year ahead. ${hashtags}`
                        : `[${dLabel}] ${m.nameEn} (${m.group}) turns ${milestoneNumber} on ${eventIso}! Get ready to celebrate, ${gInfo.fandom || 'fans'}! ${hashtags}`,
                sourceUrl: `https://en.wikipedia.org/wiki/${encodeURIComponent(m.group.replace(/\s+/g, '_'))}`,
                fetchedAtUtc: new Date().toISOString(),
            });
        }
    }

    // 2. Group debut anniversaries (major + rising mid-size)
    for (const g of KPOP_GROUPS) {
        if (!matchesArtistFilter(g.group, artistFilters)) continue;
        const { eventIso, daysUntil, milestoneNumber } = computeNextAnnualOccurrence(g.debutDate, kstToday);
        if (daysUntil <= windowDays) {
            const dLabel = daysUntil === 0 ? 'TODAY (D-DAY)' : `D-${daysUntil}`;
            const hashtags = buildHashtags(`${g.tag}${milestoneNumber}thAnniversary`, g.tag, 'KPOP');
            items.push({
                recordType: 'debut_anniversary',
                discoveryTier: 'CURATED_GROUP',
                group: g.group,
                memberNameEn: null,
                memberNameKo: null,
                title: `${g.group} — ${milestoneNumber}th Debut Anniversary`,
                eventDate: eventIso,
                originalDate: g.debutDate,
                daysUntil,
                dDayLabel: dLabel,
                milestoneNumber,
                agency: g.agency,
                fandom: g.fandom,
                regionOrCountry: 'KST (Global)',
                xHashtags: hashtags,
                xPostDraft:
                    daysUntil === 0
                        ? `Happy ${milestoneNumber}th Debut Anniversary to ${g.group} & ${g.fandom}! Celebrating ${milestoneNumber} years of iconic stages. ${hashtags}`
                        : `[${dLabel}] ${g.group} celebrates their ${milestoneNumber}th Debut Anniversary on ${eventIso}! ${hashtags}`,
                sourceUrl: `https://en.wikipedia.org/wiki/${encodeURIComponent(g.group.replace(/\s+/g, '_'))}`,
                fetchedAtUtc: new Date().toISOString(),
            });
        }
    }

    // 3. Dynamic Wikidata discovery for ALL K-POP artists (mid-size, indie, soloists, rookies)
    if (includeAllKpopWikidata) {
        const wikiItems = await fetchWikidataKpopBirthdays(kstToday, windowDays, artistFilters);
        for (const w of wikiItems) {
            const md = w.originalDate.slice(5);
            const kEn = `${w.memberNameEn.toLowerCase()}|${md}`;
            const kKo = w.memberNameKo ? `${w.memberNameKo}|${md}` : null;
            if (seenKeys.has(kEn) || (kKo && seenKeys.has(kKo))) continue;
            seenKeys.add(kEn);
            if (kKo) seenKeys.add(kKo);
            items.push(w);
        }
    }

    items.sort((a, b) => a.daysUntil - b.daysUntil || a.group.localeCompare(b.group));
    return items;
}

// ---------------------------------------------------------------------------
// MODULE 2: K-POP Live Tours, Japan Dome & Rookie Showcase Signals (RSS)
// ---------------------------------------------------------------------------
async function runToursModule(tourRegions, artistFilters, maxItems, includeRookieEvents) {
    const queries = [];
    if (artistFilters.length > 0) {
        for (const artist of artistFilters.slice(0, 5)) {
            queries.push({
                region: tourRegions.join('/') || 'Global',
                eventTier: 'ARTIST_TOUR',
                q: `"${artist}" ("world tour" OR "dome tour" OR "concert" OR "showcase" OR "fanmeeting")`,
            });
        }
    } else {
        for (const region of tourRegions.slice(0, 3)) {
            if (/japan/i.test(region)) {
                queries.push({
                    region: 'Japan',
                    eventTier: 'WORLD_OR_DOME_TOUR',
                    q: '"K-pop" ("Japan dome" OR "Tokyo Dome" OR "Kyocera Dome" OR "Japan tour" OR "Japan showcase")',
                });
            } else if (/us|america/i.test(region)) {
                queries.push({
                    region: 'US',
                    eventTier: 'WORLD_OR_DOME_TOUR',
                    q: '"K-pop" ("US tour" OR "North America tour" OR "stadium tour" OR "concert dates")',
                });
            } else {
                queries.push({
                    region: region || 'Global',
                    eventTier: 'WORLD_OR_DOME_TOUR',
                    q: '"K-pop" ("world tour" OR "concert dates" OR "dome tour" OR "arena tour" OR "fan concert")',
                });
            }
        }
        if (includeRookieEvents) {
            queries.push({
                region: 'Global (Rookie/Mid-size)',
                eventTier: 'ROOKIE_SHOWCASE_OR_FANCON',
                q: '"K-pop" ("debut showcase" OR "rookie" OR "fan-con" OR "fanmeeting" OR "first tour")',
            });
        }
    }

    const seen = new Set();
    const results = [];
    const perQueryCap = Math.max(4, Math.ceil(maxItems / Math.max(1, queries.length)));

    for (const { region, eventTier, q } of queries) {
        try {
            const url = `https://news.google.com/rss/search?q=${encodeURIComponent(q)}&hl=en-US&gl=US&ceid=US:en`;
            const xml = await fetchText(url);
            const itemMatches = [...xml.matchAll(/<item>([\s\S]*?)<\/item>/g)];
            let added = 0;

            for (const match of itemMatches) {
                if (added >= perQueryCap || results.length >= maxItems) break;
                const block = match[1];
                const rawTitle = decodeXmlEntities((block.match(/<title>([\s\S]*?)<\/title>/) || [])[1] || '');
                const link = decodeXmlEntities((block.match(/<link>([\s\S]*?)<\/link>/) || [])[1] || '');
                const pubDateRaw = decodeXmlEntities((block.match(/<pubDate>([\s\S]*?)<\/pubDate>/) || [])[1] || '');
                const sourceName = decodeXmlEntities((block.match(/<source[^>]*>([\s\S]*?)<\/source>/) || [])[1] || '');

                if (!rawTitle || !link) continue;
                const cleanTitle = sourceName && rawTitle.endsWith(` - ${sourceName}`)
                    ? rawTitle.slice(0, -(sourceName.length + 3)).trim()
                    : rawTitle;

                const dedupeKey = cleanTitle.toLowerCase().slice(0, 65);
                if (seen.has(dedupeKey)) continue;
                seen.add(dedupeKey);

                const detectedGroup = detectKnownGroup(cleanTitle) || (artistFilters[0] || 'K-POP');
                const venues = detectVenueOrCity(cleanTitle);
                const eventDate = pubDateRaw ? new Date(pubDateRaw).toISOString().slice(0, 10) : null;
                const isRookieSignal = eventTier === 'ROOKIE_SHOWCASE_OR_FANCON' || /rookie|debut|showcase|fan-con|fanmeeting/i.test(cleanTitle);
                const hashtags = buildHashtags(detectedGroup, isRookieSignal ? 'KPOPRookie' : 'KPOPLive', 'KPOPTour', 'KPOP');

                results.push({
                    recordType: 'tour_signal',
                    eventTier: isRookieSignal ? 'ROOKIE_SHOWCASE_OR_FANCON' : eventTier,
                    group: detectedGroup,
                    title: cleanTitle,
                    eventDate,
                    daysUntil: null,
                    regionOrCountry: venues.length ? venues.join(', ') : region,
                    detectedVenuesOrCities: venues,
                    publisher: sourceName || null,
                    xHashtags: hashtags,
                    xPostDraft: `${isRookieSignal ? '[ROOKIE / FAN-CON]' : '[LIVE TOUR INTEL]'} ${cleanTitle} ${hashtags}`,
                    sourceUrl: link,
                    fetchedAtUtc: new Date().toISOString(),
                });
                added += 1;
            }
        } catch (err) {
            log.warning(`Tour RSS fetch failed for "${q}": ${err.message}`);
        }
    }

    return results.slice(0, maxItems);
}

// ---------------------------------------------------------------------------
// MODULE 3: Apple Music Official Global Charts (KR / JP / US / GB)
// ---------------------------------------------------------------------------
async function runChartsModule(countries, artistFilters, maxItems) {
    const items = [];
    for (const rawCountry of countries.slice(0, 4)) {
        const country = String(rawCountry || 'kr').toLowerCase().trim();
        try {
            const url = `https://rss.marketingtools.apple.com/api/v2/${encodeURIComponent(country)}/music/most-played/25/songs.json`;
            const data = await fetchJson(url);
            const songs = data?.feed?.results || [];

            let count = 0;
            for (let idx = 0; idx < songs.length; idx++) {
                if (count >= maxItems) break;
                const s = songs[idx];
                const genres = (s.genres || []).map((g) => g.name);
                const isKpopGenre = genres.some((g) => /k-pop|korean/i.test(g));
                const knownGroup = detectKnownGroup(`${s.artistName} ${s.name}`);

                // For non-KR charts, prioritize K-POP or artist-filtered entries; for KR include top chart tracks
                if (artistFilters.length > 0 && !matchesArtistFilter(`${s.artistName} ${s.name}`, artistFilters)) {
                    continue;
                }
                if (country !== 'kr' && artistFilters.length === 0 && !isKpopGenre && !knownGroup && count >= 5) {
                    continue;
                }

                const rank = idx + 1;
                const hashtags = buildHashtags(knownGroup || s.artistName, 'AppleMusic', 'KPOPCharts', 'KPOP');

                items.push({
                    recordType: 'chart_rank',
                    group: knownGroup || s.artistName,
                    artistName: s.artistName,
                    title: `#${rank} (${country.toUpperCase()}) ${s.name} — ${s.artistName}`,
                    trackName: s.name,
                    rank,
                    eventDate: s.releaseDate || null,
                    daysUntil: null,
                    regionOrCountry: country.toUpperCase(),
                    genres,
                    isKpopTagged: isKpopGenre || Boolean(knownGroup),
                    artworkUrl: s.artworkUrl100 || null,
                    xHashtags: hashtags,
                    xPostDraft: `[CHART] "${s.name}" by ${s.artistName} ranks #${rank} on Apple Music ${country.toUpperCase()}! ${hashtags}`,
                    sourceUrl: s.url || null,
                    fetchedAtUtc: new Date().toISOString(),
                });
                count += 1;
            }
        } catch (err) {
            log.warning(`Apple Music chart fetch failed for ${country}: ${err.message}`);
        }
    }
    return items;
}

// ---------------------------------------------------------------------------
// MODULE 4: Official Label YouTube MV & Teaser Releases (Atom Feeds)
// ---------------------------------------------------------------------------
async function runMvReleasesModule(artistFilters, maxItems) {
    const items = [];
    const perChannel = Math.max(3, Math.ceil(maxItems / OFFICIAL_LABEL_YOUTUBE_CHANNELS.length) + 1);

    const feedResults = await Promise.allSettled(
        OFFICIAL_LABEL_YOUTUBE_CHANNELS.map(async (ch) => {
            const xml = await fetchText(`https://www.youtube.com/feeds/videos.xml?channel_id=${ch.channelId}`);
            const entries = [...xml.matchAll(/<entry>([\s\S]*?)<\/entry>/g)].slice(0, perChannel);
            return entries.map((m) => {
                const b = m[1];
                const title = decodeXmlEntities((b.match(/<title>([\s\S]*?)<\/title>/) || [])[1] || '');
                const videoId = decodeXmlEntities((b.match(/<yt:videoId>([\s\S]*?)<\/yt:videoId>/) || [])[1] || '');
                const published = decodeXmlEntities((b.match(/<published>([\s\S]*?)<\/published>/) || [])[1] || '');
                const link = videoId ? `https://www.youtube.com/watch?v=${videoId}` : null;
                const thumb = videoId ? `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg` : null;
                return { label: ch.label, labelTier: ch.labelTier || 'MAJOR_LABEL', title, videoId, published, link, thumb };
            });
        }),
    );

    for (const res of feedResults) {
        if (res.status !== 'fulfilled') continue;
        for (const v of res.value) {
            if (!v.title || !v.link) continue;
            if (!matchesArtistFilter(`${v.title} ${v.label}`, artistFilters)) continue;

            const isMvOrTeaser = /m\/v|official mv|music video|teaser|performance|live clip|stage/i.test(v.title);
            const isRookieOrDebut = /debut|1st single|1st mini|1st ep|pre-debut|showcase|rookie/i.test(v.title);
            const detectedGroup = detectKnownGroup(v.title) || v.label;
            const hashtags = buildHashtags(detectedGroup, isRookieOrDebut ? 'KPOPDebut' : 'KPOPMV', 'KPOP');

            items.push({
                recordType: 'official_mv_release',
                labelTier: v.labelTier,
                isRookieOrDebut,
                group: detectedGroup,
                label: v.label,
                title: v.title,
                eventDate: v.published ? v.published.slice(0, 10) : null,
                publishedAtUtc: v.published || null,
                daysUntil: null,
                regionOrCountry: 'Global (YouTube)',
                isMvOrTeaser,
                videoId: v.videoId,
                thumbnailUrl: v.thumb,
                xHashtags: hashtags,
                xPostDraft: `${isRookieOrDebut ? '[ROOKIE DEBUT]' : '[NEW RELEASE]'} ${v.title} (${v.label}) ${hashtags}`,
                sourceUrl: v.link,
                fetchedAtUtc: new Date().toISOString(),
            });
        }
    }

    items.sort((a, b) => String(b.publishedAtUtc || '').localeCompare(String(a.publishedAtUtc || '')));
    return items.slice(0, maxItems);
}

async function safeCharge(eventName, count = 1) {
    try {
        if (typeof Actor.charge === 'function') {
            await Actor.charge({ eventName, count });
        }
    } catch (err) {
        log.debug(`Actor.charge skipped (local/non-PPE): ${err.message}`);
    }
}

await Actor.init();

try {
    const input = (await Actor.getInput()) || {};
    const modes = Array.isArray(input.modes) && input.modes.length > 0
        ? input.modes.map((m) => String(m).toLowerCase().trim())
        : ['birthdays', 'tours', 'charts', 'mv_releases'];
    const artists = Array.isArray(input.artists) ? input.artists.filter(Boolean) : [];
    const birthdayWindowDays = Number(input.birthdayWindowDays) || 14;
    const includeAllKpopWikidata = input.includeAllKpopWikidata !== false;
    const includeRookieEvents = input.includeRookieEvents !== false;
    const tourRegions = Array.isArray(input.tourRegions) && input.tourRegions.length > 0 ? input.tourRegions : ['Japan', 'Global'];
    const chartCountries = Array.isArray(input.chartCountries) && input.chartCountries.length > 0 ? input.chartCountries : ['kr', 'jp', 'us'];
    const maxItemsPerModule = Number(input.maxItemsPerModule) || 15;

    log.info(`Starting K-POP Live Tour, Birthday & Chart Intel v1.1 | modes=${modes.join(',')} | window=${birthdayWindowDays}d | wikidata=${includeAllKpopWikidata} | rookies=${includeRookieEvents}`);

    if (modes.includes('birthdays')) {
        const bdays = await runBirthdaysModule(birthdayWindowDays, artists, includeAllKpopWikidata);
        if (bdays.length) await Actor.pushData(bdays);
        await safeCharge('kpop-intel-module', 1);
        log.info(`[birthdays] Pushed ${bdays.length} upcoming K-POP birthday/anniversary events.`);
    }

    if (modes.includes('tours')) {
        const tours = await runToursModule(tourRegions, artists, maxItemsPerModule, includeRookieEvents);
        if (tours.length) await Actor.pushData(tours);
        await safeCharge('kpop-intel-module', 1);
        log.info(`[tours] Pushed ${tours.length} K-POP live tour & rookie showcase signals.`);
    }

    if (modes.includes('charts')) {
        const charts = await runChartsModule(chartCountries, artists, maxItemsPerModule);
        if (charts.length) await Actor.pushData(charts);
        await safeCharge('kpop-intel-module', 1);
        log.info(`[charts] Pushed ${charts.length} Apple Music chart items.`);
    }

    if (modes.includes('mv_releases')) {
        const mvs = await runMvReleasesModule(artists, maxItemsPerModule);
        if (mvs.length) await Actor.pushData(mvs);
        await safeCharge('kpop-intel-module', 1);
        log.info(`[mv_releases] Pushed ${mvs.length} official label YouTube releases.`);
    }
} finally {
    await Actor.exit();
}
