import { Elysia, mapResponse } from 'elysia'
import configuration from '../../continents.json'
import redis from '@/utils/redis'
import adContinents from '@/utils/ad-continents'
import { trackAdvertising } from './advertising-client.js'

const continents: Record<string, { chance: string, network: string, html: string }[]> = configuration

async function getAdcash() {
  try {
    const cached = await redis.get('advertising:adcash')
    if (cached !== null) return cached

    const response = await fetch('https://adbpage.com/adblock?v=3', {
      signal: AbortSignal.timeout(5000)
    })
    if (!response.ok) return ''

    const html = await response.text()
    await redis.set('advertising:adcash', html, 'EX', 300)
    return html
  } catch {
    return ''
  }
}

export default new Elysia({ name: 'advertising' })
  .mapResponse({ as: 'global' }, async ({ path, headers, response, set, request }) => {
    if (path === '/' || path === '/admin' || path.startsWith('/admin/') || response instanceof Response) return
    const contentType = set.headers['Content-Type'] || set.headers['content-type']
    if (typeof contentType !== 'string' || !contentType.startsWith('text/html')) return

    const html = typeof response === 'string' ? response : await mapResponse(response, set, request).text()
    if (set.status === 404 || set.status === 'Not Found') return
    if (!html.includes('</head>')) return
    set.headers['cache-control'] = 'private, no-store'
    const country = headers['cf-ipcountry']
    if (!country) return
    const continent = adContinents[country]
    if (!continent || !Object.hasOwn(continents, continent)) return

    let roll = Math.random()
    for (const ad of continents[continent]) {
      const [numerator, denominator] = ad.chance.split('/').map(Number)
      roll -= numerator / denominator
      if (roll >= 0) continue

      let advertising = ad.html
      if (advertising.includes('<adcash>')) {
        const adcash = await getAdcash()
        advertising = advertising.replaceAll('<adcash>', () => adcash)
      }
      advertising = advertising.replaceAll(/<script\b/gi, '<script data-preservetube-ad')
      const props = JSON.stringify({ country, network: ad.network }).replaceAll('<', '\\u003c')
      const served = Boolean(advertising.trim())
      return html
        .replace('<main>', () => served
          ? '<aside id="sponsor-notice" role="note" style="background:#edf4ff;border-bottom:1px solid #c5d6ef;padding:10px 5%;text-align:center;font-size:14px;line-height:1.5;color:#1b1c1f"><strong>Sponsors help keep PreserveTube running.</strong> Your next click may open a sponsor page in a new tab to help cover hosting costs. Limited to once every 24 hours in this browser.</aside><main>'
          : '<main>')
        .replace('</head>', () => `<script>(${trackAdvertising.toString()})(${props},${served})</script>${advertising}</head>`)
    }
  })
