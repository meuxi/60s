import { Common, dayjs, TZ_SHANGHAI } from '../common.ts'
import { SolarDay } from 'tyme4ts'

import type { RouterMiddleware } from '@oak/oak'
import { DailyNewsCache, isIssueDate } from './daily-news-cache.ts'
import { config } from '../config.ts'

const WEEK_DAYS = ['日', '一', '二', '三', '四', '五', '六']

function getDayOfWeek(date?: string) {
  const day = date ? new Date(date) : new Date()
  return `星期${WEEK_DAYS[day.getDay()]}`
}

class Service60s {
  #cache = new DailyNewsCache<DailyNewsItem>(30)

  async #paper(ctx: Parameters<RouterMiddleware<'/60s'>>[0]) {
    const { response, request } = ctx
    const date = request.url.searchParams.get('date')
    response.headers.set('Cache-Control', 'no-store')
    const send = (status: number, data: unknown) => {
      response.status = status
      response.body = { code: status, data }
    }

    if (date !== null && !isIssueDate(date)) return send(400, null)
    const newest = await this.#fetch(null)
    if (!isIssueDate(newest.date)) return send(502, null)

    const range = { limit: this.#cache.limit, latest: newest.date, first: this.#cache.first }
    if (date && date < range.first) return send(410, range)
    if (date && date > range.latest) return send(404, range)

    const issue = date && date !== newest.date ? await this.#fetch(date) : newest
    if (date && issue.date !== date) return send(404, range)
    if (issue.date < this.#cache.first) return send(410, { ...range, first: this.#cache.first })

    const news = issue.news.map(item => typeof item === 'string' ? item : item?.title)
      .filter(title => typeof title === 'string' && title.trim())
    if (!news.length) return send(502, null)
    send(200, { ...range, date: issue.date, news, tip: issue.tip || '', updated: issue.updated || '' })
  }

  handle(): RouterMiddleware<'/60s'> {
    return async (ctx) => {
      if (ctx.request.url.searchParams.get('paper') === '1') return this.#paper(ctx)

      const forceUpdate = ctx.request.url.searchParams.has('force-update')
      const data = await this.#fetch(ctx.request.url.searchParams.get('date'), forceUpdate)

      switch (ctx.state.encoding) {
        case 'text': {
          ctx.response.body = `每天 60s 读懂世界（${data.date}）\n\n${data.news
            .map((e, idx) => `${idx + 1}. ${e}`)
            .join('\n')}\n\n${data.tip ? `【微语】${data.tip}` : ''}`
          break
        }

        case 'markdown': {
          ctx.response.body = `# 每天 60s 读懂世界\n\n> ${data.date} ${data.day_of_week} ${data.lunar_date}\n\n${data.news
            .map((e, idx) => {
              const newsItem = typeof e === 'string' ? { title: e, link: '' } : e
              return newsItem.link
                ? `${idx + 1}. [${newsItem.title}](${newsItem.link})`
                : `${idx + 1}. ${newsItem.title}`
            })
            .join(
              '\n',
            )}\n\n${data.tip ? `---\n\n**【微语】** *${data.tip}*` : ''}${data.image ? `\n\n![每天 60s 读懂世界](${data.image})` : ''}`
          break
        }

        case 'image': {
          // test image url
          const response = await fetch(data.image, { method: 'HEAD' })
          ctx.response.redirect(response.ok ? data.image : `https://60s-static.viki.moe/images/${data.date}.png`)
          break
        }

        case 'image-proxy': {
          let response: Response | null = await fetch(data.image)

          if (!response.ok) {
            response = await Common.tryRepoUrl({
              repo: 'vikiboss/60s-static-host',
              path: `static/images/${data.date}.png`,
              alternatives: [`https://60s-static.viki.moe/images/${data.date}.png`],
            })
          }

          if (response) {
            ctx.response.headers = response.headers
            ctx.response.body = response.body
            ctx.response.type = response.type
            ctx.response.status = response.status
          } else {
            ctx.response.status = 404
            ctx.response.body = 'Image not found'
          }

          break
        }

        case 'json':
        default: {
          ctx.response.body = Common.buildJson(data)
          break
        }
      }
    }
  }

  async tryUrl(date: string) {
    const response = await Common.tryRepoUrl({
      repo: 'vikiboss/60s-static-host',
      path: `static/60s/${date}.json`,
      alternatives: [
        `https://60s-static.viki.moe/60s/${date}.json`,
        `https://60s-static-host.vercel.app/60s/${date}.json`,
      ],
    })

    if (!response || !response.ok) return null

    let data: any

    if (config.debug) {
      data = await response.text()
      Common.debug(`60s data text: ${data}`)
      data = JSON.parse(data)
    } else {
      data = await response.json()
    }

    if (!data?.news?.length) return null

    const now = dayjs().tz(TZ_SHANGHAI)

    return {
      ...data,
      day_of_week: getDayOfWeek(data.date),
      lunar_date: SolarDay.fromYmd(now.year(), now.month() + 1, now.date())
        .getLunarDay()
        .toString()
        .replace('农历', ''),
      api_updated: Common.localeTime(now.valueOf()),
      api_updated_at: now.valueOf(),
    } satisfies DailyNewsItem
  }

  async #fetch(date?: string | null, forceUpdate = false): Promise<DailyNewsItem> {
    const now = Date.now()
    const wallDay = Common.localeDate(now).replace(/\//g, '-')
    const yesterday = Common.localeDate(now - 86_400_000).replace(/\//g, '-')
    const theDayBeforeYesterday = Common.localeDate(now - 2 * 86_400_000).replace(/\//g, '-')

    // The feed can fall back by two days before today's issue is published.
    this.#cache.advance(theDayBeforeYesterday)
    for (const day of new Set([date || wallDay, yesterday, theDayBeforeYesterday])) {
      const cached = this.#cache.get(day)
      if (cached && !forceUpdate) return cached

      const data = await this.tryUrl(day)
      if (data) {
        if (this.#cache.matches(day, data, wallDay)) {
          this.#cache.advance(day)
          this.#cache.set(day, data, wallDay)
        }
        return data
      }
    }

    throw new Error('Failed to fetch 60s data, please try again later.')
  }
}

export const service60s = new Service60s()

interface DailyNewsItem {
  date: string
  news: {
    title: string
    link: string
  }[]
  cover: string
  tip: string
  image: string
  link: string
  day_of_week: string
  lunar_date: string
  updated: string
  updated_at: number
  api_updated: string
  api_updated_at: number
}
