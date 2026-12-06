import { useEffect, useState, useSyncExternalStore, type ReactNode } from 'react'
import type { PropsLocale } from '@deepseek-ai/dsh-client-ui-slots/client'
import {
  getWallpaperInstallFaces,
  installPluginSpec,
  isInstallSpecValid,
  subscribeWallpaperInstallFaces,
} from './external-wallpaper-install.ts'
import css from './skin-center.module.css'
import { CLIENT_API_BASE } from '../core/api-prefix.ts'

const EXTERNAL_WALLPAPER_API = `${CLIENT_API_BASE}/external-wallpaper`

interface ExternalWallpaperPayload {
  ok?: boolean
  installed?: boolean
  packageName?: string
  repository?: string
  installCommand?: string
  npm?: string
}

interface ExternalWallpaperState {
  installed: boolean
  packageName: string
  repository: string
  installCommand: string
  npm: string
}

const FALLBACK = {
  packageName: 'dsh-plugin-wallpaper-engine',
  repository: 'https://github.com/elysia395/dsh-wallpaper-engine',
  installCommand: 'dsh plugin --profile web add dsh-plugin-wallpaper-engine',
  npm: 'dsh-plugin-wallpaper-engine',
}

async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text)
    return true
  } catch {
    return false
  }
}

export function ExternalWallpaperNotice({ t }: { t: PropsLocale<'skinCenter'>['t'] }): ReactNode {
  const [state, setState] = useState<ExternalWallpaperState | null>(null)
  const faces = useSyncExternalStore(subscribeWallpaperInstallFaces, getWallpaperInstallFaces)
  const [installing, setInstalling] = useState(false)
  const [notice, setNotice] = useState<'copied' | 'failed' | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let cancelled = false
    void fetch(EXTERNAL_WALLPAPER_API)
      .then((res) => (res.ok ? res.json() as Promise<ExternalWallpaperPayload> : null))
      .then((payload) => {
        if (cancelled || payload?.ok !== true) return
        setState({
          installed: payload.installed === true,
          packageName: typeof payload.packageName === 'string' && payload.packageName !== ''
            ? payload.packageName
            : FALLBACK.packageName,
          repository: typeof payload.repository === 'string' && payload.repository !== ''
            ? payload.repository
            : FALLBACK.repository,
          installCommand: typeof payload.installCommand === 'string' && payload.installCommand !== ''
            ? payload.installCommand
            : FALLBACK.installCommand,
          npm: typeof payload.npm === 'string' && payload.npm !== '' ? payload.npm : FALLBACK.npm,
        })
      })
      .catch(() => {
      })
    return () => { cancelled = true }
  }, [])

  if (state === null) return null

  const canInstall = faces.native !== null || faces.family !== null
  const spec = state.npm

  const onInstall = (): void => {
    if (installing || !isInstallSpecValid(spec)) return
    setInstalling(true)
    setError(null)
    setNotice(null)
    const cryptoObj = typeof window === 'undefined' ? undefined : window.crypto
    const requestId = cryptoObj && typeof cryptoObj.randomUUID === 'function'
      ? cryptoObj.randomUUID()
      : 'skin-center-wallpaper-' + spec
    void installPluginSpec(spec, requestId).then((outcome) => {
      if (outcome.kind === 'failed') setError(outcome.message)
    }).finally(() => { setInstalling(false) })
  }

  const onCopy = (): void => {
    void copyText(state.installCommand).then((ok) => { setNotice(ok ? 'copied' : 'failed') })
  }

  return (
    <div className={`${css.card} ${css.pluginLookCard}`} role="status" data-external-wallpaper="">
      <div className={css.cardHead}>
        <span className={`${css.swatch} ${css.pluginLookMark}`} aria-hidden="true" />
        <span className={css.cardName}>{t('externalWallpaperName')}</span>
        {!state.installed && (
          <span className={css.headPills}>
            <span className={css.delegatedBadge}>{t('externalWallpaperRecommended')}</span>
          </span>
        )}
      </div>
      <div className={css.cardTagline}>
        {state.installed ? t('externalWallpaperReadyTitle') : t('externalWallpaperMissingTitle')}
      </div>
      <p className={css.delegatedDescription}>
        {state.installed
          ? t('externalWallpaperReadyBody')
          : t('externalWallpaperMissingBody', { package: state.packageName })}
      </p>
      {!state.installed && (
        <div className={css.actions}>
          {canInstall && (
            <button
              type="button"
              className={css.button + ' ' + css.buttonPrimary}
              disabled={installing}
              onClick={onInstall}
            >
              {installing ? t('externalWallpaperInstalling') : t('externalWallpaperInstall')}
            </button>
          )}
          {!canInstall && (
            <code className={css.externalWallpaperCommand}>{state.installCommand}</code>
          )}
          <button type="button" className={css.button} disabled={installing} onClick={onCopy}>
            {notice === 'copied' ? t('externalWallpaperCopied') : t('externalWallpaperCopyCommand')}
          </button>
        </div>
      )}
      {error !== null && (
        <p className={css.delegatedStatus} role="alert">
          {t('externalWallpaperInstallFailed', { reason: error })}
        </p>
      )}
      <a
        className={css.delegatedLink}
        href={state.repository}
        target="_blank"
        rel="noopener noreferrer"
      >
        {t('externalWallpaperLink')}
      </a>
    </div>
  )
}
