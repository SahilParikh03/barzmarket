'use client';
import { useAnchor } from '@/providers/AnchorProvider';

export function useProgram() {
  const { program, provider } = useAnchor();
  return { program, provider };
}
