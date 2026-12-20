import { describe, expect, it } from 'vitest'
import { CMEMS_PRODUCTS, CMEMS_VARIABLES, cmemsChoices, cmemsKey, cmemsLayerOf, isCmemsLayer, withCmemsChoices } from './cmemsChoices.ts'

const PHY = 'cmems_mod_glo_phy_my_0.083deg_P1M-m'
const BGC = 'cmems_mod_glo_bgc_my_0.25deg_P1M-m'

describe('the curated layers', () => {
  it('lists the five physics and six biogeochemistry variables of the two monthly datasets', () => {
    expect(CMEMS_VARIABLES.filter(v => v.dataset === PHY).map(v => v.variable)).toEqual(['thetao', 'so', 'zos', 'mlotst', 'bottomT'])
    expect(CMEMS_VARIABLES.filter(v => v.dataset === BGC).map(v => v.variable)).toEqual(['chl', 'o2', 'no3', 'po4', 'ph', 'nppv'])
    expect(CMEMS_PRODUCTS.map(p => [p.id, p.doi])).toEqual([['GLOBAL_MULTIYEAR_PHY_001_030', '10.48670/moi-00021'], ['GLOBAL_MULTIYEAR_BGC_001_029', '10.48670/moi-00019']])
  })
  it('names each choice in plain words with its unit, under its product; pH has no unit', () => {
    const c = cmemsChoices()
    expect(c[0]).toEqual({ value: `cmems:${PHY}:thetao`, label: 'Sea water temperature (°C)', group: 'Copernicus Marine physics reanalysis, monthly' })
    expect(c.find(x => x.value.endsWith(':ph'))).toEqual({ value: `cmems:${BGC}:ph`, label: 'pH', group: 'Copernicus Marine biogeochemistry hindcast, monthly' })
    expect(c).toHaveLength(11)
  })
  it('adds the curated layers after the others, and drops a "From the link" entry that is one of them', () => {
    const base = [{ value: '', label: 'None' }, { value: `cmems:${PHY}:so`, label: 'x', group: 'From the link' }, { value: 'grid:a:b', label: 'A', group: 'A' }]
    const out = withCmemsChoices(base)
    expect(out.slice(0, 2).map(c => c.value)).toEqual(['', 'grid:a:b'])
    expect(out.filter(c => c.value === `cmems:${PHY}:so`)).toHaveLength(1)
    // a cmems key that is not curated stays "From the link" (the slot then says it is not offered)
    expect(withCmemsChoices([{ value: 'cmems:other:v', label: 'other (v)', group: 'From the link' }])[0].group).toBe('From the link')
  })
  it('reads a key back to its product and variable, and refuses one outside the set', () => {
    expect(cmemsLayerOf({ id: BGC, variable: 'chl' })?.product.id).toBe('GLOBAL_MULTIYEAR_BGC_001_029')
    expect(cmemsLayerOf({ id: BGC, variable: 'thetao' })).toBeNull()
    expect(cmemsLayerOf({ id: PHY, variable: null })).toBeNull()
    expect(cmemsKey({ dataset: PHY, variable: 'zos' })).toBe(`cmems:${PHY}:zos`)
    expect([isCmemsLayer(`cmems:${PHY}:zos`), isCmemsLayer('grid:a:b'), isCmemsLayer(null)]).toEqual([true, false, false])
  })
})
