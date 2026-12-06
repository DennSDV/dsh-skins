import { useState, useSyncExternalStore, type ReactNode } from 'react'
import type { PropsLocale } from '@deepseek-ai/dsh-client-ui-slots/client'

import type { SkinCenterKey } from './locales.ts'

import {
  getInstallFaces,
  installPluginSpec,
  isInstallSpecValid,
  subscribeInstallFaces,
} from './plugin-install-faces.ts'
import type { CatalogSkin } from './runtime/boot.ts'
import type { DelegatedThemeState } from './runtime/delegated-theme.ts'
import css from './skin-center.module.css'

interface DelegatedPayload {
  package: string
  repository: string
  installCommand: string
  bodyAttr: string
  handoffAttr: string
  installed: boolean
  signals: string[]
  descriptorMatches: boolean | null
}

export interface DelegatedSkinCardProps {
  t: PropsLocale<'skinCenter'>['t']
  skin: CatalogSkin
  theme: DelegatedThemeState
  isActive: boolean
  isTrying: boolean
  yieldedToSkin: boolean
  selectable?: boolean
  busy: boolean
  disabled: boolean
  onTryOn: () => void
  onExitTryOn: () => void
  onApply: () => void
  onInstalled: () => void
}

async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text)
    return true
  } catch {
    return false
  }
}

export function DelegatedSkinCard(props: DelegatedSkinCardProps): ReactNode {
  const { t, skin, theme, isActive, isTrying, yieldedToSkin, busy, disabled } = props
  const manifest = skin.manifest as CatalogSkin['manifest'] & { delegated: DelegatedPayload }
  const payload = manifest.delegated
  const accent = manifest.accent ?? '#98a1ab'
  const description = t(manifest.descriptionKey as SkinCenterKey)
  const faces = useSyncExternalStore(subscribeInstallFaces, getInstallFaces)
  const [installing, setInstalling] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<'copied' | 'failed' | null>(null)

  const canInstall = faces.native !== null || faces.family !== null
  const spec = payload.package
  const applicable = props.selectable !== false && (payload.installed && theme.live
    ? theme.canYield
    : payload.installed && yieldedToSkin)
  const claimable = payload.installed && theme.live && !theme.canYield

  const onInstall = (): void => {
    if (installing || !isInstallSpecValid(spec)) return
    setInstalling(true)
    setError(null)
    const cryptoObj = typeof window === 'undefined' ? undefined : window.crypto
    const requestId = cryptoObj && typeof cryptoObj.randomUUID === 'function'
      ? cryptoObj.randomUUID()
      : 'skin-center-delegated-' + spec
    void installPluginSpec(spec, requestId).then((outcome) => {
      if (outcome.kind === 'failed') {
        setError(outcome.message)
        return
      }
      if (outcome.kind === 'installed') props.onInstalled()
    }).finally(() => { setInstalling(false) })
  }

  const onCopy = (): void => {
    void copyText(payload.installCommand).then((ok) => { setNotice(ok ? 'copied' : 'failed') })
  }

  const blocker = props.selectable === false
    ? null
    : claimable
    ? t('delegatedSkinNoHandoff')
    : payload.installed && !applicable && !yieldedToSkin
      ? t('delegatedSkinNotRunning')
      : null

  return (
    <div className={`${css.card} ${css.delegatedCard} ${css.pluginLookCard}`} data-delegated-skin={manifest.id}>
      <div className={css.cardHead}>
        <span className={css.swatch} style={{ background: accent }} aria-hidden="true" />
        <span className={css.cardName} title={manifest.nameEn}>{manifest.nameEn}</span>
        <span className={css.headPills}>
          <span className={css.delegatedBadge}>{t('delegatedSkinBadge')}</span>
          {(isActive || isTrying) && (
            <span className={`${css.badge} ${isActive && !isTrying ? css.badgeActive : css.badgeTrying}`}>
              {isActive && !isTrying ? t('active') : t('tryingOn')}
            </span>
          )}
        </span>
      </div>
      <p className={css.delegatedDescription}>{description}</p>
      {blocker !== null && <p className={css.delegatedStatus} role="status">{blocker}</p>}
      {error !== null && (
        <p className={css.delegatedStatus} role="alert">{t('delegatedSkinInstallFailed', { reason: error })}</p>
      )}
      {payload.descriptorMatches === false && (
        <p className={css.delegatedStatus} role="alert">{t('delegatedSkinDescriptorMismatch')}</p>
      )}
      <div className={css.actions}>
        {!payload.installed && (
          <>
            {canInstall ? (
              <button
                type="button"
                className={`${css.button} ${css.buttonPrimary}`}
                disabled={installing || disabled}
                onClick={onInstall}
              >
                {installing ? t('delegatedSkinInstalling') : t('delegatedSkinInstall')}
              </button>
            ) : (
              <code className={css.externalWallpaperCommand}>{payload.installCommand}</code>
            )}
            <button type="button" className={css.button} disabled={installing || disabled} onClick={onCopy}>
              {notice === 'copied' ? t('externalWallpaperCopied') : t('externalWallpaperCopyCommand')}
            </button>
          </>
        )}
        {payload.installed && faces.navigation !== null && (
          <button type="button" className={css.button} onClick={() => { faces.navigation?.openBundle(spec) }}>
            {t('delegatedSkinManage')}
          </button>
        )}
        {applicable && (
          isActive && !isTrying ? (
            <button type="button" className={`${css.button} ${css.buttonGhost}`} disabled>
              {t('tryOn')}
            </button>
          ) : (
            <>
              <button
                type="button"
                className={`${css.button} ${css.buttonPrimary}`}
                disabled={busy || disabled}
                onClick={isTrying ? props.onExitTryOn : props.onTryOn}
              >
                {isTrying ? t('exitTryOn') : t('tryOn')}
              </button>
              <button type="button" className={css.button} disabled={busy || disabled} onClick={props.onApply}>
                {busy ? t('applying') : t('apply')}
              </button>
            </>
          )
        )}
      </div>
      <a
        className={css.delegatedLink}
        href={payload.repository}
        target="_blank"
        rel="noopener noreferrer"
      >
        {t('delegatedSkinLink')}
      </a>
    </div>
  )
}
