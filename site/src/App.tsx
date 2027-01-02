import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type FormEvent, type RefObject } from 'react'
import { motion, AnimatePresence, useReducedMotion, useScroll, useSpring, useTransform, type MotionValue } from 'motion/react'
import './v5.css'
import { photos } from './photos'
import { bestPrice as sharedBest, mixedDeal, normalizePhone, onePrice } from '../../shared/pricing'
import { byLabel, maxPerItem } from '../../shared/week'
import { week, prices, contact, mixed, founder, isProdSite, isPreview, cast, photo, ogPhoto, dropId } from './week'
import { useAvailability, sendOrder, sendVote, newKey, type Receipt } from './api'

// ---------------------------------------------------------------------------
// Glazed & Confused KC, version 5
// Cinematic release scene (C) + street energy in one bold section (B) + editorial order (A).
// The weekly drop comes from /admin (Weekly drop). Nothing here changes week to week.
// ---------------------------------------------------------------------------

const last = cast[cast.length - 1]
const feature = { no: week.no, name: week.name, aka: week.aka, photo: week.photo, build: week.build, accent: week.accent, ink: week.accentInk }

// Pricing lives in shared/pricing.ts so the page and the order server always agree.
const bestPrice = (f: number, o: number) => { const p = sharedBest(f, o, prices); return { total: p.total, m12: p.mixedDozens, m6: p.mixedHalfDozens } }
const extra = week.live ? week.allergens.slice(4).join(', ').toLowerCase() : ''   // beyond wheat, milk, eggs, soy
const ig = contact.instagramUrl
const fb = contact.facebookUrl

function useMedia(q: string) {
  const [yes, setYes] = useState(() => typeof window !== 'undefined' && window.matchMedia(q).matches)
  useEffect(() => {
    const m = window.matchMedia(q)
    const on = () => setYes(m.matches)
    on()
    m.addEventListener('change', on)
    return () => m.removeEventListener('change', on)
  }, [q])
  return yes
}
const useWide = () => useMedia('(min-width: 960px)')

function Nav() {
  const [open, setOpen] = useState(false)
  const close = () => setOpen(false)
  return (
    <header className="nav">
      <a href="#top" className="nav-brand" aria-label="Glazed & Confused KC, home">
        <img src={photos.mascot} alt="" />
        <span>Glazed &amp; Confused <i>KC</i></span>
      </a>
      <nav className={`nav-links${open ? ' open' : ''}`} aria-label="Main">
        <a href="#week" onClick={close}>This week</a>
        <a href="#cast" onClick={close}>Every flavor</a>
        <a href="#chef" onClick={close}>Our story</a>
        <a href="#pickup" onClick={close}>Pickup</a>
        <a href="#contact" onClick={close}>Contact</a>
      </nav>
      <a href="#order" className="nav-order">Order</a>
      <button type="button" className="nav-menu" aria-expanded={open} aria-label="Menu" onClick={() => setOpen((o) => !o)}><span /><span /></button>
    </header>
  )
}

function Price({ p }: { p: { one: number; six: number; twelve: number } }) {
  return <span className="wk-price">${p.one}<small>each<br />${p.six} for 6, ${p.twelve} for 12</small></span>
}

// The OG's block. Same shape and size as the weekly flavor's, so neither one looks like an afterthought.
function OgInfo() {
  return (
    <div className="wk wk-og">
      <p className="wk-kicker">Always on the menu</p>
      <h2 className="wk-name">The OG</h2>
      <p className="wk-aka">The one that started it. Soft, from-scratch dough, left to rise overnight, rolled up with cinnamon and covered in toasty brown butter glaze.</p>
      <div className="wk-buy">
        <Price p={prices.og} />
        <a href="#order" className="btn btn-ink">Order The OG</a>
      </div>
    </div>
  )
}

// The next bake days. They cover every roll, so they sit outside both flavors.
function BakeDays() {
  if (!week.live || !week.days.length) return null
  return (
    <div className="bakes">
      <p className="bakes-head"><b>Next bakes</b><span>For The OG and {week.name}</span></p>
      <ul>{week.days.map((d) => <li key={d.label}><b>{d.label}</b><span>{d.preorderOnly ? '' : 'Pre-order or walk up. '}{d.note}</span></li>)}</ul>
    </div>
  )
}

// Weekly info block, shared by the desktop scene and the phone layout.
function WeekInfo() {
  return (
    <div className="wk">
      <p className="wk-kicker">{week.live ? (week.note ? `${week.note}. Confused flavor No. ${week.no}` : `Confused flavor No. ${week.no}, this week only`) : 'Last week'}</p>
      <h2 className="wk-name">{feature.name}</h2>
      <p className="wk-aka">{feature.aka}. {week.live && week.blurb ? week.blurb : feature.build.join(' · ')}</p>
      {week.live ? (
        <>
          <div className="wk-buy">
            <Price p={prices.flavor} />
            <a href="#order" className="btn btn-ink">Order {week.name}</a>
          </div>
        </>
      ) : (
        <div className="wk-next">
          <p><b>Drop No. {last.no + 1} lands soon.</b> Ordering opens the moment it's announced.</p>
          <a href={ig} className="btn btn-ink">Get the reveal on Instagram</a>
        </div>
      )}
    </div>
  )
}

// A product photo with natural proportions and a little context. No tape, no circles.
function Shot({ src, alt, className, style }: { src: string; alt: string; className?: string; style?: Record<string, unknown> }) {
  return (
    <motion.figure className={`shot ${className ?? ''}`} style={style as never}>
      <img src={src} alt={alt} draggable={false} />
    </motion.figure>
  )
}

// Where the two photos land, measured from the top of the scene: The OG under the shrunken headline, the flavor near the top.
const sceneTops = (g: { H: number; tf: number }) => ({ ft: Math.max(24, Math.min(90, g.H * 0.1)), og: 16 + g.tf * 1.9 * 0.46 + Math.max(20, g.H * 0.07) })

// DESKTOP: the release scene. Scroll 1.5 screens: the OG steps aside, the weekly flavor takes the stage on its color.
// The moves use the first part of the scroll; the rest holds the finished picture still, so it's never sliding away while it lands.
const PLAY = 0.62

