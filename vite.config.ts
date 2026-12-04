import { fileURLToPath } from 'node:url'
import { cpSync, existsSync, mkdirSync, rmSync } from 'node:fs'
import path from 'node:path'
import { defineConfig, loadEnv } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { VitePWA } from 'vite-plugin-pwa'
import { fundive, loadSiteConfig, configPathFor } from './src/vite'
import { applyShopProfile, fetchShopProfileOverlay } from './src/vite/shop-profile-overlay'
import { SUPPORTED_LANGUAGES } from './src/config/languages'
import { buildEnvProblems } from './src/vite/build-env'

// The platform ships index.html + src; a deployment supplies only config, brand
// assets, and env. So the Vite `root` is the platform (where this config lives),
// while `public` / env / `dist` come from the cwd the build runs in — the
// deployment's repo. When run inside the platform repo itself, cwd === root, so
// these all collapse to the normal defaults.
const platformDir = path.dirname(fileURLToPath(import.meta.url))
const deploymentDir = process.cwd()

// The static files the app serves: the platform's public/ (icons, fonts, the
// placeholder logo) with the deployment's public/ laid over it, so a shop
// supplies only what it rebrands. Vite takes a single publicDir, so the two are
// merged into a cache directory at startup. A file added to the deployment's
// public/ while the dev server runs needs a restart.
function mergedPublicDir(): string {
  const platformPublic = path.join(platformDir, 'public')
  const deploymentPublic = path.join(deploymentDir, 'public')
  if (deploymentDir === platformDir) return platformPublic
  const merged = path.join(deploymentDir, 'node_modules', '.cache', 'fundive', 'public')
  rmSync(merged, { recursive: true, force: true })
  mkdirSync(merged, { recursive: true })
  cpSync(platformPublic, merged, { recursive: true })
  if (existsSync(deploymentPublic)) cpSync(deploymentPublic, merged, { recursive: true })
  return merged
}

// The deployment's config, read + validated from the cwd where the build runs.
// `fundive()` bakes values into index.html; here we also need them eagerly for
// the PWA manifest and the env gate.
const siteConfig = loadSiteConfig()

// Aliases (not just the plugin) so the vite-plugin-pwa service-worker sub-build —
// which runs its own bundler pass and doesn't inherit our plugin — resolves them
// too: `virtual:fundive-config` → the deployment's config, and `fundive/config`
// (which the deployment's config imports for `defineConfig`) → the platform's
// runtime-empty define entry.
const configAlias = {
  'virtual:fundive-config': configPathFor(),
  'fundive/config': path.join(platformDir, 'src/config/define.ts'),
}

export default defineConfig(async ({ command, mode }) => {
  // Vars that degrade gracefully (VITE_VAPID_PUBLIC_KEY / VITE_PUSH_WORKER_URL —
  // push just stays off) are intentionally not gated. See src/vite/build-env.ts
  // for what is, and why.
  //
  // A production build also asks the database what the shop chose for its
  // currency and language, because neither can be applied at runtime and the
  // Shop Profile page promises they take effect on the next deploy. This is
  // what makes that true. See src/vite/shop-profile-overlay.ts.
  let config = siteConfig
  if (command === 'build') {
    // loadEnv merges matching process.env keys, so this also catches a
    // missing CI secret in the GitHub Actions build (no .env.local present).
    const env = loadEnv(mode, process.cwd(), 'VITE_')
    const problems = buildEnvProblems({ ...process.env, ...env })
    if (problems.length > 0) {
      throw new Error(
        `This env cannot produce a shippable bundle:\n${problems.map(p => `  - ${p}`).join('\n')}\n` +
        'Set the GitHub Actions secret(s) (or .env.local value) before building. ' +
        'See docs/deployment.md.',
      )
    }

    const overlay = await fetchShopProfileOverlay({ ...process.env, ...env })
    const applied = applyShopProfile(siteConfig, overlay, SUPPORTED_LANGUAGES)
    config = applied.config
    for (const change of applied.changes) {
      console.log(`fundive: ${change.field} ${change.from} → ${change.to} (from Shop Profile)`)
    }
  }

  const overlaid = config === siteConfig ? undefined : config

  return {
    root: platformDir,
    // Pinned, and strict about it. app-fundivers' dev server takes Vite's
    // default 5173, so an unpinned second server here would silently drift to
    // whatever port was free and hand out a different URL each run. Failing to
    // start beats guessing which tab is which.
    server: { port: 5273, strictPort: true },
    publicDir: mergedPublicDir(),
    envDir: deploymentDir,
    build: { outDir: path.join(deploymentDir, 'dist'), emptyOutDir: true },
    resolve: { alias: configAlias },
    plugins: [
    react(),
    tailwindcss(),
    fundive(overlaid),
    VitePWA({
      // injectManifest so src/sw.ts owns the service worker — we need the
      // `push` + `notificationclick` handlers on top of workbox precaching
      // and Supabase runtime caching.
      strategies: 'injectManifest',
      srcDir: 'src',
      filename: 'sw.ts',
      // 'prompt' (not 'autoUpdate') so a freshly-installed SW sits in the
      // `waiting` state until the user clicks the in-app update banner. With
      // autoUpdate the page would hard-reload itself the moment a deploy
      // landed; with prompt we surface needRefresh and let the user reload
      // when it's safe (form not half-filled, etc.).
      registerType: 'prompt',
      includeAssets: ['favicon.svg', 'apple-touch-icon.png', 'icons/*.png'],
      manifest: {
        name: siteConfig.identity.shopName,
        short_name: siteConfig.identity.shortName,
        description: siteConfig.identity.description,
        theme_color: siteConfig.theme.themeColor,
        background_color: siteConfig.theme.backgroundColor,
        display: 'standalone',
        start_url: '/',
        icons: [
          { src: siteConfig.assets.icon192, sizes: '192x192', type: 'image/png', purpose: 'any maskable' },
          { src: siteConfig.assets.icon512, sizes: '512x512', type: 'image/png', purpose: 'any maskable' },
        ],
      },
      injectManifest: {
        globPatterns: ['**/*.{js,css,html,ico,png,svg,woff2}'],
        // Workbox refuses to precache a file over 2 MiB by default and fails
        // the build. A shop that turns on every optional module (almanac,
        // coral, bathymetry, trash) has an entry chunk past that, and the
        // app cannot start offline without it, so precache up to 4 MiB.
        maximumFileSizeToCacheInBytes: 4 * 1024 * 1024,
      },
    }),
    ],
  }
})
