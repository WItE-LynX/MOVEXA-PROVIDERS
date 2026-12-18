// HiAnime provider for MOVEXA — MIT License
// Site: https://hianime.to (HiAnime API v2: /api/v2/hianime)
//
// Implements getInfo, getHome (no paged rows, matching the host contract),
// popular, search, getDetail, getEpisodes and getVideoSources.

var HI_BASE = 'https://hianime.to';
var HI_ALT_BASES = ['https://hianimez.to', 'https://aniwatchtv.to'];
var HI_API = '/api/v2/hianime';
var HI_UA = 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Mobile Safari/537.36';
var _hiBase = HI_BASE;

function _hiBases() {
  var out = [_hiBase];
  var all = [HI_BASE].concat(HI_ALT_BASES);
  for (var i = 0; i < all.length; i++) {
    if (out.indexOf(all[i]) === -1) out.push(all[i]);
  }
  return out;
}

function _hiHeaders(extra) {
  var out = {
    'User-Agent': HI_UA,
    'Accept': 'application/json, text/html;q=0.9, */*;q=0.8',
    'Accept-Language': 'en-US,en;q=0.9'
  };
  if (extra) for (var k in extra) out[k] = extra[k];
  return out;
}

// Fetch raw text from the first reachable mirror.
function _hiGet(path, extraHeaders, timeoutMs) {
  var bases = _hiBases();
  var index = 0;
  var lastError = null;
  function attempt() {
    if (index >= bases.length) {
      return Promise.reject(lastError || new Error('HiAnime: request failed'));
    }
    var base = bases[index++];
    var url = /^https?:\/\//i.test(path) ? path : base + path;
    return fetch(url, {
      headers: _hiHeaders(extraHeaders),
      timeoutMs: timeoutMs || 12000
    }).then(function (res) {
      if (!res.ok) throw new Error('HiAnime: HTTP ' + res.status);
      return res.body || '';
    }).catch(function (err) {
      lastError = err;
      if (index >= bases.length) throw err;
      return attempt();
    });
  }
  return attempt();
}

// API JSON request; rotates mirrors on transport errors or non-JSON replies.
function _hiApi(path, extraHeaders, timeoutMs) {
  var bases = _hiBases();
  var index = 0;
  var lastError = null;
  function attempt() {
    if (index >= bases.length) {
      return Promise.reject(lastError || new Error('HiAnime: API request failed'));
    }
    var base = bases[index++];
    var url = base + HI_API + path;
    return fetch(url, {
      headers: _hiHeaders(extraHeaders),
      timeoutMs: timeoutMs || 12000
    }).then(function (res) {
      if (!res.ok) throw new Error('HiAnime: HTTP ' + res.status);
      var j;
      try { j = JSON.parse(res.body || 'null'); }
      catch (e) { throw new Error('HiAnime: bad JSON'); }
      if (!j || j.success === false) throw new Error('HiAnime: API error');
      _hiBase = base;
      return j;
    }).catch(function (err) {
      lastError = err;
      if (index >= bases.length) throw err;
      return attempt();
    });
  }
  return attempt();
}

function _hiAttr(tag, name) {
  var m = new RegExp(name + '\\s*=\\s*["\']([^"\']*)["\']', 'i').exec(tag || '');
  return m ? m[1] : '';
}

