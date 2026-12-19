import { Elysia } from 'elysia';
import { sql } from 'kysely'
import { jsonArrayFrom } from 'kysely/helpers/postgres'

import { db } from '@/utils/database'
import { m, eta, error } from '@/utils/html'
import redis from '@/utils/redis';

const app = new Elysia()

app.get('/transparency', async ({ set }) => {
  const cached = await redis.get('transparency:html')
  if (cached) {
    set.headers['Content-Type'] = 'text/html; charset=utf-8'
    return cached
  }

  const reports = await db.selectFrom('reports')
    .selectAll()
    .where((eb) => eb.or([
      eb('hidden', 'is', null),
      eb('hidden', '=', false)
    ]))
    .orderBy('date desc')
    .execute()

  const html = await m(eta.render('./transparency', { 
    data: reports,
    title: 'Transparency | PreserveTube',
  }))
  await redis.set('transparency:html', html, 'EX', 3600)
  
  set.headers['Content-Type'] = 'text/html; charset=utf-8'
  return html
})

app.get('/transparency/:id', async ({ params: { id }, set, error }) => {
  const cached = await redis.get(`transparency:${id}:html`)
  if (cached) {
    set.headers['Content-Type'] = 'text/html; charset=utf-8'
    return cached
  }

  const json = await db.selectFrom('reports')
    .selectAll()
    .where(sql<boolean>`${id} = ANY(target)`)
    .executeTakeFirst()
  if (!json) return error(404, 'Report not found.')
  
  const html = await m(eta.render('./transparency-entry', { 
    title: `${json.title} | PreserveTube`,
    t_title: json.title,
    date: json.date.toISOString(),
    details: json.details,
    pdf_url: json.pdf_url,
  }))
  await redis.set(`transparency:${id}:html`, html, 'EX', 3600)

  set.headers['Content-Type'] = 'text/html; charset=utf-8'
  return html
})


app.get('/deletion', async ({ set }) => {
  const cached = await redis.get('deletion:html')
  if (cached) {
    set.headers['Content-Type'] = 'text/html; charset=utf-8'
    return cached
  }

  const [deletionVideos, channelRemovals] = await Promise.all([
    db.selectFrom('videos')
      .where('deletion_stage', 'in', ['pending_delete', 'soft_delete', 'deleted'])
      .select(['id', 'title', 'channel', 'deletion_stage'])
      .orderBy('channel')
      .orderBy('title')
      .execute(),
    db.selectFrom('channel_removals')
      .select(eb => [
        'name',
        sql<string>`to_char(removal_date, 'YYYY-MM-DD')`.as('date'),
        sql<string>`to_char(removal_date, 'FMMonth FMDD, YYYY')`.as('displayDate'),
        jsonArrayFrom(eb.selectFrom('videos')
          .innerJoin('channel_removal_videos', join => join
            .onRef('channel_removal_videos.channel_id', '=', 'videos.channelId')
            .onRef('channel_removal_videos.video_id', '=', 'videos.id')
            .onRef('channel_removal_videos.source', '=', 'videos.source'))
          .select(['videos.id', 'videos.title'])
          .whereRef('channel_removal_videos.channel_id', '=', 'channel_removals.channel_id')
          .where('disabled', '=', false)
          .where('deletion_stage', 'is distinct from', 'deleted')
          .orderBy('title')
          .orderBy('id')).as('videos'),
      ])
      .orderBy('removal_date')
      .orderBy('name')
      .execute(),
  ])
    
  const html = await m(eta.render('./deletion', { 
    title: 'Deletion Log | PreserveTube',
    channelRemovals: channelRemovals.filter(channel => channel.videos.length),
    pendingDelete: deletionVideos.filter(v => v.deletion_stage === 'pending_delete'),
    softDelete: deletionVideos.filter(v => v.deletion_stage === 'soft_delete'),
    deleted: deletionVideos.filter(v => v.deletion_stage === 'deleted'),
  }))
  await redis.set('deletion:html', html, 'EX', 3600)

  set.headers['Content-Type'] = 'text/html; charset=utf-8'
  return html
})

app.onError(error)
export default app
