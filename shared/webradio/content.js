const RADIO_PROVIDER = import.meta.env?.VITE_RADIO_PROVIDER || 'direct-https';
const RADIO_ENDPOINTS = {
  'direct-https': {
    stream: import.meta.env?.VITE_STREAM_URL || 'https://stream.b-side-radio.com/stream',
    nowPlaying: import.meta.env?.VITE_NOW_PLAYING_URL || 'https://stream.b-side-radio.com/status-json.xsl?mount=/stream',
  },
  legacy: {
    stream: '/api/radio/legacy/stream',
    nowPlaying: '/api/radio/legacy/status-json.xsl?mount=/stream',
  },
  azuracast: {
    stream: '/api/radio/azuracast/listen/bside_radio/radio.mp3',
    nowPlaying: '/api/radio/azuracast/api/nowplaying',
  },
};

export const STREAM_URL = RADIO_ENDPOINTS[RADIO_PROVIDER].stream;
export const NOW_PLAYING_URL = RADIO_ENDPOINTS[RADIO_PROVIDER].nowPlaying;

export function cleanSongText(value) {
  return String(value || '')
    .replace(/\.[a-z0-9]{2,4}$/i, '') // Remove file extensions
    .replace(/\s*[-–—]\s*HT[A-Za-z0-9\s]*$/i, '') // Remove HT garbage at end
    .replace(/\s*[-–—]\s*[-–—]\s+.*$/i, '') // Remove everything after double dash
    .trim();
}

function normalizeWhitespace(value) {
  // Replace all types of dashes and spaces with single space-dash-space
  return String(value || '')
    .replace(/\s*[-–—]+\s*/g, ' - ')
    .trim();
}

function removeRadioDjTopic(value) {
  return String(value || '')
    .split(/\s+-\s+/)
    .filter((part) => part.trim().toLowerCase() !== 'topic')
    .join(' - ')
    .trim();
}

function parseMBRecasterTitle(titleString) {
  /**
   * Parse MBRecaster format: $artist$ ** $title$ ** $comment$ ** $image$
   * Smart artist extraction:
   * - Remove " - TOPIC" from $artist$ FIRST
   * - If title contains '-' → artist = cleaned_$artist$ + first part of title before dash
   */
  if (!titleString) {
    return { artist: null, title: null, comment: null };
  }

  // Remove image filename at the end (HTxxxx.jpg pattern)
  let cleaned = String(titleString)
    .replace(/\s*\*\*\s*HT[^*]*\.jpg\s*$/i, '')
    .replace(/\s*\*\*\s*\[Capture.*?\.png\].*$/i, '')
    .trim();

  if (!cleaned) {
    return { artist: null, title: null, comment: null };
  }

  // Split by " ** " separator
  const parts = cleaned.split('**').map((p) => p.trim());

  if (parts.length < 2) {
    return { artist: null, title: null, comment: null };
  }

  let artistFromFirst = parts[0] || null;
  const titleRaw = parts[1] || null;

  // Remove " - TOPIC" from artist FIRST (case-insensitive)
  if (artistFromFirst) {
    artistFromFirst = artistFromFirst.replace(/\s*-\s*TOPIC\s*$/i, '').trim();
  }

  let artist = artistFromFirst;
  let title = titleRaw;

  // Check if title contains a dash - if so, extract artist part and combine with $artist$
  if (titleRaw && titleRaw.includes('-')) {
    const dashParts = titleRaw.split('-', 1); // Split only on first dash
    const artistPartFromTitle = dashParts[0]?.trim();
    const realTitle = titleRaw.substring(titleRaw.indexOf('-') + 1).trim();

    // Combine cleaned artist from first position with artist part from title
    if (artistFromFirst && artistPartFromTitle) {
      artist = `${artistFromFirst} - ${artistPartFromTitle}`;
    } else if (artistPartFromTitle) {
      artist = artistPartFromTitle;
    } else {
      artist = artistFromFirst;
    }
    title = realTitle;
  }

  // Get comment
  const comment = parts[2]?.trim() || null;

  return { artist, title, comment };
}

