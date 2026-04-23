export const VOLUME_DISPLAY_THRESHOLD: bigint = 150_000_000n;

export function shouldShowVolume(totalVolume: bigint): boolean {
  return totalVolume >= VOLUME_DISPLAY_THRESHOLD;
}
