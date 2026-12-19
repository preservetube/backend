import { Redis } from 'ioredis'
import { sql } from 'kysely'
import { jsonArrayFrom } from 'kysely/helpers/postgres'
import { db } from '@/utils/database'
import { Database } from 'bun:sqlite'
import { mkdirSync } from 'node:fs'

const channelId = Bun.argv[2]
if (Bun.argv.length !== 3 || !/^UC[\w-]{22}$/.test(channelId)) {
  throw new Error('Usage: bun run cold/scheduleChannelRemoval.ts CHANNEL_ID')
}

function openChannelRemovalCheckpoints() {
  mkdirSync('.cache', { recursive: true })
  const db = new Database('.cache/channel-removals.sqlite')
  db.exec(`
    PRAGMA busy_timeout = 5000;
    CREATE TABLE IF NOT EXISTS archive_durations (
      channel_id TEXT NOT NULL,
      video_id TEXT NOT NULL,
      source TEXT NOT NULL,
      seconds REAL NOT NULL CHECK (seconds > 0),
      PRIMARY KEY (channel_id, video_id, source)
    );
  `)
  return db
}

async function youtubeDurations(ids: string[]) {
  const durations = new Map<string, number>()

  for (let i = 0; i < ids.length; i += 50) {
    const batch = ids.slice(i, i + 50)
    const url = new URL('https://www.googleapis.com/youtube/v3/videos')
    url.searchParams.set('part', 'contentDetails,status')
    url.searchParams.set('id', batch.join(','))
    const response = await fetch(url, {
      headers: { 'X-Goog-Api-Key': process.env.YOUTUBE_API_KEY! },
      signal: AbortSignal.timeout(30_000),
    })
    if (!response.ok) throw new Error(`YouTube API returned HTTP ${response.status}`)

    const data: {
      kind?: string
      items?: { id: string, contentDetails?: { duration?: string }, status?: { privacyStatus?: string, uploadStatus?: string } }[]
    } = await response.json()
    if (data.kind !== 'youtube#videoListResponse' || !Array.isArray(data.items)
      || data.items.some(video => !batch.includes(video.id))) {
      throw new Error('Unexpected YouTube availability response')
    }

    for (const video of data.items) {
      if (video.status?.uploadStatus !== 'processed'
        || !['public', 'unlisted'].includes(video.status?.privacyStatus || '')) continue
      const parts = video.contentDetails?.duration?.match(/^P(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+(?:\.\d+)?)S)?)?$/)
      if (!parts) continue
      const seconds = Number(parts[1] || 0) * 86400 + Number(parts[2] || 0) * 3600
        + Number(parts[3] || 0) * 60 + Number(parts[4] || 0)
      if (Number.isFinite(seconds) && seconds > 0) durations.set(video.id, seconds)
    }
  }
  return durations
}

async function sourceDuration(source: string) {
  const url = new URL(source)
  if (url.protocol !== 'https:' || url.username || url.password
    || !/^(?:s[0-5](?:-s[0-5]|-\d+)?\.archive\.party|minio\.archive\.party|s[234]\.blob\.im|archive\.org|minio\.lain\.la)$/.test(url.hostname)) {
    throw new Error('Unsupported archive source')
  }

  const proc = Bun.spawn([
    'ffprobe', '-v', 'error', '-rw_timeout', '30000000',
    '-headers', 'Cache-Control: no-cache, no-store\r\n',
    '-select_streams', 'v:0', '-show_entries', 'format=duration:stream=duration',
    '-of', 'json', url.href,
  ], { stdout: 'pipe', stderr: 'ignore', timeout: 300_000 })
  const [stdout, exitCode] = await Promise.all([new Response(proc.stdout).text(), proc.exited])
  if (exitCode !== 0) throw new Error(`ffprobe exited with status ${exitCode}`)

  const data: { format?: { duration?: string }, streams?: { duration?: string }[] } = JSON.parse(stdout)
  const seconds = Math.max(Number(data.format?.duration) || 0,
    ...(data.streams ?? []).map(stream => Number(stream.duration) || 0))
  if (!Number.isFinite(seconds) || seconds <= 0) throw new Error('No duration found in archived file')
  return seconds
}

const checkpoints = openChannelRemovalCheckpoints()
const readDuration = checkpoints.query<{ seconds: number }, [string, string, string]>(`
  SELECT seconds FROM archive_durations WHERE channel_id = ? AND video_id = ? AND source = ?
`)
const saveDuration = checkpoints.query('INSERT OR REPLACE INTO archive_durations VALUES (?, ?, ?, ?)')

