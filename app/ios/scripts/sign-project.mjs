#!/usr/bin/env node
/**
 * Has the project signed by hand for a TestFlight build: each part of the app by its own profile, by its bundle ID, and
 * the plugins' frameworks left to Xcode. The app is two parts, itself and the card on the Lock Screen (ADR 0346), and
 * Apple wants a profile for each.
 *
 *   node sign-project.mjs <project.pbxproj> <team id> <bundle ID>=<profile name> …
 */
import { readFileSync, writeFileSync } from 'node:fs'

const [file, team, ...pairs] = process.argv.slice(2)
const names = new Map(pairs.map((p) => [p.slice(0, p.indexOf('=')), p.slice(p.indexOf('=') + 1)]))
const signed = new Set()
const out = readFileSync(file, 'utf8').replace(/buildSettings = \{[\s\S]*?\n\t\t\t\};/g, (settings) => {
  const id = /PRODUCT_BUNDLE_IDENTIFIER = ([\w.]+);/.exec(settings)?.[1]
  if (!id) return settings
  const name = names.get(id)
  if (!name) throw new Error(`No profile given for ${id}`)
  signed.add(id)
  return settings.replace(
    'CODE_SIGN_STYLE = Automatic;',
    `CODE_SIGN_STYLE = Manual; DEVELOPMENT_TEAM = ${team}; CODE_SIGN_IDENTITY = "Apple Distribution"; PROVISIONING_PROFILE_SPECIFIER = "${name}";`,
  )
})
for (const id of names.keys()) if (!signed.has(id)) throw new Error(`The project has nothing called ${id}`)
writeFileSync(file, out)
console.log(`Signed by hand: ${[...signed].join(', ')}`)
