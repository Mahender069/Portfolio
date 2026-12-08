import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

const commit = (process.env.COMMIT_REF || 'dev').slice(0, 7)
const siteUrl = (
  process.env.URL ||
  process.env.DEPLOY_PRIME_URL ||
  process.env.VITE_SITE_URL ||
  ''
).replace(/\/+$/, '')

function deploymentMeta() {
  return {
    name: 'deployment-meta',
    transformIndexHtml(html) {
      return html.replaceAll('%SITE_URL%', siteUrl)
    },
    generateBundle() {
      const robots = siteUrl
        ? `User-agent: *\nAllow: /\n\nSitemap: ${siteUrl}/sitemap.xml\n`
        : 'User-agent: *\nAllow: /\n'

      this.emitFile({ type: 'asset', fileName: 'robots.txt', source: robots })

      if (!siteUrl) return

      const lastmod = new Date().toISOString().slice(0, 10)
      const sitemap = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
  <url>
    <loc>${siteUrl}/</loc>
    <lastmod>${lastmod}</lastmod>
    <changefreq>monthly</changefreq>
    <priority>1.0</priority>
  </url>
</urlset>
`
      this.emitFile({ type: 'asset', fileName: 'sitemap.xml', source: sitemap })
    },
  }
}

export default defineConfig({
  define: {
    __COMMIT__: JSON.stringify(commit),
    __BUILT__: JSON.stringify(new Date().toISOString()),
  },
  plugins: [react(), deploymentMeta()],
  build: {
    target: 'es2020',
    sourcemap: false,
    rollupOptions: {
      output: {
        manualChunks: {
          react: ['react', 'react-dom'],
          motion: ['framer-motion'],
        },
      },
    },
  },
})
