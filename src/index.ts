import { Elysia } from 'elysia';
import { staticPlugin } from '@elysiajs/static'

import latest from '@/router/latest'
import search from '@/router/search'
import transparency from '@/router/transparency'
import video from '@/router/video'
import websocket from '@/router/websocket'
import html from '@/router/html'
import admin from '@/router/admin'
import { startRestorePoller } from '@/utils/glacierPoller'
import { startInboxPoller } from '@/utils/inbox'
import advertising from '@/utils/advertising'

const app = new Elysia()
app.use(advertising)
app.use(latest)
app.use(search)
app.use(transparency)
app.use(video)
app.use(websocket)
app.use(html)
app.use(admin)

if (process.env.IS_PRIMARY === 'true') {
  startRestorePoller()
  startInboxPoller()
}
app.onRequest(({ set, request }: { set: { headers: Record<string, string> }, request: Request }) => {
  set.headers['Onion-Location'] = 'http://tubey5btlzxkcjpxpj2c7irrbhvgu3noouobndafuhbw4i5ndvn4v7qd.onion/' + request.url.split('/').at(-1)
})

process.on('uncaughtException', err => {
  console.log(err)
})

app.use(staticPlugin({ prefix: '/' }))
app.listen(1337);
console.log(
  `api is running at ${app.server?.hostname}:${app.server?.port}`
);