function Scene() {
  const ref = useRef<HTMLElement>(null)
  const reduce = useReducedMotion()
  const { scrollYProgress } = useScroll({ target: ref, offset: ['start start', 'end end'] })
  const played = useTransform(scrollYProgress, [0, PLAY], [0, 1])
  const smooth = useSpring(played, { stiffness: 260, damping: 34, mass: 0.4 })
  const p: MotionValue<number> = reduce ? played : smooth

  // Final positions come from the real window size, and each text block shrinks a little if it would run off the bottom.
  // Short laptop windows (bookmarks bar + taskbar leave about 550px) are the ones that used to cut off the pickup days.
  const stage = useRef<HTMLDivElement>(null), copy = useRef<HTMLDivElement>(null), info = useRef<HTMLDivElement>(null), cap = useRef<HTMLDivElement>(null), days = useRef<HTMLDivElement>(null)
  const [g, setG] = useState({ W: 1280, H: 570, strip: 70, vh: 712, tf: 110, tw: 520, tl: 48, copy: 1, info: 1, cap: 1 })
  useLayoutEffect(() => {
    const st = stage.current!
    const measure = () => {
      const W = st.offsetWidth, strip = days.current!.offsetHeight, H = st.offsetHeight - strip   // H: the room above the bake-day strip
      const tf = parseFloat(getComputedStyle(st.querySelector('.title')!).fontSize)
      const fit = (el: HTMLElement | null, top: number) => Math.min(1, (H - top - 20) / (el?.offsetHeight || 1))
      const title = st.querySelector('.title') as HTMLElement
      const n = { W, H, strip, vh: window.innerHeight, tf, tw: title.offsetWidth, tl: title.offsetLeft }
      setG({ ...n, copy: fit(copy.current, copy.current!.offsetTop), info: fit(info.current, sceneTops(n).ft), cap: fit(cap.current, sceneTops(n).og) })
    }
    measure()
    const ro = new ResizeObserver(measure)
    for (const el of [st, copy.current!, info.current!, cap.current!, days.current!]) ro.observe(el)
    void document.fonts?.ready.then(measure)
    return () => ro.disconnect()
  }, [])
  const { W, H, strip, vh, tf } = g
  const end = sceneTops(g)
  // The sticker sits in the open space above The OG, never on the roll.
  const slapW = Math.max(90, Math.min(180, W * 0.11, vh * 0.27 - 34))
  const ftW = Math.min(W * (W < 1200 ? 0.18 : 0.225), H * 0.5), ogW = Math.min(W * (W < 1200 ? 0.14 : 0.17), H * 0.4)
  const ogX = Math.min(56, W * 0.04), infoX0 = W * 0.5 + ftW + 28

  const t = (out: [number, number] | [string, string], range: [number, number] = [0.08, 0.72]) => useTransform(p, range, out as never)

  const panel = t(['inset(0 0 0 100%)', 'inset(0 0 0 47%)'], [0.1, 0.62])
  const titleScale = t([1, 0.46])
  const titleY = t([0, 16 - 0.06 * vh])
  const copyOpacity = t([1, 0], [0.05, 0.3])
  const copyY = t(['0px', '-30px'], [0.05, 0.3])
  const copyEvents = useTransform(copyOpacity, (v: number) => (v < 0.5 ? 'none' : 'auto'))
  const ogLeft = t([W * 0.78, ogX])
  const ogTop = t([vh * 0.27, end.og])
  const ogWidth = t([Math.min(W * 0.18, (H - vh * 0.27 - 14) / 1.25), ogW])
  const ogRot = t([5, 0])
  const ftLeft = t([W * 0.56, W * 0.5])
  const ftTop = t([vh * 0.09, end.ft])
  const ftWidth = t([Math.min(W * 0.235, (H - vh * 0.09 - 30) / 1.25), ftW])   // about 30% wider than The OG
  const ftRot = t([-3, 0])
  // The sticker spins to the left as you scroll and comes to rest beside the shrunken headline.
  const restW = Math.max(76, Math.min(124, tf * 1.05))
  const startW = slapW * 1.35   // starts big on the right, shrinks as it spins over
  const slapLeft = t([Math.min(W * 0.87 - startW / 2, W - startW - 12), g.tl + g.tw * 0.46 + 14], [0.04, 0.62])
  const slapTop = t([Math.max(6, vh * 0.27 - startW * 0.75 - 14), Math.max(8, 16 + tf * 0.415 - restW * 0.375)], [0.04, 0.62])
  const slapSize = t([startW, restW], [0.04, 0.62])
  const stickerRot = t([-12, reduce ? -8 : -368], [0.04, 0.62])
  const ogCap = t([0, 1], [0.55, 0.78])
  const infoIn = t([0, 1], [0.58, 0.82])
  // Not there yet means not clickable either.
  const capVis = useTransform(ogCap, (v: number) => (v < 0.05 ? 'hidden' : 'visible')), infoVis = useTransform(infoIn, (v: number) => (v < 0.05 ? 'hidden' : 'visible'))
  const infoX = t(['40px', '0px'], [0.58, 0.82])
  const cue = t([1, 0], [0, 0.06])

  return (
    <section ref={ref} id="top" className="scene" style={{ '--fa': feature.accent, '--fi': feature.ink } as CSSProperties}>
      <div ref={stage} className="stage">
        <motion.div className="panel" style={{ clipPath: panel }} aria-hidden="true" />

        <motion.h1 className="title" style={{ scale: titleScale, y: titleY }}>
          <motion.span className="tl" initial={reduce ? false : { y: '110%' }} animate={{ y: 0 }} transition={{ duration: 0.9, ease: [0.16, 1, 0.3, 1], delay: 0.05 }}>Glazed <em>&amp;</em></motion.span>
          <motion.span className="tl" initial={reduce ? false : { y: '110%' }} animate={{ y: 0 }} transition={{ duration: 0.9, ease: [0.16, 1, 0.3, 1], delay: 0.14 }}>Confused<i>KC</i></motion.span>
          <motion.span className="slogan" style={{ opacity: copyOpacity }}><motion.span initial={reduce ? false : { y: '110%' }} animate={{ y: 0 }} transition={{ duration: 0.9, ease: [0.16, 1, 0.3, 1], delay: 0.26 }}>Good Things Rise.</motion.span></motion.span>
        </motion.h1>

        <motion.div ref={copy} className="hero-copy" style={{ scale: g.copy, opacity: copyOpacity, y: copyY, pointerEvents: copyEvents }}>
          <p className="what">{WHAT}</p>
          <p>Small-batch cinnamon rolls, new flavors, and a chef's standards in every bite. The OG, always. A new Confused flavor every week.</p>
          <div className="hero-ctas">
            <a href="#order" className="btn btn-orange">Order Your Rolls</a>
            <a href="#cast" className="lnk">Every flavor so far</a>
          </div>
        </motion.div>

        <motion.div className="slot slot-og" style={{ left: ogLeft, top: ogTop, width: ogWidth, rotate: ogRot, zIndex: 1 }}
          initial={reduce ? false : { opacity: 0, y: 60 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 1, ease: [0.16, 1, 0.3, 1], delay: 0.25 }}>
          <Shot src={ogPhoto} alt="The OG cinnamon roll with brown butter glaze, in its kraft box" />
          <motion.span className="og-tag" style={{ opacity: copyOpacity }}><b>The OG</b> ${prices.og.one}</motion.span>
          <motion.div ref={cap} className="og-cap" style={{ opacity: ogCap, visibility: capVis, scale: g.cap, width: W * 0.47 - ogX - ogW - 24 - 28 }}>
            <OgInfo />
          </motion.div>
        </motion.div>

        <motion.div className="slot slot-ft" style={{ left: ftLeft, top: ftTop, width: ftWidth, rotate: ftRot, zIndex: 2 }}
          initial={reduce ? false : { opacity: 0, y: 80 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 1, ease: [0.16, 1, 0.3, 1], delay: 0.4 }}>
          <Shot src={photo(feature.photo)} alt={`${feature.name}, ${feature.aka}, in its kraft box`} />
          <motion.span className="ft-tag" style={{ opacity: copyOpacity }}><small>{week.live ? (week.note || 'This week only') : 'Last week'}</small><b>{feature.name}</b><span>{feature.aka}{week.live ? `, $${prices.flavor.one}` : ''}</span></motion.span>
        </motion.div>

        <motion.img src={photos.logo} alt="" className="slap" style={{ top: slapTop, left: slapLeft, width: slapSize, rotate: stickerRot }}
          initial={reduce ? false : { scale: 1.8 }} animate={{ scale: 1 }} transition={{ type: 'spring', stiffness: 380, damping: 15, delay: 0.85 }} />

        <motion.div ref={info} id="week" className="scene-info" style={{ opacity: infoIn, visibility: infoVis, x: infoX, scale: g.info, left: infoX0, top: end.ft, width: Math.min(420, W - infoX0 - ogX) }}>
          <WeekInfo />
        </motion.div>

        <div ref={days} className="scene-days"><BakeDays /></div>

        <motion.p className="cue" style={{ opacity: cue, bottom: strip + 18 }} aria-hidden="true">Scroll<span /></motion.p>
      </div>
    </section>
  )
}

