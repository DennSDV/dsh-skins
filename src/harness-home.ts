
import { realpathSync, statSync } from 'node:fs'
import { homedir } from 'node:os'
import { basename, dirname, join as joinPath, resolve as resolvePath } from 'node:path'
import { fileURLToPath } from 'node:url'

export function firstNonBlank(...values: Array<string | undefined>): string | undefined {
  for (const value of values) {
    if (typeof value === 'string') {
      const trimmed = value.trim()
      if (trimmed !== '') return trimmed
    }
  }
  return undefined
}

export function resolveInstallLayout(fromUrl: string = import.meta.url): { harnessHome: string; profile: string } | null {
  const starts = [fileURLToPath(fromUrl)]
  try {
    const real = realpathSync(starts[0])
    if (real !== starts[0]) starts.push(real)
  } catch {
  }
  for (const start of starts) {
    let current = dirname(start)
    for (;;) {
      if (basename(current) === 'node_modules') {
        const profileDir = dirname(current)
        const profilesDir = dirname(profileDir)
        const profile = basename(profileDir)
        if (basename(profilesDir) === 'profiles' && profile !== '' && profile !== '.' && profile !== '..' && profile !== 'node_modules') {
          return { harnessHome: dirname(profilesDir), profile }
        }
      }
      const parent = dirname(current)
      if (parent === current) break
      current = parent
    }
  }
  return null
}

export function resolveHarnessHome(optsHome?: string, env: NodeJS.ProcessEnv = process.env, installHome?: string): string {
  if (optsHome !== undefined) return joinPath(optsHome, '.dsh')
  return firstNonBlank(env.DSH_HOME, installHome) ?? joinPath(homedir(), '.dsh')
}

function profileFromCwd(cwd: string, profilesRoot: string): string | undefined {
  const root = resolvePath(profilesRoot)
  const normalizedCwd = resolvePath(cwd)
  const canonicalDir = (p: string): string => {
    try { return realpathSync(p) } catch { return resolvePath(p) }
  }
  if (canonicalDir(dirname(normalizedCwd)) === canonicalDir(root)) {
    const name = basename(normalizedCwd)
    try {
      if (name !== '' && statSync(normalizedCwd, { throwIfNoEntry: false })?.isDirectory() === true) return name
    } catch {
    }
  }
  return undefined
}

export interface HarnessPaths {
  patchPath: string
  legacyPatchPath: string
  profileModulesDir: string
  profileManifestPath: string
}

export function resolveHarnessPaths(home?: string, profile?: string, fromUrl: string = import.meta.url): HarnessPaths {
  const install = resolveInstallLayout(fromUrl)
  const harnessHome = resolveHarnessHome(home, process.env, install?.harnessHome)
  const profilesRoot = joinPath(harnessHome, 'profiles')
  const explicit = firstNonBlank(profile, process.env.DSH_SKIN_PROFILE, process.env.DSH_PROFILE)
  const activeProfile = explicit ?? profileFromCwd(process.cwd(), profilesRoot) ?? install?.profile ?? 'web'
  return {
    patchPath: joinPath(harnessHome, 'profiles', activeProfile, 'cordis.patch.yml'),
    legacyPatchPath: joinPath(harnessHome, 'cordis.patch.yml'),
    profileModulesDir: joinPath(harnessHome, 'profiles', activeProfile, 'node_modules'),
    profileManifestPath: joinPath(harnessHome, 'profiles', activeProfile, 'package.json'),
  }
}
