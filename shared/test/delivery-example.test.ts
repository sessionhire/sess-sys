import { describe, expect, it } from 'vitest'
import { farAway, vanTripsCents } from '../src/delivery.ts'

/** What Admin's delivery prices come to, worked through beside them (audit of 22 December 2026, finding 10). */
describe("a van's trips at Admin's prices", () => {
  const price = { baseCents: 160_00, baseKm: 25, centsPerKm: 1_00 }

  it('is the set amount within its km, and each km after at its own price, there and back', () => {
    expect(vanTripsCents(price, 20)).toBe(320_00)
    expect(vanTripsCents(price, 200)).toBe((160_00 + 175_00) * 2)
    expect(vanTripsCents(price, 200, 1)).toBe(160_00 + 175_00)
    // €10 a km where €1 was meant: about €6,000 to a venue 300 km away, as the audit found on live.
    expect(vanTripsCents({ ...price, centsPerKm: 10_00 }, 300)).toBe((160_00 + 2_750_00) * 2)
  })

  it('charges every km with no set amount, and says nothing while a price is missing', () => {
    expect(vanTripsCents({ centsPerKm: 1_50 }, 100)).toBe(300_00)
    expect(vanTripsCents({}, 100)).toBeNull()
    expect(vanTripsCents({ baseCents: 160_00, baseKm: 25 }, 100)).toBeNull()
    expect(vanTripsCents({ baseCents: 160_00, baseKm: 25 }, 20)).toBe(320_00)
  })

  it('calls a pin far away only past anywhere on the island', () => {
    expect(farAway(390)).toBe(false)
    expect(farAway(559)).toBe(true)
    expect(farAway(null)).toBe(false)
  })
})
