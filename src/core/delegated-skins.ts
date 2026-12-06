
import { join } from 'node:path'

import {
  detectProfilePlugin,
  installedPackageDir,
  profilePluginPaths,
  readJsonIfFile,
} from './profile-plugin-probe.ts'

export interface DelegatedSkinDescriptor {
  id: string
  package: string
  repository: string
  installCommand: string
  bodyAttr: string
  handoffAttr: string
  wiringId: string
  name: string
  nameEn: string
  tagline: string
  descriptionKey: string
  accent: string
}

export const CLAUDE_STYLE_SKIN: DelegatedSkinDescriptor = {
  id: 'claude-style',
  package: 'dsh-claude-style',
  repository: 'https://github.com/Nwflower/dsh-claude-style',
  installCommand: 'dsh plugin --profile web add dsh-claude-style',
  bodyAttr: 'data-dsh-claude-style',
  handoffAttr: 'data-dsh-claude-style-handoff',
  wiringId: 'ui-skin-claude-style',
  name: 'Claude Code Style',
  nameEn: 'Claude Code Style',
  tagline: 'Claude Code Desktop theme, provided by the dsh-claude-style plugin',
  descriptionKey: 'delegatedSkinDescriptionClaudeStyle',
  accent: '#d97757',
}

export const DELEGATED_SKINS: readonly DelegatedSkinDescriptor[] = Object.freeze([
  CLAUDE_STYLE_SKIN,
])

export function findDelegatedSkin(id: string): DelegatedSkinDescriptor | null {
  return DELEGATED_SKINS.find((skin) => skin.id === id) ?? null
}

export function isDelegatedSkinId(id: string): boolean {
  return findDelegatedSkin(id) !== null
}

export interface DelegatedDescriptorFields {
  id: string
  package: string
  bodyAttr: string
  wiringId: string | null
}

export function parseDelegatedDescriptor(input: unknown): DelegatedDescriptorFields | null {
  if (typeof input !== 'object' || input === null || Array.isArray(input)) return null
  const record = input as Record<string, unknown>
  const id = record.id
  const pkg = record.package
  const bodyAttr = record.bodyAttr
  if (typeof id !== 'string' || id === '') return null
  if (typeof pkg !== 'string' || pkg === '') return null
  if (typeof bodyAttr !== 'string' || bodyAttr === '') return null
  const wiring = record.wiring
  const wiringId = typeof wiring === 'object' && wiring !== null && !Array.isArray(wiring)
    && typeof (wiring as Record<string, unknown>).id === 'string'
    ? (wiring as Record<string, unknown>).id as string
    : null
  return { id, package: pkg, bodyAttr, wiringId }
}

export function readInstalledDescriptor(
  profileDir: string,
  packageName: string,
): DelegatedDescriptorFields | null {
  const dir = installedPackageDir(profileDir, packageName)
  return parseDelegatedDescriptor(readJsonIfFile(join(dir, 'skin.json')))
}

export interface DelegatedSkinDeps {
  home?: string
  profile?: string
  skins?: readonly DelegatedSkinDescriptor[]
}

export interface DelegatedSkinRow {
  descriptor: DelegatedSkinDescriptor
  installed: boolean
  signals: string[]
  descriptorMatches: boolean | null
}

export function delegatedSkinRows(deps: DelegatedSkinDeps = {}): DelegatedSkinRow[] {
  const registry = deps.skins ?? DELEGATED_SKINS
  let profileDir: string | null = null
  try {
    profileDir = profilePluginPaths({ home: deps.home, profile: deps.profile }).profileDir
  } catch {
    profileDir = null
  }
  return registry.map((descriptor) => {
    const probe = detectProfilePlugin(descriptor.package, { home: deps.home, profile: deps.profile })
    let descriptorMatches: boolean | null = null
    if (probe.installed && profileDir !== null) {
      const installed = readInstalledDescriptor(profileDir, descriptor.package)
      descriptorMatches = installed === null
        ? null
        : installed.id === descriptor.id
          && installed.package === descriptor.package
          && installed.bodyAttr === descriptor.bodyAttr
    }
    return { descriptor, installed: probe.installed, signals: probe.signals, descriptorMatches }
  })
}
