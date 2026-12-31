// 옷장 전용 GAS JSON API 클라이언트. POST text/plain(preflight 회피). sid는 메모리 전용.
var ClothesApi = (function () {
  var sid = '';

  function post(body) {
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

  function login(withItems) {
    if (!APP_CONFIG.API_BASE_URL) return Promise.reject(new Error('API_NOT_CONFIGURED'));
    var tok = String(location.hash || '').replace(/^#/, '');
    if (!tok) return Promise.reject(new Error('AUTH_REQUIRED'));
    history.replaceState(null, '', location.pathname + location.search);
    return post({ fn: 'ssoStart', args: [tok], withItems: !!withItems }).then(function (r) {
      if (!r || !r.ok || !r.sid) throw new Error('AUTH_REQUIRED');
      sid = r.sid;
      return r;
    });
  }

  function call(action, payload) {
    if (!sid) return Promise.reject(new Error('AUTH_REQUIRED'));
    return post({ action: action, sid: sid, payload: payload || {} }).then(function (json) {
      if (json && json.ok) return json.data;
      var code = (json && json.error && json.error.code) || 'SERVER_ERROR';
      throw new Error(code);
    });
  }

  return {
    login: login,
    getItems: function () { return call('clothesGetMeta'); },
    getPhoto: function (id) { return call('clothesPhoto', { id: id }); },
    saveItem: function (itemJson) { return call('saveClothes', { itemJson: itemJson }); },
    deleteItem: function (id) { return call('deleteClothes', { id: id }); }
  };
})();