// PHONES: the same release scene as the computer version, built for a tall screen. The photos fly in, then one thumb-swipe
// of scrolling brings this week's color across: the weekly flavor grows, and The OG steps down beside it with its own name card.
// The Order button never moves. Reduced motion and very short screens (a phone on its side) get the plain stacked layout.
type Spot = { x: number; y: number; s: number }
const rest: Spot = { x: 0, y: 0, s: 1 }
const noMove = { dist: 0, panelTop: 0, titleY: 0, ft: rest, og: rest, slap: rest, card: 0, ogCard: 0 }
const TITLE_END = 0.54

function MobileHero() {
  const reduce = useReducedMotion()
  const pinned = useMedia('(min-height: 520px)') && !reduce
  const scene = useRef<HTMLElement>(null), stage = useRef<HTMLDivElement>(null), title = useRef<HTMLHeadingElement>(null)
  const ft = useRef<HTMLDivElement>(null), og = useRef<HTMLDivElement>(null), cta = useRef<HTMLAnchorElement>(null), sticker = useRef<HTMLDivElement>(null)

  // Hold the photo entrance until the photos are really there (1.2 seconds at most), so it is never missed on a slow signal.
  const [ready, setReady] = useState(false)
  useEffect(() => {
    let on = true
    const imgs = [...(stage.current?.querySelectorAll('img') ?? [])]
    const loaded = Promise.all(imgs.map((i) => i.decode().catch(() => undefined)))
    void Promise.race([loaded, new Promise((r) => setTimeout(r, 1200))]).then(() => { if (on) setReady(true) })
    return () => { on = false }
  }, [])

  // Where everything ends up, worked out from where it really sits on this phone. offset* ignores transforms, so it is safe mid-scroll.
  const [geo, setGeo] = useState(noMove)
  useLayoutEffect(() => {
    const st = stage.current
    if (!st || !pinned) { setGeo(noMove); return }
    const measure = () => {
      const at = (el: HTMLElement) => {
        let x = 0, y = 0
        for (let e: HTMLElement | null = el; e && e !== st; e = e.offsetParent as HTMLElement | null) { x += e.offsetLeft; y += e.offsetTop }
        return { x, y, w: el.offsetWidth }
      }
      const f = at(ft.current!), o = at(og.current!), t = at(title.current!), W = st.offsetWidth, pad = t.x
      const slogan = title.current!.querySelector('.slogan') as HTMLElement
      const panelTop = 28 + slogan.offsetTop * TITLE_END
      const top = panelTop + 22, floor = at(cta.current!).y - 18, room = floor - top
      const w = Math.min(W * 0.68, 460, (room - 44) / 1.25)       // weekly flavor: top left
      const oW = Math.min(W * 0.42, 300, (room * 0.6) / 1.25)     // The OG: bottom right, in front
      // The sticker's resting spot: small, just to the right of the shrunken headline.
      const s = at(sticker.current!), sh = sticker.current!.offsetHeight || s.w * 0.75
      const titleEnd = pad + t.w * TITLE_END, restW = Math.max(56, Math.min(84, W - titleEnd - 8 - pad))
      const titleMid = 14 + (title.current!.querySelectorAll('.tl')[1] as HTMLElement).offsetTop * TITLE_END
      setGeo({
        slap: { x: Math.min(titleEnd + 8, W - restW - 8) + restW / 2 - (s.x + s.w / 2), y: Math.max(8 + restW * 0.375, titleMid) - (s.y + sh / 2), s: restW / s.w },
        dist: scene.current!.offsetHeight - st.offsetHeight,
        panelTop,
        titleY: 14 - t.y,
        ft: { x: pad - f.x, y: top - f.y, s: w / f.w },
        og: { x: W - pad - oW - o.x, y: floor - 14 - oW * 1.25 - o.y, s: oW / o.w },
        card: top + w * 1.25 - 50,
        ogCard: st.offsetHeight - floor,
      })
    }
    measure()
    const ro = new ResizeObserver(measure)
    ro.observe(st); ro.observe(title.current!); ro.observe(sticker.current!)
    void document.fonts?.ready.then(measure)
    return () => ro.disconnect()
  }, [pinned])

  const { scrollY } = useScroll()
  const raw = useTransform(() => (geo.dist ? Math.min(1, Math.max(0, scrollY.get() / (geo.dist * PLAY))) : 0))
  const p = useSpring(raw, { stiffness: 260, damping: 34, mass: 0.4 })
  // How far along a move is, eased, between two points of the scroll.
  const part = (a: number, b: number) => { const v = Math.min(1, Math.max(0, (p.get() - a) / (b - a))); return v * v * (3 - 2 * v) }
  const move = (end: number, a: number, b: number, from = 0) => useTransform(() => from + (end - from) * part(a, b))
  const titleStyle = { y: move(geo.titleY, 0, 0.6), scale: move(TITLE_END, 0, 0.6, 1) }
  const ftStyle = { x: move(geo.ft.x, 0.05, 0.75), y: move(geo.ft.y, 0.05, 0.75), scale: move(geo.ft.s, 0.05, 0.75, 1), rotate: move(0, 0.05, 0.75, -3) }
  const ogStyle = { x: move(geo.og.x, 0, 0.65), y: move(geo.og.y, 0, 0.65), scale: move(geo.og.s, 0, 0.65, 1), rotate: move(3, 0, 0.65, 4) }
  const fade = move(0, 0, 0.25, 1)
  const slap = { x: move(geo.slap.x, 0, 0.65), y: move(geo.slap.y, 0, 0.65), scale: move(geo.slap.s, 0, 0.65, 1), rotate: move(-360, 0, 0.65) }
  const panelLeft = move(0, 0.05, 0.6, 101)
  const panelX = useTransform(panelLeft, (v) => `${v}%`)
  const card = { opacity: move(1, 0.62, 0.78), y: move(0, 0.62, 0.78, 30) }
  const ogCard = { opacity: move(1, 0.74, 0.9), y: move(0, 0.74, 0.9, 30) }

  const line = (d: number) => (reduce ? {} : { initial: { y: '110%' }, animate: { y: 0 }, transition: { duration: 0.9, ease: [0.16, 1, 0.3, 1] as const, delay: d } })
  const fly = (x: string, rotate: number, d: number) => (reduce ? {} : {
    initial: { x, y: 60, rotate, opacity: 0 }, animate: ready ? { x: 0, y: 0, rotate: 0, opacity: 1 } : undefined,
    transition: { type: 'spring' as const, stiffness: 90, damping: 13, delay: d, opacity: { duration: 0.2, delay: d } },
  })
  const on = <T,>(s: T) => (pinned ? s : undefined)

  return (
    <>
      <section ref={scene} id="top" className={`m-scene${pinned ? '' : ' m-still'}`} style={{ '--fa': feature.accent, '--fi': feature.ink } as CSSProperties}>
        <div ref={stage} className="m-stage">
          {pinned && <motion.div className="m-panel" style={{ x: panelX, top: geo.panelTop }} aria-hidden="true" />}
          <motion.h1 ref={title} className="title" style={on(titleStyle)}>
            <span className="tl"><motion.span {...line(0)}>Glazed <em>&amp;</em></motion.span></span>
            <span className="tl"><motion.span {...line(0.1)}>Confused<i>KC</i></motion.span></span>
            <motion.span className="slogan" style={on({ opacity: fade })}><motion.span {...line(0.22)}>Good Things Rise.</motion.span></motion.span>
          </motion.h1>
          <motion.p className="what" style={on({ opacity: fade })}>{WHAT}</motion.p>
          <div className="m-shots">
            <motion.div ref={og} className="m-og" style={on(ogStyle)}>
              <motion.div {...fly('110vw', 40, 0.3)}>
                <Shot src={ogPhoto} alt="The OG cinnamon roll with brown butter glaze, in its kraft box" />
                <motion.p style={on({ opacity: fade })}><b>The OG</b> ${prices.og.one}, always</motion.p>
              </motion.div>
            </motion.div>
            <motion.div ref={ft} className="m-ft" style={on(ftStyle)}>
              <motion.div {...fly('-110vw', -40, 0.1)}>
                <Shot src={photo(feature.photo)} alt={`${feature.name}, ${feature.aka}, in its kraft box`} />
                <motion.p style={on({ opacity: fade })}><b>{feature.name}</b> {week.live ? `$${prices.flavor.one}, this week` : 'last week'}</motion.p>
              </motion.div>
            </motion.div>
            <motion.div ref={sticker} className="m-slap" style={on(slap)}>
              <motion.img src={photos.logo} alt="" {...(reduce ? {} : { initial: { scale: 2.8, rotate: 60, opacity: 0 }, animate: ready ? { scale: 1, rotate: 0, opacity: 1 } : undefined, transition: { type: 'spring' as const, stiffness: 380, damping: 15, delay: 0.95 } })} />
            </motion.div>
          </div>
          {pinned && (
            <>
              <motion.div className="ft-tag m-card" style={{ ...card, top: geo.card }} aria-hidden="true">
                <small>{week.live ? (week.note || 'This week only') : 'Last week'}</small><b>{feature.name}</b>{week.live && <span>${prices.flavor.one} each</span>}
              </motion.div>
              <motion.div className="ft-tag m-card m-card-og" style={{ ...ogCard, bottom: geo.ogCard }} aria-hidden="true">
                <small>Always on the menu</small><b>The OG</b><span>${prices.og.one} each</span>
              </motion.div>
            </>
          )}
          <motion.p className="m-copy" style={on({ opacity: fade })}>Small-batch cinnamon rolls, new flavors, and a chef's standards in every bite.</motion.p>
          <a ref={cta} href="#order" className="btn btn-orange m-cta">Order Your Rolls</a>
        </div>
      </section>
      <section id="week" className="m-week" style={{ '--fa': feature.accent, '--fi': feature.ink } as CSSProperties}>
        <WeekInfo />
      </section>
      <section className="m-always" aria-label="The OG">
        <Shot src={ogPhoto} alt="The OG cinnamon roll with brown butter glaze, in its kraft box" />
        <OgInfo />
      </section>
      <BakeDays />
    </>
  )
}

