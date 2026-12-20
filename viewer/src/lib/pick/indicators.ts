// the indicator picker's rules that the page needs before the panel opens: the vocabulary words and the words on the button.
// the panel's own rules (the tree, the counts, the ticks as the Matrix's keys, the Map's group hints) are in indicatorsTree.ts.
// the words are plain (audit IND-16): the vocabularies by what they are, not by their acronyms (the acronym is in VOCAB_HELP),
// and "leads only" said as what it does.
import type { VocabId } from '../data.ts'

export const VOCAB_LABELS: Record<VocabId, string> = { onms: 'Sanctuary report sections', names: 'Ecosystem status themes', eov: 'Essential ocean variables' }
/** where each grouping comes from: the button's tooltip */
export const VOCAB_HELP: Record<VocabId, string> = {
  onms: 'The sections of NOAA sanctuary condition reports (ONMS)',
  names: 'The themes of NOAA’s National Marine Ecosystem Status (NaMES)',
  eov: 'The Essential Ocean Variables of the Global Ocean Observing System (GOOS)',
}
/** the switch that keeps one metric per series (the hash's `ii=*`), and what it means */
export const LEADS_LABEL = 'Main metric of each series only'
export const LEADS_HELP = 'A series is one quantity from several sources, depths or statistics (sea temperature at 0.5 m and at 50 m); its main metric stands for it.'

// ---- the button's words ----

/** "11 metrics · Sanctuary report sections · main metrics only" */
export function multiIndicatorLabel(n: number, vocab: VocabId, leads: boolean): string {
  return `${n} ${n === 1 ? 'metric' : 'metrics'} · ${VOCAB_LABELS[vocab]}${leads ? ' · main metrics only' : ''}`
}