export { parseMBRecasterTitle };

export function cleanTrackMetadata(value) {
  return cleanSongText(removeRadioDjTopic(value)).replace(/^(?:BSL|BSK|FZ|HT|ML|SKB|SKE|TOP(?!IC)|TT|WU)/, '').trimStart();
}

export function splitSongText(value) {
  return cleanSongText(removeRadioDjTopic(value))
    .split(' - ')
    .map((part) => part.trim())
    .filter(Boolean);
}

export function findTraxsourceId(parts, fallbackText) {
  for (const part of parts) {
    const match = String(part || '').match(/\b(\d{5,})\b/);
    if (match) {
      return match[1];
    }
  }

  const fallbackMatch = String(fallbackText || '').match(/\b(\d{5,})\b/);
  return fallbackMatch ? fallbackMatch[1] : null;
}

export function getWebRadioStreamUrl() {
  return STREAM_URL;
}

export function getWebRadioNowPlayingUrl() {
  return NOW_PLAYING_URL;
}

export function getWebRadioProvider() {
  return RADIO_PROVIDER;
}

export function extractStation(nowPlayingResponse, fallbackStationId = 1) {
  if (!nowPlayingResponse) {
    return null;
  }

  if (Array.isArray(nowPlayingResponse) && nowPlayingResponse.length > 0) {
    return nowPlayingResponse.find((station) => Number(station?.station?.id ?? station?.id) === Number(fallbackStationId)) || nowPlayingResponse[0] || null;
  }

  if (Array.isArray(nowPlayingResponse.stations)) {
    return (
      nowPlayingResponse.stations.find((station) => Number(station?.station?.id ?? station?.id) === Number(fallbackStationId)) ||
      nowPlayingResponse.stations[0] ||
      null
    );
  }

  if (nowPlayingResponse.station) {
    const station = nowPlayingResponse.station;
    if (Number(station?.id ?? station?.station?.id) === Number(fallbackStationId)) {
      return nowPlayingResponse;
    }
  }

  return nowPlayingResponse;
}

export function normalizeNowPlayingPayload(payload, fallbackStationId = 1) {
  const icecastSource = payload?.icestats?.source;
  if (icecastSource) {
    const source = Array.isArray(icecastSource)
      ? icecastSource.find((item) => String(item?.listenurl || '').endsWith('/stream')) || icecastSource[0]
      : icecastSource;
    
    // Use the new MBRecaster parser
    const parsed = parseMBRecasterTitle(source?.title);
    console.log('[MBRecaster Raw]', source?.title);
    console.log('[MBRecaster Parsed]', parsed);
    
    // Don't clean metadata yet - preserve what we parsed
    const trackArtist = parsed.artist || '';
    const trackTitle = parsed.title || '';
    const trackComment = parsed.comment || '';

    // Only apply cleanTrackMetadata if we have values (to avoid emptying them)
    const finalArtist = trackArtist ? cleanTrackMetadata(trackArtist) : trackArtist;
    const finalTitle = trackTitle ? cleanTrackMetadata(trackTitle) : trackTitle;

    console.log('[Final Artist]', finalArtist);
    console.log('[Final Title]', finalTitle);

    return {
      stationId: fallbackStationId,
      stationName: source?.server_name || 'B Side Radio',
      artist: finalArtist,
      title: finalTitle,
      comment: trackComment,
      text: '',
      imageUrl: '',
      hasLiveTrack: Boolean(finalTitle && finalArtist),
      traxsourceId: findTraxsourceId([finalArtist, finalTitle, trackComment], source?.title),
      raw: payload,
    };
  }

  const station = extractStation(payload, fallbackStationId);
  const nowPlaying = station?.now_playing || station?.nowplaying || station?.live || payload?.now_playing || payload?.nowplaying || payload?.live || null;
  const track = nowPlaying?.song || nowPlaying?.track || nowPlaying || {};
  const rawText = removeRadioDjTopic(track?.text || track?.subtitle || track?.title || track?.name || station?.text || nowPlaying?.text || '');
  const parts = splitSongText(rawText);
  const artistName = cleanTrackMetadata(track?.artist || track?.artist_name || track?.artiste || track?.artists?.[0]?.name || parts[0] || '');
  const title = cleanTrackMetadata(track?.title || track?.name || parts[1] || '')
    .replace(/\s+-\s+-\s*no_cover_image$/i, '')
    .trim();
  const traxsourceId = track?.traxsource_id || track?.traxsourceId || track?.id_traxsource || track?.idTraxsource || findTraxsourceId(parts, rawText);
  const text = traxsourceId ? [artistName, title, traxsourceId].filter(Boolean).join(' - ') : [artistName, title].filter(Boolean).join(' - ') || cleanSongText(rawText);
  const imageUrl = track?.art || track?.image || track?.cover || track?.album_art || nowPlaying?.art || nowPlaying?.image || station?.art || '';

  return {
    stationId: Number(station?.station?.id ?? station?.id ?? fallbackStationId),
    stationName: station?.station?.name || station?.name || '',
    artist: artistName,
    title,
    comment: track?.comment || nowPlaying?.comment || '',
    text,
    imageUrl,
    hasLiveTrack: Boolean(title && artistName),
    traxsourceId,
    raw: payload,
  };
}

