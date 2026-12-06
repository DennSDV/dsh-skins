import type { Context as ClientContext } from '@deepseek-ai/cordis'
import type { SettingsSectionOwnerProps } from '@deepseek-ai/dsh-client-ui-settings/client'
import type { SkinCenterInjected, SkinCenterSection } from './SkinCenter.tsx'
import { installWebExtensionPage } from './web-extension-page.ts'

export const WEB_UI_EXTENSION_SLOT = 'web-ui.extension' as const
export const LEGACY_SETTINGS_SLOT = 'settings.section' as const
export const SKIN_CENTER_ENTRY_KEY = 'skin-center' as const

export interface WebUiExtensions {
  open(id: string): boolean
  readonly sectionId: string
  label(): string
  registerPage(page: never): () => void
}

declare module '@deepseek-ai/cordis' {
  interface Context {
    webUiExtensions?: WebUiExtensions
  }
}

declare module '@deepseek-ai/dsh-client-ui-slots/client' {
  interface SlotMap {
    'web-ui.extension': {
      kind: 'keyed'
      scope: 'root'
      owner: SettingsSectionOwnerProps
    }
  }
}

export interface SkinCenterSeatRegistration {
  inject: () => SkinCenterInjected
  label: () => string
  component: typeof SkinCenterSection
}

export function installSkinCenterSeat(
  ctx: ClientContext,
  registration: SkinCenterSeatRegistration,
): () => void {
  return installWebExtensionPage(ctx, {
    key: SKIN_CENTER_ENTRY_KEY,
    order: 120,
    locale: 'skinCenter',
    label: registration.label,
    inject: registration.inject,
    component: registration.component,
  })
}
