/*
 * X Analytics Readable Graph - inject.js (MAIN world, document_start)
 * ページの fetch / XHR の JSON レスポンス本文のみを安全に傍受し、
 * ISOLATED world へ postMessage で通知する。
 *
 * 禁止事項の遵守:
 * - 認証ヘッダ・Cookie・リクエスト本文は一切参照/保存/出力しない
 * - 送信する URL 情報は pathname のみ（クエリ文字列は除外）
 * - 外部通信なし・元レスポンスと例外挙動を壊さない（res.clone() / try-catch）
 */
(function () {
  'use strict';

  if (window.__xargInjected) return;
  window.__xargInjected = true;

  var MESSAGE_SOURCE = 'x-analytics-readable-graph';
  var MAX_BODY_BYTES = 5 * 1024 * 1024; // 5MB 超は無視
  var MAX_BUFFER = 20; // content.js 起動前に届いた JSON を一時保持
  var earlyBuffer = [];
  var contentReady = false;
  // アナリティクス画面表示中、または API パスが analytics / graphql / metrics 系の JSON のみ対象
  var API_PATH_RE = /analytics|graphql|metrics|dashboard/i;

  function isAnalyticsPage() {
    var h = window.location.hostname;
    if (h === 'analytics.x.com' || h === 'analytics.twitter.com') return true;
    return /^\/i\/account_analytics/.test(window.location.pathname);
  }

  function shouldForward(pathname) {
    return isAnalyticsPage() || API_PATH_RE.test(pathname);
  }

  function safePathname(url) {
    try {
      return new URL(url, window.location.href).pathname;
    } catch (e) {
      return '';
    }
  }

  function notify(payload, pathname) {
    if (!contentReady) {
      if (earlyBuffer.length >= MAX_BUFFER) earlyBuffer.shift();
      earlyBuffer.push({ pathname: pathname, payload: payload });
    }
    try {
      window.postMessage({
        source: MESSAGE_SOURCE,
        type: 'API_JSON',
        pathname: pathname,
        payload: payload
      }, window.location.origin);
    } catch (e) { /* 通知失敗は握りつぶす（ページ動作に影響させない） */ }
  }

  // content.js (document_idle) 起動時のハンドシェイクで早期受信分を再送
  window.addEventListener('message', function (event) {
    if (event.source !== window || event.origin !== window.location.origin) return;
    var data = event.data;
    if (!data || data.source !== MESSAGE_SOURCE || data.type !== 'CONTENT_READY') return;
    contentReady = true;
    var pending = earlyBuffer.slice();
    earlyBuffer.length = 0;
    pending.forEach(function (item) {
      try {
        window.postMessage({
          source: MESSAGE_SOURCE,
          type: 'API_JSON',
          pathname: item.pathname,
          payload: item.payload
        }, window.location.origin);
      } catch (e) {}
    });
  });

  function handleJsonText(text, pathname) {
    if (!text || text.length > MAX_BODY_BYTES) return;
    var trimmed = text.trim();
    if (trimmed.charAt(0) !== '{' && trimmed.charAt(0) !== '[') return;
    var payload;
    try {
      payload = JSON.parse(trimmed);
    } catch (e) {
      return;
    }
    notify(payload, pathname);
  }

  // --- fetch フック ---
  var originalFetch = window.fetch;
  if (typeof originalFetch === 'function') {
    window.fetch = function () {
      var args = arguments;
      var result = originalFetch.apply(this, args);
      try {
        var url = (args[0] && typeof args[0] === 'object' && args[0].url)
          ? args[0].url
          : String(args[0]);
        var pathname = safePathname(url);
        if (shouldForward(pathname)) {
          result.then(function (res) {
            try {
              if (!res || !res.ok) return;
              var ct = res.headers && res.headers.get ? (res.headers.get('content-type') || '') : '';
              if (ct.indexOf('json') === -1) return;
              var clone = res.clone(); // 元レスポンスを壊さない
              clone.text().then(function (text) {
                handleJsonText(text, pathname);
              }).catch(function () {});
            } catch (e) {}
          }).catch(function () {});
        }
      } catch (e) {}
      return result;
    };
  }

  // --- XMLHttpRequest フック ---
  var XHR = window.XMLHttpRequest;
  if (XHR && XHR.prototype) {
    var originalOpen = XHR.prototype.open;
    var originalSend = XHR.prototype.send;

    XHR.prototype.open = function (method, url) {
      try {
        this.__xargPathname = safePathname(url);
      } catch (e) {
        this.__xargPathname = '';
      }
      return originalOpen.apply(this, arguments);
    };

    XHR.prototype.send = function () {
      var xhr = this;
      try {
        var pathname = xhr.__xargPathname || '';
        if (shouldForward(pathname)) {
          xhr.addEventListener('load', function () {
            try {
              if (xhr.status < 200 || xhr.status >= 300) return;
              var text = null;
              if (xhr.responseType === '' || xhr.responseType === 'text') {
                text = xhr.responseText;
              } else if (xhr.responseType === 'json') {
                text = JSON.stringify(xhr.response);
              }
              if (text) handleJsonText(text, pathname);
            } catch (e) {}
          });
        }
      } catch (e) {}
      return originalSend.apply(this, arguments);
    };
  }

  // --- SPA 遷移の監視 ---
  function notifyRouteChange() {
    try {
      window.postMessage({
        source: MESSAGE_SOURCE,
        type: 'ROUTE_CHANGE',
        pathname: window.location.pathname
      }, window.location.origin);
    } catch (e) {}
  }

  var originalPushState = history.pushState;
  var originalReplaceState = history.replaceState;
  history.pushState = function () {
    var r = originalPushState.apply(this, arguments);
    notifyRouteChange();
    return r;
  };
  history.replaceState = function () {
    var r = originalReplaceState.apply(this, arguments);
    notifyRouteChange();
    return r;
  };
  window.addEventListener('popstate', notifyRouteChange);
})();
