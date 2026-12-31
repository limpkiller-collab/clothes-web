// 옷장 API 클라이언트.
// 우선: Cloudflare Worker + KV 엣지 캐시(c 토큰, 읽기 0.1~0.2초). 폴백: 전용 GAS 직접 호출.
// 토큰·sid는 메모리 전용(브라우저 저장소에 두지 않는다).
var ClothesApi = (function () {
  var sid = '';
  var cTok = '';
  var wBase = function () { return String(APP_CONFIG.WORKER_API_BASE || '').replace(/\/+$/, ''); };

  function postGas(body) {
    var ctrl = new AbortController();
    var timer = setTimeout(function () { ctrl.abort(); }, APP_CONFIG.API_TIMEOUT_MS || 45000);
    return fetch(APP_CONFIG.API_BASE_URL, {
      method: 'POST', redirect: 'follow', credentials: 'omit',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify(body), signal: ctrl.signal
    }).then(function (res) {
      if (!res.ok) throw new Error('SERVER_ERROR');
      return res.json().catch(function () { throw new Error('SERVER_ERROR'); });
    }).finally(function () { clearTimeout(timer); });
  }

  function reqWorker(path, opts) {
    var ctrl = new AbortController();
    var timer = setTimeout(function () { ctrl.abort(); }, APP_CONFIG.API_TIMEOUT_MS || 45000);
    var headers = { Authorization: 'Bearer ' + cTok };
    if (opts && opts.body) headers['Content-Type'] = 'application/json';
    return fetch(wBase() + path, {
      method: (opts && opts.method) || 'GET',
      credentials: 'omit',
      cache: 'no-store',
      headers: headers,
      body: opts && opts.body ? JSON.stringify(opts.body) : undefined,
      signal: ctrl.signal
    }).then(function (res) {
      return res.json().catch(function () { throw new Error('SERVER_ERROR'); }).then(function (json) {
        if (res.status === 401) throw new Error('AUTH_REQUIRED');
        if (!res.ok || !json || !json.ok) {
          throw new Error((json && json.error && json.error.code) || 'SERVER_ERROR');
        }
        return json;
      });
    }).finally(function () { clearTimeout(timer); });
  }

  function parseHash() {
    var raw = String(location.hash || '').replace(/^#/, '');
    if (!raw) return { tok: '', c: '' };
    var idx = raw.indexOf('&c=');
    if (idx < 0) return { tok: raw, c: '' };
    return { tok: raw.slice(0, idx), c: raw.slice(idx + 3) };
  }

  function login(withItems) {
    var h = parseHash();
    if (!h.tok && !h.c) return Promise.reject(new Error('AUTH_REQUIRED'));
    history.replaceState(null, '', location.pathname + location.search);
    if (h.c && wBase()) {
      cTok = h.c;
      if (!withItems) return Promise.resolve({ ok: true, mode: 'worker' });
      return reqWorker('/api/clothes').then(function (r) {
        return { ok: true, mode: 'worker', items: r.data, stale: !!r.stale };
      });
    }
    if (!APP_CONFIG.API_BASE_URL) return Promise.reject(new Error('API_NOT_CONFIGURED'));
    return postGas({ fn: 'ssoStart', args: [h.tok], withItems: !!withItems }).then(function (r) {
      if (!r || !r.ok || !r.sid) throw new Error('AUTH_REQUIRED');
      sid = r.sid;
      return r;
    });
  }

  function callGas(action, payload) {
    if (!sid) return Promise.reject(new Error('AUTH_REQUIRED'));
    return postGas({ action: action, sid: sid, payload: payload || {} }).then(function (json) {
      if (json && json.ok) return json.data;
      throw new Error((json && json.error && json.error.code) || 'SERVER_ERROR');
    });
  }

  return {
    login: login,
    usingWorker: function () { return !!cTok; },
    getItems: function () {
      return cTok ? reqWorker('/api/clothes').then(function (r) { return r.data; }) : callGas('clothesGetMeta');
    },
    getItemsFresh: function () {
      return cTok ? reqWorker('/api/clothes?fresh=1').then(function (r) { return r.data; }) : callGas('clothesGetMeta');
    },
    getThumbs: function () {
      return cTok ? reqWorker('/api/clothes/thumbs').then(function (r) { return r.data || {}; }) : Promise.resolve({});
    },
    getPhoto: function (id, ver) {
      return cTok ? reqWorker('/api/clothes/photo?id=' + encodeURIComponent(id) + (ver ? '&v=' + ver : '')).then(function (r) { return r.data; }) : callGas('clothesPhoto', { id: id });
    },
    savePhoto: function (id, data) {
      return cTok ? reqWorker('/api/clothes/photo', { method: 'POST', body: { id: id, data: data } }).then(function (r) { return r.data; }) : callGas('saveClothesPhoto', { id: id, data: data });
    },
    deletePhoto: function (id) {
      return cTok ? reqWorker('/api/clothes/photo', { method: 'POST', body: { id: id, op: 'delete' } }).then(function (r) { return r.data; }) : callGas('deleteClothesPhoto', { id: id });
    },
    saveItem: function (itemJson) {
      return cTok ? reqWorker('/api/clothes/save', { method: 'POST', body: { itemJson: itemJson } }).then(function (r) { return r.data; }) : callGas('saveClothes', { itemJson: itemJson });
    },
    deleteItem: function (id) {
      return cTok ? reqWorker('/api/clothes/delete', { method: 'POST', body: { id: id } }).then(function (r) { return r.data; }) : callGas('deleteClothes', { id: id });
    }
  };
})();
