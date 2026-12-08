#!/usr/bin/env node
'use strict'

import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = fileURLToPath(new URL('..', import.meta.url))
const MANIFEST_PATH = path.join(ROOT, 'licenses', 'manifest.json')

const checkOnly = process.argv.includes('--check')
const manifest = JSON.parse(fs.readFileSync(MANIFEST_PATH, 'utf8'))
const cache = new Map()
const drifted = []
let written = 0

for (const [targetRel, sourceRel] of Object.entries(manifest)) {
  let expected = cache.get(sourceRel)
  if (expected === undefined) {
    expected = fs.readFileSync(path.join(ROOT, sourceRel))
    cache.set(sourceRel, expected)
  }
  const targetAbs = path.join(ROOT, targetRel)
  const exists = fs.existsSync(targetAbs)
  if (exists && fs.readFileSync(targetAbs).equals(expected)) continue
  if (checkOnly) {
    drifted.push(targetRel)
    continue
  }
  fs.mkdirSync(path.dirname(targetAbs), { recursive: true })
  fs.writeFileSync(targetAbs, expected)
  written += 1
}

if (checkOnly) {
  if (drifted.length > 0) {
    console.error(`materialize-licenses: ${drifted.length} LICENSE file(s) missing or drifted: ${drifted.join(', ')}`)
    process.exit(1)
  }
  console.log(`materialize-licenses: OK (${Object.keys(manifest).length} copies match canonical texts)`)
} else {
  console.log(`materialize-licenses: wrote ${written} file(s) (${Object.keys(manifest).length} tracked in manifest)`)
}