export function buildTraxsourceText(track) {
  if (!track) {
    return '';
  }

  const parts = [track.artist, track.title, track.text].filter(Boolean);
  const baseText = parts.join(' - ');
  return track.traxsourceId ? `${baseText} [traxsource:${track.traxsourceId}]` : baseText;
}

export function parseLegacyNowPlayingResponse(responseText) {
  const normalized = responseText.replace(/,\s*([}\]])/g, '$1');

  try {
    return JSON.parse(normalized);
  } catch {
    const openingBraces = (normalized.match(/\{/g) || []).length;
    const closingBraces = (normalized.match(/\}/g) || []).length;
    const missingBraces = openingBraces - closingBraces;

    if (missingBraces < 1 || missingBraces > 2) {
      throw new Error('Legacy nowplaying response is malformed.');
    }

    return JSON.parse(`${normalized}${'}'.repeat(missingBraces)}`);
  }
}

export async function fetchWebRadioNowPlaying(fetchImpl = globalThis.fetch) {
  if (typeof fetchImpl !== 'function') {
    throw new Error('fetch is not available.');
  }

  const response = await fetchImpl(getWebRadioNowPlayingUrl(), {
    headers: {
      Accept: 'application/json',
    },
  });

  if (!response.ok) {
    throw new Error(`Unable to load nowplaying (${response.status}).`);
  }

  let responseText = await response.text();
  
  // Fix malformed JSON from Icecast
  // 1. Remove trailing commas before closing braces/brackets
  responseText = responseText.replace(/,(\s*[}\]])/g, '$1');
  
  // 2. Count opening and closing braces to fix incomplete JSON
  const openBraces = (responseText.match(/\{/g) || []).length;
  const closeBraces = (responseText.match(/\}/g) || []).length;
  const missingBraces = openBraces - closeBraces;
  
  if (missingBraces > 0) {
    responseText = responseText.trim() + '}'.repeat(missingBraces);
  }
  
  let payload;

  try {
    payload = JSON.parse(responseText);
  } catch (error) {
    console.error('[Radio API Parse Error]', error.message);
    if (RADIO_PROVIDER !== 'legacy') {
      throw error;
    }
    payload = parseLegacyNowPlayingResponse(responseText);
  }

  return normalizeNowPlayingPayload(payload, 1);
}
