/**
 * Home's background: a picture from the person's folder or Unsplash, darkened by the dim setting,
 * with a painted landscape under it while it loads or when it can't. With the source set to None
 * it draws nothing and Home sits on the theme's own background.
 *
 * Decorative only (aria-hidden); the credit line on Home names where the picture came from.
 */

import * as React from 'react'
import { rememberHomeOnLaunch } from '@/lib/home-launch'
import { samplePictureAccent, setPictureAccent } from '@/lib/picture-accent'
import { unsplashPhotoUrl, type HomeBackground, type HomeSettings } from '@smith/shared/home/types'

/** Dispatched by Settings › Home after a change, so an open Home picks it up. */
export const HOME_SETTINGS_CHANGED_EVENT = 'smith:home-settings-changed'

export interface HomeBackgroundState {
  settings: HomeSettings | null
  background: HomeBackground | null
  /** Whether a picture is showing (or loading) behind the content */
  hasPicture: boolean
  showAnother(): void
  busy: boolean
}

/** `stay`: show the picture Home is showing without moving on to another (Tasks uses it as its wallpaper) */
export function useHomeBackground(opts?: { stay?: boolean }): HomeBackgroundState {
  const stay = opts?.stay === true
  const [settings, setSettings] = React.useState<HomeSettings | null>(null)
  const [background, setBackground] = React.useState<HomeBackground | null>(null)
  const [busy, setBusy] = React.useState(false)

  const load = React.useCallback(async (next: boolean) => {
    setBusy(true)
    try {
      const [s, bg] = await Promise.all([
        window.electronAPI.getHomeSettings(),
        window.electronAPI.getHomeBackground(next ? { next: true } : stay ? { stay: true } : undefined),
      ])
      setSettings(s)
      rememberHomeOnLaunch(s.openOnLaunch)
      setBackground(bg)
      // The accent follows the picture; with the switch off or no picture, the theme's own returns
      const url = s.accentFromPicture ? pictureUrl(bg) : null
      if (!url) setPictureAccent(null)
      else void samplePictureAccent(url).then(setPictureAccent)
    } catch (err) {
      console.warn('[Home] background unavailable:', err)
      setBackground({ source: 'none' })
    } finally {
      setBusy(false)
    }
  }, [stay])

  React.useEffect(() => {
    void load(false)
    const onChange = () => { void load(false) }
    window.addEventListener(HOME_SETTINGS_CHANGED_EVENT, onChange)
    return () => window.removeEventListener(HOME_SETTINGS_CHANGED_EVENT, onChange)
  }, [load])

  const hasPicture = !!background && background.source !== 'none' && !('problem' in background)
  return { settings, background, hasPicture, busy, showAnother: () => { void load(true) } }
}

function pictureUrl(bg: HomeBackground | null): string | null {
  if (!bg) return null
  if (bg.source === 'unsplash') return unsplashPhotoUrl(bg.photoId)
  if (bg.source === 'folder' && 'dataUrl' in bg) return bg.dataUrl
  return null
}

export function HomeBackdrop({ background, dim }: { background: HomeBackground | null; dim: number }) {
  const url = pictureUrl(background)
  const [loadedUrl, setLoadedUrl] = React.useState<string | null>(null)
  const [failedUrl, setFailedUrl] = React.useState<string | null>(null)
  const showing = background && background.source !== 'none'
  if (!showing) return null
  const loaded = !!url && loadedUrl === url && failedUrl !== url

  return (
    <div aria-hidden className="pointer-events-none absolute inset-0 overflow-hidden">
      <PaintedLandscape />
      {url && failedUrl !== url && (
        <img
          key={url}
          src={url}
          alt=""
          draggable={false}
          decoding="async"
          referrerPolicy="no-referrer"
          onLoad={() => setLoadedUrl(url)}
          onError={() => setFailedUrl(url)}
          className="absolute inset-0 h-full w-full object-cover transition-opacity duration-700 ease-out"
          style={{ opacity: loaded ? 1 : 0 }}
        />
      )}
      {/* The dim setting, plus a floor behind the date and greeting. The floor holds at 62% until just
          past the greeting (it sits 8vh down and is at most ~190px tall), so white text there stays
          above 4.5:1 even on a pure white picture with the dim at zero. Only then does it fade out. */}
      <div className="absolute inset-0" style={{ background: `rgb(10 14 12 / ${dim / 100})` }} />
      <div
        className="absolute inset-x-0 top-0 h-[calc(8vh+380px)]"
        style={{ background: 'linear-gradient(180deg, rgb(10 14 12 / 0.62) 0, rgb(10 14 12 / 0.62) calc(8vh + 200px), rgb(10 14 12 / 0) 100%)' }}
      />
    </div>
  )
}

/** Shown under the picture while it loads, and instead of it when it can't load. */
function PaintedLandscape() {
  return (
    <svg viewBox="0 0 1200 900" preserveAspectRatio="xMidYMid slice" className="absolute inset-0 h-full w-full">
      <defs>
        <linearGradient id="home-painted-sky" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#3f5a6b" />
          <stop offset="0.55" stopColor="#b88f6a" />
          <stop offset="1" stopColor="#e2b98a" />
        </linearGradient>
      </defs>
      <rect width="1200" height="900" fill="url(#home-painted-sky)" />
      <path d="M0 520 L140 430 L260 480 L400 360 L520 450 L660 380 L800 470 L940 400 L1080 460 L1200 410 L1200 900 L0 900 Z" fill="#5d6f6a" />
      <path d="M0 620 L180 540 L330 600 L470 520 L640 610 L790 540 L960 620 L1100 560 L1200 600 L1200 900 L0 900 Z" fill="#34463f" />
      <path d="M0 740 L220 670 L420 730 L600 660 L820 740 L1000 690 L1200 740 L1200 900 L0 900 Z" fill="#1d2a25" />
    </svg>
  )
}
