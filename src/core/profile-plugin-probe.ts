
import { existsSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'

import { resolveHarnessPaths } from '../harness-home.ts'

export const SIGNAL_PROFILE_DEPENDENCY = 'profile-dependency'
export const SIGNAL_CORDIS_ROW = 'cordis-row'

export interface PluginProbeResult {
  installed: boolean
  signals: string[]
}

export function readIfFile(path: string): string | null {
  try {
    if (!existsSync(path)) return null
    if (!statSync(path).isFile()) return null
    return readFileSync(path, 'utf8')
  } catch {
    return null
  }
}

export function readJsonIfFile(path: string): Record<string, unknown> | null {
  const text = readIfFile(path)
  if (text === null) return null
  try {
    const parsed: unknown = JSON.parse(text)
    return typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : null
  } catch {
    return null
  }
}

export function manifestNamesPlugin(
  manifest: Record<string, unknown> | null,
  packageName: string,
): boolean {
  if (manifest === null) return false
  for (const section of ['dependencies', 'devDependencies', 'optionalDependencies', 'peerDependencies']) {
    const map = manifest[section]
    if (typeof map !== 'object' || map === null || Array.isArray(map)) continue
    if (Object.prototype.hasOwnProperty.call(map, packageName)) return true
  }
  return false
}

export function patchNamesPlugin(patch: string | null, packageName: string): boolean {
  if (patch === null) return false
  const pattern = new RegExp(`(^|[^a-z0-9._-])${packageName.replace(/\./g, '\\.')}([^a-z0-9._-]|$)`)
  return patch.split(/\r?\n/).some((line) => pattern.test(line.replace(/#.*$/, '')))
}

export interface ProfilePluginPaths {
  profileManifestPath: string
  patchPaths: string[]
  profileDir: string
}

export function profilePluginPaths(
  options: { home?: string; profile?: string } = {},
): ProfilePluginPaths {
  const paths = resolveHarnessPaths(options.home, options.profile)
  const profileDir = join(paths.patchPath, '..')
  return {
    profileManifestPath: paths.profileManifestPath,
    patchPaths: [
      paths.patchPath,
      paths.legacyPatchPath,
      join(profileDir, 'cordis.yml'),
    ],
    profileDir,
  }
}

export function detectProfilePlugin(
  packageName: string,
  options: { home?: string; profile?: string } = {},
): PluginProbeResult {
  const signals: string[] = []
  try {
    const paths = profilePluginPaths(options)
    if (manifestNamesPlugin(readJsonIfFile(paths.profileManifestPath), packageName)) {
      signals.push(SIGNAL_PROFILE_DEPENDENCY)
    }
    if (paths.patchPaths.some((path) => patchNamesPlugin(readIfFile(path), packageName))) {
      signals.push(SIGNAL_CORDIS_ROW)
    }
  } catch {
  }
  return { installed: signals.length > 0, signals }
}

export function installedPackageDir(profileDir: string, packageName: string): string {
  return join(profileDir, 'node_modules', ...packageName.split('/'))
}

export function installedPackageManifest(
  profileDir: string,
  packageName: string,
): Record<string, unknown> | null {
  return readJsonIfFile(join(installedPackageDir(profileDir, packageName), 'package.json'))
}
