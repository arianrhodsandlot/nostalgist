export function volumeToDecibels(volume: number) {
  if (!Number.isFinite(volume) || volume < 0 || volume > 1) {
    throw new RangeError('volume must be a finite number between 0 and 1')
  }
  return 20 * Math.log10(volume)
}
