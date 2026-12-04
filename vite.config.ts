import { sveltekit } from "@sveltejs/kit/vite"
import { defineConfig, type Plugin } from "vite"

const DISPLAY_PROXY =
  /^\/displays\/proxy\/((?:10\.\d{1,3}|172\.(?:1[6-9]|2\d|3[01])|192\.168)\.\d{1,3}\.\d{1,3})(\/.*)$/

/** The Displays page's proxy to displays on the network, as nginx.conf does it in Docker */
function displayProxy(): Plugin {
  return {
    name: "display-proxy",
    configureServer(server) {
      server.middlewares.use(async (request, res, next) => {
        const req = request as unknown as { url?: string; method?: string }
        const match = req.url?.match(DISPLAY_PROXY)
        if (!match) return next()
        try {
          const upstream = await fetch(`http://${match[1]}${match[2]}`, {
            method: req.method,
            signal: AbortSignal.timeout(15000)
          })
          res.statusCode = upstream.status
          const type = upstream.headers.get("content-type")
          if (type) res.setHeader("content-type", type)
          res.end(new Uint8Array(await upstream.arrayBuffer()))
        } catch {
          res.statusCode = 504
          res.end("The display doesn't answer")
        }
      })
    }
  }
}

export default defineConfig({
  plugins: [displayProxy(), sveltekit()]
})
