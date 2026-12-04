/* global importScripts, self */

// MSW normally handles every fetch from an active client. Keep the PWA
// cache in charge of app assets by giving MSW only local mock API requests.
{
  const addListener = self.addEventListener
  const mockPath = /^\/mock\/[a-z][a-z0-9-]*\/[a-z][a-z0-9-]*(?:\/\d+)?\/?$/
  self.addEventListener = function (type, listener, options) {
    if (type !== 'fetch') return addListener.call(this, type, listener, options)
    return addListener.call(
      this,
      type,
      (event) => {
        const url = new URL(event.request.url)
        if (
          event.request.mode !== 'navigate' &&
          url.origin === self.location.origin &&
          mockPath.test(url.pathname)
        )
          listener(event)
      },
      options,
    )
  }
  try {
    importScripts('/mockServiceWorker.js')
  } finally {
    self.addEventListener = addListener
  }
}