try {
  const videos = await db.selectFrom('videos')
    .where('channelId', '=', channelId)
    .where('disabled', '=', false)
    .where('deletion_stage', 'is distinct from', 'deleted')
    .select(eb => [
      'id', 'source', 'deletion_stage', 'channel',
      jsonArrayFrom(eb.selectFrom('files').select(['filename', 'duration_seconds'])
        .whereRef('videoId', '=', 'videos.id')
        .where('videos.deletion_stage', '=', 'cold_storage')
        .distinct()).as('coldFiles'),
    ])
    .orderBy('archived', 'desc')
    .execute()
  if (!videos.length) throw new Error('No eligible archive records for this channel')

  const ids = [...new Set(videos.filter(video => /^[\w-]{11}(?:-\d+)?$/.test(video.id))
    .map(video => video.id.slice(0, 11)))]
  console.log(`Checking ${videos.length} archived videos from ${videos[0].channel}`)
  const durations = await youtubeDurations(ids)
  const eligible: typeof videos = []
  const counts = { reusedDurations: 0, unavailableOnYouTube: 0, unverifiedArchive: 0, archiveLonger: 0 }
  let next = 0
  let checked = 0
  await Promise.all(Array.from({ length: 16 }, async () => {
    while (next < videos.length) {
      const video = videos[next++]
      try {
        const youtube = durations.get(video.id.slice(0, 11))
        if (!youtube || !/^[\w-]{11}(?:-\d+)?$/.test(video.id)) {
          counts.unavailableOnYouTube++
          continue
        }
        let archived: number
        if (video.deletion_stage === 'cold_storage') {
          if (video.coldFiles.length !== 1 || ![video.id + '.mp4', video.id + '.webm'].includes(video.coldFiles[0].filename)) {
            throw new Error('Cold file duration is missing or ambiguous')
          }
          archived = Number(video.coldFiles[0].duration_seconds)
          if (!Number.isFinite(archived) || archived <= 0) throw new Error('Invalid cold file duration')
        } else {
          const cached = readDuration.get(channelId, video.id, video.source)
          if (cached) {
            archived = cached.seconds
            counts.reusedDurations++
          } else {
            archived = await sourceDuration(video.source)
            saveDuration.run(channelId, video.id, video.source, archived)
          }
        }

        if (archived - youtube < 1) eligible.push(video)
        else counts.archiveLonger++
      } catch (error) {
        counts.unverifiedArchive++
        console.error(`${video.id}: ${error instanceof Error ? error.message : 'Archive duration check failed'}`)
      } finally {
        if (++checked % 100 === 0) console.log(`Checked ${checked}/${videos.length}`)
      }
    }
  }))

  console.table({ eligible: eligible.length, ...counts })
  if (eligible.length) {
    const removalDate = await db.transaction().execute(async trx => {
      const removal = await trx.insertInto('channel_removals')
        .values({
          channel_id: channelId,
          name: videos[0].channel,
          removal_date: sql<Date>`current_date + 15`,
        })
        .onConflict(oc => oc.column('channel_id').doUpdateSet(eb => ({
          name: eb.ref('excluded.name'),
          removal_date: eb.ref('excluded.removal_date'),
        })))
        .returning(sql<string>`to_char(removal_date, 'YYYY-MM-DD')`.as('date'))
        .executeTakeFirstOrThrow()

      await trx.deleteFrom('channel_removal_videos').where('channel_id', '=', channelId).execute()
      const { numInsertedOrUpdatedRows } = await trx.insertInto('channel_removal_videos')
        .columns(['channel_id', 'video_id', 'source'])
        .expression(trx.selectFrom('videos')
          .innerJoin(sql<{ id: string, source: string, stage: string | null }>`
            (select * from jsonb_to_recordset(${JSON.stringify(eligible.map(video => ({
              id: video.id, source: video.source, stage: video.deletion_stage,
            })))}::jsonb) as snapshot(id text, source text, stage text))
          `.as('checked'), join => join.onRef('checked.id', '=', 'videos.id')
            .onRef('checked.source', '=', 'videos.source')
            .on(sql<boolean>`videos.deletion_stage::text is not distinct from checked.stage`))
          .select(['videos.channelId', 'videos.id', 'videos.source'])
          .where('videos.channelId', '=', channelId)
          .where('videos.disabled', '=', false))
        .executeTakeFirstOrThrow()
      if (numInsertedOrUpdatedRows !== BigInt(eligible.length)) {
        throw new Error('Archive records changed during the audit. Rerun to schedule the notice.')
      }
      return removal.date
    })

    console.log(`Scheduled ${eligible.length} videos for ${removalDate} on /deletion`)
    const redis = new Redis({
      host: process.env.REDIS_HOST,
      password: process.env.REDIS_PASS,
      connectTimeout: 5000,
      commandTimeout: 5000,
      retryStrategy: () => null,
    })
    try {
      await redis.del('deletion:html')
    } catch (error) {
      throw new Error('The notice was saved, but Redis cache invalidation failed', { cause: error })
    } finally {
      redis.disconnect()
    }
  }
} finally {
  checkpoints.close()
  await db.destroy()
}
