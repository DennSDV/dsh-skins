// @vitest-environment jsdom


import { beforeEach, describe, expect, it, vi } from 'vitest'

import { bootSkinRuntime, type CatalogSkin } from '../src/client/runtime/boot.ts'

const API = '/api/skin-center/v2'
const SKIN = 'blue-fantasy'

function catalogSkin(id: string): CatalogSkin {
  return {
    origin: 'builtin',
    warnings: [],
    manifest: { id, name: id, nameEn: id, contributes: { stylesheet: 'skin.css' } },
  } as CatalogSkin
}

function jsonResponse(body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status: 200,
    headers: { 'content-type': 'application/json' },
  })
}

function stylesheetLinks(): HTMLLinkElement[] {
  return [...document.head.querySelectorAll<HTMLLinkElement>(`link[href*="${SKIN}/stylesheet"]`)]
}

function settleStylesheet(): void {
  const links = stylesheetLinks()
  expect(links.length).toBeGreaterThan(0)
  links[links.length - 1]!.dispatchEvent(new Event('load'))
}

beforeEach(() => {
  document.head.innerHTML = ''
  document.body.innerHTML = ''
  document.body.removeAttribute('data-we-wallpaper')
  document.documentElement.removeAttribute('data-dsh-skin')
})

describe('boot activation across an external verdict flip (issue #1805)', () => {
  it('a wallpaper publishing mid-boot keeps the persisted skin as the active selection', async () => {
    // Given a desktop page whose persisted selection arrives asynchronously
    const fetchImpl = (async (input: RequestInfo | URL) => {
      const url = String(input)
      if (url.endsWith('/catalog')) {
        return jsonResponse({ ok: true, skins: [catalogSkin(SKIN)], diagnostics: [] })
      }
      if (url.endsWith('/active')) {
        return jsonResponse({ ok: true, active: SKIN })
      }
      return new Response('{}', { status: 404 })
    }) as unknown as typeof fetch

    let wallpaperActive = false
    const store = bootSkinRuntime({
      apiBase: API,
      fetchImpl,
      suppressSkin: () => wallpaperActive,
    })

    await vi.waitFor(() => { expect(stylesheetLinks()).toHaveLength(1) })
    expect(store.controller.active).toBeNull()
    expect(store.controller.isSwitching()).toBe(true)

    // When the delegated wallpaper plugin publishes its marker mid-boot
    wallpaperActive = true
    await store.controller.refresh()

    // Then the boot switch is still the activation in flight; the verdict flip
    expect(store.controller.isSwitching()).toBe(true)
    expect(store.controller.active).toBeNull()

    // When the stylesheet finishes loading
    settleStylesheet()

    // Then the persisted selection is the active one, withheld by the
    await vi.waitFor(() => { expect(store.controller.getState().stoodDown).toBe(true) })
    await vi.waitFor(() => { expect(store.controller.isSwitching()).toBe(false) })
    expect(store.controller.active).toBe(SKIN)
    expect(store.controller.getState().active).toBe(SKIN)
    expect(document.documentElement.hasAttribute('data-dsh-skin')).toBe(false)

    wallpaperActive = false
    const repaint = store.controller.refresh()
    await vi.waitFor(() => { expect(stylesheetLinks()).toHaveLength(1) })
    settleStylesheet()
    await repaint
    expect(store.controller.active).toBe(SKIN)
    expect(store.controller.getState().stoodDown).toBe(false)
    expect(document.documentElement.getAttribute('data-dsh-skin')).toBe(SKIN)

    store.shutdown()
  })
})
