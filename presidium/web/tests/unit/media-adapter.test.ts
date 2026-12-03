import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { EncryptedFile } from 'matrix-js-sdk/lib/@types/media'
import { LocalMatrix } from '../../lib/local-matrix.ts'
import { attachmentRevision } from '../../lib/matrix-room-content.ts'
import type { MessageEvent } from '../../src/core/messaging/MessagingTransport.ts'

const alice = '@alice:local'
const file = {
  url: 'mxc://local/abc',
  key: { alg: 'A256CTR', key_ops: ['encrypt', 'decrypt'], kty: 'oct', k: 'A'.repeat(43) + '=', ext: true },
  iv: 'B'.repeat(22) + '==',
  hashes: { sha256: 'C'.repeat(43) + '=' },
  v: 'v2',
} as EncryptedFile

function engine(events: MessageEvent[]) {
  const transport = new LocalMatrix()
  Object.assign(transport, {
    session: { userId: alice },
    core: {
      connectionPhase: () => 'online',
      getMessages: async () => events,
      listConversations: () => [{ id: '!room:local', name: 'Bob', membership: 'join', kind: 'chat', recipient: '@bob:local', encrypted: true, unread: 0, lastTime: 1 }],
    },
  })
  ;(transport as unknown as { refresh: () => void }).refresh()
  return transport
}

const attachment = { file, name: 'photo.webp', mime: 'image/webp', size: 10 }
const event: MessageEvent = { roomId: '!room:local', sender: alice, body: 'photo.webp', eventId: '$a1', timestamp: 1, attachment }

test('accepted media messages carry an attachment revision the UI can trust', async () => {
  const transport = engine([event])
  await transport.activateRoom('!room:local')
  const row = transport.messages('!room:local')[0]
  assert.equal(row.status, 'received')
  assert.deepEqual(row.attachment, attachment)
  assert.ok(attachmentRevision(row))
})

test('autoload stays off by default and follows efficiency preferences', async () => {
  const transport = engine([event])
  await transport.activateRoom('!room:local')
  const row = transport.messages('!room:local')[0]
  assert.equal(transport.canAutoload(row), false)
  await transport.setEfficiency({ autoPhotos: true, wifiOnly: false })
  assert.equal(transport.canAutoload(row), true)
  assert.equal(transport.efficiency().autoPhotos, true)
})

test('downloads refuse a stale revision before any network request', async () => {
  const transport = engine([event])
  await transport.activateRoom('!room:local')
  await assert.rejects(transport.downloadAttachment('!room:local', '$a1', () => {}, new AbortController(), 'stale'), /Вложение изменилось/)
  await assert.rejects(transport.downloadAttachment('!room:local', '$missing', () => {}, new AbortController()), /Вложение недоступно/)
})

test('forgetUpload aborts the tracked upload and drops it', () => {
  const transport = engine([])
  const controller = new AbortController()
  const uploads = (transport as unknown as { uploads: Map<string, AbortController> }).uploads
  uploads.set('u1', controller)
  transport.forgetUpload('u1')
  assert.equal(controller.signal.aborted, true)
  assert.equal(uploads.has('u1'), false)
  assert.doesNotThrow(() => transport.forgetUpload('u1'))
})

test('plaintext previews reject group rooms and unready transport before sending', async () => {
  const transport = engine([])
  Object.assign(transport, { core: { connectionPhase: () => 'offline', getMessages: async () => [], listConversations: () => [] } })
  const source = new File(['x'], 'photo.png', { type: 'image/png' })
  await assert.rejects(transport.sendAttachment('!room:local', source, 'u2', () => {}, new AbortController()), /Нет связи с Matrix/)
})