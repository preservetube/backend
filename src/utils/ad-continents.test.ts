import { expect, test } from 'bun:test'
import adContinents from './ad-continents'

test('map ad countries and territories to their local continent groups', () => {
  for (const country of ['ZA', 'NG', 'YT']) expect(adContinents[country]).toBe('AF')
  for (const country of ['IN', 'ID', 'JP', 'HK']) expect(adContinents[country]).toBe('AS')
  for (const country of ['BR', 'AR', 'GF']) expect(adContinents[country]).toBe('SA')
  for (const country of ['US', 'NL', 'AU', 'XX', 'T1', '']) expect(adContinents[country]).toBeUndefined()
})
