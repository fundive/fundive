import { defineConfig } from 'vitepress'

// Docs site for FunDive, built from the markdown in docs/ and published to
// GitHub Pages at https://fundive.github.io/fundive/ (hence base '/fundive/').
export default defineConfig({
  title: 'FunDive',
  description: 'Free, open-source, self-hostable software for running a scuba dive center.',
  base: '/fundive/',
  lastUpdated: true,
  cleanUrls: true,
  themeConfig: {
    nav: [
      { text: 'About', link: '/about' },
      { text: 'Self-hosting', link: '/self-hosting' },
      { text: 'Configuration', link: '/configuration' },
      { text: 'Deployment', link: '/deployment' },
    ],
    search: { provider: 'local' },
    sidebar: [
      {
        text: 'Get started',
        items: [
          { text: 'Overview', link: '/' },
          { text: 'About', link: '/about' },
          { text: 'Self-hosting walkthrough', link: '/self-hosting' },
          { text: 'Making it your shop', link: '/configuration' },
          { text: 'Deployment', link: '/deployment' },
        ],
      },
      {
        text: 'Platform',
        items: [
          { text: 'Architecture', link: '/architecture' },
          { text: 'Data model', link: '/data-model' },
          { text: 'Authentication', link: '/authentication' },
        ],
      },
      {
        text: 'Features',
        items: [
          { text: 'Events & bookings', link: '/events-and-bookings' },
          { text: 'Payments', link: '/payments' },
          { text: 'Admin', link: '/admin' },
          { text: 'Packages', link: '/packages' },
          { text: 'Trusted partners', link: '/trusted-partners' },
          { text: 'Push notifications', link: '/push-notifications' },
        ],
      },
      {
        text: 'Ocean data',
        items: [
          { text: 'The community projects', link: '/ocean-data' },
          { text: 'Almanac wildlife catalog', link: '/wildlife-taxa' },
          { text: 'Bathymetry', link: '/dive-site-maps' },
          { text: 'Coral tracker', link: '/coral-surveys' },
          { text: 'Trash tracker', link: '/trash-tracker' },
        ],
      },
      {
        text: 'Contributing',
        items: [{ text: 'Testing', link: '/testing' }],
      },
    ],
    socialLinks: [{ icon: 'github', link: 'https://github.com/fundive/fundive' }],
    editLink: {
      pattern: 'https://github.com/fundive/fundive/edit/main/docs/:path',
      text: 'Edit this page on GitHub',
    },
    footer: {
      message: 'Released under the AGPL-3.0-or-later license.',
      copyright: 'Copyright © 2026 Eric Odle and FunDive contributors. A non-profit, open-source project.',
    },
  },
})
