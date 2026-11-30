/**
 * VRB AI Assistant: the service worker (scope "/").
 *
 * It exists for one reason: a notification cannot reach a page that is closed, and only a service worker is awake
 * when the app is not. It caches nothing: the app is live data from Google, and an old copy would be worse than none.
 * It lives here, on the wrapper's origin, because the app itself runs in Google's cross-origin frames, and a frame
 * cannot register a worker.
 *
 * What arrives (cloud/src/notify.js, encrypted by the Worker): {title, body, tag, type, url}. The url is a path on
 * this site such as "/?open=handoffs"; anything else is replaced by "/" (a notification must never open another site).
 */

// A new worker takes over at once: there is only ever one window, the home-screen app.
self.addEventListener('install', function () { self.skipWaiting(); });
self.addEventListener('activate', function (e) { e.waitUntil(self.clients.claim()); });

var ICON = '/images/icon-192.png?v=4';

/** Same-origin paths only ("/…", never "//host"); the rest becomes "/". */
function safeUrl(u) {
  var s = typeof u === 'string' ? u : '';
  if (!/^\/(?!\/)/.test(s) || /[\\\s]/.test(s)) return '/';
  try {
    var full = new URL(s, self.location.origin);
    return full.origin === self.location.origin ? full.pathname + full.search : '/';
  } catch (e) { return '/'; }
}

/** "handoffs" | "drafts" | '' from a url's ?open= */
function openTarget(url) {
  var m = /[?&]open=(handoffs|drafts)(&|$)/.exec(url);
  return m ? m[1] : '';
}

self.addEventListener('push', function (event) {
  // A push that shows nothing costs the site its permission on iOS, so an unreadable one still says something true.
  var data = { title: 'VRB AI Assistant', body: 'A customer needs you. Open the app.', url: '/' };
  try {
    var got = event.data ? event.data.json() : null;
    if (got && typeof got === 'object') {
      if (typeof got.title === 'string' && got.title) data.title = got.title.slice(0, 120);
      if (typeof got.body === 'string' && got.body) data.body = got.body.slice(0, 400);
      if (typeof got.tag === 'string' && got.tag) data.tag = got.tag.slice(0, 120);
      data.url = safeUrl(got.url);
    }
  } catch (e) { /* keep the plain words */ }
  // No badge: Android draws one from the image's transparency only, and the full-colour icon would be a white square
  // (iPhone ignores it).
  var opts = { body: data.body, icon: ICON, data: { url: data.url } };
  // One per customer: a newer note replaces the older one for the same thread, and still rings.
  if (data.tag) { opts.tag = data.tag; opts.renotify = true; }
  event.waitUntil(self.registration.showNotification(data.title, opts));
});

self.addEventListener('notificationclick', function (event) {
  event.notification.close();
  var url = safeUrl(event.notification.data && event.notification.data.url);
  var target = openTarget(url);
  event.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(function (list) {
    for (var i = 0; i < list.length; i++) {
      var c = list[i];
      if (c.url.indexOf(self.registration.scope) !== 0 || !('focus' in c)) continue;
      // Already open: bring it forward and tell it where to go (the wrapper passes it on to the app). Reloading it
      // instead would drop what she was doing.
      var tell = function (w) {
        var win = w || c;
        if (target) win.postMessage({ vrb: 'open', target: target });
        return win;
      };
      return c.focus().then(tell, function () { return tell(c); });
    }
    if (self.clients.openWindow) return self.clients.openWindow(url);
  }));
});
