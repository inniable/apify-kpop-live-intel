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
// MODULE 1: Birthdays & Debut Anniversaries (KST)
// ---------------------------------------------------------------------------
function runBirthdaysModule(windowDays, artistFilters) {
    const kstToday = getKstTodayParts();
    const groupMap = new Map(KPOP_GROUPS.map((g) => [g.group, g]));
    const items = [];

    // Member birthdays
    for (const m of KPOP_MEMBERS) {
        if (!matchesArtistFilter(`${m.group} ${m.nameEn} ${m.nameKo}`, artistFilters)) continue;
        const { eventIso, daysUntil, milestoneNumber } = computeNextAnnualOccurrence(m.birthday, kstToday);
        if (daysUntil <= windowDays) {
            const gInfo = groupMap.get(m.group) || {};
            const dLabel = daysUntil === 0 ? 'TODAY (D-DAY)' : `D-${daysUntil}`;
            const hashtags = `#${m.tag} #${gInfo.tag || m.group.replace(/\s+/g, '')} #KPOP`;
            items.push({
                recordType: 'birthday',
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

    // Group debut anniversaries
    for (const g of KPOP_GROUPS) {
        if (!matchesArtistFilter(g.group, artistFilters)) continue;
        const { eventIso, daysUntil, milestoneNumber } = computeNextAnnualOccurrence(g.debutDate, kstToday);
        if (daysUntil <= windowDays) {
            const dLabel = daysUntil === 0 ? 'TODAY (D-DAY)' : `D-${daysUntil}`;
            const hashtags = `#${g.tag}${milestoneNumber}thAnniversary #${g.tag} #KPOP`;
            items.push({
                recordType: 'debut_anniversary',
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

    items.sort((a, b) => a.daysUntil - b.daysUntil || a.group.localeCompare(b.group));
    return items;
}

// ---------------------------------------------------------------------------
// MODULE 2: K-POP Live Tours, Japan Dome & Showcase Signals (RSS Metadata)
// ---------------------------------------------------------------------------
async function runToursModule(tourRegions, artistFilters, maxItems) {
    const queries = [];
    if (artistFilters.length > 0) {
        for (const artist of artistFilters.slice(0, 5)) {
            queries.push({
                region: tourRegions.join('/') || 'Global',
                q: `"${artist}" ("world tour" OR "dome tour" OR "concert" OR "showcase" OR "fanmeeting")`,
            });
        }
    } else {
        for (const region of tourRegions.slice(0, 3)) {
            if (/japan/i.test(region)) {
                queries.push({
                    region: 'Japan',
                    q: '"K-pop" ("Japan dome" OR "Tokyo Dome" OR "Kyocera Dome" OR "Japan tour" OR "Japan showcase")',
                });
            } else if (/us|america/i.test(region)) {
                queries.push({
                    region: 'US',
                    q: '"K-pop" ("US tour" OR "North America tour" OR "stadium tour" OR "concert dates")',
                });
            } else {
                queries.push({
                    region: region || 'Global',
                    q: '"K-pop" ("world tour" OR "concert dates" OR "dome tour" OR "arena tour" OR "fan concert")',
                });
            }
        }
    }

    const seen = new Set();
    const results = [];

    for (const { region, q } of queries) {
        try {
            const url = `https://news.google.com/rss/search?q=${encodeURIComponent(q)}&hl=en-US&gl=US&ceid=US:en`;
            const xml = await fetchText(url);
            const itemMatches = [...xml.matchAll(/<item>([\s\S]*?)<\/item>/g)];

            for (const match of itemMatches) {
                if (results.length >= maxItems) break;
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
                const hashtags = buildHashtags(detectedGroup, 'KPOPLive', 'KPOPTour', 'KPOP');

                results.push({
                    recordType: 'tour_signal',
                    group: detectedGroup,
                    title: cleanTitle,
                    eventDate,
                    daysUntil: null,
                    regionOrCountry: venues.length ? venues.join(', ') : region,
                    detectedVenuesOrCities: venues,
                    publisher: sourceName || null,
                    xHashtags: hashtags,
                    xPostDraft: `[LIVE TOUR INTEL] ${cleanTitle} ${hashtags}`,
                    sourceUrl: link,
                    fetchedAtUtc: new Date().toISOString(),
                });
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
                return { label: ch.label, title, videoId, published, link, thumb };
            });
        }),
    );

    for (const res of feedResults) {
        if (res.status !== 'fulfilled') continue;
        for (const v of res.value) {
            if (!v.title || !v.link) continue;
            if (!matchesArtistFilter(`${v.title} ${v.label}`, artistFilters)) continue;

            const isMvOrTeaser = /m\/v|official mv|music video|teaser|performance|live clip|stage/i.test(v.title);
            const detectedGroup = detectKnownGroup(v.title) || v.label;
            const hashtags = buildHashtags(detectedGroup, 'KPOPMV', 'KPOP');

            items.push({
                recordType: 'official_mv_release',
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
                xPostDraft: `[NEW RELEASE] ${v.title} (${v.label}) ${hashtags}`,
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
    const tourRegions = Array.isArray(input.tourRegions) && input.tourRegions.length > 0 ? input.tourRegions : ['Japan', 'Global'];
    const chartCountries = Array.isArray(input.chartCountries) && input.chartCountries.length > 0 ? input.chartCountries : ['kr', 'jp', 'us'];
    const maxItemsPerModule = Number(input.maxItemsPerModule) || 15;

    log.info(`Starting K-POP Live Tour, Birthday & Chart Intel | modes=${modes.join(',')} | window=${birthdayWindowDays}d`);

    if (modes.includes('birthdays')) {
        const bdays = runBirthdaysModule(birthdayWindowDays, artists);
        if (bdays.length) await Actor.pushData(bdays);
        await safeCharge('kpop-intel-module', 1);
        log.info(`[birthdays] Pushed ${bdays.length} upcoming K-POP birthday/anniversary events.`);
    }

    if (modes.includes('tours')) {
        const tours = await runToursModule(tourRegions, artists, maxItemsPerModule);
        if (tours.length) await Actor.pushData(tours);
        await safeCharge('kpop-intel-module', 1);
        log.info(`[tours] Pushed ${tours.length} K-POP live tour & concert signals.`);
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