// One anonymous id per browser, so each browser counts once per flavor in the shared tally.
function voterId(): string {
  try {
    let v = localStorage.getItem('gc-voter')
    if (!v) { v = newKey(); localStorage.setItem('gc-voter', v) }
    return v
  } catch { return newKey() }
}

function loadHearts(): Record<number, boolean> {
  try { return JSON.parse(localStorage.getItem('gc-hearts') || '{}') } catch { return {} }
}

// The Confused Cast: one list of every flavor. Hover or tap a name to see the roll.
// The sticker on The OG in the Confused Cast. Change the words here.
// Carlos's line: what it is and how to get it, said as an invitation.
const WHAT = <><span>Handcrafted cinnamon rolls.</span> <span>Order ahead, pick up on the Missouri side of the KC Metro.</span></>
const OG_TAG = 'Never confused. Always here.'
const OG_ROW = { no: 0, name: 'The OG', aka: 'Brown butter glaze', month: '', build: ['Soft, from-scratch dough', 'Cinnamon', 'Toasty brown butter glaze'], src: ogPhoto }

function Cast() {
  const wide = useWide()
  // Newest first, ending with the roll that started it all. The OG is one of the crew, it just isn't up for a vote.
  const list = useMemo(() => [...[...cast].filter((d) => !(week.live && d.no === week.no)).reverse().map((d) => ({ ...d, aka: d.aka ?? '', src: photo(d.photo) })), OG_ROW], [])
  const [active, setActive] = useState(list[0].no)
  const [hearts, setHearts] = useState<Record<number, boolean>>(loadHearts)
  const [burst, setBurst] = useState<number | null>(null)
  const d = list.find((x) => x.no === active) ?? list[0]
  const total = Object.values(hearts).filter(Boolean).length
  const toggle = (no: number) => {
    const on = !hearts[no]
    const next = { ...hearts, [no]: on }
    setHearts(next)
    if (on) { setBurst(no); setTimeout(() => setBurst((b) => (b === no ? null : b)), 650) }
    try { localStorage.setItem('gc-hearts', JSON.stringify(next)) } catch { /* private mode */ }
    sendVote(voterId(), no, on)
  }
  return (
    <section id="cast" className="cast">
      <div className="cast-head">
        <h2>The Confused Cast</h2>
        <p>Past flavors. Vote for the one you want back.{total > 0 && <b className="cast-count"> You've voted for {total}.</b>}</p>
      </div>
      <div className="cast-body">
        <div>
        <p className="cast-votehead" aria-hidden="true">Vote<svg viewBox="0 0 24 30"><path d="M12 2c-3 8 2 14 0 24M4 19l8 8 7-9" /></svg></p>
        <ol className="cast-list">
          {list.map((x) => {
            const on = x.no === active
            return (
              <li key={x.no} className={on ? 'on' : ''}>
                <div className="cast-line">
                  <button type="button" className="cast-row" 
                    // Computers: pointing at a name shows it, and a click never closes it. Phones: one tap opens, the next closes.
                    onMouseEnter={wide ? () => setActive(x.no) : undefined} onFocus={wide ? () => setActive(x.no) : undefined}
                    onClick={() => setActive(!wide && on ? -1 : x.no)} aria-expanded={wide ? undefined : on} aria-current={wide && on ? true : undefined}>
                    <span className="cast-no">{String(x.no).padStart(2, '0')}</span>
                    <span className="cast-name">{x.name}</span>
                    <span className="cast-aka">{x.aka}</span>
                  </button>
                  {x.no === 0 ? <span className="cast-tag">{OG_TAG}</span> : <button type="button" className={`cast-vote${hearts[x.no] ? ' on' : ''}`} aria-pressed={!!hearts[x.no]}
                    aria-label={hearts[x.no] ? `Voted for ${x.name}. Tap to take it back` : `Bring it back: vote for ${x.name}`} onClick={() => toggle(x.no)}>
                    {hearts[x.no] ? <><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5" /></svg>Voted</> : 'Bring it back'}
                    {burst === x.no && <span className="burst" aria-hidden="true">{[0, 1, 2, 3, 4, 5].map((i) => <i key={i} style={{ '--a': `${i * 60}deg` } as CSSProperties} />)}</span>}
                  </button>}
                </div>
                <AnimatePresence initial={false}>
                  {on && (
                    <motion.div className="cast-inline" initial={{ height: 0, opacity: 0 }} animate={{ height: 'auto', opacity: 1 }} exit={{ height: 0, opacity: 0 }} transition={{ duration: 0.3 }}>
                      <figure className="shot"><img src={x.src} alt={`${x.name}, ${x.aka}`} loading="lazy" /></figure>
                      <p><span>{x.no ? `No. ${x.no}, ${x.month}` : 'The original'}</span>{x.build.join(' · ')}</p>
                    </motion.div>
                  )}
                </AnimatePresence>
              </li>
            )
          })}
        </ol>
        </div>
        <div className="cast-view" aria-live="polite">
          <span className="cast-big-no" aria-hidden="true">{String(d.no).padStart(2, '0')}</span>
          <AnimatePresence mode="popLayout" initial={false}>
            <motion.figure key={d.no} className="shot cast-shot"
              initial={{ opacity: 0, y: 24, scale: 0.97 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, y: -16, scale: 0.98 }}
              transition={{ type: 'spring', stiffness: 240, damping: 26 }}>
              <img src={d.src} alt={`${d.name}, ${d.aka}`} />
            </motion.figure>
          </AnimatePresence>
          <div className="cast-card">
            <p className="wk-kicker">{d.no ? `No. ${d.no}, ${d.month}` : 'The original'}</p>
            <h3>{d.name}</h3>
            <p>{d.build.join(' · ')}</p>
          </div>
        </div>
      </div>
    </section>
  )
}

// Click the background and paint splashes there. Used by the bio and the follow section.
const PAINT = ['#7a3fc6', '#f6c21c', '#e4561c', '#ff5fa2']   // bright only, no browns
const PAINT_ON_YELLOW = ['#7a3fc6', '#1fb2ad', '#e4561c', '#ff5fa2']   // yellow would vanish on the bio
function usePaint(ref: RefObject<HTMLElement | null>, cv: RefObject<HTMLCanvasElement | null>, colors: string[]) {
  const reduce = useReducedMotion()
  useEffect(() => {
    const host = ref.current, c = cv.current
    if (!host || !c || reduce) return
    const ctx = c.getContext('2d')!
    let ci = 0, dots: { x: number; y: number; r: number; c: string; life: number }[] = [], drips: { x: number; y: number; len: number; max: number; w: number; c: string; life: number }[] = [], raf = 0, dpr = 1
    const size = () => { dpr = Math.min(2, devicePixelRatio || 1); c.width = host.clientWidth * dpr; c.height = host.clientHeight * dpr }
    size()
    const ro = new ResizeObserver(size)
    ro.observe(host)
    const draw = () => {
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.clearRect(0, 0, c.width, c.height)
      dots = dots.filter((d) => (d.life -= 0.004) > 0); drips = drips.filter((d) => (d.life -= 0.004) > 0)
      for (const d of dots) { ctx.globalAlpha = Math.min(1, d.life * 1.8); ctx.fillStyle = d.c; ctx.beginPath(); ctx.arc(d.x, d.y, d.r, 0, 6.283); ctx.fill() }
      for (const d of drips) { if (d.len < d.max) d.len += (d.max - d.len) * 0.05 + 0.3; ctx.globalAlpha = Math.min(1, d.life * 1.8); ctx.fillStyle = d.c; ctx.fillRect(d.x - d.w / 2, d.y, d.w, d.len); ctx.beginPath(); ctx.arc(d.x, d.y + d.len, d.w * 0.9, 0, 6.283); ctx.fill() }
      ctx.globalAlpha = 1
      raf = dots.length || drips.length ? requestAnimationFrame(draw) : 0
    }
    // A click or tap only: a finger swiping to scroll never paints.
    const splat = (e: MouseEvent) => {
      if ((e.target as HTMLElement).closest('a, button, input, dl, h2')) return
      const r = host.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top, col = colors[ci++ % colors.length]
      dots.push({ x, y, r: 20 + Math.random() * 14, c: col, life: 1 })
      for (let i = 0; i < 24; i++) { const a = Math.random() * 6.283, dd = 24 + Math.random() * 60; dots.push({ x: x + Math.cos(a) * dd, y: y + Math.sin(a) * dd, r: Math.random() * 6 + 2, c: col, life: 1 }) }
      for (let i = 0; i < 3; i++) drips.push({ x: x - 14 + Math.random() * 28, y: y + 10, len: 0, max: 40 + Math.random() * 90, w: 4 + Math.random() * 4, c: col, life: 1 })
      if (!raf) raf = requestAnimationFrame(draw)
    }
    host.addEventListener('click', splat)
    return () => { host.removeEventListener('click', splat); ro.disconnect(); cancelAnimationFrame(raf) }
  }, [ref, cv, colors, reduce])
}

// The Chef Behind the Chaos. Words are Carlos's approved intro. Portrait slot fills in from week.ts (founder.portrait).
function Chef() {
  const has = !!founder.portrait
  const ref = useRef<HTMLElement>(null), cv = useRef<HTMLCanvasElement>(null)
  usePaint(ref, cv, PAINT_ON_YELLOW)
  return (
    <section ref={ref} id="chef" className="chef">
      <canvas ref={cv} aria-hidden="true" />
      <div className="chef-inner">
        <figure className={`chef-photo${has ? '' : ' interim'}`}>
          <div className="shot">
            <img src={has ? founder.portrait : photos.snapback_fr} alt={has ? founder.portraitAlt : 'Carlos holding a fresh roll in its kraft box'} loading="lazy" />
          </div>
          <figcaption>{has ? 'Carlos Perez, chef since 2009' : 'Every roll, by hand. Carlos, chef since 2009.'}</figcaption>
        </figure>
        <div className="chef-text">
          <p className="chef-kicker">Meet the founder</p>
          <div className="chef-title">
            <img src={photos.mascot} alt="" className="chef-mascot" />
            <h2>The Chef Behind the Chaos</h2>
          </div>
          <p className="chef-lede">Hi, I'm Carlos Perez. Some people call me Chef, some call me Carlito, and some call me Perezoso. I'm a dad, a chef since 2009, and I learned to cook standing next to my grandmothers.</p>
          <p>Here's a confession: I'm a savory chef at heart, not a natural baker. But I had this cinnamon roll idea stuck in my head for years. One day I finally bought the molds and the yeast and went for it. We sold out, and I haven't stopped since.</p>
          <p>The name came from a family vote, and my family laughed at most of my other ideas. The Glazed is our OG, and the Confused is a new flavor every week.</p>
          <p>What I really want is for you to take a bite and think, "This is worth what I went through to get it."</p>
          <blockquote>"I wouldn't serve you anything I wouldn't serve my own mother." Quality over quantity, always.</blockquote>
          <p>And a promise: every food photo you see here is a real roll, exactly what you'll get. We do use AI for things like banners and stickers, but never for the food.</p>
          <p>Someday I'd love to have a little bakery of my own. Until then, thank you for being part of this with me. It means more than you know.</p>
          <p className="chef-sign">Chef Carlos Perez</p>
        </div>
      </div>
    </section>
  )
}

// The one loud section: Instagram follow on teal, with a paint splat you can make yourself (never near the order flow).
function Follow() {
  const ref = useRef<HTMLElement>(null)
  const cv = useRef<HTMLCanvasElement>(null)
  usePaint(ref, cv, PAINT)
  return (
    <section ref={ref} id="contact" className="follow">
      <canvas ref={cv} aria-hidden="true" />
      <div className="follow-inner">
        <h2>New flavor every week.<br /><span>You hear it here first.</span></h2>
        <div className="follow-cta">
          <a href={ig} className="btn btn-ink" target="_blank" rel="noopener">Instagram @{contact.instagram}</a>
          <a href={fb} className="btn btn-ink" target="_blank" rel="noopener">Facebook</a>
        </div>
        <dl className="contact">
          <div><dt>Text to order</dt><dd><a href={`sms:${contact.tel}`}>{contact.phone}</a></dd></div>
          <div><dt>Email</dt><dd><a href={`mailto:${contact.email}`}>{contact.email}</a></dd></div>
          <div><dt>Pickup</dt><dd>Lee's Summit and Downtown KC, Missouri</dd></div>
        </dl>
      </div>
      <img src={photos.logo} alt="Glazed & Confused KC sticker" className="follow-logo" />
    </section>
  )
}

const reasonLabel: Record<string, string> = { sold_out: 'Sold out', closed: 'Closed', cutoff: 'Order deadline passed', past: 'Done for this week', not_open: 'Not open yet' }

// Lives outside Order on purpose: defined inside, React rebuilt the buttons on every tap, which dropped keyboard focus.
const Step = ({ label, sub, img, value, set, off, left, dayLabel }: { label: string; sub: string; img: string; value: number; set: (n: number) => void; off: boolean; left: number | null; dayLabel?: string }) => (
  <div className={`o-row${off ? ' o-off' : ''}`}>
    <span className="o-img"><img src={img} alt="" /></span>
    <div className="o-what"><b>{label}</b><span>{off ? `Sold out for ${dayLabel}` : left != null ? `Only ${left} left. ${sub}` : sub}</span></div>
    <div className="o-step">
      <button type="button" aria-label={`One less ${label}`} disabled={value === 0} onClick={() => set(Math.max(0, value - 1))}>−</button>
      <output aria-live="polite">{value}</output>
      <button type="button" aria-label={`One more ${label}`} disabled={off || value >= (left ?? maxPerItem)} onClick={() => set(Math.min(maxPerItem, value + 1))}>+</button>
    </div>
  </div>
)

// How Carlos takes payment. Change it here and it changes everywhere on the form.
const PAY_WITH = 'cash, Venmo, Cash App or Zelle'
// How fast Carlos answers an order. Only promise what he can keep.
const REPLY_WITHIN = '24 hours'

// The order, spelled out, so it's worth a screenshot.
function ReceiptList({ r, total }: { r: Receipt; total: number | null }) {
  const byText = r.stopId === 'text'
  return (
    <dl className="o-receipt">
      <div><dt>Rolls</dt><dd>{r.qtyFlavor > 0 && <span>{r.qtyFlavor} × {r.flavorName}</span>}{r.qtyOg > 0 && <span>{r.qtyOg} × The OG</span>}</dd></div>
      {total != null && <div><dt>Total</dt><dd>${total}</dd></div>}
      <div><dt>Pickup</dt><dd><span>{r.day}</span>{byText ? <span>Carlos texts you the spot and time</span> : <><span>{r.where}, {r.when}</span><small>Exact spot comes by text.</small></>}</dd></div>
    </dl>
  )
}

function Order() {
  const { avail, failed } = useAvailability()
  const dayAvail = (id: string) => avail?.days.find((d) => d.id === id)
  const usable = week.days.filter((d) => !avail || dayAvail(d.id)?.available)
  const [dayId, setDayId] = useState<string>(week.days[week.days.length - 1]?.id ?? '')
  const [stopId, setStopId] = useState('')
  const [flavor, setFlavor] = useState(0)
  const [og, setOg] = useState(0)
  const [name, setName] = useState('')
  const [phone, setPhone] = useState('')
  const [note, setNote] = useState('')
  const [company, setCompany] = useState('')        // hidden spam trap
  const [tried, setTried] = useState(false)
  const [busy, setBusy] = useState(false)
  const [serverErr, setServerErr] = useState<{ msg: string; field?: string; text?: string; refresh?: boolean } | null>(null)
  const [done, setDone] = useState<Extract<Awaited<ReturnType<typeof sendOrder>>, { ok: true }> | null>(null)
  const panel = useRef<HTMLDivElement>(null)
  const idem = useRef(newKey())
  const started = useRef(Date.now())

  // If the chosen day sells out or closes, move to a day that is still open.
  useEffect(() => {
    if (avail && !dayAvail(dayId)?.available && usable.length) setDayId(usable[usable.length - 1].id)
  }, [avail]) // eslint-disable-line react-hooks/exhaustive-deps

  const day = week.days.find((d) => d.id === dayId) ?? week.days[0]
  const da = day ? dayAvail(day.id) : undefined
  const oneStop = day?.stops.length === 1
  const stop = oneStop ? day.stops[0] : day?.stops.find((s) => s.id === stopId)
  const flavorOff = !!da?.flavorSoldOut, ogOff = !!da?.ogSoldOut
  const price = bestPrice(flavor, og)
  const total = price.total
  const count = flavor + og
  // How many rolls too many this order is for a day, and what ran short. The server checks again when it's sent.
  const tooMany = (id: string) => {
    const m = dayAvail(id)?.most, short = (n: number, cap: number | null | undefined) => (cap == null ? 0 : Math.max(0, n - cap))
    return ([[short(flavor, m?.flavor), m?.flavor, week.name], [short(og, m?.og), m?.og, 'The OG'], [short(count, m?.all), m?.all, '']] as [number, number, string][]).sort((a, b) => b[0] - a[0])[0]
  }
  const [over, room, what] = day ? tooMany(day.id) : [0, 0, '']
  const swap = over ? usable.find((d) => d.id !== day?.id && !tooMany(d.id)[0] && !(flavor && dayAvail(d.id)?.flavorSoldOut) && !(og && dayAvail(d.id)?.ogSoldOut)) : undefined
  const errs = {
    rolls: count === 0 ? 'Add at least one roll.' : '',
    day: !day || (avail && !da?.available) ? 'Pick a bake day that is still open.' : '',
    stop: !stop ? 'Pick a pickup spot.' : '',
    name: name.trim().length < 2 ? 'Add your name so Carlos knows who the order is for.' : '',
    phone: !normalizePhone(phone) ? 'Add a valid 10-digit phone number so Carlos can text you.' : '',
  }
  const ok = Object.values(errs).every((e) => !e)
  const deal = mixedDeal(flavor, og, prices)
  const changed = !isPreview && !!avail && avail.dropId !== dropId
  // A new drop went out while this page was open. Nobody mid-order gets interrupted: they see a note instead.
  useEffect(() => {
    if (!changed || count > 0 || done || name || phone || note) return
    try { if (sessionStorage.getItem('gc-drop') === String(avail!.dropId)) return; sessionStorage.setItem('gc-drop', String(avail!.dropId)) } catch { return }
    location.reload()
  }, [changed]) // eslint-disable-line react-hooks/exhaustive-deps
  const closed = !week.live || (avail && !avail.orderingOpen) || (avail && usable.length === 0)

  const reset = () => { setDone(null); setFlavor(0); setOg(0); setNote(''); setTried(false); setServerErr(null); idem.current = newKey(); started.current = Date.now() }

  async function submit(e: FormEvent) {
    e.preventDefault()
    setTried(true); setServerErr(null)
    // Something missed: go to it. On a phone it's usually well above the Send button, so otherwise the tap looks like it did nothing.
    if (!ok) {
      const form = e.currentTarget as HTMLFormElement
      requestAnimationFrame(() => (errs.rolls ? form : form.querySelector('.o-missing, [aria-invalid="true"]'))?.scrollIntoView({ block: errs.rolls ? 'start' : 'center' }))
    }
    if (!ok || over || busy || !day || !stop) return
    setBusy(true)
    const summary = [`${flavor ? `${flavor} x ${week.name}` : ''}${flavor && og ? ', ' : ''}${og ? `${og} x The OG` : ''}`, `${count} rolls, $${total}${deal ? ` (${deal})` : ''}`, `Pickup: ${day.label}, ${stop.where} ${stop.when}`, ...(note.trim() ? [`Special instructions: ${note.trim()}`] : [])].join('\n')
    const r = await sendOrder({ dropId, total, qtyFlavor: flavor, qtyOg: og, dayId: day.id, stopId: stop.id, name: name.trim(), phone, note: note.trim(), idemKey: idem.current, startedAt: started.current, company }, summary, !!avail)
    setBusy(false)
    // The backup path has no saved copy to read back, so it shows what was asked for.
    if (r.ok) setDone({ ...r, receipt: r.receipt ?? { flavorName: week.name, qtyFlavor: flavor, qtyOg: og, day: day.label, stopId: stop.id, where: stop.where, when: stop.when } })
    else setServerErr({ msg: r.error, field: r.field, text: r.reason === 'unreachable' ? summary : undefined, refresh: r.reason === 'changed' })
  }

  // Keep the confirmation on screen (the panel gets shorter after sending, especially on phones).
  useEffect(() => {
    if (!done || !panel.current) return
    const top = panel.current.getBoundingClientRect().top + window.scrollY - 80
    window.scrollTo({ top, behavior: 'instant' as ScrollBehavior })
    panel.current.querySelector<HTMLElement>('.o-sent h3')?.focus()
  }, [done])

  // Zero out a roll that just sold out for the chosen day.
  useEffect(() => { if (flavorOff) setFlavor(0); if (ogOff) setOg(0) }, [flavorOff, ogOff])

  return (
    <section id="order" className="order">
      <div className="order-intro">
        <h2>Order in under a minute.</h2>
        <p>Pick your rolls and your stop, then send your order request. Carlos texts you to confirm it. Pay with {PAY_WITH}.</p>
        <div id="pickup" className="pickup">
          <h3>Pickup</h3>
          <ul>{week.live ? week.days.map((d) => <li key={d.id}><b>{d.label}</b><span>{d.note}</span></li>) : week.stops.map((s) => <li key={s.id}><b>{s.where}</b><span>{s.when}</span></li>)}</ul>
          <p>Exact spot comes by text. Missouri pickup only, no shipping.</p>
        </div>
        <dl className="price-list">
          <div><dt>Confused flavor</dt><dd>${prices.flavor.one} / ${prices.flavor.six} for 6 / ${prices.flavor.twelve} for 12</dd></div>
          <div><dt>The OG</dt><dd>${prices.og.one} / ${prices.og.six} for 6 / ${prices.og.twelve} for 12</dd></div>
          {onePrice(prices)
            ? <div><dt>Mix them how you like</dt><dd>Any 6 for ${prices.og.six} / any 12 for ${prices.og.twelve}</dd></div>
            : <div><dt>Mixed box, even split</dt><dd>3 + 3 for ${mixed.six} / 6 + 6 for ${mixed.twelve}</dd></div>}
        </dl>
      </div>

      <div className="order-panel" ref={panel}>
        <img src={photos.mascot} alt="" className="order-mascot" />
        {done ? (
          <div className="o-sent" role="status">
            {done.fallback ? (
              <>
                <h3 tabIndex={-1}>Request sent, but nothing is reserved yet.</h3>
                <p>Our order system isn't answering, so your request for {done.rolls} roll{done.rolls === 1 ? '' : 's'} went to Carlos by email. He'll check what's left and text you. Please don't send it again. In a hurry? Text {contact.phone}.</p>
              </>
            ) : (
              <>
                <h3 tabIndex={-1}>Order request sent, #{done.orderNo}.</h3>
                <p>Not confirmed yet. <b>Carlos will text you within {REPLY_WITHIN}</b> to confirm it.</p>
                {done.duplicate && <p>We already had this order, so we didn't send it twice.</p>}
              </>
            )}
            {done.receipt && <ReceiptList r={done.receipt} total={done.fallback ? null : done.total} />}
            <p className="o-change">{done.fallback ? 'Need to change or cancel it?' : `Need to change or cancel #${done.orderNo}?`} Text Carlos at <a className="nowrap" href={`sms:${contact.tel}`}>{contact.phone}</a>{done.fallback ? '.' : ' with your order number.'}</p>
            {done.test && <p className="o-proto">Test order on the test site. Not a real order.</p>}
            <button type="button" className="btn btn-ink" onClick={reset}>Start a new order</button>
          </div>
        ) : changed ? (
          <div className="o-closed" role="alert">
            <h3>The menu just changed.</h3>
            <p>A new drop went out while you were here. Nothing was sent.</p>
            <a className="btn btn-orange" href="/?new#order">See this week's rolls</a>
          </div>
        ) : closed ? (
          <div className="o-closed">
            <h3>{!week.live || !avail?.orderingOpen || usable.length ? 'Ordering opens with the next drop.'
              : week.days.some((d) => dayAvail(d.id)?.reason === 'cutoff') ? 'Pre-orders are closed.'
              : week.days.some((d) => dayAvail(d.id)?.reason === 'sold_out') ? 'Sold out for this week. Thank you!'
              : 'Ordering opens with the next drop.'}</h3>
            <p>{week.live && avail?.orderingOpen && week.days.some((d) => dayAvail(d.id)?.reason === 'cutoff') ? 'Walk up while they last. Text Carlos for the exact spot.' : 'Big order or a birthday? Text Carlos anytime.'}</p>
            <a className="btn btn-ink" href={`sms:${contact.tel}`}>Text {contact.phone}</a>
          </div>
        ) : (
          <form noValidate onSubmit={submit}>
            {!isProdSite && !isPreview && <p className="o-proto">Test site: these bake days are made up and orders are practice only. Please don't enter a real customer's name or number.</p>}
            <Step dayLabel={day?.label} label={week.name} sub={`$${prices.flavor.one}, 6 for $${prices.flavor.six}, 12 for $${prices.flavor.twelve}`} img={photo(week.photo)} value={flavor} set={setFlavor} off={flavorOff} left={da?.flavorLeft ?? null} />
            <Step dayLabel={day?.label} label="The OG" sub={`$${prices.og.one}, 6 for $${prices.og.six}, 12 for $${prices.og.twelve}`} img={ogPhoto} value={og} set={setOg} off={ogOff} left={da?.ogLeft ?? null} />
            <fieldset className={`o-stops${tried && errs.day ? ' o-missing' : ''}`}>
              <legend>Select a bake day</legend>
              {week.days.map((d) => {
                const a = dayAvail(d.id)
                const off = !!avail && !a?.available
                return (
                  <label key={d.id} className={`${dayId === d.id ? 'on' : ''}${off ? ' o-off' : ''}`}>
                    <input type="radio" name="day" checked={dayId === d.id} disabled={off} onChange={() => { setDayId(d.id); setStopId('') }} />
                    <b>{d.label}</b>
                    <span>{off ? reasonLabel[a?.reason ?? ''] ?? 'Closed' : a?.left != null ? `Only ${a.left} left` : d.preorderOnly ? 'Pre-order only' : 'Pre-order or walk up'}</span>
                    {!off && d.cutoff && <span className="o-by">Order by {byLabel(d.cutoff)}</span>}
                  </label>
                )
              })}
            </fieldset>
            {over > 0 && (
              <div className="o-over" role="alert">
                <p><b>{room ? `Only ${room}` : 'No'} {what || (room === 1 ? 'roll' : 'rolls')} left for {day.label}.</b> You picked {room + over}. Take off {over} to send your order{swap ? ', or pick another day' : ''}.</p>
                {swap ? <button type="button" className="btn btn-ink" onClick={() => { setDayId(swap.id); setStopId('') }}>Switch to {swap.label}</button>
                  : <p>Need that many? Text Carlos at <a className="nowrap" href={`sms:${contact.tel}`}>{contact.phone}</a>.</p>}
              </div>
            )}
            {oneStop ? (
              <p className="o-note">{stop?.id === 'text' ? `Carlos texts you the pickup spot and time for ${day?.label.split(',')[0]}.` : <><b>Pickup {day?.label}:</b> {stop?.where}, {stop?.when?.replace(/\.$/, '')}. Exact spot comes by text.</>}</p>
            ) : (
              <fieldset className={`o-stops${tried && errs.stop ? ' o-missing' : ''}`}>
                <legend>Select a pickup spot</legend>
                {day?.stops.map((s) => (
                  <label key={s.id} className={stopId === s.id ? 'on' : ''}>
                    <input type="radio" name="stop" checked={stopId === s.id} onChange={() => setStopId(s.id)} />
                    <b>{s.where}</b><span>{s.when}</span>
                  </label>
                ))}
                {tried && errs.stop && <span className="o-err">{errs.stop}</span>}
              </fieldset>
            )}
            <div className="o-fields">
              <label>Name
                <input value={name} onChange={(e) => setName(e.target.value)} autoComplete="given-name" maxLength={60} aria-invalid={tried && !!errs.name} aria-describedby="err-name" />
                {tried && errs.name && <span className="o-err" id="err-name">{errs.name}</span>}
              </label>
              <label>Phone
                <input value={phone} onChange={(e) => setPhone(e.target.value)} type="tel" autoComplete="tel" inputMode="tel" placeholder="(816) 555-0123" aria-invalid={tried && !!errs.phone} aria-describedby="err-phone" />
                {tried && errs.phone && <span className="o-err" id="err-phone">{errs.phone}</span>}
              </label>
              <label className="o-wide"><span>Special instructions <i>(optional)</i></span>
                <textarea value={note} onChange={(e) => setNote(e.target.value)} rows={2} maxLength={200} placeholder="A gift, running late, anything to know" aria-describedby="note-help" />
                <small id="note-help">Allergies? Text him at <a className="nowrap" href={`sms:${contact.tel}`}>{contact.phone}</a> before you order.</small>
              </label>
              <label className="o-hp" aria-hidden="true">Company<input tabIndex={-1} autoComplete="off" value={company} onChange={(e) => setCompany(e.target.value)} /></label>
            </div>
            <div className="o-total" aria-live="polite">
              <span>{count === 0 ? 'No rolls yet' : `${count} roll${count > 1 ? 's' : ''}`}</span>
              <b>${total}</b>
              {deal && <small>{deal}</small>}
            </div>
            {tried && !ok && <p className="o-err" role="alert">Not sent yet. {Object.values(errs).find(Boolean)}</p>}
            {serverErr && <p className="o-err" role="alert">{serverErr.msg}{serverErr.refresh && <> <a href="/">Refresh</a></>}{serverErr.text && <> <a href={`sms:${contact.tel}?&body=${encodeURIComponent(`Hi Carlos, order for ${name.trim()}:\n${serverErr.text}`)}`}>Text {contact.phone}</a></>}</p>}
            {failed && !avail && !serverErr && <p className="o-note">Live availability didn't load. You can try sending, or just text us.</p>}
            <button type="submit" className="btn btn-orange o-send" disabled={busy || over > 0}>
              {busy ? 'Sending…' : over > 0 ? `Take off ${over} roll${over === 1 ? '' : 's'} to send` : count === 0 ? 'Send order request' : `Send order request, $${total}`}
            </button>
            {extra && <p className="o-note"><b>Allergy note:</b> {week.name} contains {extra}.</p>}
            <p className="o-fine">Sending this is a request. <b>Carlos will text you within {REPLY_WITHIN}</b> to confirm, and then your order is set. Pay with {PAY_WITH}, no card payment online. Need to change or cancel? Text <a className="nowrap" href={`sms:${contact.tel}`}>{contact.phone}</a> with your order number.</p>
            <p className="o-fine o-privacy"><b>Your privacy:</b> we use your name and number only to handle your order. We don't sell them or send marketing texts. Want them removed? Text <span className="nowrap">{contact.phone}</span>.</p>
          </form>
        )}
      </div>
    </section>
  )
}


function Footer() {
  return (
    <footer className="foot">
      <div className="foot-top">
        <p className="foot-word">Glazed &amp; Confused <i>KC</i></p>
        <nav aria-label="Footer">
          <a href="#week">This week</a><a href="#cast">Every flavor</a><a href="#chef">Our story</a><a href="#order">Order</a><a href={ig} target="_blank" rel="noopener">Instagram</a><a href={fb} target="_blank" rel="noopener">Facebook</a>
        </nav>
      </div>
      <div className="foot-small">
        <p>Small-batch cinnamon rolls made from scratch in Kansas City, Missouri. Pickup only. <a href={`sms:${contact.tel}`}>Text {contact.phone}</a> or <a href={`mailto:${contact.email}`}>email</a>.</p>
        <p className="legal">This product was prepared in a home kitchen that is not subject to inspection by the Missouri Department of Health and Senior Services. Every roll contains wheat, milk, eggs and soy.{extra && ` ${week.name} also contains ${extra}.`} Some flavors contain nuts or peanuts; check your label.</p>
      </div>
    </footer>
  )
}

export default function App() {
  const wide = useWide()
  useEffect(() => { document.title = 'Glazed & Confused KC' }, [])
  // In-page links (Order, This week, etc.). The browser's own smooth scroll can stop short on this page
  // (the sticky hero scene confuses it), so we scroll ourselves and keep going until we arrive.
  useEffect(() => {
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    const go = (id: string) => {
      const el = document.getElementById(id)
      if (!el) return
      const nav = (document.querySelector('.nav') as HTMLElement | null)?.offsetHeight ?? 0
      const scene = el.closest('.scene') as HTMLElement | null
      // "This week" on a computer lives inside the hero scene: jump to the end of the scene, where it's fully shown.
      const target = () => scene
        ? scene.getBoundingClientRect().top + window.scrollY + scene.offsetHeight - window.innerHeight + 2
        : Math.max(0, el.getBoundingClientRect().top + window.scrollY - nav + 1)
      window.scrollTo({ top: target(), behavior: reduce ? 'auto' : 'smooth' })
      let last = -1, still = 0, tries = 0
      const check = window.setInterval(() => {
        const y = window.scrollY
        still = Math.abs(y - last) < 1 ? still + 1 : 0
        last = y
        if (still >= 2) {
          if (Math.abs(target() - y) > 4 && tries < 3) { tries++; window.scrollTo({ top: target(), behavior: tries > 1 ? 'auto' : 'smooth' }) }
          else { window.clearInterval(check); (el.querySelector('h2, h3') as HTMLElement | null)?.setAttribute('tabindex', '-1') }
        }
      }, 80)
      history.replaceState(null, '', `#${id}`)
    }
    const onClick = (e: MouseEvent) => {
      const a = (e.target as HTMLElement).closest('a[href^="#"]') as HTMLAnchorElement | null
      if (!a || e.defaultPrevented || e.metaKey || e.ctrlKey) return
      const id = a.getAttribute('href')!.slice(1)
      if (!id) return
      e.preventDefault()
      if (id === 'top') { window.scrollTo({ top: 0, behavior: reduce ? 'auto' : 'smooth' }); return }
      go(id)
    }
    document.addEventListener('click', onClick)
    return () => document.removeEventListener('click', onClick)
  }, [])
  const [dock, setDock] = useState(false)
  useEffect(() => {
    // Hide the bar while the order form is on screen, so it never covers the real Send button, and while the opening's own button is.
    const on = () => {
      const r = document.getElementById('order')?.getBoundingClientRect()
      const ordering = !!r && r.top < window.innerHeight * 0.8 && r.bottom > 80
      const hero = document.querySelector('.m-cta')?.getBoundingClientRect()   // phones: the opening has its own Order button
      setDock(window.scrollY > window.innerHeight * 0.9 && !ordering && !(hero && hero.bottom > 0))
    }
    on(); window.addEventListener('scroll', on, { passive: true })
    return () => window.removeEventListener('scroll', on)
  }, [])
  return (
    <div className="v5">
      {isPreview && <div className="pv-bar"><span><b>Preview.</b> Customers can't see this.</span> <a href={`/admin/drops/${dropId}`}>Back to the editor</a></div>}
      <Nav />
      <main>
        {wide ? <Scene /> : <MobileHero />}
        <Cast />
        <Order />
        <Chef />
        <Follow />
      </main>
      <Footer />
      <a href="#order" className={`dock${dock ? ' show' : ''}`} aria-hidden={!dock} tabIndex={dock ? 0 : -1}>Order Your Rolls</a>
    </div>
  )
}
