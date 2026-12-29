// Push alerts: the message is opened here with Node's own crypto, the way a phone would, to prove it's readable.
// Run: npx tsx tests/push.ts
import { createECDH, createDecipheriv, createPublicKey, hkdfSync, randomBytes, verify } from 'node:crypto'
import { encrypt, authHeader, validSub, pushAll, pushOrder, vapid, addDevice, devices, b64 } from '../worker/push'
import type { Env } from '../worker/env'

let pass = 0, fail = 0
const check = (name: string, ok: boolean) => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}`); ok ? pass++ : fail++ }

const phone = createECDH('prime256v1'); phone.generateKeys()
const secret = randomBytes(16)
const sub = { endpoint: 'https://fcm.googleapis.com/fcm/send/abc', keys: { p256dh: phone.getPublicKey().toString('base64url'), auth: secret.toString('base64url') } }

function open(body: Buffer) {
  const salt = body.subarray(0, 16), len = body[20], theirs = body.subarray(21, 21 + len), data = body.subarray(21 + len)
  const shared = phone.computeSecret(theirs)
  const ikm = Buffer.from(hkdfSync('sha256', shared, secret, Buffer.concat([Buffer.from('WebPush: info\0'), phone.getPublicKey(), theirs]), 32))
  const cek = Buffer.from(hkdfSync('sha256', ikm, salt, 'Content-Encoding: aes128gcm\0', 16))
  const nonce = Buffer.from(hkdfSync('sha256', ikm, salt, 'Content-Encoding: nonce\0', 12))
  const d = createDecipheriv('aes-128-gcm', cek, nonce); d.setAuthTag(data.subarray(-16))
  const plain = Buffer.concat([d.update(data.subarray(0, -16)), d.final()])
  return plain.subarray(0, -1).toString()
}

// A stand-in for the two tables the push code touches.
const settings = new Map<string, string>(), events: string[] = []
const order = { order_no: '0031', name: 'Sam', flavor_name: 'Pancito', qty_flavor: 2, qty_og: 1, total: 15, bake_day_label: 'Sat, Jan 2', stop_where: 'Downtown KC', stop_when: '11 a.m.', customer_note: null }
const DB = { prepare: (sql: string) => { let a: unknown[] = []; const st = {
  bind: (...x: unknown[]) => { a = x; return st },
  first: async () => sql.includes('FROM orders') ? order : settings.has(a[0] as string) ? { value: settings.get(a[0] as string)! } : null,
  run: async () => {
    if (sql.includes('INTO events')) events.push(String(a[1]))
    else { const key = /'(push_\w+)'/.exec(sql)![1]; if (!(sql.includes('OR IGNORE') && settings.has(key))) settings.set(key, a[0] as string) }
    return {}
  } }; return st } }
const env = { DB, ENVIRONMENT: 'test' } as unknown as Env

const locked = Buffer.from(await encrypt(sub, 'hello phone'))
check('A phone can open the message', open(locked) === 'hello phone')

const v = await vapid(env), v2 = await vapid(env)
check('Keys are made once and then reused', v.publicKey === v2.publicKey && v.publicKey.length === 87)
const [, jwt, k] = /^vapid t=(.+), k=(.+)$/.exec(await authHeader(v, sub.endpoint))!
const [h, c, s] = jwt.split('.'), raw = Buffer.from(v.publicKey, 'base64url')
const pub = createPublicKey({ format: 'jwk', key: { kty: 'EC', crv: 'P-256', x: b64(raw.subarray(1, 33)), y: b64(raw.subarray(33)) } })
check('The sign-in proof is signed with our key', k === v.publicKey && verify('sha256', Buffer.from(`${h}.${c}`), { key: pub, dsaEncoding: 'ieee-p1363' }, Buffer.from(s, 'base64url')))
check('It names the right push service', JSON.parse(Buffer.from(c, 'base64url').toString()).aud === 'https://fcm.googleapis.com')

check('A real phone address is accepted', validSub(sub))
check('Any other address is refused', !validSub({ ...sub, endpoint: 'https://example.com/x' }) && !validSub({ ...sub, endpoint: 'http://fcm.googleapis.com/x' }) && !validSub({ ...sub, endpoint: 'https://fcm.googleapis.com.evil.com/x' }) && !validSub(null))

let status = 201
const posts: { url: string; body: Buffer }[] = []
globalThis.fetch = (async (url: string, init: RequestInit) => { posts.push({ url, body: Buffer.from(init.body as Uint8Array) }); return new Response('', { status }) }) as typeof fetch
check('No phone turned on: nothing is sent', (await pushAll(env, { title: 't', body: 'b', tag: 'x' })).sent === 0 && !posts.length)
await addDevice(env, sub); await addDevice(env, sub)
check('The same phone is only saved once', (await devices(env)).length === 1)
await pushOrder(env, 1)
const note = JSON.parse(open(posts[0].body))
check('A new order says who, what, and where', note.title === 'TEST New order #0031: $15' && note.body === 'Sam, 2 Pancito + 1 OG\nSat, Jan 2, Downtown KC 11 a.m.')
status = 410; await pushOrder(env, 1)
check('A phone that is gone gets dropped', (await devices(env)).length === 0 && events.includes('push_failed'))

console.log(`\n${pass}/${pass + fail} passed`)
if (fail) process.exit(1)
