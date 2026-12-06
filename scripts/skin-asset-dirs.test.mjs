import { test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), '..')
const skinsRoot = repoRoot
const assetRoot = join(skinsRoot, 'skins')

function readJson(path) {
  return JSON.parse(readFileSync(path, 'utf8'))
}

test('skin-center stays a real bundle; skin asset directories stay package-free', () => {
  const center = readJson(join(skinsRoot, 'package.json'))
  assert.equal(center.dsh?.bundle?.patch, './cordis.patch.yml')

  const skins = readdirSync(assetRoot, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)

  assert.ok(skins.length > 0)
  for (const name of skins) {
    const dir = join(assetRoot, name)
    assert.equal(existsSync(join(dir, 'package.json')), false, name)
    const skin = readJson(join(dir, 'skin.json'))
    assert.equal(skin.skinManifestVersion, 2, name)
    assert.equal(skin.id, name, name)
  }
})

test('the published package ships only the default skin; every other skin stays repo-side as the market source', () => {
  const center = readJson(join(skinsRoot, 'package.json'))
  const files = center.files
  assert.ok(Array.isArray(files), 'files whitelist must exist')
  const packagedSkins = files.filter((entry) => typeof entry === 'string' && entry.startsWith('skins/'))
  assert.deepEqual(packagedSkins, ['skins/blue-fantasy'], 'only the default skin may ship in the package')
  const skins = readdirSync(assetRoot, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
  assert.ok(skins.includes('blue-fantasy'))
  assert.ok(skins.length > 1, 'the other skins stay in the repo as the market-build source')
  assert.ok(readJson(join(assetRoot, 'blue-fantasy', 'skin.json')).id === 'blue-fantasy')
})