function _hiWatchId(url) {
  var s = String(url || '').trim();
  var m = /\/watch\/([^\/?#]+)/i.exec(s);
  if (m) return m[1];
  if (/^[a-z0-9-]+$/i.test(s)) return s;
  return '';
}

function _hiItem(anime) {
  if (!anime || typeof anime !== 'object') return null;
  var id = anime.id || anime.animeId || anime.slug || '';
  var name = anime.name || anime.title || anime.englishName || '';
  if (!id || !name) return null;
  var poster = anime.poster || anime.image || anime.thumbnail || anime.cover || '';
  var out = {
    title: String(name),
    url: HI_BASE + '/watch/' + id,
    cover: poster ? absUrl(String(poster), HI_BASE) : '',
    type: 'anime'
  };
  if (anime.episodes && typeof anime.episodes === 'object') {
    if (typeof anime.episodes.sub === 'number') out.subCount = anime.episodes.sub;
    if (typeof anime.episodes.dub === 'number') out.dubCount = anime.episodes.dub;
  }
  return out;
}

// Scrapes .flw-item cards (used when the API is blocked/moved).
function _hiParseCards(html) {
  var text = String(html || '');
  var order = [];
  var byUrl = {};
  var re = /<a\b[^>]*href=["']([^"']*\/watch\/[^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi;
  var m;
  while ((m = re.exec(text)) !== null) {
    var abs = absUrl(m[1].replace(/&amp;/g, '&'), _hiBase);
    var id = _hiWatchId(abs);
    if (!id) continue;
    var key = HI_BASE + '/watch/' + id;
    var inner = m[2] || '';
    var img = /<img\b[^>]*>/i.exec(inner);
    var cover = '';
    if (img) {
      cover = _hiAttr(img[0], 'data-src') || _hiAttr(img[0], 'src');
      if (cover) cover = absUrl(cover, HI_BASE);
    }
    var title = htmlText(inner);
    if (!title && img) title = _hiAttr(img[0], 'alt');
    title = htmlText(title || '');
    var entry = byUrl[key];
    if (!entry) {
      entry = { title: '', url: key, cover: '', type: 'anime' };
      byUrl[key] = entry;
      order.push(key);
    }
    if (title && (!entry.title || entry.title.length < title.length)) entry.title = title;
    if (cover && !entry.cover) entry.cover = cover;
  }
  var out = [];
  for (var i = 0; i < order.length; i++) {
    var card = byUrl[order[i]];
    if (!card.title) {
      card.title = card.url.split('/watch/')[1].replace(/-/g, ' ');
      card.title = card.title.replace(/\b\w/g, function (c) { return c.toUpperCase(); });
    }
    out.push(card);
  }
  return out;
}

function _hiItemsFromList(list) {
  var out = [];
  if (!Array.isArray(list)) return out;
  for (var i = 0; i < list.length; i++) {
    var item = _hiItem(list[i]);
    if (item) out.push(item);
  }
  return out;
}

var HI_SECTION_TITLES = {
  spotlight: 'Spotlight',
  trending: 'Trending',
  topAiring: 'Top Airing',
  mostPopular: 'Most Popular',
  mostFavorite: 'Most Favorite',
  latestCompleted: 'Latest Completed',
  latestEpisode: 'Latest Episodes',
  newAdded: 'Newly Added',
  topUpcoming: 'Top Upcoming',
  topTen: 'Top Ten'
};

function getInfo() {
  return {
    name: 'HiAnime',
    lang: 'en',
    baseUrl: HI_BASE,
    logo: HI_BASE + '/favicon.ico',
    type: 'anime',
    version: '1.0.0'
  };
}

function getHome(opts) {
  return _hiApi('/home', null, 12000).then(function (j) {
    var anime = j && j.data && j.data.anime ? j.data.anime : null;
    var rows = [];
    if (anime) {
      var keys = Object.keys(anime);
      for (var i = 0; i < keys.length; i++) {
        var key = keys[i];
        var section = anime[key];
        var list = null;
        if (Array.isArray(section)) list = section;
        else if (section && Array.isArray(section.animes)) list = section.animes;
        if (!list) continue;
        var items = _hiItemsFromList(list);
        if (!items.length) continue;
        rows.push({
          id: key,
          title: HI_SECTION_TITLES[key] || key.replace(/([A-Z])/g, ' $1').replace(/^./, function (c) { return c.toUpperCase(); }),
          items: items.slice(0, 24)
        });
      }
    }
    if (rows.length) return rows;
    throw new Error('HiAnime: empty home payload');
  }).catch(function () {
    // HTML fallback for mirrors that block the JSON API.
    return _hiGet('/', null, 12000).then(function (html) {
      var items = _hiParseCards(html);
      if (!items.length) return [];
      return [{ id: 'trending', title: 'Trending', items: items.slice(0, 30) }];
    });
  });
}

function popular(opts) {
  return getHome(opts).then(function (rows) {
    for (var i = 0; i < rows.length; i++) {
      if (rows[i].items && rows[i].items.length) return rows[i].items;
    }
    return [];
  });
}

function search(query, page, opts) {
  var q = String(query == null ? '' : query).trim();
  if (!q) return Promise.resolve([]);
  var p = Math.max(1, parseInt(page, 10) || 1);
  var apiPath = '/search?q=' + encodeURIComponent(q) + '&page=' + p;
  return _hiApi(apiPath, null, 12000).then(function (j) {
    var data = j && j.data ? j.data : {};
    var list = data.animes || data.results || [];
    return _hiItemsFromList(list).slice(0, 40);
  }).catch(function () {
    var fallbackPath = '/ajax/v2/search?keyword=' + encodeURIComponent(q) + '&page=' + p;
    return _hiGet(fallbackPath, {
      'X-Requested-With': 'XMLHttpRequest',
      'Referer': _hiBase + '/home'
    }, 12000).then(function (body) {
      try {
        var j = JSON.parse(body || 'null');
        if (j && typeof j.html === 'string') return _hiParseCards(j.html).slice(0, 40);
      } catch (e) {}
      return _hiParseCards(body).slice(0, 40);
    }).catch(function () {
      return _hiGet('/search?keyword=' + encodeURIComponent(q) + '&page=' + p, null, 12000)
        .then(function (html) { return _hiParseCards(html).slice(0, 40); });
    });
  });
}

function _hiEpisodeList(animeId, dataPayload) {
  var id = String(animeId || '').trim();
  if (!id) return [];
  var raw = null;
  if (dataPayload && dataPayload.data) {
    var d = dataPayload.data;
    raw = (d.animes && d.animes.episodes) || d.episodes || (Array.isArray(d) ? d : null);
  } else if (dataPayload && Array.isArray(dataPayload.episodes)) {
    raw = dataPayload.episodes;
  }
  if (!Array.isArray(raw)) return [];
  var out = [];
  for (var i = 0; i < raw.length; i++) {
    var ep = raw[i];
    if (!ep) continue;
    var number = parseFloat(ep.number);
    if (isNaN(number)) number = i + 1;
    var epId = ep.episodeId || ep.id || (id + '?ep=' + (ep.episodeId || number));
    out.push({
      title: ep.title || ('Episode ' + number),
      number: number,
      url: 'hi://watch?anime=' + encodeURIComponent(id) + '&ep=' + encodeURIComponent(String(epId)),
      filler: ep.isFiller === true
    });
  }
  return out;
}

function _hiFetchEpisodes(animeId) {
  var id = String(animeId || '').trim();
  if (!id) return Promise.resolve([]);
  return _hiApi('/anime/' + encodeURIComponent(id) + '/episodes', null, 12000)
    .then(function (j) { return _hiEpisodeList(id, j); })
    .catch(function () { return []; });
}

function getEpisodes(url, opts) {
  var id = _hiWatchId(url);
  if (!id) {
    var m = /[?&]anime=([^&]+)/.exec(String(url || ''));
    if (m) { try { id = decodeURIComponent(m[1]); } catch (e) { id = m[1]; } }
  }
  if (!id) return Promise.resolve([]);
  return _hiFetchEpisodes(id);
}

function getDetail(url, opts) {
  var id = _hiWatchId(url);
  if (!id) return Promise.reject(new Error('HiAnime: invalid title URL'));
  return _hiApi('/anime/' + encodeURIComponent(id), null, 12000).then(function (j) {
    var data = j && j.data ? j.data : {};
    var anime = data.anime || data;
    var info = anime.info || anime;
    var more = anime.moreInfo || {};
    var title = info.name || anime.name || id;
    var cover = info.poster || anime.poster || '';
    if (cover) cover = absUrl(String(cover), _hiBase);
    var description = htmlText(info.description || anime.description || '');
    var yearMatch = /(\d{4})/.exec(more.aired || info.aired || '');
    var type = (info.stats && info.stats.type) || info.type || 'anime';
    return _hiFetchEpisodes(id).then(function (episodes) {
      return {
        title: String(title),
        url: HI_BASE + '/watch/' + id,
        cover: cover,
        description: description,
        year: yearMatch ? parseInt(yearMatch[1], 10) : undefined,
        type: String(type).toLowerCase().indexOf('movie') >= 0 ? 'movie' : 'anime',
        episodes: episodes
      };
    });
  });
}

function _hiParseSourcePayload(data, referer) {
  var sources = [];
  var subtitles = [];
  if (!data || typeof data !== 'object') return { sources: sources, subtitles: subtitles };
  var seen = {};
  var rawSources = data.sources || data.source || [];
  if (rawSources && !Array.isArray(rawSources)) rawSources = [rawSources];
  if (Array.isArray(rawSources)) {
    for (var i = 0; i < rawSources.length; i++) {
      var s = rawSources[i];
      if (!s) continue;
      var u = typeof s === 'string' ? s : (s.url || s.file || s.src || s.link || '');
      if (!u || !/^https?:\/\//i.test(String(u)) || seen[u]) continue;
      seen[u] = true;
      var kind = String((s && s.type) || '').toLowerCase();
      var isHls = kind === 'hls' || /\.m3u8(\?|#|$)/i.test(String(u)) || /master\.m3u8/i.test(String(u));
      var quality = (s && (s.quality || s.label || s.resolution)) || (_hiQualityFromUrl(String(u)) || 'Auto');
      sources.push({
        url: String(u),
        quality: quality,
        isM3u8: isHls,
        name: 'HiAnime',
        type: isHls ? 'hls' : 'mp4',
        headers: {
          'Referer': referer || (HI_BASE + '/'),
          'Origin': HI_BASE,
          'User-Agent': HI_UA
        }
      });
    }
  }
  var tracks = data.tracks || data.subtitles || data.captions || [];
  if (Array.isArray(tracks)) {
    for (var t = 0; t < tracks.length; t++) {
      var tr = tracks[t];
      if (!tr) continue;
      var tu = typeof tr === 'string' ? tr : (tr.file || tr.url || tr.src || '');
      if (!tu || !/^https?:\/\//i.test(String(tu))) continue;
      subtitles.push({
        url: String(tu),
        lang: tr.label || tr.lang || tr.kind || tr.language || 'Subtitles'
      });
    }
  }
  return { sources: sources, subtitles: subtitles };
}

function _hiQualityFromUrl(url) {
  var m = /(?:^|[^0-9])(2160|1440|1080|720|480|360)p/i.exec(url);
  return m ? (m[1] + 'p') : '';
}

function _hiParseEpisodeData(data) {
  var s = String(data || '').trim();
  var out = { anime: '', ep: '' };
  if (s.indexOf('hi://') === 0) {
    var q = s.indexOf('?');
    var query = q >= 0 ? s.slice(q + 1) : '';
    var parts = query.split('&');
    for (var i = 0; i < parts.length; i++) {
      var kv = parts[i].split('=');
      var val = kv.slice(1).join('=');
      try { val = decodeURIComponent(val); } catch (e) {}
      if (kv[0] === 'anime') out.anime = val;
      else if (kv[0] === 'ep') out.ep = val;
    }
    return out;
  }
  var watch = /\/watch\/([^\/?#]+)/i.exec(s);
  if (watch) out.anime = watch[1];
  var epMatch = /[?&]ep=([^&#]+)/i.exec(s);
  if (epMatch) out.ep = epMatch[1];
  return out;
}

function _hiServerList(episodeId, category) {
  var path = '/episode/servers?animeEpisodeId=' + encodeURIComponent(episodeId) +
    '&category=' + encodeURIComponent(category) + '&type=' + encodeURIComponent(category);
  return _hiApi(path, { 'Referer': _hiBase + '/' }, 10000).then(function (j) {
    var d = j && j.data ? j.data : {};
    var list = d[category] || (category === 'dub' ? d.dub : d.sub) || d.servers || [];
    if (!Array.isArray(list)) list = [];
    var out = [];
    for (var i = 0; i < list.length; i++) {
      var server = list[i];
      if (!server) continue;
      var sid = server.serverId || server.id || server.serverName || '';
      if (sid) out.push(String(sid));
    }
    return out;
  });
}

function _hiEpisodeSources(episodeId, serverId, category) {
  var base = '/episode/sources?animeEpisodeId=' + encodeURIComponent(episodeId) +
    '&server=' + encodeURIComponent(serverId) +
    '&category=' + encodeURIComponent(category);
  return _hiApi(base, { 'Referer': _hiBase + '/' }, 12000).then(function (j) {
    return _hiParseSourcePayload(j && j.data, _hiBase + '/');
  }).catch(function () {
    var alt = '/episode/sources?animeEpisodeId=' + encodeURIComponent(episodeId) +
      '&server=' + encodeURIComponent(serverId) +
      '&type=' + encodeURIComponent(category);
    return _hiApi(alt, { 'Referer': _hiBase + '/' }, 12000).then(function (j) {
      return _hiParseSourcePayload(j && j.data, _hiBase + '/');
    });
  });
}

// Last-resort resolver when the v2 API is unavailable: old ajax endpoints give
// a server list and an embed link. Try to pull a direct playlist out of it.
function _hiAjaxFallback(animeId, epId) {
  var episodeToken = epId;
  var watchMatch = /\?ep=([^&]+)/.exec(String(epId));
  if (watchMatch) episodeToken = watchMatch[1];
  return _hiGet('/ajax/v2/episode/servers?episodeId=' + encodeURIComponent(episodeToken), {
    'X-Requested-With': 'XMLHttpRequest',
    'Referer': _hiBase + '/watch/' + animeId + '?ep=' + episodeToken
  }, 12000).then(function (body) {
    var html = body;
    try {
      var j = JSON.parse(body || 'null');
      if (j && typeof j.html === 'string') html = j.html;
    } catch (e) {}
    var ids = [];
    var re = /data-id=["'](\d+)["']/gi;
    var m;
    while ((m = re.exec(html)) !== null) {
      if (ids.indexOf(m[1]) === -1) ids.push(m[1]);
    }
    if (!ids.length) throw new Error('HiAnime: no fallback servers');
    return ids.slice(0, 2);
  }).then(function (ids) {
    return Promise.all(ids.map(function (sid) {
      return _hiGet('/ajax/v2/episode/sources?id=' + encodeURIComponent(sid), {
        'X-Requested-With': 'XMLHttpRequest',
        'Referer': _hiBase + '/'
      }, 12000).then(function (body) {
        var j = JSON.parse(body || 'null');
        var link = j && j.link;
        if (!link) return { sources: [], subtitles: [] };
        return _hiGet(link, { 'Referer': _hiBase + '/' }, 10000).then(function (embed) {
          var payload = { raw: embed };
          var direct = /"(?:file|url|src)"\s*:\s*"(https?:\\?\/\\?\/[^"]+?\.m3u8[^"]*)"/i.exec(embed);
          if (direct) {
            payload.sources = [{ url: direct[1].replace(/\\\//g, '/'), type: 'hls' }];
          }
          return _hiParseSourcePayload(payload, link);
        }).catch(function () { return { sources: [], subtitles: [] }; });
      }).catch(function () { return { sources: [], subtitles: [] }; });
    }));
  });
}

function getVideoSources(data, fast) {
  var ep = _hiParseEpisodeData(data);
  if (!ep.anime || !ep.ep) {
    return Promise.reject(new Error('HiAnime: episode id is missing'));
  }
  var episodeId = ep.ep;
  if (episodeId.indexOf('?ep=') === -1) episodeId = ep.anime + '?ep=' + ep.ep;

  function collect(category, attempt) {
    return _hiServerList(episodeId, category).then(function (servers) {
      if (!servers.length) throw new Error('HiAnime: no servers');
      var picked = servers.slice(0, 2);
      return Promise.all(picked.map(function (serverId) {
        return _hiEpisodeSources(episodeId, serverId, category)
          .catch(function () { return { sources: [], subtitles: [] }; });
      })).then(function (results) {
        var sources = [];
        var subtitles = [];
        var seen = {};
        var subSeen = {};
        for (var i = 0; i < results.length; i++) {
          var part = results[i];
          for (var s = 0; s < part.sources.length; s++) {
            var src = part.sources[s];
            if (seen[src.url]) continue;
            seen[src.url] = true;
            sources.push(src);
          }
          for (var t = 0; t < part.subtitles.length; t++) {
            var sub = part.subtitles[t];
            if (subSeen[sub.url]) continue;
            subSeen[sub.url] = true;
            subtitles.push(sub);
          }
        }
        if (!sources.length) throw new Error('HiAnime: no sources');
        return { sources: sources, subtitles: subtitles };
      });
    });
  }

  return collect('sub', 0).catch(function () {
    return collect('dub', 1);
  }).catch(function () {
    return _hiAjaxFallback(ep.anime, ep.ep).then(function (results) {
      var sources = [];
      var subtitles = [];
      var seen = {};
      var subSeen = {};
      for (var i = 0; i < results.length; i++) {
        var part = results[i];
        for (var s = 0; s < part.sources.length; s++) {
          var src = part.sources[s];
          if (seen[src.url]) continue;
          seen[src.url] = true;
          sources.push(src);
        }
        for (var t = 0; t < part.subtitles.length; t++) {
          var sub = part.subtitles[t];
          if (subSeen[sub.url]) continue;
          subSeen[sub.url] = true;
          subtitles.push(sub);
        }
      }
      if (!sources.length) throw new Error('HiAnime: no playable sources found');
      return { sources: sources, subtitles: subtitles };
    });
  });
}
